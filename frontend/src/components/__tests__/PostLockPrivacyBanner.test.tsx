import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router'
import { PostLockPrivacyBanner } from '@/components/PostLockPrivacyBanner'
import { usePostLockPrivacyRedirectStore } from '@/stores/postLockPrivacyRedirectStore'
import { useWalletStore } from '@/stores/walletStore'

vi.mock('@/db/hooks', () => ({
  useWallet: () => ({ data: { name: 'Alpha' }, isSuccess: true }),
}))

vi.mock('@/db/storage-adapter', () => ({
  sqliteStorage: {
    getItem: async () => null,
    setItem: async () => undefined,
    removeItem: async () => undefined,
  },
}))

vi.mock('@/components/WalletUnlock', () => ({
  WalletUnlock: ({ onUnlockSuccess }: { onUnlockSuccess?: () => void }) => (
    <div role="dialog" aria-label="Unlock Wallet">
      <button type="button" onClick={() => onUnlockSuccess?.()}>
        Complete unlock
      </button>
    </div>
  ),
}))

function renderBanner() {
  const rootRoute = createRootRoute({
    component: () => (
      <>
        <PostLockPrivacyBanner />
        <Outlet />
      </>
    ),
  })
  const libraryRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: 'library',
    component: () => <div>Library page</div>,
  })
  const receiveRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: 'wallet/receive',
    component: () => <div>Receive page</div>,
  })
  const router = createRouter({
    routeTree: rootRoute.addChildren([libraryRoute, receiveRoute]),
    history: createMemoryHistory({ initialEntries: ['/library'] }),
  })
  return render(<RouterProvider router={router} />)
}

async function openPrivacyNoticeUnlockDialog() {
  const user = userEvent.setup()
  usePostLockPrivacyRedirectStore.getState().setPrivacyRedirectFromLock('/wallet/receive')
  renderBanner()
  await user.click(
    await screen.findByRole('button', { name: 'Unlock wallet and go to previous page' }),
  )
  expect(screen.getByRole('dialog', { name: 'Unlock Wallet' })).toBeInTheDocument()
  return user
}

describe('PostLockPrivacyBanner', () => {
  beforeEach(() => {
    usePostLockPrivacyRedirectStore.getState().dismissPrivacyRedirectBanner()
    useWalletStore.setState({
      walletStatus: 'locked',
      activeWalletId: 1,
      networkMode: 'testnet',
      loadedDescriptorWallet: null,
    })
  })

  it('explains the privacy redirect while the wallet is locked', async () => {
    usePostLockPrivacyRedirectStore.getState().setPrivacyRedirectFromLock('/wallet/receive')
    renderBanner()

    expect(await screen.findByRole('region', { name: 'Wallet lock privacy notice' })).toBeInTheDocument()
    expect(screen.getByText('Wallet locked — moved to start for privacy')).toBeInTheDocument()
    const unlockButton = screen.getByRole('button', { name: 'Unlock wallet and go to previous page' })
    const dismissButton = screen.getByRole('button', { name: 'Dismiss' })
    expect(unlockButton.querySelector('svg.lucide-arrow-left')).toBeInTheDocument()
    expect(dismissButton.querySelector('svg.lucide-x')).toBeInTheDocument()
  })

  it('stays hidden when the wallet is unlocked', async () => {
    usePostLockPrivacyRedirectStore.getState().setPrivacyRedirectFromLock('/wallet/receive')
    useWalletStore.setState({ walletStatus: 'unlocked', activeWalletId: 1 })
    renderBanner()

    expect(await screen.findByText('Library page')).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Wallet lock privacy notice' })).not.toBeInTheDocument()
  })

  it('keeps the unlock dialog open after the wallet session is marked unlocked', async () => {
    await openPrivacyNoticeUnlockDialog()

    act(() => {
      useWalletStore.setState({ walletStatus: 'unlocked', activeWalletId: 1 })
    })

    expect(screen.getByRole('dialog', { name: 'Unlock Wallet' })).toBeInTheDocument()
  })

  it('returns to the page left at lock after privacy-notice unlock succeeds', async () => {
    const user = await openPrivacyNoticeUnlockDialog()

    act(() => {
      useWalletStore.setState({ walletStatus: 'unlocked', activeWalletId: 1 })
    })
    await user.click(screen.getByRole('button', { name: 'Complete unlock' }))

    expect(await screen.findByText('Receive page')).toBeInTheDocument()
    expect(usePostLockPrivacyRedirectStore.getState().privacyRedirect).toBeNull()
  })
})
