import { beforeEach, describe, expect, it } from 'vitest'
import { AddressType } from '@/stores/walletStore'
import {
  dashboardSwitchLoadingMessage,
  networkSwitchDashboardLoadingMessage,
  useDashboardStore,
  walletSwitchDashboardLoadingMessage,
} from '@/stores/dashboardStore'

const onchainScope = {
  walletId: 1,
  networkMode: 'signet' as const,
  addressType: AddressType.Taproot,
  accountId: 0,
}

const allScopes = {
  onchain: onchainScope,
  lightning: { walletId: 1, networkMode: 'signet' as const },
  arkade: { walletId: 1, networkMode: 'signet' as const, arkadeAccountId: 'conn-1' },
  bark: { walletId: 1, networkMode: 'signet' as const },
}

describe('dashboardStore active scopes', () => {
  beforeEach(() => {
    useDashboardStore.getState().clearActiveDashboardScopes()
    useDashboardStore.setState({ dashboardSwitchLoading: null })
  })

  it('dashboardStore active scopes start as none', () => {
    expect(useDashboardStore.getState().activeDashboardScopes).toEqual({
      onchain: null,
      lightning: null,
      arkade: null,
      bark: null,
    })
  })

  it('setActiveDashboardScopes stores each rail on dashboardStore', () => {
    useDashboardStore.getState().setActiveDashboardScopes(allScopes)

    expect(useDashboardStore.getState().activeDashboardScopes).toEqual(allScopes)
  })

  it('setting active scopes does not clear network switch loading', () => {
    const signal = new AbortController().signal
    useDashboardStore.getState().beginNetworkSwitchLoading(signal, 'signet', true)
    useDashboardStore.getState().setActiveDashboardScopes(allScopes)

    expect(useDashboardStore.getState().dashboardSwitchLoading?.signal).toBe(signal)
    expect(useDashboardStore.getState().activeDashboardScopes).toEqual(allScopes)
  })

  it('clearing network switch loading does not clear active scopes', () => {
    const signal = new AbortController().signal
    useDashboardStore.getState().setActiveDashboardScopes(allScopes)
    useDashboardStore.getState().beginNetworkSwitchLoading(signal, 'signet', true)
    useDashboardStore.getState().endDashboardSwitchLoading(signal)

    expect(useDashboardStore.getState().dashboardSwitchLoading).toBeNull()
    expect(useDashboardStore.getState().activeDashboardScopes).toEqual(allScopes)
  })

  it('clearActiveDashboardScopes sets every rail to none', () => {
    useDashboardStore.getState().setActiveDashboardScopes(allScopes)
    useDashboardStore.getState().clearActiveDashboardScopes()

    expect(useDashboardStore.getState().activeDashboardScopes).toEqual({
      onchain: null,
      lightning: null,
      arkade: null,
      bark: null,
    })
  })

  it('mutating the caller scope after set does not change dashboardStore', () => {
    const onchain = { ...onchainScope }
    const lightning = { ...allScopes.lightning }
    const arkade = { ...allScopes.arkade }
    const bark = { ...allScopes.bark }

    useDashboardStore.getState().setActiveDashboardScopes({
      onchain,
      lightning,
      arkade,
      bark,
    })

    onchain.walletId = 99
    lightning.walletId = 99
    arkade.arkadeAccountId = 'conn-mutated'
    bark.networkMode = 'mainnet'

    expect(useDashboardStore.getState().activeDashboardScopes).toEqual(allScopes)
  })
})

describe('dashboardStore network switch loading', () => {
  beforeEach(() => {
    useDashboardStore.getState().clearActiveDashboardScopes()
    useDashboardStore.setState({ dashboardSwitchLoading: null })
  })

  it('names the network in the placeholder sentence', () => {
    expect(networkSwitchDashboardLoadingMessage('testnet')).toBe(
      'Loading data for Testnet network',
    )
  })

  it('keeps the successor placeholder when the previous signal is aborted', () => {
    const firstSwitch = new AbortController()
    const successorSwitch = new AbortController()
    const { beginNetworkSwitchLoading, endDashboardSwitchLoading } = useDashboardStore.getState()
    beginNetworkSwitchLoading(firstSwitch.signal, 'testnet', true)
    firstSwitch.abort()
    beginNetworkSwitchLoading(successorSwitch.signal, 'signet', true)

    endDashboardSwitchLoading(firstSwitch.signal)

    expect(useDashboardStore.getState().dashboardSwitchLoading).toEqual({
      signal: successorSwitch.signal,
      networkMode: 'signet',
      includeLayer2Rails: true,
    })

    endDashboardSwitchLoading(successorSwitch.signal)
    expect(useDashboardStore.getState().dashboardSwitchLoading).toBeNull()
  })

  it('lets a successor that does not load clear an aborted placeholder', () => {
    const abortedSwitch = new AbortController()
    const { beginNetworkSwitchLoading, endDashboardSwitchLoading, clearAbortedDashboardSwitchLoading } =
      useDashboardStore.getState()
    beginNetworkSwitchLoading(abortedSwitch.signal, 'testnet', false)
    abortedSwitch.abort()

    endDashboardSwitchLoading(abortedSwitch.signal)
    expect(useDashboardStore.getState().dashboardSwitchLoading?.networkMode).toBe('testnet')

    clearAbortedDashboardSwitchLoading()
    expect(useDashboardStore.getState().dashboardSwitchLoading).toBeNull()
  })

  it('does not clear a live placeholder from another signal', () => {
    const networkSwitch = new AbortController()
    const addressTypeSwitch = new AbortController()
    const { beginNetworkSwitchLoading, endDashboardSwitchLoading, clearAbortedDashboardSwitchLoading } =
      useDashboardStore.getState()
    beginNetworkSwitchLoading(networkSwitch.signal, 'signet', true)

    endDashboardSwitchLoading(addressTypeSwitch.signal)
    clearAbortedDashboardSwitchLoading()

    expect(useDashboardStore.getState().dashboardSwitchLoading?.signal).toBe(networkSwitch.signal)
  })
})

describe('dashboardStore wallet switch loading', () => {
  beforeEach(() => {
    useDashboardStore.getState().clearActiveDashboardScopes()
    useDashboardStore.setState({ dashboardSwitchLoading: null })
  })

  it('names the destination wallet in the placeholder sentence', () => {
    expect(walletSwitchDashboardLoadingMessage('Beta')).toBe('Loading data for Beta')
  })

  it('keeps the successor wallet placeholder when the previous signal is aborted', () => {
    const firstSwitch = new AbortController()
    const successorSwitch = new AbortController()
    const { beginWalletSwitchLoading, endDashboardSwitchLoading } = useDashboardStore.getState()
    beginWalletSwitchLoading(firstSwitch.signal, 'Alpha', 'signet')
    firstSwitch.abort()
    beginWalletSwitchLoading(successorSwitch.signal, 'Beta', 'signet')

    endDashboardSwitchLoading(firstSwitch.signal)

    expect(useDashboardStore.getState().dashboardSwitchLoading).toEqual({
      signal: successorSwitch.signal,
      networkMode: 'signet',
      includeLayer2Rails: true,
      walletName: 'Beta',
    })
    expect(
      dashboardSwitchLoadingMessage(useDashboardStore.getState().dashboardSwitchLoading!),
    ).toBe(walletSwitchDashboardLoadingMessage('Beta'))

    endDashboardSwitchLoading(successorSwitch.signal)
    expect(useDashboardStore.getState().dashboardSwitchLoading).toBeNull()
  })

  it('a network switch successor keeps its placeholder after a wallet switch is aborted', () => {
    const walletSwitch = new AbortController()
    const networkSwitch = new AbortController()
    const { beginWalletSwitchLoading, beginNetworkSwitchLoading, endDashboardSwitchLoading } =
      useDashboardStore.getState()
    beginWalletSwitchLoading(walletSwitch.signal, 'Beta', 'signet')
    expect(
      dashboardSwitchLoadingMessage(useDashboardStore.getState().dashboardSwitchLoading!),
    ).toBe(walletSwitchDashboardLoadingMessage('Beta'))
    walletSwitch.abort()
    beginNetworkSwitchLoading(networkSwitch.signal, 'testnet', true)

    endDashboardSwitchLoading(walletSwitch.signal)

    expect(useDashboardStore.getState().dashboardSwitchLoading).toEqual({
      signal: networkSwitch.signal,
      networkMode: 'testnet',
      includeLayer2Rails: true,
    })
    expect(
      dashboardSwitchLoadingMessage(useDashboardStore.getState().dashboardSwitchLoading!),
    ).toBe(networkSwitchDashboardLoadingMessage('testnet'))
  })
})
