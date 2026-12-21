import type { QueryClient } from '@tanstack/react-query'
import { ensureSchemaAndDataMigrated, getDatabase } from '@/db/database'
import { setWalletNoMnemonicBackupFlag } from '@/db/wallet-no-mnemonic-backup'
import {
  persistNewWalletWithSecrets,
  type SplitWalletSecretsEncryptedBlobs,
} from '@/db/wallet-persistence'
import { suggestDefaultWalletName } from '@/lib/wallet/default-wallet-name'
import { toBitcoinNetwork } from '@/lib/wallet/bitcoin-utils'
import { markOnchainRailLoadedAfterExternalHydration } from '@/lib/wallet/lifecycle/onchain-load-lifecycle-orchestrator'
import { orchestrateOnchainSetupAfterPersist } from '@/lib/wallet/lifecycle/onchain-setup-lifecycle'
import {
  orchestrateLock,
  syncLockLifecycleFromWalletStore,
} from '@/lib/wallet/lifecycle/lock-lifecycle-orchestrator'
import { retryInitialEsploraSyncWithWalletStatus } from '@/lib/wallet/wallet-utils'
import { showInitialSyncFailureToast } from '@/lib/wallet/wallet-sync-error-toast'
import { invalidateWalletRelatedQueriesAndNotifyOtherTabs } from '@/lib/wallet/wallet-query-cache-sync'
import { ensureWalletSecretsSession } from '@/lib/wallet/wallet-secrets-session'
import { sanitizeErrorMessageForUi } from '@/lib/shared/sanitize-error-for-ui'
import { errorMessage } from '@/lib/shared/utils'
import { startAutoLockTimer } from '@/stores/sessionStore'
import { useWalletStore, type NetworkMode } from '@/stores/walletStore'
import { ensureSecretsChannel } from '@/workers/secrets-channel'
import { commitActiveDashboardScope } from '@/lib/wallet/session/sync-active-dashboard-scopes'
import type { OnchainRailDescriptorScope } from '@/lib/wallet/lifecycle/onchain-rail-types'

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

function activateNewWallet(walletId: number, firstAddress: string): void {
  const walletState = useWalletStore.getState()
  const descriptorScope = {
    walletId,
    networkMode: walletState.networkMode,
    addressType: walletState.addressType,
    accountId: walletState.accountId,
  }
  // Mark loaded before the wallet id or unlock is visible so the reconciler
  // adopts this snapshot instead of starting a second on-chain load.
  markOnchainRailLoadedAfterExternalHydration(descriptorScope)
  walletState.setActiveWallet(walletId)
  walletState.commitLoadedDescriptorWallet({
    networkMode: descriptorScope.networkMode,
    addressType: descriptorScope.addressType,
    accountId: descriptorScope.accountId,
  })
  walletState.writeOnchainDashboard(descriptorScope, { currentAddress: firstAddress })
  walletState.setWalletStatus('unlocked')
  syncLockLifecycleFromWalletStore()
  commitActiveDashboardScope()
  startAutoLockTimer(() => void orchestrateLock())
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

  activateNewWallet(walletId, firstAddress)
  await runInitialOnchainSetup(walletId)
  return walletId
}
