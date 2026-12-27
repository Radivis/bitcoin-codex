import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClientProvider } from '@tanstack/react-query'
import { createTestQueryClient } from '@/test-utils/test-utils'
import { useActiveWalletSwitchMutation } from '@/hooks/useActiveWalletSwitchMutation'
import { DEFAULT_SWITCHING_WALLET_STATUS_LINE } from '@/lib/wallet/wallet-switch-status-messages'

const prepareActiveWalletSwitchMock = vi.hoisted(() => vi.fn())

vi.mock('@/lib/wallet/prepare-active-wallet-switch', () => ({
  prepareActiveWalletSwitch: (...args: unknown[]) => prepareActiveWalletSwitchMock(...args),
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

function MutationHarness() {
  const { mutateAsync, isSwitching, statusLine } = useActiveWalletSwitchMutation()
  return (
    <div>
      <button type="button" onClick={() => void mutateAsync(2)}>
        Switch Beta
      </button>
      <button type="button" onClick={() => void mutateAsync(3)}>
        Switch Gamma
      </button>
      {isSwitching ? <p>{statusLine}</p> : null}
    </div>
  )
}

function renderHarness() {
  render(
    <QueryClientProvider client={createTestQueryClient()}>
      <MutationHarness />
    </QueryClientProvider>,
  )
}

describe('useActiveWalletSwitchMutation', () => {
  beforeEach(() => {
    prepareActiveWalletSwitchMock.mockReset()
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
        options?.onPhase?.('Switching wallet: Loading Gamma data')
        return Promise.resolve()
      },
    )
    renderHarness()

    await user.click(screen.getByRole('button', { name: 'Switch Beta' }))
    await screen.findByText(DEFAULT_SWITCHING_WALLET_STATUS_LINE)

    await user.click(screen.getByRole('button', { name: 'Switch Gamma' }))
    reportPhase?.('Switching wallet: Loading Beta data')
    releaseFirst()

    await waitFor(() => {
      expect(screen.queryByText('Switching wallet: Loading Beta data')).not.toBeInTheDocument()
    })
    expect(screen.queryByText('Switching wallet: Loading Gamma data')).not.toBeInTheDocument()
  })
})
