import type { AccountSubscription } from '../music/account'
import type { HighlightPoint } from '../music/highlight'
import type { Playback, QualityOffers } from '../music/model'
import type { QualityRequest } from '../music/quality'
import type { LyricSheet } from '../music/lyric'
import type { MusicSource } from '../music/source'

export interface ProviderAuthStatus extends AccountSubscription {
  signedIn: boolean
  nickname: string | null
}

export interface ProviderQrImage {
  imageBase64: string
  mimeType: 'image/png'
}

export interface ProviderPollResult {
  event: 'waiting' | 'scanned' | 'done' | 'expired' | 'refused' | 'verification'
  nickname: string | null
}

export interface ProviderBridge {
  cachedStatus(): Promise<ProviderAuthStatus | null>
  refreshStatus(): Promise<ProviderAuthStatus>
  start(): Promise<ProviderQrImage>
  poll(): Promise<ProviderPollResult>
  cancel(): Promise<void>
  revoke(): Promise<void>
  qualities(songId: string): Promise<QualityOffers | null>
  highlight(songId: string): Promise<HighlightPoint | null>
  play(songId: string, quality?: QualityRequest): Promise<ProviderPlayback | null>
}

export interface ProviderPlayback extends Playback {
  artwork?: string | null
}

export interface DesktopProvider extends Omit<ProviderBridge, 'cachedStatus' | 'cancel' | 'revoke'> {
  cachedStatus(): ProviderAuthStatus | null
  cancel(): void
  revoke(): void
  acceptsTrackId(value: unknown): value is string
  catalog(scope: 'search' | 'library'): MusicSource
  lyric(songId: string): Promise<LyricSheet | null>
  accountDiagnostic?(): Promise<Record<string, unknown> | null>
}

export interface ProviderStorageHost {
  userDataPath(): string
  encryptionAvailable(): boolean
  encrypt(value: string): Buffer
  decrypt(value: Buffer): string
}

export interface ProviderHost extends ProviderStorageHost {
  durableEncryptionAvailable(): boolean
  qrImage(value: string): Promise<ProviderQrImage>
}
