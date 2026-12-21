import type { QueryClient } from '@tanstack/react-query'
import { ensureSchemaAndDataMigrated, getDatabase } from '@/db/database'
import { setWalletNoMnemonicBackupFlag } from '@/db/wallet-no-mnemonic-backup'
import {
  persistNewWalletWithSecrets,
  type SplitWalletSecretsEncryptedBlobs,
} from '@/db/wallet-persistence'
import { awaitInFlightWalletSecretsWrites } from '@/db/wallet-secrets-write-tracker'
import { suggestDefaultWalletName } from '@/lib/wallet/default-wallet-name'
import { toBitcoinNetwork } from '@/lib/wallet/bitcoin-utils'
import {
  orchestrateOnchainLoad,
  publishOnchainLoadStarting,
} from '@/lib/wallet/lifecycle/onchain-load-lifecycle-orchestrator'
import { orchestrateOnchainSetupAfterPersist } from '@/lib/wallet/lifecycle/onchain-setup-lifecycle'
import { syncLockLifecycleFromWalletStore } from '@/lib/wallet/lifecycle/lock-lifecycle-orchestrator'
import type { OnchainRailDescriptorScope } from '@/lib/wallet/lifecycle/onchain-rail-types'
import {
  readOutgoingWalletDescriptor,
  restoreOutgoingWalletAfterFailedLoad,
  wrapUpAndPersistOutgoingWalletForChange,
} from '@/lib/wallet/outgoing-wallet-change'
import { dropLeftoverLayer2Sessions } from '@/lib/wallet/session/drop-leftover-layer2-sessions'
import { awaitRailReconcilerIdle } from '@/lib/wallet/session/rail-reconciler'
import { commitActiveDashboardScope } from '@/lib/wallet/session/sync-active-dashboard-scopes'
import { retryInitialEsploraSyncWithWalletStatus } from '@/lib/wallet/wallet-utils'
import { showInitialSyncFailureToast } from '@/lib/wallet/wallet-sync-error-toast'
import { invalidateWalletRelatedQueriesAndNotifyOtherTabs } from '@/lib/wallet/wallet-query-cache-sync'
import { ensureWalletSecretsSession } from '@/lib/wallet/wallet-secrets-session'
import { sanitizeErrorMessageForUi } from '@/lib/shared/sanitize-error-for-ui'
import { errorMessage } from '@/lib/shared/utils'
import { useWalletStore, type NetworkMode } from '@/stores/walletStore'
import { ensureSecretsChannel } from '@/workers/secrets-channel'

export type NewWalletRowInsert = {
  name: string
  createdAt: string
}

export type PersistAndActivateNewWalletParams = {
  encryptedBlobs: SplitWalletSecretsEncryptedBlobs
  firstAddress: string
  markNoMnemonicBackup: boolean
  existingWalletNames: readonly string[]
  insertWalletRow: (walletRow: NewWalletRowInsert) => Promise<number>
  queryClient: QueryClient
}

export type EncryptedNewWalletResult = {
  encryptedPayload: SplitWalletSecretsEncryptedBlobs['payload']
  encryptedMnemonic: SplitWalletSecretsEncryptedBlobs['mnemonic']
  walletResult: { firstAddress: string }
}

/** Shared shape of createWalletAndEncryptSecrets and importWalletAndEncryptSecrets. */
export function newWalletPersistFieldsFromEncryptResult(
  encryptResult: EncryptedNewWalletResult,
): Pick<PersistAndActivateNewWalletParams, 'encryptedBlobs' | 'firstAddress'> {
  return {
    encryptedBlobs: {
      payload: encryptResult.encryptedPayload,
      mnemonic: encryptResult.encryptedMnemonic,
    },
    firstAddress: encryptResult.walletResult.firstAddress,
  }
}

/**
 * Opens the secrets session and worker channel, then maps the active network
 * for create/import encryption calls.
 */
export async function prepareNewWalletEncryption(
  appPassword: string | undefined,
  networkMode: NetworkMode,
) {
  await ensureWalletSecretsSession(appPassword)
  await ensureSecretsChannel()
  return toBitcoinNetwork(networkMode)
}

function activateCreatedWalletIdentity(
  descriptorScope: OnchainRailDescriptorScope,
  sessionAlreadyUnlocked: boolean,
): void {
  // Publish loading before the identity or unlock change so the reconciler
  // adopts this create load instead of starting on-chain and postUnlock.
  if (sessionAlreadyUnlocked) {
    publishOnchainLoadStarting(descriptorScope)
  }
  // Lock is a global session state. Changing the active wallet does not lock.
  useWalletStore.getState().setActiveWallet(descriptorScope.walletId)
  if (sessionAlreadyUnlocked) return
  publishOnchainLoadStarting(descriptorScope)
  // Unlock before any wallet data load. Locked sessions must not decrypt or open WASM.
  useWalletStore.getState().setWalletStatus('unlocked')
  syncLockLifecycleFromWalletStore()
}

async function activateNewWallet(walletId: number, firstAddress: string): Promise<void> {
  const walletState = useWalletStore.getState()
  const previousWalletWasUnlocked =
    walletState.activeWalletId != null && walletState.walletStatus === 'unlocked'
  const outgoing = previousWalletWasUnlocked ? readOutgoingWalletDescriptor() : null
  if (previousWalletWasUnlocked) {
    await awaitInFlightWalletSecretsWrites()
    await wrapUpAndPersistOutgoingWalletForChange()
  }
  const descriptorScope = {
    walletId,
    networkMode: walletState.networkMode,
    addressType: walletState.addressType,
    accountId: walletState.accountId,
  }
  activateCreatedWalletIdentity(
    descriptorScope,
    useWalletStore.getState().walletStatus === 'unlocked',
  )
  try {
    await orchestrateOnchainLoad({
      ...descriptorScope,
      clearLastSyncTime: true,
    })
  } catch (loadError) {
    if (outgoing != null) {
      await restoreOutgoingWalletAfterFailedLoad(outgoing)
    }
    throw loadError
  }
  if (previousWalletWasUnlocked) {
    await awaitRailReconcilerIdle()
    dropLeftoverLayer2Sessions()
  }
  useWalletStore.getState().writeOnchainDashboard(descriptorScope, { currentAddress: firstAddress })
  commitActiveDashboardScope()
}

function recordInitialSyncFailure(
  setupError: unknown,
  operationScope: OnchainRailDescriptorScope,
): void {
  const syncErrorMessage =
    sanitizeErrorMessageForUi(errorMessage(setupError) ?? String(setupError)) ||
    'Initial sync failed'
  useWalletStore.getState().writeOnchainDashboard(operationScope, {
    initialSyncErrorMessage: syncErrorMessage,
  })
  showInitialSyncFailureToast(setupError, () => {
    void retryInitialEsploraSyncWithWalletStatus()
  })
}

async function runInitialOnchainSetup(walletId: number): Promise<void> {
  const walletState = useWalletStore.getState()
  const { networkMode, addressType, accountId } = walletState
  const operationScope = { walletId, networkMode, addressType, accountId }
  walletState.writeOnchainDashboard(operationScope, { initialSyncErrorMessage: null })
  try {
    await orchestrateOnchainSetupAfterPersist({
      walletId,
      networkMode,
      addressType,
      accountId,
      onSyncError: (setupError) => recordInitialSyncFailure(setupError, operationScope),
    })
  } catch (setupError: unknown) {
    recordInitialSyncFailure(setupError, operationScope)
  }
}

/**
 * Inserts a wallet row and encrypted secrets, activates it, and loads it.
 * The first Esplora scan starts in the background and does not delay navigation.
 * Sync failure is recorded and toasted; it does not reject.
 */
export async function persistAndActivateNewWallet(
  params: PersistAndActivateNewWalletParams,
): Promise<number> {
  const {
    encryptedBlobs,
    firstAddress,
    markNoMnemonicBackup,
    existingWalletNames,
    insertWalletRow,
    queryClient,
  } = params

  await ensureSchemaAndDataMigrated()
  const walletDb = getDatabase()
  let walletId: number
  try {
    walletId = await persistNewWalletWithSecrets({
      walletDb,
      insertWalletRow: () =>
        insertWalletRow({
          name: suggestDefaultWalletName(existingWalletNames),
          createdAt: new Date().toISOString(),
        }),
      encryptedBlobs,
    })
  } catch (secretsError) {
    invalidateWalletRelatedQueriesAndNotifyOtherTabs(queryClient)
    throw secretsError
  }

  if (markNoMnemonicBackup) {
    await setWalletNoMnemonicBackupFlag(walletDb, walletId)
    invalidateWalletRelatedQueriesAndNotifyOtherTabs(queryClient)
  }

  await activateNewWallet(walletId, firstAddress)
  await runInitialOnchainSetup(walletId)
  return walletId
}
