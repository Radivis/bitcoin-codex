import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AddressType, type NetworkMode } from '@/stores/walletStore'
import { enqueueNetworkSwitch, resetNetworkSwitchQueueForTests } from '@/lib/settings/network-switch-abort'

const switchDescriptorWalletNow = vi.hoisted(() => vi.fn().mockResolvedValue(undefined))
const setAddressType = vi.hoisted(() => vi.fn())

const walletState = {
  walletStatus: 'unlocked' as 'unlocked' | 'locked',
  networkMode: 'signet' as NetworkMode,
  addressType: AddressType.Taproot,
  accountId: 0,
  loadedDescriptorWallet: null as { addressType: AddressType } | null,
  setAddressType,
}

vi.mock('@/lib/wallet/settings-switch-wallet', () => ({
  switchDescriptorWalletNow: (...args: unknown[]) => switchDescriptorWalletNow(...args),
}))

vi.mock('@/stores/walletStore', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/stores/walletStore')>()
  return {
    ...actual,
    useWalletStore: {
      getState: () => walletState,
    },
    getCommittedAddressType: () =>
      walletState.loadedDescriptorWallet?.addressType ?? walletState.addressType,
  }
})

import { executeSettingsAddressTypeSwitch } from '@/lib/settings/execute-settings-address-type-switch'
import { useReceiveStore } from '@/stores/receiveStore'
import { useSendStore } from '@/stores/sendStore'
import type { LightningInvoice } from '@/stores/lightningStore'

function seedUnconfirmedSendReview(): void {
  useSendStore.setState({
    step: 2,
    recipient: 'tb1qwalletb',
    amount: '1000',
    psbt: 'cHNidA==',
    reviewFeeSats: 200,
  })
}

describe('executeSettingsAddressTypeSwitch', () => {
  beforeEach(() => {
    resetNetworkSwitchQueueForTests()
    vi.clearAllMocks()
    walletState.walletStatus = 'unlocked'
    walletState.networkMode = 'signet'
    walletState.addressType = AddressType.Taproot
    walletState.accountId = 0
    walletState.loadedDescriptorWallet = null
    switchDescriptorWalletNow.mockResolvedValue(undefined)
    useSendStore.getState().reset()
    useReceiveStore.setState({ activeInvoice: null, sessionInvoices: [] })
  })

  it('waits for a network switch and then uses the network that switch committed', async () => {
    let releaseNetworkSwitch = () => {}
    const networkSwitchGate = new Promise<void>((resolve) => {
      releaseNetworkSwitch = resolve
    })
    const networkSwitch = enqueueNetworkSwitch(async () => {
      await networkSwitchGate
      walletState.networkMode = 'testnet'
    })

    const addressTypeSwitch = executeSettingsAddressTypeSwitch({
      targetAddressType: AddressType.SegWit,
    })

    await Promise.resolve()
    expect(switchDescriptorWalletNow).not.toHaveBeenCalled()

    releaseNetworkSwitch()
    await networkSwitch
    await addressTypeSwitch

    expect(switchDescriptorWalletNow).toHaveBeenCalledWith(
      expect.objectContaining({
        targetNetworkMode: 'testnet',
        currentNetworkMode: 'testnet',
        currentAddressType: AddressType.Taproot,
        targetAddressType: AddressType.SegWit,
        targetAccountId: 0,
        currentAccountId: 0,
        phaseContext: 'addressType',
      }),
    )
  })

  it('does not load a wallet when the queued turn is already on the target address type', async () => {
    const networkSwitch = enqueueNetworkSwitch(async () => {
      walletState.addressType = AddressType.SegWit
    })

    const addressTypeSwitch = executeSettingsAddressTypeSwitch({
      targetAddressType: AddressType.SegWit,
    })

    await networkSwitch
    await addressTypeSwitch

    expect(switchDescriptorWalletNow).not.toHaveBeenCalled()
    expect(setAddressType).not.toHaveBeenCalled()
  })

  it('committed address-type switch clears unconfirmed Send review', async () => {
    seedUnconfirmedSendReview()

    await executeSettingsAddressTypeSwitch({
      targetAddressType: AddressType.SegWit,
    })

    expect(useSendStore.getState().step).toBe(1)
    expect(useSendStore.getState().recipient).toBe('')
    expect(useSendStore.getState().psbt).toBeNull()
    expect(useSendStore.getState().reviewFeeSats).toBeNull()
  })

  it('aborted address-type switch keeps unconfirmed Send review', async () => {
    seedUnconfirmedSendReview()
    const controller = new AbortController()
    switchDescriptorWalletNow.mockImplementation(async () => {
      controller.abort()
    })

    await executeSettingsAddressTypeSwitch({
      targetAddressType: AddressType.SegWit,
      signal: controller.signal,
    })

    expect(useSendStore.getState().step).toBe(2)
    expect(useSendStore.getState().recipient).toBe('tb1qwalletb')
    expect(useSendStore.getState().psbt).toBe('cHNidA==')
  })

  it('committed address-type switch clears Lightning receive invoices', async () => {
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

    await executeSettingsAddressTypeSwitch({
      targetAddressType: AddressType.SegWit,
    })

    expect(useReceiveStore.getState().activeInvoice).toBeNull()
    expect(useReceiveStore.getState().sessionInvoices).toEqual([])
  })

  it('aborted address-type switch keeps Lightning receive invoices', async () => {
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
    switchDescriptorWalletNow.mockImplementation(async () => {
      controller.abort()
    })

    await executeSettingsAddressTypeSwitch({
      targetAddressType: AddressType.SegWit,
      signal: controller.signal,
    })

    expect(useReceiveStore.getState().activeInvoice?.bolt11).toBe(invoice.bolt11)
  })

  it('same address type does not clear Lightning receive invoices', async () => {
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

    await executeSettingsAddressTypeSwitch({
      targetAddressType: AddressType.Taproot,
    })

    expect(useReceiveStore.getState().activeInvoice?.bolt11).toBe(invoice.bolt11)
  })

  it('same address type does not clear Send review', async () => {
    seedUnconfirmedSendReview()

    await executeSettingsAddressTypeSwitch({
      targetAddressType: AddressType.Taproot,
    })

    expect(useSendStore.getState().step).toBe(2)
    expect(useSendStore.getState().recipient).toBe('tb1qwalletb')
  })
})
