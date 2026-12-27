import { trackWalletSwitch } from '@/lib/settings/network-switch-abort'

/** Record the mocked prepare promise so UI ignore-click sees a real in-flight target. */
export function trackMockedWalletSwitch(
  walletId: number,
  switchResult: unknown,
): Promise<unknown> {
  const switchPromise = Promise.resolve(switchResult)
  trackWalletSwitch(switchPromise, walletId)
  return switchPromise
}
