import { toast } from 'sonner'
import { sanitizeErrorMessageForUi } from '@/lib/shared/sanitize-error-for-ui'
import { errorMessage } from '@/lib/shared/utils'
import { OnchainSaveBlockingLockError } from '@/lib/wallet/lifecycle/onchain-save-lifecycle-orchestrator'
import { ArkadeSaveBlockingLockError } from '@/lib/wallet/lifecycle/arkade-save-lifecycle-orchestrator'
import { LightningSaveBlockingLockError } from '@/lib/wallet/lifecycle/lightning-save-lifecycle-orchestrator'

const WALLET_SAVE_BLOCKING_LOCK_MESSAGE =
  "Latest wallet data couldn't be saved. Use Retry on the dashboard before locking."

const WALLET_SAVE_BLOCKING_SWITCH_MESSAGE =
  "Latest wallet data couldn't be saved. Use Retry on the dashboard before switching wallets."

function isWalletSaveBlockingError(error: unknown): boolean {
  return (
    error instanceof OnchainSaveBlockingLockError ||
    error instanceof ArkadeSaveBlockingLockError ||
    error instanceof LightningSaveBlockingLockError
  )
}

export function reportWalletSaveBlockingLock(error: unknown): boolean {
  if (!isWalletSaveBlockingError(error)) {
    return false
  }
  toast.error(WALLET_SAVE_BLOCKING_LOCK_MESSAGE)
  return true
}

/** @deprecated Use reportWalletSaveBlockingLock */
export function reportOnchainSaveBlockingLock(error: unknown): boolean {
  return reportWalletSaveBlockingLock(error)
}

export function reportWalletSwitchError(error: unknown): void {
  if (isWalletSaveBlockingError(error)) {
    toast.error(WALLET_SAVE_BLOCKING_SWITCH_MESSAGE)
    return
  }
  const detail = sanitizeErrorMessageForUi(errorMessage(error))
  toast.error(detail || 'Failed to switch wallet')
}
