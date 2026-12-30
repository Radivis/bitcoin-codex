import { beforeEach, describe, expect, it, vi } from 'vitest'

const switchToLabNetworkNow = vi.hoisted(() => vi.fn())
const switchDescriptorWalletNow = vi.hoisted(() => vi.fn().mockResolvedValue(undefined))
const wrapUpRailsBeforeNetworkSwitch = vi.hoisted(() => vi.fn().mockResolvedValue(undefined))
const getCommittedNetworkMode = vi.hoisted(() => vi.fn(() => 'testnet' as const))
const walletSession = vi.hoisted(() => ({ walletStatus: 'unlocked' as string }))

vi.mock('@/stores/walletStore', () => ({
  useWalletStore: {
    getState: () => ({
      walletStatus: walletSession.walletStatus,
      activeWalletId: 7,
      addressType: 'taproot',
      accountId: 0,
      setNetworkMode: vi.fn(),
    }),
  },
  getCommittedNetworkMode,
}))

vi.mock('@/lib/lab/switch-to-lab-network', () => ({
  switchToLabNetworkNow,
}))

vi.mock('@/lib/wallet/lifecycle/wrap-up-rails-for-network-switch', () => ({
  wrapUpRailsBeforeNetworkSwitch,
}))

vi.mock('@/lib/wallet/settings-switch-wallet', () => ({
  switchDescriptorWalletNow,
}))

vi.mock('@/workers/lab-factory', () => ({
  terminateLabWorker: vi.fn(),
}))

vi.mock('@/stores/dashboardStore', () => ({
  useDashboardStore: {
    getState: () => ({
      beginNetworkSwitchLoading: vi.fn(),
      endDashboardSwitchLoading: vi.fn(),
    }),
  },
}))

import { executeNetworkSwitch } from '@/lib/settings/network-mode-switch'
import { resetNetworkSwitchQueueForTests } from '@/lib/settings/network-switch-abort'
import { useReceiveStore } from '@/stores/receiveStore'
import { useSendStore } from '@/stores/sendStore'
import type { LightningInvoice } from '@/stores/lightningStore'

describe('executeNetworkSwitch lab failure', () => {
  beforeEach(() => {
    resetNetworkSwitchQueueForTests()
    vi.clearAllMocks()
    getCommittedNetworkMode.mockReturnValue('testnet')
    wrapUpRailsBeforeNetworkSwitch.mockResolvedValue(undefined)
    switchToLabNetworkNow.mockResolvedValue(true)
    switchDescriptorWalletNow.mockResolvedValue(undefined)
    walletSession.walletStatus = 'unlocked'
    useSendStore.getState().reset()
    useReceiveStore.setState({ activeInvoice: null, sessionInvoices: [] })
  })

  it('wraps up rails itself when the wallet is locked', async () => {
    walletSession.walletStatus = 'locked'

    await executeNetworkSwitch({ targetNetwork: 'signet' })

    expect(switchDescriptorWalletNow).not.toHaveBeenCalled()
    expect(wrapUpRailsBeforeNetworkSwitch).toHaveBeenCalledTimes(1)
  })

  it('executeNetworkSwitch does not refresh Arkade or Bark after commit', async () => {
    await executeNetworkSwitch({ targetNetwork: 'signet' })

    expect(switchDescriptorWalletNow).toHaveBeenCalledWith(
      expect.objectContaining({ targetNetworkMode: 'signet' }),
    )
    expect(wrapUpRailsBeforeNetworkSwitch).not.toHaveBeenCalled()
  })

  it('leaves rail wrap-up to the lab switch', async () => {
    await executeNetworkSwitch({ targetNetwork: 'lab' })

    expect(switchToLabNetworkNow).toHaveBeenCalled()
    expect(wrapUpRailsBeforeNetworkSwitch).not.toHaveBeenCalled()
  })

  it('rejects when the lab switch fails', async () => {
    switchToLabNetworkNow.mockResolvedValue(false)

    await expect(executeNetworkSwitch({ targetNetwork: 'lab' })).rejects.toThrow(
      'Failed to start lab',
    )
  })

  it('resolves when a newer switch aborts the lab turn', async () => {
    const controller = new AbortController()
    switchToLabNetworkNow.mockImplementation(async () => {
      controller.abort()
      return false
    })

    await expect(
      executeNetworkSwitch({ targetNetwork: 'lab', signal: controller.signal }),
    ).resolves.toBeUndefined()
  })

  it('clears unconfirmed Send review after a committed network switch', async () => {
    useSendStore.setState({
      step: 2,
      recipient: 'tb1qwalletb',
      amount: '1000',
      psbt: 'cHNidA==',
    })

    await executeNetworkSwitch({ targetNetwork: 'signet' })

    expect(useSendStore.getState().step).toBe(1)
    expect(useSendStore.getState().recipient).toBe('')
    expect(useSendStore.getState().psbt).toBeNull()
  })

  it('committed network switch clears Lightning receive invoices', async () => {
    const invoice: LightningInvoice = {
      bolt11: 'lnbc1previouswalletinvoice',
      paymentHash: 'hash-previous',
      amountSats: 1000,
      description: 'previous wallet',
      expirySeconds: 3600,
      createdAt: '2026-01-01T00:00:00.000Z',
      status: 'pending',
    }
    useReceiveStore.setState({ activeInvoice: invoice, sessionInvoices: [invoice] })

    await executeNetworkSwitch({ targetNetwork: 'signet' })

    expect(useReceiveStore.getState().activeInvoice).toBeNull()
    expect(useReceiveStore.getState().sessionInvoices).toEqual([])
  })

  it('aborted lab switch keeps Lightning receive invoices', async () => {
    const invoice: LightningInvoice = {
      bolt11: 'lnbc1previouswalletinvoice',
      paymentHash: 'hash-previous',
      amountSats: 1000,
      description: 'previous wallet',
      expirySeconds: 3600,
      createdAt: '2026-01-01T00:00:00.000Z',
      status: 'pending',
    }
    useReceiveStore.setState({ activeInvoice: invoice, sessionInvoices: [invoice] })
    const controller = new AbortController()
    switchToLabNetworkNow.mockImplementation(async () => {
      controller.abort()
      return false
    })

    await executeNetworkSwitch({ targetNetwork: 'lab', signal: controller.signal })

    expect(useReceiveStore.getState().activeInvoice?.bolt11).toBe(invoice.bolt11)
    expect(useReceiveStore.getState().sessionInvoices).toHaveLength(1)
  })

  it('does not clear Send review when the lab switch is aborted', async () => {
    useSendStore.setState({ step: 2, recipient: 'tb1qwalletb' })
    const controller = new AbortController()
    switchToLabNetworkNow.mockImplementation(async () => {
      controller.abort()
      return false
    })

    await executeNetworkSwitch({ targetNetwork: 'lab', signal: controller.signal })

    expect(useSendStore.getState().step).toBe(2)
    expect(useSendStore.getState().recipient).toBe('tb1qwalletb')
  })
})
