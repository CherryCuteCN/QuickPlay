/**
 * Map a QQ Music `pay` object onto the shared membership flag.
 *
 * Classic search uses `payplay` / `paytrackmouth`. Newer detail payloads use
 * `pay_play` / `pay_month`. `paytrackmouth` marks the monthly catalog, but a
 * track only needs a membership to listen when playback itself is paid
 * (`payplay`). A digital album (`payalbum` / `payalbumprice`) is a purchase,
 * so it stays free here.
 */

import type {Membership} from '../music/membership'
import {asNumber, type Json} from './util'

export function membershipFromPay(pay: Json | undefined): Membership {
  if (!pay) return 'free'
  if (flag(pay, 'time_free', 'timefree') > 0) return 'free'
  const play = flag(pay, 'payplay', 'pay_play')
  if (play <= 0) return 'free'
  const album = flag(pay, 'payalbum', 'pay_album')
  const albumPrice = flag(pay, 'payalbumprice', 'price_album', 'pricealbum')
  if (album > 0 || albumPrice > 0) return 'free'
  return 'required'
}

function flag(pay: Json, ...keys: string[]): number {
  for (const key of keys) {
    const value = asNumber(pay[key])
    if (value !== null) return value
  }
  return 0
}
