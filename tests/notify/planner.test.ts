/**
 * When a now-playing banner is allowed to appear.
 *
 * The player publishes a snapshot four times a second while a song plays, and
 * every one of those reaches the main process. What matters here is that only
 * the first snapshot of a *new, audible* song produces a banner: everything else
 * (a playhead tick, a pause and resume, a quality change, a stall) is the same
 * song still playing and must stay silent.
 */

import { describe, expect, it } from 'vitest'
import { createNoticePlanner, noticeFor, type NoticeTrack } from '../../packages/notify/src/planner'

const track: NoticeTrack = {
  id: '0039MnYb0qxYhV',
  title: '晴天',
  artist: '周杰伦',
  album: '叶惠美',
  artwork: 'https://y.gtimg.cn/music/photo_new/T002R300x300M000001.jpg',
}

function observe(status: Parameters<typeof noticeFor>[0]['status'], next: NoticeTrack | null = track) {
  return { status, track: next }
}

describe('notice for one snapshot', () => {
  it('describes a playing track', () => {
    expect(noticeFor(observe('playing'))).toEqual({
      key: '0039MnYb0qxYhV',
      title: '晴天',
      artist: '周杰伦',
      album: '叶惠美',
      artwork: 'https://y.gtimg.cn/music/photo_new/T002R300x300M000001.jpg',
    })
  })

  it('stays silent while the stream is still resolving', () => {
    // `loading` fires before a byte is decoded, so a track that fails to start
    // must never have been announced.
    expect(noticeFor(observe('loading'))).toBeNull()
    expect(noticeFor(observe('idle'))).toBeNull()
    expect(noticeFor(observe('error'))).toBeNull()
  })

  it('stays silent on a stall in the middle of a song', () => {
    // The song was already announced; `buffering` is the same track waiting on
    // bytes, not a new one.
    expect(noticeFor(observe('buffering'))).toBeNull()
    expect(noticeFor(observe('paused'))).toBeNull()
    expect(noticeFor(observe('ended'))).toBeNull()
  })

  it('stays silent with an empty queue', () => {
    expect(noticeFor(observe('playing', null))).toBeNull()
  })

  it('refuses a track with no name', () => {
    expect(noticeFor(observe('playing', { ...track, title: '   ' }))).toBeNull()
  })

  it('keeps the provider in the identity, so two platforms cannot collide', () => {
    // A mid is unique only per platform; the bare id is not an identity.
    const qq = noticeFor(observe('playing', { ...track, provider: 'qqmusic' }))
    const other = noticeFor(observe('playing', { ...track, provider: 'netease' }))
    expect(qq!.key).toBe('qqmusic:0039MnYb0qxYhV')
    expect(other!.key).toBe('netease:0039MnYb0qxYhV')
  })

  it('upgrades a protocol-relative cover and refuses a cover a panel cannot fetch', () => {
    expect(noticeFor(observe('playing', { ...track, artwork: '//y.gtimg.cn/x.jpg' }))!.artwork)
      .toBe('https://y.gtimg.cn/x.jpg')
    expect(noticeFor(observe('playing', { ...track, artwork: 'http://y.gtimg.cn/x.jpg' }))!.artwork)
      .toBe('https://y.gtimg.cn/x.jpg')
    expect(noticeFor(observe('playing', { ...track, artwork: 'blob:xyz' }))!.artwork).toBeNull()
    expect(noticeFor(observe('playing', { ...track, artwork: null }))!.artwork).toBeNull()
  })
})

describe('notice planner', () => {
  it('announces a song once, not once per playhead tick', () => {
    const planner = createNoticePlanner()
    expect(planner.observe(observe('playing'))?.title).toBe('晴天')
    for (let tick = 0; tick < 20; tick += 1)
      expect(planner.observe(observe('playing'))).toBeNull()
  })

  it('announces the next song once the queue moves on', () => {
    const planner = createNoticePlanner()
    planner.observe(observe('playing'))
    const next = { ...track, id: 'other', title: '稻香' }
    expect(planner.observe(observe('playing', next))?.title).toBe('稻香')
  })

  it('does not re-announce after the same song is paused and resumed', () => {
    // A pause is the same listen: resuming must not put a second banner up.
    const planner = createNoticePlanner()
    planner.observe(observe('playing'))
    expect(planner.observe(observe('paused'))).toBeNull()
    expect(planner.observe(observe('playing'))).toBeNull()
  })

  it('announces a song again after the playthrough finished', () => {
    // The host narrows `ended` to `stopped`, and the track stays up: replaying
    // it is a fresh listen, not a duplicate.
    const planner = createNoticePlanner()
    planner.observe(observe('playing'))
    expect(planner.observe(observe('stopped'))).toBeNull()
    expect(planner.observe(observe('playing'))?.title).toBe('晴天')
  })

  it('announces a song again after the queue was cleared', () => {
    // Stop, then play the same song: that is a fresh listen, not a duplicate.
    const planner = createNoticePlanner()
    planner.observe(observe('playing'))
    expect(planner.observe(observe('idle', null))).toBeNull()
    expect(planner.observe(observe('playing'))?.title).toBe('晴天')
  })

  it('announces again after a track failed outright', () => {
    const planner = createNoticePlanner()
    planner.observe(observe('playing'))
    expect(planner.observe(observe('error'))).toBeNull()
    expect(planner.observe(observe('playing'))?.title).toBe('晴天')
  })

  it('does not re-announce when the same song reloads at another level', () => {
    // A quality change republishes the same track through `loading` and back to
    // `playing`; nothing about that is news.
    const planner = createNoticePlanner()
    planner.observe(observe('playing'))
    expect(planner.observe(observe('loading'))).toBeNull()
    expect(planner.observe(observe('playing'))).toBeNull()
  })

  it('announces a song again after the queue was cleared', () => {
    // Stop, then play the same song: that is a fresh listen, not a duplicate.
    const planner = createNoticePlanner()
    planner.observe(observe('playing'))
    expect(planner.observe(observe('idle', null))).toBeNull()
    expect(planner.observe(observe('playing'))?.title).toBe('晴天')
  })

  it('treats a song with no provider as its own identity', () => {
    // The tray-facing snapshot carries no provider, so the id is the key and a
    // platform switch cannot look like the same song.
    const planner = createNoticePlanner()
    planner.observe(observe('playing', { ...track, provider: 'qqmusic' }))
    // An unqualified id is a different key, so it announces: the two snapshots
    // describe different sources even when the ids happen to match.
    expect(planner.observe(observe('playing'))?.key).toBe('0039MnYb0qxYhV')
  })

  it('reports the announcement it last posted', () => {
    const planner = createNoticePlanner()
    expect(planner.current()).toBeNull()
    planner.observe(observe('playing'))
    expect(planner.current()?.title).toBe('晴天')
  })

  it('forgets on demand, for a host that knows playback restarted', () => {
    const planner = createNoticePlanner()
    planner.observe(observe('playing'))
    planner.reset()
    expect(planner.observe(observe('playing'))?.title).toBe('晴天')
  })
})
