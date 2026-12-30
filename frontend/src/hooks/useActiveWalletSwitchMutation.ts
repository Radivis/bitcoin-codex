import { useCallback } from 'react'
import { useMutation } from '@tanstack/react-query'
import { useWallets } from '@/db/hooks'
import {
  startNetworkSwitch,
  walletSwitchIsLoadingTarget,
} from '@/lib/settings/network-switch-abort'
import { applyUserInitiatedScopeSwitchRedirect } from '@/lib/navigation/scope-switch-redirect'
import {
  ensureWalletSwitchCanStart,
  prepareActiveWalletSwitch,
} from '@/lib/wallet/prepare-active-wallet-switch'
import { useWalletStore } from '@/stores/walletStore'
import {
  useWalletSwitchUiStore,
  walletSwitchUiStatusLine,
} from '@/stores/walletSwitchUiStore'

export type WalletSwitchMutationResult = 'committed' | 'aborted' | 'ignored'

export function useActiveWalletSwitchMutation(
  options: { redirectAfterCommit?: boolean } = {},
): {
  mutate: (walletId: number) => void
  mutateAsync: (walletId: number) => Promise<WalletSwitchMutationResult>
  isSwitching: boolean
  statusLine: string | null
} {
  const { redirectAfterCommit = true } = options
  const { data: wallets = [] } = useWallets()
  const activeSignal = useWalletSwitchUiStore((state) => state.activeSignal)
  const phaseMessage = useWalletSwitchUiStore((state) => state.phaseMessage)

  const runSwitch = useCallback(
    async (walletId: number): Promise<WalletSwitchMutationResult> => {
      if (walletSwitchIsLoadingTarget(walletId)) {
        return 'ignored'
      }

      await ensureWalletSwitchCanStart()

      const signal = startNetworkSwitch()
      const { beginWalletSwitchUi, reportWalletSwitchUiPhase, endWalletSwitchUi } =
        useWalletSwitchUiStore.getState()
      beginWalletSwitchUi(signal)
      const destinationWalletName = walletNameForId(wallets, walletId)
      const outgoingWalletName = walletNameForId(
        wallets,
        useWalletStore.getState().activeWalletId,
      )
      const onPhase = (message: string) => {
        reportWalletSwitchUiPhase(signal, message)
      }
      try {
        await prepareActiveWalletSwitch(walletId, {
          signal,
          onPhase,
          destinationWalletName,
          outgoingWalletName,
        })
        if (signal.aborted) return 'aborted'
        if (redirectAfterCommit) {
          await applyUserInitiatedScopeSwitchRedirect({ kind: 'wallet' })
        }
        return 'committed'
      } finally {
        endWalletSwitchUi(signal)
      }
    },
    [redirectAfterCommit, wallets],
  )

  const mutation = useMutation({
    mutationFn: runSwitch,
  })

  return {
    mutate: mutation.mutate,
    mutateAsync: mutation.mutateAsync,
    isSwitching: activeSignal != null,
    statusLine: walletSwitchUiStatusLine(activeSignal, phaseMessage),
  }
}

function walletNameForId(
  wallets: { walletId: number; name: string }[],
  walletId: number | null,
): string | undefined {
  if (walletId == null) return undefined
  return wallets.find((wallet) => wallet.walletId === walletId)?.name
}
