#![cfg(not(target_arch = "wasm32"))]

mod common;

use std::str::FromStr;
use std::sync::Arc;

use async_trait::async_trait;
use bdk_wallet::chain::Merge;
use bdk_wallet::chain::{BlockId, ConfirmationBlockTime, TxUpdate};
use bdk_wallet::{ChangeSet, KeychainKind, Update, Wallet};
use bitcoin::consensus::encode::{deserialize_hex, serialize_hex};
use bitcoin::hashes::Hash;
use bitcoin::{
    Address, Amount, BlockHash, Network, OutPoint, ScriptBuf, Transaction, TxIn, TxOut, Txid,
    transaction,
};
use mockall::mock;

use bitcoin_codex_crypto::blockchain::BlockchainClient;
use bitcoin_codex_crypto::error::{
    CODE_ESPLORA_NETWORK_MISMATCH, CODE_SIGNING_KEY_MISMATCH, CODE_TRANSACTION, CryptoError,
};
use bitcoin_codex_crypto::p2a_cpfp::is_pay_to_anchor_cpfp_child;
use bitcoin_codex_crypto::types::{AddressType, BitcoinNetwork};
use bitcoin_codex_crypto::wallet;
use bitcoin_codex_crypto::wallet_session::{
    SessionLabSignParams, WalletSession, open_wallet_from_descriptors,
};
use common::wallet_fixtures::{
    DEFAULT_ACCOUNT_ID, DEFAULT_ADDRESS_TYPE, DEFAULT_NETWORK, TEST_MNEMONIC_12, TEST_MNEMONIC_24,
    create_test_wallet, descriptors_for_test, fund_test_wallet,
};

const SESSION_SYNC_PARALLEL_REQUESTS: usize = 1;
const SESSION_FULL_SCAN_STOP_GAP: usize = 20;
const FUNDED_SESSION_SATS: u64 = 50_000;
const SESSION_SEND_AMOUNT_SATS: u64 = 10_000;
const SESSION_SEND_FEE_RATE: f64 = 2.0;
const SESSION_SEND_RECIPIENT: &str = "tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx";
const SESSION_MAINNET_RECIPIENT: &str = "bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4";
const FUNDING_BLOCK_HEIGHT: u32 = 1_000;
const FUNDING_CONFIRMATION_TIME: u64 = 1_700_000_000;
const MUTINYNET_TIP_HEIGHT: u32 = 3_547_496;
const P2A_CHILD_FEE_RATE: f64 = 2.0;
const LAB_UTXO_SATS: u64 = 50_000;
const LAB_PAYMENT_SATS: u64 = 40_000;
const LAB_FEE_RATE: f64 = 1.0;
const LAB_PAYMENT_ADDRESS: &str = "bcrt1qw508d6qejxtdg4y5r3zarvary0c5xw7kygt080";
const LAB_FOREIGN_TXID_HEX: &str =
    "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";

mock! {
    pub SessionBlockchain {}

    #[async_trait]
    impl BlockchainClient for SessionBlockchain {
        async fn full_scan(
            &self,
            wallet: &Wallet,
            stop_gap: usize,
            now: u64,
            parallel_requests: usize,
        ) -> Result<Update, CryptoError>;

        async fn sync(
            &self,
            wallet: &Wallet,
            now: u64,
            parallel_requests: usize,
        ) -> Result<Update, CryptoError>;

        async fn broadcast(&self, tx: &Transaction) -> Result<Txid, CryptoError>;
    }
}

fn open_empty_chain_session() -> (WalletSession, String) {
    let pair = descriptors_for_test(DEFAULT_NETWORK, DEFAULT_ADDRESS_TYPE);
    let mut session = WalletSession::open(
        &pair.external_descriptor,
        &pair.internal_descriptor,
        DEFAULT_NETWORK,
        "{}",
        true,
    )
    .expect("open session");
    let changeset_json = session
        .export_changeset()
        .expect("export initial changeset");
    (session, changeset_json)
}

fn chain_tip_update(wallet: &Wallet, tip_height: u32) -> Update {
    let genesis = wallet.local_chain().tip().clone();
    let chain = genesis.insert(BlockId {
        height: tip_height,
        hash: BlockHash::from_byte_array([0xe1; 32]),
    });
    Update {
        chain: Some(chain),
        ..Default::default()
    }
}

fn open_signet_session() -> WalletSession {
    let pair = descriptors_for_test(BitcoinNetwork::Signet, DEFAULT_ADDRESS_TYPE);
    WalletSession::open(
        &pair.external_descriptor,
        &pair.internal_descriptor,
        BitcoinNetwork::Signet,
        "{}",
        true,
    )
    .expect("open signet session")
}

fn confirmed_receive_update(wallet: &Wallet, amount_sats: u64) -> Update {
    let receive_address = wallet.peek_address(KeychainKind::External, 0).address;
    let funding_tx = Transaction {
        version: transaction::Version(2),
        lock_time: bitcoin::absolute::LockTime::ZERO,
        input: vec![TxIn {
            previous_output: OutPoint::new(Txid::from_byte_array([1u8; 32]), 0),
            ..Default::default()
        }],
        output: vec![TxOut {
            value: Amount::from_sat(amount_sats),
            script_pubkey: receive_address.script_pubkey(),
        }],
    };
    let txid = funding_tx.compute_txid();
    let block_id = BlockId {
        height: FUNDING_BLOCK_HEIGHT,
        hash: BlockHash::all_zeros(),
    };
    let anchor = ConfirmationBlockTime {
        block_id,
        confirmation_time: FUNDING_CONFIRMATION_TIME,
    };
    let mut tx_update = TxUpdate::<ConfirmationBlockTime>::default();
    tx_update.txs.push(Arc::new(funding_tx));
    tx_update.anchors = std::collections::BTreeSet::from([(anchor, txid)]);
    let checkpoint = wallet.local_chain().tip().insert(block_id);
    Update {
        tx_update,
        chain: Some(checkpoint),
        ..Default::default()
    }
}

#[test]
fn open_wallet_session_loads_changeset_and_reports_balance() {
    let pair = descriptors_for_test(DEFAULT_NETWORK, DEFAULT_ADDRESS_TYPE);
    let mut wallet = create_test_wallet(DEFAULT_NETWORK, DEFAULT_ADDRESS_TYPE);
    let changeset = wallet.take_staged().expect("initial changeset");
    let changeset_json = wallet::serialize_changeset(&changeset).expect("serialize");

    let session = WalletSession::open(
        &pair.external_descriptor,
        &pair.internal_descriptor,
        DEFAULT_NETWORK,
        &changeset_json,
        false,
    )
    .expect("open session");

    let balance = session.get_balance();
    assert_eq!(balance.confirmed_sats, 0);
    assert_eq!(balance.total_sats, 0);
}

#[test]
fn export_changeset_includes_staged_updates() {
    let pair = descriptors_for_test(DEFAULT_NETWORK, DEFAULT_ADDRESS_TYPE);
    let mut wallet = create_test_wallet(DEFAULT_NETWORK, DEFAULT_ADDRESS_TYPE);
    wallet::get_new_address(&mut wallet);
    let changeset = wallet.take_staged().expect("staged after reveal");
    let changeset_json = wallet::serialize_changeset(&changeset).expect("serialize");

    let mut session = WalletSession::open(
        &pair.external_descriptor,
        &pair.internal_descriptor,
        DEFAULT_NETWORK,
        &changeset_json,
        false,
    )
    .expect("open session");

    session.reveal_next_external_address();
    let exported = session.export_changeset().expect("export");

    assert_ne!(
        exported, changeset_json,
        "export after reveal should differ from input changeset"
    );
    let _: ChangeSet = serde_json::from_str(&exported).expect("valid changeset JSON");
}

#[test]
fn open_wallet_session_use_empty_chain_creates_fresh_chain() {
    let pair = descriptors_for_test(BitcoinNetwork::Bitcoin, AddressType::Taproot);
    let session = WalletSession::open(
        &pair.external_descriptor,
        &pair.internal_descriptor,
        BitcoinNetwork::Bitcoin,
        "{}",
        true,
    )
    .expect("open with empty chain");

    let balance = session.get_balance();
    assert_eq!(balance.total_sats, 0);

    let (_, changeset) = open_wallet_from_descriptors(
        &pair.external_descriptor,
        &pair.internal_descriptor,
        BitcoinNetwork::Bitcoin,
        "{}",
        true,
    )
    .expect("open helper");
    assert!(
        !changeset.is_empty(),
        "fresh chain wallet should produce initial staged changeset"
    );
}

#[tokio::test]
async fn session_incremental_sync_applies_update_and_export_includes_staged_delta() {
    let (mut session, changeset_before_sync) = open_empty_chain_session();

    let mut mock_client = MockSessionBlockchain::new();
    mock_client
        .expect_sync()
        .returning(|wallet, _now, _parallel| {
            Ok(confirmed_receive_update(wallet, FUNDED_SESSION_SATS))
        });

    session
        .sync_wallet(&mock_client, SESSION_SYNC_PARALLEL_REQUESTS)
        .await
        .expect("session incremental sync");

    let balance = session.get_balance();
    assert_eq!(balance.confirmed_sats, FUNDED_SESSION_SATS);
    assert_eq!(balance.total_sats, FUNDED_SESSION_SATS);

    let exported = session.export_changeset().expect("export after sync");
    assert_ne!(
        exported, changeset_before_sync,
        "export after session sync should include the staged delta"
    );
    let _: ChangeSet = serde_json::from_str(&exported).expect("valid changeset JSON");
}

#[tokio::test]
async fn session_full_scan_applies_update_and_export_includes_staged_delta() {
    let (mut session, changeset_before_scan) = open_empty_chain_session();

    let mut mock_client = MockSessionBlockchain::new();
    mock_client
        .expect_full_scan()
        .returning(|wallet, _stop_gap, _now, _parallel| {
            Ok(confirmed_receive_update(wallet, FUNDED_SESSION_SATS))
        });

    session
        .full_scan_wallet(
            &mock_client,
            SESSION_FULL_SCAN_STOP_GAP,
            SESSION_SYNC_PARALLEL_REQUESTS,
        )
        .await
        .expect("session full scan");

    let balance = session.get_balance();
    assert_eq!(balance.confirmed_sats, FUNDED_SESSION_SATS);
    assert_eq!(balance.total_sats, FUNDED_SESSION_SATS);

    let exported = session.export_changeset().expect("export after full scan");
    assert_ne!(
        exported, changeset_before_scan,
        "export after session full scan should include the staged delta"
    );
    let _: ChangeSet = serde_json::from_str(&exported).expect("valid changeset JSON");
}

#[tokio::test]
async fn session_sync_propagates_client_error_without_applying_update() {
    let (mut session, _) = open_empty_chain_session();

    let mut mock_client = MockSessionBlockchain::new();
    mock_client
        .expect_sync()
        .returning(|_wallet, _now, _parallel| {
            Err(CryptoError::Blockchain("connection refused".to_string()))
        });

    let result = session
        .sync_wallet(&mock_client, SESSION_SYNC_PARALLEL_REQUESTS)
        .await;
    assert!(result.is_err(), "session sync must propagate client errors");

    let balance = session.get_balance();
    assert_eq!(balance.confirmed_sats, 0);
    assert_eq!(balance.total_sats, 0);
    assert_eq!(
        session.wallet().local_chain().tip().height(),
        0,
        "failed session sync must not apply a chain update"
    );

    let exported = session
        .export_changeset()
        .expect("export after failed sync");
    let exported_again = session
        .export_changeset()
        .expect("second export after failed sync");
    assert_eq!(
        exported, exported_again,
        "failed session sync must not keep mutating the session changeset"
    );
    let _: ChangeSet = serde_json::from_str(&exported).expect("valid changeset JSON");
}

#[tokio::test]
async fn session_full_scan_propagates_client_error_and_export_stays_unchanged() {
    let (mut session, changeset_before_scan) = open_empty_chain_session();

    let mut mock_client = MockSessionBlockchain::new();
    mock_client
        .expect_full_scan()
        .returning(|_wallet, _stop_gap, _now, _parallel| {
            Err(CryptoError::Blockchain("timeout".to_string()))
        });

    let result = session
        .full_scan_wallet(
            &mock_client,
            SESSION_FULL_SCAN_STOP_GAP,
            SESSION_SYNC_PARALLEL_REQUESTS,
        )
        .await;
    assert!(
        result.is_err(),
        "session full scan must propagate client errors"
    );

    let exported = session
        .export_changeset()
        .expect("export after failed full scan");
    assert_eq!(
        exported, changeset_before_scan,
        "failed session full scan must not change the exported changeset"
    );
}

#[tokio::test]
async fn session_incremental_sync_reveals_external_index_0() {
    let (mut session, _) = open_empty_chain_session();

    let mut mock_client = MockSessionBlockchain::new();
    mock_client
        .expect_sync()
        .returning(|wallet, _now, _parallel| {
            assert_eq!(
                wallet.derivation_index(KeychainKind::External),
                Some(0),
                "incremental session sync must reveal index 0 before querying the chain"
            );
            Ok(Update::default())
        });

    session
        .sync_wallet(&mock_client, SESSION_SYNC_PARALLEL_REQUESTS)
        .await
        .expect("session incremental sync");
}

#[test]
fn session_apply_esplora_update_rejects_mutinynet_tip_for_signet_session() {
    let mut session = open_signet_session();
    let changeset_before = session.export_changeset().expect("export before mismatch");
    let update = chain_tip_update(session.wallet(), MUTINYNET_TIP_HEIGHT);

    let error = session
        .apply_esplora_update(update)
        .expect_err("a Mutinynet tip must not be applied to a Signet session");

    assert_eq!(error.code(), CODE_ESPLORA_NETWORK_MISMATCH);
    assert_eq!(
        session.export_changeset().expect("export after mismatch"),
        changeset_before,
        "rejected identity mismatch must not change the session changeset"
    );
}

#[tokio::test]
async fn session_incremental_sync_rejects_mutinynet_tip_for_signet_session() {
    let mut session = open_signet_session();

    let mut mock_client = MockSessionBlockchain::new();
    mock_client
        .expect_sync()
        .returning(|wallet, _now, _parallel| Ok(chain_tip_update(wallet, MUTINYNET_TIP_HEIGHT)));

    let error = session
        .sync_wallet(&mock_client, SESSION_SYNC_PARALLEL_REQUESTS)
        .await
        .expect_err("session incremental sync must reject a Mutinynet tip on Signet");

    assert_eq!(error.code(), CODE_ESPLORA_NETWORK_MISMATCH);
    assert_eq!(
        session.wallet().local_chain().tip().height(),
        0,
        "rejected session sync must not apply the foreign chain tip"
    );
}

#[tokio::test]
async fn session_full_scan_rejects_mutinynet_tip_for_signet_session() {
    let mut session = open_signet_session();
    let changeset_before = session.export_changeset().expect("export before mismatch");

    let mut mock_client = MockSessionBlockchain::new();
    mock_client
        .expect_full_scan()
        .returning(|wallet, _stop_gap, _now, _parallel| {
            Ok(chain_tip_update(wallet, MUTINYNET_TIP_HEIGHT))
        });

    let error = session
        .full_scan_wallet(
            &mock_client,
            SESSION_FULL_SCAN_STOP_GAP,
            SESSION_SYNC_PARALLEL_REQUESTS,
        )
        .await
        .expect_err("session full scan must reject a Mutinynet tip on Signet");

    assert_eq!(error.code(), CODE_ESPLORA_NETWORK_MISMATCH);
    assert_eq!(
        session.export_changeset().expect("export after mismatch"),
        changeset_before,
        "rejected session full scan must not change the session changeset"
    );
}

fn create_mnemonic_session() -> (WalletSession, String) {
    create_mnemonic_session_on(DEFAULT_NETWORK)
}

fn create_mnemonic_session_on(network: BitcoinNetwork) -> (WalletSession, String) {
    let (mut session, create_result) = WalletSession::create_from_mnemonic(
        TEST_MNEMONIC_12,
        network,
        DEFAULT_ADDRESS_TYPE,
        DEFAULT_ACCOUNT_ID,
    )
    .expect("create session from mnemonic");
    let changeset_json = session
        .export_changeset()
        .expect("export created session changeset");
    assert_eq!(changeset_json, create_result.changeset_json);
    (session, create_result.first_address)
}

fn funded_mnemonic_session() -> WalletSession {
    let (mut session, _) = create_mnemonic_session();
    fund_test_wallet(session.wallet_mut(), FUNDED_SESSION_SATS);
    session
}

fn session_lists_txid(session: &WalletSession, txid: &str) -> bool {
    session
        .get_transaction_list()
        .iter()
        .any(|row| row.txid == txid)
}

fn parent_with_pay_to_anchor() -> Transaction {
    Transaction {
        version: transaction::Version::TWO,
        lock_time: bitcoin::absolute::LockTime::ZERO,
        input: vec![TxIn {
            previous_output: OutPoint::new(Txid::from_byte_array([2u8; 32]), 0),
            ..Default::default()
        }],
        output: vec![TxOut {
            value: Amount::ZERO,
            script_pubkey: ScriptBuf::new_p2a(),
        }],
    }
}

fn lab_script_pubkey_hex(address: &str) -> String {
    let parsed_address = Address::from_str(address)
        .expect("lab address")
        .require_network(Network::Regtest)
        .expect("lab address is regtest");
    hex::encode(parsed_address.script_pubkey().as_bytes())
}

fn lab_foreign_utxo_json(address: &str) -> String {
    format!(
        r#"[{{"txid":"{LAB_FOREIGN_TXID_HEX}","vout":0,"amount_sats":{LAB_UTXO_SATS},"script_pubkey_hex":"{}","address":"{address}"}}]"#,
        lab_script_pubkey_hex(address)
    )
}

#[test]
fn session_create_from_mnemonic_reveals_first_address() {
    let (session, first_address) = create_mnemonic_session();
    assert!(!first_address.is_empty());
    assert_eq!(session.get_current_address(), first_address);
    assert_eq!(session.get_balance().total_sats, 0);
}

#[test]
fn session_get_new_address_changes_export() {
    let (mut session, first_address) = create_mnemonic_session();
    let changeset_before = session.export_changeset().expect("export before reveal");

    let next_address = session.get_new_address();
    assert_ne!(next_address, first_address);
    assert_eq!(session.get_current_address(), next_address);

    let changeset_after = session.export_changeset().expect("export after reveal");
    assert_ne!(
        changeset_after, changeset_before,
        "revealing the next address must change the session changeset"
    );
}

#[tokio::test]
async fn successful_sync_on_one_session_leaves_other_session_unchanged() {
    let (mut synced_session, changeset_before_sync) = open_empty_chain_session();
    let mut other_session = funded_mnemonic_session();
    let other_changeset_before = other_session
        .export_changeset()
        .expect("export other session before sync");
    let other_balance_before = other_session.get_balance().total_sats;

    let mut mock_client = MockSessionBlockchain::new();
    mock_client
        .expect_sync()
        .returning(|wallet, _now, _parallel| {
            Ok(confirmed_receive_update(wallet, FUNDED_SESSION_SATS))
        });

    synced_session
        .sync_wallet(&mock_client, SESSION_SYNC_PARALLEL_REQUESTS)
        .await
        .expect("successful sync on the first session");

    assert_eq!(
        synced_session.get_balance().confirmed_sats,
        FUNDED_SESSION_SATS
    );
    assert_ne!(
        synced_session
            .export_changeset()
            .expect("export synced session"),
        changeset_before_sync,
        "successful sync must update the session that synced"
    );
    assert_eq!(
        other_session
            .export_changeset()
            .expect("export other session after sync"),
        other_changeset_before,
        "successful sync on one session must not change the other changeset"
    );
    assert_eq!(
        other_session.get_balance().total_sats,
        other_balance_before,
        "successful sync on one session must not change the other balance"
    );
}

#[tokio::test]
async fn successful_full_scan_on_one_session_leaves_other_session_unchanged() {
    let (mut scanned_session, changeset_before_scan) = open_empty_chain_session();
    let mut other_session = funded_mnemonic_session();
    let other_changeset_before = other_session
        .export_changeset()
        .expect("export other session before full scan");
    let other_balance_before = other_session.get_balance().total_sats;

    let mut mock_client = MockSessionBlockchain::new();
    mock_client
        .expect_full_scan()
        .returning(|wallet, _stop_gap, _now, _parallel| {
            Ok(confirmed_receive_update(wallet, FUNDED_SESSION_SATS))
        });

    scanned_session
        .full_scan_wallet(
            &mock_client,
            SESSION_FULL_SCAN_STOP_GAP,
            SESSION_SYNC_PARALLEL_REQUESTS,
        )
        .await
        .expect("successful full scan on the first session");

    assert_eq!(
        scanned_session.get_balance().confirmed_sats,
        FUNDED_SESSION_SATS
    );
    assert_ne!(
        scanned_session
            .export_changeset()
            .expect("export scanned session"),
        changeset_before_scan,
        "successful full scan must update the session that scanned"
    );
    assert_eq!(
        other_session
            .export_changeset()
            .expect("export other session after full scan"),
        other_changeset_before,
        "successful full scan on one session must not change the other changeset"
    );
    assert_eq!(
        other_session.get_balance().total_sats,
        other_balance_before,
        "successful full scan on one session must not change the other balance"
    );
}

#[test]
fn two_sessions_reveal_independently() {
    let (mut session_a, _) = create_mnemonic_session();
    let pair_b = descriptors_for_test(DEFAULT_NETWORK, AddressType::Segwit);
    let mut session_b = WalletSession::open(
        &pair_b.external_descriptor,
        &pair_b.internal_descriptor,
        DEFAULT_NETWORK,
        "{}",
        true,
    )
    .expect("open second session");
    let export_b_before = session_b.export_changeset().expect("export session b");

    session_a.get_new_address();

    assert_eq!(
        session_b
            .export_changeset()
            .expect("export session b after a reveal"),
        export_b_before,
        "revealing on session A must not change session B"
    );
}

#[test]
fn session_prepare_and_sign_funded_send() {
    let mut session = funded_mnemonic_session();
    assert_eq!(session.get_balance().confirmed_sats, FUNDED_SESSION_SATS);
    assert_eq!(session.list_wallet_utxos().len(), 1);
    assert_eq!(session.get_transaction_list().len(), 1);

    let prepared = session
        .prepare_onchain_send(
            SESSION_SEND_RECIPIENT,
            SESSION_SEND_AMOUNT_SATS,
            SESSION_SEND_FEE_RATE,
            false,
            None,
        )
        .expect("prepare funded session send");
    assert!(!prepared.psbt_base64.is_empty());

    let signed_hex = session
        .sign_and_extract_transaction(
            &prepared.psbt_base64,
            TEST_MNEMONIC_12,
            DEFAULT_ADDRESS_TYPE,
            DEFAULT_ACCOUNT_ID,
        )
        .expect("sign funded session send");
    assert!(!signed_hex.is_empty());
}

#[test]
fn session_sign_funded_send_does_not_insert_until_apply() {
    let mut session = funded_mnemonic_session();
    let prepared = session
        .prepare_onchain_send(
            SESSION_SEND_RECIPIENT,
            SESSION_SEND_AMOUNT_SATS,
            SESSION_SEND_FEE_RATE,
            false,
            None,
        )
        .expect("prepare funded session send");
    let signed_hex = session
        .sign_and_extract_transaction(
            &prepared.psbt_base64,
            TEST_MNEMONIC_12,
            DEFAULT_ADDRESS_TYPE,
            DEFAULT_ACCOUNT_ID,
        )
        .expect("sign funded session send");
    let signed_txid = signed_transaction_txid(&signed_hex);

    assert!(
        !session_lists_txid(&session, &signed_txid),
        "signing must not insert the send transaction"
    );
    assert_eq!(session.list_wallet_utxos().len(), 1);
    assert_eq!(session.get_balance().confirmed_sats, FUNDED_SESSION_SATS);
}

#[test]
fn session_apply_signed_send_records_spend() {
    let mut session = funded_mnemonic_session();
    let funded_outpoint = session.list_wallet_utxos()[0].clone();
    let prepared = session
        .prepare_onchain_send(
            SESSION_SEND_RECIPIENT,
            SESSION_SEND_AMOUNT_SATS,
            SESSION_SEND_FEE_RATE,
            false,
            None,
        )
        .expect("prepare funded session send");
    let signed_hex = session
        .sign_and_extract_transaction(
            &prepared.psbt_base64,
            TEST_MNEMONIC_12,
            DEFAULT_ADDRESS_TYPE,
            DEFAULT_ACCOUNT_ID,
        )
        .expect("sign funded session send");
    let signed_txid = signed_transaction_txid(&signed_hex);

    session
        .apply_unconfirmed_funding_transaction(&signed_hex, FUNDING_CONFIRMATION_TIME)
        .expect("apply signed send");

    assert!(
        session_lists_txid(&session, &signed_txid),
        "applied send transaction must be visible to the session"
    );
    assert!(
        session
            .list_wallet_utxos()
            .iter()
            .all(|utxo| utxo.txid != funded_outpoint.txid || utxo.vout != funded_outpoint.vout),
        "spent funding output must leave the session UTXO set"
    );
    assert!(
        session.get_balance().total_sats < FUNDED_SESSION_SATS,
        "applied send must reduce the session balance"
    );
    session
        .prepare_onchain_send(
            SESSION_SEND_RECIPIENT,
            FUNDED_SESSION_SATS,
            SESSION_SEND_FEE_RATE,
            false,
            None,
        )
        .expect_err("second prepare must not reuse the spent funding output");
}

fn signed_transaction_txid(signed_hex: &str) -> String {
    let transaction: Transaction =
        deserialize_hex(signed_hex).expect("signed transaction hex must deserialize");
    transaction.compute_txid().to_string()
}

#[test]
fn session_sign_rejects_mismatched_mnemonic() {
    let mut session = funded_mnemonic_session();
    let prepared = session
        .prepare_onchain_send(
            SESSION_SEND_RECIPIENT,
            SESSION_SEND_AMOUNT_SATS,
            SESSION_SEND_FEE_RATE,
            false,
            None,
        )
        .expect("prepare funded session send");

    let error = session
        .sign_and_extract_transaction(
            &prepared.psbt_base64,
            TEST_MNEMONIC_24,
            DEFAULT_ADDRESS_TYPE,
            DEFAULT_ACCOUNT_ID,
        )
        .expect_err("a mnemonic that does not match the session descriptors must fail");
    assert_eq!(error.code(), CODE_SIGNING_KEY_MISMATCH);
}

#[test]
fn session_prepare_rejects_mainnet_address_on_testnet_session() {
    let mut session = funded_mnemonic_session();
    let error = session
        .prepare_onchain_send(
            SESSION_MAINNET_RECIPIENT,
            SESSION_SEND_AMOUNT_SATS,
            SESSION_SEND_FEE_RATE,
            false,
            None,
        )
        .expect_err("a testnet session must reject a mainnet destination");
    assert_eq!(error.code(), CODE_TRANSACTION);
}

#[test]
fn session_sign_funding_psbt_then_apply_inserts_unconfirmed() {
    let mut session = funded_mnemonic_session();
    let prepared = session
        .prepare_onchain_send(
            SESSION_SEND_RECIPIENT,
            SESSION_SEND_AMOUNT_SATS,
            SESSION_SEND_FEE_RATE,
            false,
            None,
        )
        .expect("prepare funded session send");

    let signed = session
        .sign_funding_psbt(
            &prepared.psbt_base64,
            TEST_MNEMONIC_12,
            DEFAULT_ADDRESS_TYPE,
            DEFAULT_ACCOUNT_ID,
        )
        .expect("sign funding psbt");
    assert!(
        signed.psbt_base64.parse::<bitcoin::Psbt>().is_ok(),
        "signed funding PSBT must stay parseable"
    );
    assert!(
        !session_lists_txid(&session, &signed.txid),
        "signing must not insert the funding transaction"
    );

    session
        .apply_unconfirmed_funding_transaction(&signed.raw_tx_hex, FUNDING_CONFIRMATION_TIME)
        .expect("apply unconfirmed funding");
    assert!(
        session_lists_txid(&session, &signed.txid),
        "applied funding transaction must be visible to the session"
    );
}

#[test]
fn session_sign_p2a_cpfp_child() {
    let mut session = funded_mnemonic_session();
    let parent = parent_with_pay_to_anchor();
    let child_hex = session
        .sign_p2a_cpfp_child(
            &serialize_hex(&parent),
            P2A_CHILD_FEE_RATE,
            TEST_MNEMONIC_12,
            DEFAULT_ADDRESS_TYPE,
            DEFAULT_ACCOUNT_ID,
        )
        .expect("sign P2A CPFP child");
    let child: Transaction = deserialize_hex(&child_hex).expect("child hex");
    assert_eq!(child.version, transaction::Version(3));
    assert!(
        child
            .input
            .iter()
            .any(|input| input.previous_output.txid == parent.compute_txid()),
        "child must spend the parent anchor"
    );
    assert!(is_pay_to_anchor_cpfp_child(&child));
}

#[test]
fn session_lab_draft_and_sign() {
    let (mut session, first_address) = create_mnemonic_session_on(BitcoinNetwork::Regtest);
    let utxos_json = lab_foreign_utxo_json(&first_address);
    let change_address = session
        .get_lab_change_address()
        .expect("lab change address");

    let draft = session
        .draft_lab_psbt_transaction(
            &utxos_json,
            LAB_PAYMENT_ADDRESS,
            LAB_PAYMENT_SATS,
            LAB_FEE_RATE,
            &change_address,
            false,
        )
        .expect("draft lab psbt");
    assert!(!draft.psbt_base64.is_empty());

    let signed = session
        .build_and_sign_lab_transaction(SessionLabSignParams {
            utxos_json: &utxos_json,
            to_address: LAB_PAYMENT_ADDRESS,
            amount_sats: LAB_PAYMENT_SATS,
            fee_rate_sat_per_vb: LAB_FEE_RATE,
            change_address: &change_address,
            apply_change_free_bump: false,
            mnemonic: TEST_MNEMONIC_12,
            address_type: DEFAULT_ADDRESS_TYPE,
            account_id: DEFAULT_ACCOUNT_ID,
        })
        .expect("build and sign lab transaction");
    assert!(!signed.signed_tx_hex.is_empty());
    assert!(signed.fee_sats > 0, "lab fee must be positive");
}

#[test]
fn session_lab_change_address_advances_after_change_output() {
    let (mut session, first_address) = create_mnemonic_session_on(BitcoinNetwork::Regtest);
    let utxos_json = lab_foreign_utxo_json(&first_address);
    let first_change_address = session
        .get_lab_change_address()
        .expect("first lab change address");

    let signed = session
        .build_and_sign_lab_transaction(SessionLabSignParams {
            utxos_json: &utxos_json,
            to_address: LAB_PAYMENT_ADDRESS,
            amount_sats: LAB_PAYMENT_SATS,
            fee_rate_sat_per_vb: LAB_FEE_RATE,
            change_address: &first_change_address,
            apply_change_free_bump: false,
            mnemonic: TEST_MNEMONIC_12,
            address_type: DEFAULT_ADDRESS_TYPE,
            account_id: DEFAULT_ACCOUNT_ID,
        })
        .expect("build and sign lab transaction with change");
    assert!(
        signed.has_change,
        "lab payment below the foreign UTXO must produce change"
    );

    let next_change_address = session
        .get_lab_change_address()
        .expect("lab change address after change output");
    assert_ne!(
        next_change_address, first_change_address,
        "a lab change output must reveal the next internal address"
    );
}
