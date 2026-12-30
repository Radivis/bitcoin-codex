import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClientProvider } from '@tanstack/react-query'
import { createTestQueryClient } from '@/test-utils/test-utils'
import { useActiveWalletSwitchMutation } from '@/hooks/useActiveWalletSwitchMutation'
import { resetNetworkSwitchQueueForTests } from '@/lib/settings/network-switch-abort'
import { resetWalletSwitchUiStoreForTests } from '@/stores/walletSwitchUiStore'
import {
  DEFAULT_SWITCHING_WALLET_STATUS_LINE,
  loadingTargetWalletMessage,
} from '@/lib/wallet/wallet-switch-status-messages'

const prepareActiveWalletSwitchMock = vi.hoisted(() => vi.fn())
const ensureWalletSwitchCanStartMock = vi.hoisted(() => vi.fn())
const applyUserInitiatedScopeSwitchRedirectMock = vi.hoisted(() => vi.fn())

vi.mock('@/lib/wallet/prepare-active-wallet-switch', () => ({
  prepareActiveWalletSwitch: (...args: unknown[]) => prepareActiveWalletSwitchMock(...args),
  ensureWalletSwitchCanStart: (...args: unknown[]) => ensureWalletSwitchCanStartMock(...args),
}))

vi.mock('@/lib/navigation/scope-switch-redirect', () => ({
  applyUserInitiatedScopeSwitchRedirect: (...args: unknown[]) =>
    applyUserInitiatedScopeSwitchRedirectMock(...args),
}))

vi.mock('@/db/hooks', () => ({
  useWallets: () => ({
    data: [
      { walletId: 1, name: 'Alpha', createdAt: '2026-01-01T00:00:00.000Z' },
      { walletId: 2, name: 'Beta', createdAt: '2026-01-02T00:00:00.000Z' },
      { walletId: 3, name: 'Gamma', createdAt: '2026-01-03T00:00:00.000Z' },
    ],
  }),
}))

function MutationHarness({
  label,
  prefixStatus = false,
}: {
  label: string
  prefixStatus?: boolean
}) {
  const { mutateAsync, isSwitching, statusLine } = useActiveWalletSwitchMutation()
  return (
    <div>
      <button type="button" onClick={() => void mutateAsync(2)}>
        {label} Beta
      </button>
      <button type="button" onClick={() => void mutateAsync(3)}>
        {label} Gamma
      </button>
      {isSwitching ? (
        <p>{prefixStatus ? `${label}: ${statusLine}` : statusLine}</p>
      ) : null}
    </div>
  )
}

function renderHarness() {
  render(
    <QueryClientProvider client={createTestQueryClient()}>
      <MutationHarness label="Switch" />
    </QueryClientProvider>,
  )
}

describe('useActiveWalletSwitchMutation', () => {
  beforeEach(() => {
    resetNetworkSwitchQueueForTests()
    resetWalletSwitchUiStoreForTests()
    prepareActiveWalletSwitchMock.mockReset()
    ensureWalletSwitchCanStartMock.mockReset()
    ensureWalletSwitchCanStartMock.mockResolvedValue(undefined)
    applyUserInitiatedScopeSwitchRedirectMock.mockReset()
  })

  it('wallet switch mutation exposes Switching wallet until a phase arrives', async () => {
    const user = userEvent.setup()
    let releaseSwitch = () => {}
    prepareActiveWalletSwitchMock.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          releaseSwitch = resolve
        }),
    )
    renderHarness()

    await user.click(screen.getByRole('button', { name: 'Switch Beta' }))

    expect(await screen.findByText(DEFAULT_SWITCHING_WALLET_STATUS_LINE)).toBeInTheDocument()
    releaseSwitch()
    await waitFor(() => {
      expect(screen.queryByText(DEFAULT_SWITCHING_WALLET_STATUS_LINE)).not.toBeInTheDocument()
    })
  })

  it('wallet switch mutation ignores phase updates after abort', async () => {
    const user = userEvent.setup()
    let reportPhase: ((message: string) => void) | undefined
    let releaseFirst = () => {}
    prepareActiveWalletSwitchMock.mockImplementationOnce(
      (_walletId: number, options?: { onPhase?: (message: string) => void }) =>
        new Promise<void>((resolve) => {
          reportPhase = options?.onPhase
          releaseFirst = resolve
        }),
    )
    prepareActiveWalletSwitchMock.mockImplementationOnce(
      (_walletId: number, options?: { onPhase?: (message: string) => void }) => {
        options?.onPhase?.(loadingTargetWalletMessage('Gamma'))
        return Promise.resolve()
      },
    )
    renderHarness()

    await user.click(screen.getByRole('button', { name: 'Switch Beta' }))
    await screen.findByText(DEFAULT_SWITCHING_WALLET_STATUS_LINE)

    await user.click(screen.getByRole('button', { name: 'Switch Gamma' }))
    reportPhase?.(loadingTargetWalletMessage('Beta'))
    releaseFirst()

    await waitFor(() => {
      expect(screen.queryByText(loadingTargetWalletMessage('Beta'))).not.toBeInTheDocument()
    })
    expect(screen.queryByText(loadingTargetWalletMessage('Gamma'))).not.toBeInTheDocument()
  })

  it('two mutation hook instances share the wallet switch status line', async () => {
    const user = userEvent.setup()
    let releaseSwitch = () => {}
    prepareActiveWalletSwitchMock.mockImplementation(
      (_walletId: number, options?: { onPhase?: (message: string) => void }) =>
        new Promise<void>((resolve) => {
          options?.onPhase?.(loadingTargetWalletMessage('Beta'))
          releaseSwitch = resolve
        }),
    )
    render(
      <QueryClientProvider client={createTestQueryClient()}>
        <MutationHarness label="Drawer" prefixStatus />
        <MutationHarness label="Page" prefixStatus />
      </QueryClientProvider>,
    )

    await user.click(screen.getByRole('button', { name: 'Page Beta' }))

    expect(
      await screen.findByText(`Drawer: ${loadingTargetWalletMessage('Beta')}`),
    ).toBeInTheDocument()
    expect(screen.getByText(`Page: ${loadingTargetWalletMessage('Beta')}`)).toBeInTheDocument()
    releaseSwitch()
  })

  it('successor wallet switch shows Switching wallet until its first phase', async () => {
    const user = userEvent.setup()
    let releaseFirst = () => {}
    let releaseSecond = () => {}
    prepareActiveWalletSwitchMock.mockImplementationOnce(
      (_walletId: number, options?: { onPhase?: (message: string) => void }) =>
        new Promise<void>((resolve) => {
          options?.onPhase?.(loadingTargetWalletMessage('Beta'))
          releaseFirst = resolve
        }),
    )
    prepareActiveWalletSwitchMock.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          releaseSecond = resolve
        }),
    )
    renderHarness()

    await user.click(screen.getByRole('button', { name: 'Switch Beta' }))
    expect(await screen.findByText(loadingTargetWalletMessage('Beta'))).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Switch Gamma' }))

    expect(await screen.findByText(DEFAULT_SWITCHING_WALLET_STATUS_LINE)).toBeInTheDocument()
    releaseFirst()
    releaseSecond()
  })

  it('aborted wallet switch mutation reports aborted', async () => {
    const user = userEvent.setup()
    const switchResults: string[] = []
    let releaseFirst = () => {}
    let releaseSecond = () => {}
    prepareActiveWalletSwitchMock.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          releaseFirst = resolve
        }),
    )
    prepareActiveWalletSwitchMock.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          releaseSecond = resolve
        }),
    )

    function ResultHarness() {
      const { mutateAsync } = useActiveWalletSwitchMutation()
      return (
        <div>
          <button
            type="button"
            onClick={() => {
              void mutateAsync(2).then((result) => {
                switchResults.push(String(result))
              })
            }}
          >
            Switch Beta
          </button>
          <button
            type="button"
            onClick={() => {
              void mutateAsync(3).then((result) => {
                switchResults.push(String(result))
              })
            }}
          >
            Switch Gamma
          </button>
        </div>
      )
    }

    render(
      <QueryClientProvider client={createTestQueryClient()}>
        <ResultHarness />
      </QueryClientProvider>,
    )

    await user.click(screen.getByRole('button', { name: 'Switch Beta' }))
    await user.click(screen.getByRole('button', { name: 'Switch Gamma' }))
    releaseFirst()

    await waitFor(() => {
      expect(switchResults).toEqual(['aborted'])
    })
    releaseSecond()
    await waitFor(() => {
      expect(switchResults).toEqual(['aborted', 'committed'])
    })
    expect(applyUserInitiatedScopeSwitchRedirectMock).toHaveBeenCalledTimes(1)
    expect(applyUserInitiatedScopeSwitchRedirectMock).toHaveBeenCalledWith({ kind: 'wallet' })
  })

  it('committed wallet switch redirects away from wallet-specific screens', async () => {
    const user = userEvent.setup()
    prepareActiveWalletSwitchMock.mockResolvedValue(undefined)
    renderHarness()

    await user.click(screen.getByRole('button', { name: 'Switch Beta' }))

    await waitFor(() => {
      expect(applyUserInitiatedScopeSwitchRedirectMock).toHaveBeenCalledWith({ kind: 'wallet' })
    })
  })

  it('failed switch preflight does not abort the in-flight wallet switch', async () => {
    const user = userEvent.setup()
    const switchResults: string[] = []
    let releaseFirst = () => {}
    prepareActiveWalletSwitchMock.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          releaseFirst = resolve
        }),
    )
    ensureWalletSwitchCanStartMock
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('Could not restore the wallet session. Try again.'))

    function ResultHarness() {
      const { mutateAsync } = useActiveWalletSwitchMutation()
      return (
        <div>
          <button
            type="button"
            onClick={() => {
              void mutateAsync(2).then((result) => {
                switchResults.push(String(result))
              })
            }}
          >
            Switch Beta
          </button>
          <button
            type="button"
            onClick={() => {
              void mutateAsync(3).catch(() => {
                switchResults.push('preflight-failed')
              })
            }}
          >
            Switch Gamma
          </button>
        </div>
      )
    }

    render(
      <QueryClientProvider client={createTestQueryClient()}>
        <ResultHarness />
      </QueryClientProvider>,
    )

    await user.click(screen.getByRole('button', { name: 'Switch Beta' }))
    await user.click(screen.getByRole('button', { name: 'Switch Gamma' }))

    await waitFor(() => {
      expect(switchResults).toEqual(['preflight-failed'])
    })
    expect(prepareActiveWalletSwitchMock).toHaveBeenCalledTimes(1)

    releaseFirst()
    await waitFor(() => {
      expect(switchResults).toEqual(['preflight-failed', 'committed'])
    })
  })
})
