import { pathnameIsWalletRoute, pathnameIsWalletSetupRoute } from '@/lib/shared/pathname-is-wallet-route'
import { getAppRouter } from '@/lib/shared/app-router'
import { useSendStore } from '@/stores/sendStore'
import type { NetworkMode } from '@/stores/walletStore'

export const WALLET_DASHBOARD_PATH = '/wallet'
export const LAB_INDEX_PATH = '/lab'

export type UserInitiatedScopeSwitch =
  | { kind: 'wallet' }
  | { kind: 'network'; targetNetwork: NetworkMode }

export type ScopeSwitchRedirect =
  | { action: 'none' }
  | { action: 'navigate'; to: typeof WALLET_DASHBOARD_PATH | typeof LAB_INDEX_PATH }

function isWalletDashboardPath(pathname: string): boolean {
  return pathname === WALLET_DASHBOARD_PATH || pathname === `${WALLET_DASHBOARD_PATH}/`
}

function isLabIndexPath(pathname: string): boolean {
  return pathname === LAB_INDEX_PATH || pathname === `${LAB_INDEX_PATH}/`
}

function isLabSectionPath(pathname: string): boolean {
  return pathname === LAB_INDEX_PATH || pathname.startsWith(`${LAB_INDEX_PATH}/`)
}

/**
 * User-initiated wallet/network switches leave wallet-specific screens so
 * scoped UI cannot keep painting the previous wallet or network.
 * Selecting Labnet opens Lab instead of the wallet Dashboard.
 * Lab's own `/lab` beforeLoad auto-switch must not call this.
 */
export function destinationAfterUserInitiatedScopeSwitch(
  pathname: string,
  scopeSwitch: UserInitiatedScopeSwitch,
): ScopeSwitchRedirect {
  if (pathnameIsWalletSetupRoute(pathname)) {
    return { action: 'none' }
  }

  if (scopeSwitch.kind === 'network' && scopeSwitch.targetNetwork === 'lab') {
    if (isLabIndexPath(pathname)) return { action: 'none' }
    return { action: 'navigate', to: LAB_INDEX_PATH }
  }

  if (isWalletDashboardPath(pathname)) {
    return { action: 'none' }
  }

  if (pathnameIsWalletRoute(pathname) || isLabSectionPath(pathname)) {
    return { action: 'navigate', to: WALLET_DASHBOARD_PATH }
  }

  return { action: 'none' }
}

/** Drop Send review/draft so a later visit cannot confirm the previous wallet's tx. */
export function clearStaleUiAfterCommittedScopeSwitch(): void {
  useSendStore.getState().reset()
}

export function applyUserInitiatedScopeSwitchRedirect(
  scopeSwitch: UserInitiatedScopeSwitch,
): void {
  clearStaleUiAfterCommittedScopeSwitch()
  const appRouter = getAppRouter()
  if (appRouter == null) return
  const redirect = destinationAfterUserInitiatedScopeSwitch(
    appRouter.state.location.pathname,
    scopeSwitch,
  )
  if (redirect.action === 'navigate') {
    void appRouter.navigate({ to: redirect.to })
  }
}
