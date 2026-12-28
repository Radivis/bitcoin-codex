import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useState } from 'react'
import { render, screen } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router'
import { WalletTopBar, type WalletTopBarProps } from '@/components/WalletTopBar'
import { InfomodeProvider } from '@/components/infomode/InfomodeProvider'
import { createTestQueryClient } from '@/test-utils/test-utils'
import { AddressType, useWalletStore } from '@/stores/walletStore'
import {
  orchestrateBootstrapUnlock,
  orchestrateLock,
  resetLockLifecycleStateForTests,
  syncLockLifecycleFromWalletStore,
  syncLockLifecycleWithActiveWallet,
} from '@/lib/wallet/lifecycle/lock-lifecycle-orchestrator'

const lockAndPurgeSensitiveRuntimeState = vi.hoisted(() => vi.fn())
const isWalletSecretsSessionActive = vi.hoisted(() => vi.fn())
const awaitRailReconcilerIdle = vi.hoisted(() => vi.fn())
const dropLeftoverLayer2Sessions = vi.hoisted(() => vi.fn())
const orchestrateOnchainLoad = vi.hoisted(() => vi.fn())
const orchestrateOnchainPostUnlockSync = vi.hoisted(() => vi.fn())
const runPendingWalletDataMigrationsForUnlock = vi.hoisted(() => vi.fn())
const waitForCryptoWorkerHealthy = vi.hoisted(() => vi.fn())

vi.mock('@/db/hooks', () => ({
  useWallets: () => ({ data: [{ walletId: 1, name: 'Main Wallet' }] }),
  useWallet: () => ({
    data: { walletId: 1, name: 'Main Wallet' },
    isSuccess: true,
  }),
}))

vi.mock('@/db/database', () => ({
  ensureSchemaAndDataMigrated: async () => undefined,
  getDatabase: () => ({}),
}))

vi.mock('@/db/inbox-notes', () => ({
  countUnreadInboxNotes: async () => 0,
}))

vi.mock('@/components/WalletUnlock', () => ({
  WalletUnlock: () => <div role="dialog" aria-label="Unlock Wallet" />,
}))

vi.mock('@/db/storage-adapter', () => ({
  sqliteStorage: {
    getItem: async () => null,
    setItem: async () => undefined,
    removeItem: async () => undefined,
  },
}))

vi.mock('@/stores/cryptoStore', () => ({
  useCryptoStore: {
    getState: () => ({
      lockAndPurgeSensitiveRuntimeState,
    }),
  },
}))

vi.mock('@/lib/wallet/wallet-secrets-session', () => ({
  ensureWalletSecretsSession: async () => undefined,
  endWalletSecretsSession: async () => undefined,
  isWalletSecretsSessionActive: (...args: unknown[]) =>
    isWalletSecretsSessionActive(...args),
}))

vi.mock('@/lib/wallet/session/rail-reconciler', () => ({
  awaitRailReconcilerIdle: (...args: unknown[]) => awaitRailReconcilerIdle(...args),
}))

vi.mock('@/lib/wallet/session/drop-leftover-layer2-sessions', () => ({
  dropLeftoverLayer2Sessions: (...args: unknown[]) => dropLeftoverLayer2Sessions(...args),
}))

vi.mock('@/lib/wallet/lifecycle/onchain-load-lifecycle-orchestrator', async (importOriginal) => {
  const actual = await importOriginal<
    typeof import('@/lib/wallet/lifecycle/onchain-load-lifecycle-orchestrator')
  >()
  return {
    ...actual,
    orchestrateOnchainLoad: (...args: unknown[]) => orchestrateOnchainLoad(...args),
  }
})

vi.mock('@/lib/wallet/lifecycle/onchain-sync-lifecycle-orchestrator', async (importOriginal) => {
  const actual = await importOriginal<
    typeof import('@/lib/wallet/lifecycle/onchain-sync-lifecycle-orchestrator')
  >()
  return {
    ...actual,
    orchestrateOnchainPostUnlockSync: (...args: unknown[]) =>
      orchestrateOnchainPostUnlockSync(...args),
    abandonInFlightOnchainSync: async () => undefined,
  }
})

vi.mock('@/db/data-migrations/run-pending-wallet-data-migrations', () => ({
  runPendingWalletDataMigrationsForUnlock: (...args: unknown[]) =>
    runPendingWalletDataMigrationsForUnlock(...args),
}))

vi.mock('@/workers/crypto-factory', () => ({
  waitForCryptoWorkerHealthy: (...args: unknown[]) => waitForCryptoWorkerHealthy(...args),
}))

vi.mock('@/lib/shared/app-query-client', () => ({
  appQueryClient: {
    cancelQueries: vi.fn().mockResolvedValue(undefined),
    removeQueries: vi.fn(),
  },
}))

function TopBarHarness() {
  const [sideDrawerOpen, setSideDrawerOpen] = useState(false)
  const barProps: WalletTopBarProps = {
    sideDrawerOpen,
    networkDrawerOpen: false,
    walletDrawerOpen: false,
    onToggleSideDrawer: () => setSideDrawerOpen((open) => !open),
    onToggleNetworkDrawer: () => undefined,
    onToggleWalletDrawer: () => undefined,
  }
  return (
    <>
      <WalletTopBar {...barProps} />
      <Outlet />
    </>
  )
}

function headerLockIcon(buttonName: 'Lock Wallet' | 'Unlock wallet', iconClassName: string) {
  return screen.getByRole('button', { name: buttonName }).querySelector(iconClassName)
}

async function renderTopBar() {
  const queryClient = createTestQueryClient()
  const rootRoute = createRootRoute({
    component: () => (
      <QueryClientProvider client={queryClient}>
        <InfomodeProvider>
          <TopBarHarness />
        </InfomodeProvider>
      </QueryClientProvider>
    ),
  })
  const libraryRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/library',
    component: () => <div>Library page</div>,
  })
  const router = createRouter({
    routeTree: rootRoute.addChildren([libraryRoute]),
    history: createMemoryHistory({ initialEntries: ['/library'] }),
  })
  render(<RouterProvider router={router} />)
  await screen.findByRole('heading', { name: 'Bitcoin Codex', level: 1 })
}

const unlockParams = {
  walletId: 1,
  networkMode: 'testnet' as const,
  addressType: AddressType.Taproot,
  accountId: 0,
}

describe('WalletTopBar lock motion from the lock lifecycle', () => {
  let releasePurge: (() => void) | undefined
  let releaseSecretsSessionCheck: ((sessionActive: boolean) => void) | undefined

  beforeEach(() => {
    resetLockLifecycleStateForTests()
    releasePurge = undefined
    releaseSecretsSessionCheck = undefined
    lockAndPurgeSensitiveRuntimeState.mockReset()
    isWalletSecretsSessionActive.mockReset()
    awaitRailReconcilerIdle.mockReset()
    dropLeftoverLayer2Sessions.mockReset()
    orchestrateOnchainLoad.mockReset()
    orchestrateOnchainPostUnlockSync.mockReset()
    runPendingWalletDataMigrationsForUnlock.mockReset()
    waitForCryptoWorkerHealthy.mockReset()
    awaitRailReconcilerIdle.mockResolvedValue(undefined)
    dropLeftoverLayer2Sessions.mockReturnValue(undefined)
    orchestrateOnchainLoad.mockResolvedValue(undefined)
    orchestrateOnchainPostUnlockSync.mockResolvedValue(undefined)
    runPendingWalletDataMigrationsForUnlock.mockResolvedValue(undefined)
    waitForCryptoWorkerHealthy.mockResolvedValue(undefined)
    isWalletSecretsSessionActive.mockResolvedValue(true)
    useWalletStore.getState().resetWallet()
    useWalletStore.setState({
      networkMode: 'testnet',
      addressType: AddressType.Taproot,
      accountId: 0,
    })
  })

  afterEach(() => {
    releasePurge?.()
    releaseSecretsSessionCheck?.(true)
    resetLockLifecycleStateForTests()
    useWalletStore.getState().resetWallet()
  })

  it('header lock icon rotates clockwise while lock phase is locking', async () => {
    useWalletStore.setState({
      activeWalletId: 1,
      walletStatus: 'unlocked',
    })
    syncLockLifecycleWithActiveWallet(1)
    syncLockLifecycleFromWalletStore()
    lockAndPurgeSensitiveRuntimeState.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          releasePurge = resolve
        }),
    )
    await renderTopBar()

    const lockPromise = orchestrateLock()
    await vi.waitFor(() => {
      expect(headerLockIcon('Lock Wallet', '.lucide-lock-keyhole-open')).toHaveClass(
        'wallet-lock-icon--locking',
      )
    })

    releasePurge?.()
    await lockPromise
  })

  it('header lock icon rotates counterclockwise during bootstrap unlock', async () => {
    useWalletStore.setState({
      activeWalletId: 1,
      walletStatus: 'locked',
    })
    syncLockLifecycleWithActiveWallet(1)
    isWalletSecretsSessionActive.mockImplementation(
      () =>
        new Promise<boolean>((resolve) => {
          releaseSecretsSessionCheck = resolve
        }),
    )
    await renderTopBar()

    const bootstrapPromise = orchestrateBootstrapUnlock(unlockParams)
    await vi.waitFor(() => {
      expect(headerLockIcon('Unlock wallet', '.lucide-lock-keyhole')).toHaveClass(
        'wallet-lock-icon--unlocking',
      )
    })

    releaseSecretsSessionCheck?.(true)
    await bootstrapPromise
  })
})
