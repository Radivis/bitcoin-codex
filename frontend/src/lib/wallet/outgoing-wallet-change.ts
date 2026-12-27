import { isBenignNoActiveWalletError } from '@/lib/shared/wasm-crypto-error'
import { withWalletWriterLock } from '@/lib/shared/opfs-writer-lock'
import { toBitcoinNetwork } from '@/lib/wallet/bitcoin-utils'
import { updateDescriptorWalletChangeset } from '@/lib/wallet/descriptor-wallet-manager'
import {
  ArkadeSaveBlockingLockError,
  isArkadeSaveBlockingLock,
} from '@/lib/wallet/lifecycle/arkade-save-lifecycle-orchestrator'
import {
  LightningSaveBlockingLockError,
  isLightningSaveBlockingLock,
} from '@/lib/wallet/lifecycle/lightning-save-lifecycle-orchestrator'
import {
  exportChangesetForNetworkSwitch,
  shouldSkipOutgoingDescriptorSaveOnSyncError,
} from '@/lib/wallet/lifecycle/onchain-descriptor-mutation-guard'
import {
  onchainWasmStillHoldsOperationScope,
  orchestrateOnchainLoad,
  outgoingChangesetPersistScope,
  publishOnchainLoadStarting,
} from '@/lib/wallet/lifecycle/onchain-load-lifecycle-orchestrator'
import {
  OnchainSaveBlockingLockError,
  isOnchainSaveBlockingLock,
} from '@/lib/wallet/lifecycle/onchain-save-lifecycle-orchestrator'
import { orchestrateOnchainPostUnlockSync } from '@/lib/wallet/lifecycle/onchain-sync-lifecycle-orchestrator'
import { wrapUpOnchainBeforeDescriptorSwitch } from '@/lib/wallet/lifecycle/wrap-up-rails-for-network-switch'
import {
  syncingTargetWalletMessage,
  type WalletSwitchPhaseReporter,
} from '@/lib/wallet/wallet-switch-status-messages'
import {
  getCommittedAccountId,
  getCommittedAddressType,
  getCommittedNetworkMode,
  useWalletStore,
  type AddressType,
  type NetworkMode,
} from '@/stores/walletStore'

const LAB_NETWORK_MODE = 'lab'

export type OutgoingWalletDescriptor = {
  walletId: number
  networkMode: NetworkMode
  addressType: AddressType
  accountId: number
}

export function readOutgoingWalletDescriptor(): OutgoingWalletDescriptor | null {
  const walletId = useWalletStore.getState().activeWalletId
  if (walletId == null) return null
  return {
    walletId,
    networkMode: getCommittedNetworkMode(),
    addressType: getCommittedAddressType(),
    accountId: getCommittedAccountId(),
  }
}

export function assertWalletChangeNotBlockedBySaveError(): void {
  if (isOnchainSaveBlockingLock()) {
    throw new OnchainSaveBlockingLockError()
  }
  if (isArkadeSaveBlockingLock()) {
    throw new ArkadeSaveBlockingLockError()
  }
  if (isLightningSaveBlockingLock()) {
    throw new LightningSaveBlockingLockError()
  }
}

/**
 * Settle the outgoing on-chain load and save. Call while the outgoing wallet
 * is still active and WASM still holds it.
 */
export async function wrapUpOutgoingWalletForChange(): Promise<void> {
  assertWalletChangeNotBlockedBySaveError()
  await wrapUpOnchainBeforeDescriptorSwitch()
  assertWalletChangeNotBlockedBySaveError()
}

/**
 * Settle the outgoing on-chain load and save, then persist that wallet's
 * changeset. Call while the outgoing wallet is still active and WASM still
 * holds it.
 */
export async function wrapUpAndPersistOutgoingWalletForChange(): Promise<void> {
  await wrapUpOutgoingWalletForChange()
  await persistOutgoingOnchainChangesetForWalletChange()
}

/** True when persist will export and write the outgoing changeset. */
export function outgoingWalletChangesetSaveWillRun(): boolean {
  const outgoing = readOutgoingWalletDescriptor()
  if (outgoing == null) return false
  return outgoingDescriptorSaveCanRun(outgoing)
}

export async function persistOutgoingOnchainChangesetForWalletChange(): Promise<void> {
  const outgoing = readOutgoingWalletDescriptor()
  if (outgoing == null) return

  await withWalletWriterLock(async () => {
    if (!outgoingDescriptorSaveCanRun(outgoing)) return
    const persistScope = outgoingChangesetPersistScope(outgoing)
    if (persistScope == null) return
    try {
      const changesetJson = await exportChangesetForNetworkSwitch()
      if (!onchainWasmStillHoldsOperationScope(outgoing)) return
      await updateDescriptorWalletChangeset({
        walletId: outgoing.walletId,
        network: toBitcoinNetwork(persistScope.networkMode),
        addressType: persistScope.addressType,
        accountId: persistScope.accountId,
        changesetJson,
      })
    } catch (error) {
      if (!isBenignNoActiveWalletError(error)) {
        throw error
      }
    }
  })
}

export async function loadOnchainWalletForCommittedDescriptor(
  walletId: number,
  signal?: AbortSignal,
  options?: {
    onPhase?: WalletSwitchPhaseReporter
    destinationWalletName?: string
    startPostUnlockSync?: boolean
  },
): Promise<void> {
  const committedDescriptor = {
    walletId,
    networkMode: getCommittedNetworkMode(),
    addressType: getCommittedAddressType(),
    accountId: getCommittedAccountId(),
  }
  await withWalletWriterLock(async () => {
    await orchestrateOnchainLoad({
      ...committedDescriptor,
      clearLastSyncTime: true,
      signal,
    })
  })
  if (signal?.aborted) return
  if (options?.startPostUnlockSync === false) return
  if (committedDescriptor.networkMode === LAB_NETWORK_MODE) return
  options?.onPhase?.(syncingTargetWalletMessage(options.destinationWalletName ?? ''))
  void orchestrateOnchainPostUnlockSync(committedDescriptor)
}

export async function restoreOutgoingWalletAfterFailedLoad(
  outgoing: OutgoingWalletDescriptor,
  options?: { startPostUnlockSync?: boolean },
): Promise<void> {
  publishOnchainLoadStarting(outgoing)
  useWalletStore.getState().setActiveWallet(outgoing.walletId)
  await loadOnchainWalletForCommittedDescriptor(outgoing.walletId, undefined, {
    startPostUnlockSync: options?.startPostUnlockSync,
  })
}

function outgoingDescriptorSaveCanRun(outgoing: OutgoingWalletDescriptor): boolean {
  if (outgoingChangesetPersistScope(outgoing) == null) return false
  if (!onchainWasmStillHoldsOperationScope(outgoing)) return false
  return !shouldSkipOutgoingDescriptorSaveOnSyncError()
}
