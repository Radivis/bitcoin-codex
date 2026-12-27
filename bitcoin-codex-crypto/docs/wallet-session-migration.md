# Wallet session migration

This document records the move from implicit thread-local wallet state (`ACTIVE_WALLET` in
[`bitcoin-codex-crypto/src/lib.rs`](../src/lib.rs)) to explicit `WalletSession` handles
([`bitcoin-codex-crypto/src/wallet_session.rs`](../src/wallet_session.rs)).

## Current state

The migration is complete. `bitcoin-codex-crypto` keeps no committed-wallet thread-locals and
exports no global wallet-slot functions. The crypto worker holds the committed descriptor wallet
as a `WalletSession`, and every committed-wallet operation is a method on that handle.

## Phased rollout

| Phase | Scope | Status |
|-------|--------|--------|
| **0** | Ephemeral read-only sessions: `WalletSession::open`, `get_balance`, `export_changeset` | **Done (PR-9)** — mainnet on-chain balance probe |
| **1** | Session-based sync: open → sync → export → `free` without touching globals | **Done (WSW-08)** |
| **2** | `load_wallet` / `create_wallet` return or register a session; deprecate implicit slot | **Done (WSW-09)** — worker registers a committed session; global slot kept as shim for this phase |
| **3** | Remove `ACTIVE_WALLET` and `ACCUMULATED_CHANGESET` thread-locals | **Done (WSW-09\*)** — thread-locals and global slot exports removed |

## Phase 0 (PR-9) API

**Rust / WASM**

- `WalletSession::new(external, internal, network, changeset_json, use_empty_chain)`
- `session.get_balance()` → `{ confirmed, total, … }`
- `session.export_changeset()` → JSON string
- `session.free()` (wasm-bindgen) — call after each ephemeral use

**Does not** read or write `ACTIVE_WALLET`, lab descriptor globals, or the global changeset accumulator.

**Frontend**

- `cryptoStore.openWalletSession(params)` → handle with `getBalance`, `exportChangeset`, `free`
- The mainnet balance probe opens those sessions inside the crypto worker (`sumMainnetOnChainBalanceFromEncryptedPayload`) and the page receives only the satoshi total. Restore of the committed descriptor wallet now registers a worker-held `WalletSession`.

## Phase 1 (WSW-08) API

**Rust / WASM**

- `session.sync_wallet(esplora_url)` / native `WalletSession::sync_wallet`
- `session.full_scan_wallet(esplora_url, stop_gap)` / native `WalletSession::full_scan_wallet`
- Incremental session sync reveals external index 0, applies the same Esplora network-identity check as the committed wallet, and both incremental sync and full scan run anchor reconcile
- `session.export_changeset()` after sync returns that session's changeset
- `session.free()` after each ephemeral use, and only after in-flight sync or full scan settles

**Does not** read or write `ACTIVE_WALLET`, `ACTIVE_WALLET_NETWORK`, `ACTIVE_WALLET_GENERATION`, or `ACCUMULATED_CHANGESET`.

**Frontend**

- `WalletSessionHandle` adds `syncWallet` and `fullScanWallet`
- The public sidecar handle stays watch-only

## Phase 2 (WSW-09) API

**Rust / WASM**

- `WalletSession` holds its own descriptors and exposes address, balance, UTXO, transaction-list, prepare, build, sign, funding, P2A CPFP, and lab-on-session methods
- `WalletSession::create_from_mnemonic` opens a session without writing `ACTIVE_WALLET`
- Signing decrypts the mnemonic for one call. Keys are not stored on the session
- Global `load_wallet` / `create_wallet` / `export_changeset` and the other slot exports remained as a compatibility shim during this phase

**Frontend**

- The crypto worker registers one committed `WalletSession` in JS
- `loadWallet` and `createWallet` open or replace that session
- `createWalletAndEncryptSecrets` and `importWalletAndEncryptSecrets` derive and encrypt without replacing the committed session, so wrap-up can still persist the outgoing wallet; persist then loads the new wallet
- Committed load, sync, full scan, export, address, balance, send, funding, P2A CPFP, and lab-on-active-wallet calls go through the handle
- `cryptoStore` keeps the current committed API. Pages do not hold handles
- Public `openWalletSession` stays the watch-only sidecar used by the mainnet probe
- `resolveDescriptorWallet` and `createDescriptorWalletRowIfMissing` use `create_wallet_without_activating`

## Phase 3 (WSW-09*) removal

**Rust / WASM**

- Removed the thread-locals `ACTIVE_WALLET`, `ACTIVE_WALLET_NETWORK`, `ACTIVE_WALLET_GENERATION`, and `ACCUMULATED_CHANGESET`
- Removed the lab descriptor thread-locals `EXTERNAL_DESCRIPTOR_FOR_LAB` and `INTERNAL_DESCRIPTOR_FOR_LAB`
- Removed the global slot exports for create, load, sync, full scan, export, address, balance, receive gap, chain tip, UTXOs, transaction list, prepare, build, sign, funding, and P2A CPFP
- Removed the global lab exports `draft_lab_psbt_transaction`, `build_and_sign_lab_transaction`, and `get_lab_change_address`
- `create_wallet_without_activating` stays as a stateless export that returns descriptors and a changeset without opening a session
- `no_active_wallet` stays as the error code the crypto worker raises when no committed session is registered

**Tests**

- WASM boundary and lab tests use `WalletSession`
- Isolation tests hold two live sessions and check that each keeps its own balance and changeset

## Separate track — lab entity wallets

- [`lab_entity_wallet.rs`](../src/lab_entity_wallet.rs) — ephemeral wallets, no globals

## Guidelines for new code

1. Use `WalletSession` for committed-wallet and sidecar operations. The committed frontend wallet is a worker-held session handle.
2. Always call `free()` on ephemeral sessions in loops.
3. Do not add thread-local wallet state; extend `WalletSession` or pass explicit handles.

## Validation checklist

- Native tests in `bitcoin-codex-crypto/tests/wallet_session_tests.rs`
- WASM boundary test: two live sessions keep independent balances and changesets
- Frontend WASM API test: committed-wallet and lab operations are exported only as `WalletSession` methods
- No regression on wallet load / send E2E and native wallet tests
- Frontend probe unit test asserts session path for descriptor loop
- Worker session integration tests cover committed load, export, address, and send on the handle
