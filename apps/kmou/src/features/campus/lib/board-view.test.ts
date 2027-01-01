import { expect, test } from 'vitest'
import { frameBoard } from './board-view'

/** 판의 위아래 끝이 화면의 위에서 몇 화소에 오는지 */
const edges = (h: number, height: number, fov: number, v: { back: number; lift: number }) => {
  const px = height / (2 * Math.tan((fov * Math.PI) / 360) * v.back)
  return [height / 2 - (h / 2 - v.lift) * px, height / 2 + (h / 2 + v.lift) * px]
}

test('안내판이 찾기 칸과 아래 단추 사이에 다 들어온다', () => {
  const [top, bottom] = edges(0.94, 800, 41.2, frameBoard(0.76, 0.94, { fov: 41.2, aspect: 1.6, width: 1280, height: 800 }))
  expect(top).toBeGreaterThanOrEqual(65.9)
  expect(bottom).toBeLessThanOrEqual(728.1)
})

test('세로로 긴 휴대폰에서는 폭에 맞추고 조이스틱 위에 놓인다', () => {
  const view = { fov: 74, aspect: 375 / 812, width: 375, height: 812 }
  const v = frameBoard(0.76, 0.94, view)
  const across = 2 * Math.tan((74 * Math.PI) / 360) * view.aspect * v.back
  expect(across).toBeGreaterThan(0.76)
  expect(edges(0.94, 812, 74, v)[1]).toBeLessThanOrEqual(586.1)
})
