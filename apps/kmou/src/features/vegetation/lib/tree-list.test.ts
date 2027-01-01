import { expect, test } from 'vitest'
import type { TreeBlock } from './tree-block'
import { TreeList, touches } from './tree-list'

const row = (n: number, step: number): TreeBlock => ({
  count: n,
  pos: new Float32Array(Array.from({ length: n }, (_, i) => [i * step - (n * step) / 2, 0, 0, 0]).flat()),
  scale: new Float32Array(n * 4).fill(1),
  color: new Uint8Array(n * 4),
  kind: new Uint16Array(n),
  far: new Uint16Array(n),
})
/** 동쪽 절반만 보인다 */
const east = { planes: [{ normal: { x: 1, y: 0, z: 0 }, constant: 0 }] }
const balls = [{ center: 4, radius: 5 }]

test('가까운 나무를 빠짐없이, 먼 나무는 빼고 고른다', () => {
  const l = new TreeList()
  l.add(row(200, 5))
  const got: number[] = []
  l.near({ x: 0, y: 4, z: 0 }, 60, east, balls, 0, (i, d) => {
    expect(d).toBeCloseTo(Math.abs(l.pos[i * 4]))
    got.push(l.pos[i * 4])
  })
  expect(got.sort((a, b) => a - b)).toEqual(Array.from({ length: 25 }, (_, i) => i * 5 - 60))
})

test('화면 밖의 나무를 알려 준다. 경계에 걸친 수관은 보이는 것으로 친다', () => {
  const l = new TreeList()
  l.add(row(200, 5))
  const seen = new Map<number, boolean>()
  l.near({ x: 0, y: 4, z: 0 }, 60, east, balls, 0, (i, _, s) => void seen.set(l.pos[i * 4], s))
  expect(seen.get(50)).toBe(true)
  expect(seen.get(-5)).toBe(true)
  expect(seen.get(-50)).toBe(false)
})

test('묶음을 더하면 뒤에 이어진다', () => {
  const l = new TreeList()
  l.add(row(3, 5))
  l.add(row(4, 5))
  expect(l.kind.length).toBe(7)
  expect(touches(east, -10, 0, 0, 5)).toBe(false)
})
