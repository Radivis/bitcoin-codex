use std::cell::{Cell, RefCell};

use bdk_wallet::Wallet as BdkWallet;
use bitcoin::Txid;
use wasm_bindgen::prelude::*;

/// Current Unix time in seconds. Used for sync/full_scan request building so production and tests use the same `_at(now)` API.
pub(crate) fn current_unix_time() -> u64 {
    #[cfg(target_arch = "wasm32")]
    {
        (js_sys::Date::now() / 1000.0) as u64
    }
    #[cfg(not(target_arch = "wasm32"))]
    {
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .expect("system time before UNIX_EPOCH")
            .as_secs()
    }
}

pub mod address_input;
pub mod blockchain;
pub mod descriptors;
pub mod error;
use crate::error::{
    CODE_SCAN_ABORTED, CODE_WALLET_ALREADY_BORROWED, CODE_WALLET_NOT_LOADED_FOR_LAB, CryptoError,
    MSG_SCAN_ABORTED, MSG_WALLET_ALREADY_BORROWED, MSG_WALLET_NOT_LOADED_FOR_LAB,
    MapDisplayErrToJs, wasm_crypto_error,
};
pub mod esplora;
pub mod esplora_network_identity;
pub mod esplora_tx_anchor_reconcile;
pub mod lab;
pub mod lab_entity_wallet;
pub mod lab_psbt;
pub mod mnemonic;
pub mod p2a_cpfp;
pub mod signing_keys;
pub mod sync;
pub mod synthetic_confirmed_receive;
#[cfg(test)]
mod tests;
pub mod transaction;
pub mod types;
pub mod validation;
pub mod wallet;
pub mod wallet_session;

#[wasm_bindgen(start)]
pub fn init() {
    console_error_panic_hook::set_once();
}

// ---------------------------------------------------------------------------
// Mnemonic / descriptor wrappers (Phase 3)
// ---------------------------------------------------------------------------

#[wasm_bindgen]
pub fn generate_mnemonic(word_count: u32) -> Result<String, JsValue> {
    mnemonic::generate_mnemonic(word_count).map_err(Into::into)
}

#[wasm_bindgen]
pub fn validate_mnemonic(mnemonic_str: &str) -> Result<bool, JsValue> {
    match mnemonic::validate_mnemonic(mnemonic_str) {
        Ok(()) => Ok(true),
        Err(_) => Ok(false),
    }
}

/// Same parser the signer uses for a send destination. Returns false for an unknown network.
#[wasm_bindgen]
pub fn bitcoin_address_is_valid(raw: &str, network: &str) -> bool {
    let Ok(bitcoin_network) = network.parse::<types::BitcoinNetwork>() else {
        return false;
    };
    address_input::parse_bitcoin_address(raw, bitcoin::Network::from(bitcoin_network)).is_ok()
}

#[wasm_bindgen]
pub fn derive_descriptors(
    mnemonic_str: &str,
    network: &str,
    address_type: &str,
    account_id: u32,
) -> Result<JsValue, JsValue> {
    let bitcoin_network = network
        .parse::<types::BitcoinNetwork>()
        .map_err(JsValue::from)?;
    let address_type_enum = address_type
        .parse::<types::AddressType>()
        .map_err(JsValue::from)?;

    let descriptor_pair = descriptors::derive_descriptors(
        mnemonic_str,
        bitcoin_network,
        address_type_enum,
        account_id,
    )
    .map_err(JsValue::from)?;

    serde_wasm_bindgen::to_value(&descriptor_pair).map_display_err_to_js()
}

/// Public form of a descriptor (no private keys, with key origin and checksum).
#[wasm_bindgen]
pub fn public_descriptor_from_private(descriptor: &str) -> Result<String, JsValue> {
    descriptors::public_descriptor_from_private(descriptor).map_err(Into::into)
}

// ---------------------------------------------------------------------------
// Wallet wrappers
// ---------------------------------------------------------------------------

/// Create a descriptor-wallet changeset without opening a `WalletSession`.
#[wasm_bindgen]
pub fn create_wallet_without_activating(
    mnemonic_str: &str,
    network: &str,
    address_type: &str,
    account_id: u32,
) -> Result<JsValue, JsValue> {
    let bitcoin_network = network
        .parse::<types::BitcoinNetwork>()
        .map_err(JsValue::from)?;
    let address_type_enum = address_type
        .parse::<types::AddressType>()
        .map_err(JsValue::from)?;
    let (create_wallet_result, _bdk_wallet, _initial_changeset) =
        wallet::create_wallet_from_mnemonic(
            mnemonic_str,
            bitcoin_network,
            address_type_enum,
            account_id,
        )
        .map_err(JsValue::from)?;
    serde_wasm_bindgen::to_value(&create_wallet_result).map_display_err_to_js()
}

// ---------------------------------------------------------------------------
// Sync & transaction wrappers
// ---------------------------------------------------------------------------
//
// Sync behavior: we rely on BDK for reorg/duplicate handling; empty update is
// safe (apply_update is all-or-nothing per call). Use full_scan after
// create/import; use sync_wallet for incremental updates.
// The sync module (sync::sync_wallet / full_scan_wallet) is used by tests with
// a mock BlockchainClient; the WASM entrypoints here use EsploraClient directly.

const PARALLEL_REQUESTS: usize = 5;
/// Full scan is bursty; lower concurrency reduces 429s on public Esplora hosts.
const FULL_SCAN_PARALLEL_REQUESTS: usize = 2;

fn to_js<T: serde::Serialize>(value: &T) -> Result<JsValue, JsValue> {
    serde_wasm_bindgen::to_value(value).map_display_err_to_js()
}

/// Post-sync reconcile after incremental `bdk_esplora` sync; runs the repair job
/// only when Esplora reports confirmed anchors for txs BDK still has unconfirmed.
///
/// See `docs/esplora-bdk-anchor-reconcile.md`.
const ANCHOR_RECONCILE_MAX_PASSES: usize = 2;

/// One Esplora scan of a [`WalletSession`]. The start generation stays on this
/// token so a later scan of the same session cannot overwrite it.
struct InFlightWalletScan<'session> {
    wallet_session: &'session WalletSession,
    started_scan_generation: u64,
}

impl<'session> InFlightWalletScan<'session> {
    fn begin(wallet_session: &'session WalletSession) -> Self {
        Self {
            wallet_session,
            started_scan_generation: wallet_session.scan_generation.get(),
        }
    }

    fn wallet_session(&self) -> &WalletSession {
        self.wallet_session
    }

    fn reject_if_aborted(&self) -> Result<(), JsValue> {
        if sync::scan_apply_is_current(
            self.started_scan_generation,
            self.wallet_session.scan_generation.get(),
        ) {
            return Ok(());
        }
        Err(wasm_crypto_error(CODE_SCAN_ABORTED, MSG_SCAN_ABORTED))
    }
}

async fn apply_esplora_anchor_reconcile_passes_on_wallet(
    esplora_client: &esplora::EsploraClient,
    in_flight_scan: &InFlightWalletScan<'_>,
) -> Result<(), JsValue> {
    for _ in 0..ANCHOR_RECONCILE_MAX_PASSES {
        in_flight_scan.reject_if_aborted()?;
        let snapshot = in_flight_scan
            .wallet_session()
            .with_session(|session| wallet_anchor_reconcile_snapshot(session.wallet()))?;
        let reconcile_step = reconcile_step_from_snapshot(esplora_client, snapshot).await;
        in_flight_scan.reject_if_aborted()?;
        match reconcile_step? {
            AnchorReconcileStep::Done => break,
            AnchorReconcileStep::Retry => {
                // `/tx` may still be incomplete on this pass while a later fetch (or the
                // stuck check) already sees a full confirmed anchor. Keep remaining passes
                // so we can apply once Esplora returns complete metadata.
                if stuck_esplora_confirmed_untrusted_receives_for_wallet(
                    esplora_client,
                    in_flight_scan,
                )
                .await?
                .is_empty()
                {
                    return Ok(());
                }
            }
            AnchorReconcileStep::Apply(reconcile_update) => {
                in_flight_scan.reject_if_aborted()?;
                in_flight_scan
                    .wallet_session()
                    .with_session_mut(|session| {
                        sync::apply_update(session.wallet_mut(), reconcile_update)
                            .map_err(JsValue::from)
                    })??;
                if stuck_esplora_confirmed_untrusted_receives_for_wallet(
                    esplora_client,
                    in_flight_scan,
                )
                .await?
                .is_empty()
                {
                    return Ok(());
                }
            }
        }
    }

    let stuck_txids =
        stuck_esplora_confirmed_untrusted_receives_for_wallet(esplora_client, in_flight_scan)
            .await?;
    if !stuck_txids.is_empty() {
        let pending_sats = in_flight_scan
            .wallet_session()
            .with_session(|session| session.wallet().balance().untrusted_pending.to_sat())?;
        return Err(stuck_untrusted_receives_error(pending_sats, &stuck_txids));
    }

    Ok(())
}

struct WalletAnchorReconcileSnapshot {
    unconfirmed_txids: Vec<Txid>,
    local_chain_tip: bdk_wallet::chain::local_chain::CheckPoint,
}

enum AnchorReconcileStep {
    Done,
    Retry,
    Apply(bdk_wallet::Update),
}

fn wallet_anchor_reconcile_snapshot(wallet: &BdkWallet) -> WalletAnchorReconcileSnapshot {
    WalletAnchorReconcileSnapshot {
        unconfirmed_txids: esplora_tx_anchor_reconcile::list_txids_for_anchor_reconcile(wallet)
            .into_iter()
            .collect(),
        local_chain_tip: wallet.local_chain().tip().clone(),
    }
}

async fn reconcile_step_from_snapshot(
    esplora_client: &esplora::EsploraClient,
    snapshot: WalletAnchorReconcileSnapshot,
) -> Result<AnchorReconcileStep, JsValue> {
    if snapshot.unconfirmed_txids.is_empty() {
        return Ok(AnchorReconcileStep::Done);
    }

    let Some(reconcile_update) =
        esplora_tx_anchor_reconcile::build_anchor_and_chain_reconcile_update(
            &snapshot.local_chain_tip,
            esplora_client.inner(),
            &snapshot.unconfirmed_txids,
        )
        .await
        .map_err(JsValue::from)?
    else {
        return Ok(AnchorReconcileStep::Retry);
    };

    Ok(AnchorReconcileStep::Apply(reconcile_update))
}

async fn stuck_esplora_confirmed_untrusted_receives_for_wallet(
    esplora_client: &esplora::EsploraClient,
    in_flight_scan: &InFlightWalletScan<'_>,
) -> Result<Vec<Txid>, JsValue> {
    let unconfirmed_unspent_txids = in_flight_scan.wallet_session().with_session(|session| {
        esplora_tx_anchor_reconcile::unconfirmed_unspent_txids(session.wallet())
    })?;
    let confirmed_txids =
        filter_esplora_confirmed_unspent_txids(esplora_client, unconfirmed_unspent_txids).await;
    in_flight_scan.reject_if_aborted()?;
    confirmed_txids
}

async fn filter_esplora_confirmed_unspent_txids(
    esplora_client: &esplora::EsploraClient,
    unconfirmed_unspent_txids: impl IntoIterator<Item = Txid>,
) -> Result<Vec<Txid>, JsValue> {
    let unconfirmed_unspent_txids: Vec<_> = unconfirmed_unspent_txids.into_iter().collect();
    esplora_tx_anchor_reconcile::filter_esplora_confirmed_txids(
        esplora_client.inner(),
        &unconfirmed_unspent_txids,
    )
    .await
    .map_err(JsValue::from)
}

fn stuck_untrusted_receives_error(pending_sats: u64, stuck_txids: &[Txid]) -> JsValue {
    JsValue::from(CryptoError::Blockchain(format!(
        "Esplora-confirmed receives remain untrusted pending ({pending_sats} sats; txids: {}) after anchor+chain reconcile",
        stuck_txids
            .iter()
            .map(ToString::to_string)
            .collect::<Vec<_>>()
            .join(", "),
    )))
}

/// Broadcast a signed transaction via an Esplora server.
///
/// Takes the raw transaction hex and Esplora URL, returns the txid string.
#[wasm_bindgen]
pub async fn broadcast_transaction(raw_tx_hex: &str, esplora_url: &str) -> Result<String, JsValue> {
    let tx_bytes = bitcoin::consensus::encode::deserialize_hex::<bitcoin::Transaction>(raw_tx_hex)
        .map_display_err_to_js()?;

    let esplora_client = esplora::EsploraClient::for_sync(esplora_url).map_err(JsValue::from)?;

    use crate::blockchain::BlockchainClient;
    let txid = esplora_client
        .broadcast(&tx_bytes)
        .await
        .map_err(JsValue::from)?;

    Ok(txid.to_string())
}

// ---------------------------------------------------------------------------
// Lab build and sign (wallet-based, PSBT path)
// ---------------------------------------------------------------------------

/// Inputs for [`WalletSession::build_and_sign_lab_transaction`]. The WASM export receives this as one object.
#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BuildAndSignLabTransactionParams {
    pub utxos_json: String,
    pub to_address: String,
    pub amount_sats: u64,
    pub fee_rate_sat_per_vb: f64,
    pub change_address: String,
    pub apply_change_free_bump: bool,
    pub mnemonic: String,
    pub address_type: String,
    pub account_id: u32,
}

// ---------------------------------------------------------------------------
// Lab entity wallet (ephemeral BDK)
// ---------------------------------------------------------------------------

/// Create a simulated lab-entity wallet from mnemonic. Does not touch any `WalletSession`.
#[wasm_bindgen]
pub fn create_lab_entity_wallet(
    mnemonic_str: &str,
    network: &str,
    address_type: &str,
    account_id: u32,
) -> Result<JsValue, JsValue> {
    let bitcoin_network = network
        .parse::<types::BitcoinNetwork>()
        .map_err(JsValue::from)?;
    let address_type_enum = address_type
        .parse::<types::AddressType>()
        .map_err(JsValue::from)?;
    let entity_wallet_result = lab_entity_wallet::create_lab_entity_wallet(
        mnemonic_str,
        bitcoin_network,
        address_type_enum,
        account_id,
    )
    .map_err(JsValue::from)?;
    serde_wasm_bindgen::to_value(&entity_wallet_result).map_display_err_to_js()
}

/// Last revealed external address for mining coinbase to a lab entity.
#[wasm_bindgen]
pub fn lab_entity_get_current_external_address(
    mnemonic_str: &str,
    changeset_json: &str,
    network: &str,
    address_type: &str,
    account_id: u32,
) -> Result<String, JsValue> {
    let bitcoin_network = network
        .parse::<types::BitcoinNetwork>()
        .map_err(JsValue::from)?;
    let address_type_enum = address_type
        .parse::<types::AddressType>()
        .map_err(JsValue::from)?;
    lab_entity_wallet::lab_entity_get_current_external_address(
        mnemonic_str,
        changeset_json,
        bitcoin_network,
        address_type_enum,
        account_id,
    )
    .map_err(JsValue::from)
}

/// Reveal next external address; returns JSON `{ address, changeset_json }`.
#[wasm_bindgen]
pub fn lab_entity_reveal_next_external_address(
    mnemonic_str: &str,
    changeset_json: &str,
    network: &str,
    address_type: &str,
    account_id: u32,
) -> Result<JsValue, JsValue> {
    let bitcoin_network = network
        .parse::<types::BitcoinNetwork>()
        .map_err(JsValue::from)?;
    let address_type_enum = address_type
        .parse::<types::AddressType>()
        .map_err(JsValue::from)?;
    let (address, changeset_json) = lab_entity_wallet::lab_entity_reveal_next_external_address(
        mnemonic_str,
        changeset_json,
        bitcoin_network,
        address_type_enum,
        account_id,
    )
    .map_err(JsValue::from)?;
    #[derive(serde::Serialize)]
    struct RevealResult {
        address: String,
        changeset_json: String,
    }
    serde_wasm_bindgen::to_value(&RevealResult {
        address,
        changeset_json,
    })
    .map_display_err_to_js()
}

/// Draft an unsigned lab PSBT for a lab entity (dust / change-free metadata; no persisted changes).
#[wasm_bindgen]
#[allow(clippy::too_many_arguments)] // wasm_bindgen exposes a flat JS API; arity stays fixed for WASM ABI.
pub fn lab_entity_draft_psbt_transaction(
    mnemonic_str: &str,
    changeset_json: &str,
    network: &str,
    address_type: &str,
    account_id: u32,
    utxos_json: &str,
    to_address: &str,
    amount_sats: u64,
    fee_rate_sat_per_vb: f64,
) -> Result<JsValue, JsValue> {
    let bitcoin_network = network
        .parse::<types::BitcoinNetwork>()
        .map_err(JsValue::from)?;
    let address_type_enum = address_type
        .parse::<types::AddressType>()
        .map_err(JsValue::from)?;
    let draft_psbt_result = lab_entity_wallet::lab_entity_draft_psbt_transaction(
        lab_entity_wallet::LabEntityDraftArgs {
            mnemonic: mnemonic_str,
            changeset_json,
            network: bitcoin_network,
            address_type: address_type_enum,
            account_id,
            utxos_json,
            to_address,
            amount_sats,
            fee_rate_sat_per_vb,
        },
    )
    .map_err(JsValue::from)?;
    serde_wasm_bindgen::to_value(&draft_psbt_result).map_display_err_to_js()
}

/// Build and sign a lab mempool tx for a lab entity. Returns JSON including updated `changeset_json`.
#[wasm_bindgen]
#[allow(clippy::too_many_arguments)] // wasm_bindgen exposes a flat JS API; arity stays fixed for WASM ABI.
pub fn lab_entity_build_and_sign_transaction(
    mnemonic_str: &str,
    changeset_json: &str,
    network: &str,
    address_type: &str,
    account_id: u32,
    utxos_json: &str,
    to_address: &str,
    amount_sats: u64,
    fee_rate_sat_per_vb: f64,
    apply_change_free_bump: bool,
) -> Result<JsValue, JsValue> {
    let bitcoin_network = network
        .parse::<types::BitcoinNetwork>()
        .map_err(JsValue::from)?;
    let address_type_enum = address_type
        .parse::<types::AddressType>()
        .map_err(JsValue::from)?;
    let build_sign_result = lab_entity_wallet::lab_entity_build_and_sign_transaction(
        lab_entity_wallet::LabEntityBuildSignArgs {
            mnemonic: mnemonic_str,
            changeset_json,
            network: bitcoin_network,
            address_type: address_type_enum,
            account_id,
            utxos_json,
            to_address,
            amount_sats,
            fee_rate_sat_per_vb,
            apply_change_free_bump,
        },
    )
    .map_err(JsValue::from)?;
    serde_wasm_bindgen::to_value(&build_sign_result).map_display_err_to_js()
}

// ---------------------------------------------------------------------------
// Wallet session handle (see wallet_session.rs)
// ---------------------------------------------------------------------------

#[wasm_bindgen]
pub struct WalletSession {
    session: RefCell<wallet_session::WalletSession>,
    scan_generation: Cell<u64>,
}

impl WalletSession {
    fn with_session<R>(
        &self,
        operation: impl FnOnce(&wallet_session::WalletSession) -> R,
    ) -> Result<R, JsValue> {
        let session = self.session.try_borrow().map_err(|_| {
            wasm_crypto_error(CODE_WALLET_ALREADY_BORROWED, MSG_WALLET_ALREADY_BORROWED)
        })?;
        Ok(operation(&session))
    }

    fn with_session_mut<R>(
        &self,
        operation: impl FnOnce(&mut wallet_session::WalletSession) -> R,
    ) -> Result<R, JsValue> {
        let mut session = self.session.try_borrow_mut().map_err(|_| {
            wasm_crypto_error(CODE_WALLET_ALREADY_BORROWED, MSG_WALLET_ALREADY_BORROWED)
        })?;
        Ok(operation(&mut session))
    }
}

#[wasm_bindgen]
impl WalletSession {
    /// Open a session from descriptors and a changeset JSON.
    ///
    /// The session is watch-only. Signing methods install keys from the mnemonic for
    /// that call, then clear them.
    ///
    /// When `use_empty_chain` is true, the wallet is created fresh with the same descriptors
    /// (ignoring `changeset_json`) so the next sync uses the correct chain genesis. The UI
    /// uses this only as a **fallback** after a normal load fails (network/genesis mismatch or
    /// unloadable changeset), not for every testnet load — otherwise switching networks would
    /// discard persisted tx state. A changeset that only loads as testnet3 fails with
    /// `Network mismatch`, so this fallback replaces it with an empty testnet4 chain.
    /// For that fallback on testnet, BDK's Testnet4 matches
    /// default Esplora. BDK's load returns None for an empty changeset, so we use create +
    /// take_staged instead of load.
    #[wasm_bindgen(constructor)]
    pub fn new(
        external_descriptor: &str,
        internal_descriptor: &str,
        network: &str,
        changeset_json: &str,
        use_empty_chain: bool,
    ) -> Result<WalletSession, JsValue> {
        let bitcoin_network = network
            .parse::<types::BitcoinNetwork>()
            .map_err(JsValue::from)?;
        let session = wallet_session::WalletSession::open(
            external_descriptor,
            internal_descriptor,
            bitcoin_network,
            changeset_json,
            use_empty_chain,
        )
        .map_err(JsValue::from)?;
        Ok(WalletSession {
            session: RefCell::new(session),
            scan_generation: Cell::new(0),
        })
    }

    /// Bumps the scan generation so an in-flight Esplora update is discarded.
    /// Does not take the session borrow, so persist can abort during scan HTTP.
    pub fn bump_scan_generation(&self) -> u64 {
        let next_generation = self.scan_generation.get().wrapping_add(1);
        self.scan_generation.set(next_generation);
        next_generation
    }

    pub fn create_from_mnemonic(
        mnemonic: &str,
        network: &str,
        address_type: &str,
        account_id: u32,
    ) -> Result<WalletSession, JsValue> {
        let bitcoin_network = network
            .parse::<types::BitcoinNetwork>()
            .map_err(JsValue::from)?;
        let address_type_enum = address_type
            .parse::<types::AddressType>()
            .map_err(JsValue::from)?;
        let (session, _create_wallet_result) = wallet_session::WalletSession::create_from_mnemonic(
            mnemonic,
            bitcoin_network,
            address_type_enum,
            account_id,
        )
        .map_err(JsValue::from)?;
        Ok(WalletSession {
            session: RefCell::new(session),
            scan_generation: Cell::new(0),
        })
    }

    pub fn get_new_address(&self) -> Result<String, JsValue> {
        self.with_session_mut(|session| session.get_new_address())
    }

    pub fn get_current_address(&self) -> Result<String, JsValue> {
        self.with_session(|session| session.get_current_address())
    }

    pub fn get_external_receive_gap(&self) -> Result<JsValue, JsValue> {
        to_js(&self.with_session(|session| session.get_external_receive_gap())?)
    }

    pub fn get_local_chain_tip_height(&self) -> Result<u32, JsValue> {
        self.with_session(|session| session.get_local_chain_tip_height())
    }

    pub fn list_wallet_utxos(&self) -> Result<JsValue, JsValue> {
        to_js(&self.with_session(|session| session.list_wallet_utxos())?)
    }

    pub fn get_transaction_list(&self) -> Result<JsValue, JsValue> {
        to_js(&self.with_session(|session| session.get_transaction_list())?)
    }

    /// Prepare an on-chain send: applies dust UX clamp; change-free bump only when
    /// `apply_change_free_bump` is true (after user confirms in the UI).
    /// Returns JSON including `change_free_bump_available`, `change_free_max_sats`.
    /// Optional `selected_outpoints_json`: JSON array of `{ txid, vout }` for manual coin control.
    pub fn prepare_onchain_send_transaction(
        &self,
        to_address: &str,
        amount_sats: u64,
        fee_rate_sat_per_vb: f64,
        apply_change_free_bump: bool,
        selected_outpoints_json: Option<String>,
    ) -> Result<JsValue, JsValue> {
        let parsed_outpoints =
            transaction::parse_selected_outpoints_json(selected_outpoints_json.as_deref())
                .map_err(JsValue::from)?;
        let outcome = self.with_session_mut(|session| {
            session.prepare_onchain_send(
                to_address,
                amount_sats,
                fee_rate_sat_per_vb,
                apply_change_free_bump,
                parsed_outpoints.as_deref(),
            )
        })??;
        to_js(&outcome)
    }

    /// Build a transaction from this session.
    ///
    /// Returns the PSBT serialized as a base64 string.
    /// Prefer [`WalletSession::prepare_onchain_send_transaction`] for UX adjustments; this uses
    /// the same preparation and returns only the PSBT string.
    pub fn build_transaction(
        &self,
        to_address: &str,
        amount_sats: u64,
        fee_rate_sat_per_vb: f64,
    ) -> Result<String, JsValue> {
        self.with_session_mut(|session| {
            session.build_transaction(to_address, amount_sats, fee_rate_sat_per_vb)
        })?
        .map_err(JsValue::from)
    }

    /// Sign a PSBT and extract the finalized transaction.
    ///
    /// Takes a PSBT as base64 string, returns the signed raw transaction as hex.
    pub fn sign_and_extract_transaction(
        &self,
        psbt_base64: &str,
        mnemonic: &str,
        address_type: &str,
        account_id: u32,
    ) -> Result<String, JsValue> {
        let address_type_enum = parse_session_address_type(address_type)?;
        self.with_session_mut(|session| {
            session.sign_and_extract_transaction(
                psbt_base64,
                mnemonic,
                address_type_enum,
                account_id,
            )
        })?
        .map_err(JsValue::from)
    }

    /// Sign a PSBT and return the finalized PSBT plus the raw transaction.
    /// Does not broadcast and does not insert the transaction into the wallet.
    pub fn sign_funding_psbt(
        &self,
        psbt_base64: &str,
        mnemonic: &str,
        address_type: &str,
        account_id: u32,
    ) -> Result<JsValue, JsValue> {
        let address_type_enum = parse_session_address_type(address_type)?;
        let signed = self.with_session_mut(|session| {
            session.sign_funding_psbt(psbt_base64, mnemonic, address_type_enum, account_id)
        })??;
        to_js(&signed)
    }

    /// Mark a funding transaction as unconfirmed in the on-chain wallet after Bark accepted it.
    pub fn apply_unconfirmed_funding_transaction(
        &self,
        raw_tx_hex: &str,
        last_seen_unix_seconds: u64,
    ) -> Result<(), JsValue> {
        self.with_session_mut(|session| {
            session.apply_unconfirmed_funding_transaction(raw_tx_hex, last_seen_unix_seconds)
        })?
        .map_err(JsValue::from)
    }

    /// Sign a BIP-431 Pay-to-Anchor child for a Bark emergency-exit parent.
    ///
    /// Returns the signed raw transaction hex. Does not insert it into the wallet.
    pub fn sign_p2a_cpfp_child(
        &self,
        parent_tx_hex: &str,
        effective_fee_rate_sat_per_vb: f64,
        mnemonic: &str,
        address_type: &str,
        account_id: u32,
    ) -> Result<String, JsValue> {
        let address_type_enum = parse_session_address_type(address_type)?;
        self.with_session_mut(|session| {
            session.sign_p2a_cpfp_child(
                parent_tx_hex,
                effective_fee_rate_sat_per_vb,
                mnemonic,
                address_type_enum,
                account_id,
            )
        })?
        .map_err(JsValue::from)
    }

    /// Return the next unused internal address for lab change outputs.
    pub fn get_lab_change_address(&self) -> Result<String, JsValue> {
        self.with_session(|session| session.get_lab_change_address())?
            .map_err(|_| {
                wasm_crypto_error(
                    CODE_WALLET_NOT_LOADED_FOR_LAB,
                    MSG_WALLET_NOT_LOADED_FOR_LAB,
                )
            })
    }

    /// Unsigned lab PSBT draft for preview before signing (dust / change-free metadata only).
    pub fn draft_lab_psbt_transaction(
        &self,
        utxos_json: &str,
        to_address: &str,
        amount_sats: u64,
        fee_rate_sat_per_vb: f64,
        change_address: &str,
        apply_change_free_bump: bool,
    ) -> Result<JsValue, JsValue> {
        let outcome = self.with_session_mut(|session| {
            session.draft_lab_psbt_transaction(
                utxos_json,
                to_address,
                amount_sats,
                fee_rate_sat_per_vb,
                change_address,
                apply_change_free_bump,
            )
        })??;
        to_js(&outcome)
    }

    /// Build and sign a lab transaction using BDK's add_foreign_utxo.
    /// Returns JSON including dust UX fields (see [`lab_psbt::LabPrepareSendOutcome`]).
    pub fn build_and_sign_lab_transaction(&self, params: JsValue) -> Result<JsValue, JsValue> {
        let params: BuildAndSignLabTransactionParams =
            serde_wasm_bindgen::from_value(params).map_display_err_to_js()?;
        let address_type_enum = parse_session_address_type(&params.address_type)?;
        let outcome = self.with_session_mut(|session| {
            session.build_and_sign_lab_transaction(wallet_session::SessionLabSignParams {
                utxos_json: &params.utxos_json,
                to_address: &params.to_address,
                amount_sats: params.amount_sats,
                fee_rate_sat_per_vb: params.fee_rate_sat_per_vb,
                change_address: &params.change_address,
                apply_change_free_bump: params.apply_change_free_bump,
                mnemonic: &params.mnemonic,
                address_type: address_type_enum,
                account_id: params.account_id,
            })
        })??;
        to_js(&outcome)
    }

    pub fn get_balance(&self) -> Result<JsValue, JsValue> {
        let balance = self.with_session(|session| session.get_balance())?;
        serde_wasm_bindgen::to_value(&balance).map_display_err_to_js()
    }

    /// Export this session's full accumulated changeset as a JSON string.
    ///
    /// This includes all changes since the session was created or opened,
    /// giving the frontend the complete state needed to reconstruct the wallet.
    pub fn export_changeset(&self) -> Result<String, JsValue> {
        self.with_session_mut(|session| session.export_changeset())?
            .map_err(JsValue::from)
    }

    /// Incremental Esplora sync for this session.
    ///
    /// Reveals external index 0 first when the receive UI would already show that
    /// peeked address. Incremental sync only queries revealed scripts, so a funded
    /// peek of index 0 would otherwise stay at a zero balance.
    ///
    /// Applies the session network identity check before the update is kept.
    /// Drops the session borrow while Esplora requests are in flight so export can run.
    pub async fn sync_wallet(&self, esplora_url: &str) -> Result<JsValue, JsValue> {
        let in_flight_scan = InFlightWalletScan::begin(self);
        let esplora_client =
            esplora::EsploraClient::for_sync(esplora_url).map_err(JsValue::from)?;
        let sync_request = self.with_session_mut(|session| {
            wallet::start_incremental_sync_request(session.wallet_mut(), current_unix_time())
        })?;

        use bdk_esplora::EsploraAsyncExt;
        let sync_result = esplora_client
            .inner()
            .sync(sync_request, PARALLEL_REQUESTS)
            .await;
        in_flight_scan.reject_if_aborted()?;
        let update: bdk_wallet::Update = sync_result.map_display_err_to_js()?.into();

        self.with_session_mut(|session| session.apply_esplora_update(update))??;
        apply_esplora_anchor_reconcile_passes_on_wallet(&esplora_client, &in_flight_scan).await?;
        in_flight_scan.reject_if_aborted()?;
        self.with_session_mut(session_sync_result)?
    }

    /// Full scan for this session. Use after wallet creation or import to discover
    /// historical transactions.
    ///
    /// Applies the session network identity check before the update is kept.
    /// Drops the session borrow while Esplora requests are in flight so export can run.
    pub async fn full_scan_wallet(
        &self,
        esplora_url: &str,
        stop_gap: usize,
    ) -> Result<JsValue, JsValue> {
        let in_flight_scan = InFlightWalletScan::begin(self);
        let esplora_client =
            esplora::EsploraClient::for_full_scan(esplora_url).map_err(JsValue::from)?;
        let scan_request =
            self.with_session(|session| session.wallet().start_full_scan_at(current_unix_time()))?;

        use bdk_esplora::EsploraAsyncExt;
        let scan_result = esplora_client
            .inner()
            .full_scan(scan_request, stop_gap, FULL_SCAN_PARALLEL_REQUESTS)
            .await;
        in_flight_scan.reject_if_aborted()?;
        let update: bdk_wallet::Update = scan_result.map_display_err_to_js()?.into();

        self.with_session_mut(|session| session.apply_esplora_update(update))??;
        apply_esplora_anchor_reconcile_passes_on_wallet(&esplora_client, &in_flight_scan).await?;
        in_flight_scan.reject_if_aborted()?;
        self.with_session_mut(session_sync_result)?
    }
}

fn parse_session_address_type(address_type: &str) -> Result<types::AddressType, JsValue> {
    address_type
        .parse::<types::AddressType>()
        .map_err(JsValue::from)
}

fn session_sync_result(session: &mut wallet_session::WalletSession) -> Result<JsValue, JsValue> {
    let sync_result = session.sync_result().map_err(JsValue::from)?;
    to_js(&sync_result)
}

/// Local confirmed credit on a copy of the persisted wallet. Does not broadcast and does not
/// change any live `WalletSession`. Dev builds use this so end-to-end tests can show a known balance.
#[wasm_bindgen]
pub fn changeset_with_synthetic_confirmed_receive(
    external_descriptor: &str,
    internal_descriptor: &str,
    network: &str,
    changeset_json: &str,
    amount_sats: u64,
) -> Result<String, JsValue> {
    let bitcoin_network = network
        .parse::<types::BitcoinNetwork>()
        .map_err(JsValue::from)?;
    let mut session = wallet_session::WalletSession::open(
        external_descriptor,
        internal_descriptor,
        bitcoin_network,
        changeset_json,
        false,
    )
    .map_err(JsValue::from)?;
    session
        .stage_synthetic_confirmed_receive(amount_sats)
        .map_err(JsValue::from)?;
    session.export_changeset().map_err(JsValue::from)
}
