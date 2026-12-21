import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router'
import { WalletsPage } from '@/pages/wallet/WalletsPage'

const walletListState = vi.hoisted(() => ({
  wallets: [] as { walletId: number; name: string; createdAt: string }[],
}))
const prepareActiveWalletSwitchMock = vi.hoisted(() => vi.fn())
const toastErrorMock = vi.hoisted(() => vi.fn())

vi.mock('@/db/hooks', () => ({
  useWallets: () => ({ data: walletListState.wallets, isLoading: false }),
}))

vi.mock('@/lib/wallet/prepare-active-wallet-switch', () => ({
  prepareActiveWalletSwitch: prepareActiveWalletSwitchMock,
}))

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
  render(<RouterProvider router={router} />)
  return router
}

describe('WalletsPage', () => {
  beforeEach(() => {
    walletListState.wallets = [
      { walletId: 1, name: 'Alpha', createdAt: '2026-01-01T00:00:00.000Z' },
      { walletId: 2, name: 'Beta', createdAt: '2026-01-02T00:00:00.000Z' },
    ]
    prepareActiveWalletSwitchMock.mockReset()
    prepareActiveWalletSwitchMock.mockResolvedValue(undefined)
    toastErrorMock.mockReset()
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
})
