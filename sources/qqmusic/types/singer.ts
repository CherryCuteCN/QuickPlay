export interface QQMusicSingerDetail {
  mid: string
  name: string | null
  /** Avatar / portrait image URL. */
  avatar: string | null
  /** Singer introduction text, when available. */
  introduction: string | null
  /** Raw upstream payload for fields not normalized above. */
  raw: unknown
}
