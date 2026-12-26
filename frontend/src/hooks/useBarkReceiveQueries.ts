import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { useBarkLoadLifecycleSnapshot } from '@/hooks/useBarkLoadLifecycleSnapshot'
import { useRailQueryGate } from '@/hooks/useRailQueryGate'
import {
  barkQueryFnForScope,
  barkScopeQueryKey,
  withCapturedBarkWorker,
} from '@/lib/bark/bark-wallet-queries'
import { rememberBarkReceiveKeyIndex } from '@/lib/wallet/lifecycle/bark-load-lifecycle-orchestrator'
import { errorMessage } from '@/lib/shared/utils'
import { getActiveBarkDashboardScope } from '@/lib/wallet/session/active-dashboard-scopes'
import type { BarkRailScope } from '@/lib/wallet/lifecycle/bark-rail-types'
import { useDashboardStore } from '@/stores/dashboardStore'
import { getBarkWorker } from '@/workers/bark-factory'

export function barkReceiveAddressQueryKey(
  scope: BarkRailScope | null,
  receiveKeyIndex: number | null,
) {
  return barkScopeQueryKey(scope, 'receive-address', receiveKeyIndex)
}

export function barkReceivePaymentCountQueryKey(
  scope: BarkRailScope | null,
  receiveKeyIndex: number | null,
) {
  return barkScopeQueryKey(scope, 'receive-payment-count', receiveKeyIndex)
}

export function useBarkReceiveAddressQuery() {
  const barkScope = useDashboardStore((state) => state.activeDashboardScopes.bark)
  const gate = useRailQueryGate('bark')
  const snapshot = useBarkLoadLifecycleSnapshot()
  const receiveKeyIndex = snapshot.receiveKeyIndex
  const sessionReady = gate.enabled && barkScope != null && receiveKeyIndex != null

  return useQuery({
    queryKey: barkReceiveAddressQueryKey(barkScope, receiveKeyIndex),
    enabled: sessionReady,
    queryFn: () => {
      if (receiveKeyIndex == null) {
        throw new Error('Bark receive key index is missing')
      }
      return barkQueryFnForScope(barkScope, () =>
        getBarkWorker().peekReceiveAddress(receiveKeyIndex),
      )
    },
    staleTime: Number.POSITIVE_INFINITY,
  })
}

export function useBarkReceivePaymentCountQuery() {
  const barkScope = useDashboardStore((state) => state.activeDashboardScopes.bark)
  const gate = useRailQueryGate('bark')
  const snapshot = useBarkLoadLifecycleSnapshot()
  const addressQuery = useBarkReceiveAddressQuery()
  const receiveKeyIndex = snapshot.receiveKeyIndex
  const addressReady =
    addressQuery.isSuccess &&
    typeof addressQuery.data === 'string' &&
    addressQuery.data.length > 0
  const sessionReady = gate.enabled && barkScope != null && receiveKeyIndex != null

  return useQuery({
    queryKey: barkReceivePaymentCountQueryKey(barkScope, receiveKeyIndex),
    enabled: sessionReady && addressReady,
    queryFn: () => {
      if (receiveKeyIndex == null) {
        throw new Error('Bark receive key index is missing')
      }
      return barkQueryFnForScope(barkScope, () =>
        getBarkWorker().receivePaymentCount(receiveKeyIndex),
      )
    },
  })
}

export function useBarkRevealReceiveAddressMutation() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async () => {
      const operationScope = getActiveBarkDashboardScope()
      if (operationScope == null) {
        throw new Error('Bark session is not ready')
      }
      const revealed = await withCapturedBarkWorker(operationScope, () =>
        getBarkWorker().revealNextReceiveAddress(),
      )
      queryClient.setQueryData(
        barkReceiveAddressQueryKey(operationScope, revealed.index),
        revealed.address,
      )
      rememberBarkReceiveKeyIndex(revealed.index, operationScope)
      return revealed
    },
    onSuccess: () => {
      toast.success('New Bark address generated')
    },
    onError: (err) => {
      toast.error(errorMessage(err))
    },
  })
}
