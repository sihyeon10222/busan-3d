import { PerspectiveCamera, Vector3 } from 'three/webgpu'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FlyControls, WALK_LIMIT } from './fly-controls'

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

describe('도시에서 걷기', () => {
  beforeEach(() => ['window', 'document'].forEach((k) => vi.stubGlobal(k, { addEventListener: () => {} })))
  afterEach(() => void vi.unstubAllGlobals())
  const inland = () => {
    const w = create()
    w.c.shore = undefined
    w.c.groundAt = () => 10
    return w
  }
  /** 동쪽 -5m에 선 벽 */
  const wall = {
    slide: (_f: { x: number }, to: { x: number; z: number }) => [Math.min(to.x, -5), to.z] as const,
    free: (x: number, z: number) => [x, z] as const,
  }

  it('건물 앞에서 멈추고, 구역이 바닥을 아는 자리에서는 구역을 따른다', () => {
    const w = inland()
    w.c.walls = wall
    expect(walkEast(w, -20, 8).x).toBeCloseTo(-5, 3)
    const z = inland()
    z.c.walls = wall
    z.c.walk = (_from, to) => new Vector3(to.x, 11.7, to.z)
    expect(walkEast(z, -20, 8).x).toBeGreaterThan(0)
  })

  it('지도의 가장자리 200m 안쪽에서 서고, 밖에서는 안으로 돌아온다', () => {
    const x = walkEast(inland(), WALK_LIMIT - 10, 12).x
    expect(x).toBeLessThanOrEqual(WALK_LIMIT)
    expect(x).toBeGreaterThan(WALK_LIMIT - 1)
    expect(walkEast(inland(), -WALK_LIMIT - 20, 12).x).toBeGreaterThan(-WALK_LIMIT)
  })
})

describe('손가락으로 움직이기', () => {
  beforeEach(() => ['window', 'document'].forEach((k) => vi.stubGlobal(k, { addEventListener: () => {} })))
  afterEach(() => void vi.unstubAllGlobals())

  /** 물이 없는 평지에서 동쪽을 보고 선다 */
  const flat = (walking: boolean) => {
    const camera = new PerspectiveCamera()
    const c = new FlyControls(camera, { addEventListener: () => {} } as unknown as HTMLElement)
    c.groundAt = () => 10
    c.walking = walking
    camera.position.set(0, walking ? 11.7 : 200, 0)
    camera.lookAt(10, camera.position.y, 0)
    c.sync()
    return { c, camera }
  }
  const run = (c: FlyControls, seconds: number) => {
    for (let i = 0; i < seconds * 20; i++) c.update(0.05)
  }

  it('조이스틱을 앞으로 밀면 걷는 속도로 앞으로 가고, 놓으면 선다', () => {
    const { c, camera } = flat(true)
    c.setStick(0, 1)
    run(c, 5)
    expect(camera.position.x).toBeGreaterThan(22)
    expect(camera.position.x).toBeLessThan(26)
    expect(Math.abs(camera.position.z)).toBeLessThan(0.01)
    c.setStick(0, 0)
    run(c, 2)
    const stopped = camera.position.x
    run(c, 2)
    expect(camera.position.x).toBeCloseTo(stopped, 1)
  })

  it('조이스틱을 옆으로 밀면 옆걸음을 한다', () => {
    const { c, camera } = flat(true)
    c.setStick(1, 0)
    run(c, 2)
    // 동쪽을 볼 때 오른쪽은 남쪽(+z)이다
    expect(camera.position.z).toBeGreaterThan(6)
    expect(Math.abs(camera.position.x)).toBeLessThan(0.01)
  })

  it('걷는 동안 두 손가락으로 민 거리만큼 걸어가서 선다', () => {
    const { c, camera } = flat(true)
    c.shove(0, 12)
    run(c, 6)
    expect(camera.position.x).toBeGreaterThan(10.5)
    expect(camera.position.x).toBeLessThan(13)
    expect(c.speed).toBeLessThan(0.2)
  })

  it('날 때는 조이스틱이 보는 쪽으로, 오르내림 단추가 위아래로 옮긴다', () => {
    const { c, camera } = flat(false)
    c.setStick(0, 1)
    run(c, 1)
    expect(camera.position.x).toBeGreaterThan(50)
    expect(camera.position.y).toBeCloseTo(200, 0)
    c.setStick(0, 0)
    c.setLift(1)
    run(c, 1)
    expect(camera.position.y).toBeGreaterThan(250)
  })

  it('조이스틱에 손을 대면 투어와 이동이 멈춘다', () => {
    const { c } = flat(false)
    const heard = vi.fn()
    c.onUserInput = heard
    c.setStick(0, 0)
    c.setLift(0)
    expect(heard).not.toHaveBeenCalled()
    c.setStick(0.2, 0)
    c.setLift(-1)
    expect(heard).toHaveBeenCalledTimes(2)
  })
})
