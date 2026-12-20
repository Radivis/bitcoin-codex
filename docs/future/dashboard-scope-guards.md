# Dashboard scope as the key for UI reads

Planning note. The wallet-id checks shipped with new-wallet activation stay until this refactor. Dashboard-scope step 1 is in place: active scopes live on `dashboardStore`, and `ArkadeWalletScope` is folded into `ArkadeRailScope`. Later steps key dashboard values by scope, point the UI at the active key, and keep persistence on the operation scope. `publishIfActive*` is not the end-state paint rule.

Related:

- On-chain scope: `OnchainRailDescriptorScope` in `frontend/src/lib/wallet/lifecycle/onchain-rail-types.ts`
- Arkade scope: `ArkadeRailScope` in `frontend/src/lib/wallet/lifecycle/arkade-rail-types.ts`
- Lightning scope: `LightningRailScope` in `frontend/src/lib/wallet/lifecycle/lightning-rail-types.ts`
- Bark scope: `BarkRailScope` in `frontend/src/lib/wallet/lifecycle/bark-rail-types.ts`
- Active scopes: `dashboardStore` in `frontend/src/stores/dashboardStore.ts`
- WSW-03 publish helpers (not the UI end state): `frontend/src/lib/wallet/session/active-dashboard-scopes.ts`
- Closest existing compare: `localDescriptorScopeMatchesRemote` in `frontend/src/lib/wallet/lifecycle/onchain-rail-snapshot.ts`
- Activation glue to replace: `releasePreviousWalletDashboardSession` in `frontend/src/lib/wallet/new-wallet-dashboard-session.ts`
- Feature contract: [doc/features/wallet-lifecycle.yaml](../../doc/features/wallet-lifecycle.yaml)

---

## Problem

The dashboard is one set of fields (`balance`, `transactions`, Arkade balance and payments, sync banners) with no scope of its own. Rail work is scoped. When the user creates or imports a wallet, or otherwise changes the wallet they are looking at, in-flight work for the previous scope still finishes and writes into those fields.

The current fix compares `activeWalletId` at each write site:

- `refreshWalletStoreFromLoadedBdk(expectedWalletId)`
- `refreshArkadeStoreFromLoadedWasm(..., expectedWalletId)`
- `onchainSyncStillTargetsActiveWallet`
- `arkadeLoadedSessionMatchesWallet`
- `abandonArkadeLoadIfActiveWalletChanged`
- `detachOnchainSyncSnapshotIfDifferentWallet`, `detachArkadeLoadSnapshotIfDifferentWallet`, `detachArkadeSyncSnapshotIfDifferentWallet`

That stops the bug. It is also a list of special cases. A new publisher can forget the check. Several of the checks look only at `walletId`, so a descriptor switch or Arkade account change inside the same wallet is a different hole. Load snapshots still mean “some session is loaded”, not “this scope is loaded”.

Two directions of the bug, which the checks currently mix:

| Direction | Wrong outcome | Example |
|-----------|----------------|---------|
| Publish into the UI | Previous scope’s balance or history appears on the new wallet | In-flight Esplora sync or an open Arkade session writes the singleton store after `setActiveWallet` |
| Persist | New wallet is treated as the owner of the previous session | Operator-sync timestamp saved under the new `walletId` with the old Arkade account (“Unknown Arkade account”) |

The screen must read the **scope the user is looking at**. A finished write and a persist must use the **scope the work started with**. Neither side should be retargeted to whichever id happens to be active at the end.

---

## Invariant

Every dashboard value lives under a scope key. The screen reads the active scope on `dashboardStore`. Work that started under another scope may finish and write that operation scope. The new screen is subscribed to a different key, so it does not re-render with the old data. Persistence writes the operation scope and does not adopt the new active wallet.

“Loaded”, “syncing”, and “session ready” are properties of a scope, not of the app.

---

## Scope

Keep the four rail scopes. Do not add a parallel type for Arkade.

| Rail | Scope | Already defined |
|------|--------|-----------------|
| On-chain | `walletId`, `networkMode`, `addressType`, `accountId` | `OnchainRailDescriptorScope` |
| Arkade | `walletId`, `networkMode`, `arkadeAccountId` | `ArkadeRailScope` |
| Lightning | `walletId`, `networkMode` | `LightningRailScope` |
| Bark | `walletId`, `networkMode` | `BarkRailScope` |

Equality is the existing key helpers (`onchainRailDescriptorScopeKey`, `arkadeRailScopeKey`, `lightningRailScopeKey`, `barkRailScopeKey`). A wallet-only compare is not enough: same wallet, different network or address type, is a different on-chain scope.

The active UI scope is whatever the dashboard is allowed to show. It lives on `dashboardStore` as runtime-only state, beside the network-switch loading overlay. It changes on create, import, wallet switch, descriptor switch, Arkade account change, and lock (active scope becomes none). Dashboard components subscribe to that store and read the matching key. They do not keep a second copy of the active scope.

An operation scope is captured when load, sync, save, or a dashboard query starts. It does not get rewritten if `activeWalletId` changes later.

---

## Keyed reads

Balance, history, address, last sync, Arkade balance and payments, Lightning and Bark dashboard rows, and rail “loaded” live under the rail scope key. Worker- and DB-backed values belong in TanStack Query. Runtime-only dashboard slots that are not yet queries live in a keyed map. The UI subscribes to the active scope, then reads that key.

A late Esplora or operator result writes the scope that started the work. It does not call a singleton `setBalance` and then ask `publishIfActive*` whether that write may stay. A write into another key does not re-render the new screen.

Persistence uses the operation scope only. A save whose session scope is not the operation scope returns without writing. It does not adopt the new active wallet. `arkadeOpenSessionMatchesSaveTarget` becomes “session scope equals operation scope”, including network, not a wallet-id pair checked at the call site.

Load and sync snapshots store the scope they belong to. `loaded` for Arkade is true only when the snapshot scope equals the active Arkade scope. The same rule replaces `arkadeLoadedSessionMatchesWallet` and the on-chain `configure*ForLoadedRail` early return that keeps a previous wallet’s snapshot because the phase is already `not-syncing`.

Query keys are the scope key. `initialData` and `placeholderData: keepPreviousData` must not carry another scope’s rows across a transition. Removing every Arkade query on activate (`removeArkadeDashboardQueries`) goes away once the key change is enough.

---

## UI transitions

`commitActiveDashboardScope` is the only way the screen changes scope. Create, import, settings wallet switch, and descriptor switch call it instead of poking `setActiveWallet` and then a detach list.

It does three things, in order:

1. Set the active scope on `dashboardStore` for each rail that changed. Rails that do not apply (Arkade off, Lightning with no connection, Bark off) become none.
2. Leave in-flight work running. Do not cancel it and do not await Esplora or the operator.
3. Start load for the new scope the same way unlock does. The new load’s operation scope is the scope just committed.

The screen is subscribed to the new active scope, so it reads the new keys. Late completions write the operation scope they started with. The previous scope’s own save may still persist under that operation scope.

Lock sets the active scope to none. The dashboard then has no key to read. That replaces the scattered “status is unlocked” checks as the UI gate; worker locks stay as they are.

---

## Migration

Do this in slices. Each slice deletes the ad hoc check it replaces. Do not keep both.

1. **Equality and active scope.** Done. `dashboardStore` holds the active on-chain, Lightning, Arkade, and Bark scopes. `localDescriptorScopeMatchesRemote` uses the shared equality helper. `ArkadeWalletScope` is folded into `ArkadeRailScope`.
2. **Keyed dashboard values.** `refreshWalletStoreFromLoadedBdk`, `syncActiveWalletAndUpdateState`, and `refreshArkadeStoreFromLoadedWasm` take an operation scope and write that key. Components that read those values subscribe to the active scope. Delete `expectedWalletId` and `onchainSyncStillTargetsActiveWallet`. Do not wrap the old singleton setters in `publishIfActive*`.
3. **Snapshots.** Put the scope on load snapshots (today Arkade load stores `networkMode` only). “Session ready” and `configure*ForLoadedRail` compare scopes. Delete `detach*IfDifferentWallet`, `abandonArkadeLoadIfActiveWalletChanged`, and `arkadeLoadedSessionMatchesWallet`.
4. **Activation.** `releasePreviousWalletDashboardSession` becomes `commitActiveDashboardScope` from create, import, and wallet switch. New-wallet setup stops clearing caches by hand. The screen reads the committed keys.
5. **Queries.** Dashboard hooks subscribe to the active scope and read that scope’s query key. Drop `keepPreviousData` where it would show another scope. Lightning already filters connections by wallet id; a balance row written into the dashboard uses the Lightning operation scope key.

Descriptor switch (`switchDescriptorWalletNow`) is the test that the guard is not wallet-id-only: same `walletId`, new address type or network, previous balance must not remain.

---

## Tests

Prefer the lifecycle unit tests that already cover these rails. One case per rail is enough:

- A write after the active scope changes lands in the operation scope. The screen, subscribed to the new active scope, still shows that scope’s balance, transactions, or Arkade payments.
- Save after the active scope changes still targets the operation scope, or skips, and never writes the previous Arkade account into the new wallet.
- `loaded` is false when the snapshot scope and the active scope differ.
- Create/import commits the new scope and does not await the first Esplora scan.

No new Playwright path. The browser bug is the unscoped dashboard read; the existing create and import component tests stay on navigation and toasts.

---

## Out of scope

- Cancelling WASM work when the user switches wallets. In-flight scans may finish; they write the operation scope they started with.
- Using `publishIfActive*` around singleton `setBalance` calls as the UI rule. That helper may remain from WSW-03 until the keyed writes land; later tickets do not migrate publishers onto it.
- Lightning commitment transactions and bumper spends. Those are not dashboard scope.
