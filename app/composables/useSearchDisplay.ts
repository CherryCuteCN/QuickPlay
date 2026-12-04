/**
 * How a search hit reads on screen.
 *
 * Pure display decisions only — no requests, no state. The palette, its rail, and
 * its rows all format the same fields, so the rules live here instead of being
 * repeated per component: a plan badge must name the level, a cover gets exactly
 * one alternate CDN to try, and counts follow the UI locale.
 */

import { isProviderId } from '@quickplay/providers/registry'
import type { SearchHit, SearchKind } from '#shared/search'
import { searchKindTabs } from '~/utils/search-icons'

export function useSearchDisplay() {
  const { t, te, locale } = useI18n()

  function formatCount(value: number, notation: 'standard' | 'compact'): string {
    return new Intl.NumberFormat(locale.value, {
      notation,
      maximumFractionDigits: notation === 'compact' ? 1 : 0,
    }).format(value)
  }

  function formatDuration(seconds: number): string {
    if (!Number.isFinite(seconds) || seconds < 0)
      return ''
    const whole = Math.round(seconds)
    const minutes = Math.floor(whole / 60)
    const rest = whole % 60
    return `${minutes}:${rest.toString().padStart(2, '0')}`
  }

  function kindLabel(id: SearchKind): string {
    switch (id) {
      case 'song':
        return t('search.kinds.song')
      case 'artist':
        return t('search.kinds.artist')
      case 'playlist':
        return t('search.kinds.playlist')
    }
  }

  function coverIcon(hit: SearchHit): string {
    return searchKindTabs.find(tab => tab.id === hit.kind)?.icon ?? 'i-lucide-music'
  }

  function coverClass(hit: SearchHit): string {
    return hit.kind === 'artist' ? 'is-round' : ''
  }

  function meta(hit: SearchHit): string | null {
    const parts: string[] = []
    if (hit.subtitle)
      parts.push(hit.subtitle)
    if (hit.kind === 'artist') {
      if (hit.songCount !== null)
        parts.push(t('search.counts.songs', { count: formatCount(hit.songCount, 'standard') }))
      if (hit.albumCount !== null)
        parts.push(t('search.counts.albums', { count: formatCount(hit.albumCount, 'standard') }))
    }
    else if (hit.kind === 'playlist' && hit.songCount !== null) {
      parts.push(t('search.counts.songs', { count: formatCount(hit.songCount, 'standard') }))
    }
    return parts.length > 0 ? parts.join(' · ') : null
  }

  function trailing(hit: SearchHit): string | null {
    if (hit.kind === 'song' && hit.duration !== null)
      return formatDuration(hit.duration)
    if (hit.kind === 'playlist' && hit.playCount !== null)
      return t('search.counts.plays', { count: formatCount(hit.playCount, 'compact') })
    return null
  }

  /**
   * Plan badge text for a song row.
   *
   * The level is named, not just flagged: a track only a super member can play
   * must not read the same as one a green diamond already covers, because that
   * difference is the whole reason a listener would subscribe.
   */
  function membershipBadge(level: NonNullable<SearchHit['membership']>, provider: SearchHit['provider']): string {
    if (level === 'free')
      return t('search.membership')
    if (!isProviderId(provider))
      return t(`search.memberships.${level}`)
    const searchKey = `musicProviders.${provider}.searchPlans.${level}`
    return t(te(searchKey) ? searchKey : `musicProviders.${provider}.plans.${level}`)
  }

  /**
   * The cover to paint on attempt `0` (original) or `1` (alternate CDN).
   *
   * QQ serves covers from `y.gtimg.cn`, which some networks block even when
   * `y.qq.com` answers, so a failure gets exactly one second chance.
   */
  function coverSrc(cover: string | null, attempt: number): string | undefined {
    if (!cover)
      return undefined
    if (attempt <= 0)
      return cover
    if (attempt > 1)
      return undefined
    const alternate = cover.replace('://y.gtimg.cn/', '://y.qq.com/')
    return alternate === cover ? undefined : alternate
  }

  return {
    formatCount,
    formatDuration,
    kindLabel,
    coverIcon,
    coverClass,
    meta,
    trailing,
    membershipBadge,
    coverSrc,
  }
}
