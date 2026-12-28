import { beforeEach, describe, expect, it, vi } from 'vitest'
import { registerAppRouter } from '@/lib/shared/app-router'
import {
  applyUserInitiatedScopeSwitchRedirect,
  clearStaleUiAfterCommittedScopeSwitch,
  destinationAfterUserInitiatedScopeSwitch,
  LAB_INDEX_PATH,
  WALLET_DASHBOARD_PATH,
} from '@/lib/navigation/scope-switch-redirect'
import { useSendStore } from '@/stores/sendStore'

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
  })

  it('clears unconfirmed Send review and navigates from Send on a wallet switch', () => {
    const navigate = vi.fn()
    seedUnconfirmedSendReview()
    registerAppRouter({
      state: { location: { pathname: '/wallet/send' } },
      navigate,
    })

    applyUserInitiatedScopeSwitchRedirect({ kind: 'wallet' })

    expect(navigate).toHaveBeenCalledWith({ to: WALLET_DASHBOARD_PATH })
    expect(useSendStore.getState().step).toBe(1)
    expect(useSendStore.getState().recipient).toBe('')
    expect(useSendStore.getState().psbt).toBeNull()
    expect(useSendStore.getState().reviewFeeSats).toBeNull()
  })

  it('clears unconfirmed Send review and navigates from Send on a live network switch', () => {
    const navigate = vi.fn()
    seedUnconfirmedSendReview()
    registerAppRouter({
      state: { location: { pathname: '/wallet/receive' } },
      navigate,
    })

    applyUserInitiatedScopeSwitchRedirect({ kind: 'network', targetNetwork: 'mutinynet' })

    expect(navigate).toHaveBeenCalledWith({ to: WALLET_DASHBOARD_PATH })
    expect(useSendStore.getState().step).toBe(1)
    expect(useSendStore.getState().amount).toBe('')
  })

  it('navigates to Lab index when the user selects Labnet', () => {
    const navigate = vi.fn()
    seedUnconfirmedSendReview()
    registerAppRouter({
      state: { location: { pathname: '/wallet/send' } },
      navigate,
    })

    applyUserInitiatedScopeSwitchRedirect({ kind: 'network', targetNetwork: 'lab' })

    expect(navigate).toHaveBeenCalledWith({ to: LAB_INDEX_PATH })
    expect(useSendStore.getState().step).toBe(1)
  })

  it('does not navigate when already on Dashboard', () => {
    const navigate = vi.fn()
    registerAppRouter({
      state: { location: { pathname: '/wallet' } },
      navigate,
    })

    applyUserInitiatedScopeSwitchRedirect({ kind: 'wallet' })

    expect(navigate).not.toHaveBeenCalled()
  })
})

describe('clearStaleUiAfterCommittedScopeSwitch', () => {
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
})
