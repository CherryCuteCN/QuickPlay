// Shared by the settings page and the Electron main process.
// No DOM, Node, or Electron imports: both typechecks have to accept this file.

export const SHORTCUT_CATALOG = [
  // Two modifiers, and S is on the home row. O is the same shape if S is taken.
  { id: 'openSettings', accelerator: 'CommandOrControl+Alt+S', fallback: 'CommandOrControl+Alt+O' },
  // Shift+Space stays clear of Spotlight (Command+Space) and the Windows
  // window menu (Alt+Space). K is the same shape if Space is taken.
  { id: 'openSearch', accelerator: 'CommandOrControl+Shift+Space', fallback: 'CommandOrControl+Alt+K' },
  // P for player; M for music is the same shape if P is taken. Alt keeps it out
  // of the browser and editor bindings that own the bare Command/Control+P pair.
  { id: 'openPlayer', accelerator: 'CommandOrControl+Alt+P', fallback: 'CommandOrControl+Alt+M' },
  // L for lyrics. Y is the same shape if L is taken. Alt keeps it off the
  // address bar, which owns the bare Command/Control+L pair.
  { id: 'openLyrics', accelerator: 'CommandOrControl+Alt+L', fallback: 'CommandOrControl+Alt+Y' },
  // B for the library ("音乐库"). I is the same shape if B is taken — M is
  // already the player's fallback, so this one steps past it rather than
  // colliding with a binding that ships today.
  { id: 'openLibrary', accelerator: 'CommandOrControl+Alt+B', fallback: 'CommandOrControl+Alt+I' },
  // R for repeat / "循环". T for "toggle" is the same shape if R is taken. This
  // one reaches playback instead of a window, so it is the only transport
  // action with a global key: a listener loops a song without summoning the
  // capsule over whatever they are working in.
  { id: 'cycleMode', accelerator: 'CommandOrControl+Alt+R', fallback: 'CommandOrControl+Alt+T' },
] as const satisfies readonly { id: string, accelerator: string, fallback: string }[]

export type ShortcutId = (typeof SHORTCUT_CATALOG)[number]['id']

export type ShortcutMap = Record<ShortcutId, string | null>

export interface ShortcutBinding {
  id: ShortcutId
  accelerator: string | null
  registered: boolean
  /** The default currently in force: the fallback when the first one cannot register. */
  defaultAccelerator: string
}

export interface ShortcutState {
  bindings: ShortcutBinding[]
}

export type ShortcutWriteResult =
  | { ok: true, state: ShortcutState }
  | { ok: false, reason: 'conflict', otherId: ShortcutId }
  | { ok: false, reason: 'reserved' | 'taken' | 'invalid' }

export interface KeyChord {
  code: string
  meta: boolean
  ctrl: boolean
  alt: boolean
  shift: boolean
}

export type AcceleratorAttempt =
  | { ok: true, accelerator: string }
  | { ok: false, reason: 'ignore' | 'modifier' | 'invalid' }

const MODIFIER_ORDER = ['CommandOrControl', 'Command', 'Control', 'Alt', 'AltGr', 'Shift', 'Super'] as const

type Modifier = (typeof MODIFIER_ORDER)[number]

const MODIFIER_ALIASES: Record<string, Modifier> = {
  command: 'Command',
  cmd: 'Command',
  control: 'Control',
  ctrl: 'Control',
  commandorcontrol: 'CommandOrControl',
  cmdorctrl: 'CommandOrControl',
  alt: 'Alt',
  option: 'Alt',
  altgr: 'AltGr',
  shift: 'Shift',
  super: 'Super',
  meta: 'Super',
}

const KEY_ALIASES: Record<string, string> = {
  plus: 'Plus',
  space: 'Space',
  tab: 'Tab',
  capslock: 'Capslock',
  numlock: 'Numlock',
  scrolllock: 'Scrolllock',
  backspace: 'Backspace',
  delete: 'Delete',
  insert: 'Insert',
  return: 'Enter',
  enter: 'Enter',
  up: 'Up',
  down: 'Down',
  left: 'Left',
  right: 'Right',
  home: 'Home',
  end: 'End',
  pageup: 'PageUp',
  pagedown: 'PageDown',
  escape: 'Escape',
  esc: 'Escape',
  volumeup: 'VolumeUp',
  volumedown: 'VolumeDown',
  volumemute: 'VolumeMute',
  medianexttrack: 'MediaNextTrack',
  mediaprevioustrack: 'MediaPreviousTrack',
  mediastop: 'MediaStop',
  mediaplaypause: 'MediaPlayPause',
  printscreen: 'PrintScreen',
  comma: ',',
  period: '.',
  slash: '/',
  backslash: '\\',
  minus: '-',
  equal: '=',
  semicolon: ';',
  quote: '\'',
  backquote: '`',
}

const CODE_KEYS: Record<string, string> = {
  Space: 'Space',
  Tab: 'Tab',
  Enter: 'Enter',
  NumpadEnter: 'Enter',
  Escape: 'Escape',
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  Comma: ',',
  Period: '.',
  Slash: '/',
  Backslash: '\\',
  Minus: '-',
  Equal: '=',
  BracketLeft: '[',
  BracketRight: ']',
  Semicolon: ';',
  Quote: '\'',
  Backquote: '`',
  Home: 'Home',
  End: 'End',
  PageUp: 'PageUp',
  PageDown: 'PageDown',
  Insert: 'Insert',
  Delete: 'Delete',
  Backspace: 'Backspace',
  NumpadAdd: 'numadd',
  NumpadSubtract: 'numsub',
  NumpadMultiply: 'nummult',
  NumpadDivide: 'numdiv',
  NumpadDecimal: 'numdec',
  MediaPlayPause: 'MediaPlayPause',
  MediaTrackNext: 'MediaNextTrack',
  MediaTrackPrevious: 'MediaPreviousTrack',
  MediaStop: 'MediaStop',
  AudioVolumeUp: 'VolumeUp',
  AudioVolumeDown: 'VolumeDown',
  AudioVolumeMute: 'VolumeMute',
  PrintScreen: 'PrintScreen',
}

const PUNCTUATION = new Set([',', '.', '/', '\\', '-', '=', '[', ']', ';', '\'', '`'])

const MODIFIER_CODES = new Set([
  'MetaLeft',
  'MetaRight',
  'ControlLeft',
  'ControlRight',
  'AltLeft',
  'AltRight',
  'ShiftLeft',
  'ShiftRight',
  'OSLeft',
  'OSRight',
])

// Accelerators the shell menu or the OS already owns. Compared after the
// portable CommandOrControl token is expanded for the current platform.
const RESERVED: readonly { accelerator: string, platforms?: readonly string[] }[] = [
  { accelerator: 'CommandOrControl+Q' },
  { accelerator: 'CommandOrControl+W' },
  { accelerator: 'CommandOrControl+M' },
  { accelerator: 'CommandOrControl+C' },
  { accelerator: 'CommandOrControl+V' },
  { accelerator: 'CommandOrControl+X' },
  { accelerator: 'CommandOrControl+A' },
  { accelerator: 'CommandOrControl+Z' },
  { accelerator: 'CommandOrControl+Shift+Z' },
  { accelerator: 'CommandOrControl+Y' },
  { accelerator: 'CommandOrControl+Shift+V' },
  { accelerator: 'CommandOrControl+R' },
  { accelerator: 'CommandOrControl+Shift+R' },
  { accelerator: 'CommandOrControl+Alt+I' },
  { accelerator: 'CommandOrControl+0' },
  { accelerator: 'CommandOrControl+Plus' },
  { accelerator: 'CommandOrControl+=' },
  { accelerator: 'CommandOrControl+-' },
  { accelerator: 'CommandOrControl+Tab' },
  { accelerator: 'Command+H', platforms: ['darwin'] },
  { accelerator: 'Command+Alt+H', platforms: ['darwin'] },
  { accelerator: 'Command+Tab', platforms: ['darwin'] },
  { accelerator: 'Command+Space', platforms: ['darwin'] },
  { accelerator: 'Control+Command+F', platforms: ['darwin'] },
  { accelerator: 'Alt+Tab', platforms: ['win32', 'linux'] },
  { accelerator: 'Alt+F4', platforms: ['win32', 'linux'] },
  { accelerator: 'F12', platforms: ['win32', 'linux'] },
]

const NEUTRAL_MODIFIERS: Record<Modifier, string> = {
  CommandOrControl: 'Ctrl',
  Command: 'Ctrl',
  Control: 'Ctrl',
  Alt: 'Alt',
  AltGr: 'Alt',
  Shift: 'Shift',
  Super: 'Win',
}

const MAC_MODIFIERS: Record<Modifier, string> = {
  CommandOrControl: '⌘',
  Command: '⌘',
  Control: '⌃',
  Alt: '⌥',
  AltGr: '⌥',
  Shift: '⇧',
  Super: '⌘',
}

const KEY_LABELS: Record<string, string> = {
  Space: 'Space',
  Tab: 'Tab',
  Enter: '↩',
  Escape: 'Esc',
  Up: '↑',
  Down: '↓',
  Left: '←',
  Right: '→',
  Plus: '+',
  Backspace: '⌫',
  Delete: '⌦',
  PageUp: 'PgUp',
  PageDown: 'PgDn',
  VolumeUp: 'Vol+',
  VolumeDown: 'Vol−',
  VolumeMute: 'Mute',
  MediaPlayPause: 'Play',
  MediaNextTrack: 'Next',
  MediaPreviousTrack: 'Prev',
  MediaStop: 'Stop',
}

interface ParsedAccelerator {
  modifiers: Modifier[]
  key: string
}

export function isShortcutId(value: unknown): value is ShortcutId {
  return typeof value === 'string' && SHORTCUT_CATALOG.some(item => item.id === value)
}

export function shortcutDefinition(id: ShortcutId): (typeof SHORTCUT_CATALOG)[number] {
  const found = SHORTCUT_CATALOG.find(item => item.id === id)
  if (!found)
    throw new Error(`Unknown shortcut: ${id}`)
  return found
}

export function defaultCandidates(id: ShortcutId): readonly string[] {
  const item = shortcutDefinition(id)
  return [item.accelerator, item.fallback]
}

export function isCatalogDefault(id: ShortcutId, accelerator: string): boolean {
  return defaultCandidates(id).some(candidate => candidate === accelerator)
}

export function defaultShortcutMap(): ShortcutMap {
  const map = {} as ShortcutMap
  for (const item of SHORTCUT_CATALOG)
    map[item.id] = item.accelerator
  return map
}

export function shortcutOverrides(map: ShortcutMap): Record<string, string | null> {
  const overrides: Record<string, string | null> = {}
  for (const item of SHORTCUT_CATALOG) {
    const value = map[item.id]
    if (value !== item.accelerator)
      overrides[item.id] = value ?? null
  }
  return overrides
}

export function mergeShortcutMap(stored: unknown): ShortcutMap {
  const map = defaultShortcutMap()
  if (typeof stored !== 'object' || stored === null || !('bindings' in stored))
    return map
  const bindings: unknown = stored.bindings
  if (typeof bindings !== 'object' || bindings === null)
    return map
  const record = bindings as Record<string, unknown>
  for (const item of SHORTCUT_CATALOG) {
    if (!Object.prototype.hasOwnProperty.call(record, item.id))
      continue
    const value = record[item.id]
    if (value === null) {
      map[item.id] = null
      continue
    }
    if (typeof value !== 'string')
      continue
    const canonical = canonicalAccelerator(value)
    if (canonical)
      map[item.id] = canonical
  }
  return map
}

export function sanitizeShortcutMap(map: ShortcutMap, platform: string): ShortcutMap {
  const next: ShortcutMap = { ...map }
  const seen = new Map<string, ShortcutId>()
  for (const item of SHORTCUT_CATALOG) {
    const accelerator = next[item.id]
    if (!accelerator)
      continue
    if (claimAccelerator(seen, item.id, accelerator, platform))
      continue
    const replacement = isCatalogDefault(item.id, accelerator)
      ? defaultCandidates(item.id).find(candidate => candidate !== accelerator && claimAccelerator(seen, item.id, candidate, platform))
      : undefined
    next[item.id] = replacement ?? null
  }
  return next
}

function claimAccelerator(
  seen: Map<string, ShortcutId>,
  id: ShortcutId,
  accelerator: string,
  platform: string,
): boolean {
  const expanded = expandAccelerator(accelerator, platform)
  if (!expanded || isReservedAccelerator(accelerator, platform) || seen.has(expanded))
    return false
  seen.set(expanded, id)
  return true
}

export function sameShortcutMap(left: ShortcutMap, right: ShortcutMap): boolean {
  return SHORTCUT_CATALOG.every(item => left[item.id] === right[item.id])
}

export function canonicalAccelerator(input: string): string | null {
  const parsed = parseAccelerator(input)
  if (!parsed)
    return null
  if (!hasPrimaryModifier(parsed.modifiers) && !isBareKey(parsed.key))
    return null
  return formatParsed(parsed)
}

export function expandAccelerator(accelerator: string, platform: string): string | null {
  const parsed = parseAccelerator(accelerator)
  if (!parsed)
    return null
  const modifiers = sortModifiers(uniqueModifiers(parsed.modifiers.map((modifier) => {
    if (modifier === 'CommandOrControl')
      return platform === 'darwin' ? 'Command' : 'Control'
    return modifier
  })))
  return formatParsed({ modifiers, key: parsed.key })
}

export function isReservedAccelerator(accelerator: string, platform: string): boolean {
  const expanded = expandAccelerator(accelerator, platform)
  if (!expanded)
    return false
  return RESERVED.some((entry) => {
    if (entry.platforms && !entry.platforms.includes(platform))
      return false
    return expandAccelerator(entry.accelerator, platform) === expanded
  })
}

export function conflictingShortcut(
  map: ShortcutMap,
  id: ShortcutId,
  accelerator: string,
  platform: string,
): ShortcutId | null {
  const expanded = expandAccelerator(accelerator, platform)
  if (!expanded)
    return null
  for (const item of SHORTCUT_CATALOG) {
    if (item.id === id)
      continue
    const other = map[item.id]
    if (!other)
      continue
    if (expandAccelerator(other, platform) === expanded)
      return item.id
  }
  return null
}

export function acceleratorFromChord(chord: KeyChord, platform: string): AcceleratorAttempt {
  if (MODIFIER_CODES.has(chord.code))
    return { ok: false, reason: 'ignore' }
  const key = keyFromCode(chord.code)
  if (!key)
    return { ok: false, reason: 'ignore' }
  const modifiers: Modifier[] = []
  if (platform === 'darwin') {
    if (chord.meta)
      modifiers.push('CommandOrControl')
    if (chord.ctrl)
      modifiers.push('Control')
  }
  else {
    if (chord.ctrl)
      modifiers.push('CommandOrControl')
    if (chord.meta)
      modifiers.push('Super')
  }
  if (chord.alt)
    modifiers.push('Alt')
  if (chord.shift)
    modifiers.push('Shift')
  if (!hasPrimaryModifier(modifiers) && !isBareKey(key))
    return { ok: false, reason: 'modifier' }
  const accelerator = canonicalAccelerator([...modifiers, key].join('+'))
  if (!accelerator)
    return { ok: false, reason: 'invalid' }
  return { ok: true, accelerator }
}

export function acceleratorParts(accelerator: string, variant: 'neutral' | 'mac'): string[] {
  const parsed = parseAccelerator(accelerator)
  if (!parsed)
    return [accelerator]
  const names = variant === 'mac' ? MAC_MODIFIERS : NEUTRAL_MODIFIERS
  return [...parsed.modifiers.map(modifier => names[modifier]), keyLabel(parsed.key)]
}

function parseAccelerator(input: string): ParsedAccelerator | null {
  const tokens = splitAccelerator(input.trim())
  if (!tokens || tokens.length === 0)
    return null
  const keyToken = tokens[tokens.length - 1]
  if (!keyToken)
    return null
  const key = normalizeKey(keyToken)
  if (!key)
    return null
  const modifiers: Modifier[] = []
  for (const token of tokens.slice(0, -1)) {
    const modifier = MODIFIER_ALIASES[token.toLowerCase()]
    if (!modifier)
      return null
    modifiers.push(modifier)
  }
  const unique = uniqueModifiers(modifiers)
  if (unique.length !== modifiers.length)
    return null
  if (!compatibleModifiers(unique))
    return null
  return { modifiers: sortModifiers(unique), key }
}

function splitAccelerator(input: string): string[] | null {
  if (input.length === 0 || input.length > 80)
    return null
  const tokens: string[] = []
  let current = ''
  for (let index = 0; index < input.length; index += 1) {
    const char = input[index]
    if (char === undefined)
      return null
    if (char !== '+') {
      current += char
      continue
    }
    if (index === input.length - 1) {
      if (current.length > 0)
        tokens.push(current)
      tokens.push('+')
      current = ''
      continue
    }
    if (current.length === 0)
      return null
    tokens.push(current)
    current = ''
  }
  if (current.length > 0)
    tokens.push(current)
  return tokens
}

function normalizeKey(token: string): string | null {
  if (token === '+')
    return 'Plus'
  const alias = KEY_ALIASES[token.toLowerCase()]
  if (alias)
    return alias
  if (/^[a-z]$/i.test(token))
    return token.toUpperCase()
  if (/^[0-9]$/.test(token))
    return token
  if (/^f(?:[1-9]|1\d|2[0-4])$/i.test(token))
    return token.toUpperCase()
  if (/^num(?:[0-9]|dec|add|sub|mult|div)$/i.test(token))
    return token.toLowerCase()
  if (PUNCTUATION.has(token))
    return token
  return null
}

function keyFromCode(code: string): string | null {
  if (/^Key[A-Z]$/.test(code))
    return code.slice(3)
  if (/^Digit[0-9]$/.test(code))
    return code.slice(5)
  if (/^F(?:[1-9]|1\d|2[0-4])$/.test(code))
    return code
  if (/^Numpad[0-9]$/.test(code))
    return `num${code.slice(6)}`
  return CODE_KEYS[code] ?? null
}

function isBareKey(key: string): boolean {
  return /^F(?:[1-9]|1\d|2[0-4])$/.test(key)
    || key === 'PrintScreen'
    || key.startsWith('Volume')
    || key.startsWith('Media')
}

function hasPrimaryModifier(modifiers: readonly Modifier[]): boolean {
  return modifiers.some(modifier =>
    modifier === 'CommandOrControl'
    || modifier === 'Command'
    || modifier === 'Control'
    || modifier === 'Alt'
    || modifier === 'AltGr'
    || modifier === 'Super',
  )
}

function compatibleModifiers(modifiers: readonly Modifier[]): boolean {
  // CommandOrControl already means Command on macOS, so pairing it with
  // Command is the same key twice. Control is the separate macOS Control key.
  return !(modifiers.includes('CommandOrControl') && modifiers.includes('Command'))
}

function uniqueModifiers(modifiers: readonly Modifier[]): Modifier[] {
  const seen = new Set<Modifier>()
  const unique: Modifier[] = []
  for (const modifier of modifiers) {
    if (seen.has(modifier))
      continue
    seen.add(modifier)
    unique.push(modifier)
  }
  return unique
}

function sortModifiers(modifiers: readonly Modifier[]): Modifier[] {
  return [...modifiers].sort((left, right) => MODIFIER_ORDER.indexOf(left) - MODIFIER_ORDER.indexOf(right))
}

function formatParsed(parsed: ParsedAccelerator): string {
  if (parsed.modifiers.length === 0)
    return parsed.key
  return `${parsed.modifiers.join('+')}+${parsed.key}`
}

function keyLabel(key: string): string {
  return KEY_LABELS[key] ?? key
}
