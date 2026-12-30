import { useCallback, useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useNavigate, useSearch } from '@tanstack/react-router'
import { QrCode, Copy, RefreshCw, ArrowDownLeft } from 'lucide-react'
import { toast } from 'sonner'
import { PageHeader } from '@/components/PageHeader'
import { InfomodeWrapper } from '@/components/infomode/InfomodeWrapper'
import { DesignBanner } from '@/components/design/DesignBanner'
import { DesignButton } from '@/components/design/DesignButton'
import {
  DesignCard,
  DesignCardContent,
  DesignCardHeader,
  DesignCardTitle,
} from '@/components/design/DesignCard'
import { DesignBadge } from '@/components/design/DesignBadge'
import { DesignInput } from '@/components/design/DesignInput'
import { LoadingSpinner } from '@/components/LoadingSpinner'
import {
  AddressType,
  selectCommittedNetworkMode,
  useWalletStore,
  type NetworkMode,
} from '@/stores/walletStore'
import { walletIsUnlockedOrSyncing } from '@/lib/wallet/wallet-unlocked-status'
import { useCryptoStore } from '@/stores/cryptoStore'
import { useDashboardStore } from '@/stores/dashboardStore'
import { useFeatureStore } from '@/stores/featureStore'
import { updateWalletChangeset } from '@/lib/wallet/wallet-utils'
import { useActiveOnchainDashboardValues } from '@/hooks/useActiveDashboardValues'
import { committedOnchainOperationScope } from '@/lib/wallet/session/active-dashboard-values'
import {
  onchainWasmStillHoldsOperationScope,
  requireOnchainWasmHoldsOperationScope,
} from '@/lib/wallet/lifecycle/onchain-load-lifecycle-orchestrator'
import type { OnchainRailDescriptorScope } from '@/lib/wallet/lifecycle/onchain-rail-types'
import { exportChangesetForReceiveAddressPersist } from '@/lib/wallet/lifecycle/onchain-descriptor-mutation-guard'
import { ReceiveModeToggle, type ReceiveMode } from '@/components/receive/ReceiveModeToggle'
import { ReceiveQrCode } from '@/components/receive/ReceiveQrCode'
import { LightningReceive } from '@/components/receive/LightningReceive'
import { ArkadeReceive } from '@/components/receive/ArkadeReceive'
import { BarkReceive } from '@/components/receive/BarkReceive'
import { ReceiveGapConfirmModal } from '@/components/receive/ReceiveGapConfirmModal'
import { ReceivePaymentCountInfomodeContent } from '@/components/receive/infomode/ReceivePaymentCountInfomodeContent'
import { ReceiveUnusedGapInfomodeContent } from '@/components/receive/infomode/ReceiveUnusedGapInfomodeContent'
import { ReceiveMainnetDemoWarningModal } from '@/components/receive/ReceiveMainnetDemoWarningModal'
import { FaucetLinker } from '@/components/receive/FaucetLinker'
import { ReceivingDescriptor } from '@/components/wallet/ReceivingDescriptor'
import { useOnchainEsploraSyncMetadataQuery } from '@/hooks/useOnchainDashboardQueries'
import { useOnchainLoadLifecycleSnapshot } from '@/hooks/useOnchainLifecycleSnapshots'
import { useActiveRailScopeKey, useRailQueryGate } from '@/hooks/useRailQueryGate'
import { railQueryKey } from '@/lib/wallet/session/rail-query-keys'
import {
  chainHistoryObserved,
  confirmKindForGap,
  generateConfirmKindForClick,
  paymentsToAddressLabel,
  receiveButtonEmphasis,
  receiveGapSurface,
  type ReceiveGapConfirmKind,
} from '@/lib/wallet/receive-gap-surface'
import { walletReceivePageTitle } from '@/lib/wallet/wallet-lab-ui-copy'

function capturedOnchainScopeHeldByWasm(
  operationScope: OnchainRailDescriptorScope | null,
): operationScope is OnchainRailDescriptorScope {
  return (
    operationScope != null && onchainWasmStillHoldsOperationScope(operationScope)
  )
}

export function ReceivePage() {
  const navigate = useNavigate()
  const activeWalletId = useWalletStore((walletState) => walletState.activeWalletId)
  const walletStatus = useWalletStore((walletState) => walletState.walletStatus)
  const onchainDashboard = useActiveOnchainDashboardValues()
  const currentAddress = onchainDashboard.currentAddress
  const addressType = useWalletStore((walletState) => walletState.addressType)
  const networkMode = useWalletStore((walletState) => walletState.networkMode)
  const lastSyncTime = onchainDashboard.lastSyncTime
  const getNewAddress = useCryptoStore((cryptoState) => cryptoState.getNewAddress)
  const getExternalReceiveGap = useCryptoStore((cryptoState) => cryptoState.getExternalReceiveGap)
  const onchainEsploraSyncQuery = useOnchainEsploraSyncMetadataQuery()
  const onchainLoadSnapshot = useOnchainLoadLifecycleSnapshot()
  const isSegwitAddressesEnabled = useFeatureStore((featureState) => featureState.isSegwitAddressesEnabled)
  const lightningDesired = useRailQueryGate('lightning').desired != null
  const arkadeDesired = useRailQueryGate('arkade').desired != null
  const barkDesired = useRailQueryGate('bark').desired != null
  const onchainGate = useRailQueryGate('onchain')
  const onchainScope = useDashboardStore((state) => state.activeDashboardScopes.onchain)
  const onchainScopeKey = useActiveRailScopeKey('onchain')
  const committedNetworkMode = useWalletStore(selectCommittedNetworkMode)
  const [mainnetDemoDismissed, setMainnetDemoDismissed] = useState(false)
  const [gapPromptKind, setGapPromptKind] = useState<ReceiveGapConfirmKind | null>(null)
  const [promptGap, setPromptGap] = useState(0)
  const previousCommittedNetworkModeRef = useRef<NetworkMode | null>(null)

  const search = useSearch({ from: '/wallet/receive' })
  const showLightningToggle = lightningDesired
  const showArkadeToggle = arkadeDesired
  const showBarkToggle = barkDesired
  const showModeToggle = showLightningToggle || showArkadeToggle || showBarkToggle
  const [receiveMode, setReceiveMode] = useState<ReceiveMode>(() =>
    search.mode === 'arkade' && arkadeDesired ? 'arkade' : 'bitcoin',
  )

  useEffect(() => {
    if (search.mode === 'arkade' && showArkadeToggle) {
      setReceiveMode('arkade')
    }
  }, [search.mode, showArkadeToggle])

  useEffect(() => {
    const previous = previousCommittedNetworkModeRef.current
    previousCommittedNetworkModeRef.current = committedNetworkMode
    if (
      committedNetworkMode === 'mainnet' &&
      previous !== 'mainnet'
    ) {
      setMainnetDemoDismissed(false)
    }
  }, [committedNetworkMode])

  useEffect(() => {
    if (!currentAddress && walletIsUnlockedOrSyncing(walletStatus)) {
      loadAddress()
    }

    async function loadAddress() {
      const operationScope = committedOnchainOperationScope()
      if (!capturedOnchainScopeHeldByWasm(operationScope)) {
        return
      }
      try {
        const address = await getNewAddress()
        if (!capturedOnchainScopeHeldByWasm(operationScope)) {
          return
        }
        useWalletStore.getState().writeOnchainDashboard(operationScope, {
          currentAddress: address,
        })
      } catch {
        toast.error('Failed to generate address')
      }
    }
  }, [currentAddress, walletStatus, getNewAddress, onchainLoadSnapshot])

  const showingBitcoinReceive =
    !(showLightningToggle && receiveMode === 'lightning') &&
    !(showArkadeToggle && receiveMode === 'arkade') &&
    !(showBarkToggle && receiveMode === 'bark')
  const chainObserved = chainHistoryObserved({
    networkMode,
    lastSyncTime,
    lastSuccessfulEsploraSyncAt: onchainEsploraSyncQuery.data?.lastSuccessfulEsploraSyncAt,
  })
  const receiveGapQuery = useQuery({
    queryKey: railQueryKey(
      'onchain',
      onchainScopeKey,
      'receive-external-gap',
      currentAddress,
      lastSyncTime?.toISOString() ?? null,
    ),
    queryFn: async () => {
      requireOnchainWasmHoldsOperationScope(onchainScope)
      const reading = await getExternalReceiveGap()
      requireOnchainWasmHoldsOperationScope(onchainScope)
      return reading
    },
    enabled:
      showingBitcoinReceive &&
      chainObserved &&
      currentAddress != null &&
      onchainGate.enabled &&
      walletIsUnlockedOrSyncing(walletStatus),
  })
  const buttonEmphasis = receiveButtonEmphasis(receiveGapQuery.data?.receiveCount ?? 0)
  const gapSurface = receiveGapSurface({
    chainObserved,
    reading: receiveGapQuery.data ?? null,
  })

  const [generatePending, setGeneratePending] = useState(false)

  const revealNextAddress = useCallback(async () => {
    const operationScope = committedOnchainOperationScope()
    if (!capturedOnchainScopeHeldByWasm(operationScope)) {
      return
    }
    try {
      const address = await getNewAddress()
      if (!capturedOnchainScopeHeldByWasm(operationScope)) {
        return
      }
      useWalletStore.getState().writeOnchainDashboard(operationScope, {
        currentAddress: address,
      })
      const changesetJson = await exportChangesetForReceiveAddressPersist()
      if (!capturedOnchainScopeHeldByWasm(operationScope)) {
        return
      }
      await updateWalletChangeset({
        walletId: operationScope.walletId,
        changesetJson,
        networkMode: operationScope.networkMode,
        addressType: operationScope.addressType,
        accountId: operationScope.accountId,
      })

      toast.success('New address generated')
    } catch {
      toast.error('Failed to generate new address')
    }
  }, [getNewAddress])

  const handleGenerateClick = useCallback(async () => {
    setGeneratePending(true)
    try {
      const reading = await getExternalReceiveGap()
      const generateConfirmKind = generateConfirmKindForClick({ chainObserved, reading })
      if (generateConfirmKind === 'none') {
        await revealNextAddress()
        return
      }
      setPromptGap(reading.gap)
      setGapPromptKind(generateConfirmKind)
    } catch {
      toast.error('Failed to check the address gap')
    } finally {
      setGeneratePending(false)
    }
  }, [chainObserved, getExternalReceiveGap, revealNextAddress])

  const handleGapConfirm = useCallback(async () => {
    setGeneratePending(true)
    try {
      const reading = await getExternalReceiveGap()
      const nextConfirmKind = reading.revealed ? confirmKindForGap(reading.gap) : 'none'
      if (nextConfirmKind === 'none') {
        setGapPromptKind(null)
        await revealNextAddress()
        return
      }
      if (nextConfirmKind !== gapPromptKind) {
        setPromptGap(reading.gap)
        setGapPromptKind(nextConfirmKind)
        return
      }
      setGapPromptKind(null)
      await revealNextAddress()
    } catch {
      toast.error('Failed to check the address gap')
    } finally {
      setGeneratePending(false)
    }
  }, [gapPromptKind, getExternalReceiveGap, revealNextAddress])

  const handleCopy = useCallback(async () => {
    if (!currentAddress) return
    try {
      await navigator.clipboard.writeText(currentAddress)
      toast.success('Address copied to clipboard')
    } catch {
      toast.error('Failed to copy address')
    }
  }, [currentAddress])

  if (!activeWalletId) {
    navigate({ to: '/wallet/setup' })
    return null
  }

  const showMainnetDemoModal =
    committedNetworkMode === 'mainnet' && !mainnetDemoDismissed
  const mainnetDemoModal = (
    <ReceiveMainnetDemoWarningModal
      open={showMainnetDemoModal}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) setMainnetDemoDismissed(true)
      }}
    />
  )

  const modeToggle = showModeToggle ? (
    <ReceiveModeToggle
      mode={receiveMode}
      onModeChange={setReceiveMode}
      showLightning={showLightningToggle}
      showArkade={showArkadeToggle}
      showBark={showBarkToggle}
    />
  ) : null

  if (showLightningToggle && receiveMode === 'lightning') {
    return (
      <>
        {mainnetDemoModal}
        <div className="space-y-6">
          <PageHeader title="Receive Lightning" icon={ArrowDownLeft} />
          {modeToggle}
          <LightningReceive />
        </div>
      </>
    )
  }

  if (showArkadeToggle && receiveMode === 'arkade') {
    return (
      <>
        {mainnetDemoModal}
        <div className="space-y-6">
          <PageHeader title="Receive on Arkade" icon={ArrowDownLeft} />
          {modeToggle}
          <ArkadeReceive />
        </div>
      </>
    )
  }

  if (showBarkToggle && receiveMode === 'bark') {
    return (
      <>
        {mainnetDemoModal}
        <div className="space-y-6">
          <PageHeader title="Receive on Bark" icon={ArrowDownLeft} />
          {modeToggle}
          <BarkReceive />
        </div>
      </>
    )
  }

  return (
    <>
      {mainnetDemoModal}
      <ReceiveGapConfirmModal
        open={gapPromptKind === 'soft' || gapPromptKind === 'hard'}
        kind={gapPromptKind === 'hard' ? 'hard' : 'soft'}
        gap={promptGap}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setGapPromptKind(null)
        }}
        onConfirm={handleGapConfirm}
      />
      <div className="space-y-6">
      <PageHeader title={walletReceivePageTitle(networkMode)} icon={ArrowDownLeft} />

      {modeToggle}

      <InfomodeWrapper
        infoId="receive-qr-code-card"
        infoTitle="QR code"
        infoText="This QR code only encodes the same receiving address you see below—usually as a bitcoin:… link—so someone can point a phone camera at it instead of typing. All mainstream mobile Bitcoin wallets today can scan this format and pre-fill a send screen with your address."
        className="rounded-xl"
      >
        <DesignCard>
          <DesignCardHeader>
            <div className="flex items-center justify-between">
              <DesignCardTitle className="flex items-center gap-2">
                <QrCode className="h-5 w-5" />
                QR Code
              </DesignCardTitle>
              {isSegwitAddressesEnabled ? (
                <DesignBadge>
                  {addressType === AddressType.Taproot
                    ? 'Taproot (BIP86)'
                    : 'SegWit (BIP84)'}
                </DesignBadge>
              ) : null}
            </div>
          </DesignCardHeader>
          <DesignCardContent>
            <div className="flex flex-col items-center gap-4">
              {currentAddress ? (
                <ReceiveQrCode value={`bitcoin:${currentAddress}`} rail="bitcoin" />
              ) : (
                <LoadingSpinner text="Generating address..." />
              )}
            </div>
          </DesignCardContent>
        </DesignCard>
      </InfomodeWrapper>

      <InfomodeWrapper
        infoId="receive-receiving-address-card"
        infoTitle="Receiving address"
        infoText="The beginning of the string (the prefix) signals both the address type and which Bitcoin network it is for—mainnet and test networks use different conventions, and Taproot vs SegWit addresses look different by design. Under the hood your wallet is not inventing random strings: it derives each address in a fixed order from your single master key using standard HD-wallet rules. That means the same recovery phrase always regenerates the same sequence of addresses in any compatible wallet."
        className="rounded-xl"
      >
        <DesignCard>
          <DesignCardHeader>
            <DesignCardTitle>Receiving Address</DesignCardTitle>
          </DesignCardHeader>
          <DesignCardContent className="space-y-3">
            <div className="flex items-center gap-2">
              <DesignInput
                aria-label="Receiving address"
                readOnly
                value={currentAddress ?? ''}
                placeholder="Generating..."
                className="min-w-0 flex-1"
                data-testid="onchain-receive-address"
              />
              <DesignButton
                appearance={buttonEmphasis.copy}
                onClick={handleCopy}
                disabled={!currentAddress}
                aria-label="Copy address"
                icon={<Copy />}
              />
            </div>
            {gapSurface.kind === 'visible' ? (
              <div className="space-y-2" data-testid="receive-gap-summary">
                <InfomodeWrapper
                  infoId="receive-payment-count"
                  infoComponent={ReceivePaymentCountInfomodeContent}
                  className="rounded-md"
                >
                  <p data-testid="receive-payment-count">
                    {paymentsToAddressLabel(gapSurface.receiveCount)}
                  </p>
                </InfomodeWrapper>
                {gapSurface.gapLabel != null ? (
                  <InfomodeWrapper
                    infoId="receive-unused-gap"
                    infoComponent={ReceiveUnusedGapInfomodeContent}
                    className="rounded-md"
                  >
                    <p data-testid="receive-unused-gap">{gapSurface.gapLabel}</p>
                  </InfomodeWrapper>
                ) : null}
                {networkMode !== 'lab' && onchainEsploraSyncQuery.data?.isStaleOnchain ? (
                  <DesignBanner
                    role="status"
                    status="warning"
                    data-testid="receive-gap-stale-banner"
                    title="Showing saved chain state"
                    description={
                      <>
                        Showing on-chain data from your wallet&apos;s saved chain state. Esplora has
                        not been verified this session.
                        {onchainEsploraSyncQuery.data.lastSuccessfulEsploraSyncAt != null ? (
                          <>
                            {' '}
                            Last verified with Esplora:{' '}
                            {new Date(
                              onchainEsploraSyncQuery.data.lastSuccessfulEsploraSyncAt,
                            ).toLocaleString()}
                            .
                          </>
                        ) : null}
                      </>
                    }
                  />
                ) : null}
              </div>
            ) : null}
            <InfomodeWrapper
              infoId="receive-generate-new-address-button"
              infoTitle="Generate new address"
              infoText="When you tap this, Bitcoin Codex advances an internal index and derives the next unused address from your wallet’s master key along the standard path for your address type (BIP86 for Taproot, BIP84 for SegWit). Nothing is “random” in the sense of losing it later: the new address is the next slot in a deterministic list, so your seed phrase can always recreate every address you have ever generated, in order. Older addresses you already shared still receive funds; generating a new one is mainly for privacy and for keeping track of separate payments."
            >
              <DesignButton
                appearance={buttonEmphasis.generate}
                className="w-full"
                onClick={handleGenerateClick}
                disabled={generatePending}
                icon={<RefreshCw />}
              >
                Generate New Address
              </DesignButton>
            </InfomodeWrapper>
          </DesignCardContent>
        </DesignCard>
      </InfomodeWrapper>

      <FaucetLinker />

      <DesignCard>
        <DesignCardContent className="pt-6">
          <ReceivingDescriptor />
        </DesignCardContent>
      </DesignCard>
    </div>
    </>
  )
}
