/** Minimal cookie jar collecting Set-Cookie values across requests. */
export class CookieJar {
  private values = new Map<string, string>()

  set(name: string, value: string): void {
    this.values.set(name, value)
  }

  get(name: string): string | undefined {
    return this.values.get(name)
  }

  /** Capture Set-Cookie headers from a fetch Response. */
  capture(response: Response): void {
    const headers = 'getSetCookie' in response.headers && typeof response.headers.getSetCookie === 'function'
      ? response.headers.getSetCookie()
      : []
    for (const raw of headers) {
      const [pair = ''] = raw.split(';')
      const eq = pair.indexOf('=')
      if (eq <= 0) continue
      const name = pair.slice(0, eq).trim()
      const value = pair.slice(eq + 1).trim()
      if (value) this.values.set(name, value)
    }
  }

  header(): string {
    return [...this.values.entries()].map(([name, value]) => `${name}=${value}`).join('; ')
  }

  clear(): void {
    this.values.clear()
  }
}
