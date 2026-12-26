import type { ConnectedLightningWallet } from '@/lib/lightning/lightning-backend-service'
import type { LightningNetworkMode } from '@/lib/lightning/lightning-utils'
import { lightningRailScopeKey } from '@/lib/wallet/lifecycle/lightning-rail-types'
import { railQueryKey } from '@/lib/wallet/session/rail-query-keys'

/** Per-connection NWC balance (wallet management, receive). */
export function lnWalletBalanceQueryKey(params: {
  connectionId: string
  walletId: number
  networkMode: LightningNetworkMode
}) {
  return railQueryKey(
    'lightning',
    lightningRailScopeKey(params),
    'wallet-balance',
    params.connectionId,
  )
}

/** NWC chain tip vs Esplora tip for connection network plausibility checks. */
export function lnNwcNetworkPlausibilityQueryKey(
  wallet: Pick<ConnectedLightningWallet, 'id' | 'walletId' | 'networkMode'> | null,
) {
  if (wallet == null) {
    return railQueryKey('lightning', null, 'nwc-network-plausibility')
  }
  return railQueryKey(
    'lightning',
    lightningRailScopeKey(wallet),
    'nwc-network-plausibility',
    wallet.id,
  )
}

/** Send-page connection picker balance (NWC live fetch). */
export function sendPageLnBalanceQueryKey(
  connectionId: string,
  scopeKey: string | null = null,
) {
  return ['wallet', 'lightning', scopeKey ?? 'inactive', 'send-page-balance', connectionId] as const
}
