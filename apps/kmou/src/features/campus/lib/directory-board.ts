import { text } from './messages'
import { FONT } from './sign-atlas'

/** 한 층에 있는 방의 종류와 수(scripts/build_directory.py) */
export type FloorKinds = [string, number][]

/** scripts/build_directory.py가 쓴 것: 건물 열쇠마다의 층, 시설 번호마다의 층수와 출처 */
export interface Directory {
  floors: Record<string, FloorKinds[]>
  facts: Record<string, { floors: number; basement: number; gross: number; src: 'gosi' | 'seen' | 'guess' }>
}

/** 안내판의 바탕 크기(화소). 판은 0.76 x 0.94m라 비율을 맞춘다 */
export const BOARD = { w: 920, h: 1138, head: 210, foot: 84 }

/** 층마다의 줄: 위층이 위. 반환: 층 번호(1부터)마다 줄의 위쪽 y와 높이(화소) */
export const boardRows = (floors: number) => {
  const room = BOARD.h - BOARD.head - BOARD.foot
  // 층이 적은 건물에서 줄이 지나치게 커지지 않게 한다
  const h = Math.min(132, room / floors)
  return Array.from({ length: floors }, (_, i) => ({ floor: i + 1, y: BOARD.head + (floors - 1 - i) * h, h }))
}

/** 방의 종류를 많은 것부터 적는다: "강의실 4 · 사무실 6" */
export const kindsLine = (kinds: FloorKinds, limit = 99) =>
  [...kinds]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([name, n]) => (n > 1 ? `${name} ${n}` : name))
    .join(' · ')

/** 층 안내판을 그린다. 지금 층의 표시는 따로 얹는다(그림 한 장을 여러 층이 같이 쓴다) */
export const paintDirectory = (g: CanvasRenderingContext2D, name: string, floors: FloorKinds[], names: (string | undefined)[] = []) => {
  const { w, h, head, foot } = BOARD
  g.fillStyle = '#f5f6f5'
  g.fillRect(0, 0, w, h)
  g.fillStyle = '#16355c'
  g.fillRect(0, 0, w, head - 26)
  g.textBaseline = 'alphabetic'
  g.textAlign = 'left'
  g.fillStyle = '#fff'
  g.font = `800 70px ${FONT}`
  g.fillText(name, 48, 100, w - 96)
  g.font = `500 32px ${FONT}`
  g.fillStyle = '#b9d2ea'
  g.fillText(text.board.title, 48, 152)
  // 오른쪽 끝은 '현위치' 표시의 자리라 비워 둔다
  for (const r of boardRows(floors.length)) {
    const mid = r.y + r.h / 2
    if (r.floor % 2) {
      g.fillStyle = '#e9edef'
      g.fillRect(24, r.y, w - 48, r.h)
    }
    const label = names[r.floor - 1] ?? `${r.floor}F`
    const big = Math.min(label.length > 3 || names[r.floor - 1] ? 36 : 54, r.h * 0.6)
    g.fillStyle = '#16355c'
    g.textAlign = 'right'
    g.font = `800 ${big}px ${FONT}`
    g.fillText(label, 148, mid + big * 0.36)
    g.textAlign = 'left'
    g.fillStyle = '#252b30'
    const line = kindsLine(floors[r.floor - 1])
    const px = Math.min(33, r.h * 0.42)
    g.font = `600 ${px}px ${FONT}`
    // 한 줄에 안 들어가면 두 줄로 나눈다
    const parts = line.split(' · ')
    let cut = parts.length
    while (cut > 1 && g.measureText(parts.slice(0, cut).join(' · ')).width > w - 400) cut--
    if (cut === parts.length || r.h < px * 2.4) g.fillText(line || text.board.none, 186, mid + px * 0.36, w - 370)
    else {
      g.fillText(parts.slice(0, cut).join(' · '), 186, mid - px * 0.2, w - 370)
      g.fillText(parts.slice(cut).join(' · '), 186, mid + px * 1.0, w - 370)
    }
  }
  g.fillStyle = '#7b858c'
  g.fillRect(24, h - foot + 8, w - 48, 1.5)
}
