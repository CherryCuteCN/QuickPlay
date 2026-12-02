import { settingsHome } from '~/utils/settings-nav'

export default defineNuxtRouteMiddleware((to) => {
  if (import.meta.server)
    return

  const shell = window.quickplay?.shell
  if (shell === 'onboarding') {
    if (to.path !== '/onboarding')
      return navigateTo('/onboarding', { replace: true })
    return
  }
  if (to.path === '/onboarding')
    return navigateTo('/', { replace: true })

  const settingsRoute = to.path === '/settings' || to.path.startsWith('/settings/')
  const searchRoute = to.path === '/search'
  const playerRoute = to.path === '/player'
  const lyricsRoute = to.path === '/lyrics'
  const libraryRoute = to.path === '/library'

  if (shell === 'search') {
    if (!searchRoute)
      return navigateTo('/search', { replace: true })
    return
  }

  if (shell === 'player') {
    if (!playerRoute)
      return navigateTo('/player', { replace: true })
    return
  }

  if (shell === 'lyrics') {
    if (!lyricsRoute)
      return navigateTo('/lyrics', { replace: true })
    return
  }

  if (shell === 'library') {
    if (!libraryRoute)
      return navigateTo('/library', { replace: true })
    return
  }

  if (shell === 'settings') {
    if (!settingsRoute || to.path === '/settings' || to.path === '/settings/')
      return navigateTo(settingsHome, { replace: true })
    return
  }

  if (settingsRoute || searchRoute || playerRoute || lyricsRoute || libraryRoute)
    return navigateTo('/', { replace: true })
})
