import { settingsHome } from '~/utils/settings-nav'

export default defineNuxtRouteMiddleware((to) => {
  if (import.meta.server)
    return

  const settingsRoute = to.path === '/settings' || to.path.startsWith('/settings/')
  if (window.quickplay?.shell === 'settings') {
    if (!settingsRoute || to.path === '/settings' || to.path === '/settings/')
      return navigateTo(settingsHome, { replace: true })
    return
  }

  if (settingsRoute)
    return navigateTo('/', { replace: true })
})
