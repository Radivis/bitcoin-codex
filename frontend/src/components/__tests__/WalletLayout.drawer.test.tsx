import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClientProvider } from '@tanstack/react-query'
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router'
import { WalletLayout } from '@/components/WalletLayout'
import { WalletsPage } from '@/pages/wallet/WalletsPage'
import { DESIGN_NETWORK_DRAWER_ID } from '@/components/design/DesignNetworkDrawer'
import { DESIGN_SIDE_DRAWER_ID } from '@/components/design/DesignSideDrawer'
import { DESIGN_WALLET_DRAWER_ID } from '@/components/design/DesignWalletDrawer'
import { InfomodeProvider } from '@/components/infomode/InfomodeProvider'
import { createTestQueryClient } from '@/test-utils/test-utils'
import { usePostLockPrivacyRedirectStore } from '@/stores/postLockPrivacyRedirectStore'
import { useFeatureStore } from '@/stores/featureStore'
import { useWalletStore } from '@/stores/walletStore'
import { resetWalletSwitchUiStoreForTests } from '@/stores/walletSwitchUiStore'
import {
  resetNetworkSwitchQueueForTests,
  trackWalletSwitch,
} from '@/lib/settings/network-switch-abort'
import {
  DEFAULT_SWITCHING_WALLET_STATUS_LINE,
  loadingTargetWalletMessage,
  savingPreviousWalletMessage,
} from '@/lib/wallet/wallet-switch-status-messages'

vi.mock('@/db/storage-adapter', () => ({
  sqliteStorage: {
    getItem: async () => null,
    setItem: async () => undefined,
    removeItem: async () => undefined,
  },
}))

const walletListState = vi.hoisted(() => ({
  wallets: [] as { walletId: number; name: string; createdAt: string }[],
}))

const prepareActiveWalletSwitchMock = vi.hoisted(() => vi.fn())
const executeNetworkSwitchMock = vi.hoisted(() => vi.fn())
const unreadCountState = vi.hoisted(() => ({ count: 0 }))
const toastErrorMock = vi.hoisted(() => vi.fn())
const toastInfoMock = vi.hoisted(() => vi.fn())

vi.mock('@/db/hooks', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/db/hooks')>()),
  useWallets: () => ({ data: walletListState.wallets }),
  useWallet: (walletId: number | null) => {
    const wallet = walletListState.wallets.find((entry) => entry.walletId === walletId) ?? null
    return { data: wallet, isSuccess: wallet != null }
  },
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

vi.mock('@/lib/settings/network-mode-switch', () => ({
  executeNetworkSwitch: (params: unknown) => executeNetworkSwitchMock(params),
}))

vi.mock('sonner', () => ({
  toast: {
    error: toastErrorMock,
    info: toastInfoMock,
    success: vi.fn(),
  },
}))

vi.mock('@/db/database', () => ({
  ensureSchemaAndDataMigrated: async () => undefined,
  getDatabase: () => ({}),
}))

vi.mock('@/db/inbox-notes', () => ({
  countUnreadInboxNotes: async () => unreadCountState.count,
}))

vi.mock('@/components/privacy/PrivacyPolicyChangeBanner', () => ({
  PrivacyPolicyChangeBanner: () => (
    <section aria-label="Privacy policy changes">Privacy policy changes</section>
  ),
}))

vi.mock('@/components/PwaUpdateBanner', () => ({
  PwaUpdateBanner: () => <section aria-label="App update available">App update available</section>,
}))

function renderSetupLayout() {
  const queryClient = createTestQueryClient()
  const rootRoute = createRootRoute({
    component: () => (
      <QueryClientProvider client={queryClient}>
        <InfomodeProvider>
          <Outlet />
        </InfomodeProvider>
      </QueryClientProvider>
    ),
  })
  const setupRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: 'wallet/setup',
    component: () => (
      <WalletLayout>
        <div>setup</div>
      </WalletLayout>
    ),
  })
  const destinationPaths = ['wallet', 'wallet/send', 'wallet/receive', 'wallet/management', 'lab/blocks', 'library', 'guides', 'settings', 'inbox']
  const destinationRoutes = destinationPaths.map((path) =>
    createRoute({
      getParentRoute: () => rootRoute,
      path,
      component: () => <div>{path}</div>,
    }),
  )
  const router = createRouter({
    routeTree: rootRoute.addChildren([setupRoute, ...destinationRoutes]),
    history: createMemoryHistory({ initialEntries: ['/wallet/setup'] }),
  })

  return render(<RouterProvider router={router} />)
}

function renderUnlockedSettingsLayout() {
  useWalletStore.setState({
    walletStatus: 'unlocked',
    activeWalletId: 1,
    networkMode: 'testnet',
    loadedDescriptorWallet: null,
  })
  return renderLayoutAt('/settings')
}

function renderLayoutAt(initialPath: string) {
  const queryClient = createTestQueryClient()
  const rootRoute = createRootRoute({
    component: () => (
      <QueryClientProvider client={queryClient}>
        <InfomodeProvider>
          <WalletLayout>
            <Outlet />
          </WalletLayout>
        </InfomodeProvider>
      </QueryClientProvider>
    ),
  })
  const destinationPaths = ['wallet', 'library', 'lab/blocks', 'settings']
  const destinationRoutes = destinationPaths.map((path) =>
    createRoute({
      getParentRoute: () => rootRoute,
      path,
      component: () => <div>{path}</div>,
    }),
  )
  const router = createRouter({
    routeTree: rootRoute.addChildren(destinationRoutes),
    history: createMemoryHistory({ initialEntries: [initialPath] }),
  })
  return render(<RouterProvider router={router} />)
}

function renderWalletsLayout() {
  const queryClient = createTestQueryClient()
  const rootRoute = createRootRoute({
    component: () => (
      <QueryClientProvider client={queryClient}>
        <InfomodeProvider>
          <WalletLayout>
            <Outlet />
          </WalletLayout>
        </InfomodeProvider>
      </QueryClientProvider>
    ),
  })
  const walletsRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: 'wallet/wallets',
    component: WalletsPage,
  })
  const walletRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: 'wallet',
    component: () => <div>wallet home</div>,
  })
  const router = createRouter({
    routeTree: rootRoute.addChildren([walletsRoute, walletRoute]),
    history: createMemoryHistory({ initialEntries: ['/wallet/wallets'] }),
  })
  return render(<RouterProvider router={router} />)
}

describe('WalletLayout side drawer', () => {
  beforeEach(() => {
    walletListState.wallets = []
    resetNetworkSwitchQueueForTests()
    resetWalletSwitchUiStoreForTests()
    prepareActiveWalletSwitchMock.mockReset()
    prepareActiveWalletSwitchMock.mockResolvedValue(undefined)
    executeNetworkSwitchMock.mockReset()
    executeNetworkSwitchMock.mockResolvedValue(undefined)
    toastErrorMock.mockReset()
    toastInfoMock.mockReset()
    unreadCountState.count = 0
    useFeatureStore.setState({
      isSecurityNoticesEnabled: true,
      isAnnouncementsEnabled: false,
      isMainnetAccessEnabled: false,
    })
  })

  afterEach(() => {
    resetNetworkSwitchQueueForTests()
    resetWalletSwitchUiStoreForTests()
    usePostLockPrivacyRedirectStore.getState().dismissPrivacyRedirectBanner()
    useWalletStore.setState({
      walletStatus: 'none',
      activeWalletId: null,
      networkMode: 'testnet',
      loadedDescriptorWallet: null,
    })
  })

  it('shows the lock privacy notice on the current page while a return is waiting', async () => {
    usePostLockPrivacyRedirectStore.getState().setPrivacyRedirectFromLock('/wallet/management')
    useWalletStore.setState({
      walletStatus: 'locked',
      activeWalletId: 1,
      networkMode: 'testnet',
      loadedDescriptorWallet: null,
    })
    renderSetupLayout()

    expect(
      await screen.findByRole('region', { name: 'Wallet lock privacy notice' }),
    ).toBeInTheDocument()
    expect(screen.getByText('setup')).toBeInTheDocument()
  })

  it('places global banners below the top bar', async () => {
    renderSetupLayout()

    const topBar = await screen.findByRole('banner')
    const updateBanner = screen.getByRole('region', { name: 'App update available' })
    const privacyBanner = screen.getByRole('region', { name: 'Privacy policy changes' })
    expect(topBar.compareDocumentPosition(updateBanner) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    )
    expect(updateBanner.compareDocumentPosition(privacyBanner) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    )
  })

  it('hamburger opens and closes the drawer without the old theme toggle', async () => {
    const user = userEvent.setup()
    renderSetupLayout()

    const menuButton = await screen.findByRole('button', { name: 'Menu' })
    expect(menuButton).toHaveAttribute('aria-expanded', 'false')
    expect(menuButton).toHaveAttribute('aria-controls', DESIGN_SIDE_DRAWER_ID)
    expect(screen.queryByRole('group', { name: 'Theme selection' })).not.toBeInTheDocument()
    expect(screen.queryByRole('dialog', { name: 'Menu' })).not.toBeInTheDocument()

    await user.click(menuButton)

    const drawer = screen.getByRole('dialog', { name: 'Menu' })
    expect(menuButton).toHaveAttribute('aria-expanded', 'true')
    expect(within(drawer).getByRole('link', { name: 'Wallet' })).toBeInTheDocument()
    expect(within(drawer).getByRole('link', { name: 'Inbox' })).toHaveAttribute('href', '/inbox')
    expect(within(drawer).getByRole('button', { name: 'Dark mode' })).toBeInTheDocument()
    expect(screen.queryByRole('group', { name: 'Theme selection' })).not.toBeInTheDocument()

    await user.click(menuButton)

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Menu' })).not.toBeInTheDocument()
    })
    expect(menuButton).toHaveAttribute('aria-expanded', 'false')
  })

  it('disables the inbox row when security notices and announcements are both off', async () => {
    const user = userEvent.setup()
    useFeatureStore.setState({
      isSecurityNoticesEnabled: false,
      isAnnouncementsEnabled: false,
    })
    renderSetupLayout()

    await user.click(await screen.findByRole('button', { name: 'Menu' }))

    const drawer = screen.getByRole('dialog', { name: 'Menu' })
    const inboxButton = within(drawer).getByRole('button', { name: 'Inbox' })
    expect(inboxButton).toBeDisabled()
    expect(within(drawer).queryByRole('link', { name: 'Inbox' })).not.toBeInTheDocument()
  })

  it('network badge opens the network drawer and closes the menu', async () => {
    const user = userEvent.setup()
    useWalletStore.setState({
      walletStatus: 'unlocked',
      activeWalletId: 1,
      networkMode: 'testnet',
      loadedDescriptorWallet: null,
    })
    renderSetupLayout()

    const menuButton = await screen.findByRole('button', { name: 'Menu' })
    await user.click(menuButton)
    expect(screen.getByRole('dialog', { name: 'Menu' })).toBeInTheDocument()

    const networkButton = screen.getByRole('button', { name: 'Network, Testnet 4' })
    expect(networkButton).toHaveAttribute('aria-controls', DESIGN_NETWORK_DRAWER_ID)
    await user.click(networkButton)

    expect(screen.queryByRole('dialog', { name: 'Menu' })).not.toBeInTheDocument()
    expect(screen.getByRole('dialog', { name: 'Network' })).toBeInTheDocument()
    expect(networkButton).toHaveAttribute('aria-expanded', 'true')
    expect(menuButton).toHaveAttribute('aria-expanded', 'false')
  })

  it('wallet icon opens the wallet drawer and closes the menu and network drawer', async () => {
    const user = userEvent.setup()
    walletListState.wallets = [
      { walletId: 1, name: 'Alpha', createdAt: '2026-01-01T00:00:00.000Z' },
      { walletId: 2, name: 'Beta', createdAt: '2026-01-02T00:00:00.000Z' },
    ]
    useWalletStore.setState({
      walletStatus: 'unlocked',
      activeWalletId: 1,
      networkMode: 'testnet',
      loadedDescriptorWallet: null,
    })
    renderSetupLayout()

    const menuButton = await screen.findByRole('button', { name: 'Menu' })
    await user.click(menuButton)
    expect(screen.getByRole('dialog', { name: 'Menu' })).toBeInTheDocument()

    const walletsButton = screen.getByRole('button', { name: 'Wallets' })
    expect(walletsButton).toHaveAttribute('aria-controls', DESIGN_WALLET_DRAWER_ID)
    await user.click(walletsButton)

    expect(screen.queryByRole('dialog', { name: 'Menu' })).not.toBeInTheDocument()
    expect(screen.getByRole('dialog', { name: 'Select wallet' })).toBeInTheDocument()
    expect(walletsButton).toHaveAttribute('aria-expanded', 'true')
    expect(menuButton).toHaveAttribute('aria-expanded', 'false')

    const networkButton = screen.getByRole('button', { name: 'Network, Testnet 4' })
    await user.click(networkButton)

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Select wallet' })).not.toBeInTheDocument()
    })
    expect(screen.getByRole('dialog', { name: 'Network' })).toBeInTheDocument()
    expect(walletsButton).toHaveAttribute('aria-expanded', 'false')

    await user.click(walletsButton)

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Network' })).not.toBeInTheDocument()
    })
    expect(screen.getByRole('dialog', { name: 'Select wallet' })).toBeInTheDocument()
  })

  it('closes an open wallet drawer when the wallet locks', async () => {
    const user = userEvent.setup()
    walletListState.wallets = [
      { walletId: 1, name: 'Alpha', createdAt: '2026-01-01T00:00:00.000Z' },
      { walletId: 2, name: 'Beta', createdAt: '2026-01-02T00:00:00.000Z' },
    ]
    useWalletStore.setState({
      walletStatus: 'unlocked',
      activeWalletId: 1,
      networkMode: 'testnet',
      loadedDescriptorWallet: null,
    })
    renderSetupLayout()

    await user.click(await screen.findByRole('button', { name: 'Wallets' }))
    expect(screen.getByRole('dialog', { name: 'Select wallet' })).toBeInTheDocument()

    act(() => {
      useWalletStore.setState({ walletStatus: 'locked' })
    })

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Select wallet' })).not.toBeInTheDocument()
    })
    expect(screen.queryByRole('button', { name: 'Wallets' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Unlock wallet' })).toBeInTheDocument()
  })

  it('switches to another wallet without leaving a setup route', async () => {
    const user = userEvent.setup()
    walletListState.wallets = [
      { walletId: 1, name: 'Alpha', createdAt: '2026-01-01T00:00:00.000Z' },
      { walletId: 2, name: 'Beta', createdAt: '2026-01-02T00:00:00.000Z' },
    ]
    useWalletStore.setState({
      walletStatus: 'unlocked',
      activeWalletId: 1,
      networkMode: 'testnet',
      loadedDescriptorWallet: null,
    })
    renderSetupLayout()

    const walletsButton = await screen.findByRole('button', { name: 'Wallets' })
    await user.click(walletsButton)
    await user.click(screen.getByRole('button', { name: 'Alpha' }))

    expect(prepareActiveWalletSwitchMock).not.toHaveBeenCalled()
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Select wallet' })).not.toBeInTheDocument()
    })
    expect(screen.getByText('setup')).toBeInTheDocument()

    await user.click(walletsButton)
    await user.click(screen.getByRole('button', { name: 'Beta' }))

    await waitFor(() => {
      expect(prepareActiveWalletSwitchMock).toHaveBeenCalledWith(
        2,
        expect.objectContaining({
          destinationWalletName: 'Beta',
          outgoingWalletName: 'Alpha',
        }),
      )
    })
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Select wallet' })).not.toBeInTheDocument()
    })
    expect(screen.getByText('setup')).toBeInTheDocument()
    expect(prepareActiveWalletSwitchMock).toHaveBeenCalledTimes(1)
  })

  it('wallet switch from Settings starts prepareActiveWalletSwitch', async () => {
    const user = userEvent.setup()
    walletListState.wallets = [
      { walletId: 1, name: 'Alpha', createdAt: '2026-01-01T00:00:00.000Z' },
      { walletId: 2, name: 'Beta', createdAt: '2026-01-02T00:00:00.000Z' },
    ]
    useWalletStore.setState({
      walletStatus: 'unlocked',
      activeWalletId: 1,
      networkMode: 'testnet',
      loadedDescriptorWallet: null,
    })
    renderLayoutAt('/settings')

    expect(await screen.findByText('settings')).toBeInTheDocument()
    await user.click(await screen.findByRole('button', { name: 'Wallets' }))
    await user.click(screen.getByRole('button', { name: 'Beta' }))

    await waitFor(() => {
      expect(prepareActiveWalletSwitchMock).toHaveBeenCalledWith(
        2,
        expect.objectContaining({
          destinationWalletName: 'Beta',
          outgoingWalletName: 'Alpha',
        }),
      )
    })
    expect(screen.getByText('settings')).toBeInTheDocument()
  })

  it('keeps wallet choices available while a switch is running', async () => {
    const user = userEvent.setup()
    walletListState.wallets = [
      { walletId: 1, name: 'Alpha', createdAt: '2026-01-01T00:00:00.000Z' },
      { walletId: 2, name: 'Beta', createdAt: '2026-01-02T00:00:00.000Z' },
    ]
    useWalletStore.setState({
      walletStatus: 'unlocked',
      activeWalletId: 1,
      networkMode: 'testnet',
      loadedDescriptorWallet: null,
    })
    let releaseSwitch = () => {}
    prepareActiveWalletSwitchMock.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          releaseSwitch = resolve
        }),
    )
    renderSetupLayout()

    await user.click(await screen.findByRole('button', { name: 'Wallets' }))
    await user.click(screen.getByRole('button', { name: 'Beta' }))

    expect(screen.getByRole('button', { name: 'Alpha' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Beta' })).toBeEnabled()
    expect(screen.getByText(DEFAULT_SWITCHING_WALLET_STATUS_LINE)).toBeInTheDocument()

    releaseSwitch()
  })

  it('shows the wallet switch status line in the header drawer', async () => {
    const user = userEvent.setup()
    walletListState.wallets = [
      { walletId: 1, name: 'Alpha', createdAt: '2026-01-01T00:00:00.000Z' },
      { walletId: 2, name: 'Beta', createdAt: '2026-01-02T00:00:00.000Z' },
    ]
    useWalletStore.setState({
      walletStatus: 'unlocked',
      activeWalletId: 1,
      networkMode: 'testnet',
      loadedDescriptorWallet: null,
    })
    let releaseSwitch = () => {}
    prepareActiveWalletSwitchMock.mockImplementation(
      (_walletId: number, options?: { onPhase?: (message: string) => void }) =>
        new Promise<void>((resolve) => {
          options?.onPhase?.(loadingTargetWalletMessage('Beta'))
          releaseSwitch = resolve
        }),
    )
    renderSetupLayout()

    await user.click(await screen.findByRole('button', { name: 'Wallets' }))
    await user.click(screen.getByRole('button', { name: 'Beta' }))

    expect(await screen.findByText(loadingTargetWalletMessage('Beta'))).toBeInTheDocument()

    releaseSwitch()
  })

  it('re-selects the committed wallet while a switch is running', async () => {
    const user = userEvent.setup()
    walletListState.wallets = [
      { walletId: 1, name: 'Alpha', createdAt: '2026-01-01T00:00:00.000Z' },
      { walletId: 2, name: 'Beta', createdAt: '2026-01-02T00:00:00.000Z' },
    ]
    useWalletStore.setState({
      walletStatus: 'unlocked',
      activeWalletId: 1,
      networkMode: 'testnet',
      loadedDescriptorWallet: null,
    })
    let releaseSwitch = () => {}
    const inFlightSwitch = new Promise<void>((resolve) => {
      releaseSwitch = resolve
    })
    trackWalletSwitch(inFlightSwitch, 2)
    prepareActiveWalletSwitchMock.mockReturnValue(inFlightSwitch)
    renderSetupLayout()

    await user.click(await screen.findByRole('button', { name: 'Wallets' }))
    await user.click(screen.getByRole('button', { name: 'Alpha' }))

    expect(prepareActiveWalletSwitchMock).toHaveBeenCalledWith(
      1,
      expect.objectContaining({
        destinationWalletName: 'Alpha',
      }),
    )

    releaseSwitch()
  })

  it('header drawer ignores a second click on the wallet it just started loading', async () => {
    const user = userEvent.setup()
    walletListState.wallets = [
      { walletId: 1, name: 'Alpha', createdAt: '2026-01-01T00:00:00.000Z' },
      { walletId: 2, name: 'Beta', createdAt: '2026-01-02T00:00:00.000Z' },
    ]
    useWalletStore.setState({
      walletStatus: 'unlocked',
      activeWalletId: 1,
      networkMode: 'testnet',
      loadedDescriptorWallet: null,
    })
    let releaseSwitch = () => {}
    prepareActiveWalletSwitchMock.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          releaseSwitch = resolve
        }),
    )
    renderSetupLayout()

    await user.click(await screen.findByRole('button', { name: 'Wallets' }))
    await user.click(screen.getByRole('button', { name: 'Beta' }))
    await waitFor(() => {
      expect(prepareActiveWalletSwitchMock).toHaveBeenCalledTimes(1)
    })
    await user.click(screen.getByRole('button', { name: 'Beta' }))

    expect(prepareActiveWalletSwitchMock).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('dialog', { name: 'Select wallet' })).toBeInTheDocument()
    releaseSwitch()
  })

  it('header drawer stays open when a select is aborted', async () => {
    const user = userEvent.setup()
    walletListState.wallets = [
      { walletId: 1, name: 'Alpha', createdAt: '2026-01-01T00:00:00.000Z' },
      { walletId: 2, name: 'Beta', createdAt: '2026-01-02T00:00:00.000Z' },
      { walletId: 3, name: 'Gamma', createdAt: '2026-01-03T00:00:00.000Z' },
    ]
    useWalletStore.setState({
      walletStatus: 'unlocked',
      activeWalletId: 1,
      networkMode: 'testnet',
      loadedDescriptorWallet: null,
    })
    let releaseBeta = () => {}
    prepareActiveWalletSwitchMock.mockImplementation((walletId: number) => {
      if (walletId === 2) {
        return new Promise<void>((resolve) => {
          releaseBeta = resolve
        })
      }
      return new Promise<void>(() => {})
    })
    renderSetupLayout()

    await user.click(await screen.findByRole('button', { name: 'Wallets' }))
    await user.click(screen.getByRole('button', { name: 'Beta' }))
    await user.click(screen.getByRole('button', { name: 'Gamma' }))
    releaseBeta()

    await waitFor(() => {
      expect(prepareActiveWalletSwitchMock).toHaveBeenCalledTimes(2)
    })
    expect(screen.getByRole('dialog', { name: 'Select wallet' })).toBeInTheDocument()
  })

  it('shows the switch error when selecting another wallet fails', async () => {
    const user = userEvent.setup()
    walletListState.wallets = [
      { walletId: 1, name: 'Alpha', createdAt: '2026-01-01T00:00:00.000Z' },
      { walletId: 2, name: 'Beta', createdAt: '2026-01-02T00:00:00.000Z' },
    ]
    useWalletStore.setState({
      walletStatus: 'unlocked',
      activeWalletId: 1,
      networkMode: 'testnet',
      loadedDescriptorWallet: null,
    })
    prepareActiveWalletSwitchMock.mockRejectedValue(new Error('target load failed'))
    renderSetupLayout()

    await user.click(await screen.findByRole('button', { name: 'Wallets' }))
    await user.click(screen.getByRole('button', { name: 'Beta' }))

    await waitFor(() => {
      expect(toastErrorMock).toHaveBeenCalledWith('target load failed')
    })
    expect(screen.getByRole('dialog', { name: 'Select wallet' })).toBeInTheDocument()
  })

  it('Wallets page switch shows phase copy in the header drawer', async () => {
    const user = userEvent.setup()
    walletListState.wallets = [
      { walletId: 1, name: 'Alpha', createdAt: '2026-01-01T00:00:00.000Z' },
      { walletId: 2, name: 'Beta', createdAt: '2026-01-02T00:00:00.000Z' },
    ]
    useWalletStore.setState({
      walletStatus: 'unlocked',
      activeWalletId: 1,
      networkMode: 'testnet',
      loadedDescriptorWallet: null,
    })
    let releaseSwitch = () => {}
    prepareActiveWalletSwitchMock.mockImplementation(
      (_walletId: number, options?: { onPhase?: (message: string) => void }) =>
        new Promise<void>((resolve) => {
          options?.onPhase?.(savingPreviousWalletMessage('Alpha'))
          releaseSwitch = resolve
        }),
    )
    renderWalletsLayout()

    await user.click(await screen.findByText('Beta'))
    expect(await screen.findByText(savingPreviousWalletMessage('Alpha'))).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Wallets' }))
    expect(screen.getAllByText(savingPreviousWalletMessage('Alpha')).length).toBeGreaterThanOrEqual(
      2,
    )
    releaseSwitch()
  })

  it('successful network switch from Settings closes the network drawer', async () => {
    const user = userEvent.setup()
    renderUnlockedSettingsLayout()

    await user.click(await screen.findByRole('button', { name: 'Network, Testnet 4' }))
    await user.click(screen.getByRole('button', { name: 'Signet' }))

    await waitFor(() => {
      expect(executeNetworkSwitchMock).toHaveBeenCalledWith(
        expect.objectContaining({ targetNetwork: 'signet' }),
      )
    })
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Network' })).not.toBeInTheDocument()
    })
    expect(screen.getByText('settings')).toBeInTheDocument()
  })

  it('network drawer stays open while a switch is running', async () => {
    const user = userEvent.setup()
    let releaseSwitch = () => {}
    executeNetworkSwitchMock.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          releaseSwitch = resolve
        }),
    )
    renderUnlockedSettingsLayout()

    await user.click(await screen.findByRole('button', { name: 'Network, Testnet 4' }))
    await user.click(screen.getByRole('button', { name: 'Signet' }))

    await waitFor(() => {
      expect(executeNetworkSwitchMock).toHaveBeenCalled()
    })
    expect(screen.getByRole('dialog', { name: 'Network' })).toBeInTheDocument()
    releaseSwitch()
  })

  it('failed network switch keeps the network drawer open', async () => {
    const user = userEvent.setup()
    executeNetworkSwitchMock.mockRejectedValue(new Error('network switch failed'))
    renderUnlockedSettingsLayout()

    await user.click(await screen.findByRole('button', { name: 'Network, Testnet 4' }))
    await user.click(screen.getByRole('button', { name: 'Signet' }))

    await waitFor(() => {
      expect(executeNetworkSwitchMock).toHaveBeenCalled()
    })
    expect(screen.getByRole('dialog', { name: 'Network' })).toBeInTheDocument()
    expect(screen.getByText('settings')).toBeInTheDocument()
  })

  it('aborted network switch keeps the drawer open until the replacement commits', async () => {
    const user = userEvent.setup()
    let releaseSignet = () => {}
    let releaseMutinynet = () => {}
    executeNetworkSwitchMock.mockImplementation(
      ({ targetNetwork }: { targetNetwork: string }) => {
        if (targetNetwork === 'signet') {
          return new Promise<void>((resolve) => {
            releaseSignet = resolve
          })
        }
        return new Promise<void>((resolve) => {
          releaseMutinynet = resolve
        })
      },
    )
    renderUnlockedSettingsLayout()

    await user.click(await screen.findByRole('button', { name: 'Network, Testnet 4' }))
    await user.click(screen.getByRole('button', { name: 'Signet' }))
    await waitFor(() => {
      expect(executeNetworkSwitchMock).toHaveBeenCalledTimes(1)
    })
    await user.click(screen.getByRole('button', { name: 'Mutinynet' }))
    await waitFor(() => {
      expect(executeNetworkSwitchMock).toHaveBeenCalledTimes(2)
    })

    releaseSignet()
    await waitFor(() => {
      expect(screen.getByRole('dialog', { name: 'Network' })).toBeInTheDocument()
    })

    releaseMutinynet()
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Network' })).not.toBeInTheDocument()
    })
  })

  it('blocked Mainnet selection keeps the network drawer open', async () => {
    const user = userEvent.setup()
    renderUnlockedSettingsLayout()

    await user.click(await screen.findByRole('button', { name: 'Network, Testnet 4' }))
    await user.click(screen.getByRole('button', { name: 'Mainnet' }))

    expect(toastInfoMock).toHaveBeenCalled()
    expect(executeNetworkSwitchMock).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog', { name: 'Network' })).toBeInTheDocument()
  })

  it('idle re-select of the committed network keeps the network drawer open', async () => {
    const user = userEvent.setup()
    renderUnlockedSettingsLayout()

    await user.click(await screen.findByRole('button', { name: 'Network, Testnet 4' }))
    await user.click(screen.getByRole('button', { name: 'Testnet 4' }))

    expect(executeNetworkSwitchMock).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog', { name: 'Network' })).toBeInTheDocument()
  })

  it('shows the unread count on the menu button and the inbox row', async () => {
    const user = userEvent.setup()
    unreadCountState.count = 4
    renderSetupLayout()

    const menuButton = await screen.findByRole('button', { name: 'Menu, 4 unread' })
    expect(menuButton).toHaveTextContent('4')
    await user.click(menuButton)

    const drawer = screen.getByRole('dialog', { name: 'Menu' })
    const inboxLink = within(drawer).getByRole('link', { name: 'Inbox, 4 unread' })
    expect(inboxLink).toHaveTextContent('4')
    expect(within(drawer).getByRole('link', { name: 'Wallet' })).not.toHaveTextContent('4')
  })
})
