import { Resolver } from 'node:dns/promises'
import { request, type RequestOptions } from 'node:https'
import { networkInterfaces } from 'node:os'
import { BlockList, isIPv4 } from 'node:net'
import type { IncomingMessage } from 'node:http'
import { checkServerIdentity } from 'node:tls'

const disallowed = new BlockList()
for (const [address, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24],
  ['203.0.113.0', 24], ['224.0.0.0', 3],
] as const)
  disallowed.addSubnet(address, bits)

export function isPublicAddress(address: string): boolean {
  return isIPv4(address) && !disallowed.check(address)
}

const NETWORK_LIMIT = 16
export const JSON_LIMIT = 256 * 1024
interface RequestPool {
  active: number
  limit: number
}

interface PinnedRequest {
  headers: RequestOptions['headers']
  method?: string
  body?: Uint8Array
}

const providerPool: RequestPool = { active: 0, limit: NETWORK_LIMIT }
const publicPool: RequestPool = { active: 0, limit: 8 }

async function lookupPublicAddress(hostname: string, signal: AbortSignal): Promise<string> {
  const resolver = new Resolver({ timeout: 1500, tries: 2 })
  const cancel = () => resolver.cancel()
  signal.throwIfAborted()
  signal.addEventListener('abort', cancel, { once: true })
  try {
    const addresses = await resolver.resolve4(`${hostname}.`)
    const address = addresses[0]
    const local = Object.values(networkInterfaces()).flat().map(entry => entry?.address)
    if (!address || addresses.some(value => !isPublicAddress(value) || local.includes(value)))
      throw new Error('Plugin destination requires public IPv4 addresses')
    return address
  }
  finally {
    signal.removeEventListener('abort', cancel)
  }
}

function requestPinned(url: URL, address: string, options: PinnedRequest, signal: AbortSignal): Promise<IncomingMessage> {
  return new Promise((resolve, reject) => {
    // Connect to the checked IP directly and verify TLS against the declared host.
    const client = request({
      hostname: address,
      port: 443,
      servername: url.hostname,
      checkServerIdentity: (_host, certificate) => checkServerIdentity(url.hostname, certificate),
      rejectUnauthorized: true,
      path: `${url.pathname}${url.search}`,
      method: options.method,
      headers: { ...options.headers, host: url.hostname, 'accept-encoding': 'identity' },
      agent: false,
      maxHeaderSize: 8192,
      signal,
    }, resolve)
    client.once('error', reject)
    client.setTimeout(10_000, () => client.destroy(new Error('Plugin request timed out')))
    client.end(options.body)
  })
}

async function openPinnedResponse(
  url: URL,
  options: PinnedRequest,
  timeout: number,
  cancellation: AbortSignal,
  pool: RequestPool,
): Promise<IncomingMessage> {
  if (url.protocol !== 'https:' || url.port || url.username || url.password)
    throw new Error('Invalid plugin destination')
  if (pool.active >= pool.limit)
    throw new Error('Too many plugin requests')
  const signal = AbortSignal.any([cancellation, AbortSignal.timeout(timeout)])
  pool.active += 1
  try {
    const address = await lookupPublicAddress(url.hostname, signal)
    const response = await requestPinned(url, address, options, signal)
    response.once('close', () => { pool.active -= 1 })
    return response
  }
  catch (error) {
    pool.active -= 1
    throw error
  }
}

export function openPluginResponse(
  url: URL,
  headers: RequestOptions['headers'],
  timeout: number,
  cancellation: AbortSignal,
): Promise<IncomingMessage> {
  return openPinnedResponse(url, { headers }, timeout, cancellation, providerPool)
}

export function openPublicResponse(
  url: URL,
  options: PinnedRequest,
  cancellation: AbortSignal,
): Promise<IncomingMessage> {
  return openPinnedResponse(url, options, 10_000, cancellation, publicPool)
}

export async function getPluginJson(url: URL, cancellation: AbortSignal): Promise<unknown> {
  const response = await openPluginResponse(url, { accept: 'application/json' }, 8000, cancellation)
  try {
    if (response.statusCode !== 200
      || response.headers['content-type']?.split(';')[0]?.trim().toLowerCase() !== 'application/json'
      || (response.headers['content-encoding'] && response.headers['content-encoding'] !== 'identity')
      || Number(response.headers['content-length']) > JSON_LIMIT)
      throw new Error('Invalid plugin JSON response')

    const chunks: Buffer[] = []
    let size = 0
    for await (const chunk of response as AsyncIterable<Buffer>) {
      size += chunk.length
      if (size > JSON_LIMIT)
        throw new Error('Plugin response too large')
      chunks.push(chunk)
    }
    cancellation.throwIfAborted()
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks, size))) as unknown
  }
  finally {
    response.destroy()
  }
}
