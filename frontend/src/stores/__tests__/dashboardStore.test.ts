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
    useDashboardStore.setState({ networkSwitchLoading: null })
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

    expect(useDashboardStore.getState().networkSwitchLoading?.signal).toBe(signal)
    expect(useDashboardStore.getState().activeDashboardScopes).toEqual(allScopes)
  })

  it('clearing network switch loading does not clear active scopes', () => {
    const signal = new AbortController().signal
    useDashboardStore.getState().setActiveDashboardScopes(allScopes)
    useDashboardStore.getState().beginNetworkSwitchLoading(signal, 'signet', true)
    useDashboardStore.getState().endNetworkSwitchLoading(signal)

    expect(useDashboardStore.getState().networkSwitchLoading).toBeNull()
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
    useDashboardStore.setState({ networkSwitchLoading: null })
  })

  it('names the network in the placeholder sentence', () => {
    expect(networkSwitchDashboardLoadingMessage('testnet')).toBe(
      'Loading data for Testnet network',
    )
  })

  it('keeps the successor placeholder when the previous signal is aborted', () => {
    const firstSwitch = new AbortController()
    const successorSwitch = new AbortController()
    const { beginNetworkSwitchLoading, endNetworkSwitchLoading } = useDashboardStore.getState()
    beginNetworkSwitchLoading(firstSwitch.signal, 'testnet', true)
    firstSwitch.abort()
    beginNetworkSwitchLoading(successorSwitch.signal, 'signet', true)

    endNetworkSwitchLoading(firstSwitch.signal)

    expect(useDashboardStore.getState().networkSwitchLoading).toEqual({
      signal: successorSwitch.signal,
      networkMode: 'signet',
      includeLayer2Rails: true,
    })

    endNetworkSwitchLoading(successorSwitch.signal)
    expect(useDashboardStore.getState().networkSwitchLoading).toBeNull()
  })

  it('lets a successor that does not load clear an aborted placeholder', () => {
    const abortedSwitch = new AbortController()
    const { beginNetworkSwitchLoading, endNetworkSwitchLoading, clearAbortedNetworkSwitchLoading } =
      useDashboardStore.getState()
    beginNetworkSwitchLoading(abortedSwitch.signal, 'testnet', false)
    abortedSwitch.abort()

    endNetworkSwitchLoading(abortedSwitch.signal)
    expect(useDashboardStore.getState().networkSwitchLoading?.networkMode).toBe('testnet')

    clearAbortedNetworkSwitchLoading()
    expect(useDashboardStore.getState().networkSwitchLoading).toBeNull()
  })

  it('does not clear a live placeholder from another signal', () => {
    const networkSwitch = new AbortController()
    const addressTypeSwitch = new AbortController()
    const { beginNetworkSwitchLoading, endNetworkSwitchLoading, clearAbortedNetworkSwitchLoading } =
      useDashboardStore.getState()
    beginNetworkSwitchLoading(networkSwitch.signal, 'signet', true)

    endNetworkSwitchLoading(addressTypeSwitch.signal)
    clearAbortedNetworkSwitchLoading()

    expect(useDashboardStore.getState().networkSwitchLoading?.signal).toBe(networkSwitch.signal)
  })
})

describe('dashboardStore wallet switch loading', () => {
  beforeEach(() => {
    useDashboardStore.getState().clearActiveDashboardScopes()
    useDashboardStore.setState({ networkSwitchLoading: null })
  })

  it('names the destination wallet in the placeholder sentence', () => {
    expect(walletSwitchDashboardLoadingMessage('Beta')).toBe('Loading data for Beta')
  })

  it('keeps the successor wallet placeholder when the previous signal is aborted', () => {
    const firstSwitch = new AbortController()
    const successorSwitch = new AbortController()
    const { beginWalletSwitchLoading, endNetworkSwitchLoading } = useDashboardStore.getState()
    beginWalletSwitchLoading(firstSwitch.signal, 'Alpha', 'signet')
    firstSwitch.abort()
    beginWalletSwitchLoading(successorSwitch.signal, 'Beta', 'signet')

    endNetworkSwitchLoading(firstSwitch.signal)

    expect(useDashboardStore.getState().networkSwitchLoading).toEqual({
      signal: successorSwitch.signal,
      networkMode: 'signet',
      includeLayer2Rails: true,
      walletName: 'Beta',
    })
    expect(
      dashboardSwitchLoadingMessage(useDashboardStore.getState().networkSwitchLoading!),
    ).toBe('Loading data for Beta')

    endNetworkSwitchLoading(successorSwitch.signal)
    expect(useDashboardStore.getState().networkSwitchLoading).toBeNull()
  })

  it('a network switch successor keeps its placeholder after a wallet switch is aborted', () => {
    const walletSwitch = new AbortController()
    const networkSwitch = new AbortController()
    const { beginWalletSwitchLoading, beginNetworkSwitchLoading, endNetworkSwitchLoading } =
      useDashboardStore.getState()
    beginWalletSwitchLoading(walletSwitch.signal, 'Beta', 'signet')
    expect(
      dashboardSwitchLoadingMessage(useDashboardStore.getState().networkSwitchLoading!),
    ).toBe('Loading data for Beta')
    walletSwitch.abort()
    beginNetworkSwitchLoading(networkSwitch.signal, 'testnet', true)

    endNetworkSwitchLoading(walletSwitch.signal)

    expect(useDashboardStore.getState().networkSwitchLoading).toEqual({
      signal: networkSwitch.signal,
      networkMode: 'testnet',
      includeLayer2Rails: true,
    })
    expect(
      dashboardSwitchLoadingMessage(useDashboardStore.getState().networkSwitchLoading!),
    ).toBe('Loading data for Testnet network')
  })
})
