//! Ephemeral BDK wallet sessions that do not use thread-local `ACTIVE_WALLET`.
//!
//! Used for read-only probes (e.g. mainnet balance summation) and as the migration
//! path away from implicit global wallet state. See `bitcoin-codex-crypto/docs/wallet-session-migration.md`.

use bdk_wallet::chain::Merge;
use bdk_wallet::{ChangeSet, Update, Wallet};

use crate::blockchain::BlockchainClient;
use crate::error::CryptoError;
use crate::sync;
use crate::types::{BalanceInfo, BitcoinNetwork, SyncResult};
use crate::wallet;

/// Open a wallet from descriptors and persisted changeset without touching global state.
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

/// Watch-only BDK wallet plus the changeset accumulated for this session.
/// Descriptors are public. Signing keys are not stored here.
pub struct WalletSession {
    wallet: Wallet,
    accumulated_changeset: ChangeSet,
    network: BitcoinNetwork,
}

impl WalletSession {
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
        })
    }

    pub fn wallet(&self) -> &Wallet {
        &self.wallet
    }

    pub fn wallet_mut(&mut self) -> &mut Wallet {
        &mut self.wallet
    }

    pub fn get_balance(&self) -> BalanceInfo {
        wallet::get_balance(&self.wallet)
    }

    /// Merge any staged wallet delta into the session changeset and serialize.
    pub fn export_changeset(&mut self) -> Result<String, CryptoError> {
        if let Some(staged_changeset) = self.wallet.take_staged() {
            self.accumulated_changeset.merge(staged_changeset);
        }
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
        wallet::get_new_address(&mut self.wallet)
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

    /// Incremental sync against a blockchain client. Does not touch global wallet state.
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

    /// Full scan against a blockchain client. Does not touch global wallet state.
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
}
