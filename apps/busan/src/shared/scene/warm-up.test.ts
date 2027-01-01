import { BoxGeometry, Group, Mesh, MeshBasicMaterial } from 'three/webgpu'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { halve, warmUp } from './warm-up'

let now = 0
let waiting: ((t: number) => void)[] = []
/** 프레임 하나를 넘기고 그 뒤의 약속들이 풀리게 둔다 */
const frame = async () => {
  now += 16
  const run = waiting
  waiting = []
  for (const f of run) f(now)
  for (let i = 0; i < 20; i++) await Promise.resolve()
}

beforeEach(() => {
  waiting = []
  vi.stubGlobal('requestAnimationFrame', (f: (t: number) => void) => waiting.push(f))
})
afterEach(() => vi.unstubAllGlobals())

describe('halve', () => {
  it('네 화소의 평균으로 줄이고 층을 섞지 않는다', () => {
    const one = [0, 10, 100, 100, 20, 30, 100, 101, 0, 0, 255, 255, 0, 1, 255, 255]
    const two = new Array<number>(16).fill(7)
    expect([...halve(Uint8Array.from([...one, ...two]), 4, 2)]).toEqual([15, 100, 0, 255, 7, 7, 7, 7])
  })
})

describe('warmUp', () => {
  const mesh = (visible = true) => {
    const m = new Mesh(new BoxGeometry(), new MeshBasicMaterial())
    m.visible = visible
    return m
  }

  it('화면에 나오지 않게 정점 수를 줄여 세 프레임씩 그린 뒤 한꺼번에 되돌린다', async () => {
    const root = new Group()
    // 재질이 저마다 달라 한 프레임에 하나씩 차례가 온다
    const list = [mesh(), mesh(), mesh(false)]
    list[1].frustumCulled = false
    list[0].geometry.setDrawRange(6, 12)
    root.add(...list)
    let reveal: (() => void) | null = null
    void warmUp(root).then((f) => (reveal = f))
    expect(list.map((m) => m.visible)).toEqual([false, false, false])
    const drawn = list.map(() => 0)
    for (let i = 0; i < 12 && !reveal; i++) {
      await frame()
      list.forEach((m, k) => {
        if (!m.visible) return
        drawn[k]++
        expect(m.geometry.drawRange.count).toBeLessThan(3)
        expect(m.frustumCulled).toBe(false)
      })
    }
    expect(drawn).toEqual([3, 3, 3])
    expect(list.map((m) => m.visible)).toEqual([false, false, false])
    reveal!()
    expect(list.map((m) => m.visible)).toEqual([true, true, false])
    expect(list.map((m) => m.frustumCulled)).toEqual([true, false, true])
    expect(list[0].geometry.drawRange).toEqual({ start: 6, count: 12 })
    expect(list[1].geometry.drawRange.count).toBe(Infinity)
  })

  it('그릴 것이 없으면 바로 끝난다', async () => {
    const reveal = await warmUp(new Group())
    expect(() => reveal()).not.toThrow()
  })
})
