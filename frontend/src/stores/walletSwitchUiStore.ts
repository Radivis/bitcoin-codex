import { create } from 'zustand'
import { DEFAULT_SWITCHING_WALLET_STATUS_LINE } from '@/lib/wallet/wallet-switch-status-messages'

type WalletSwitchUiState = {
  activeSignal: AbortSignal | null
  phaseMessage: string | null
  beginWalletSwitchUi: (signal: AbortSignal) => void
  reportWalletSwitchUiPhase: (signal: AbortSignal, message: string) => void
  endWalletSwitchUi: (signal: AbortSignal) => void
}

export const useWalletSwitchUiStore = create<WalletSwitchUiState>((set, get) => ({
  activeSignal: null,
  phaseMessage: null,
  beginWalletSwitchUi: (signal) => {
    set({ activeSignal: signal, phaseMessage: null })
  },
  reportWalletSwitchUiPhase: (signal, message) => {
    if (get().activeSignal !== signal || signal.aborted) return
    set({ phaseMessage: message })
  },
  endWalletSwitchUi: (signal) => {
    if (get().activeSignal !== signal) return
    set({ activeSignal: null, phaseMessage: null })
  },
}))

export function walletSwitchUiStatusLine(
  activeSignal: AbortSignal | null,
  phaseMessage: string | null,
): string | null {
  if (activeSignal == null) return null
  return phaseMessage ?? DEFAULT_SWITCHING_WALLET_STATUS_LINE
}

export function resetWalletSwitchUiStoreForTests(): void {
  useWalletSwitchUiStore.setState({ activeSignal: null, phaseMessage: null })
}
