import { describe, expect, it } from 'vitest'
import * as cryptoWasmModule from '@/wasm-pkg/bitcoin_codex_crypto'

const { WalletSession } = cryptoWasmModule

const COMMITTED_WALLET_SESSION_METHODS = [
  'get_balance',
  'export_changeset',
  'sync_wallet',
  'full_scan_wallet',
  'get_new_address',
  'get_current_address',
  'get_external_receive_gap',
  'get_local_chain_tip_height',
  'list_wallet_utxos',
  'get_transaction_list',
  'prepare_onchain_send_transaction',
  'build_transaction',
  'sign_and_extract_transaction',
  'sign_funding_psbt',
  'apply_unconfirmed_funding_transaction',
  'sign_p2a_cpfp_child',
  'bump_scan_generation',
] as const

const LAB_SESSION_METHODS = [
  'draft_lab_psbt_transaction',
  'build_and_sign_lab_transaction',
  'get_lab_change_address',
] as const

const REMOVED_GLOBAL_SLOT_EXPORTS = [
  'create_wallet',
  'load_wallet',
  ...COMMITTED_WALLET_SESSION_METHODS,
] as const

function walletSessionPrototypeHasMethod(methodName: string): boolean {
  return Object.prototype.hasOwnProperty.call(WalletSession.prototype, methodName)
}

function missingWalletSessionMethods(methodNames: readonly string[]): string[] {
  return methodNames.filter((methodName) => !walletSessionPrototypeHasMethod(methodName))
}

function cryptoWasmModuleExports(exportName: string): boolean {
  return Object.prototype.hasOwnProperty.call(cryptoWasmModule, exportName)
}

describe('WalletSession WASM API', () => {
  it('exposes session sync and full scan', () => {
    expect(walletSessionPrototypeHasMethod('sync_wallet')).toBe(true)
    expect(walletSessionPrototypeHasMethod('full_scan_wallet')).toBe(true)
  })

  it('WalletSession exposes bump_scan_generation', () => {
    expect(walletSessionPrototypeHasMethod('bump_scan_generation')).toBe(true)
  })

  it('WalletSession exposes address and send methods', () => {
    expect(walletSessionPrototypeHasMethod('get_new_address')).toBe(true)
    expect(walletSessionPrototypeHasMethod('get_current_address')).toBe(true)
    expect(walletSessionPrototypeHasMethod('prepare_onchain_send_transaction')).toBe(true)
    expect(walletSessionPrototypeHasMethod('sign_and_extract_transaction')).toBe(true)
    expect(walletSessionPrototypeHasMethod('build_transaction')).toBe(true)
  })

  it('committed wallet operations are exported only as WalletSession methods', () => {
    expect(typeof WalletSession.create_from_mnemonic).toBe('function')
    expect(missingWalletSessionMethods(COMMITTED_WALLET_SESSION_METHODS)).toEqual([])
    expect(cryptoWasmModuleExports('create_wallet_without_activating')).toBe(true)
    expect(REMOVED_GLOBAL_SLOT_EXPORTS.filter(cryptoWasmModuleExports)).toEqual([])
  })

  it('lab draft, change address, and sign are exported only as WalletSession methods', () => {
    expect(missingWalletSessionMethods(LAB_SESSION_METHODS)).toEqual([])
    expect(LAB_SESSION_METHODS.filter(cryptoWasmModuleExports)).toEqual([])
  })
})
