import { readFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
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

const DUMMY_ENCRYPTED_MNEMONIC = {
  ciphertext: new Uint8Array([0]),
  iv: new Uint8Array([0]),
  salt: new Uint8Array([0]),
  kdfPhc: 'argon2id',
}

function cryptoWorkerSource(): string {
  const workersDirectory = dirname(fileURLToPath(import.meta.url))
  return readFileSync(join(workersDirectory, '../crypto.worker.ts'), 'utf8')
}

function cryptoWorkerMethodSource(methodName: string, nextMethodName: string): string {
  const workerSource = cryptoWorkerSource()
  return workerSource.slice(
    workerSource.indexOf(`async ${methodName}`),
    workerSource.indexOf(`async ${nextMethodName}`),
  )
}

async function withHangingEsploraUrl(
  run: (esploraUrl: string) => Promise<void>,
): Promise<void> {
  const hangingEsploraServer: Server = createServer(() => {
    // Keep the TCP request open so committed sync stays in flight.
  })
  await new Promise<void>((resolve, reject) => {
    hangingEsploraServer.once('error', reject)
    hangingEsploraServer.listen(0, '127.0.0.1', () => resolve())
  })
  const address = hangingEsploraServer.address()
  if (address == null || typeof address === 'string') {
    hangingEsploraServer.close()
    throw new Error('Hanging Esplora server did not bind a TCP port')
  }
  try {
    await run(`http://127.0.0.1:${address.port}`)
  } finally {
    hangingEsploraServer.close()
  }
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

  it('committed createWallet registers a session instead of the global slot', async () => {
    const workerSource = cryptoWorkerSource()
    expect(workerSource).toContain('committedWalletSession')
    expect(workerSource).not.toContain('wasmModule.load_wallet')
    expect(workerSource).not.toMatch(/wasmModule\.create_wallet\(/)

    await loadCommittedTaprootWallet(cryptoWorkerProxy)
    const balance = await cryptoWorkerProxy.getBalance()
    expect(balance.totalSats).toBe(0)
  })

  it('committed load export address work with empty global slot', async () => {
    const created = await cryptoWorkerProxy.createWallet({
      mnemonic: TEST_MNEMONIC,
      network: 'testnet',
      addressType: 'taproot',
      accountId: 0,
    })
    await cryptoWorkerProxy.loadWallet({
      externalDescriptor: created.externalDescriptor,
      internalDescriptor: created.internalDescriptor,
      network: 'testnet',
      changesetJson: created.changesetJson,
      useEmptyChain: false,
      encryptedMnemonic: DUMMY_ENCRYPTED_MNEMONIC,
      addressType: 'taproot',
      accountId: 0,
    })

    expect(await cryptoWorkerProxy.getCurrentAddress()).toBe(created.firstAddress)
    expect(await cryptoWorkerProxy.exportChangeset()).toBe(created.changesetJson)
    expect((await cryptoWorkerProxy.getBalance()).totalSats).toBe(0)
    const nextAddress = await cryptoWorkerProxy.getNewAddress()
    expect(nextAddress).not.toBe(created.firstAddress)
  })

  it('second loadWallet does not change a held sidecar session', async () => {
    await loadCommittedTaprootWallet(cryptoWorkerProxy)
    const sidecar = await openSidecarSession(cryptoWorkerProxy)
    try {
      const sidecarExportBefore = await sidecar.exportChangeset()
      const sidecarWallet = await cryptoWorkerProxy.createWallet({
        mnemonic: TEST_MNEMONIC,
        network: 'testnet',
        addressType: 'segwit',
        accountId: 0,
      })
      await cryptoWorkerProxy.loadWallet({
        externalDescriptor: sidecarWallet.externalDescriptor,
        internalDescriptor: sidecarWallet.internalDescriptor,
        network: 'testnet',
        changesetJson: sidecarWallet.changesetJson,
        useEmptyChain: false,
        encryptedMnemonic: DUMMY_ENCRYPTED_MNEMONIC,
        addressType: 'segwit',
        accountId: 0,
      })
      expect(await sidecar.exportChangeset()).toBe(sidecarExportBefore)
    } finally {
      sidecar.free()
    }
  })

  it('committed send helpers run without filling the global slot', async () => {
    await loadCommittedTaprootWallet(cryptoWorkerProxy)

    let prepareError: unknown
    try {
      await cryptoWorkerProxy.prepareOnchainSendTransaction({
        toAddress: 'tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx',
        amountSats: 10_000,
        feeRateSatPerVb: 2,
        network: 'testnet',
      })
    } catch (err) {
      prepareError = err
    }
    expect(prepareError).toBeDefined()
    expect(wasmCryptoErrorCode(prepareError)).not.toBe('no_active_wallet')
  })

  it('committed export works while committed sync is in flight', async () => {
    await loadCommittedTaprootWallet(cryptoWorkerProxy)
    const exportBefore = await cryptoWorkerProxy.exportChangeset()

    await withHangingEsploraUrl(async (hangingEsploraUrl) => {
      const syncDuringHang = cryptoWorkerProxy.syncWallet(hangingEsploraUrl)
      await expect(cryptoWorkerProxy.exportChangeset()).resolves.toBe(exportBefore)
      await expect(cryptoWorkerProxy.getBalance()).resolves.toEqual(
        expect.objectContaining({ totalSats: 0 }),
      )
      void syncDuringHang.catch(() => undefined)
    })
  })

  it('committed loadWallet replaces the session while sync is in flight', async () => {
    const created = await cryptoWorkerProxy.createWallet({
      mnemonic: TEST_MNEMONIC,
      network: 'testnet',
      addressType: 'taproot',
      accountId: 0,
    })

    await withHangingEsploraUrl(async (hangingEsploraUrl) => {
      const syncDuringHang = cryptoWorkerProxy.syncWallet(hangingEsploraUrl)
      await expect(
        cryptoWorkerProxy.loadWallet({
          externalDescriptor: created.externalDescriptor,
          internalDescriptor: created.internalDescriptor,
          network: 'testnet',
          changesetJson: created.changesetJson,
          useEmptyChain: false,
          encryptedMnemonic: DUMMY_ENCRYPTED_MNEMONIC,
          addressType: 'taproot',
          accountId: 0,
        }),
      ).resolves.toBe(true)
      expect(await cryptoWorkerProxy.getCurrentAddress()).toBe(created.firstAddress)
      void syncDuringHang.catch(() => undefined)
    })
  })

  it('create and import encrypt paths leave the committed session in place', () => {
    const createEncryptSource = cryptoWorkerMethodSource(
      'createWalletAndEncryptSecrets',
      'importWalletAndEncryptSecrets',
    )
    const importEncryptSource = cryptoWorkerMethodSource(
      'importWalletAndEncryptSecrets',
      'generateNodeId',
    )

    expect(createEncryptSource).toContain('create_wallet_without_activating')
    expect(createEncryptSource).not.toContain('registerCommittedWalletSessionFromDescriptors')
    expect(createEncryptSource).not.toContain('setActiveWalletSigningContext')
    expect(importEncryptSource).toContain('create_wallet_without_activating')
    expect(importEncryptSource).not.toContain('registerCommittedWalletSessionFromDescriptors')
    expect(importEncryptSource).not.toContain('setActiveWalletSigningContext')
  })

  it('public sidecar handle stays watch-only', async () => {
    const session = await openSidecarSession(cryptoWorkerProxy)
    try {
      expect('signAndExtractTransaction' in session).toBe(false)
      expect('prepareOnchainSendTransaction' in session).toBe(false)
      expect('buildTransaction' in session).toBe(false)
    } finally {
      session.free()
    }
  })
})
