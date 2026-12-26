import { describe, expect, it } from 'vitest'
import { WalletSession } from '@/wasm-pkg/bitcoin_codex_crypto'

function walletSessionPrototypeHasMethod(methodName: string): boolean {
  return Object.prototype.hasOwnProperty.call(WalletSession.prototype, methodName)
}

describe('WalletSession WASM API', () => {
  it('exposes session sync and full scan', () => {
    expect(walletSessionPrototypeHasMethod('sync_wallet')).toBe(true)
    expect(walletSessionPrototypeHasMethod('full_scan_wallet')).toBe(true)
  })

  it('WalletSession exposes address and send methods', () => {
    expect(walletSessionPrototypeHasMethod('get_new_address')).toBe(true)
    expect(walletSessionPrototypeHasMethod('get_current_address')).toBe(true)
    expect(walletSessionPrototypeHasMethod('prepare_onchain_send_transaction')).toBe(true)
    expect(walletSessionPrototypeHasMethod('sign_and_extract_transaction')).toBe(true)
    expect(walletSessionPrototypeHasMethod('build_transaction')).toBe(true)
  })
})
