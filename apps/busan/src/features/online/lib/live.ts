import { formatPlace, parsePlace, type Place } from './place-link'

export interface Peer {
  id: number
  place: Place
}

/** 움직일 때 알리는 간격(ms) */
const EVERY = 250
const PING = 30_000
const RETRY = [2000, 5000, 15000, 60000]

/**
 * 같은 지도를 보는 사람들과 자리를 주고받는다. 이름이나 글은 보내지 않는다.
 * 서버가 주는 말: {t:'hi', id, peers:[[id, 자리]]}, {t:'at', id, p:자리}, {t:'bye', id}
 */
export class Live {
  state: 'off' | 'joining' | 'on' | 'retry' = 'off'
  me = 0
  readonly peers = new Map<number, Peer>()
  onChange?: () => void
  private ws: WebSocket | null = null
  private tries = 0
  private timer = 0
  private ping = 0
  private sent = ''
  private sentAt = 0

  constructor(private url: string) {}

  start() {
    if (this.ws || this.state === 'joining') return
    clearTimeout(this.timer)
    this.set('joining')
    let ws: WebSocket
    try {
      ws = new WebSocket(this.url)
    } catch {
      return this.again()
    }
    this.ws = ws
    ws.onmessage = (e) => this.ws === ws && this.hear(String(e.data))
    ws.onclose = () => {
      if (this.ws !== ws) return
      this.leave()
      this.again()
    }
    this.ping = window.setInterval(() => ws.readyState === WebSocket.OPEN && ws.send('ping'), PING)
  }

  stop() {
    clearTimeout(this.timer)
    const ws = this.ws
    this.leave()
    ws?.close()
    this.tries = 0
    this.set('off')
  }

  /** 프레임마다 지금 자리를 준다. 움직였을 때만, 간격을 두고 보낸다 */
  tell(p: Place, now: number) {
    if (this.state !== 'on' || now - this.sentAt < EVERY) return
    const s = formatPlace(p)
    if (s === this.sent) return
    this.sent = s
    this.sentAt = now
    this.ws!.send(s)
  }

  private leave() {
    clearInterval(this.ping)
    this.ws = null
    this.sent = ''
    this.peers.clear()
  }

  private again() {
    this.set('retry')
    this.timer = window.setTimeout(
      () => {
        this.state = 'off'
        this.start()
      },
      RETRY[Math.min(this.tries++, RETRY.length - 1)],
    )
  }

  private hear(data: string) {
    if (data === 'pong') return
    let m: { t?: string; id?: number; p?: string; peers?: [number, string][] }
    try {
      m = JSON.parse(data) as typeof m
    } catch {
      return
    }
    const put = (id: number, p: string) => {
      const place = parsePlace(p)
      if (place) this.peers.set(id, { id, place })
    }
    if (m.t === 'hi' && m.id) {
      this.me = m.id
      this.tries = 0
      this.peers.clear()
      for (const [id, p] of m.peers ?? []) put(id, p)
      this.set('on')
    } else if (m.t === 'at' && m.id && m.p) {
      const fresh = !this.peers.has(m.id)
      put(m.id, m.p)
      if (fresh) this.onChange?.()
    } else if (m.t === 'bye' && m.id && this.peers.delete(m.id)) this.onChange?.()
  }

  private set(s: Live['state']) {
    this.state = s
    this.onChange?.()
  }
}
