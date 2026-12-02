// Shared by the settings page, the main process, and the sandboxed preload. No
// DOM, Node, or Electron imports: all three typechecks have to accept it.

/**
 * What the notifications setting controls, and what the host can do about it.
 *
 * The listener's choice and the OS's answer are kept apart on purpose: an app
 * that is switched on here but refused by System Settings would otherwise look
 * broken, with no way to tell "you turned it off" from "macOS is saying no".
 */
export interface NotifySettings {
  /** Whether a banner is posted when a new song starts. */
  enabled: boolean
}

/**
 * Whether anything *can* be announced right now.
 *
 * `supported` is the host's own answer (`Notification.isSupported`), while
 * `denied` is what the last attempt reported. Both are read-only — they are
 * facts about the machine, not preferences — which is why they live beside the
 * settings rather than inside them.
 */
export interface NotifyStatus {
  supported: boolean
  /**
   * Set once the OS refused a banner for this app.
   *
   * A refusal is a property of the process and does not clear on its own, so a
   * page that shows it is telling the listener to go and grant permission rather
   * than to retry.
   */
  denied: boolean
}

/**
 * The defaults a fresh install starts from.
 *
 * On, because a player that announces the song it just started is the normal
 * expectation on every desktop; the row exists for the listeners who disagree,
 * not as a choice everyone has to make first.
 */
export const DEFAULT_NOTIFY_SETTINGS: NotifySettings = {
  enabled: true,
}

/**
 * The settings an unreadable or partial stored file still describes.
 *
 * Only a real boolean is honoured: a file written by an older version, or a
 * hand-edited `"yes"`, falls back to the default rather than turning notifications
 * into an accident of string coercion.
 */
export function notifySettings(value: unknown): NotifySettings {
  const body = value && typeof value === 'object' ? value as Record<string, unknown> : null
  return {
    enabled: typeof body?.enabled === 'boolean' ? body.enabled : DEFAULT_NOTIFY_SETTINGS.enabled,
  }
}
