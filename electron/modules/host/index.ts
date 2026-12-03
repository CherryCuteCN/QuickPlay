import { app, session } from 'electron'
import { installDevContentSecurityPolicy } from './csp.js'
import { registerAppProtocol } from './scheme.js'

export { registerPrivilegedScheme } from './scheme.js'

export function installHost(): void {
  if (app.isPackaged) {
    session.defaultSession.setPermissionCheckHandler(() => false)
    session.defaultSession.setPermissionRequestHandler((_contents, _permission, respond) => respond(false))
  }
  installDevContentSecurityPolicy()
  registerAppProtocol()
}
