import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { wrap, type Remote } from 'comlink'
import type { CryptoService, WalletSessionHandle } from '../crypto-api'
import { wasmCryptoErrorCode } from '@/lib/shared/wasm-crypto-error'

const comlinkExposePort = vi.hoisted(() => ({
  port: null as MessagePort | null,
}))

vi.mock('comlink', async (importOriginal) => {
  const actual = await importOriginal<typeof import('comlink')>()
  return {
    ...actual,
    expose: (
      target: unknown,
      endpoint?: MessagePort,
    ) => {
      const port = endpoint ?? comlinkExposePort.port
      if (port == null) {
        throw new Error('Comlink expose port not configured for integration test')
      }
      return actual.expose(target, port)
    },
  }
})

const TEST_MNEMONIC =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about'
const EMPTY_ESPLORA_URL = ''
const SESSION_FULL_SCAN_STOP_GAP = 20
const WASM_CRYPTO_ERROR_CODE_BLOCKCHAIN = 'blockchain'

async function openSidecarSession(
  cryptoWorkerProxy: Remote<CryptoService>,
): Promise<WalletSessionHandle> {
  const sidecarDescriptors = await cryptoWorkerProxy.deriveDescriptors({
    mnemonic: TEST_MNEMONIC,
    network: 'testnet',
    addressType: 'segwit',
    accountId: 0,
  })
  return cryptoWorkerProxy.openWalletSession({
    externalDescriptor: sidecarDescriptors.externalDescriptor,
    internalDescriptor: sidecarDescriptors.internalDescriptor,
    network: 'testnet',
    changesetJson: '{}',
    useEmptyChain: true,
  })
}

async function loadCommittedTaprootWallet(
  cryptoWorkerProxy: Remote<CryptoService>,
): Promise<void> {
  await cryptoWorkerProxy.createWallet({
    mnemonic: TEST_MNEMONIC,
    network: 'testnet',
    addressType: 'taproot',
    accountId: 0,
  })
}

async function expectBlockchainFailure(operation: Promise<unknown>): Promise<void> {
  let caught: unknown
  try {
    await operation
  } catch (err) {
    caught = err
  }
  expect(caught).toBeDefined()
  expect(wasmCryptoErrorCode(caught)).toBe(WASM_CRYPTO_ERROR_CODE_BLOCKCHAIN)
}

/**
 * Comlink + WASM session handle. Proves LIFE-WSESS-03 / LIFE-WSESS-04:
 * the worker exposes session sync, and a sidecar call does not rewrite the committed slot.
 */
describe('crypto worker WalletSession handle (integration)', () => {
  let cryptoWorkerProxy: Remote<CryptoService>
  let messageChannel: MessageChannel

  beforeEach(async () => {
    vi.resetModules()
    messageChannel = new MessageChannel()
    comlinkExposePort.port = messageChannel.port1

    await import('../crypto.worker')
    cryptoWorkerProxy = wrap<CryptoService>(messageChannel.port2)
  })

  afterEach(() => {
    messageChannel.port1.close()
    messageChannel.port2.close()
    comlinkExposePort.port = null
    vi.resetModules()
  })

  it('session syncWallet is callable on the Comlink handle', async () => {
    const session = await openSidecarSession(cryptoWorkerProxy)
    try {
      await expectBlockchainFailure(session.syncWallet(EMPTY_ESPLORA_URL))
    } finally {
      session.free()
    }
  })

  it('session fullScanWallet is callable on the Comlink handle', async () => {
    const session = await openSidecarSession(cryptoWorkerProxy)
    try {
      await expectBlockchainFailure(
        session.fullScanWallet(EMPTY_ESPLORA_URL, SESSION_FULL_SCAN_STOP_GAP),
      )
    } finally {
      session.free()
    }
  })

  it('session sync leaves committed export and balance unchanged', async () => {
    await loadCommittedTaprootWallet(cryptoWorkerProxy)
    const committedExportBefore = await cryptoWorkerProxy.exportChangeset()
    const committedBalanceBefore = await cryptoWorkerProxy.getBalance()

    const session = await openSidecarSession(cryptoWorkerProxy)
    try {
      const sessionExportBefore = await session.exportChangeset()
      expect(sessionExportBefore).not.toBe(committedExportBefore)

      await expectBlockchainFailure(session.syncWallet(EMPTY_ESPLORA_URL))

      expect(await session.exportChangeset()).toBe(sessionExportBefore)
    } finally {
      session.free()
    }

    expect(await cryptoWorkerProxy.exportChangeset()).toBe(committedExportBefore)
    expect(await cryptoWorkerProxy.getBalance()).toEqual(committedBalanceBefore)
  })

  it('session full scan leaves committed export and balance unchanged', async () => {
    await loadCommittedTaprootWallet(cryptoWorkerProxy)
    const committedExportBefore = await cryptoWorkerProxy.exportChangeset()
    const committedBalanceBefore = await cryptoWorkerProxy.getBalance()

    const session = await openSidecarSession(cryptoWorkerProxy)
    try {
      await expectBlockchainFailure(
        session.fullScanWallet(EMPTY_ESPLORA_URL, SESSION_FULL_SCAN_STOP_GAP),
      )
    } finally {
      session.free()
    }

    expect(await cryptoWorkerProxy.exportChangeset()).toBe(committedExportBefore)
    expect(await cryptoWorkerProxy.getBalance()).toEqual(committedBalanceBefore)
  })

  it('session sync works when the global slot is empty', async () => {
    let globalBalanceError: unknown
    try {
      await cryptoWorkerProxy.getBalance()
    } catch (err) {
      globalBalanceError = err
    }
    expect(wasmCryptoErrorCode(globalBalanceError)).toBe('no_active_wallet')

    const session = await openSidecarSession(cryptoWorkerProxy)
    try {
      const balance = await session.getBalance()
      expect(balance.totalSats).toBe(0)
      await expectBlockchainFailure(session.syncWallet(EMPTY_ESPLORA_URL))
      await expectBlockchainFailure(
        session.fullScanWallet(EMPTY_ESPLORA_URL, SESSION_FULL_SCAN_STOP_GAP),
      )
    } finally {
      session.free()
    }

    let globalBalanceAfter: unknown
    try {
      await cryptoWorkerProxy.getBalance()
    } catch (err) {
      globalBalanceAfter = err
    }
    expect(wasmCryptoErrorCode(globalBalanceAfter)).toBe('no_active_wallet')
  })

  it('failed session sync leaves the session export unchanged', async () => {
    const session = await openSidecarSession(cryptoWorkerProxy)
    try {
      const sessionExportBefore = await session.exportChangeset()
      await expectBlockchainFailure(session.syncWallet(EMPTY_ESPLORA_URL))
      expect(await session.exportChangeset()).toBe(sessionExportBefore)
    } finally {
      session.free()
    }
  })

  it('failed session full scan leaves the session export unchanged', async () => {
    const session = await openSidecarSession(cryptoWorkerProxy)
    try {
      const sessionExportBefore = await session.exportChangeset()
      await expectBlockchainFailure(
        session.fullScanWallet(EMPTY_ESPLORA_URL, SESSION_FULL_SCAN_STOP_GAP),
      )
      expect(await session.exportChangeset()).toBe(sessionExportBefore)
    } finally {
      session.free()
    }
  })
})
