import { useCallback, useMemo, useRef, useState } from 'react'
import { useMutation, useIsFetching } from '@tanstack/react-query'
import type { AddressType, NetworkMode } from '@/stores/walletStore'
import { applyUserInitiatedScopeSwitchRedirect } from '@/lib/navigation/scope-switch-redirect'
import { executeNetworkSwitch } from '@/lib/settings/network-mode-switch'
import { executeSettingsAddressTypeSwitch } from '@/lib/settings/execute-settings-address-type-switch'
import { startNetworkSwitch } from '@/lib/settings/network-switch-abort'
import { activeWalletLoadQueryKeyPrefix } from '@/lib/wallet/wallet-load-query-keys'
import {
  DEFAULT_SWITCHING_ADDRESS_TYPE_STATUS_LINE,
  DEFAULT_SWITCHING_NETWORK_STATUS_LINE,
  LOADING_WALLET_FOR_SWITCH_STATUS_LINE,
} from '@/lib/settings/network-switch-status-messages'

export type DescriptorWalletSwitchContext = 'network' | 'addressType'
export type DescriptorWalletSwitchMutationResult = 'committed' | 'aborted'

function abortSignalForSwitch(
  switchContext: DescriptorWalletSwitchContext,
  addressTypeSwitchAbortRef: { current: AbortController | null },
): AbortSignal {
  if (switchContext === 'network') return startNetworkSwitch()
  addressTypeSwitchAbortRef.current?.abort()
  const controller = new AbortController()
  addressTypeSwitchAbortRef.current = controller
  return controller.signal
}

export function useDescriptorWalletSwitchMutation(
  switchContext: 'network',
): {
  mutate: (target: NetworkMode) => void
  mutateAsync: (target: NetworkMode) => Promise<DescriptorWalletSwitchMutationResult>
  isSwitching: boolean
  statusLine: string | null
}
export function useDescriptorWalletSwitchMutation(
  switchContext: 'addressType',
): {
  mutate: (target: AddressType) => void
  mutateAsync: (target: AddressType) => Promise<DescriptorWalletSwitchMutationResult>
  isSwitching: boolean
  statusLine: string | null
}
export function useDescriptorWalletSwitchMutation(switchContext: DescriptorWalletSwitchContext) {
  const [switchPhaseMessage, setSwitchPhaseMessage] = useState<string | null>(
    null,
  )
  const addressTypeSwitchAbortRef = useRef<AbortController | null>(null)

  const bootstrapFetchingRaw =
    useIsFetching({ queryKey: [...activeWalletLoadQueryKeyPrefix] }) > 0

  const runSwitch = useCallback(
    async (
      target: NetworkMode | AddressType,
    ): Promise<DescriptorWalletSwitchMutationResult> => {
      const signal = abortSignalForSwitch(switchContext, addressTypeSwitchAbortRef)
      const onPhase = (message: string) => {
        if (signal.aborted) return
        setSwitchPhaseMessage(message)
      }
      try {
        if (switchContext === 'network') {
          const targetNetwork = target as NetworkMode
          await executeNetworkSwitch({
            targetNetwork,
            onPhase,
            signal,
          })
          if (signal.aborted) return 'aborted'
          await applyUserInitiatedScopeSwitchRedirect({
            kind: 'network',
            targetNetwork,
          })
          return 'committed'
        }
        await executeSettingsAddressTypeSwitch({
          targetAddressType: target as AddressType,
          onPhase,
          signal,
        })
        return signal.aborted ? 'aborted' : 'committed'
      } finally {
        if (!signal.aborted) setSwitchPhaseMessage(null)
      }
    },
    [switchContext],
  )

  const mutation = useMutation({
    mutationFn: runSwitch,
  })

  const isSwitching =
    switchContext === 'network'
      ? bootstrapFetchingRaw || mutation.isPending
      : mutation.isPending

  const statusLine = useMemo(() => {
    if (switchContext === 'network') {
      if (bootstrapFetchingRaw) return LOADING_WALLET_FOR_SWITCH_STATUS_LINE
      if (mutation.isPending) {
        return switchPhaseMessage ?? DEFAULT_SWITCHING_NETWORK_STATUS_LINE
      }
      return null
    }
    if (mutation.isPending) {
      return switchPhaseMessage ?? DEFAULT_SWITCHING_ADDRESS_TYPE_STATUS_LINE
    }
    return null
  }, [
    switchContext,
    bootstrapFetchingRaw,
    mutation.isPending,
    switchPhaseMessage,
  ])

  return {
    mutate: mutation.mutate,
    mutateAsync: mutation.mutateAsync,
    isSwitching,
    statusLine,
  }
}
