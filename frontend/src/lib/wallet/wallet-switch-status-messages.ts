/** Fallback when phase callback has not run yet — wallet switch. */
export const DEFAULT_SWITCHING_WALLET_STATUS_LINE = 'Switching wallet…'

const UNKNOWN_WALLET_SWITCH_NAME = 'wallet'

export function walletSwitchDisplayName(walletName: string | undefined): string {
  const trimmed = walletName?.trim()
  return trimmed ? trimmed : UNKNOWN_WALLET_SWITCH_NAME
}

/** Shown while persisting the outgoing wallet. */
export function savingPreviousWalletMessage(walletName: string): string {
  return `Switching wallet: Saving ${walletSwitchDisplayName(walletName)} data`
}

/** Shown while loading the destination wallet into WASM. */
export function loadingTargetWalletMessage(walletName: string): string {
  return `Switching wallet: Loading ${walletSwitchDisplayName(walletName)} data`
}

/** Shown while background Esplora sync starts for the destination wallet. */
export function syncingTargetWalletMessage(walletName: string): string {
  return `Updating wallet: Syncing ${walletSwitchDisplayName(walletName)}`
}

export type WalletSwitchPhaseReporter = (message: string) => void
