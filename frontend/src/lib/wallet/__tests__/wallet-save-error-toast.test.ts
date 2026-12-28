import { describe, expect, it, vi } from 'vitest'
import { toast } from 'sonner'
import { OnchainSaveBlockingLockError } from '@/lib/wallet/lifecycle/onchain-save-lifecycle-orchestrator'
import { ArkadeSaveBlockingLockError } from '@/lib/wallet/lifecycle/arkade-save-lifecycle-orchestrator'
import { NearZeroWalletSwitchRestoreError } from '@/lib/wallet/prepare-active-wallet-switch'
import {
  reportOnchainSaveBlockingLock,
  reportWalletSaveBlockingLock,
  reportWalletSwitchError,
} from '@/lib/wallet/wallet-save-error-toast'

vi.mock('sonner', () => ({
  toast: {
    error: vi.fn(),
  },
}))

describe('wallet-save-error-toast', () => {
  it('lock rejection shows toast starting with Latest wallet data could not be saved', () => {
    const reported = reportOnchainSaveBlockingLock(new OnchainSaveBlockingLockError())

    expect(reported).toBe(true)
    expect(toast.error).toHaveBeenCalledWith(
      "Latest wallet data couldn't be saved. Use Retry on the dashboard before locking.",
    )
  })

  it('lock rejection shows toast for Arkade save-error block', () => {
    const reported = reportWalletSaveBlockingLock(new ArkadeSaveBlockingLockError())

    expect(reported).toBe(true)
    expect(toast.error).toHaveBeenCalledWith(
      "Latest wallet data couldn't be saved. Use Retry on the dashboard before locking.",
    )
  })

  it('wallet switch save-error shows toast asking to retry before switching', () => {
    reportWalletSwitchError(new OnchainSaveBlockingLockError())

    expect(toast.error).toHaveBeenCalledWith(
      "Latest wallet data couldn't be saved. Use Retry on the dashboard before switching wallets.",
    )
  })

  it('wallet switch failure shows the sanitized error', () => {
    reportWalletSwitchError(new Error('target load failed'))

    expect(toast.error).toHaveBeenCalledWith('target load failed')
  })

  it('failed near-zero restore toast does not ask for a password unlock', () => {
    reportWalletSwitchError(new NearZeroWalletSwitchRestoreError())

    expect(toast.error).toHaveBeenCalledWith(
      'Could not restore the wallet session. Try again.',
    )
  })
})
