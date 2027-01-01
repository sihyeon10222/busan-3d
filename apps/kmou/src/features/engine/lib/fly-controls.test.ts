import { PerspectiveCamera, Vector3 } from 'three/webgpu'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FlyControls } from './fly-controls'

/** x = 0에서 끊기는 높이 2.5m 안벽(동쪽이 물). 8m 격자의 지형은 물 위 20m까지 낮게 이어진다 */
const create = () => {
  const camera = new PerspectiveCamera()
  const c = new FlyControls(camera, { addEventListener: () => {} } as unknown as HTMLElement)
  c.groundAt = (x) => Math.max(0, Math.min(2.5, 1.25 - x * 0.06))
  c.shore = { distance: (x) => x, height: (x, _z, terrain) => (x > -14 ? 2.5 : terrain) }
  c.walking = true
  return { c, camera }
}
/** 동쪽으로 seconds초 동안 걷는다 */
const walkEast = ({ c, camera }: ReturnType<typeof create>, from: number, seconds: number) => {
  camera.position.set(from, 4.2, 0)
  camera.lookAt(from + 10, 4.2, 0)
  c.sync()
  ;(c as unknown as { keys: Set<string> }).keys.add('KeyW')
  for (let i = 0; i < seconds * 20; i++) c.update(0.05)
  return camera.position
}

describe('물가에서 걷기', () => {
  beforeEach(() => ['window', 'document'].forEach((k) => vi.stubGlobal(k, { addEventListener: () => {} })))
  afterEach(() => void vi.unstubAllGlobals())

  it('안벽 끝에서 멈추고 바닥이 꺼지지 않는다', () => {
    const p = walkEast(create(), -20, 12)
    expect(p.x).toBeLessThan(-1)
    expect(p.x).toBeGreaterThan(-3)
    expect(p.y).toBeCloseTo(4.2, 1)
  })

  it('물가 자료가 없으면 지형 높이로만 가린다', () => {
    const w = create()
    w.c.shore = undefined
    expect(w.c.canWalk(10, 0)).toBe(true)
    expect(w.c.canWalk(25, 0)).toBe(false)
  })

  it('구역이 바닥을 아는 물 위의 데크는 걷는다', () => {
    const w = create()
    const deck = (p: Vector3) => p.x > 5 && p.x < 9
    w.c.walk = (_from, to) => (deck(to) ? new Vector3(to.x, 4.1, to.z) : to)
    expect([w.c.canWalk(7, 0), w.c.canWalk(3, 0)]).toEqual([true, false])
  })

  it('물 쪽에 서 있어도 뭍으로는 돌아온다', () => {
    const w = create()
    w.camera.position.set(0.5, 4.2, 0)
    w.camera.lookAt(-10, 4.2, 0)
    w.c.sync()
    ;(w.c as unknown as { keys: Set<string> }).keys.add('KeyW')
    for (let i = 0; i < 40; i++) w.c.update(0.05)
    expect(w.camera.position.x).toBeLessThan(-4)
  })
})
