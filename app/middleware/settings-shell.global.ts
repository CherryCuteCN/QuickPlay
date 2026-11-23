import { settingsHome } from '~/utils/settings-nav'

export default defineNuxtRouteMiddleware((to) => {
  if (import.meta.server)
    return

  const shell = window.quickplay?.shell
  const settingsRoute = to.path === '/settings' || to.path.startsWith('/settings/')
  const searchRoute = to.path === '/search'

  if (shell === 'search') {
    if (!searchRoute)
      return navigateTo('/search', { replace: true })
    return
  }

  if (shell === 'settings') {
    if (!settingsRoute || to.path === '/settings' || to.path === '/settings/')
      return navigateTo(settingsHome, { replace: true })
    return
  }

  if (settingsRoute || searchRoute)
    return navigateTo('/', { replace: true })
})
