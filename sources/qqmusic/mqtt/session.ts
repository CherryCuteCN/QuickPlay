/**
 * MQTT session for one QQ Music QR code.
 *
 * The web login page does not poll an HTTP status API. After
 * `LoginServer.CreateQRCode` it opens `wss://mu.y.qq.com/ws/handshake`
 * (subprotocol `mqtt`) and subscribes to `management.qrcode_login/{qrcodeID}`.
 */

import {
  clientId,
  connectPacket,
  DISCONNECT,
  frameBytes,
  MAX_REDIRECTS,
  MQTT_HOST,
  PacketStream,
  PINGREQ,
  redirectPath,
  send,
  subscribePacket,
} from './codec'

const textDecoder = new TextDecoder()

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
