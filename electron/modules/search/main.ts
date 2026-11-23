import { ipcMain } from 'electron'
import { QQMusicClient } from '@quickplay/providers'
import type { SearchHit } from '../../../shared/search.js'
import { SEARCH_COMPOSING, SEARCH_DISMISS, SEARCH_QUERY, SEARCH_RESIZE } from './contract.js'
import { concealSearchWindow, isSearchContents, resizeSearchWindow, setSearchImeComposing } from '../windows/search.js'

const RESULT_LIMIT = 8
const KEYWORD_LIMIT = 80

let installed = false
let music: QQMusicClient | null = null

function client(): QQMusicClient {
  music ??= new QQMusicClient()
  return music
}

function albumCover(mid: string | undefined): string | null {
  if (!mid || !/^[0-9A-Za-z]+$/.test(mid))
    return null
  return `https://y.gtimg.cn/music/photo_new/T002R300x300M000${mid}.jpg`
}

function cleanKeyword(value: unknown): string | null {
  if (typeof value !== 'string')
    return null
  const keyword = value.replace(/\p{Cc}/gu, ' ').trim().replace(/\s+/g, ' ')
  if (!keyword)
    return null
  return keyword.slice(0, KEYWORD_LIMIT)
}

export function registerSearchIpc(): void {
  if (installed)
    return
  installed = true

  ipcMain.handle(SEARCH_QUERY, async (event, raw: unknown) => {
    if (!isSearchContents(event.sender))
      return [] satisfies SearchHit[]
    const keyword = cleanKeyword(raw)
    if (!keyword)
      return [] satisfies SearchHit[]
    try {
      const { songs } = await client().searchSongs(keyword, { limit: RESULT_LIMIT })
      return songs.slice(0, RESULT_LIMIT).map((song): SearchHit => ({
        id: song.mid,
        title: song.name,
        artists: song.singers.map(singer => singer.name).filter(name => name.length > 0).join(' / '),
        album: song.album?.name ?? null,
        duration: song.interval,
        cover: albumCover(song.album?.mid),
        provider: 'qqmusic',
      }))
    }
    catch (error) {
      console.error(error)
      throw new Error('search failed')
    }
  })

  ipcMain.on(SEARCH_DISMISS, (event) => {
    if (!isSearchContents(event.sender))
      return
    concealSearchWindow()
  })

  ipcMain.on(SEARCH_COMPOSING, (event, raw: unknown) => {
    if (!isSearchContents(event.sender) || typeof raw !== 'boolean')
      return
    setSearchImeComposing(raw)
  })

  ipcMain.on(SEARCH_RESIZE, (event, raw: unknown) => {
    if (!isSearchContents(event.sender) || typeof raw !== 'number')
      return
    resizeSearchWindow(raw)
  })
}
