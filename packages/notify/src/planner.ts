/**
 * What a "now playing" notice is, before any platform sees it.
 *
 * Kept as plain data with no Electron, Node, or DOM imports: the decision of
 * *whether* to notify is the part worth testing, and it has to be testable
 * without a host process. The main process maps this onto whatever its
 * notification API accepts (a native banner, a toast, a libnotify call).
 */

/**
 * The playback states a notice depends on.
 *
 * Restated rather than imported from the player package: this package must not
 * pull in a module that expects a DOM. The list is the union of the two
 * vocabularies a host may publish — the engine's full status set, and the
 * narrower one the OS media bridge carries (`playing`/`paused`/`stopped`) — so a
 * caller can pass either without translating.
 */
export type NoticeStatus =
  | 'idle'
  | 'loading'
  | 'buffering'
  | 'playing'
  | 'paused'
  | 'stopped'
  | 'ended'
  | 'error'

/** The slice of a track a notice paints. */
export interface NoticeTrack {
  /** Stable id inside one provider, e.g. the QQ Music mid. */
  id: string
  /** Provider the song belongs to; optional because some hosts do not carry it. */
  provider?: string
  /** Song name, the notice's headline. */
  title: string
  /** Joined performer names, empty when unknown. */
  artist: string
  /** Album name, empty when unknown. */
  album: string
  /** Absolute `https:` cover, null when there is nothing a system surface can fetch. */
  artwork: string | null
}

export interface NowPlayingNotice {
  /**
   * Identity of the song this notice is about.
   *
   * `<provider>:<id>` when the host reports a provider, the bare id otherwise.
   * Two platforms can issue the same numeric id, so the qualified form is what
   * the planner compares against — an unqualified key would read a platform
   * switch as "the same song still playing".
   */
  key: string
  title: string
  /** Empty when the track has no credited performer; the host supplies its own copy. */
  artist: string
  /** Empty when unknown. A platform with a subtitle line shows it there. */
  album: string
  /** Null when the provider has no cover worth showing. */
  artwork: string | null
}

/** One playback snapshot, as a host publishes it. */
export interface NowPlayingInput {
  status: NoticeStatus
  /** Null while the queue is empty. */
  track: NoticeTrack | null
}

export interface NoticePlanner {
  /**
   * Feeds one snapshot and answers the notice to post, or null.
   *
   * Call this for every snapshot — including the playhead-only ones — and act
   * only on a non-null answer. The planner is what keeps a track from being
   * announced twice.
   */
  observe: (input: NowPlayingInput) => NowPlayingNotice | null
  /** The notice last posted, or null. Lets a surface repaint without asking again. */
  current: () => NowPlayingNotice | null
  /**
   * Forgets the announcement but not the song.
   *
   * For a host that knows playback was restarted on purpose — replaying the
   * same song is a new listen, even though the id did not move.
   */
  reset: () => void
}

/** Trims a cover down to something a system surface can fetch on its own. */
function coverArt(value: unknown): string | null {
  if (typeof value !== 'string')
    return null
  const trimmed = value.trim()
  const absolute = trimmed.startsWith('//') ? `https:${trimmed}` : trimmed
  if (!/^https?:\/\//i.test(absolute))
    return null
  // Both macOS and Windows refuse insecure artwork, and a mixed-content cover
  // is a worse outcome than no cover at all.
  return absolute.replace(/^http:\/\//i, 'https://')
}

function keyOf(track: NoticeTrack): string {
  return track.provider ? `${track.provider}:${track.id}` : track.id
}

/**
 * The notice a single snapshot describes, ignoring what was announced before.
 *
 * Stateless on purpose: this is the "what would the banner say" half, and the
 * dedupe ("has it already been said?") belongs to {@link createNoticePlanner}.
 * Returning null means this snapshot is not a moment to announce at all — the
 * queue is empty, or the song is not audible yet.
 *
 * Only `playing` announces. `loading` fires before a single byte has been
 * decoded, so a banner there would announce a track that may still fail;
 * `buffering` is a stall on a song that was already announced; `paused`,
 * `ended`, and `error` are not new songs either.
 */
export function noticeFor(input: NowPlayingInput): NowPlayingNotice | null {
  const track = input.track
  if (!track || !track.id || track.title.trim() === '')
    return null
  if (input.status !== 'playing')
    return null
  return {
    key: keyOf(track),
    title: track.title.trim(),
    artist: (track.artist ?? '').trim(),
    album: (track.album ?? '').trim(),
    artwork: coverArt(track.artwork),
  }
}

/**
 * Decides which playback changes deserve a notification.
 *
 * The rule is deliberately narrow — "a *different* song just became audible" —
 * because everything else that moves during playback would turn the desktop
 * into a stream of banners:
 *
 * - **Same id never announces twice.** A pause and resume, a quality change, a
 *   retry, a seek, and the four-times-a-second playhead updates all republish
 *   the same track; none of them is news.
 * - **A cleared queue forgets.** Pressing stop and then replaying the same song
 *   is a fresh listen, and should announce like one.
 *
 * Manual picks and auto-advance both reach this through the same snapshot, so
 * neither needs its own path: what makes a song news is that it started, not
 * who asked for it.
 */
export function createNoticePlanner(): NoticePlanner {
  /** Key of the song last announced, null when nothing is up. */
  let announced: string | null = null
  let last: NowPlayingNotice | null = null

  return {
    observe(input) {
      const track = input.track
      // A queue that emptied, a playthrough that finished, or a track playback
      // gave up on all end the current listen: whatever plays next is news, even
      // when it is the same song. A pause deliberately does not, because a
      // pause-then-resume is one listen.
      if (!track || !track.id || track.title.trim() === '' || endsTheListen(input.status)) {
        announced = null
        last = null
        return null
      }
      const notice = noticeFor(input)
      if (!notice || notice.key === announced)
        return null
      announced = notice.key
      last = notice
      return notice
    },
    current() {
      return last
    },
    reset() {
      announced = null
      last = null
    },
  }
}

/**
 * Whether a status ends the current listen rather than continuing it.
 *
 * `paused` is the interesting one: the song is still up and resuming it is the
 * same listen, so it must not clear the record and cause a second banner.
 */
function endsTheListen(status: NoticeStatus): boolean {
  return status === 'idle' || status === 'stopped' || status === 'ended' || status === 'error'
}
