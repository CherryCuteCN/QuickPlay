import { installDevContentSecurityPolicy } from './csp.js'
import { registerAppProtocol } from './scheme.js'

export { registerPrivilegedScheme } from './scheme.js'

export function installHost(): void {
  installDevContentSecurityPolicy()
  registerAppProtocol()
}
