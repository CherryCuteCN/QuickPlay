/**
 * The capsule's quality controls: the button label, the sheet's own state, and
 * the two ways a level is chosen.
 *
 * The rules that make this honest all live here, because they are easy to lose a
 * component at a time:
 *
 * - The request in force is the *track's*, not the shared preference. A level
 *   picked from the sheet belongs to that song, so painting the global choice
 *   would claim the next one was capped for it.
 * - "Follow the platform" is a choice, not a reset. It is what makes a song
 *   without a master play at its own ceiling instead of reporting a downgrade
 *   nobody can act on.
 * - A stream is described by what *arrived*. The badge only warns when the
 *   account was the reason.
 */

import type { QualityOffer, QualityRequest } from '@quickplay/providers'
import type { PlayerCapsuleSession } from '~/composables/usePlayerCapsule'
import { isActionableShortfall, shortfallNoteKey, sortTiers } from '~/utils/quality'

export function useQualitySheet(session: PlayerCapsuleSession) {
  const { t } = useI18n()

  /** Every tier this track has, best first, each with its plan and lock state. */
  const sheetTiers = computed<QualityOffer[]>(() => sortTiers(session.tiers.value))

  /** The request in force for the current track. Deliberately not the preference:
   *  a level picked here applies to that song only, so reading the shared value
   *  would paint a global choice over a per-track decision. */
  const selectedRequest = computed<QualityRequest>(() => session.request.value)

  /**
   * The label the quality button carries.
   *
   * What arrived wins once anything has resolved. Before that, `auto` reads as
   * "follow the platform" rather than as an arbitrary rung — naming a level the
   * listener never picked would be a claim about a stream we do not have yet.
   */
  const currentLabel = computed(() => {
    const badge = session.qualityBadge.value
    if (badge)
      return badge.label
    if (selectedRequest.value === 'auto')
      return t('player.quality.auto')
    return t(`player.quality.levels.${selectedRequest.value}`)
  })

  /** Whether the badge should read as a warning: only a plan shortfall is one.
   *  A catalogue gap is the normal case across most of a library, and amber-
   *  flagging it trains the listener to ignore the warning they can act on. */
  const badgeDegraded = computed(() => isActionableShortfall(session.state.value.quality?.shortfall))

  /** True when the sheet is following the platform rather than a fixed rung. */
  const followingPlatform = computed(() => selectedRequest.value === 'auto')

  /** The note under the tier list, or null when the stream arrived as asked. */
  const shortfallText = computed(() => {
    const live = session.state.value.quality
    if (session.provider.value === 'netease' && live?.requested === 'master' && live.delivered !== 'master')
      return t('player.quality.shortfall.masterUnavailable', { delivered: t(`player.quality.levels.${live.delivered}`) })
    const key = shortfallNoteKey(live?.shortfall)
    if (!key || !live)
      return null
    return t(key, {
      requested: t(`player.quality.levels.${live.target}`),
      delivered: t(`player.quality.levels.${live.delivered}`),
    })
  })

  /**
   * Applies a tier to the track that is playing.
   *
   * This is a statement about *this* song, so it goes through the engine's
   * track-scoped override rather than the shared preference — picking "SQ 无损"
   * here used to lock every later track to a master most of them do not have.
   */
  async function pick(entry: QualityOffer): Promise<void> {
    if (!entry.reachable)
      return
    await session.setQuality(entry.quality)
  }

  /** Hands the current track back to the platform's own ceiling. */
  async function followPlatform(): Promise<void> {
    await session.setQuality('auto')
  }

  return {
    sheetTiers,
    currentLabel,
    badgeDegraded,
    followingPlatform,
    shortfallText,
    pick,
    followPlatform,
  }
}
