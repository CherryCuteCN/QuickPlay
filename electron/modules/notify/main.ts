/**
 * Now-playing notifications.
 *
 * A desktop banner for every song that starts — whether the listener picked it
 * from search, the library, the capsule, or the queue simply moved on. Both
 * cases reach here the same way, as a playback snapshot published by the renderer
 * that owns the audio element, which is why there is no "manual" and no "auto"
 * code path: a song is news because it started, not because of who asked.
 *
 * Three layers, deliberately:
 *
 * - `@quickplay/notify` decides *whether* a snapshot is worth announcing.
 * - This module decides *how* the OS says it, and is the only part that knows
 *   Electron exists.
 * - The stored preference and the OS's own verdict are reported separately, so a
 *   silent app can say which of the two is responsible.
 */

import { handleDesktopRequest } from '../host/ipc.js'
import { BrowserWindow, Notification } from 'electron'
import { createNoticePlanner, isPermissionDenial, type NowPlayingNotice } from '@quickplay/notify'
import type { NotifySettings, NotifyStatus } from '../../../shared/notify.js'
import { NOTIFY_ENABLED_WRITE, NOTIFY_SETTINGS, NOTIFY_STATE, NOTIFY_STATUS } from './contract.js'
import { logger } from '../log/index.js'
import { onMediaState } from '../media/main.js'
import { showPlayerWindow } from '../windows/player.js'
import { coverImage } from './cover.js'
import { readNotifySettings, writeNotifySettings } from './store.js'

const log = logger('notify')

/** Shown in the artist line when the provider credits nobody. */
const UNKNOWN_ARTIST = '未知歌手'

let installed = false
/** The banner currently on screen, retired as soon as the next song starts. */
let showing: Notification | null = null
/**
 * Which presentation is the current one.
 *
 * Cover art is fetched asynchronously and two songs can start inside that
 * window — a double click on a playlist row, a skip during a slow cover fetch.
 * Without this, the slower of the two would post its banner last and leave the
 * wrong song on screen.
 */
let generation = 0
/**
 * Set once the OS has refused our notifications outright.
 *
 * A refused permission is a property of the process, not of the song: it holds
 * until the listener grants it in System Settings, which cannot happen while the
 * app is running on macOS (the prompt appears once, and a denied app is never
 * asked again). Retrying per track would therefore fail identically every time
 * and — worse — write a warning to the log on every song change. The first
 * refusal stands down for the rest of the session.
 */
let denied = false

/**
 * Starts posting a banner whenever a new song starts playing.
 *
 * Safe to call once during startup: a second call is a no-op, so a module that
 * is installed twice cannot double-post every track.
 */
export function installNotifications(): void {
  if (installed)
    return
  installed = true

  handleDesktopRequest(NOTIFY_SETTINGS, () => readNotifySettings())
  handleDesktopRequest(NOTIFY_STATUS, () => notifyStatus())
  handleDesktopRequest(NOTIFY_ENABLED_WRITE, (_event, raw: unknown) => {
    if (typeof raw !== 'boolean')
      return readNotifySettings()
    const settings: NotifySettings = { enabled: raw }
    writeNotifySettings(settings)
    // Switching it off retires whatever is on screen: a banner that stays up
    // after the switch says the control did nothing.
    if (!settings.enabled)
      closeShowing()
    broadcast()
    return settings
  })

  // An unsupported host (a Linux session with no notification daemon, or a
  // system where the notification service is unavailable) must simply not
  // announce — `show()` on an unsupported `Notification` throws on some
  // platforms rather than failing quietly. The setting is still honoured, and
  // the status reports it, so the settings row can explain the silence.
  if (Notification.isSupported()) {
    const planner = createNoticePlanner()
    onMediaState((state) => {
      if (denied || !readNotifySettings().enabled)
        return
      const notice = planner.observe({
        status: state.status,
        track: state.track
          ? {
              id: state.track.id,
              title: state.track.title,
              artist: state.track.artist,
              album: state.track.album,
              artwork: state.track.artwork,
            }
          : null,
      })
      if (notice)
        void present(notice)
    })
  }
  else {
    log.warn('System notifications are unavailable. Skipping playback notifications.')
  }
}

/** What the settings page paints: whether anything can be announced at all. */
export function notifyStatus(): NotifyStatus {
  return { supported: Notification.isSupported(), denied }
}

/** Tells every surface that paints the switch about a change. */
function broadcast(): void {
  const payload = { settings: readNotifySettings(), status: notifyStatus() }
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed())
      win.webContents.send(NOTIFY_STATE, payload)
  }
}

function closeShowing(): void {
  if (!showing)
    return
  showing.close()
  showing = null
}

/**
 * Posts one banner, closing the previous one first.
 *
 * Two "now playing" banners stacked read as a queue of unread messages, so an
 * older song is retired the moment a newer one starts.
 */
async function present(notice: NowPlayingNotice): Promise<void> {
  const current = ++generation
  closeShowing()

  // macOS always draws the app icon on a banner and has no slot for artwork, so
  // the cover is only fetched where it can actually be shown. Windows and Linux
  // put it in the icon slot.
  const mac = process.platform === 'darwin'
  const artwork = mac ? null : await coverImage(notice.artwork)
  // A newer song took over while this cover was in flight. Posting now would put
  // the older track on screen last.
  if (current !== generation)
    return
  const artist = notice.artist || UNKNOWN_ARTIST
  // macOS gives a banner a subtitle line of its own, so the performer goes there
  // and the body names the album. Windows and Linux have one body field for
  // both.
  const banner = new Notification({
    title: notice.title,
    ...(mac ? { subtitle: artist } : {}),
    body: mac
      ? notice.album
      : (notice.album ? `${artist} · ${notice.album}` : artist),
    ...(artwork ? { icon: artwork } : {}),
    // The song is already audible; a second chime on every track change is noise.
    silent: true,
  })

  banner.on('click', () => {
    // The banner is the only surface that says "this is playing" while no window
    // is up, so clicking it opens the one control that can act on it.
    showPlayerWindow()
    banner.close()
  })
  banner.on('failed', (_event, error) => {
    // Only a refusal of the app itself ends the session's attempts. Anything
    // else — a cover the OS refused to decode, a transient failure — is about
    // this one banner, so the next song still gets its own chance.
    const denial = isPermissionDenial(error)
    if (denial && !denied) {
      denied = true
      // The switch looks identical whether the listener turned it off or the OS
      // did, so the page is told the OS's answer the moment it arrives.
      broadcast()
    }
    log.warn(denial ? 'The system denied playback notifications. Skipping further attempts for this session.' : 'Could not send the playback notification', {
      error,
      ...(denial
        ? {
            hint: process.platform === 'darwin'
              // A development run is bundled by Electron.app, so the permission
              // is granted to «Electron», not to QuickPlay — which is why a
              // working packaged build can still be silent here.
              ? 'In System Settings > Notifications, allow notifications from QuickPlay (Electron in development).'
              : 'In your system notification settings, allow notifications from QuickPlay.',
          }
        : {}),
    })
  })
  // Cleared on close rather than on the next song only, so a banner the listener
  // dismissed does not leave a reference to an object the OS has already dropped.
  banner.on('close', () => {
    if (showing === banner)
      showing = null
  })

  showing = banner
  banner.show()
}
