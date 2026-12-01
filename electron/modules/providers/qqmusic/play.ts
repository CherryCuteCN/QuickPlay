/**
 * QQ Music playback resolution for the host.
 *
 * The renderer cannot call QQ itself: the page CSP only permits the app scheme,
 * and the vkey endpoint sends no CORS headers. It also must never hold the
 * credential. So the main process resolves the signed stream url (plus the cover
 * the OS media panel needs) and hands back only that.
 *
 * Quality is resolved through the shared ladder in `@quickplay/providers`: one
 * vkey probe reports, per tier, whether the track has that master and whether
 * this account may stream it — together with the plan each tier costs. That menu
 * is what the capsule renders, so a locked row can say "VIP" instead of failing
 * silently.
 *
 * Urls expire, so this resolves again before every retry — it is never cached.
 */

import {
  audioQualities,
  autoOffer,
  compareAudioQuality,
  DEFAULT_QUALITY_REQUEST,
  normalizeAudioQuality,
  planAudioQuality,
  qualityShortfall,
  QQMusicClient,
  mergeDeclaredSizes,
  qualityOffers,
  reachableOffers,
  type AudioQuality,
  type Membership,
  type QualityRequest,
  type QQMusicPlayOption,
  type QualityOffer,
} from '@quickplay/providers'
import type { QQMusicHighlight, QQMusicLyricSheet, QQMusicPlayback, QQMusicQualityMenu, QualityTierInfo } from './contract.js'
import { savedCredential } from './store.js'

let music: QQMusicClient | null = null

function client(): QQMusicClient {
  if (!music) {
    music = new QQMusicClient({ credential: savedCredential() })
    return music
  }
  // Sign-in state lives on disk and can change while the app runs.
  music.setCredential(savedCredential())
  return music
}

/** QQ serves album covers from a fixed CDN pattern keyed by album mid. */
function albumCover(mid: string | undefined): string | null {
  if (!mid || !/^[0-9A-Za-z]+$/.test(mid))
    return null
  return `https://y.gtimg.cn/music/photo_new/T002R300x300M000${mid}.jpg`
}

/** Strips the provider layer's extra fields to the shape the preload may send. */
function tierInfos(offers: readonly QualityOffer[]): QualityTierInfo[] {
  return offers
    .slice()
    .sort((left, right) => compareAudioQuality(right.quality, left.quality))
    .map(offer => ({
      id: offer.id,
      quality: offer.quality,
      label: offer.label,
      bitrateKbps: offer.bitrateKbps,
      format: offer.format,
      sampleRateHz: offer.sampleRateHz ?? null,
      bitDepth: offer.bitDepth ?? null,
      membership: offer.membership,
      available: offer.available,
      reachable: offer.reachable,
      declaredBytes: offer.declaredBytes ?? null,
    }))
}

/** One probe: the platform's tiers for a song, plus the signed urls it handed out. */
interface Probe {
  offers: QualityOffer[]
  options: QQMusicPlayOption[]
  /** Plan required to play the track at all. */
  membership: Membership
  /** Plan the signed-in account holds; the badge for a refused tier names it. */
  accountMembership: Membership
  artwork: string | null
}

/**
 * Fetches everything one song's quality menu needs in one pass.
 *
 * The three inputs are independent — the song detail supplies the master sizes
 * and the album cover, the user info supplies the plan, the vkey probe supplies
 * what really streams — so they run together instead of in sequence.
 */
async function probe(songId: string): Promise<Probe | null> {
  if (!/^[0-9A-Za-z]+$/.test(songId))
    return null
  const api = client()
  const [song, membership, file] = await Promise.all([
    api.getSongInfo(songId).catch(() => null),
    api.getMembership(),
    api.getTrackFile(songId).catch(() => null),
  ])
  const options = await api.getPlayOptions(songId, song?.mediaMid ?? file?.mediaMid ?? undefined).catch(() => [])
  return {
    // The file table reports the modern-quality slots song detail omits, so its
    // sizes win where the two disagree.
    offers: qualityOffers(options, mergeDeclaredSizes(song?.sizes, file?.sizes)),
    options,
    membership: song?.membership ?? 'free',
    accountMembership: membership,
    artwork: albumCover(song?.album?.mid),
  }
}

/**
 * Probes one song and reports its whole quality menu.
 *
 * This is the "pull the platform's qualities" call: the platform's own tier
 * names, the file each tier delivers, and the plan it costs — plus which of them
 * this track and this account can actually use.
 */
export async function resolveQualities(songId: string): Promise<QQMusicQualityMenu | null> {
  const probed = await probe(songId)
  if (!probed)
    return null
  return {
    songId,
    tiers: tierInfos(probed.offers),
    membership: probed.membership,
    accountMembership: probed.accountMembership,
    best: reachableOffers(probed.offers)[0]?.quality ?? null,
  }
}

/**
 * Resolves a stream for `songId` at `quality`.
 *
 * The plan walks from the requested rung outward, so the result is always
 * playable when the song is playable at all, and `delivered` says which rung
 * that was. `auto` asks for the track's own best stereo tier, which is why a
 * catalogue without masters plays at its ceiling without reporting a downgrade.
 */
export async function resolvePlayback(
  songId: string,
  quality: QualityRequest = DEFAULT_QUALITY_REQUEST,
): Promise<QQMusicPlayback | null> {
  if (!/^[0-9A-Za-z]+$/.test(songId))
    return null
  const requested: QualityRequest = isKnownRequest(quality) ? quality : DEFAULT_QUALITY_REQUEST
  const probed = await probe(songId)
  if (!probed)
    return null

  const reachable = reachableOffers(probed.offers)
  const playable = new Set(reachable.map(offer => offer.quality))
  if (playable.size === 0)
    return null

  // `auto` targets this track's ceiling; an explicit pick is taken at its word
  // and reported honestly if it could not be met.
  const target: AudioQuality = requested === 'auto'
    ? (autoOffer(probed.offers)?.quality ?? reachable[0]!.quality)
    : requested

  // Best first, which is how the snapshot badge and a settings screen read it.
  const available = audioQualities.filter(rung => playable.has(rung)).reverse()
  const attempts = planAudioQuality(target, [...playable])

  for (const rung of attempts) {
    // Each rung now maps onto exactly one native tier (SQ, Hi-Res, the master
    // and the spatial mix are separate rungs), so the offer's own id is the
    // filename to play — no second lookup that could disagree.
    const offer = reachable.find(entry => entry.quality === rung)
    if (!offer)
      continue
    const option = probed.options.find(entry => entry.quality === offer.id)
    if (!option?.url)
      continue
    return {
      url: option.url,
      requested,
      target,
      delivered: rung,
      shortfall: qualityShortfall(target, rung, probed.offers),
      deliveredTierId: offer.id,
      bitrateKbps: offer.bitrateKbps,
      format: offer.format,
      sampleRateHz: offer.sampleRateHz ?? null,
      bitDepth: offer.bitDepth ?? null,
      available,
      tiers: tierInfos(probed.offers),
      artwork: probed.artwork,
    }
  }
  return null
}

/** Accepts a canonical rung or `auto`; anything else falls back to the default. */
function isKnownRequest(value: unknown): value is QualityRequest {
  return value === 'auto' || normalizeAudioQuality(value) !== null
}

/** Levels a song is known to reach, for a settings screen that wants to offer only those. */
export async function availableQualities(songId: string): Promise<AudioQuality[]> {
  const menu = await resolveQualities(songId)
  return menu?.tiers.filter(tier => tier.reachable).map(tier => tier.quality) ?? []
}

/**
 * The timed lyric sheet for one track, for the floating lyrics overlay.
 *
 * Empty `lines` is a real answer — an instrumental, or a song the platform
 * ships without words — and is distinct from null, which is a failed lookup.
 * The overlay plans the animation itself; this only crosses the process
 * boundary with the lines the provider already aligned.
 */
export async function resolveLyric(songId: string): Promise<QQMusicLyricSheet | null> {
  if (!/^[0-9A-Za-z]+$/.test(songId))
    return null
  const lyric = await client().getLyric(songId).catch(() => null)
  if (!lyric)
    return null
  const lines = lyric.lines.flatMap((line) => {
    if (!Number.isFinite(line.time) || line.time < 0)
      return []
    const text = line.text.trim()
    const translation = line.translation?.trim() || null
    if (!text && !translation)
      return []
    return [{
      time: line.time,
      text,
      translation,
      end: line.end,
      // Only timings the sheet actually made are passed on: a word with no
      // duration still tells the view when to light it, which is more than a
      // line start ever could.
      words: line.words.map(word => ({ text: word.text, start: word.start, end: word.end })),
    }]
  })
  return { songId, wordTimed: lyric.wordTimed, lines }
}

/**
 * Where the chorus starts on one track, for the capsule's seek bar.
 *
 * The provider already answers this with its priority chain — QQ's own position
 * first, its timed lyric track second — so this only validates the id and
 * flattens the answer into the preload-safe shape. Null means "this track has no
 * hook point", which the bar draws as no marker.
 */
export async function resolveHighlight(songId: string): Promise<QQMusicHighlight | null> {
  if (!/^[0-9A-Za-z]+$/.test(songId))
    return null
  const answer = await client().getHighlight(songId).catch(() => null)
  const point = answer?.highlight
  if (!point)
    return null
  return {
    songId,
    // A marker at a negative time would draw outside the bar; clamping is the
    // only correction a single position needs.
    at: Math.max(0, point.at),
    source: point.source,
  }
}
