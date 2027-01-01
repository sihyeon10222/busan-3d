import { fitLabel, nearestSpot, pickLabels } from './chart-labels'
import { el } from './dom'
import { groupNames, text } from './messages'
import { groupPlaces, type UiPlace } from './places'

/** 지도에 담는 범위(m). 장면 전체(북쪽 끝의 사직·연산까지)와 남쪽 태종대 앞바다가 든다. ui.css의 .chart 비율과 같아야 한다 */
const WEST = -9000
const NORTH = -9000
const WIDTH = 18000
const DEPTH = 17400
const GRID = 240
/** 점에서 이만큼(px) 안을 누르면 그 권역으로 간다. 손가락은 더 넓게 본다 */
const REACH = { mouse: 10, touch: 16 }

/**
 * 땅 높이로 그린 부산의 해도. 지금 자리와 보는 방향을 보여 주고, 누르면 그 위로 간다.
 * 권역마다 점을 하나씩 찍어, 누르면 그 권역의 첫 장소로 간다.
 */
export const createChart = (flyOver: (x: number, z: number) => void, toRegion: (name: string, place: string) => void) => {
  const land = el('canvas', { class: 'chart__land', attrs: { width: GRID, height: Math.round((GRID * DEPTH) / WIDTH) } })
  const eye = el('div', { class: 'chart__eye', attrs: { 'aria-hidden': true } })
  const root = el('div', { class: 'chart', attrs: { role: 'group', 'aria-label': text.places.chart } }, land)
  const at = (n: HTMLElement, x: number, z: number) => {
    const clamp = (v: number) => Math.min(99, Math.max(1, v))
    n.style.left = `${clamp(((x - WEST) / WIDTH) * 100)}%`
    n.style.top = `${clamp(((z - NORTH) / DEPTH) * 100)}%`
  }
  root.append(eye)
  /** 권역의 점. 자리는 지도에서의 몫(0~1)이다 */
  let spots: { node: HTMLElement; name: string; first: string; u: number; v: number }[] = []
  const spotAt = (e: MouseEvent) => {
    const r = root.getBoundingClientRect()
    const touch = e instanceof PointerEvent && e.pointerType === 'touch'
    const list = spots.map((s) => ({ s, x: s.u * r.width, y: s.v * r.height }))
    return nearestSpot(list, e.clientX - r.left, e.clientY - r.top, touch ? REACH.touch : REACH.mouse)?.s ?? null
  }
  const point = (s: (typeof spots)[number] | null) => {
    for (const q of spots) q.node.classList.toggle('chart__spot--near', q === s)
    root.classList.toggle('chart--spot', !!s)
    root.title = s?.name ?? ''
  }
  root.addEventListener('pointermove', (e) => e.pointerType === 'mouse' && point(spotAt(e)))
  root.addEventListener('pointerleave', () => point(null))
  root.addEventListener('click', (e) => {
    const s = spotAt(e)
    if (s) return toRegion(s.name, s.first)
    const r = root.getBoundingClientRect()
    flyOver(WEST + ((e.clientX - r.left) / r.width) * WIDTH, NORTH + ((e.clientY - r.top) / r.height) * DEPTH)
  })

  return {
    root,
    draw(groundAt: (x: number, z: number) => number, places: UiPlace[]) {
      const g = land.getContext('2d')!
      const px = g.createImageData(land.width, land.height)
      const h = (i: number, j: number) => groundAt(WEST + ((i + 0.5) / land.width) * WIDTH, NORTH + ((j + 0.5) / land.height) * DEPTH)
      for (let j = 0; j < land.height; j++) {
        for (let i = 0; i < land.width; i++) {
          const y = h(i, j)
          if (y < 0.4) continue
          // 북서쪽에서 비춘 음영. 지도에서 산줄기를 읽는 데는 높이보다 기울기가 낫다
          const slope = (h(i + 1, j + 1) - y) / 110
          const k = Math.max(0.55, Math.min(1.35, 1 - slope * 1.6)) * (0.86 + Math.min(0.3, y / 1500))
          px.data.set([86 * k, 122 * k, 121 * k, 255], (j * land.width + i) * 4)
        }
      }
      g.putImageData(px, 0, 0)
      for (const n of root.querySelectorAll('.chart__spot, .chart__name')) n.remove()
      // 첫 묶음(도시 전체를 보는 하늘 화각)은 한 동네에 있지 않아 점을 찍지 않는다
      const regions = groupPlaces(places)
        .filter((r) => r.name !== groupNames[0])
        .map((r) => ({
          name: r.name,
          first: r.places[0].id,
          x: r.places.reduce((s, p) => s + p.x, 0) / r.places.length,
          z: r.places.reduce((s, p) => s + p.z, 0) / r.places.length,
        }))
      spots = []
      for (const r of regions) {
        const spot = el('button', {
          class: 'chart__spot',
          attrs: { type: 'button', 'aria-label': text.places.toRegion(r.name) },
          on: {
            click: (e) => {
              // 점은 포인터를 받지 않는다(ui.css). 여기는 자판과 낭독기로 눌렀을 때만 온다. 지도의 누르기가 함께 불리지 않게 한다
              e.stopPropagation()
              toRegion(r.name, r.first)
            },
          },
        })
        at(spot, r.x, r.z)
        spots.push({ node: spot, name: r.name, first: r.first, u: (r.x - WEST) / WIDTH, v: (r.z - NORTH) / DEPTH })
        root.insertBefore(spot, eye)
      }
      const named = pickLabels(regions.map((r) => ({ item: r, x: (r.x - WEST) / WIDTH, y: (r.z - NORTH) / DEPTH, length: r.name.length })))
      for (const r of named) {
        const fit = fitLabel((r.x - WEST) / WIDTH, (r.z - NORTH) / DEPTH, r.name.length)
        const n = el('span', { class: fit.below ? 'chart__name chart__name--below' : 'chart__name', text: r.name, attrs: { 'aria-hidden': true } })
        at(n, WEST + fit.x * WIDTH, r.z)
        root.insertBefore(n, eye)
      }
    },
    update(x: number, z: number, heading: number) {
      at(eye, x, z)
      eye.style.setProperty('--turn', `${heading.toFixed(1)}deg`)
    },
  }
}
