import { hasWordTimings, lrcReader, readSheet, READER_RANK, usableLines, type LyricSheet, type SheetLine, type SheetReader } from '../../packages/providers/src/music/lyric'
import { NETEASE } from './catalog'
import { record, type NeteaseRequest, type Payload } from './http'

const yrcReader: SheetReader = {
  format: 'yrc',
  rank: READER_RANK.word,
  read(body) {
    const lines: SheetLine[] = []
    for (const line of body.split(/\r?\n/)) {
      const header = /^\[(\d+),(\d+)\]/.exec(line)
      if (!header)
        continue
      const content = line.slice(header[0].length)
      const timings = [...content.matchAll(/\((\d+),(\d+),\d+\)/g)]
      const words = timings.flatMap((timing, index) => {
        const start = Number(timing[1]) / 1000
        const end = start + Number(timing[2]) / 1000
        const text = content.slice(timing.index + timing[0].length, timings[index + 1]?.index)
        return text && Number.isFinite(end) ? [{ start, end, text }] : []
      })
      const start = Number(header[1]) / 1000
      const end = start + Number(header[2]) / 1000
      const text = words.map(word => word.text).join('')
      if (text.trim() && Number.isFinite(end))
        lines.push({ start, end, text, words })
    }
    return lines
  },
}

function track(payload: Payload, key: string): string | null {
  const lyric = record(payload[key]).lyric
  return typeof lyric === 'string' && lyric.trim() ? lyric : null
}

export async function getNeteaseLyrics(request: NeteaseRequest, id: number): Promise<LyricSheet> {
  const params = { id, cp: false, lv: 0, tv: 0, rv: 0, kv: 0, yv: 0, ytv: 0, yrv: 0 }
  const payload = await request('song/lyric/v1', params).catch(() =>
    request('song/lyric', { id, lv: -1, tv: -1, rv: -1 }),
  )
  const wordBody = track(payload, 'yrc')
  const body = wordBody && yrcReader.read(wordBody).length > 0 ? wordBody : track(payload, 'lrc') ?? ''
  const { format, lines } = readSheet(body, {
    translation: track(payload, 'ytlrc') ?? track(payload, 'tlyric'),
    romanization: track(payload, 'yromalrc') ?? track(payload, 'romalrc'),
    readers: [yrcReader, lrcReader],
  })
  const usable = usableLines(lines)
  return { provider: NETEASE, songId: String(id), format, lines: usable, wordTimed: hasWordTimings(usable) }
}
