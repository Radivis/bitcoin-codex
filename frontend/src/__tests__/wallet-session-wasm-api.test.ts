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

  it('does not expose signing methods', () => {
    expect(walletSessionPrototypeHasMethod('sign_and_extract_transaction')).toBe(false)
    expect(walletSessionPrototypeHasMethod('sign_funding_psbt')).toBe(false)
    expect(walletSessionPrototypeHasMethod('build_transaction')).toBe(false)
  })
})
