import type { LyricLine, LyricSheet } from '@quickplay/providers'
import { PLUGIN_SONG_ID } from './index.js'
import { cleanText, record, type MusicPluginManifest } from './manifest.js'
import { getPluginJson } from './network.js'
import type { ActivePlugin } from './store.js'

export function providerUrl(manifest: MusicPluginManifest, path: string, query: Record<string, string>): URL {
  const url = new URL(manifest.capabilities.musicProvider.origin)
  url.pathname = path
  url.search = new URLSearchParams(query).toString()
  return url
}

function seconds(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 86_400 ? value : null
}

interface ProviderSong {
  id: string
  title: string
  artist: string
  album: string
  duration: number | null
}

interface ProviderSearchResult {
  songs: ProviderSong[]
  total: number
  hasMore: boolean
}

export function parseProviderSearch(body: unknown, limit: number): ProviderSearchResult {
  const value = record(body)
  if (!Array.isArray(value?.items) || value.items.length > limit || typeof value.hasMore !== 'boolean')
    throw new Error('Invalid plugin search response')

  const ids = new Set<string>()
  const songs = value.items.map((raw): ProviderSong => {
    const row = record(raw)
    const id = row?.id
    const title = cleanText(row?.title, 256)
    if (typeof id !== 'string' || !PLUGIN_SONG_ID.test(id) || !title || ids.has(id))
      throw new Error('Invalid plugin song')
    ids.add(id)
    const artist = cleanText(row?.artist, 128) ?? ''
    const album = cleanText(row?.album, 128) ?? ''
    return { id, title, artist, album, duration: seconds(row?.duration) }
  })
  const total = typeof value.total === 'number' && Number.isSafeInteger(value.total) && value.total >= songs.length
    ? value.total : 0
  return { songs, total, hasMore: songs.length > 0 && value.hasMore }
}

export async function searchPlugin(active: ActivePlugin<MusicPluginManifest>, keyword: string, page: number, limit: number): Promise<ProviderSearchResult> {
  const { manifest, signal } = active
  const url = providerUrl(manifest, manifest.capabilities.musicProvider.search, {
    q: keyword, page: String(page), limit: String(limit),
  })
  return parseProviderSearch(await getPluginJson(url, signal), limit)
}

export function parseProviderLyrics(body: unknown, provider: string, songId: string): LyricSheet {
  const value = record(body)
  if (!Array.isArray(value?.lines) || value.lines.length > 1000)
    throw new Error('Invalid plugin lyrics')
  const lines = value.lines.map((raw): LyricLine => {
    const line = record(raw)
    const time = seconds(line?.time)
    const text = cleanText(line?.text, 1024)
    if (time === null || !text)
      throw new Error('Invalid plugin lyric line')
    const romanization = cleanText(line?.romanization, 1024)
    return {
      time,
      text,
      translation: cleanText(line?.translation, 1024),
      ...(romanization ? { romanization } : {}),
    }
  }).sort((left, right) => left.time - right.time)
  return { provider, songId, format: 'plugin', wordTimed: false, lines }
}

export async function pluginLyrics(active: ActivePlugin<MusicPluginManifest>, songId: string): Promise<LyricSheet | null> {
  const { manifest, signal } = active
  const path = manifest.capabilities.musicProvider.lyrics
  if (!path || !PLUGIN_SONG_ID.test(songId))
    return null
  try {
    return parseProviderLyrics(await getPluginJson(providerUrl(manifest, path, { id: songId }), signal), manifest.id, songId)
  }
  catch {
    return null
  }
}
