import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClientProvider } from '@tanstack/react-query'
import { createTestQueryClient } from '@/test-utils/test-utils'
import { useDescriptorWalletSwitchMutation } from '@/hooks/useDescriptorWalletSwitchMutation'
import {
  abortInFlightNetworkOrWalletSwitch,
  resetNetworkSwitchQueueForTests,
} from '@/lib/settings/network-switch-abort'

const executeNetworkSwitchMock = vi.hoisted(() => vi.fn())
const applyUserInitiatedScopeSwitchRedirectMock = vi.hoisted(() => vi.fn())

vi.mock('@/lib/settings/network-mode-switch', () => ({
  executeNetworkSwitch: (...args: unknown[]) => executeNetworkSwitchMock(...args),
}))

vi.mock('@/lib/navigation/scope-switch-redirect', () => ({
  applyUserInitiatedScopeSwitchRedirect: (...args: unknown[]) =>
    applyUserInitiatedScopeSwitchRedirectMock(...args),
}))

function NetworkSwitchHarness() {
  const { mutateAsync } = useDescriptorWalletSwitchMutation('network')
  return (
    <div>
      <button type="button" onClick={() => void mutateAsync('signet')}>
        Pick signet
      </button>
      <button type="button" onClick={() => void mutateAsync('lab')}>
        Pick lab
      </button>
    </div>
  )
}

function renderHarness() {
  return render(
    <QueryClientProvider client={createTestQueryClient()}>
      <NetworkSwitchHarness />
    </QueryClientProvider>,
  )
}

describe('useDescriptorWalletSwitchMutation network redirect', () => {
  beforeEach(() => {
    resetNetworkSwitchQueueForTests()
    executeNetworkSwitchMock.mockReset()
    executeNetworkSwitchMock.mockResolvedValue(undefined)
    applyUserInitiatedScopeSwitchRedirectMock.mockReset()
  })

  it('redirects to Dashboard after a live network switch', async () => {
    const user = userEvent.setup()
    const { getByRole } = renderHarness()

    await user.click(getByRole('button', { name: 'Pick signet' }))

    await waitFor(() => {
      expect(applyUserInitiatedScopeSwitchRedirectMock).toHaveBeenCalledWith({
        kind: 'network',
        targetNetwork: 'signet',
      })
    })
  })

  it('redirects to Lab after selecting Labnet', async () => {
    const user = userEvent.setup()
    const { getByRole } = renderHarness()

    await user.click(getByRole('button', { name: 'Pick lab' }))

    await waitFor(() => {
      expect(applyUserInitiatedScopeSwitchRedirectMock).toHaveBeenCalledWith({
        kind: 'network',
        targetNetwork: 'lab',
      })
    })
  })

  it('does not redirect when the network switch is aborted', async () => {
    const user = userEvent.setup()
    executeNetworkSwitchMock.mockImplementation(async () => {
      abortInFlightNetworkOrWalletSwitch()
    })
    const { getByRole } = renderHarness()

    await user.click(getByRole('button', { name: 'Pick signet' }))

    await waitFor(() => {
      expect(executeNetworkSwitchMock).toHaveBeenCalled()
    })
    expect(applyUserInitiatedScopeSwitchRedirectMock).not.toHaveBeenCalled()
  })
})
