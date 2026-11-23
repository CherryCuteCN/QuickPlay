/**
 * Minimal audio surface the engine drives.
 *
 * `HTMLAudioElement` satisfies it, so the browser renderer passes one straight
 * in. Tests pass a plain object, which keeps the engine free of DOM globals.
 */
export interface AudioElementLike {
  src: string
  volume: number
  muted: boolean
  currentTime: number
  readonly duration: number
  /** Optional so a stub does not have to model preloading. */
  preload?: string
  play(): Promise<void>
  pause(): void
  load(): void
  addEventListener(type: string, listener: () => void): void
  removeEventListener(type: string, listener: () => void): void
}
