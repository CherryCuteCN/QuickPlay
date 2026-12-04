/**
 * Map a QQ Music `pay` object onto the shared membership ladder.
 *
 * Classic search uses `payplay` / `paytrackmouth`. Newer detail payloads use
 * `pay_play` / `pay_month`. `paytrackmouth` marks the monthly catalog, but a
 * track only needs a plan to listen when playback itself is paid
 * (`payplay`). A digital album (`payalbum` / `payalbumprice`) is a purchase, so
 * it stays `free` here — buying a single is not a subscription.
 *
 * The numeric value of `play` is the plan QQ demands:
 *
 * | value | meaning                                                |
 * |-------|--------------------------------------------------------|
 * | 0     | anyone can stream it                                   |
 * | 1     | a green diamond (luxury) subscription                  |
 * | 2     | a super member (超级会员) plan — 24-bit masters, etc.  |
 *
 * Unknown non-zero values are treated as the weakest paid tier rather than the
 * strongest: over-stating the gate would lock a track a VIP can actually hear.
 */

import { asNumber, asString, type Json } from './util'
import { DEFAULT_MEMBERSHIP, type Membership } from '../../packages/providers/src/music/membership'
import { FREE_SUBSCRIPTION, type AccountSubscription, type RenewalPeriod } from '../../packages/providers/src/music/account'

/** Plan a `pay` flag value names. */
export function membershipFromPlayValue(value: number | null): Membership {
  if (value === null || value <= 0)
    return DEFAULT_MEMBERSHIP
  if (value >= 2)
    return 'svip'
  return 'vip'
}

export function membershipFromPay(pay: Json | undefined): Membership {
  if (!pay)
    return 'free'
  // A limited-time free window overrides the gate: the track streams for free
  // while it lasts, whatever the paid flags say.
  if (flag(pay, 'time_free', 'timefree') > 0)
    return 'free'
  const play = flag(pay, 'payplay', 'pay_play')
  if (play <= 0)
    return 'free'
  const album = flag(pay, 'payalbum', 'pay_album')
  const albumPrice = flag(pay, 'payalbumprice', 'price_album', 'pricealbum')
  if (album > 0 || albumPrice > 0)
    return 'free'
  return membershipFromPlayValue(play)
}

/**
 * Read the *account's* plan out of a `vip_login_base` payload.
 *
 * This endpoint's field names are crossed, and getting the mapping wrong is
 * exactly how a super member reads as `free` or as a plain green diamond:
 *
 * | field              | meaning                                        |
 * |--------------------|------------------------------------------------|
 * | `identity.HugeVip` | super member (超级会员) — the top plan         |
 * | `svip`             | luxury green diamond (豪华绿钻) — despite the  |
 * |                    | name, NOT a super membership                   |
 * | `identity.vip`     | green diamond (绿钻)                           |
 * | `identity.eight`   | eight-platform member (八平台会员)             |
 * | `identity.twelve`  | twelve-platform member (十二平台会员)          |
 * | `identity.level`   | loyalty tier (LV1–LV8), NOT the plan           |
 *
 * The loyalty level is deliberately ignored: it exists at every plan, so reading
 * it as a plan tier is what makes a level-6 green diamond look like a super
 * member and a level-1 super member look like a green diamond.
 */
export function membershipFromVipInfo(payload: Json | undefined): Membership {
  return subscriptionFromVipInfo(payload).membership
}

/**
 * The account's plan *plus* how long it lasts and whether it renews itself.
 *
 * Field names below were read off a real signed-in payload, not guessed. Three
 * things about them are counter-intuitive and each one silently produces a wrong
 * answer, so they are spelled out:
 *
 * 1. **Two shapes, crossed names.** `vip_login_base` puts the super-member flag
 *    at `identity.HugeVip` and the luxury diamond at the top-level `svip`;
 *    `SRFVipQuery_V2` puts them the other way round (`HugeVip` top-level,
 *    `iSuperVip` for the diamond). `normalizeVipBlock` rewrites the modern shape
 *    into the older vocabulary, so one selector reads both.
 * 2. **The modern shape keeps its dates at the top level too** —
 *    `HugeVipEnd`, `superEndTime`, `eightEndTime`, `sOverDateTime` — while the
 *    legacy one nests them under `identity`. Missing that is why a paid plan can
 *    read as "no end date".
 * 3. **Renewal is per plan, and `AutoPay` is not a boolean.** The top-level
 *    `AutoPay` is a bitmask (a real account returned 11264), so treating it as a
 *    flag reports a plan as non-renewing at random. The per-plan flags are
 *    `HugeAutoPay` (super member) and `superAutoPay` (luxury diamond, including
 *    the eight/twelve-platform bundles sold on top of it). `canRenew` is *not* a
 *    renewal flag — it means "this plan may be renewed", not "it renews by
 *    itself", and a real payload reports `canRenew: 1` for a plan with a live
 *    renewal contract while also reporting `canRenew: 0` elsewhere.
 */
export function subscriptionFromVipInfo(payload: Json | undefined, now = Date.now()): AccountSubscription {
  if (!payload)
    return FREE_SUBSCRIPTION
  const info = normalizeVipBlock(vipBlock(payload))
  const identity = vipBlock(info.identity)

  // Strongest plan first, each paired with the end date and the renewal flag
  // that belong to *that* plan. Keeping them together is what stops a lapsed
  // super membership from borrowing the diamond's live date.
  //
  // `HugeVipEnd` is the super membership's own expiry in both shapes. The
  // annual field (`HugeYearEnd`) is only consulted when the monthly one is
  // absent — a stale annual date on a plan that has since gone monthly would
  // otherwise overstate the subscription.
  const hugeEnd = pick(identity.HugeVipEnd, set(identity.HugeYearFlag) ? identity.HugeYearEnd : undefined)
  // The diamond family — plain diamond, luxury diamond, and the
  // eight/twelve-platform bundles sold on top of it — is one plan with several
  // flags. In a real payload `eightEnd` equals `send` while `overdate` carries a
  // full timestamp, so the ends are ordered most-precise-first: reading a
  // date-only field when a timestamp exists would move the end to that day's
  // midnight. Their renewal is the diamond's single contract, which is why QQ
  // ships no `eightAutoPay`.
  const diamondEnd = info.send
  const diamondFlags = pick(info.svip, identity.vip, identity.eight, identity.twelve)
  // Each plan carries the annual flag that belongs to *it*: `HugeYearFlag` for
  // the super membership, `yearflag` for the diamond. They disagree on real
  // accounts, which is why the period is picked per plan rather than globally.
  const plans: { membership: Membership, flag: unknown, ends: unknown[], autoPay: string[], yearly: unknown }[] = [
    { membership: 'svip', flag: identity.HugeVip, ends: [hugeEnd], autoPay: ['HugeAutoPay'], yearly: identity.HugeYearFlag },
    {
      membership: 'vip',
      flag: diamondFlags,
      ends: [identity.overdate, diamondEnd, identity.eightEnd, identity.twelveEnd],
      autoPay: ['superAutoPay'],
      yearly: identity.yearflag,
    },
    // A trial membership grants the same streaming rights while it lasts.
    { membership: 'vip', flag: pick(identity.ExVip, identity.ExpVip), ends: [], autoPay: [], yearly: 0 },
  ]

  for (const plan of plans) {
    if (!set(plan.flag))
      continue
    const expiresAt = firstDate(plan.ends) ?? fallbackExpiry(info)
    if (expiresAt !== null && expiresAt <= now)
      continue
    const autoRenew = autoRenewOf(info, plan.autoPay)
    return {
      membership: plan.membership,
      expiresAt,
      autoRenew,
      renewPeriod: renewPeriodOf(set(plan.yearly)),
    }
  }
  return FREE_SUBSCRIPTION
}

/**
 * The billing period of the renewal contract, from the plan's annual flag.
 *
 * `yearflag` (or `HugeYearFlag` for the super membership) is QQ's own "is this a
 * yearly plan" bit — the same `year` field the MSDK reference documents as
 * 「是否年费，(0否, 1是)」. It is the only reliable cycle signal in the payload.
 *
 * `purchaseMonth` is **not** used, and an earlier version of this function was
 * wrong to use it. That field is the month count *of one purchase*, not the
 * billing cycle: a real account reports `purchaseMonth: "3"` while holding 406
 * days of diamond time, because QQ lets listeners stack purchases until they
 * reach a year (「多次购买凑够12个月自动转为年费」). Reading it as a cycle
 * labelled a yearly subscriber 连续包季.
 *
 * QQ sells monthly and yearly contracts; there is no quarterly one, so a flag
 * that is absent or unset means monthly. That is the conservative reading for a
 * renewal notice: understating the interval prompts the listener to check,
 * while overstating it hides a charge.
 */
function renewPeriodOf(yearly: boolean): RenewalPeriod {
  return yearly ? 'year' : 'month'
}

/**
 * Rewrites a `SRFVipQuery_V2` block into the `vip_login_base` vocabulary.
 *
 * Flags *and* dates are translated, because both shapes name them differently.
 * The modern block is detected by a key only it has — `iVipFlag`, `iSuperVip` or
 * a top-level `HugeVip` — so a legacy payload is returned untouched.
 */
function normalizeVipBlock(info: Json): Json {
  const modern = 'iVipFlag' in info || 'iSuperVip' in info || 'HugeVip' in info
  if (!modern)
    return info
  const identity = asBlock(info.identity)
  return {
    ...info,
    // The diamond family: `svip` is the legacy name, `iSuperVip` the modern one;
    // `ieight`/`itwelve` are the multi-platform bundles sold on top of it. All
    // of them are the *diamond*, not the super membership.
    svip: pick(info.iSuperVip, info.svip),
    send: pick(info.superEndTime, info.send),
    identity: {
      ...identity,
      HugeVip: pick(info.HugeVip, identity.HugeVip),
      HugeVipEnd: pick(info.HugeVipEnd, identity.HugeVipEnd),
      vip: pick(info.iVipFlag, identity.vip),
      overdate: pick(info.sOverDateTime, identity.overdate),
      eight: pick(info.ieight, identity.eight),
      eightEnd: pick(info.eightEndTime, identity.eightEnd),
      twelve: pick(info.itwelve, identity.twelve),
      twelveEnd: pick(info.twelveEndTime, identity.twelveEnd),
      ExVip: pick(info.ExpVip, identity.ExVip),
      // The annual bits: the cycle of each plan, and the source of the only
      // reliable "which billing contract" answer this payload carries.
      yearflag: pick(info.iYearFlag, identity.yearflag),
      HugeYearFlag: pick(info.HugeYearFlag, identity.HugeYearFlag),
      HugeYearEnd: pick(info.HugeYearEnd, identity.HugeYearEnd),
    },
  }
}

/**
 * The renewal contract for one plan, from that plan's own flags.
 *
 * `null` when none of the plan's flags is present: "not disclosed" must not read
 * as "will lapse". `false` is only returned when a flag exists and is zero.
 */
function autoRenewOf(info: Json, keys: readonly string[]): boolean | null {
  for (const key of keys) {
    const raw = info[key]
    if (typeof raw === 'boolean')
      return raw
    const value = asNumber(raw)
    if (value !== null)
      return value > 0
  }
  return null
}

/**
 * `userinfo.expire` is the account-wide end timestamp in seconds, used only
 * when the flag's own date is absent: it describes the plan QQ considers
 * primary, which is the one the flags above just selected. A negative value is
 * QQ's "not applicable" (a real payload carries `-1`), so it reads as unknown.
 */
function fallbackExpiry(info: Json): number | null {
  const userinfo = asBlock(info.userinfo)
  const seconds = asNumber(userinfo.expire)
  if (seconds === null || seconds <= 0)
    return null
  return seconds < 1e11 ? seconds * 1000 : seconds
}

function firstDate(values: unknown[]): number | null {
  for (const value of values) {
    const parsed = parseVipDate(value)
    if (parsed !== null)
      return parsed
  }
  return null
}

/**
 * Parses one QQ end date.
 *
 * Accepted forms are `YYYY-MM-DD`, `YYYY-MM-DD HH:mm[:ss]` and `YYYY/MM/DD`
 * (wall clock in Beijing time, the zone QQ reports), plus an epoch timestamp in
 * seconds or milliseconds. A date with no time is valid through the end of that
 * day — QQ treats it that way, and losing the last day of a paid plan to a
 * midnight boundary is exactly the kind of bug a listener notices.
 *
 * Anything unparseable is `null`, i.e. "no end date reported" — never a
 * fabricated expiry.
 */
export function parseVipDate(value: unknown): number | null {
  const text = asString(value)?.trim()
  if (!text)
    return null

  if (/^\d+$/.test(text)) {
    const numeric = Number(text)
    if (!Number.isFinite(numeric) || numeric <= 0)
      return null
    return numeric < 1e11 ? numeric * 1000 : numeric
  }

  const match = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(text)
  if (!match)
    return null
  const [, year, month, day, hour, minute, second] = match
  const hasTime = hour !== undefined
  // UTC+8 by hand: the machine's own zone must not decide when a paid plan ends.
  const utc = Date.UTC(
    Number(year),
    Number(month) - 1,
    Number(day),
    hasTime ? Number(hour) : 23,
    hasTime ? Number(minute) : 59,
    hasTime ? Number(second ?? 0) : 59,
    hasTime ? 0 : 999,
  ) - 8 * 60 * 60 * 1000
  return Number.isFinite(utc) ? utc : null
}

/**
 * The block that carries the plan flags.
 *
 * `vip_login_base` answers with the flags at the top level; `SRFVipQuery_V2`
 * nests them under `infoMap` keyed by uin, and which key is the caller's own
 * account is not something this parser can know — so a single-entry map is
 * unwrapped, and a multi-entry one is left alone (it is a lookup of other
 * people's plans, not this account's).
 */
function vipBlock(payload: unknown): Json {
  const block = asBlock(payload)
  const infoMap = asBlock(block.infoMap)
  const keys = Object.keys(infoMap)
  if (keys.length === 1)
    return asBlock(infoMap[keys[0]!])
  return block
}

/** First value that is actually set, so an older spelling can still win. */
function pick(...values: unknown[]): unknown {
  for (const value of values) {
    if (value !== null && value !== undefined && value !== '')
      return value
  }
  return undefined
}

/** True when a flag is set (boolean, number, or numeric string). */
function set(value: unknown): boolean {
  if (value === true)
    return true
  if (value === false || value === null || value === undefined)
    return false
  const numeric = asNumber(value)
  return numeric !== null && numeric > 0
}

function asBlock(value: unknown): Json {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : {}
}

function flag(pay: Json, ...keys: string[]): number {
  for (const key of keys) {
    const value = asNumber(pay[key])
    if (value !== null)
      return value
  }
  return 0
}
