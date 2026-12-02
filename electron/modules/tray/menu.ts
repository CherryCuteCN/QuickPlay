import { Menu, app, nativeTheme } from 'electron'
import type { ThemePreference } from '../chrome/contract.js'
import { applyThemePreference } from '../chrome/main.js'
import { mediaTransport, sendMediaCommand } from '../media/main.js'
import type { MediaMode } from '../media/contract.js'
import { runShortcut, shortcutHint } from '../shortcuts/main.js'
import type { ShortcutId } from '../../../shared/shortcuts.js'

/** Stable ids so the attached menu can be repainted without being rebuilt. */
const TRANSPORT_NOW_ID = 'transport-now'
const TRANSPORT_TOGGLE_ID = 'transport-toggle'
const TRANSPORT_PREVIOUS_ID = 'transport-previous'
const TRANSPORT_NEXT_ID = 'transport-next'
const TRANSPORT_MODE_ID = 'transport-mode'

/** The play-mode labels the tray paints. Kept here rather than in i18n: the
 *  tray predates the renderer's locale and its copy is already Chinese-only. */
const MODE_LABELS: Record<MediaMode, string> = {
  order: '顺序播放',
  all: '列表循环',
  one: '单曲循环',
  shuffle: '随机播放',
}

/** The longest title a menu row will paint before it has to be cut. */
const NOW_PLAYING_LIMIT = 48

function nowPlayingLabel(title: string): string {
  if (title.length <= NOW_PLAYING_LIMIT)
    return title
  return `${title.slice(0, NOW_PLAYING_LIMIT - 1)}…`
}

function themeItem(
  source: ThemePreference,
  value: ThemePreference,
  label: string,
): Electron.MenuItemConstructorOptions {
  return {
    label,
    type: 'checkbox',
    checked: source === value,
    click: () => {
      applyThemePreference(value)
    },
  }
}

/**
 * A menu row that mirrors a global shortcut.
 *
 * The accelerator is a label, not a second binding. The real binding belongs to
 * `globalShortcut`, which listens whether or not this menu is open, so
 * registering it again here would let the two paths fight over the same
 * keystroke — that is what `registerAccelerator: false` prevents on Linux and
 * Windows. macOS never registers a tray menu's key equivalent anywhere except
 * inside the open menu, so the flag is inert there and the label is all it is.
 *
 * `shortcutHint` answers null for an unset or refused binding, because a glyph
 * beside a row promises a key that would do nothing.
 */
function shortcutItem(id: ShortcutId, label: string): Electron.MenuItemConstructorOptions {
  const accelerator = shortcutHint(id)
  return {
    label,
    ...(accelerator ? { accelerator, registerAccelerator: false } : {}),
    click: () => {
      runShortcut(id)
    },
  }
}

/**
 * The transport block at the top of the menu.
 *
 * A tray menu is the only place a listener can control playback without
 * summoning the capsule, so these rows are the minimum: flip, back, next, and
 * the play mode. The flip row's label follows the real state, so it is also
 * repainted in place whenever playback changes — see {@link syncTrayTransport}.
 */
function transportItems(): Electron.MenuItemConstructorOptions[] {
  const transport = mediaTransport()
  const hasTrack = transport.title.length > 0
  return [
    {
      id: TRANSPORT_NOW_ID,
      label: hasTrack ? nowPlayingLabel(transport.title) : '还没有歌曲',
      enabled: false,
    },
    { type: 'separator' },
    {
      id: TRANSPORT_TOGGLE_ID,
      label: transport.status === 'playing' ? '暂停' : '播放',
      enabled: hasTrack,
      click: () => {
        // "Toggle" rather than play/pause: only the engine knows whether a
        // stalled stream still counts as playing.
        sendMediaCommand({ command: 'toggle' })
      },
    },
    {
      id: TRANSPORT_PREVIOUS_ID,
      label: '上一首',
      enabled: hasTrack,
      click: () => {
        sendMediaCommand({ command: 'previous' })
      },
    },
    {
      id: TRANSPORT_NEXT_ID,
      label: '下一首',
      enabled: hasTrack,
      click: () => {
        sendMediaCommand({ command: 'next' })
      },
    },
    {
      // The label *is* the state, so this row is also the readout. Clicking
      // walks the same four-step cycle the capsule's button does.
      id: TRANSPORT_MODE_ID,
      label: `播放模式：${MODE_LABELS[transport.mode]}`,
      enabled: hasTrack,
      click: () => {
        sendMediaCommand({ command: 'cycleMode' })
      },
    },
    { type: 'separator' },
  ]
}

/**
 * Repaints the transport rows of an attached menu in place.
 *
 * Deliberately not a rebuild. Replacing the menu while it is on screen dismisses
 * it under the listener's pointer, and the state these rows show changes exactly
 * when the listener is interacting with playback — the moment the menu is most
 * likely to be open. A `MenuItem`'s `label` and `enabled` are live on the native
 * row, so assigning them repaints that row and nothing else.
 */
export function syncTrayTransport(menu: Menu): void {
  const transport = mediaTransport()
  const hasTrack = transport.title.length > 0
  const now = menu.getMenuItemById(TRANSPORT_NOW_ID)
  const toggle = menu.getMenuItemById(TRANSPORT_TOGGLE_ID)
  const previous = menu.getMenuItemById(TRANSPORT_PREVIOUS_ID)
  const next = menu.getMenuItemById(TRANSPORT_NEXT_ID)
  const mode = menu.getMenuItemById(TRANSPORT_MODE_ID)
  if (now)
    now.label = hasTrack ? nowPlayingLabel(transport.title) : '还没有歌曲'
  if (toggle) {
    toggle.label = transport.status === 'playing' ? '暂停' : '播放'
    toggle.enabled = hasTrack
  }
  if (previous)
    previous.enabled = hasTrack
  if (next)
    next.enabled = hasTrack
  if (mode) {
    mode.label = `播放模式：${MODE_LABELS[transport.mode]}`
    mode.enabled = hasTrack
  }
}

// Tray menus are static once built, so every field that can change is set here
// from the current state: the open-time snapshot for the transport label, the
// theme checkmark, and the shortcut glyphs. Playback changes after this go
// through `syncTrayTransport`, which repaints in place.
export function buildTrayMenu(): Menu {
  const source = nativeTheme.themeSource

  return Menu.buildFromTemplate([
    ...transportItems(),
    shortcutItem('openSearch', '打开搜索'),
    shortcutItem('openPlayer', '打开播放器'),
    shortcutItem('openLibrary', '打开音乐库'),
    shortcutItem('openSettings', '设置…'),
    { type: 'separator' },
    {
      label: '外观',
      submenu: [
        themeItem(source, 'light', '浅色'),
        themeItem(source, 'dark', '深色'),
        { type: 'separator' },
        themeItem(source, 'system', '跟随系统'),
      ],
    },
    { type: 'separator' },
    {
      label: '退出 QuickPlay',
      click: () => {
        app.quit()
      },
    },
  ])
}
