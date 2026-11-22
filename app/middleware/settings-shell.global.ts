export default defineNuxtRouteMiddleware((to) => {
  if (import.meta.server)
    return

  const settingsRoute = to.path === '/settings' || to.path.startsWith('/settings/')
  if (window.quickplay?.shell === 'settings') {
    if (!settingsRoute)
      return navigateTo('/settings/appearance', { replace: true })
    return
  }

  if (settingsRoute)
    return navigateTo('/', { replace: true })
})
