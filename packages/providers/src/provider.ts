/**
 * Provider contract. A provider is a lightweight descriptor; the actual
 * client instance is created lazily by the host application so heavy
 * state (credentials, caches) stays under the app's control.
 */
export interface Provider {
  readonly id: string
  /** Human-readable display name. */
  readonly name: string
  /** Optional short description shown in the settings UI. */
  readonly description?: string
}
