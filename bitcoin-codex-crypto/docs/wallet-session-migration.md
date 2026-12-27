# Wallet session migration

This document tracks the move from implicit thread-local wallet state (`ACTIVE_WALLET` in
[`bitcoin-codex-crypto/src/lib.rs`](../src/lib.rs)) to explicit `WalletSession` handles
([`bitcoin-codex-crypto/src/wallet_session.rs`](../src/wallet_session.rs)).

## Current global state

| Thread-local | Purpose |
|--------------|---------|
| `ACTIVE_WALLET` | Compatibility shim used by global WASM exports and existing boundary tests |
| `ACCUMULATED_CHANGESET` | Merged persistence delta for global `export_changeset` |
| `EXTERNAL_DESCRIPTOR_FOR_LAB` / `INTERNAL_DESCRIPTOR_FOR_LAB` | Lab PSBT paths on the global shim |

The crypto worker holds the committed descriptor wallet as a `WalletSession`. Global slot exports remain so existing WASM boundary tests keep working.

## Phased rollout

| Phase | Scope | Status |
|-------|--------|--------|
| **0** | Ephemeral read-only sessions: `WalletSession::open`, `get_balance`, `export_changeset` | **Done (PR-9)** — mainnet on-chain balance probe |
| **1** | Session-based sync: open → sync → export → `free` without touching globals | **Done (WSW-08)** |
| **2** | `load_wallet` / `create_wallet` return or register a session; deprecate implicit slot | **Done (WSW-09)** — worker registers a committed session; global slot remains as shim |
| **3** | Remove `ACTIVE_WALLET` and `ACCUMULATED_CHANGESET` thread-locals | Future (optional WSW-09*) |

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
- Incremental session sync reveals external index 0, applies the same Esplora network-identity check as the committed wallet, and runs incremental anchor reconcile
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
- Global `load_wallet` / `create_wallet` / `export_changeset` and the other slot exports remain as a compatibility shim

**Frontend**

- The crypto worker registers one committed `WalletSession` in JS
- `loadWallet` and `createWallet` open or replace that session
- `createWalletAndEncryptSecrets` and `importWalletAndEncryptSecrets` derive and encrypt without replacing the committed session, so wrap-up can still persist the outgoing wallet; persist then loads the new wallet
- Committed load, sync, full scan, export, address, balance, send, funding, P2A CPFP, and lab-on-active-wallet calls go through the handle
- `cryptoStore` keeps the current committed API. Pages do not hold handles
- Public `openWalletSession` stays the watch-only sidecar used by the mainnet probe
- `resolveDescriptorWallet` and `createDescriptorWalletRowIfMissing` use `create_wallet_without_activating`

## Remaining global consumers (by priority)

### Compatibility shim — global slot exports

- `create_wallet`, `load_wallet`
- `sync_wallet`, `full_scan_wallet`
- `prepare_onchain_send_transaction`, `build_transaction`, `sign_and_extract_transaction`
- `get_new_address`, `get_current_address`, `get_transaction_list`
- Global `export_changeset`
- Global lab PSBT exports that still read lab descriptor thread-locals

### Separate track — lab entity wallets

- [`lab_entity_wallet.rs`](../src/lab_entity_wallet.rs) — ephemeral wallets, no globals

### Session handles

- [`wallet_session.rs`](../src/wallet_session.rs) — sidecar sessions and the committed crypto-worker wallet

## Migration guidelines for new code

1. Prefer `WalletSession` for committed-wallet and sidecar operations. The committed frontend wallet is a worker-held session handle.
2. Do not route new committed-wallet code through global `load_wallet` / `create_wallet`. Those exports remain only as the compatibility shim.
3. Always call `free()` on ephemeral sessions in loops.
4. Do not add new thread-local wallet state; extend `WalletSession` or pass explicit handles.

## Validation checklist (per phase)

- Native tests in `bitcoin-codex-crypto/tests/wallet_session_tests.rs`
- WASM boundary test: a held session keeps its own balance and changeset after a later global load or create
- No regression on wallet load / send E2E and native wallet tests
- Frontend probe unit test asserts session path for descriptor loop
- Worker session integration tests cover committed load, export, address, and send on the handle
