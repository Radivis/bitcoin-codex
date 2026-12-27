import { useCallback, useMemo, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { useWallets } from '@/db/hooks'
import {
  inFlightWalletSwitchTarget,
  startNetworkSwitch,
} from '@/lib/settings/network-switch-abort'
import { prepareActiveWalletSwitch } from '@/lib/wallet/prepare-active-wallet-switch'
import { DEFAULT_SWITCHING_WALLET_STATUS_LINE } from '@/lib/wallet/wallet-switch-status-messages'
import { useWalletStore } from '@/stores/walletStore'

export function useActiveWalletSwitchMutation(): {
  mutate: (walletId: number) => void
  mutateAsync: (walletId: number) => Promise<void>
  isSwitching: boolean
  statusLine: string | null
} {
  const [switchPhaseMessage, setSwitchPhaseMessage] = useState<string | null>(null)
  const { data: wallets = [] } = useWallets()

  const runSwitch = useCallback(
    async (walletId: number) => {
      if (walletId === inFlightWalletSwitchTarget()) {
        return
      }

      const signal = startNetworkSwitch()
      const destinationWalletName = walletNameForId(wallets, walletId)
      const outgoingWalletName = walletNameForId(
        wallets,
        useWalletStore.getState().activeWalletId,
      )
      const onPhase = (message: string) => {
        if (signal.aborted) return
        setSwitchPhaseMessage(message)
      }
      try {
        await prepareActiveWalletSwitch(walletId, {
          signal,
          onPhase,
          destinationWalletName,
          outgoingWalletName,
        })
      } finally {
        if (!signal.aborted) setSwitchPhaseMessage(null)
      }
    },
    [wallets],
  )

  const mutation = useMutation({
    mutationFn: runSwitch,
  })

  const statusLine = useMemo(() => {
    if (!mutation.isPending) return null
    return switchPhaseMessage ?? DEFAULT_SWITCHING_WALLET_STATUS_LINE
  }, [mutation.isPending, switchPhaseMessage])

  return {
    mutate: mutation.mutate,
    mutateAsync: mutation.mutateAsync,
    isSwitching: mutation.isPending,
    statusLine,
  }
}

function walletNameForId(
  wallets: { walletId: number; name: string }[],
  walletId: number | null,
): string | undefined {
  if (walletId == null) return undefined
  return wallets.find((wallet) => wallet.walletId === walletId)?.name
}
