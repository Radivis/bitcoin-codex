import { useCallback, type ReactNode } from 'react'
import { toast } from 'sonner'
import { useDescriptorWalletSwitchMutation } from '@/hooks/useDescriptorWalletSwitchMutation'
import { useRequireUnlockedWallet } from '@/hooks/useRequireUnlockedWallet'
import { useFeatureStore } from '@/stores/featureStore'
import {
  inFlightNetworkSwitchTarget,
  isNetworkOrWalletSwitchInFlight,
} from '@/lib/settings/network-switch-abort'
import {
  selectCommittedNetworkMode,
  useWalletStore,
  type NetworkMode,
} from '@/stores/walletStore'

export const MAINNET_ACCESS_REQUIRED_MESSAGE =
  'Activate Mainnet access in Settings → Features before selecting Mainnet.'

export type NetworkSelectionResult = 'committed' | 'aborted' | 'ignored'

export function useNetworkModeSelection(): {
  displayNetworkMode: NetworkMode
  regtestEnabled: boolean
  mainnetSelectionBlocked: boolean
  isSwitching: boolean
  statusLine: string | null
  selectNetwork: (network: NetworkMode) => Promise<NetworkSelectionResult>
  unlockDialog: ReactNode
} {
  const displayNetworkMode = useWalletStore(selectCommittedNetworkMode)
  const activeWalletId = useWalletStore((walletState) => walletState.activeWalletId)
  const isMainnetAccessEnabled = useFeatureStore(
    (featureState) => featureState.isMainnetAccessEnabled,
  )
  const regtestEnabled = useFeatureStore((featureState) => featureState.isRegtestModeEnabled)
  const { runWhenUnlocked, unlockDialog } = useRequireUnlockedWallet()
  const { mutateAsync: switchMutateAsync, isSwitching, statusLine } =
    useDescriptorWalletSwitchMutation('network')

  const mainnetSelectionBlocked = !isMainnetAccessEnabled && displayNetworkMode !== 'mainnet'

  const selectNetwork = useCallback(
    async (network: NetworkMode): Promise<NetworkSelectionResult> => {
      if (network === 'mainnet' && mainnetSelectionBlocked) {
        toast.info(MAINNET_ACCESS_REQUIRED_MESSAGE)
        return 'ignored'
      }
      if (network === displayNetworkMode && !isNetworkOrWalletSwitchInFlight()) {
        return 'ignored'
      }
      // A repeated click on the loading network must not restart its switch.
      if (network === inFlightNetworkSwitchTarget()) return 'ignored'

      const runSwitch = () => switchMutateAsync(network)
      if (activeWalletId === null) {
        return runSwitch()
      }

      let selectionResult: NetworkSelectionResult = 'ignored'
      await runWhenUnlocked(async () => {
        selectionResult = await runSwitch()
      })
      return selectionResult
    },
    [
      activeWalletId,
      displayNetworkMode,
      mainnetSelectionBlocked,
      runWhenUnlocked,
      switchMutateAsync,
    ],
  )

  return {
    displayNetworkMode,
    regtestEnabled,
    mainnetSelectionBlocked,
    isSwitching,
    statusLine,
    selectNetwork,
    unlockDialog,
  }
}
