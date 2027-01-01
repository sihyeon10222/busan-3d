// 같은 지도를 보는 사람들의 자리를 서로에게 전한다. 자리 말고는 받지도 남기지도 않는다
import { DurableObject } from 'cloudflare:workers'

const ROOMS = ['kmou', 'busan']
/** 한 지도에 함께 드는 사람 수. 사람마다 모두에게 전하므로 늘수록 제곱으로 는다 */
const SEATS = 60
/** 한 사람이 이보다 자주(ms) 보내면 버린다. 화면은 250ms마다 보낸다 */
const FASTEST = 100
/** 앱의 place-link.ts가 만드는 모양 그대로만 전한다 */
const PLACE = /^-?\d{1,5}\.\d,-?\d{1,4}\.\d,-?\d{1,5}\.\d,-?\d{1,4}\.\d\d,-?\d\.\d\d(,w)?$/

export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    const room = url.pathname.match(/^\/live\/(\w+)$/)?.[1]
    if (!room) return env.ASSETS.fetch(request)
    if (!ROOMS.includes(room)) return new Response(null, { status: 404 })
    if (request.headers.get('Upgrade') !== 'websocket') return new Response(null, { status: 426 })
    // 다른 사이트가 이 방을 가져다 쓰지 못하게 한다
    if (request.headers.get('Origin') !== url.origin) return new Response(null, { status: 403 })
    return env.ROOM.get(env.ROOM.idFromName(room)).fetch(request)
  },
}

export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env)
    // 살아 있는지 묻는 말에는 잠든 채로 답한다
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'))
  }

  fetch() {
    const all = this.ctx.getWebSockets()
    if (all.length >= SEATS) return new Response(null, { status: 503 })
    const taken = new Set(all.map((w) => w.deserializeAttachment()?.id))
    let id
    do id = 1 + Math.floor(Math.random() * 99999)
    while (taken.has(id))
    const { 0: client, 1: server } = new WebSocketPair()
    this.ctx.acceptWebSocket(server)
    server.serializeAttachment({ id, p: null, t: 0 })
    const peers = all.map((w) => w.deserializeAttachment()).filter((a) => a?.p).map((a) => [a.id, a.p])
    server.send(JSON.stringify({ t: 'hi', id, peers }))
    return new Response(null, { status: 101, webSocket: client })
  }

  webSocketMessage(ws, message) {
    const a = ws.deserializeAttachment()
    const now = Date.now()
    if (typeof message !== 'string' || message.length > 64 || !PLACE.test(message) || now - a.t < FASTEST) return
    ws.serializeAttachment({ id: a.id, p: message, t: now })
    this.tell(ws, { t: 'at', id: a.id, p: message })
  }

  webSocketClose(ws) {
    this.tell(ws, { t: 'bye', id: ws.deserializeAttachment().id })
  }

  webSocketError(ws) {
    this.webSocketClose(ws)
  }

  tell(from, message) {
    const s = JSON.stringify(message)
    for (const w of this.ctx.getWebSockets()) {
      if (w === from) continue
      try {
        w.send(s)
      } catch {
        // 막 끊긴 사람이다
      }
    }
  }
}
