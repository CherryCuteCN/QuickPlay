/**
 * Whether a track needs a paid membership before it can be played.
 *
 * `free` and `required` mean the same thing for every provider. A one-time
 * purchase (a digital album, a single buy) is not a membership.
 */

export const memberships = ['free', 'required'] as const

export type Membership = (typeof memberships)[number]

export function requiresMembership(membership: Membership): boolean {
  return membership === 'required'
}
