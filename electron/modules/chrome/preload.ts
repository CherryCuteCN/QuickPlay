import { ipcRenderer } from 'electron'
import { WINDOW_CHROME_CHANGED, WINDOW_CHROME_READ, WINDOW_CHROME_WRITE, type ThemePreference } from './contract.js'

// Keep this storage key aligned with app/utils/theme.ts.
const COLOR_MODE_STORAGE_KEY = 'quickplay-color-mode'

function readTheme(): ThemePreference {
  const value: unknown = ipcRenderer.sendSync(WINDOW_CHROME_READ)
  if (value === 'light' || value === 'dark' || value === 'system')
    return value
  return 'system'
}

export function installChromePreload(): {
  theme: ThemePreference
  setWindowChrome: (preference: ThemePreference) => void
  onThemeChanged: (listener: (preference: ThemePreference) => void) => () => void
} {
  const theme = readTheme()

  // Color mode's inline script reads localStorage before any page script.
  // Seed it from the main process so native chrome and the document class match.
  try {
    localStorage.setItem(COLOR_MODE_STORAGE_KEY, theme)
  }
  catch {
    // The page plugin still applies `theme` before the window is shown.
  }

  return {
    theme,
    setWindowChrome(preference: ThemePreference): void {
      ipcRenderer.send(WINDOW_CHROME_WRITE, preference)
    },
    onThemeChanged(listener: (preference: ThemePreference) => void): () => void {
      const wrapped = (_event: unknown, preference: unknown): void => {
        if (preference === 'light' || preference === 'dark' || preference === 'system')
          listener(preference)
      }
      ipcRenderer.on(WINDOW_CHROME_CHANGED, wrapped)
      return () => {
        ipcRenderer.removeListener(WINDOW_CHROME_CHANGED, wrapped)
      }
    },
  }
}
