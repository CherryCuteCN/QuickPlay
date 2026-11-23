import { COLOR_MODE_STORAGE_KEY, toThemePreference } from '~/utils/theme'

export default defineNuxtPlugin(() => {
  const desktop = window.quickplay
  if (!desktop)
    return

  const colorMode = useColorMode()
  if (colorMode.preference !== desktop.theme)
    colorMode.preference = desktop.theme

  // The settings window writes localStorage. Other windows do not see that
  // write unless they listen; color mode has no storage listener of its own.
  window.addEventListener('storage', (event) => {
    if (event.key !== COLOR_MODE_STORAGE_KEY || event.newValue === null)
      return
    const next = toThemePreference(event.newValue)
    if (colorMode.preference !== next)
      colorMode.preference = next
  })

  // The tray menu changes the theme in the main process, outside any window.
  desktop.onThemeChanged((preference) => {
    if (colorMode.preference !== preference)
      colorMode.preference = preference
  })
})
