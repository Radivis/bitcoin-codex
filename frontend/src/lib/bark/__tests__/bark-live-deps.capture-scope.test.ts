import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AddressType } from '@/lib/wallet/wallet-domain-types'
import { BARK_SESSION_SCOPE_MISMATCH_ERROR } from '@/lib/bark/bark-wallet-queries'
import {
  replaceBarkLoadLifecycleSnapshotForTests,
  resetBarkLoadLifecycleStateForTests,
} from '@/lib/wallet/lifecycle/bark-load-lifecycle-orchestrator'
import { useDashboardStore } from '@/stores/dashboardStore'
import { useWalletStore } from '@/stores/walletStore'

const barkWorker = vi.hoisted(() => ({
  estimateBoardOffchainFee: vi.fn(),
  prepareBoardFunding: vi.fn(),
  boardPsbt: vi.fn(),
  estimateSendOnchain: vi.fn(),
  estimateOffboardAll: vi.fn(),
  readSpendableBalance: vi.fn(),
  sendOnchain: vi.fn(),
  offboardAll: vi.fn(),
  estimateEmergencyExit: vi.fn(),
  startEmergencyExit: vi.fn(),
  readPendingEmergencyClaim: vi.fn(),
  drainEmergencyExits: vi.fn(),
  writePendingEmergencyClaim: vi.fn(),
  broadcastEmergencyExitClaim: vi.fn(),
  syncEmergencyExits: vi.fn(),
}))

const orchestrateBarkSync = vi.hoisted(() => vi.fn())

vi.mock('@/workers/bark-factory', () => ({
  getBarkWorker: () => barkWorker,
}))

vi.mock('@/lib/wallet/lifecycle/bark-sync-lifecycle-orchestrator', () => ({
  orchestrateBarkSync: (...args: unknown[]) => orchestrateBarkSync(...args),
}))

vi.mock('@/stores/cryptoStore', () => ({
  useCryptoStore: {
    getState: () => ({
      prepareOnchainSendTransaction: vi.fn(),
      signFundingPsbt: vi.fn(),
      applyUnconfirmedFundingTx: vi.fn(),
    }),
  },
}))

import { barkBoardPerformDeps, barkBoardReviewDeps } from '@/lib/bark/bark-board-live-deps'
import { barkOffboardPerformDeps } from '@/lib/bark/bark-offboard-live-deps'
import {
  barkEmergencyExitClaimDeps,
  barkEmergencyExitStartDeps,
} from '@/lib/bark/bark-emergency-exit-live-deps'

const FIRST_BARK_SCOPE = { walletId: 1, networkMode: 'signet' as const }
const SECOND_BARK_SCOPE = { walletId: 2, networkMode: 'signet' as const }

function loadBarkScope(scope: typeof FIRST_BARK_SCOPE) {
  useWalletStore.setState({
    activeWalletId: scope.walletId,
    networkMode: 'signet',
    addressType: AddressType.Taproot,
    accountId: 0,
    loadedDescriptorWallet: {
      networkMode: 'signet',
      addressType: AddressType.Taproot,
      accountId: 0,
    },
  })
  useDashboardStore.getState().setActiveDashboardScopes({
    onchain: null,
    lightning: null,
    arkade: null,
    bark: scope,
  })
  replaceBarkLoadLifecycleSnapshotForTests({
    loadPhase: 'loaded',
    networkMode: 'signet',
    railScope: scope,
    errorMessage: null,
    receiveKeyIndex: 0,
  })
}

function switchBarkScopeToSecondWallet() {
  loadBarkScope(SECOND_BARK_SCOPE)
}

describe('Bark live deps capture the starting scope', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    resetBarkLoadLifecycleStateForTests()
    useDashboardStore.getState().clearActiveDashboardScopes()
    loadBarkScope(FIRST_BARK_SCOPE)
    barkWorker.prepareBoardFunding.mockResolvedValue({
      fundingAddress: 'tb1qboard',
      expiryHeight: 100,
    })
    barkWorker.boardPsbt.mockResolvedValue({
      fundingTxid: 'aa',
      vtxoAmountSats: 9_000,
      movementId: 4,
    })
    barkWorker.sendOnchain.mockResolvedValue('bb')
    barkWorker.offboardAll.mockResolvedValue('cc')
    barkWorker.startEmergencyExit.mockResolvedValue(undefined)
    barkWorker.readPendingEmergencyClaim.mockResolvedValue(null)
    barkWorker.drainEmergencyExits.mockResolvedValue({
      psbtHex: '00',
      rawTxHex: '00',
      vtxoIds: ['vtxo-1'],
    })
    barkWorker.writePendingEmergencyClaim.mockResolvedValue(undefined)
    orchestrateBarkSync.mockResolvedValue(undefined)
  })

  it('bark board prepareBoardFunding after scope switch does not hit the new session', async () => {
    const deps = barkBoardReviewDeps('signet')
    switchBarkScopeToSecondWallet()

    await expect(deps.prepareBoardFunding()).rejects.toThrow(BARK_SESSION_SCOPE_MISMATCH_ERROR)
    expect(barkWorker.prepareBoardFunding).not.toHaveBeenCalled()
  })

  it('bark board submitBoardPsbt after scope switch does not hit the new session', async () => {
    const deps = barkBoardPerformDeps()
    switchBarkScopeToSecondWallet()

    await expect(deps.submitBoardPsbt('signed-psbt')).rejects.toThrow(
      BARK_SESSION_SCOPE_MISMATCH_ERROR,
    )
    expect(barkWorker.boardPsbt).not.toHaveBeenCalled()
  })

  it('bark offboard sendOnchain after scope switch does not hit the new session', async () => {
    const deps = barkOffboardPerformDeps()
    switchBarkScopeToSecondWallet()

    await expect(deps.sendOnchain('tb1qcurrent', 10_000)).rejects.toThrow(
      BARK_SESSION_SCOPE_MISMATCH_ERROR,
    )
    expect(barkWorker.sendOnchain).not.toHaveBeenCalled()
  })

  it('bark offboard offboardAll after scope switch does not hit the new session', async () => {
    const deps = barkOffboardPerformDeps()
    switchBarkScopeToSecondWallet()

    await expect(deps.offboardAll('tb1qcurrent')).rejects.toThrow(
      BARK_SESSION_SCOPE_MISMATCH_ERROR,
    )
    expect(barkWorker.offboardAll).not.toHaveBeenCalled()
  })

  it('bark emergency exit start after scope switch does not hit the new session', async () => {
    const deps = barkEmergencyExitStartDeps()
    switchBarkScopeToSecondWallet()

    await expect(deps.start(['vtxo-1'])).rejects.toThrow(BARK_SESSION_SCOPE_MISMATCH_ERROR)
    expect(barkWorker.startEmergencyExit).not.toHaveBeenCalled()
  })

  it('bark emergency exit drain after scope switch does not hit the new session', async () => {
    const deps = barkEmergencyExitClaimDeps()
    switchBarkScopeToSecondWallet()

    await expect(deps.drain('tb1qcurrent', 2, [])).rejects.toThrow(
      BARK_SESSION_SCOPE_MISMATCH_ERROR,
    )
    expect(barkWorker.drainEmergencyExits).not.toHaveBeenCalled()
  })

  it('bark emergency exit pending-claim write after scope switch does not hit the new session', async () => {
    const deps = barkEmergencyExitClaimDeps()
    switchBarkScopeToSecondWallet()

    await expect(
      deps.rememberPendingClaim({ txid: 'claim-txid', vtxoIds: ['vtxo-1'] }),
    ).rejects.toThrow(BARK_SESSION_SCOPE_MISMATCH_ERROR)
    expect(barkWorker.writePendingEmergencyClaim).not.toHaveBeenCalled()
  })

  it('bark board syncBark after switch uses the captured wallet', async () => {
    const deps = barkBoardPerformDeps()
    switchBarkScopeToSecondWallet()

    await deps.syncBark()

    expect(orchestrateBarkSync).toHaveBeenCalledWith({
      walletId: 1,
      networkMode: 'signet',
      throwOnError: false,
    })
  })
})
