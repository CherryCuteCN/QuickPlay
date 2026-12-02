/**
 * QQ Music provider — QR login, search, playback URLs, singer and playlist
 * endpoints, plus interval-based playlist watching.
 *
 * Reference for the upstream payload shapes:
 * https://rain120.github.io/qq-music-api/#/?id=qqmusicapi (qq-music-api)
 */

export * from './types'
export * from './credential'
export * from './util'
export {CookieJar, createHttpAgent, musicuCall, musicuRequest, QQMusicApiError, MUSICU_URL} from './http'
export type {CgiCall, HttpAgent, HttpAgentOptions, HttpRequestOptions} from './http'
export {fetchQQMusicNickname, QQMusicQrLogin} from './auth'
export type {QQMusicQrCode, QQMusicQrEvent, QQMusicQrResult, QrLoginWaitOptions} from './auth'
export {
  QQMusicClient,
  batchMusicuCalls,
  type PageOptions,
  type PlaylistWatchOptions,
  type PlaylistWatcherHandle,
  type QQMusicClientOptions,
} from './client'
export {createQQMusicProvider, type QQMusicProvider} from './provider'
export {createQQMusicSource} from './source'
export {decodeEncryptedSheet, readLyric} from './lyric'
export type {LyricPayload} from './lyric'
export {chooseStream, mergeDeclaredSizes, qualityOffers} from './api/play'
export type {ChosenStream} from './api/play'
export {getLibraryPlaylists, getLikedPage, LIKED_DIR_ID} from './api/library'
export type {QQMusicLibraryPlaylist, QQMusicPlaylistList} from './api/library'
export {hookOf} from './api/highlight'
export {fetchAccountSubscription, getAccountMembership, getAccountSubscription} from './api/user'
export {parseVipDate, subscriptionFromVipInfo} from './membership'
