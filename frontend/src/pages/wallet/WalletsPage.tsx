import { useNavigate, useRouter } from '@tanstack/react-router'
import { Trash2, Wallet } from 'lucide-react'
import { useWallets } from '@/db/hooks'
import {
  awaitInFlightWalletSwitch,
  isWalletSwitchInFlight,
  walletSwitchIsLoadingTarget,
} from '@/lib/settings/network-switch-abort'
import {
  useActiveWalletSwitchMutation,
  type WalletSwitchMutationResult,
} from '@/hooks/useActiveWalletSwitchMutation'
import { reportWalletSwitchError } from '@/lib/wallet/wallet-save-error-toast'
import { useWalletStore } from '@/stores/walletStore'
import { DesignDestructiveButton } from '@/components/design/DesignDestructiveButton'
import {
  DesignCard,
  DesignCardContent,
  DesignCardDescription,
  DesignCardHeader,
  DesignCardTitle,
} from '@/components/design/DesignCard'
import { LoadingSpinner } from '@/components/LoadingSpinner'

const WALLETS_PAGE_PATH = '/wallet/wallets'

export function WalletsPage() {
  const navigate = useNavigate()
  const router = useRouter()
  const { data: wallets, isLoading } = useWallets()
  const {
    mutateAsync: switchActiveWallet,
    isSwitching,
    statusLine,
  } = useActiveWalletSwitchMutation({ redirectAfterCommit: false })

  const handleSelectWallet = async (walletId: number) => {
    if (walletSwitchIsLoadingTarget(walletId)) {
      return
    }
    try {
      const switchResult = await switchWalletUnlessIdleAlreadyActive(walletId)
      if (switchResult !== 'committed') {
        return
      }
      if (router.state.location.pathname !== WALLETS_PAGE_PATH) {
        return
      }
      navigate({ to: '/wallet' })
    } catch (error) {
      reportWalletSwitchError(error)
    }
  }

  /**
   * Delete requires this wallet to be active and (for the mainnet check) eventually unlocked.
   * Reuse the same wallet-switch path as selecting a wallet, then open Management with
   * `openDelete` so the delete flow runs there.
   */
  const handleDeleteWalletIntent = async (event: React.MouseEvent, walletId: number) => {
    event.stopPropagation()
    try {
      const readyToDelete = await prepareWalletForDeleteIntent(walletId)
      if (!readyToDelete) {
        return
      }
      navigate({ to: '/wallet/management', search: { openDelete: true } })
    } catch (error) {
      reportWalletSwitchError(error)
    }
  }

  async function switchWalletUnlessIdleAlreadyActive(
    walletId: number,
  ): Promise<WalletSwitchMutationResult> {
    const alreadyActive = walletId === useWalletStore.getState().activeWalletId
    if (alreadyActive && !isWalletSwitchInFlight()) {
      return 'committed'
    }
    return switchActiveWallet(walletId)
  }

  async function prepareWalletForDeleteIntent(walletId: number): Promise<boolean> {
    if (walletSwitchIsLoadingTarget(walletId)) {
      await awaitInFlightWalletSwitch()
      return useWalletStore.getState().activeWalletId === walletId
    }
    const switchResult = await switchWalletUnlessIdleAlreadyActive(walletId)
    return switchResult === 'committed'
  }

  if (isLoading) {
    return (
      <div className="flex min-h-[200px] items-center justify-center">
        <LoadingSpinner text="Loading wallets..." />
      </div>
    )
  }

  if (!wallets || wallets.length === 0) {
    return null
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="design-type-screen-heading">Select Wallet</h2>
        <DesignCardDescription className="mt-1">
          Choose a wallet to use
        </DesignCardDescription>
      </div>

      {isSwitching && statusLine ? <LoadingSpinner text={statusLine} /> : null}

      <div className="space-y-3">
        {wallets.map((wallet) => (
          <DesignCard
            key={wallet.walletId}
            className="cursor-pointer transition-colors hover:bg-[var(--design-elevation-2)]"
            onClick={() => handleSelectWallet(wallet.walletId)}
          >
            <DesignCardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <DesignCardTitle className="flex items-center gap-2">
                <Wallet className="h-4 w-4" />
                {wallet.name}
              </DesignCardTitle>
              <DesignDestructiveButton
                type="button"
                className="shrink-0"
                aria-label={`Delete wallet ${wallet.name}`}
                onClick={(e) => void handleDeleteWalletIntent(e, wallet.walletId)}
                icon={<Trash2 />}
              />
            </DesignCardHeader>
            <DesignCardContent>
              <DesignCardDescription>
                Created {new Date(wallet.createdAt).toLocaleDateString()}
              </DesignCardDescription>
            </DesignCardContent>
          </DesignCard>
        ))}
      </div>
    </div>
  )
}
