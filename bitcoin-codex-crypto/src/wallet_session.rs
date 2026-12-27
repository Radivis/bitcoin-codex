//! Self-contained BDK wallet sessions.
//!
//! Used for sidecar probes and the committed crypto-worker wallet.
//! See `bitcoin-codex-crypto/docs/wallet-session-migration.md`.

use bdk_wallet::chain::Merge;
use bdk_wallet::{ChangeSet, KeychainKind, Update, Wallet};
use bitcoin::OutPoint;

use crate::blockchain::BlockchainClient;
use crate::error::CryptoError;
use crate::lab_psbt::{self, LabDraftPsbtOutcome, LabPrepareSendOutcome};
use crate::p2a_cpfp;
use crate::signing_keys;
use crate::sync;
use crate::transaction::{self, PrepareOnchainSendOutcome, SignedFundingPsbt, WalletUtxoRow};
use crate::types::{
    AddressType, BalanceInfo, BitcoinNetwork, CreateWalletResult, ExternalReceiveGap, SyncResult,
    TransactionDetails,
};
use crate::wallet;

/// Open a wallet from descriptors and persisted changeset.
pub fn open_wallet_from_descriptors(
    external_descriptor: &str,
    internal_descriptor: &str,
    network: BitcoinNetwork,
    changeset_json: &str,
    use_empty_chain: bool,
) -> Result<(Wallet, ChangeSet), CryptoError> {
    if use_empty_chain {
        let bdk_network = wallet::bdk_network_for_app(network);
        let mut wallet_instance = wallet::create_wallet_with_bdk_network(
            external_descriptor,
            internal_descriptor,
            bdk_network,
        )?;
        let initial_changeset = wallet_instance
            .take_staged()
            .ok_or_else(|| CryptoError::Wallet("new wallet has no staged changeset".to_string()))?;
        return Ok((wallet_instance, initial_changeset));
    }

    let changeset = wallet::deserialize_changeset(changeset_json)?;
    let wallet_instance = wallet::load_wallet(
        external_descriptor,
        internal_descriptor,
        network,
        changeset.clone(),
    )?;
    Ok((wallet_instance, changeset))
}

/// Lab send fields for a committed session. Signing keys stay off the session.
pub struct SessionLabSignParams<'a> {
    pub utxos_json: &'a str,
    pub to_address: &'a str,
    pub amount_sats: u64,
    pub fee_rate_sat_per_vb: f64,
    pub change_address: &'a str,
    pub apply_change_free_bump: bool,
    pub mnemonic: &'a str,
    pub address_type: AddressType,
    pub account_id: u32,
}

/// Watch-only BDK wallet plus the changeset accumulated for this session.
/// Descriptors are public. Signing keys are not stored here.
pub struct WalletSession {
    wallet: Wallet,
    accumulated_changeset: ChangeSet,
    network: BitcoinNetwork,
    external_descriptor: String,
    internal_descriptor: String,
}

impl WalletSession {
    pub fn create_from_mnemonic(
        mnemonic: &str,
        network: BitcoinNetwork,
        address_type: AddressType,
        account_id: u32,
    ) -> Result<(Self, CreateWalletResult), CryptoError> {
        let (create_wallet_result, wallet, accumulated_changeset) =
            wallet::create_wallet_from_mnemonic(mnemonic, network, address_type, account_id)?;
        let session = Self {
            wallet,
            accumulated_changeset,
            network,
            external_descriptor: create_wallet_result.external_descriptor.clone(),
            internal_descriptor: create_wallet_result.internal_descriptor.clone(),
        };
        Ok((session, create_wallet_result))
    }

    pub fn open(
        external_descriptor: &str,
        internal_descriptor: &str,
        network: BitcoinNetwork,
        changeset_json: &str,
        use_empty_chain: bool,
    ) -> Result<Self, CryptoError> {
        let (wallet, accumulated_changeset) = open_wallet_from_descriptors(
            external_descriptor,
            internal_descriptor,
            network,
            changeset_json,
            use_empty_chain,
        )?;
        Ok(Self {
            wallet,
            accumulated_changeset,
            network,
            external_descriptor: external_descriptor.to_string(),
            internal_descriptor: internal_descriptor.to_string(),
        })
    }

    pub fn wallet(&self) -> &Wallet {
        &self.wallet
    }

    pub fn wallet_mut(&mut self) -> &mut Wallet {
        &mut self.wallet
    }

    pub fn network(&self) -> BitcoinNetwork {
        self.network
    }

    pub fn get_balance(&self) -> BalanceInfo {
        wallet::get_balance(&self.wallet)
    }

    /// Merge any staged wallet delta into the session changeset and serialize.
    pub fn export_changeset(&mut self) -> Result<String, CryptoError> {
        self.accumulate_staged_changes();
        wallet::serialize_changeset(&self.accumulated_changeset)
    }

    pub fn sync_result(&mut self) -> Result<SyncResult, CryptoError> {
        Ok(SyncResult {
            balance: self.get_balance(),
            changeset_json: self.export_changeset()?,
        })
    }

    /// Reveal the next external address (native tests and future session APIs).
    pub fn reveal_next_external_address(&mut self) -> String {
        self.get_new_address()
    }

    pub fn get_new_address(&mut self) -> String {
        let address = wallet::get_new_address(&mut self.wallet);
        self.accumulate_staged_changes();
        address
    }

    pub fn get_current_address(&self) -> String {
        wallet::get_current_address(&self.wallet)
    }

    pub fn get_external_receive_gap(&self) -> ExternalReceiveGap {
        wallet::external_receive_gap(&self.wallet)
    }

    pub fn get_local_chain_tip_height(&self) -> u32 {
        wallet::local_chain_tip_height(&self.wallet)
    }

    pub fn list_wallet_utxos(&self) -> Vec<WalletUtxoRow> {
        wallet::list_wallet_utxos(&self.wallet)
    }

    pub fn get_transaction_list(&self) -> Vec<TransactionDetails> {
        wallet::get_transaction_list(&self.wallet)
    }

    pub fn prepare_onchain_send(
        &mut self,
        to_address: &str,
        amount_sats: u64,
        fee_rate_sat_per_vb: f64,
        apply_change_free_bump: bool,
        selected_outpoints: Option<&[OutPoint]>,
    ) -> Result<PrepareOnchainSendOutcome, CryptoError> {
        let outcome = transaction::prepare_onchain_send(
            &mut self.wallet,
            to_address,
            amount_sats,
            fee_rate_sat_per_vb,
            self.network.into(),
            apply_change_free_bump,
            selected_outpoints,
        )?;
        self.accumulate_staged_changes();
        Ok(outcome)
    }

    pub fn build_transaction(
        &mut self,
        to_address: &str,
        amount_sats: u64,
        fee_rate_sat_per_vb: f64,
    ) -> Result<String, CryptoError> {
        let outcome =
            self.prepare_onchain_send(to_address, amount_sats, fee_rate_sat_per_vb, false, None)?;
        Ok(outcome.psbt_base64)
    }

    pub fn sign_and_extract_transaction(
        &mut self,
        psbt_base64: &str,
        mnemonic: &str,
        address_type: AddressType,
        account_id: u32,
    ) -> Result<String, CryptoError> {
        let mut psbt: bitcoin::Psbt =
            psbt_base64
                .parse()
                .map_err(|err: bitcoin::psbt::PsbtParseError| {
                    CryptoError::Transaction(err.to_string())
                })?;
        self.with_signing_keys(mnemonic, address_type, account_id, |wallet| {
            transaction::sign_transaction(wallet, &mut psbt)?;
            Ok(())
        })?;
        let signed_transaction = transaction::extract_transaction(psbt)?;
        Ok(bitcoin::consensus::encode::serialize_hex(
            &signed_transaction,
        ))
    }

    pub fn sign_funding_psbt(
        &mut self,
        psbt_base64: &str,
        mnemonic: &str,
        address_type: AddressType,
        account_id: u32,
    ) -> Result<SignedFundingPsbt, CryptoError> {
        self.with_signing_keys(mnemonic, address_type, account_id, |wallet| {
            transaction::sign_funding_psbt(wallet, psbt_base64)
        })
    }

    pub fn apply_unconfirmed_funding_transaction(
        &mut self,
        raw_tx_hex: &str,
        last_seen_unix_seconds: u64,
    ) -> Result<(), CryptoError> {
        transaction::apply_unconfirmed_funding_transaction(
            &mut self.wallet,
            raw_tx_hex,
            last_seen_unix_seconds,
        )?;
        self.accumulate_staged_changes();
        Ok(())
    }

    pub fn sign_p2a_cpfp_child(
        &mut self,
        parent_tx_hex: &str,
        effective_fee_rate_sat_per_vb: f64,
        mnemonic: &str,
        address_type: AddressType,
        account_id: u32,
    ) -> Result<String, CryptoError> {
        let signed = self.with_signing_keys(mnemonic, address_type, account_id, |wallet| {
            p2a_cpfp::sign_p2a_cpfp_child(wallet, parent_tx_hex, effective_fee_rate_sat_per_vb)
        })?;
        self.accumulate_staged_changes();
        Ok(signed)
    }

    pub fn get_lab_change_address(&self) -> Result<String, CryptoError> {
        self.require_lab_descriptors()?;
        let next_internal_index = self.wallet.next_derivation_index(KeychainKind::Internal);
        Ok(self
            .wallet
            .peek_address(KeychainKind::Internal, next_internal_index)
            .address
            .to_string())
    }

    pub fn draft_lab_psbt_transaction(
        &mut self,
        utxos_json: &str,
        to_address: &str,
        amount_sats: u64,
        fee_rate_sat_per_vb: f64,
        change_address: &str,
        apply_change_free_bump: bool,
    ) -> Result<LabDraftPsbtOutcome, CryptoError> {
        self.require_lab_descriptors()?;
        let outcome = lab_psbt::prepare_lab_psbt_draft(
            &mut self.wallet,
            utxos_json,
            to_address,
            amount_sats,
            fee_rate_sat_per_vb,
            change_address,
            apply_change_free_bump,
        )?;
        self.accumulate_staged_changes();
        Ok(outcome)
    }

    pub fn build_and_sign_lab_transaction(
        &mut self,
        params: SessionLabSignParams<'_>,
    ) -> Result<LabPrepareSendOutcome, CryptoError> {
        self.require_lab_descriptors()?;
        let outcome = self.with_signing_keys(
            params.mnemonic,
            params.address_type,
            params.account_id,
            |wallet| {
                lab_psbt::prepare_build_and_sign_lab_transaction(
                    wallet,
                    params.utxos_json,
                    params.to_address,
                    params.amount_sats,
                    params.fee_rate_sat_per_vb,
                    params.change_address,
                    params.apply_change_free_bump,
                )
            },
        )?;
        self.accumulate_staged_changes();
        if outcome.has_change {
            let revealed_change_address = self
                .wallet
                .reveal_next_address(KeychainKind::Internal)
                .address
                .to_string();
            debug_assert_eq!(revealed_change_address, params.change_address);
            self.accumulate_staged_changes();
        }
        Ok(outcome)
    }

    /// Stage a local confirmed credit. Does not broadcast. Call [`Self::export_changeset`] after.
    pub fn stage_synthetic_confirmed_receive(
        &mut self,
        amount_sats: u64,
    ) -> Result<(), CryptoError> {
        crate::synthetic_confirmed_receive::stage_synthetic_confirmed_receive(
            &mut self.wallet,
            amount_sats,
        )
    }

    /// Incremental sync against a blockchain client.
    pub async fn sync_wallet(
        &mut self,
        client: &dyn BlockchainClient,
        parallel_requests: usize,
    ) -> Result<(), CryptoError> {
        let now = crate::current_unix_time();
        wallet::ensure_current_external_address(&mut self.wallet);
        let update = client.sync(&self.wallet, now, parallel_requests).await?;
        self.apply_esplora_update(update)
    }

    /// Full scan against a blockchain client.
    pub async fn full_scan_wallet(
        &mut self,
        client: &dyn BlockchainClient,
        stop_gap: usize,
        parallel_requests: usize,
    ) -> Result<(), CryptoError> {
        let now = crate::current_unix_time();
        let update = client
            .full_scan(&self.wallet, stop_gap, now, parallel_requests)
            .await?;
        self.apply_esplora_update(update)
    }

    /// Apply an Esplora update after checking that the server serves this session's network.
    pub fn apply_esplora_update(&mut self, update: Update) -> Result<(), CryptoError> {
        sync::apply_esplora_update(&mut self.wallet, Some(self.network), update)
    }

    fn accumulate_staged_changes(&mut self) {
        if let Some(staged_changeset) = self.wallet.take_staged() {
            self.accumulated_changeset.merge(staged_changeset);
        }
    }

    fn with_signing_keys<F, R>(
        &mut self,
        mnemonic: &str,
        address_type: AddressType,
        account_id: u32,
        operation: F,
    ) -> Result<R, CryptoError>
    where
        F: FnOnce(&mut Wallet) -> Result<R, CryptoError>,
    {
        signing_keys::with_signing_keys(
            &mut self.wallet,
            mnemonic,
            self.network,
            address_type,
            account_id,
            operation,
        )
    }

    fn require_lab_descriptors(&self) -> Result<(), CryptoError> {
        if self.external_descriptor.is_empty() || self.internal_descriptor.is_empty() {
            return Err(CryptoError::Wallet(
                "No wallet loaded for lab. Load wallet first.".to_string(),
            ));
        }
        Ok(())
    }
}
