import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useWalletStore } from '@/stores/walletStore'
import {
  getLockLifecycleSnapshot,
  resetLockLifecycleStateForTests,
  syncLockLifecycleFromWalletStore,
  syncLockLifecycleWithActiveWallet,
} from '@/lib/wallet/lifecycle/lock-lifecycle-orchestrator'
import { readWalletSessionContext } from '@/lib/wallet/session/wallet-session-context'

const discardArkadeSessionForWalletDeletion = vi.hoisted(() => vi.fn())
const closeArkadeSession = vi.hoisted(() => vi.fn())

vi.mock('@/lib/arkade/arkade-session-service', () => ({
  discardArkadeSessionForWalletDeletion,
  closeArkadeSession,
}))

vi.mock('@/db/wallet-secrets-write-tracker', () => ({
  awaitInFlightWalletSecretsWrites: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('@/workers/secrets-channel', () => ({
  resetSecretsChannel: vi.fn(),
}))

const terminateWorker = vi.hoisted(() => vi.fn())
const dropLeftoverLayer2Sessions = vi.hoisted(() => vi.fn())
const awaitRailReconcilerIdle = vi.hoisted(() => vi.fn().mockResolvedValue(undefined))

vi.mock('@/stores/cryptoStore', () => ({
  useCryptoStore: {
    getState: () => ({ terminateWorker }),
  },
}))

const terminateLightningWorker = vi.hoisted(() => vi.fn())
const forgetLightningWallet = vi.hoisted(() => vi.fn())
const lightningWorkerIfExists = vi.hoisted(() => ({
  current: null as { forgetLightningWallet: typeof forgetLightningWallet } | null,
}))

vi.mock('@/workers/lightning/factory', () => ({
  terminateLightningWorker,
  getLightningWorkerIfExists: () => lightningWorkerIfExists.current,
}))

vi.mock('@/lib/wallet/session/rail-reconciler', () => ({
  awaitRailReconcilerIdle: (...args: unknown[]) => awaitRailReconcilerIdle(...args),
}))

vi.mock('@/lib/wallet/session/drop-leftover-layer2-sessions', () => ({
  dropLeftoverLayer2Sessions: (...args: unknown[]) => dropLeftoverLayer2Sessions(...args),
}))

const cancelQueries = vi.hoisted(() => vi.fn().mockResolvedValue(undefined))
const removeQueries = vi.hoisted(() => vi.fn())

vi.mock('@/lib/shared/app-query-client', () => ({
  appQueryClient: {
    cancelQueries: (...args: unknown[]) => cancelQueries(...args),
    removeQueries: (...args: unknown[]) => removeQueries(...args),
  },
}))

import { finalizeWalletDeletion } from '@/lib/wallet/wallet-delete-finalize'
import {
  resetLightningRpcInFlightForTests,
  trackLightningPayment,
} from '@/lib/lightning/lightning-rpc-inflight'

describe('finalizeWalletDeletion', () => {
  beforeEach(() => {
    discardArkadeSessionForWalletDeletion.mockReset()
    discardArkadeSessionForWalletDeletion.mockResolvedValue(undefined)
    closeArkadeSession.mockReset()
    terminateWorker.mockReset()
    terminateLightningWorker.mockReset()
    forgetLightningWallet.mockReset()
    forgetLightningWallet.mockResolvedValue(undefined)
    dropLeftoverLayer2Sessions.mockReset()
    awaitRailReconcilerIdle.mockReset().mockResolvedValue(undefined)
    cancelQueries.mockReset().mockResolvedValue(undefined)
    removeQueries.mockReset()
    lightningWorkerIfExists.current = { forgetLightningWallet }
    resetLightningRpcInFlightForTests()
    resetLockLifecycleStateForTests()
    useWalletStore.getState().resetWallet()
    useWalletStore.getState().setActiveWallet(2)
  })

  it('deleting the active wallet waits for Lightning payments, then terminates the lightning worker', async () => {
    let releasePayment: () => void = () => undefined
    const payment = trackLightningPayment(
      new Promise<void>((resolve) => {
        releasePayment = resolve
      }),
    )

    const finalizing = finalizeWalletDeletion({
      deletedWalletId: 2,
      wasActiveWallet: true,
      nextActiveWalletId: 1,
    })
    await vi.waitFor(() => expect(terminateWorker).toHaveBeenCalledTimes(1))
    expect(terminateLightningWorker).not.toHaveBeenCalled()

    releasePayment()
    await payment
    await finalizing

    expect(terminateLightningWorker).toHaveBeenCalledTimes(1)
  })

  it('deleting another wallet forgets it in the lightning worker', async () => {
    await finalizeWalletDeletion({
      deletedWalletId: 3,
      wasActiveWallet: false,
      nextActiveWalletId: 2,
    })

    expect(forgetLightningWallet).toHaveBeenCalledWith(3)
    expect(terminateLightningWorker).not.toHaveBeenCalled()
  })

  it('tears down the crypto worker without discarding Arkade again', async () => {
    await finalizeWalletDeletion({
      deletedWalletId: 2,
      wasActiveWallet: true,
      nextActiveWalletId: 1,
    })

    expect(discardArkadeSessionForWalletDeletion).not.toHaveBeenCalled()
    expect(closeArkadeSession).not.toHaveBeenCalled()
    expect(useWalletStore.getState().activeWalletId).toBe(1)
    expect(useWalletStore.getState().walletStatus).toBe('locked')
    expect(terminateWorker).toHaveBeenCalledTimes(1)
  })

  it('finalizeWalletDeletion does not purge Lightning as a rail stop', async () => {
    const purgeLightningConnectionsFromMemory = vi.spyOn(
      (await import('@/stores/lightningStore')).useLightningStore.getState(),
      'purgeLightningConnectionsFromMemory',
    )

    await finalizeWalletDeletion({
      deletedWalletId: 2,
      wasActiveWallet: true,
      nextActiveWalletId: 1,
    })

    expect(purgeLightningConnectionsFromMemory).not.toHaveBeenCalled()
  })

  it('finalizeWalletDeletion locks the session before changing activeWalletId', async () => {
    useWalletStore.setState({ walletStatus: 'unlocked' })
    syncLockLifecycleWithActiveWallet(2)
    syncLockLifecycleFromWalletStore()
    expect(getLockLifecycleSnapshot().phase).toBe('unlocked')

    const sessionKindsWhenActiveWalletChanges: string[] = []
    const unsubscribe = useWalletStore.subscribe((state, previousState) => {
      if (state.activeWalletId === previousState.activeWalletId) return
      sessionKindsWhenActiveWalletChanges.push(readWalletSessionContext().kind)
    })

    await finalizeWalletDeletion({
      deletedWalletId: 2,
      wasActiveWallet: true,
      nextActiveWalletId: 1,
    })
    unsubscribe()

    expect(sessionKindsWhenActiveWalletChanges).toEqual(['locked'])
    expect(useWalletStore.getState().activeWalletId).toBe(1)
    expect(readWalletSessionContext()).toEqual({ kind: 'locked', walletId: 1 })
  })

  it('finalizeWalletDeletion drops leftover L2 sessions after reconciler idle', async () => {
    const callOrder: string[] = []
    awaitRailReconcilerIdle.mockImplementation(async () => {
      callOrder.push('reconcilerIdle')
    })
    dropLeftoverLayer2Sessions.mockImplementation(() => {
      callOrder.push('dropLeftover')
    })
    terminateWorker.mockImplementation(() => {
      callOrder.push('terminateWorker')
    })

    await finalizeWalletDeletion({
      deletedWalletId: 2,
      wasActiveWallet: true,
      nextActiveWalletId: 1,
    })

    expect(callOrder).toEqual(['reconcilerIdle', 'dropLeftover', 'terminateWorker'])
  })

  it('active wallet deletion removes wallet dashboard queries', async () => {
    await finalizeWalletDeletion({
      deletedWalletId: 2,
      wasActiveWallet: true,
      nextActiveWalletId: 1,
    })

    expect(cancelQueries).toHaveBeenCalledWith({ queryKey: ['wallet'] })
    expect(removeQueries).toHaveBeenCalledWith({ queryKey: ['wallet'] })
  })
})
