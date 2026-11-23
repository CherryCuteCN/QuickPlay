import { LOCALE_COOKIE_KEY, readLocaleChoice } from '~/utils/i18n'

export default defineNuxtPlugin({
  name: 'quickplay-locale',
  dependsOn: ['i18n:plugin'],
  setup(nuxtApp) {
    const i18n = nuxtApp.$i18n

    async function applyChoice(): Promise<void> {
      const next = readLocaleChoice()
      if (!next || next === i18n.locale.value)
        return
      await i18n.setLocale(next)
    }

    void applyChoice()

    // Settings writes localStorage. This window does not see that write unless
    // it listens; the search palette is a separate window.
    window.addEventListener('storage', (event) => {
      if (event.key !== LOCALE_COOKIE_KEY)
        return
      void applyChoice()
    })
  },
})
