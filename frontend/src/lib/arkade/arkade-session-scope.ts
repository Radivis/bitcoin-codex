import type { ArkadeSupportedNetworkMode } from '@/lib/arkade/arkade-endpoints'
import {
  arkadeRailScopesEqual,
  type ArkadeRailScope,
} from '@/lib/wallet/lifecycle/arkade-rail-types'

/** One Arkade wallet on a network that has an operator. */
export interface ArkadeWalletKey {
  walletId: number
  networkMode: ArkadeSupportedNetworkMode
  arkadeAccountId: string
}

export const ARKADE_SESSION_NOT_OPEN_ERROR = 'Arkade session is not open'
export const ARKADE_SESSION_SCOPE_MISMATCH_ERROR =
  'Arkade session scope does not match the open wallet'
export const ARKADE_PERSIST_SCOPE_CHANGED_ERROR =
  'Arkade persistence flush was skipped (session scope changed)'

export function assertArkadeOpenSessionMatchesScope(
  activeSession: ArkadeRailScope | null,
  requested: ArkadeRailScope,
): void {
  if (activeSession == null) {
    throw new Error(ARKADE_SESSION_NOT_OPEN_ERROR)
  }
  if (!arkadeRailScopesEqual(activeSession, requested)) {
    throw new Error(ARKADE_SESSION_SCOPE_MISMATCH_ERROR)
  }
}

/**
 * Persistence must target the wallet that owns the open session.
 * A newly activated wallet can still see the previous account id; writing that
 * account into the new wallet throws "Unknown Arkade account".
 */
export function arkadeOpenSessionMatchesSaveTarget(
  activeSession: ArkadeRailScope | null,
  target: ArkadeRailScope,
): boolean {
  return arkadeRailScopesEqual(activeSession, target)
}

/**
 * A persistence flush may write only when the session that started the work is still open.
 * A null stamp means the work began with no session and must not adopt a later one.
 */
export function stampedPersistScopeStillMatchesOpenSession(
  scopeAtStart: ArkadeRailScope | null,
  openSession: ArkadeRailScope | null,
): boolean {
  if (scopeAtStart == null) {
    return false
  }
  return arkadeOpenSessionMatchesSaveTarget(openSession, scopeAtStart)
}

export function arkadeLoadedSnapshotMatchesActiveWallet(params: {
  loadPhase: string
  railScope: ArkadeRailScope | null
  walletId: number
  networkMode: ArkadeRailScope['networkMode']
  arkadeAccountId: string | null
}): boolean {
  if (
    params.loadPhase !== 'loaded' ||
    params.railScope == null ||
    params.arkadeAccountId == null
  ) {
    return false
  }
  return arkadeRailScopesEqual(params.railScope, {
    walletId: params.walletId,
    networkMode: params.networkMode,
    arkadeAccountId: params.arkadeAccountId,
  })
}
