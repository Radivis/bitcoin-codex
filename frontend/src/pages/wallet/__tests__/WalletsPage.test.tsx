import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClientProvider } from '@tanstack/react-query'
import { createTestQueryClient } from '@/test-utils/test-utils'
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router'
import { WalletsPage } from '@/pages/wallet/WalletsPage'
import {
  resetNetworkSwitchQueueForTests,
  trackWalletSwitch,
} from '@/lib/settings/network-switch-abort'
import { useWalletStore } from '@/stores/walletStore'
import { resetWalletSwitchUiStoreForTests } from '@/stores/walletSwitchUiStore'
import { savingPreviousWalletMessage } from '@/lib/wallet/wallet-switch-status-messages'
import { registerAppRouter } from '@/lib/shared/app-router'

const walletListState = vi.hoisted(() => ({
  wallets: [] as { walletId: number; name: string; createdAt: string }[],
}))
const prepareActiveWalletSwitchMock = vi.hoisted(() => vi.fn())
const toastErrorMock = vi.hoisted(() => vi.fn())

vi.mock('@/db/hooks', () => ({
  useWallets: () => ({ data: walletListState.wallets, isLoading: false }),
}))

vi.mock('@/lib/wallet/prepare-active-wallet-switch', async () => {
  const { trackMockedWalletSwitch } = await import(
    '@/test-utils/track-mocked-wallet-switch'
  )
  return {
    ensureWalletSwitchCanStart: async () => undefined,
    prepareActiveWalletSwitch: (walletId: number, options?: unknown) =>
      trackMockedWalletSwitch(
        walletId,
        prepareActiveWalletSwitchMock(walletId, options),
      ),
  }
})

vi.mock('sonner', () => ({
  toast: {
    error: toastErrorMock,
    success: vi.fn(),
  },
}))

function renderWalletsPage() {
  const rootRoute = createRootRoute({ component: Outlet })
  const walletsRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/wallet/wallets',
    component: WalletsPage,
  })
  const walletRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/wallet',
    component: () => <div>wallet home</div>,
  })
  const managementRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/wallet/management',
    validateSearch: (search: Record<string, unknown>) => ({
      openDelete: search.openDelete === true,
    }),
    component: () => <div>management</div>,
  })
  const router = createRouter({
    routeTree: rootRoute.addChildren([walletsRoute, walletRoute, managementRoute]),
    history: createMemoryHistory({ initialEntries: ['/wallet/wallets'] }),
  })
  render(
    <QueryClientProvider client={createTestQueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  return router
}

describe('WalletsPage', () => {
  beforeEach(() => {
    walletListState.wallets = [
      { walletId: 1, name: 'Alpha', createdAt: '2026-01-01T00:00:00.000Z' },
      { walletId: 2, name: 'Beta', createdAt: '2026-01-02T00:00:00.000Z' },
    ]
    resetNetworkSwitchQueueForTests()
    resetWalletSwitchUiStoreForTests()
    useWalletStore.getState().resetWallet()
    useWalletStore.setState({
      activeWalletId: 1,
      walletStatus: 'unlocked',
    })
    prepareActiveWalletSwitchMock.mockReset()
    prepareActiveWalletSwitchMock.mockResolvedValue(undefined)
    toastErrorMock.mockReset()
  })

  it('selecting the already-active wallet while idle does not switch', async () => {
    const user = userEvent.setup()
    const router = renderWalletsPage()

    await user.click(await screen.findByText('Alpha'))

    expect(prepareActiveWalletSwitchMock).not.toHaveBeenCalled()
    expect(router.state.location.pathname).toBe('/wallet')
  })

  it('selecting the committed wallet while a switch is running starts a switch', async () => {
    const user = userEvent.setup()
    let releaseSwitch = () => {}
    const inFlightSwitch = new Promise<void>((resolve) => {
      releaseSwitch = resolve
    })
    trackWalletSwitch(inFlightSwitch, 2)
    prepareActiveWalletSwitchMock.mockReturnValue(inFlightSwitch)
    renderWalletsPage()

    await user.click(await screen.findByText('Alpha'))

    expect(prepareActiveWalletSwitchMock).toHaveBeenCalledWith(
      1,
      expect.objectContaining({
        destinationWalletName: 'Alpha',
      }),
    )
    releaseSwitch()
  })

  it('shows the switch error and stays on the wallets page when select fails', async () => {
    const user = userEvent.setup()
    prepareActiveWalletSwitchMock.mockRejectedValue(new Error('disk full'))
    const router = renderWalletsPage()

    await user.click(await screen.findByText('Beta'))

    await waitFor(() => {
      expect(toastErrorMock).toHaveBeenCalledWith('disk full')
    })
    expect(router.state.location.pathname).toBe('/wallet/wallets')
  })

  it('does not open Management when delete switch fails', async () => {
    const user = userEvent.setup()
    prepareActiveWalletSwitchMock.mockRejectedValue(new Error('disk full'))
    const router = renderWalletsPage()

    await user.click(await screen.findByRole('button', { name: 'Delete wallet Beta' }))

    await waitFor(() => {
      expect(toastErrorMock).toHaveBeenCalledWith('disk full')
    })
    expect(router.state.location.pathname).toBe('/wallet/wallets')
  })

  it('shows the wallet switch status line on the Wallets page', async () => {
    const user = userEvent.setup()
    let releaseSwitch = () => {}
    prepareActiveWalletSwitchMock.mockImplementation(
      (_walletId: number, options?: { onPhase?: (message: string) => void }) =>
        new Promise<void>((resolve) => {
          options?.onPhase?.(savingPreviousWalletMessage('Alpha'))
          releaseSwitch = resolve
        }),
    )
    renderWalletsPage()

    await user.click(await screen.findByText('Beta'))

    expect(await screen.findByText(savingPreviousWalletMessage('Alpha'))).toBeInTheDocument()
    releaseSwitch()
  })

  it('Wallets page ignores a second click on the wallet it just started loading', async () => {
    const user = userEvent.setup()
    let releaseSwitch = () => {}
    prepareActiveWalletSwitchMock.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          releaseSwitch = resolve
        }),
    )
    const router = renderWalletsPage()

    await user.click(await screen.findByText('Beta'))
    await waitFor(() => {
      expect(prepareActiveWalletSwitchMock).toHaveBeenCalledTimes(1)
    })
    await user.click(screen.getByText('Beta'))

    expect(prepareActiveWalletSwitchMock).toHaveBeenCalledTimes(1)
    expect(router.state.location.pathname).toBe('/wallet/wallets')
    releaseSwitch()
  })

  it('Wallets page does not navigate when a select is aborted', async () => {
    const user = userEvent.setup()
    walletListState.wallets = [
      { walletId: 1, name: 'Alpha', createdAt: '2026-01-01T00:00:00.000Z' },
      { walletId: 2, name: 'Beta', createdAt: '2026-01-02T00:00:00.000Z' },
      { walletId: 3, name: 'Gamma', createdAt: '2026-01-03T00:00:00.000Z' },
    ]
    let releaseBeta = () => {}
    let releaseGamma = () => {}
    prepareActiveWalletSwitchMock.mockImplementation((walletId: number) => {
      if (walletId === 2) {
        return new Promise<void>((resolve) => {
          releaseBeta = resolve
        })
      }
      return new Promise<void>((resolve) => {
        releaseGamma = resolve
      })
    })
    const router = renderWalletsPage()

    await user.click(await screen.findByText('Beta'))
    await user.click(screen.getByText('Gamma'))
    releaseBeta()

    await waitFor(() => {
      expect(prepareActiveWalletSwitchMock).toHaveBeenCalledTimes(2)
    })
    expect(router.state.location.pathname).toBe('/wallet/wallets')
    releaseGamma()
  })

  it('delete-intent does not open Management when the switch is aborted', async () => {
    const user = userEvent.setup()
    walletListState.wallets = [
      { walletId: 1, name: 'Alpha', createdAt: '2026-01-01T00:00:00.000Z' },
      { walletId: 2, name: 'Beta', createdAt: '2026-01-02T00:00:00.000Z' },
      { walletId: 3, name: 'Gamma', createdAt: '2026-01-03T00:00:00.000Z' },
    ]
    let releaseBeta = () => {}
    prepareActiveWalletSwitchMock.mockImplementation((walletId: number) => {
      if (walletId === 2) {
        return new Promise<void>((resolve) => {
          releaseBeta = resolve
        })
      }
      return new Promise<void>(() => {})
    })
    const router = renderWalletsPage()

    await user.click(await screen.findByRole('button', { name: 'Delete wallet Beta' }))
    await user.click(screen.getByText('Gamma'))
    releaseBeta()

    await waitFor(() => {
      expect(prepareActiveWalletSwitchMock).toHaveBeenCalledTimes(2)
    })
    expect(router.state.location.pathname).toBe('/wallet/wallets')
  })

  it('delete-intent waits when the Wallets page just started loading that wallet', async () => {
    const user = userEvent.setup()
    let releaseSwitch = () => {}
    prepareActiveWalletSwitchMock.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          releaseSwitch = resolve
        }),
    )
    const router = renderWalletsPage()

    await user.click(await screen.findByText('Beta'))
    await waitFor(() => {
      expect(prepareActiveWalletSwitchMock).toHaveBeenCalledTimes(1)
    })
    await user.click(screen.getByRole('button', { name: 'Delete wallet Beta' }))

    expect(prepareActiveWalletSwitchMock).toHaveBeenCalledTimes(1)
    expect(router.state.location.pathname).toBe('/wallet/wallets')
    useWalletStore.setState({ activeWalletId: 2 })
    releaseSwitch()

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/wallet/management')
    })
    expect(router.state.location.search).toEqual({ openDelete: true })
  })

  it('successful delete-intent switches then opens Management with openDelete', async () => {
    const user = userEvent.setup()
    prepareActiveWalletSwitchMock.mockImplementation(async (walletId: number) => {
      useWalletStore.setState({ activeWalletId: walletId })
    })
    const router = renderWalletsPage()

    await user.click(await screen.findByRole('button', { name: 'Delete wallet Beta' }))

    await waitFor(() => {
      expect(prepareActiveWalletSwitchMock).toHaveBeenCalledWith(
        2,
        expect.objectContaining({
          destinationWalletName: 'Beta',
          outgoingWalletName: 'Alpha',
        }),
      )
    })
    expect(useWalletStore.getState().activeWalletId).toBe(2)
    expect(router.state.location.pathname).toBe('/wallet/management')
    expect(router.state.location.search).toEqual({ openDelete: true })
  })

  it('delete-intent stays on Management when Dashboard redirect is delayed', async () => {
    const user = userEvent.setup()
    prepareActiveWalletSwitchMock.mockImplementation(async (walletId: number) => {
      useWalletStore.setState({ activeWalletId: walletId })
    })
    const router = renderWalletsPage()
    const originalNavigate = router.navigate.bind(router)
    let releaseDashboardNavigate = () => {}
    const dashboardNavigateGate = new Promise<void>((resolve) => {
      releaseDashboardNavigate = resolve
    })
    registerAppRouter({
      state: router.state,
      navigate: async (opts) => {
        if (opts.to === '/wallet') {
          await dashboardNavigateGate
        }
        return originalNavigate(opts)
      },
    })

    await user.click(await screen.findByRole('button', { name: 'Delete wallet Beta' }))

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/wallet/management')
    })
    expect(router.state.location.search).toEqual({ openDelete: true })
    releaseDashboardNavigate()
    await dashboardNavigateGate
    expect(router.state.location.pathname).toBe('/wallet/management')
    expect(router.state.location.search).toEqual({ openDelete: true })
  })
})
