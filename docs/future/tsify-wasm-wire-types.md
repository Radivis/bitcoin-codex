# Typed WASM wire objects with tsify

Planning note. Nothing here is implemented.

Related:

- Crypto WASM exports today: `bitcoin-codex-crypto/src/lib.rs`, generated `frontend/src/wasm-pkg/bitcoin_codex_crypto.d.ts`
- Serde wire structs: `bitcoin-codex-crypto/src/types.rs`, `PrepareOnchainSendOutcome` in `bitcoin-codex-crypto/src/transaction.rs`
- Frontend wire shapes and mappers: `frontend/src/workers/crypto-wire-types.ts`, `frontend/src/workers/crypto-wire-mappers.ts`
- Domain types after mapping: `frontend/src/workers/crypto-types.ts`
- Arkade `JsValue` exports: `bitcoin-codex-arkade/src/lib.rs`
- Bark `JsValue` exports: `bitcoin-codex-bark/src/session.rs` and the other Bark wasm modules
- `wasm-bindgen` 0.2.130 is already in the workspace lockfile

---

## Problem

Structured WASM returns are `Result<JsValue, JsValue>`. `wasm-bindgen` writes those as `any` in the `.d.ts`. The crypto worker then asserts the wire shape:

```ts
const wire = await invokeWasmCrypto(() => session.get_balance());
return mapWireBalanceToDomain(wire as WireBalanceInfo);
```

The same pattern covers sync results, descriptor pairs, UTXO lists, transaction lists, draft PSBTs, and lab sign outcomes. Arkade and Bark have the same `any` gap on their structured returns and on `JsValue` parameters.

`Result<String, JsValue>` is a separate, smaller issue. Addresses, changesets, PSBT base64, and tx hex really are strings on the wire. A Rust newtype such as `BitcoinAddress` cannot cross `wasm-bindgen` as its own JS type. JavaScript still receives a string. Those exports can stay `String` until a later pass decides that branded TypeScript aliases are worth the ABI work.

Hand-written `Wire*` interfaces already describe the objects. They are not connected to the generated WASM declarations, so a field rename in Rust does not fail `tsc` at the worker call site.

---

## Target

Every structured WASM export returns a named TypeScript object type generated from the Rust serde struct. Every structured WASM parameter is that same kind of named type. The runtime value stays a plain JS object produced by `serde-wasm-bindgen`. Domain camelCase types stay behind the existing worker mappers.

`tsify` is the crate for that. It derives TypeScript from the Rust structs and writes the declarations into the wasm-pack `.d.ts`. One source of field names replaces a second handwritten copy in `typescript_custom_section`.

`#[wasm_bindgen(unchecked_return_type = "BalanceInfo")]` can name a return type without a new crate, but the interface is then handwritten and unchecked. That is a stopgap, not the repo-wide plan.

---

## Details that the implementation has to settle

### `tsify` feature and serializer

This repo serializes with `serde-wasm-bindgen`, not `serde_json`. Enable tsify's `js` feature so the generated TypeScript matches that serializer. The default `json` feature describes a JSON round-trip the WASM boundary does not use.

Keep returning plain objects. Do not switch structured returns to `#[wasm_bindgen]` classes with getters. The worker mappers and the current JS callers expect field objects.

### `Ts<T>`, not the deprecated ABI attributes

Return and accept `Ts<T>` on `#[wasm_bindgen]` functions:

```rust
#[derive(Tsify, Serialize, Deserialize)]
pub struct BalanceInfo { /* ... */ }

#[wasm_bindgen]
pub fn get_balance() -> Result<Ts<BalanceInfo>, JsValue> {
    let balance = with_wallet(wallet::get_balance)?;
    Ok(balance.into_ts()?)
}
```

Do not use `#[tsify(into_wasm_abi, from_wasm_abi)]`. Those attributes deserialize inside `FromWasmAbi`, which cannot return `Result`. A bad JS value then throws across the WASM frames and can leak the heap. `Ts<T>` keeps the ABI conversion infallible. Deserialization happens inside the function, where failure is an ordinary `Result`.

`Ts<Vec<T>>` is not supported. Use `Vec<Ts<T>>`, or serialize the whole list as one `Ts` of a list type if that matches the current wire.

Incoming `JsValue` params, such as `build_and_sign_lab_transaction(params: JsValue)` and the Arkade unilateral-exit setters, become `Ts<Params>` and call `to_rust()?` inside the function.

### `u64` satoshi and timestamp fields

`BalanceInfo`, `TransactionDetails`, draft PSBT amounts, and similar structs use `u64`. The frontend wire types currently declare those fields as `number`. tsify's `large_number_types_as_bigints` option must match what `serde-wasm-bindgen` actually emits for this crate. Confirm the runtime value with a WASM boundary test before changing the generated `.d.ts` or the `Wire*` types. A typed `number` that is really a `bigint` is worse than today's `any`.

`confirmation_time` is a dependency Unix integer and stays an integer on the wire. The ISO-8601 rule applies when that value is copied into a field this app owns.

### Wire names versus domain names

Rust and the current wire objects use snake_case: `confirmed_sats`, `changeset_json`. App domain types use camelCase: `confirmedSats`, `changesetJson`. tsify will emit the serde names. The worker mappers stay. A typed WASM return lets the worker drop `as WireBalanceInfo`. It does not remove `mapWireBalanceToDomain` unless a later change also moves the WASM API to camelCase.

`frontend/src/workers/crypto-wire-types.ts` can become a re-export of the generated wasm-pack types, or it can stay as a checked duplicate. Prefer re-exporting the generated types so the field list lives in one place.

### Scope

Apply this to every WASM crate that currently returns or accepts a structured `JsValue`:

| Crate | Why |
|----|-----|
| `bitcoin-codex-crypto` | Balance, sync, descriptors, UTXOs, transactions, send/lab outcomes, `WalletSession` methods |
| `bitcoin-codex-arkade` | Operator status, dashboard, exit records, and `JsValue` setter params |
| `bitcoin-codex-bark` | Session and history objects that already cross as `JsValue` or JSON strings |

`bitcoin-codex-lightning` and `bitcoin-codex-encryption` mostly return strings, bytes, or unit. They join only if a structured object appears on their WASM surface.

Global slot exports and `WalletSession` methods that return the same struct should share one tsify type. Do not generate two TypeScript interfaces for `BalanceInfo`.

### What this does not change

- Runtime wire format, unless the `u64` check forces an explicit serializer choice
- `cryptoStore` method names and domain return types
- The rule that signing decrypts the mnemonic per call
- Public sidecar `openWalletSession`, which stays watch-only
- String returns for addresses, changesets, and hex

Installing `tsify` is a new library. That needs explicit permission when the work starts.

---

## Suggested order

1. Add `tsify` with the `js` feature to `bitcoin-codex-crypto`. Derive it on the existing serde wire structs. Switch `get_balance` / `WalletSession::get_balance` first and rebuild WASM.
2. Point the crypto worker at the generated `BalanceInfo` type and drop the corresponding `as` cast. Keep the camelCase mapper.
3. Cover the remaining crypto structured exports and `JsValue` params, including lab outcomes.
4. Repeat for Arkade, then Bark.
5. Re-export or retire the handwritten `Wire*` interfaces that the generated `.d.ts` now owns.

Each crate rebuilds WASM after the Rust change. CI and other machines need their own `build:wasm`.

Validation: wasm-pack `.d.ts` names the object types; a WASM boundary test still sees the same snake_case fields and the same number-or-bigint representation; worker unit tests keep mapping to domain types; `tsc` fails if a generated field disappears.

---

## Out of scope

- Branded TypeScript aliases for address, changeset, PSBT, or txid strings
- Changing snake_case wire fields to camelCase
- Replacing worker mappers
- Returning wasm-bindgen classes instead of plain objects
