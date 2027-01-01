import { CanvasTexture, LinearFilter, LinearMipmapLinearFilter, SRGBColorSpace } from 'three/webgpu'
import { text } from './messages'
import type { Rect } from './sheets'

/** 그림판의 한 칸: 이름, 폭과 높이(큰 판의 화소), 그리는 함수 */
export interface Cell {
  name: string
  w: number
  h: number
  paint(g: CanvasRenderingContext2D, w: number, h: number): void
}
export interface Atlas {
  texture: CanvasTexture
  rects: Record<string, Rect>
}

export const FONT = "'Pretendard', 'Apple SD Gothic Neo', 'Noto Sans KR', 'Malgun Gothic', system-ui, sans-serif"
/** 칸 사이의 틈(화소). 멀리서 이웃 칸의 색이 번져 들지 않게 한다 */
const GAP = 8

export type Shelf = { x: number; y: number }[]
/** 높은 것부터 줄에 채운다. 앞줄에 남은 폭이 있으면 거기에 먼저 넣는다. 들어가지 않으면 null */
export const packCells = (cells: { w: number; h: number }[], size: number, gap = GAP): Shelf | null => {
  const at: Shelf = cells.map(() => ({ x: 0, y: 0 }))
  const rows: { x: number; y: number }[] = []
  let bottom = gap
  for (const i of cells.map((_, k) => k).sort((a, b) => cells[b].h - cells[a].h)) {
    const c = cells[i]
    let row = rows.find((r) => r.x + c.w + gap <= size)
    if (!row) {
      if (bottom + c.h + gap > size || c.w + gap * 2 > size) return null
      rows.push((row = { x: gap, y: bottom }))
      bottom += c.h + gap
    }
    at[i] = { x: row.x, y: row.y }
    row.x += c.w + gap
  }
  return at
}

/** 칸들을 그림 한 장에 그린다. scale = 1이면 큰 판, 0.5면 절반(작은 그림을 쓰는 단계) */
export const paintAtlas = (cells: Cell[], size: number, scale: number): Atlas => {
  const at = packCells(cells, size)
  if (!at) throw new Error('표지 그림판이 넘친다')
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size * scale
  const g = canvas.getContext('2d')!
  g.scale(scale, scale)
  const rects: Record<string, Rect> = {}
  cells.forEach((c, i) => {
    g.save()
    g.translate(at[i].x, at[i].y)
    g.beginPath()
    g.rect(0, 0, c.w, c.h)
    g.clip()
    c.paint(g, c.w, c.h)
    g.restore()
    rects[c.name] = [at[i].x / size, at[i].y / size, c.w / size, c.h / size]
  })
  return { texture: canvasTexture(canvas), rects }
}

export const canvasTexture = (canvas: HTMLCanvasElement) => {
  const t = new CanvasTexture(canvas)
  t.colorSpace = SRGBColorSpace
  t.flipY = false
  t.generateMipmaps = true
  t.minFilter = LinearMipmapLinearFilter
  t.magFilter = LinearFilter
  t.anisotropy = 8
  return t
}

const NAVY = '#16355c'
const INK = '#20262b'

const say = (
  g: CanvasRenderingContext2D,
  s: string,
  x: number,
  y: number,
  px: number,
  weight = 600,
  color = INK,
  align: CanvasTextAlign = 'left',
  fit?: number,
) => {
  g.font = `${weight} ${px}px ${FONT}`
  g.fillStyle = color
  g.textAlign = align
  g.textBaseline = 'alphabetic'
  g.fillText(s, x, y, fit)
}
const round = (g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number, color: string) => {
  g.fillStyle = color
  g.beginPath()
  g.roundRect(x, y, w, h, r)
  g.fill()
}

/** 사람 그림(화장실 표지). woman이면 치마 */
const person = (g: CanvasRenderingContext2D, x: number, y: number, s: number, woman: boolean, color: string) => {
  g.save()
  g.translate(x, y)
  g.scale(s, s)
  g.fillStyle = g.strokeStyle = color
  g.lineCap = 'round'
  g.beginPath()
  g.arc(0, 11, 10, 0, 7)
  g.fill()
  g.beginPath()
  if (woman) {
    g.moveTo(-9, 26)
    g.lineTo(9, 26)
    g.lineTo(23, 74)
    g.lineTo(-23, 74)
  } else g.roundRect(-15, 25, 30, 44, 6)
  g.fill()
  g.lineWidth = 8
  for (const k of [-1, 1]) {
    g.beginPath()
    g.moveTo(k * (woman ? 11 : 18), 30)
    g.lineTo(k * (woman ? 24 : 20), 62)
    g.stroke()
    g.lineWidth = woman ? 9 : 12
    g.beginPath()
    g.moveTo(k * 7.5, 68)
    g.lineTo(k * 7.5, 106)
    g.stroke()
    g.lineWidth = 8
  }
  g.restore()
}

/** 문 옆 표지의 바탕: 옅은 금속 판, 위에 남색 띠 */
const plate = (g: CanvasRenderingContext2D, w: number, h: number) => {
  round(g, 0, 0, w, h, 7, '#8d9499')
  round(g, 1.5, 1.5, w - 3, h - 3, 6, '#eceeee')
  g.fillStyle = NAVY
  g.beginPath()
  g.roundRect(1.5, 1.5, w - 3, 26, [6, 6, 0, 0])
  g.fill()
}

/** 게시판에 붙은 종이: 제목 띠, 본문 줄, 그림 하나. 내용은 모두 꾸며 낸 예시다 */
const poster = (k: number) => (g: CanvasRenderingContext2D, w: number, h: number) => {
  const p = text.posters[k]
  const [bg, main, soft] = [
    ['#f7f5ee', '#1d4f8c', '#a9c4e4'],
    ['#fdf3df', '#c2541c', '#f1c48f'],
    ['#eef6f1', '#1f6b4a', '#a6d3bb'],
    ['#ffffff', '#23282d', '#c9ced2'],
    ['#eaf1f8', '#173a5e', '#8fb3d6'],
    ['#fbeff0', '#9c2741', '#e6acb8'],
    ['#f4f4f2', '#4a4f55', '#d2d2cc'],
    ['#e9f4f6', '#0f6674', '#94cbd3'],
  ][k]
  g.fillStyle = bg
  g.fillRect(0, 0, w, h)
  if (k % 3 === 0) {
    g.fillStyle = main
    g.fillRect(0, 0, w, 92)
    say(g, p.title, w / 2, 60, 34, 800, '#fff', 'center', w - 30)
  } else {
    say(g, p.title, 24, 66, 36, 800, main, 'left', w - 48)
    g.fillStyle = main
    g.fillRect(24, 82, 56, 6)
  }
  // 그림: 파도와 배, 달력, 책, 확성기 대신 쓰는 단순한 도형
  g.save()
  g.translate(0, 108)
  g.beginPath()
  g.rect(24, 0, w - 48, 128)
  g.clip()
  g.fillStyle = soft
  g.fillRect(24, 0, w - 48, 128)
  g.fillStyle = main
  if (k === 0 || k === 4 || k === 7) {
    for (let j = 0; j < 3; j++) {
      g.globalAlpha = 0.35 + j * 0.3
      g.beginPath()
      g.moveTo(0, 86 + j * 14)
      for (let x = 0; x <= w; x += 6) g.lineTo(x, 86 + j * 14 + Math.sin(x / 22 + j * 1.7) * 6)
      g.lineTo(w, 140)
      g.lineTo(0, 140)
      g.fill()
    }
    g.globalAlpha = 1
    g.beginPath()
    g.moveTo(96, 70)
    g.lineTo(250, 70)
    g.lineTo(236, 92)
    g.lineTo(112, 92)
    g.fill()
    g.fillRect(140, 48, 52, 22)
    g.fillRect(160, 26, 10, 22)
  } else if (k === 1 || k === 5) {
    for (let j = 0; j < 5; j++) {
      g.globalAlpha = 0.5 + (j % 2) * 0.4
      g.beginPath()
      g.arc(66 + j * 52, 62 + (j % 2) * 14, 20, 0, 7)
      g.fill()
      g.beginPath()
      g.roundRect(44 + j * 52, 88 + (j % 2) * 14, 44, 60, 16)
      g.fill()
    }
    g.globalAlpha = 1
  } else {
    for (let j = 0; j < 7; j++) {
      g.globalAlpha = 0.45 + ((j * 3) % 5) * 0.12
      g.fillRect(50 + j * 34, 24 + ((j * 7) % 4) * 7, 26, 110)
    }
    g.globalAlpha = 1
  }
  g.restore()
  p.lines.forEach((l, j) => {
    round(g, 26, 272 + j * 38, 8, 8, 4, main)
    say(g, l, 44, 283 + j * 38, 21, 500, INK, 'left', w - 66)
  })
  g.fillStyle = soft
  g.fillRect(24, h - 44, w - 48, 1.5)
  say(g, text.posterNote, 24, h - 18, 15, 500, '#6d757b')
}

/** 화이트보드의 판서. 왼쪽에서 오른쪽으로, 윗줄부터 드러나므로 네 줄 안에 맞춰 쓴다 */
const writing = (k: number) => (g: CanvasRenderingContext2D) => {
  const [blue, red, black] = ['#1f3f9e', '#b32323', '#23262b']
  const hand = (s: string, x: number, y: number, px: number, color = black) => {
    // 손글씨처럼 글자마다 조금씩 기울이고 띄운다
    g.font = `600 ${px}px 'Nanum Pen Script', 'Apple SD Gothic Neo', 'Noto Sans KR', sans-serif`
    g.fillStyle = color
    g.textAlign = 'left'
    let at = x
    ;[...s].forEach((c, i) => {
      g.save()
      g.translate(at, y + Math.sin(i * 2.3 + k) * px * 0.05)
      g.rotate(Math.sin(i * 1.7 + px) * 0.05 - 0.02)
      g.fillText(c, 0, 0)
      g.restore()
      at += g.measureText(c).width * 0.96
    })
  }
  const line = (pts: number[], color: string, width = 4) => {
    g.strokeStyle = color
    g.lineWidth = width
    g.lineCap = g.lineJoin = 'round'
    g.beginPath()
    for (let i = 0; i < pts.length; i += 2) {
      const [x, y] = [pts[i] + Math.sin(i * 3.1) * 1.4, pts[i + 1] + Math.cos(i * 2.7) * 1.4]
      if (i) g.lineTo(x, y)
      else g.moveTo(x, y)
    }
    g.stroke()
  }
  if (k === 0) {
    hand(text.boardWords[0], 24, 54, 40, blue)
    line([24, 70, 390, 66], blue)
    hand('GM = KB + BM - KG', 28, 132, 40)
    hand('BM = I / V', 28, 206, 40)
    hand('GZ = GM sin θ', 28, 276, 40, red)
    // 배의 단면: 선체, 물금, 무게중심과 부심
    line([600, 90, 612, 200, 660, 236, 790, 236, 838, 200, 850, 90], black, 5)
    line([540, 150, 910, 150], blue, 3)
    line([725, 40, 725, 262], black, 2)
    for (const [s, y, c] of [
      ['M', 62, red],
      ['G', 122, black],
      ['B', 186, blue],
    ] as const) {
      round(g, 720, y - 5, 10, 10, 5, c)
      hand(s, 740, y + 12, 32, c)
    }
  } else {
    hand(text.boardWords[1], 24, 54, 40, blue)
    line([24, 70, 330, 66], blue)
    hand('P1 V1^n = P2 V2^n', 28, 134, 38)
    hand('W = ∮ P dV', 28, 206, 40)
    hand('η = W / Q', 28, 276, 40, red)
    line([590, 30, 590, 262, 900, 262], black, 4)
    hand('P', 552, 58, 32)
    hand('V', 890, 292, 30)
    line([640, 70, 660, 116, 700, 164, 760, 204, 850, 230], blue)
    line([640, 70, 720, 72, 756, 116, 800, 156, 850, 190, 850, 230], red)
  }
}

/** 영사막에 띄우는 시험 화면: 회색 눈금, 색 막대, 원과 격자. 어느 쪽의 것도 아닌 중립 그림 */
const testImage = (g: CanvasRenderingContext2D, w: number, h: number) => {
  g.fillStyle = '#30353a'
  g.fillRect(0, 0, w, h)
  g.strokeStyle = 'rgba(255,255,255,0.28)'
  g.lineWidth = 1.5
  for (let i = 0; i <= 16; i++) {
    g.beginPath()
    g.moveTo((w * i) / 16, 0)
    g.lineTo((w * i) / 16, h)
    g.stroke()
  }
  for (let i = 0; i <= 9; i++) {
    g.beginPath()
    g.moveTo(0, (h * i) / 9)
    g.lineTo(w, (h * i) / 9)
    g.stroke()
  }
  const [x0, bw] = [(w * 3) / 16, (w * 10) / 16]
  ;['#c9c9c9', '#c4c03a', '#3bbdbf', '#3bb54a', '#b84db3', '#bb3b38', '#3a49b8'].forEach((c, i) => {
    g.fillStyle = c
    g.fillRect(x0 + (bw * i) / 7, h * 0.3, bw / 7 + 1, h * 0.27)
  })
  for (let i = 0; i < 11; i++) {
    const v = Math.round((255 * i) / 10)
    g.fillStyle = `rgb(${v},${v},${v})`
    g.fillRect(x0 + (bw * i) / 11, h * 0.57, bw / 11 + 1, h * 0.1)
  }
  g.strokeStyle = '#fff'
  g.lineWidth = 4
  g.beginPath()
  g.arc(w / 2, h / 2, h * 0.46, 0, 7)
  g.stroke()
  for (const [cx, cy] of [
    [0.09, 0.15],
    [0.91, 0.15],
    [0.09, 0.85],
    [0.91, 0.85],
  ]) {
    g.beginPath()
    g.arc(w * cx, h * cy, h * 0.1, 0, 7)
    g.stroke()
  }
  round(g, w * 0.33, h * 0.12, w * 0.34, h * 0.12, 6, '#101316')
  say(g, text.testImage, w / 2, h * 0.2, 36, 700, '#fff', 'center')
  say(g, '16 : 9', w / 2, h * 0.79, 34, 600, '#fff', 'center')
}

const clockFace = (g: CanvasRenderingContext2D, w: number) => {
  const c = w / 2
  g.fillStyle = '#f6f6f3'
  g.beginPath()
  g.arc(c, c, c - 2, 0, 7)
  g.fill()
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * Math.PI * 2
    const big = i % 5 === 0
    g.strokeStyle = INK
    g.lineWidth = big ? 6 : 2.4
    g.beginPath()
    g.moveTo(c + Math.sin(a) * (c - 12), c - Math.cos(a) * (c - 12))
    g.lineTo(c + Math.sin(a) * (c - (big ? 32 : 24)), c - Math.cos(a) * (c - (big ? 32 : 24)))
    g.stroke()
  }
  g.textBaseline = 'middle'
  for (let i = 1; i <= 12; i++) {
    const a = (i / 12) * Math.PI * 2
    g.font = `700 44px ${FONT}`
    g.fillStyle = INK
    g.textAlign = 'center'
    g.fillText(String(i), c + Math.sin(a) * (c - 62), c - Math.cos(a) * (c - 62) + 3)
  }
}
/** 바늘 하나. 칸의 가운데가 축이다. 길이는 반지름의 몫 */
const hand = (long: number, thick: number, tail: number, color: string) => (g: CanvasRenderingContext2D, w: number, h: number) => {
  round(g, w / 2 - thick / 2, h / 2 - long * (h / 2), thick, (long + tail) * (h / 2), thick / 3, color)
  g.fillStyle = color
  g.beginPath()
  g.arc(w / 2, h / 2, Math.min(w / 2, 13), 0, 7)
  g.fill()
}

/** 그림판의 칸들. 2048 화소 판 한 장에 다 들어가야 한다(시험이 본다) */
export const signCells = (): Cell[] => [
  { name: 'white', w: 24, h: 24, paint: (g, w, h) => ((g.fillStyle = '#fff'), g.fillRect(0, 0, w, h)) },
  { name: 'plate', w: 336, h: 204, paint: plate },
  ...[...'0123456789F'].map((d) => ({
    name: d,
    w: 58,
    h: 84,
    paint: (g: CanvasRenderingContext2D, w: number, h: number) => say(g, d, w / 2, h - 11, 92, 700, INK, 'center'),
  })),
  ...Object.entries(text.roomKinds).map(([k, name]) => ({
    name: `kind-${k}`,
    w: 262,
    h: 48,
    paint: (g: CanvasRenderingContext2D) => say(g, name, 4, 37, 37, 600, '#3b444b', 'left', 254),
  })),
  ...(['wc_m', 'wc_f', 'stair'] as const).map((k) => ({
    name: `sign-${k}`,
    w: 200,
    h: 236,
    paint: (g: CanvasRenderingContext2D, w: number, h: number) => {
      round(g, 0, 0, w, h, 7, '#8d9499')
      round(g, 1.5, 1.5, w - 3, h - 3, 6, k === 'wc_m' ? '#1c4f8f' : k === 'wc_f' ? '#a8323f' : '#1f6a4a')
      if (k !== 'stair') person(g, w / 2, 26, 1.36, k === 'wc_f', '#fff')
      else {
        g.fillStyle = '#fff'
        g.beginPath()
        g.moveTo(38, 158)
        for (let i = 0; i < 5; i++) {
          g.lineTo(38 + i * 25, 158 - i * 24)
          g.lineTo(38 + (i + 1) * 25, 158 - i * 24)
        }
        g.lineTo(163, 42)
        g.lineTo(163, 158)
        g.fill()
      }
      say(g, text.signs[k], w / 2, h - 20, 32, 700, '#fff', 'center')
    },
  })),
  ...text.posters.map((_, k) => ({ name: `poster-${k}`, w: 322, h: 446, paint: poster(k) })),
  { name: 'ink-0', w: 980, h: 300, paint: writing(0) },
  { name: 'ink-1', w: 980, h: 300, paint: writing(1) },
  { name: 'test', w: 960, h: 540, paint: testImage },
  { name: 'clock', w: 380, h: 380, paint: clockFace },
  { name: 'hand-h', w: 32, h: 380, paint: hand(0.5, 15, 0.12, INK) },
  { name: 'hand-m', w: 32, h: 380, paint: hand(0.78, 10, 0.14, INK) },
  { name: 'hand-s', w: 32, h: 380, paint: hand(0.84, 4, 0.2, '#c1272d') },
  {
    name: 'drinks',
    w: 860,
    h: 100,
    paint: (g, w, h) => {
      say(g, text.vendingHead, 34, h - 30, 56, 800, '#ffffff')
      // 물방울 셋
      g.fillStyle = '#7cc4f2'
      for (const [x, r] of [
        [w - 60, 22],
        [w - 116, 15],
        [w - 156, 10],
      ]) {
        g.beginPath()
        g.arc(x, h / 2 + 6, r, 0, Math.PI)
        g.lineTo(x, h / 2 + 6 - r * 2)
        g.fill()
      }
    },
  },
  {
    name: 'prices',
    w: 852,
    h: 26,
    paint: (g) => text.prices.forEach((p, i) => say(g, p, 66 + i * 120, 20, 21, 700, '#2a2f33', 'center')),
  },
  ...(['cold', 'hot'] as const).map((k) => ({
    name: k,
    w: 80,
    h: 36,
    paint: (g: CanvasRenderingContext2D, w: number) => say(g, text.taps[k], w / 2, 28, 28, 700, '#dfe7ee', 'center'),
  })),
  { name: 'mark', w: 24, h: 24, paint: (g, w, h) => ((g.fillStyle = 'rgba(232,120,30,0.2)'), g.fillRect(0, 0, w, h)) },
  {
    name: 'here',
    w: 150,
    h: 52,
    paint: (g, w, h) => {
      round(g, 0, 0, w, h, 26, '#e0701a')
      say(g, text.board.here, w / 2, 37, 30, 700, '#fff', 'center')
    },
  },
  {
    name: 'pin',
    w: 40,
    h: 40,
    paint: (g, w) => {
      round(g, 4, 6, w - 6, w - 6, w, 'rgba(0,0,0,0.35)')
      round(g, 2, 2, w - 8, w - 8, w, '#d6d9dc')
      round(g, 9, 7, 9, 9, 9, '#ffffff')
    },
  },
  {
    name: 'spot',
    w: 128,
    h: 128,
    paint: (g: CanvasRenderingContext2D, w: number, h: number) => {
      const d = g.createRadialGradient(w / 2, h / 2, 2, w / 2, h / 2, w / 2)
      d.addColorStop(0, 'rgba(255,255,255,1)')
      d.addColorStop(1, 'rgba(255,255,255,0)')
      g.fillStyle = d
      g.fillRect(0, 0, w, h)
    },
  },
]
export const SIGN_SIZE = 2048

/** 모든 건물이 함께 쓰는 표지 그림. small이면 절반 크기 */
export const createSignAtlas = (small: boolean): Atlas => paintAtlas(signCells(), SIGN_SIZE, small ? 0.5 : 1)
