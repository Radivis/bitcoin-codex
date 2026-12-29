import { beforeEach, describe, expect, it, vi } from 'vitest'
import { registerAppRouter } from '@/lib/shared/app-router'
import {
  applyUserInitiatedScopeSwitchRedirect,
  clearStaleUiAfterCommittedScopeSwitch,
  destinationAfterUserInitiatedScopeSwitch,
  LAB_INDEX_PATH,
  WALLET_DASHBOARD_PATH,
} from '@/lib/navigation/scope-switch-redirect'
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
    reviewChangeSats: 500,
  })
}

const PREVIOUS_BOLT11 = 'lnbc1previouswalletinvoice'

function previousInvoice(): LightningInvoice {
  return {
    bolt11: PREVIOUS_BOLT11,
    paymentHash: 'hash-previous',
    amountSats: 1000,
    description: 'previous wallet',
    expirySeconds: 3600,
    createdAt: '2026-01-01T00:00:00.000Z',
    status: 'pending',
  }
}

function seedPreviousLightningInvoice(): void {
  const invoice = previousInvoice()
  useReceiveStore.setState({
    activeInvoice: invoice,
    sessionInvoices: [invoice],
  })
}

describe('destinationAfterUserInitiatedScopeSwitch', () => {
  it('wallet switch from Send redirects to Dashboard', () => {
    expect(destinationAfterUserInitiatedScopeSwitch('/wallet/send', { kind: 'wallet' })).toEqual({
      action: 'navigate',
      to: WALLET_DASHBOARD_PATH,
    })
  })

  it('network switch from Send redirects to Dashboard', () => {
    expect(
      destinationAfterUserInitiatedScopeSwitch('/wallet/send', {
        kind: 'network',
        targetNetwork: 'signet',
      }),
    ).toEqual({ action: 'navigate', to: WALLET_DASHBOARD_PATH })
  })

  it('selecting Labnet redirects to the Lab index', () => {
    expect(
      destinationAfterUserInitiatedScopeSwitch('/wallet/send', {
        kind: 'network',
        targetNetwork: 'lab',
      }),
    ).toEqual({ action: 'navigate', to: LAB_INDEX_PATH })
    expect(
      destinationAfterUserInitiatedScopeSwitch('/settings', {
        kind: 'network',
        targetNetwork: 'lab',
      }),
    ).toEqual({ action: 'navigate', to: LAB_INDEX_PATH })
  })

  it('already on Dashboard does not navigate for wallet or live-network switches', () => {
    expect(destinationAfterUserInitiatedScopeSwitch('/wallet', { kind: 'wallet' })).toEqual({
      action: 'none',
    })
    expect(
      destinationAfterUserInitiatedScopeSwitch('/wallet', {
        kind: 'network',
        targetNetwork: 'testnet',
      }),
    ).toEqual({ action: 'none' })
  })

  it('setup, library, and settings skip Dashboard redirect except Labnet', () => {
    expect(
      destinationAfterUserInitiatedScopeSwitch('/wallet/setup/create', { kind: 'wallet' }),
    ).toEqual({ action: 'none' })
    expect(
      destinationAfterUserInitiatedScopeSwitch('/library', {
        kind: 'network',
        targetNetwork: 'signet',
      }),
    ).toEqual({ action: 'none' })
    expect(
      destinationAfterUserInitiatedScopeSwitch('/settings/features', {
        kind: 'network',
        targetNetwork: 'mutinynet',
      }),
    ).toEqual({ action: 'none' })
  })

  it('wallet switch from a Lab page redirects to Dashboard', () => {
    expect(destinationAfterUserInitiatedScopeSwitch('/lab/blocks', { kind: 'wallet' })).toEqual({
      action: 'navigate',
      to: WALLET_DASHBOARD_PATH,
    })
  })

  it('already on Lab index does not navigate when selecting Labnet', () => {
    expect(
      destinationAfterUserInitiatedScopeSwitch('/lab', {
        kind: 'network',
        targetNetwork: 'lab',
      }),
    ).toEqual({ action: 'none' })
  })
})

describe('applyUserInitiatedScopeSwitchRedirect', () => {
  beforeEach(() => {
    useSendStore.getState().reset()
    useReceiveStore.setState({ activeInvoice: null, sessionInvoices: [] })
  })

  it('navigates from Send on a wallet switch', async () => {
    const navigate = vi.fn()
    registerAppRouter({
      state: { location: { pathname: '/wallet/send' } },
      navigate,
    })

    await applyUserInitiatedScopeSwitchRedirect({ kind: 'wallet' })

    expect(navigate).toHaveBeenCalledWith({ to: WALLET_DASHBOARD_PATH })
  })

  it('navigates from Receive on a live network switch', async () => {
    const navigate = vi.fn()
    registerAppRouter({
      state: { location: { pathname: '/wallet/receive' } },
      navigate,
    })

    await applyUserInitiatedScopeSwitchRedirect({
      kind: 'network',
      targetNetwork: 'mutinynet',
    })

    expect(navigate).toHaveBeenCalledWith({ to: WALLET_DASHBOARD_PATH })
  })

  it('navigates to Lab index when the user selects Labnet', async () => {
    const navigate = vi.fn()
    registerAppRouter({
      state: { location: { pathname: '/wallet/send' } },
      navigate,
    })

    await applyUserInitiatedScopeSwitchRedirect({
      kind: 'network',
      targetNetwork: 'lab',
    })

    expect(navigate).toHaveBeenCalledWith({ to: LAB_INDEX_PATH })
  })

  it('redirect navigates without clearing scoped UI', async () => {
    const navigate = vi.fn()
    seedUnconfirmedSendReview()
    seedPreviousLightningInvoice()
    registerAppRouter({
      state: { location: { pathname: '/wallet/send' } },
      navigate,
    })

    await applyUserInitiatedScopeSwitchRedirect({ kind: 'wallet' })

    expect(navigate).toHaveBeenCalledWith({ to: WALLET_DASHBOARD_PATH })
    expect(useSendStore.getState().step).toBe(2)
    expect(useSendStore.getState().recipient).toBe('tb1qwalletb')
    expect(useReceiveStore.getState().activeInvoice?.bolt11).toBe(PREVIOUS_BOLT11)
  })

  it('does not navigate when already on Dashboard', async () => {
    const navigate = vi.fn()
    registerAppRouter({
      state: { location: { pathname: '/wallet' } },
      navigate,
    })

    await applyUserInitiatedScopeSwitchRedirect({ kind: 'wallet' })

    expect(navigate).not.toHaveBeenCalled()
  })
})

describe('clearStaleUiAfterCommittedScopeSwitch', () => {
  beforeEach(() => {
    useSendStore.getState().reset()
    useReceiveStore.setState({ activeInvoice: null, sessionInvoices: [] })
  })

  it('clears unconfirmed Send review state', () => {
    seedUnconfirmedSendReview()
    clearStaleUiAfterCommittedScopeSwitch()
    expect(useSendStore.getState()).toEqual(
      expect.objectContaining({
        step: 1,
        recipient: '',
        amount: '',
        psbt: null,
        reviewFeeSats: null,
      }),
    )
  })

  it('committed scope clear drops Lightning receive invoices', () => {
    seedPreviousLightningInvoice()
    clearStaleUiAfterCommittedScopeSwitch()
    expect(useReceiveStore.getState().activeInvoice).toBeNull()
    expect(useReceiveStore.getState().sessionInvoices).toEqual([])
  })
})
