import { useCallback, useRef, useState, type ReactNode } from 'react'
import { WalletUnlock } from '@/components/WalletUnlock'
import {
  ensureWalletUnlockedForAction,
  isWalletReadyForSecretsAccess,
  WalletUnlockRequiredError,
} from '@/lib/wallet/require-unlocked-wallet'

type PendingUnlockAction = () => void | Promise<void>

type PendingUnlock = {
  action: PendingUnlockAction
  settle: () => void
}

export function useRequireUnlockedWallet(): {
  runWhenUnlocked: (action: PendingUnlockAction) => Promise<void>
  unlockDialog: ReactNode
} {
  const [showUnlockDialog, setShowUnlockDialog] = useState(false)
  const pendingUnlockRef = useRef<PendingUnlock | null>(null)

  const settlePendingUnlock = useCallback((runAction: boolean) => {
    const pendingUnlock = pendingUnlockRef.current
    pendingUnlockRef.current = null
    if (pendingUnlock == null) return
    if (!runAction) {
      pendingUnlock.settle()
      return
    }
    void Promise.resolve(pendingUnlock.action()).finally(() => {
      pendingUnlock.settle()
    })
  }, [])

  const runWhenUnlocked = useCallback(
    async (action: PendingUnlockAction) => {
      if (isWalletReadyForSecretsAccess()) {
        await action()
        return
      }

      try {
        await ensureWalletUnlockedForAction()
        await action()
      } catch (error) {
        if (!(error instanceof WalletUnlockRequiredError)) {
          throw error
        }
        await new Promise<void>((resolve) => {
          pendingUnlockRef.current = { action, settle: resolve }
          setShowUnlockDialog(true)
        })
      }
    },
    [],
  )

  const unlockDialog = showUnlockDialog ? (
    <WalletUnlock
      onDismiss={() => {
        settlePendingUnlock(false)
        setShowUnlockDialog(false)
      }}
      onUnlockSuccess={() => {
        setShowUnlockDialog(false)
        settlePendingUnlock(true)
      }}
    />
  ) : null

  return { runWhenUnlocked, unlockDialog }
}
