/** Thrown when the upstream CGI envelope reports an error code. */
export class QQMusicApiError extends Error {
  readonly code: number

  constructor(code: number, message: string) {
    super(`QQ Music API error ${code}: ${message}`)
    this.name = 'QQMusicApiError'
    this.code = code
  }
}
