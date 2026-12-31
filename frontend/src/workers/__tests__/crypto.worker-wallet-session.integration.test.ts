import { createServer, type Server, type ServerResponse } from 'node:http'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { expose, wrap, type Remote } from 'comlink'
import type { CryptoService, WalletSessionHandle } from '../crypto-api'
import type { EncryptedBlobMessage, SecretsChannelService } from '../secrets-channel-types'
import { lab_address_to_script_pubkey_hex } from '@/wasm-pkg/bitcoin_codex_crypto'
import {
  WASM_CRYPTO_ERROR_CODE_SCAN_ABORTED,
  WASM_CRYPTO_ERROR_CODE_SYNC_SUPERSEDED,
  wasmCryptoErrorCode,
} from '@/lib/shared/wasm-crypto-error'

const comlinkExposePort = vi.hoisted(() => ({
  port: null as MessagePort | null,
}))

const testSecretsChannel = vi.hoisted(() => ({
  channel: null as MessageChannel | null,
}))

const testSecretsService = vi.hoisted(() => {
  const plaintextByBlobId = new Map<string, string>()
  let nextBlobId = 0
  let secretsSessionActive = true
  const service: SecretsChannelService & {
    reset: () => void
    setSecretsSessionActive: (active: boolean) => void
  } = {
    reset() {
      plaintextByBlobId.clear()
      nextBlobId = 0
      secretsSessionActive = true
    },
    setSecretsSessionActive(active: boolean) {
      secretsSessionActive = active
    },
    async beginSession() {
      secretsSessionActive = true
    },
    async endSession() {
      secretsSessionActive = false
    },
    async isSessionActive() {
      return secretsSessionActive
    },
    async encrypt(plaintext: string) {
      if (!secretsSessionActive) {
        throw new Error('Wallet secrets session is not active — unlock the wallet first')
      }
      nextBlobId += 1
      const blobId = `test-secrets-blob-${nextBlobId}`
      plaintextByBlobId.set(blobId, plaintext)
      return {
        ciphertext: new TextEncoder().encode(blobId),
        iv: new Uint8Array(12),
        salt: new Uint8Array(16),
        kdfPhc: 'argon2id',
      }
    },
    async decrypt(encryptedBlob: EncryptedBlobMessage) {
      const blobId = new TextDecoder().decode(encryptedBlob.ciphertext)
      const plaintext = plaintextByBlobId.get(blobId)
      if (plaintext == null) {
        throw new Error(`Unknown test secrets blob ${blobId}`)
      }
      return plaintext
    },
  }
  return service
})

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

vi.mock('@/workers/peer-page-endpoint', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/workers/peer-page-endpoint')>()
  return {
    ...actual,
    bindPeerPageEndpoint: (options: {
      pageService: object
      installSecretsPort: (port: MessagePort) => void
    }) => {
      actual.bindPeerPageEndpoint(options)
      const secretsChannel = new MessageChannel()
      testSecretsChannel.channel = secretsChannel
      expose(testSecretsService, secretsChannel.port1)
      options.installSecretsPort(secretsChannel.port2)
    },
  }
})

const TEST_MNEMONIC =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about'
const TEST_MNEMONIC_24 =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon art'
const EMPTY_ESPLORA_URL = ''
const SESSION_FULL_SCAN_STOP_GAP = 20
const WASM_CRYPTO_ERROR_CODE_BLOCKCHAIN = 'blockchain'
const WASM_CRYPTO_ERROR_CODE_TRANSACTION = 'transaction'
const FUNDED_WALLET_SATS = 50_000
const SESSION_SEND_AMOUNT_SATS = 10_000
const SESSION_SEND_FEE_RATE = 2
const SESSION_SEND_RECIPIENT = 'tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx'
const SESSION_MAINNET_RECIPIENT = 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4'
const P2A_PARENT_TX_HEX =
  '020000000102020202020202020202020202020202020202020202020202020202020202020000000000ffffffff0100000000000000000451024e7300000000'
const P2A_CHILD_FEE_RATE = 2
const FUNDING_LAST_SEEN_UNIX_SECONDS = 1_700_000_000
const LAB_UTXO_SATS = 50_000
const LAB_PAYMENT_SATS = 40_000
const LAB_FEE_RATE = 1
const LAB_PAYMENT_ADDRESS = 'bcrt1qw508d6qejxtdg4y5r3zarvary0c5xw7kygt080'
const LAB_FOREIGN_TXID_HEX = 'a'.repeat(64)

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

async function loadCommittedWalletWithSigningContext(
  cryptoWorkerProxy: Remote<CryptoService>,
  params: {
    network: 'testnet' | 'regtest'
    created: {
      externalDescriptor: string
      internalDescriptor: string
      firstAddress: string
      changesetJson: string
    }
    changesetJson?: string
  },
): Promise<{
  externalDescriptor: string
  internalDescriptor: string
  firstAddress: string
  changesetJson: string
}> {
  const changesetJson = params.changesetJson ?? params.created.changesetJson
  const encryptedMnemonic = await testSecretsService.encrypt(TEST_MNEMONIC)
  await cryptoWorkerProxy.loadWallet({
    externalDescriptor: params.created.externalDescriptor,
    internalDescriptor: params.created.internalDescriptor,
    network: params.network,
    changesetJson,
    useEmptyChain: false,
    encryptedMnemonic,
    addressType: 'taproot',
    accountId: 0,
  })
  return { ...params.created, changesetJson }
}

async function createCommittedTaprootWallet(
  cryptoWorkerProxy: Remote<CryptoService>,
  network: 'testnet' | 'regtest',
) {
  return cryptoWorkerProxy.createWallet({
    mnemonic: TEST_MNEMONIC,
    network,
    addressType: 'taproot',
    accountId: 0,
  })
}

async function loadCommittedFundedTaprootWallet(
  cryptoWorkerProxy: Remote<CryptoService>,
): Promise<{
  externalDescriptor: string
  internalDescriptor: string
  firstAddress: string
  changesetJson: string
}> {
  const created = await createCommittedTaprootWallet(cryptoWorkerProxy, 'testnet')
  const fundedChangesetJson = await cryptoWorkerProxy.changesetWithSyntheticConfirmedReceive({
    externalDescriptor: created.externalDescriptor,
    internalDescriptor: created.internalDescriptor,
    network: 'testnet',
    changesetJson: created.changesetJson,
    amountSats: FUNDED_WALLET_SATS,
  })
  return loadCommittedWalletWithSigningContext(cryptoWorkerProxy, {
    network: 'testnet',
    created,
    changesetJson: fundedChangesetJson,
  })
}

function labForeignUtxoJson(address: string): string {
  return JSON.stringify([
    {
      txid: LAB_FOREIGN_TXID_HEX,
      vout: 0,
      amount_sats: LAB_UTXO_SATS,
      script_pubkey_hex: lab_address_to_script_pubkey_hex(address),
      address,
    },
  ])
}

async function expectCommittedWalletUnchanged(
  cryptoWorkerProxy: Remote<CryptoService>,
  expected: {
    address: string
    changesetJson: string
    totalSats: number
  },
): Promise<void> {
  expect(await cryptoWorkerProxy.getCurrentAddress()).toBe(expected.address)
  expect(await cryptoWorkerProxy.exportChangeset()).toBe(expected.changesetJson)
  expect((await cryptoWorkerProxy.getBalance()).totalSats).toBe(expected.totalSats)
}

const DUMMY_ENCRYPTED_MNEMONIC = {
  ciphertext: new Uint8Array([0]),
  iv: new Uint8Array([0]),
  salt: new Uint8Array([0]),
  kdfPhc: 'argon2id',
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

const HELD_ESPLORA_FAILURE_STATUS = 400

async function withHeldEsploraUrl(
  run: (
    esploraUrl: string,
    waitForHeldRequest: () => Promise<void>,
    finishHeldRequests: () => void,
  ) => Promise<void>,
): Promise<void> {
  const heldResponses: ServerResponse[] = []
  let notifyHeldRequest: (() => void) | null = null
  const heldRequestArrived = new Promise<void>((resolve) => {
    notifyHeldRequest = resolve
  })
  const heldEsploraServer: Server = createServer((_request, response) => {
    heldResponses.push(response)
    notifyHeldRequest?.()
  })
  await new Promise<void>((resolve, reject) => {
    heldEsploraServer.once('error', reject)
    heldEsploraServer.listen(0, '127.0.0.1', () => resolve())
  })
  const address = heldEsploraServer.address()
  if (address == null || typeof address === 'string') {
    heldEsploraServer.close()
    throw new Error('Held Esplora server did not bind a TCP port')
  }
  const finishHeldRequests = () => {
    for (const heldResponse of heldResponses) {
      if (heldResponse.headersSent) {
        continue
      }
      heldResponse.writeHead(HELD_ESPLORA_FAILURE_STATUS)
      heldResponse.end()
    }
  }
  try {
    await run(
      `http://127.0.0.1:${address.port}`,
      () => heldRequestArrived,
      finishHeldRequests,
    )
  } finally {
    finishHeldRequests()
    heldEsploraServer.close()
  }
}

async function expectSyncSuperseded(operation: Promise<unknown>): Promise<void> {
  let caught: unknown
  try {
    await operation
  } catch (err) {
    caught = err
  }
  expect(caught).toBeDefined()
  expect(wasmCryptoErrorCode(caught)).toBe(WASM_CRYPTO_ERROR_CODE_SYNC_SUPERSEDED)
}

async function expectScanAborted(operation: Promise<unknown>): Promise<void> {
  let caught: unknown
  try {
    await operation
  } catch (err) {
    caught = err
  }
  expect(caught).toBeDefined()
  expect(wasmCryptoErrorCode(caught)).toBe(WASM_CRYPTO_ERROR_CODE_SCAN_ABORTED)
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
 * the worker exposes session sync, and a sidecar call does not rewrite the committed session.
 */
describe('crypto worker WalletSession handle (integration)', () => {
  let cryptoWorkerProxy: Remote<CryptoService>
  let messageChannel: MessageChannel

  beforeEach(async () => {
    vi.resetModules()
    testSecretsService.reset()
    messageChannel = new MessageChannel()
    comlinkExposePort.port = messageChannel.port1

    await import('../crypto.worker')
    cryptoWorkerProxy = wrap<CryptoService>(messageChannel.port2)
  })

  afterEach(() => {
    messageChannel.port1.close()
    messageChannel.port2.close()
    testSecretsChannel.channel?.port1.close()
    testSecretsChannel.channel?.port2.close()
    testSecretsChannel.channel = null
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

  it('sidecar session works without a committed session and does not register one', async () => {
    let missingCommittedSessionError: unknown
    try {
      await cryptoWorkerProxy.getBalance()
    } catch (err) {
      missingCommittedSessionError = err
    }
    expect(wasmCryptoErrorCode(missingCommittedSessionError)).toBe('no_active_wallet')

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

    let missingCommittedSessionErrorAfter: unknown
    try {
      await cryptoWorkerProxy.getBalance()
    } catch (err) {
      missingCommittedSessionErrorAfter = err
    }
    expect(wasmCryptoErrorCode(missingCommittedSessionErrorAfter)).toBe('no_active_wallet')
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

  it('committed createWallet registers a session', async () => {
    const created = await createCommittedTaprootWallet(cryptoWorkerProxy, 'testnet')
    await expectCommittedWalletUnchanged(cryptoWorkerProxy, {
      address: created.firstAddress,
      changesetJson: created.changesetJson,
      totalSats: 0,
    })
  })

  it('committed load, export, and address work on the committed session', async () => {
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

  it('replacing the committed session does not change a held sidecar session', async () => {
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

  it('committed funded wallet lists utxos and transactions', async () => {
    await loadCommittedFundedTaprootWallet(cryptoWorkerProxy)

    expect((await cryptoWorkerProxy.getBalance()).confirmedSats).toBe(FUNDED_WALLET_SATS)
    expect(await cryptoWorkerProxy.listWalletUtxos()).toHaveLength(1)
    expect(await cryptoWorkerProxy.getTransactionList()).toHaveLength(1)
  })

  it('committed funded prepare and sign', async () => {
    await loadCommittedFundedTaprootWallet(cryptoWorkerProxy)

    const prepared = await cryptoWorkerProxy.prepareOnchainSendTransaction({
      toAddress: SESSION_SEND_RECIPIENT,
      amountSats: SESSION_SEND_AMOUNT_SATS,
      feeRateSatPerVb: SESSION_SEND_FEE_RATE,
      network: 'testnet',
    })
    expect(prepared.psbtBase64.length).toBeGreaterThan(0)

    const signedHex = await cryptoWorkerProxy.signAndExtractTransaction(prepared.psbtBase64)
    expect(signedHex.length).toBeGreaterThan(0)
  })

  it('committed funded send apply records spend', async () => {
    await loadCommittedFundedTaprootWallet(cryptoWorkerProxy)
    const fundedUtxo = (await cryptoWorkerProxy.listWalletUtxos())[0]
    const prepared = await cryptoWorkerProxy.prepareOnchainSendTransaction({
      toAddress: SESSION_SEND_RECIPIENT,
      amountSats: SESSION_SEND_AMOUNT_SATS,
      feeRateSatPerVb: SESSION_SEND_FEE_RATE,
      network: 'testnet',
    })
    const signedHex = await cryptoWorkerProxy.signAndExtractTransaction(prepared.psbtBase64)

    expect(await cryptoWorkerProxy.listWalletUtxos()).toHaveLength(1)
    expect((await cryptoWorkerProxy.getBalance()).confirmedSats).toBe(FUNDED_WALLET_SATS)

    await cryptoWorkerProxy.applyUnconfirmedFundingTx(
      signedHex,
      FUNDING_LAST_SEEN_UNIX_SECONDS,
    )

    const remainingUtxos = await cryptoWorkerProxy.listWalletUtxos()
    expect(
      remainingUtxos.some(
        (utxo) => utxo.txid === fundedUtxo.txid && utxo.vout === fundedUtxo.vout,
      ),
    ).toBe(false)
    expect((await cryptoWorkerProxy.getBalance()).totalSats).toBeLessThan(FUNDED_WALLET_SATS)
    await expect(
      cryptoWorkerProxy.prepareOnchainSendTransaction({
        toAddress: SESSION_SEND_RECIPIENT,
        amountSats: FUNDED_WALLET_SATS,
        feeRateSatPerVb: SESSION_SEND_FEE_RATE,
        network: 'testnet',
      }),
    ).rejects.toThrow()
  })

  it('committed funding sign does not insert until apply', async () => {
    await loadCommittedFundedTaprootWallet(cryptoWorkerProxy)
    const prepared = await cryptoWorkerProxy.prepareOnchainSendTransaction({
      toAddress: SESSION_SEND_RECIPIENT,
      amountSats: SESSION_SEND_AMOUNT_SATS,
      feeRateSatPerVb: SESSION_SEND_FEE_RATE,
      network: 'testnet',
    })

    const signed = await cryptoWorkerProxy.signFundingPsbt(prepared.psbtBase64)
    expect(signed.rawTxHex.length).toBeGreaterThan(0)
    expect(signed.txid.length).toBeGreaterThan(0)
    expect(
      (await cryptoWorkerProxy.getTransactionList()).some((row) => row.txid === signed.txid),
    ).toBe(false)

    await cryptoWorkerProxy.applyUnconfirmedFundingTx(
      signed.rawTxHex,
      FUNDING_LAST_SEEN_UNIX_SECONDS,
    )
    expect(
      (await cryptoWorkerProxy.getTransactionList()).some((row) => row.txid === signed.txid),
    ).toBe(true)
  })

  it('committed signP2aCpfpChild', async () => {
    await loadCommittedFundedTaprootWallet(cryptoWorkerProxy)
    const childHex = await cryptoWorkerProxy.signP2aCpfpChild({
      parentTxHex: P2A_PARENT_TX_HEX,
      effectiveFeeRateSatPerVb: P2A_CHILD_FEE_RATE,
    })
    expect(childHex.length).toBeGreaterThan(0)
  })

  it('committed lab change draft and sign', async () => {
    const created = await createCommittedTaprootWallet(cryptoWorkerProxy, 'regtest')
    const loaded = await loadCommittedWalletWithSigningContext(cryptoWorkerProxy, {
      network: 'regtest',
      created,
    })
    const utxosJson = labForeignUtxoJson(loaded.firstAddress)
    const changeAddress = await cryptoWorkerProxy.getLabChangeAddress()
    expect(changeAddress.startsWith('bcrt1')).toBe(true)

    const draft = await cryptoWorkerProxy.draftLabPsbtTransaction({
      utxosJson,
      toAddress: LAB_PAYMENT_ADDRESS,
      amountSats: LAB_PAYMENT_SATS,
      feeRateSatPerVb: LAB_FEE_RATE,
      changeAddress,
    })
    expect(draft.psbtBase64.length).toBeGreaterThan(0)

    const signed = await cryptoWorkerProxy.buildAndSignLabTransaction({
      utxosJson,
      toAddress: LAB_PAYMENT_ADDRESS,
      amountSats: LAB_PAYMENT_SATS,
      feeRateSatPerVb: LAB_FEE_RATE,
      changeAddress,
    })
    expect(signed.signedTxHex.length).toBeGreaterThan(0)
    expect(signed.feeSats).toBeGreaterThan(0)
    expect(signed.hasChange).toBe(true)

    const nextChangeAddress = await cryptoWorkerProxy.getLabChangeAddress()
    expect(nextChangeAddress.startsWith('bcrt1')).toBe(true)
    expect(nextChangeAddress).not.toBe(changeAddress)
  })

  it('createWallet registers a session when the secrets session is inactive', async () => {
    testSecretsService.setSecretsSessionActive(false)

    const created = await cryptoWorkerProxy.createWallet({
      mnemonic: TEST_MNEMONIC,
      network: 'testnet',
      addressType: 'taproot',
      accountId: 0,
    })

    expect(created.firstAddress.length).toBeGreaterThan(0)
    expect(await cryptoWorkerProxy.getCurrentAddress()).toBe(created.firstAddress)
  })

  it('createWallet without a secrets session clears the previous signing context', async () => {
    const firstWallet = await createCommittedTaprootWallet(cryptoWorkerProxy, 'regtest')
    await loadCommittedWalletWithSigningContext(cryptoWorkerProxy, {
      network: 'regtest',
      created: firstWallet,
    })

    testSecretsService.setSecretsSessionActive(false)
    const secondWallet = await cryptoWorkerProxy.createWallet({
      mnemonic: TEST_MNEMONIC_24,
      network: 'regtest',
      addressType: 'taproot',
      accountId: 0,
    })
    expect(secondWallet.firstAddress).not.toBe(firstWallet.firstAddress)

    const utxosJson = labForeignUtxoJson(secondWallet.firstAddress)
    const changeAddress = await cryptoWorkerProxy.getLabChangeAddress()
    await expect(
      cryptoWorkerProxy.buildAndSignLabTransaction({
        utxosJson,
        toAddress: LAB_PAYMENT_ADDRESS,
        amountSats: LAB_PAYMENT_SATS,
        feeRateSatPerVb: LAB_FEE_RATE,
        changeAddress,
      }),
    ).rejects.toThrow()
  })

  it('createWallet refreshes signing context for the new session', async () => {
    const firstWallet = await createCommittedTaprootWallet(cryptoWorkerProxy, 'regtest')
    await loadCommittedWalletWithSigningContext(cryptoWorkerProxy, {
      network: 'regtest',
      created: firstWallet,
    })

    const secondWallet = await cryptoWorkerProxy.createWallet({
      mnemonic: TEST_MNEMONIC_24,
      network: 'regtest',
      addressType: 'taproot',
      accountId: 0,
    })
    expect(secondWallet.firstAddress).not.toBe(firstWallet.firstAddress)

    const utxosJson = labForeignUtxoJson(secondWallet.firstAddress)
    const changeAddress = await cryptoWorkerProxy.getLabChangeAddress()
    const signed = await cryptoWorkerProxy.buildAndSignLabTransaction({
      utxosJson,
      toAddress: LAB_PAYMENT_ADDRESS,
      amountSats: LAB_PAYMENT_SATS,
      feeRateSatPerVb: LAB_FEE_RATE,
      changeAddress,
    })
    expect(signed.signedTxHex.length).toBeGreaterThan(0)
  })

  it('committed prepare uses the session network', async () => {
    await loadCommittedFundedTaprootWallet(cryptoWorkerProxy)

    const prepared = await cryptoWorkerProxy.prepareOnchainSendTransaction({
      toAddress: SESSION_SEND_RECIPIENT,
      amountSats: SESSION_SEND_AMOUNT_SATS,
      feeRateSatPerVb: SESSION_SEND_FEE_RATE,
      network: 'mainnet',
    })
    expect(prepared.psbtBase64.length).toBeGreaterThan(0)

    let mainnetAddressError: unknown
    try {
      await cryptoWorkerProxy.prepareOnchainSendTransaction({
        toAddress: SESSION_MAINNET_RECIPIENT,
        amountSats: SESSION_SEND_AMOUNT_SATS,
        feeRateSatPerVb: SESSION_SEND_FEE_RATE,
        network: 'testnet',
      })
    } catch (err) {
      mainnetAddressError = err
    }
    expect(mainnetAddressError).toBeDefined()
    expect(wasmCryptoErrorCode(mainnetAddressError)).toBe(WASM_CRYPTO_ERROR_CODE_TRANSACTION)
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

  it('committed syncWallet is superseded when loadWallet replaces the session', async () => {
    const created = await cryptoWorkerProxy.createWallet({
      mnemonic: TEST_MNEMONIC,
      network: 'testnet',
      addressType: 'taproot',
      accountId: 0,
    })

    await withHeldEsploraUrl(async (heldEsploraUrl, waitForHeldRequest, finishHeldRequests) => {
      const syncDuringHold = cryptoWorkerProxy.syncWallet(heldEsploraUrl)
      await waitForHeldRequest()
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
      finishHeldRequests()
      await expectSyncSuperseded(syncDuringHold)
      expect(await cryptoWorkerProxy.getCurrentAddress()).toBe(created.firstAddress)
      expect(await cryptoWorkerProxy.exportChangeset()).toBe(created.changesetJson)
    })
  })

  it('committed syncWallet discards the update after scan generation bump', async () => {
    const created = await cryptoWorkerProxy.createWallet({
      mnemonic: TEST_MNEMONIC,
      network: 'testnet',
      addressType: 'taproot',
      accountId: 0,
    })

    await withHeldEsploraUrl(async (heldEsploraUrl, waitForHeldRequest, finishHeldRequests) => {
      const syncDuringHold = cryptoWorkerProxy.syncWallet(heldEsploraUrl)
      await waitForHeldRequest()
      await cryptoWorkerProxy.bumpCommittedWalletScanGeneration()
      finishHeldRequests()
      await expectScanAborted(syncDuringHold)
      expect(await cryptoWorkerProxy.getCurrentAddress()).toBe(created.firstAddress)
      expect(await cryptoWorkerProxy.exportChangeset()).toBe(created.changesetJson)
    })
  })

  it('committed fullScanWallet discards the update after scan generation bump', async () => {
    const created = await cryptoWorkerProxy.createWallet({
      mnemonic: TEST_MNEMONIC,
      network: 'testnet',
      addressType: 'taproot',
      accountId: 0,
    })

    await withHeldEsploraUrl(async (heldEsploraUrl, waitForHeldRequest, finishHeldRequests) => {
      const fullScanDuringHold = cryptoWorkerProxy.fullScanWallet(
        heldEsploraUrl,
        SESSION_FULL_SCAN_STOP_GAP,
      )
      await waitForHeldRequest()
      await cryptoWorkerProxy.bumpCommittedWalletScanGeneration()
      finishHeldRequests()
      await expectScanAborted(fullScanDuringHold)
      expect(await cryptoWorkerProxy.getCurrentAddress()).toBe(created.firstAddress)
      expect(await cryptoWorkerProxy.exportChangeset()).toBe(created.changesetJson)
    })
  })

  it('committed fullScanWallet is superseded when loadWallet replaces the session', async () => {
    const created = await cryptoWorkerProxy.createWallet({
      mnemonic: TEST_MNEMONIC,
      network: 'testnet',
      addressType: 'taproot',
      accountId: 0,
    })

    await withHeldEsploraUrl(async (heldEsploraUrl, waitForHeldRequest, finishHeldRequests) => {
      const fullScanDuringHold = cryptoWorkerProxy.fullScanWallet(
        heldEsploraUrl,
        SESSION_FULL_SCAN_STOP_GAP,
      )
      await waitForHeldRequest()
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
      finishHeldRequests()
      await expectSyncSuperseded(fullScanDuringHold)
      expect(await cryptoWorkerProxy.getCurrentAddress()).toBe(created.firstAddress)
      expect(await cryptoWorkerProxy.exportChangeset()).toBe(created.changesetJson)
    })
  })

  it('createWalletAndEncryptSecrets leaves the committed session in place', async () => {
    const loaded = await loadCommittedFundedTaprootWallet(cryptoWorkerProxy)
    const committedBefore = {
      address: loaded.firstAddress,
      changesetJson: await cryptoWorkerProxy.exportChangeset(),
      totalSats: (await cryptoWorkerProxy.getBalance()).totalSats,
    }

    const created = await cryptoWorkerProxy.createWalletAndEncryptSecrets({
      network: 'testnet',
      addressType: 'taproot',
      accountId: 0,
      wordCount: 12,
    })
    expect(created.walletResult.firstAddress).not.toBe(committedBefore.address)

    await expectCommittedWalletUnchanged(cryptoWorkerProxy, committedBefore)
    const prepared = await cryptoWorkerProxy.prepareOnchainSendTransaction({
      toAddress: SESSION_SEND_RECIPIENT,
      amountSats: SESSION_SEND_AMOUNT_SATS,
      feeRateSatPerVb: SESSION_SEND_FEE_RATE,
      network: 'testnet',
    })
    expect(
      (await cryptoWorkerProxy.signAndExtractTransaction(prepared.psbtBase64)).length,
    ).toBeGreaterThan(0)
  })

  it('importWalletAndEncryptSecrets leaves the committed session in place', async () => {
    const loaded = await loadCommittedFundedTaprootWallet(cryptoWorkerProxy)
    const committedBefore = {
      address: loaded.firstAddress,
      changesetJson: await cryptoWorkerProxy.exportChangeset(),
      totalSats: (await cryptoWorkerProxy.getBalance()).totalSats,
    }

    const imported = await cryptoWorkerProxy.importWalletAndEncryptSecrets({
      mnemonic: TEST_MNEMONIC_24,
      network: 'testnet',
      addressType: 'taproot',
      accountId: 0,
    })
    expect(imported.walletResult.firstAddress).not.toBe(committedBefore.address)

    await expectCommittedWalletUnchanged(cryptoWorkerProxy, committedBefore)
    const prepared = await cryptoWorkerProxy.prepareOnchainSendTransaction({
      toAddress: SESSION_SEND_RECIPIENT,
      amountSats: SESSION_SEND_AMOUNT_SATS,
      feeRateSatPerVb: SESSION_SEND_FEE_RATE,
      network: 'testnet',
    })
    expect(
      (await cryptoWorkerProxy.signAndExtractTransaction(prepared.psbtBase64)).length,
    ).toBeGreaterThan(0)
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
