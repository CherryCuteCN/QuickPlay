/**
 * Following the platform over a catalogue that mostly has no masters.
 *
 * This is the case that made the quality badge useless: most songs have no tape
 * master, so a fixed "master" preference turned every one of them into a yellow
 * warning about a downgrade the listener could not fix. `auto` asks for the
 * track's own ceiling instead, and an explicit pick reports *why* it fell short
 * — the plan, the library, or a different mix.
 *
 * The client is real; only `fetch` is stubbed, dispatching on the musicu module
 * name so the whole resolve path (song detail, file table, then the vkey probe)
 * runs end to end.
 */

import { describe, expect, it } from 'vitest'
import { QQMusicClient } from '../../../packages/providers/src/qqmusic/client'
import { createQQMusicSource } from '../../../packages/providers/src/qqmusic/source'

const SONG_DETAIL = 'music.pf_song_detail_svr'
const TRACK_FILE = 'music.trackInfo.UniformRuleCtrl'
const VKEY_CLIENT = 'music.vkey.GetVkey'

/** One purl per requested filename, or empty when the tier is not reachable. */
function purlFor(filename: string, reachable: ReadonlySet<string>): string {
  return reachable.has(filename.slice(0, 4)) ? filename : ''
}

/**
 * A stub that answers every endpoint a resolve touches.
 *
 * `file` is the song's file table — the half that says what the *master* carries,
 * which is what separates "this song has no master" from "your plan cannot
 * stream it".
 */
function source(
  reachable: ReadonlySet<string>,
  file: Record<string, unknown> = {},
) {
  const fetchImpl = (async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as { req_0: { module: string, param: Record<string, unknown> } }
    const call = body.req_0

    if (call.module === SONG_DETAIL) {
      return new Response(JSON.stringify({
        req_0: {
          code: 0,
          data: {
            track_info: {
              mid: 'songmid',
              name: 'Track',
              file: { media_mid: 'mediamid', ...file },
              singer: [{ mid: 's1', name: 'Singer' }],
            },
          },
        },
      }), { status: 200 })
    }

    if (call.module === TRACK_FILE) {
      return new Response(JSON.stringify({
        req_0: {
          code: 0,
          data: { tracks: [{ file: { media_mid: 'mediamid', ...file } }] },
        },
      }), { status: 200 })
    }

    if (call.module === VKEY_CLIENT) {
      const filenames = call.param.filename as string[]
      return new Response(JSON.stringify({
        req_0: {
          code: 0,
          data: {
            sip: ['http://ws.stream.qqmusic.qq.com/'],
            midurlinfo: filenames.map(filename => ({ filename, purl: purlFor(filename, reachable) })),
          },
        },
      }), { status: 200 })
    }

    return new Response(JSON.stringify({ req_0: { code: -1, message: 'unexpected module' } }), { status: 200 })
  }) as unknown as typeof fetch

  return createQQMusicSource(new QQMusicClient({ fetchImpl }))
}

describe('following the platform', () => {
  it('plays a catalogue ceiling of Hi-Res without reporting a downgrade', async () => {
    // The song has Hi-Res and SQ but no tape master, and the account can stream
    // everything it has. The probe even signs the master tier for such an
    // account — vkey answers entitlement, not the file table — so this must
    // still land on Hi-Res: the declared size of 0 is the platform saying the
    // master carries no such file, and starting playback on it anyway is what
    // cost the opening seconds of the track while the ladder walked down.
    const play = source(new Set(['AI00', 'Q000', 'RS01', 'F000', 'M800', 'M500', 'C400']), {
      size_hires: 60_000_000,
      size_flac: 30_000_000,
      // size_new[0] (the tape master) is explicitly 0: this master has none.
      size_new: [0, 50_000_000],
    }).play

    const result = await play('songmid', 'auto')

    expect(result?.quality).toBe('auto')
    expect(result?.target).toBe('hires')
    expect(result?.delivered).toBe('hires')
    expect(result?.deliveredTierId).toBe('hires')
    expect(result?.shortfall).toBeNull()
  })

  it('takes the tape master when the file table reports one', async () => {
    // The same full account on a track that really does have a master: the
    // ceiling is the master, and nothing is given up to reach it.
    const play = source(new Set(['AI00', 'RS01', 'F000', 'M800', 'M500', 'C400']), {
      size_hires: 60_000_000,
      size_flac: 30_000_000,
      size_new: [90_000_000],
    }).play

    const result = await play('songmid', 'auto')

    expect(result?.target).toBe('master')
    expect(result?.delivered).toBe('master')
  })

  it('lands on the best tier a masterless song has', async () => {
    // The ordinary case: no master, no Hi-Res, no SQ — only 320 and below. The
    // account is a super member, so nothing is being withheld by the plan.
    const play = source(new Set(['M800', 'M500', 'C400']), {
      size_128mp3: 4_000_000,
      size_320mp3: 10_000_000,
    }).play

    const result = await play('songmid', 'auto')

    expect(result?.quality).toBe('auto')
    expect(result?.delivered).toBe('high')
    expect(result?.shortfall).toBeNull()
  })

  it('never reports an auto request as degraded, whatever the ceiling is', async () => {
    const play = source(new Set(['C400'])).play
    const result = await play('songmid', 'auto')

    expect(result?.delivered).toBe('low')
    expect(result?.shortfall).toBeNull()
  })
})

describe('an explicit pick', () => {
  it('blames the plan when the master exists but the account cannot stream it', async () => {
    // A green-diamond account on a song that has a tape master: the row is
    // locked, and this is the one shortfall worth a warning.
    const play = source(new Set(['F000', 'M800', 'M500', 'C400']), {
      size_new: [90_000_000, 50_000_000],
      size_hires: 60_000_000,
    }).play

    const result = await play('songmid', 'master')

    expect(result?.delivered).toBe('lossless')
    expect(result?.shortfall).toBe('account')
  })

  it('blames the library when the platform reported no such master', async () => {
    // `size_new[0] === 0` is the platform saying this master has no tape master.
    // Nothing is being withheld, so there is nothing to warn about.
    const play = source(new Set(['F000', 'M800', 'M500', 'C400']), {
      size_new: [0, 50_000_000],
      size_flac: 30_000_000,
    }).play

    const result = await play('songmid', 'master')

    expect(result?.delivered).toBe('lossless')
    expect(result?.shortfall).toBe('library')
  })

  it('does not claim a library gap when the platform never reported sizes', async () => {
    // A missing file table leaves every size unknown. Claiming "this song has no
    // master" on silence is the misleading answer this exists to prevent, and a
    // provider that does not know the account's plan must not guess either.
    const play = source(new Set(['F000', 'M800', 'M500', 'C400'])).play
    const result = await play('songmid', 'master')

    expect(result?.delivered).toBe('lossless')
    expect(result?.shortfall).toBeNull()
  })


  it('prefers 320 stereo over a spatial render when walking down', async () => {
    // A track whose only high-fidelity option is a surround mix must not switch
    // the listener into surround to honour a master request.
    const play = source(new Set(['Q000', 'M800', 'M500', 'C400']), {
      size_new: [0, 50_000_000, 40_000_000],
    }).play

    const result = await play('songmid', 'master')

    expect(result?.delivered).toBe('high')
    expect(result?.deliveredTierId).toBe('320')
  })
})

describe('the tier menu', () => {
  it('keeps a declared size of zero apart from an unreported one', async () => {
    // Three states, not two: a number, `0` ("no such file"), and `null`
    // ("nobody told us"). Collapsing them is what let a picker claim a song had
    // no lossless version when the platform had simply not answered.
    const play = source(new Set(['M500']), {
      size_flac: 0,
      // No size_hires at all.
    }).play

    const result = await play('songmid', 'standard')
    const flac = result?.tiers.find(tier => tier.id === 'flac')
    const hires = result?.tiers.find(tier => tier.id === 'hires')

    expect(flac?.declaredBytes).toBe(0)
    expect(flac?.available).toBe(false)
    expect(hires?.declaredBytes).toBeNull()
  })
})
