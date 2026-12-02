/**
 * Reading the host's own words when a banner fails.
 *
 * Every platform reports a failed notification as an opaque string, and the
 * difference that matters is whether the failure was about *this banner* or
 * about *us*. A refused permission is a property of the app: it holds until the
 * listener changes it in system settings, so a caller that keeps retrying writes
 * the same warning on every song for the rest of the session. A rejected
 * attachment, by contrast, is about one payload and leaves the next song free to
 * try again.
 *
 * The strings below are the ones the platforms actually emit; anything
 * unrecognised is treated as a per-banner failure, because that is the choice
 * that keeps working when a host changes its wording.
 */

/**
 * Whether the host refused notifications for this app altogether.
 *
 * macOS answers through `UNUserNotificationCenter`, whose `UNErrorDomain` carries
 * `error 1` for `UNErrorCodeNotificationsNotAllowed` — the app was denied, or was
 * never granted, permission to post.
 */
export function isPermissionDenial(error: unknown): boolean {
  if (typeof error !== 'string')
    return false
  // `UNErrorDomain error 1` is what Electron surfaces from the `failed` event.
  // The numeric code is anchored so a message mentioning another code (an
  // oversized attachment, say) cannot be mistaken for a refusal.
  if (/UNErrorDomain error 1(?![0-9])/.test(error))
    return true
  // Windows reports a denied toast through its own wording.
  return /notifications? (?:are |is )?(?:disabled|not allowed|blocked)/i.test(error)
}
