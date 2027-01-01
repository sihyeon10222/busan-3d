import { text } from './messages'
import { inside } from './walk'
import { FONT, paintAtlas, type Atlas, type Cell } from './sign-atlas'

const [DEEP, GREEN, AMBER, PALE] = ['#04110d', '#3fe08a', '#ffb347', '#cfe6e0']
/** 조종대 화면의 크기(화소). 실제 화면은 0.74 x 0.416m */
const SCREEN = { w: 512, h: 288 }
/** 레이더 둥근 화면의 지름(화소)과, 화면 가운데에서 왼쪽으로 치우친 만큼 */
export const SCOPE = { size: 264, shift: 104, ...SCREEN }
/** 레이더의 거리 눈금(해리) */
export const RANGES = [3, 6, 12]

const say = (g: CanvasRenderingContext2D, s: string, x: number, y: number, px: number, color: string, align: CanvasTextAlign = 'left', weight = 600) => {
  g.font = `${weight} ${px}px ${FONT}`
  g.textAlign = align
  g.textBaseline = 'alphabetic'
  g.fillStyle = color
  g.fillText(s, x, y)
}
const back = (g: CanvasRenderingContext2D, w: number, h: number, color: string) => {
  g.fillStyle = color
  g.fillRect(0, 0, w, h)
}

/** 부두 둘레의 땅 모양(부두가 원점, 북쪽이 위, 1 = 1해리쯤). 어림으로 그린 것이라 항해에 쓸 수 없다 */
const LANDS = [
  // 섬(부두가 있는 곳)
  [0.02, -0.16, 0.12, -0.2, 0.24, -0.06, 0.3, 0.1, 0.2, 0.22, 0.08, 0.12],
  // 영도 쪽
  [-0.3, -1.4, 0.2, -0.75, 0.02, -0.35, -0.35, 0.2, -0.6, 1.1, -1.5, 1.6, -2.2, 0.2, -1.6, -1.2],
  // 건너편의 부두와 뭍
  [0.5, -1.0, 1.3, -1.2, 1.7, -0.7, 2.6, -0.9, 3.4, -2.4, 0.6, -3.2, -0.4, -2.0],
  // 먼 곶
  [2.2, 0.5, 2.7, 0.3, 2.9, 0.8, 2.5, 1.2],
]
const pairs = (l: number[]) => Array.from({ length: l.length / 2 }, (_, i) => [l[i * 2], l[i * 2 + 1]])
const trace = (g: CanvasRenderingContext2D, land: number[], cx: number, cy: number, k: number, wobble = 0) => {
  g.beginPath()
  const n = land.length / 2
  const at = (i: number, o: number) => land[(((i % n) + n) % n) * 2 + o]
  for (let i = 0; i <= n * 8; i++) {
    // 점들을 둥글게 잇고(캣멀롬) 가장자리를 조금 흔든다
    const j = Math.floor(i / 8)
    const f = i / 8 - j
    const [x, y] = [0, 1].map((o) => {
      const [p, q, r, t] = [at(j - 1, o), at(j, o), at(j + 1, o), at(j + 2, o)]
      return 0.5 * (2 * q + (r - p) * f + (2 * p - 5 * q + 4 * r - t) * f * f + (3 * q - p - 3 * r + t) * f ** 3) + Math.sin(i * 2.1 + o * 1.3) * wobble
    })
    if (i) g.lineTo(cx + x * k, cy + y * k)
    else g.moveTo(cx + x * k, cy + y * k)
  }
  g.closePath()
}

const radarFrame = (heading: number) => (g: CanvasRenderingContext2D, w: number, h: number) => {
  back(g, w, h, DEEP)
  const [cx, cy, r] = [w / 2 - SCOPE.shift, h / 2, SCOPE.size / 2]
  g.strokeStyle = 'rgba(63,224,138,0.5)'
  g.lineWidth = 1.5
  g.beginPath()
  g.arc(cx, cy, r + 3, 0, 7)
  g.stroke()
  for (let i = 0; i < 36; i++) {
    const a = (i * Math.PI) / 18
    const long = i % 3 ? 5 : 10
    g.beginPath()
    g.moveTo(cx + Math.sin(a) * (r + 3), cy - Math.cos(a) * (r + 3))
    g.lineTo(cx + Math.sin(a) * (r + 3 - long), cy - Math.cos(a) * (r + 3 - long))
    g.stroke()
  }
  const x = cx + r + 26
  text.radar.lines.forEach(([k, v], i) => {
    say(g, k, x, 42 + i * 34, 17, 'rgba(207,230,224,0.6)')
    say(g, k === 'HDG' ? heading.toFixed(1).padStart(5, '0') : v, w - 18, 42 + i * 34, 20, i ? PALE : GREEN, 'right', 700)
  })
  g.strokeStyle = 'rgba(63,224,138,0.35)'
  g.strokeRect(x - 10, 14, w - x - 2, h - 28)
}
/** 레이더의 상: 땅의 가장자리와 배 몇 척이 번져 보인다 */
const echoes = (range: number) => (g: CanvasRenderingContext2D, w: number) => {
  const c = w / 2
  g.beginPath()
  g.arc(c, c, c, 0, 7)
  g.clip()
  const k = c / range
  for (const land of LANDS) {
    trace(g, land, c, c, k, 0.03)
    g.save()
    g.clip()
    g.strokeStyle = 'rgba(120,235,120,0.16)'
    for (let i = 0; i < 260; i++) {
      const a = i * 2.39996
      const r = c * Math.sqrt(i / 260)
      g.lineWidth = 2 + (i % 4)
      g.beginPath()
      g.arc(c, c, r, a, a + 0.3)
      g.stroke()
    }
    g.restore()
    trace(g, land, c, c, k, 0.03)
    g.strokeStyle = 'rgba(170,245,120,0.85)'
    g.lineWidth = 3.4
    g.stroke()
  }
  g.fillStyle = '#d6f59a'
  for (const [x, y] of [
    [1.2, 0.9],
    [2.0, -0.2],
    [0.9, 2.1],
    [-0.4, 3.0],
    [3.6, 1.6],
    [5.2, 3.8],
  ]) {
    const a = Math.atan2(y, x)
    g.save()
    g.translate(c + x * k, c + y * k)
    g.rotate(a + Math.PI / 2)
    g.fillRect(-4.5, -2, 9, 4)
    g.restore()
  }
  g.strokeStyle = 'rgba(63,224,138,0.32)'
  g.lineWidth = 1.2
  for (let i = 1; i <= 3; i++) {
    g.beginPath()
    g.arc(c, c, (c * i) / 3 - 1, 0, 7)
    g.stroke()
  }
  g.strokeStyle = 'rgba(63,224,138,0.75)'
  g.beginPath()
  g.moveTo(c, c)
  g.lineTo(c, 0)
  g.stroke()
  say(g, `${range} NM`, c, w - 12, 19, AMBER, 'center', 700)
}
/** 도는 빛줄기: 앞이 밝고 뒤로 서서히 스러진다 */
const sweep = (g: CanvasRenderingContext2D, w: number) => {
  const c = w / 2
  for (let i = 0; i < 60; i++) {
    g.fillStyle = `rgba(110,255,160,${0.34 * (1 - i / 60) ** 2})`
    g.beginPath()
    g.moveTo(c, c)
    g.arc(c, c, c, -Math.PI / 2 - ((i + 1) * Math.PI) / 110, -Math.PI / 2 - (i * Math.PI) / 110 + 0.004)
    g.fill()
  }
  g.strokeStyle = 'rgba(190,255,205,0.95)'
  g.lineWidth = 2
  g.beginPath()
  g.moveTo(c, c)
  g.lineTo(c, 0)
  g.stroke()
}

/** 해도 바탕: 물의 깊이와 땅. screen이면 전자 해도의 색, 아니면 종이 해도의 색 */
const chart = (screen: boolean) => (g: CanvasRenderingContext2D, w: number, h: number) => {
  const [sea, mid, shoal, land, edge] = screen
    ? ['#7fa9c9', '#9cc3dd', '#bcdcec', '#c9b56b', '#5c5130']
    : ['#fbfaf4', '#e4eff2', '#cbe2ea', '#efe0ae', '#6b5a33']
  back(g, w, h, sea)
  const [cx, cy, k] = [w * 0.43, h * 0.5, h * 0.22]
  for (const [color, grow] of [
    [mid, k * 0.5],
    [shoal, k * 0.2],
  ] as const) {
    g.strokeStyle = g.fillStyle = color
    g.lineWidth = grow
    g.lineJoin = 'round'
    for (const l of LANDS) {
      trace(g, l, cx, cy, k, 0.02)
      g.fill()
      g.stroke()
    }
  }
  for (const l of LANDS) {
    trace(g, l, cx, cy, k, 0.02)
    g.fillStyle = land
    g.fill()
    g.strokeStyle = edge
    g.lineWidth = 1.6
    g.stroke()
  }
  // 수심
  g.globalAlpha = screen ? 0.55 : 0.8
  for (let i = 0; i < 90; i++) {
    const x = ((i * 0.618034) % 1) * w
    const y = ((i * 0.754878) % 1) * h
    const far = Math.hypot(x - cx, y - cy) / h
    g.font = `500 ${screen ? 10 : 12}px ${FONT}`
    g.fillStyle = '#24404f'
    g.textAlign = 'center'
    // 땅 위와 테두리, 제목의 자리는 비운다
    if (LANDS.some((l) => inside(pairs(l), (x - cx) / k, (y - cy) / k))) continue
    if (!screen && (x < 40 || x > w - 40 || y < 40 || y > h - 40 || (y > h - 96 && x < 360))) continue
    g.fillText(String(Math.round(8 + far * 34 + ((i * 7) % 9))), x, y)
  }
  g.globalAlpha = 1
  // 격자와 항로
  g.strokeStyle = screen ? 'rgba(20,50,70,0.35)' : 'rgba(60,60,60,0.4)'
  g.lineWidth = 1
  for (let i = 1; i < 6; i++) {
    g.strokeRect((w * i) / 6, -2, 0.01, h + 4)
    if (i < 4) g.strokeRect(-2, (h * i) / 4, w + 4, 0.01)
  }
  g.setLineDash(screen ? [] : [9, 5])
  g.strokeStyle = screen ? '#d2362b' : '#7a2a80'
  g.lineWidth = screen ? 2.4 : 2
  g.beginPath()
  g.moveTo(cx, cy + 2)
  g.lineTo(cx + k * 0.9, cy + k * 0.75)
  g.lineTo(cx + k * 1.5, cy + k * 2.6)
  g.stroke()
  g.setLineDash([])
  if (screen) {
    g.fillStyle = 'rgba(8,20,26,0.86)'
    g.fillRect(w - 142, 0, 142, h)
    text.chart.lines.forEach(([a, b], i) => {
      say(g, a, w - 130, 26 + i * 34, 13, 'rgba(207,230,224,0.6)')
      say(g, b, w - 10, 42 + i * 34, 16, i ? PALE : AMBER, 'right', 700)
    })
    g.strokeStyle = '#111'
    g.lineWidth = 2
    for (const r of [6, 9]) {
      g.beginPath()
      g.arc(cx, cy, r, 0, 7)
      g.stroke()
    }
  } else {
    // 나침도와 테두리의 눈금
    g.strokeStyle = 'rgba(122,42,128,0.75)'
    const [rx, ry, r] = [w * 0.89, h * 0.8, h * 0.13]
    for (let i = 0; i < 72; i++) {
      const a = (i * Math.PI) / 36
      const long = i % 6 ? (i % 2 ? 4 : 7) : 13
      g.beginPath()
      g.moveTo(rx + Math.sin(a) * r, ry - Math.cos(a) * r)
      g.lineTo(rx + Math.sin(a) * (r - long), ry - Math.cos(a) * (r - long))
      g.stroke()
    }
    g.beginPath()
    g.moveTo(rx, ry + r * 0.7)
    g.lineTo(rx, ry - r * 0.7)
    g.lineTo(rx - 5, ry - r * 0.5)
    g.moveTo(rx, ry - r * 0.7)
    g.lineTo(rx + 5, ry - r * 0.5)
    g.stroke()
    g.strokeStyle = '#333'
    g.lineWidth = 2
    g.strokeRect(12, 12, w - 24, h - 24)
    g.lineWidth = 5
    g.setLineDash([22, 22])
    g.strokeRect(17, 17, w - 34, h - 34)
    g.setLineDash([])
    say(g, text.chart.paper, 40, h - 62, 25, '#2b2b2b', 'left', 700)
  }
}

const info = (heading: number) => (g: CanvasRenderingContext2D, w: number, h: number) => {
  back(g, w, h, '#0a1418')
  text.conning.lines.forEach(([k, v, unit], i) => {
    const [x, y] = [14 + (i % 3) * 164, 14 + Math.floor(i / 3) * 90]
    g.fillStyle = '#13242b'
    g.beginPath()
    g.roundRect(x, y, 156, 80, 6)
    g.fill()
    say(g, k, x + 10, y + 22, 14, 'rgba(207,230,224,0.6)')
    say(g, i ? v : heading.toFixed(1).padStart(5, '0'), x + 146 - (unit ? 26 : 0), y + 62, 33, i === 0 ? AMBER : PALE, 'right', 700)
    if (unit) say(g, unit, x + 146, y + 62, 14, 'rgba(207,230,224,0.6)', 'right')
  })
}

/** 둥근 계기의 눈금판. 바늘은 따로 얹는다. from~to = 눈금의 각(도, 위가 0, 시계 방향) */
const gauge =
  (title: string, marks: string[], from: number, to: number, sides = false) =>
  (g: CanvasRenderingContext2D, w: number) => {
    const c = w / 2
    g.beginPath()
    g.arc(c, c, c - 1, 0, 7)
    g.fillStyle = '#0d1012'
    g.fill()
    const at = (t: number) => ((from + (to - from) * t) * Math.PI) / 180
    const ticks = (marks.length - 1) * 5
    for (let i = 0; i <= ticks; i++) {
      const a = at(i / ticks)
      const big = i % 5 === 0
      g.strokeStyle = sides && i !== ticks / 2 ? (i < ticks / 2 ? '#ff5a4d' : '#46d97e') : PALE
      g.lineWidth = big ? 4 : 2
      g.beginPath()
      g.moveTo(c + Math.sin(a) * (c - 8), c - Math.cos(a) * (c - 8))
      g.lineTo(c + Math.sin(a) * (c - (big ? 24 : 17)), c - Math.cos(a) * (c - (big ? 24 : 17)))
      g.stroke()
    }
    marks.forEach((m, i) => {
      const a = at(i / (marks.length - 1))
      say(g, m, c + Math.sin(a) * (c - 41), c - Math.cos(a) * (c - 41) + 7, 19, PALE, 'center', 700)
    })
    say(g, title, c, c + w * 0.24, 17, 'rgba(207,230,224,0.75)', 'center')
  }

export const bridgeCells = (heading: number): Cell[] => [
  { name: 'radar', w: SCREEN.w, h: SCREEN.h, paint: radarFrame(heading) },
  ...RANGES.map((r) => ({ name: `echo-${r}`, w: SCOPE.size, h: SCOPE.size, paint: echoes(r) })),
  { name: 'sweep', w: SCOPE.size, h: SCOPE.size, paint: sweep },
  { name: 'ecdis', w: SCREEN.w, h: SCREEN.h, paint: chart(true) },
  { name: 'info', w: SCREEN.w, h: SCREEN.h, paint: info(heading) },
  { name: 'paper', w: 860, h: 516, paint: chart(false) },
  { name: 'rudder', w: 176, h: 176, paint: gauge(text.dials.rudder, ['30', '15', '0', '15', '30'], -120, 120, true) },
  { name: 'rpm', w: 176, h: 176, paint: gauge(text.dials.rpm, ['0', '50', '100', '150'], -120, 120) },
  { name: 'wind', w: 176, h: 176, paint: gauge(text.dials.wind, ['0', '10', '20', '30'], -120, 120) },
  { name: 'heel', w: 176, h: 176, paint: gauge(text.dials.heel, ['40', '20', '0', '20', '40'], -100, 100, true) },
  {
    name: 'needle',
    w: 24,
    h: 176,
    paint: (g, w, h) => {
      g.fillStyle = '#ff7a2e'
      g.beginPath()
      g.moveTo(w / 2, 24)
      g.lineTo(w / 2 + 4, h / 2 + 18)
      g.lineTo(w / 2 - 4, h / 2 + 18)
      g.fill()
      g.beginPath()
      g.arc(w / 2, h / 2, 9, 0, 7)
      g.fillStyle = '#2a2f33'
      g.fill()
    },
  },
  {
    name: 'heading',
    w: 340,
    h: 158,
    paint: (g, w, h) => {
      back(g, w, h, '#071013')
      // 방위 띠: 1도에 9화소
      for (let d = -20; d <= 20; d++) {
        const deg = Math.round(heading) + d
        const x = w / 2 + (deg - heading) * 9
        g.fillStyle = PALE
        g.fillRect(x - 1, 14, 2, deg % 5 ? 10 : 20)
        if (deg % 10 === 0) say(g, String((deg + 360) % 360).padStart(3, '0'), x, 54, 17, PALE, 'center')
      }
      g.fillStyle = AMBER
      g.fillRect(w / 2 - 1.5, 6, 3, 34)
      say(g, `${heading.toFixed(1).padStart(5, '0')}°`, w / 2, 124, 54, AMBER, 'center', 700)
      say(g, text.dials.heading, w / 2, 146, 15, 'rgba(207,230,224,0.6)', 'center')
    },
  },
]
export const BRIDGE_SIZE = 1536

/** 선교의 화면과 계기 그림. heading = 이물이 보는 방위(도) */
export const createBridgeAtlas = (small: boolean, heading: number): Atlas => paintAtlas(bridgeCells(heading), BRIDGE_SIZE, small ? 0.5 : 1)
