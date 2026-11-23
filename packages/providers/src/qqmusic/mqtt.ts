/**
 * Minimal MQTT 5 client for the QQ Music app QR channel.
 *
 * The web login page does not poll an HTTP status API. After
 * `LoginServer.CreateQRCode` it opens `wss://mu.y.qq.com/ws/handshake`
 * (subprotocol `mqtt`) and subscribes to
 * `management.qrcode_login/{qrcodeID}`. A CONNACK reason of 0x9C or 0x9D
 * carries a server reference; the client reconnects on
 * `/ws/handshake/{server}` and only treats reason 0x00 as connected.
 */

const textEncoder = new TextEncoder()
const textDecoder = new TextDecoder()

const MQTT_HOST = 'wss://mu.y.qq.com'
const MAX_PACKET_BYTES = 1_000_000
const MAX_REDIRECTS = 3

export interface QrPush {
  type: string
  payload: unknown
}

export interface QrMqttHandlers {
  onPush: (push: QrPush) => void
  onError: (error: Error) => void
  onClose: () => void
  /** Fires once the login topic subscription is acknowledged. */
  onReady?: () => void
}

export interface QrMqttSession {
  close: () => void
}

interface DecodedProperties {
  user: Record<string, string>
  serverReference?: string
  keepAlive?: number
}

interface ConnackPacket {
  kind: 'connack'
  reason: number
  serverReference?: string
  keepAlive?: number
}

interface SubackPacket {
  kind: 'suback'
  reasons: number[]
}

interface PublishPacket {
  kind: 'publish'
  user: Record<string, string>
  payload: Uint8Array
}

interface IgnoredPacket {
  kind: 'ignored'
}

type MqttPacket = ConnackPacket | SubackPacket | PublishPacket | IgnoredPacket

class Reader {
  offset = 0

  constructor(private readonly data: Uint8Array) {}

  remaining(): number {
    return this.data.length - this.offset
  }

  u8(): number {
    if (this.offset >= this.data.length) throw new Error('truncated MQTT packet')
    const value = this.data[this.offset]
    this.offset += 1
    return value ?? 0
  }

  u16(): number {
    return (this.u8() << 8) | this.u8()
  }

  u32(): number {
    return this.u16() * 0x10000 + this.u16()
  }

  varint(): number {
    let multiplier = 1
    let value = 0
    for (let i = 0; i < 4; i += 1) {
      const byte = this.u8()
      value += (byte & 0x7f) * multiplier
      if ((byte & 0x80) === 0) return value
      multiplier *= 128
    }
    throw new Error('invalid MQTT variable integer')
  }

  bytes(length: number): Uint8Array {
    if (length < 0 || this.offset + length > this.data.length) throw new Error('truncated MQTT packet')
    const slice = this.data.subarray(this.offset, this.offset + length)
    this.offset += length
    return slice
  }

  string(): string {
    return textDecoder.decode(this.bytes(this.u16()))
  }

  binary(): Uint8Array {
    return this.bytes(this.u16())
  }
}

function encodeVarint(value: number): Uint8Array {
  const bytes: number[] = []
  let rest = value
  do {
    let byte = rest % 128
    rest = Math.floor(rest / 128)
    if (rest > 0) byte |= 0x80
    bytes.push(byte)
  } while (rest > 0)
  return Uint8Array.from(bytes)
}

function encodeString(value: string): Uint8Array {
  const body = textEncoder.encode(value)
  if (body.length > 65535) throw new Error('MQTT string is too long')
  const out = new Uint8Array(2 + body.length)
  out[0] = body.length >> 8
  out[1] = body.length & 0xff
  out.set(body, 2)
  return out
}

function concat(parts: Uint8Array[]): Uint8Array {
  let length = 0
  for (const part of parts) length += part.length
  const out = new Uint8Array(length)
  let offset = 0
  for (const part of parts) {
    out.set(part, offset)
    offset += part.length
  }
  return out
}

function withLength(type: number, body: Uint8Array): Uint8Array {
  return concat([Uint8Array.of(type), encodeVarint(body.length), body])
}

function userProperty(key: string, value: string): Uint8Array {
  return concat([Uint8Array.of(0x26), encodeString(key), encodeString(value)])
}

function connectPacket(qrcodeId: string, clientId: string): Uint8Array {
  const properties = concat([
    Uint8Array.of(0x15),
    encodeString('pass'),
    userProperty('tmeAppID', 'qqmusic'),
    userProperty('business', 'management'),
    userProperty('hashTag', qrcodeId),
    userProperty('clientTag', 'management.user'),
    userProperty('userID', qrcodeId),
  ])
  return withLength(
    0x10,
    concat([
      encodeString('MQTT'),
      Uint8Array.of(5, 0x02, 0x00, 45),
      encodeVarint(properties.length),
      properties,
      encodeString(clientId),
    ]),
  )
}

function subscribePacket(qrcodeId: string): Uint8Array {
  const properties = concat([
    userProperty('authorization', 'tmelogin'),
    userProperty('pubsub', 'unicast'),
  ])
  return withLength(
    0x82,
    concat([
      Uint8Array.of(0x00, 0x01),
      encodeVarint(properties.length),
      properties,
      encodeString(`management.qrcode_login/${qrcodeId}`),
      Uint8Array.of(0x00),
    ]),
  )
}

const DISCONNECT = Uint8Array.of(0xe0, 0x00)
const PINGREQ = Uint8Array.of(0xc0, 0x00)

function tryVarint(buffer: Uint8Array, offset: number): {value: number; size: number} | null {
  let multiplier = 1
  let value = 0
  for (let i = 0; i < 4; i += 1) {
    if (offset + i >= buffer.length) return null
    const byte = buffer[offset + i] ?? 0
    value += (byte & 0x7f) * multiplier
    if ((byte & 0x80) === 0) return {value, size: i + 1}
    multiplier *= 128
  }
  throw new Error('invalid MQTT variable integer')
}

function readProperties(reader: Reader): DecodedProperties {
  const length = reader.varint()
  const end = reader.offset + length
  const user: Record<string, string> = {}
  let serverReference: string | undefined
  let keepAlive: number | undefined
  while (reader.offset < end) {
    const id = reader.varint()
    switch (id) {
      case 0x01:
      case 0x17:
      case 0x19:
      case 0x24:
      case 0x25:
      case 0x28:
      case 0x29:
      case 0x2a:
        reader.u8()
        break
      case 0x13:
      case 0x21:
      case 0x22:
      case 0x23: {
        const value = reader.u16()
        if (id === 0x13) keepAlive = value
        break
      }
      case 0x02:
      case 0x11:
      case 0x18:
      case 0x27:
        reader.u32()
        break
      case 0x0b:
        reader.varint()
        break
      case 0x03:
      case 0x08:
      case 0x12:
      case 0x15:
      case 0x1a:
      case 0x1f:
        reader.string()
        break
      case 0x1c:
        serverReference = reader.string()
        break
      case 0x09:
      case 0x16:
        reader.binary()
        break
      case 0x26: {
        const key = reader.string()
        const value = reader.string()
        if (user[key] === undefined) user[key] = value
        break
      }
      default:
        throw new Error(`unsupported MQTT property ${id}`)
    }
  }
  if (reader.offset !== end) throw new Error('MQTT property length mismatch')
  return {user, serverReference, keepAlive}
}

function parsePacket(first: number, body: Uint8Array): MqttPacket {
  const reader = new Reader(body)
  const type = first >> 4
  if (type === 2) {
    reader.u8()
    const reason = reader.u8()
    const properties: DecodedProperties = reader.remaining() > 0 ? readProperties(reader) : {user: {}}
    return {
      kind: 'connack',
      reason,
      serverReference: properties.serverReference,
      keepAlive: properties.keepAlive,
    }
  }
  if (type === 3) {
    reader.string()
    const qos = (first >> 1) & 0x03
    if (qos > 0) reader.u16()
    const properties = readProperties(reader)
    return {kind: 'publish', user: properties.user, payload: reader.bytes(reader.remaining())}
  }
  if (type === 9) {
    reader.u16()
    readProperties(reader)
    const reasons: number[] = []
    while (reader.remaining() > 0) reasons.push(reader.u8())
    return {kind: 'suback', reasons}
  }
  return {kind: 'ignored'}
}

function send(socket: WebSocket, bytes: Uint8Array): void {
  const buffer = new ArrayBuffer(bytes.byteLength)
  new Uint8Array(buffer).set(bytes)
  socket.send(buffer)
}

class PacketStream {
  private buffer: Uint8Array = new Uint8Array(0)

  push(chunk: Uint8Array): MqttPacket[] {
    this.buffer = concat([this.buffer, chunk])
    const packets: MqttPacket[] = []
    while (this.buffer.length >= 2) {
      const header = tryVarint(this.buffer, 1)
      if (!header) return packets
      const total = 1 + header.size + header.value
      if (header.value > MAX_PACKET_BYTES) throw new Error('MQTT packet is too large')
      if (this.buffer.length < total) return packets
      packets.push(parsePacket(this.buffer[0] ?? 0, this.buffer.subarray(1 + header.size, total)))
      this.buffer = this.buffer.subarray(total)
    }
    return packets
  }
}

function redirectPath(path: string, serverReference: string): string {
  const parts = path.replace(/\/+$/, '').split('/')
  const last = parts[parts.length - 1] ?? ''
  if (last.includes(':')) {
    parts[parts.length - 1] = serverReference
    return parts.join('/')
  }
  return `${path.replace(/\/+$/, '')}/${serverReference}`
}

async function frameBytes(data: unknown): Promise<Uint8Array> {
  if (data instanceof ArrayBuffer) return new Uint8Array(data)
  if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
  if (typeof Blob !== 'undefined' && data instanceof Blob) return new Uint8Array(await data.arrayBuffer())
  throw new Error('QQ Music QR channel returned a non-binary frame')
}

function clientId(): string {
  return `${Date.now()}${Math.floor(1000 + Math.random() * 9000)}`
}

/** Subscribe to one QR code and push server events until `close()`. */
export function openQrMqtt(qrcodeId: string, handlers: QrMqttHandlers): QrMqttSession {
  if (typeof WebSocket === 'undefined') {
    handlers.onError(new Error('QQ Music QR channel is unavailable'))
    handlers.onClose()
    return {close() {}}
  }

  const id = clientId()
  let path = '/ws/handshake'
  let redirects = 0
  let current: WebSocket | null = null
  let ping: ReturnType<typeof setInterval> | null = null
  let failed = false
  let userClosed = false
  let ready = false

  const clearPing = () => {
    if (ping) clearInterval(ping)
    ping = null
  }

  const notifyClose = () => {
    handlers.onClose()
  }

  const fail = (error: Error) => {
    if (failed || userClosed) return
    failed = true
    clearPing()
    const socket = current
    current = null
    handlers.onError(error)
    try {
      socket?.close()
    } catch {
      // The socket is already going away.
    }
    if (!socket) notifyClose()
  }

  const startPing = (socket: WebSocket, keepAlive: number) => {
    clearPing()
    const timer = setInterval(() => {
      if (socket.readyState === WebSocket.OPEN) send(socket, PINGREQ)
    }, Math.max(keepAlive - 10, 10) * 1000)
    if (typeof timer === 'object' && timer && 'unref' in timer) timer.unref()
    ping = timer
  }

  const start = (nextPath: string) => {
    const socket = new WebSocket(`${MQTT_HOST}${nextPath}`, ['mqtt'])
    current = socket
    socket.binaryType = 'arraybuffer'
    const stream = new PacketStream()
    let ignore = false

    const superseded = () => ignore || current !== socket

    socket.addEventListener('open', () => {
      if (superseded()) return
      send(socket, connectPacket(qrcodeId, id))
    })

    socket.addEventListener('message', (event) => {
      void (async () => {
        if (superseded()) return
        try {
          const packets = stream.push(await frameBytes(event.data))
          for (const packet of packets) {
            if (superseded()) return
            if (packet.kind === 'connack') {
              const redirected = packet.reason === 0x9c || packet.reason === 0x9d
              if (redirected && packet.serverReference) {
                if (redirects >= MAX_REDIRECTS) {
                  fail(new Error('QQ Music QR channel redirected too many times'))
                  return
                }
                redirects += 1
                path = redirectPath(path, packet.serverReference)
                ignore = true
                clearPing()
                start(path)
                socket.close()
                return
              }
              if (packet.reason !== 0) {
                fail(new Error(`QQ Music QR channel refused the connection (${packet.reason})`))
                return
              }
              send(socket, subscribePacket(qrcodeId))
              startPing(socket, packet.keepAlive ?? 45)
              continue
            }
            if (packet.kind === 'suback') {
              if (packet.reasons.some((reason) => reason >= 0x80)) {
                fail(new Error('QQ Music QR channel rejected the subscription'))
                return
              }
              if (!ready) {
                ready = true
                handlers.onReady?.()
              }
              continue
            }
            if (packet.kind === 'publish') {
              let payload: unknown = {}
              if (packet.payload.length > 0) {
                try {
                  payload = JSON.parse(textDecoder.decode(packet.payload))
                } catch {
                  payload = {}
                }
              }
              handlers.onPush({type: packet.user.type ?? '', payload})
            }
          }
        } catch (error) {
          fail(error instanceof Error ? error : new Error('QQ Music QR channel failed'))
        }
      })()
    })

    socket.addEventListener('error', () => {
      if (superseded()) return
      fail(new Error('QQ Music QR channel failed'))
    })

    socket.addEventListener('close', () => {
      if (ignore || current !== socket) return
      current = null
      clearPing()
      if (userClosed || failed) {
        notifyClose()
        return
      }
      failed = true
      handlers.onError(new Error('QQ Music QR channel closed'))
      notifyClose()
    })
  }

  start(path)

  return {
    close() {
      if (userClosed || failed) return
      userClosed = true
      clearPing()
      const socket = current
      current = null
      if (socket && socket.readyState === WebSocket.OPEN) {
        try {
          send(socket, DISCONNECT)
        } catch {
          // Closing anyway.
        }
      }
      try {
        socket?.close()
      } catch {
        // Already closed.
      }
      if (!socket) notifyClose()
    },
  }
}
