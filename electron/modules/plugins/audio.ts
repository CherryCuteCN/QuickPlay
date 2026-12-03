import { randomBytes } from 'node:crypto'
import { PLUGIN_SONG_ID, type PluginStream } from '@quickplay/plugins'
import { pluginAudioResponse, type ActivePlugin, type MusicPluginManifest } from '@quickplay/plugins/host'
import { PLUGIN_AUDIO_HOST } from './contract.js'

const TOKEN_LIMIT = 256
const TOKEN_LIFETIME = 12 * 60 * 60 * 1000

interface AudioTicket {
  active: ActivePlugin<MusicPluginManifest>
  song: string
  expires: number
}

const tickets = new Map<string, AudioTicket>()

export function pluginStream(active: ActivePlugin<MusicPluginManifest>, song: string): PluginStream | null {
  if (!PLUGIN_SONG_ID.test(song) || active.signal.aborted)
    return null
  const now = Date.now()
  for (const [id, entry] of tickets) {
    if (entry.expires < now || entry.active.signal.aborted)
      tickets.delete(id)
  }
  let token = [...tickets].find(([, entry]) => entry.active.signal === active.signal && entry.song === song)?.[0]
  if (!token) {
    if (tickets.size >= TOKEN_LIMIT)
      tickets.delete(tickets.keys().next().value!)
    token = randomBytes(24).toString('hex')
  }
  tickets.delete(token)
  tickets.set(token, { active, song, expires: now + TOKEN_LIFETIME })
  const { quality } = active.manifest.capabilities.musicProvider
  return {
    url: `app://${PLUGIN_AUDIO_HOST}/${token}`,
    target: quality,
    delivered: quality,
    available: [quality],
  }
}

export async function servePluginAudio(request: Request, url: URL): Promise<Response> {
  if (request.method !== 'GET' || url.search || url.hash || !/^\/[0-9a-f]{48}$/.test(url.pathname))
    return new Response(null, { status: 404 })
  const ticket = tickets.get(url.pathname.slice(1))
  if (!ticket || ticket.expires < Date.now() || ticket.active.signal.aborted)
    return new Response(null, { status: 404 })
  return pluginAudioResponse(ticket.active, ticket.song, request.headers.get('range'), request.signal)
}
