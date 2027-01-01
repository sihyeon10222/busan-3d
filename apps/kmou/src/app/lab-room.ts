import { BoxGeometry, Group, Mesh, MeshPhysicalNodeMaterial, PointLight, SphereGeometry, type Vector3 } from 'three/webgpu'
import type { LookController } from '../features/look'
import { vec2 } from '../shared/tsl/tsl'

/** 방의 안쪽 치수(m): 동서, 높이, 남북 */
const SIZE = { x: 8, y: 3, z: 10 }
const WALL = 0.25
/** 서쪽 창: 바닥에서 창턱과 창 위까지, 남북 폭 */
const WINDOW = { sill: 0.9, head: 2.5, width: 7 }
/** 범위 안의 평지(대학본부 남쪽 매립지)에 둔다 */
const AT = { x: -250, z: 250 }
/** 형광등 한 개의 세기. 해질녘의 햇빛(약 2.5)에 견주어 실내 조도가 1/80쯤 되게 한 값 */
const LAMP = 0.09

/**
 * 주소에 lab을 붙이면 서는 시험용 방. 화면 전역 조명(바닥에 든 햇빛이 벽을 물들이는지), 화면 반사(광택 바닥),
 * 실시간 실내등 여러 개, 실내의 하늘빛 가림이 후처리와 함께 도는지 눈으로 보려는 것이다. 지도의 일부가 아니다.
 */
export const createLabRoom = (look: LookController, groundAt: (x: number, z: number) => number) => {
  const root = new Group()
  root.name = 'lab'
  const y0 = groundAt(AT.x, AT.z) + 0.3
  root.position.set(AT.x, y0, AT.z)
  // 지붕 아래라 범위 그림의 하늘 보임을 쓸 수 없다. 창으로 드는 만큼만 연다(어림값. 실제 건물은 꼭짓점마다 굽는다)
  const indoor = () => look.skyLight(vec2(0.16, 0.1))
  const paint = (color: [number, number, number], rough: number, metal = 0) => {
    const m = new MeshPhysicalNodeMaterial()
    m.color.setRGB(...color)
    m.roughness = rough
    m.metalness = metal
    m.envNode = indoor() as never
    return m
  }
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, m: MeshPhysicalNodeMaterial) => {
    const o = new Mesh(new BoxGeometry(w, h, d), m)
    o.position.set(x, y, z)
    o.castShadow = o.receiveShadow = true
    root.add(o)
    return o
  }
  const white = paint([0.72, 0.71, 0.68], 0.9)
  const { x: X, y: Y, z: Z } = SIZE
  box(X + 2 * WALL, 0.3, Z + 2 * WALL, 0, -0.15, 0, paint([0.5, 0.5, 0.47], 0.16))
  box(X + 2 * WALL, 0.3, Z + 2 * WALL, 0, Y + 0.15, 0, white)
  box(WALL, Y, Z + 2 * WALL, X / 2 + WALL / 2, Y / 2, 0, white)
  box(X, Y, WALL, 0, Y / 2, -Z / 2 - WALL / 2, white)
  box(X, Y, WALL, 0, Y / 2, Z / 2 + WALL / 2, white)
  // 서쪽 벽은 창 둘레의 네 토막
  const wx = -X / 2 - WALL / 2
  const side = (Z + 2 * WALL - WINDOW.width) / 2
  box(WALL, WINDOW.sill, Z + 2 * WALL, wx, WINDOW.sill / 2, 0, white)
  box(WALL, Y - WINDOW.head, Z + 2 * WALL, wx, (Y + WINDOW.head) / 2, 0, white)
  for (const s of [-1, 1]) box(WALL, WINDOW.head - WINDOW.sill, side, wx, (WINDOW.sill + WINDOW.head) / 2, (s * (WINDOW.width + side)) / 2, white)
  box(1.2, 1.2, 1.2, -1.2, 0.6, -2.4, paint([0.62, 0.05, 0.04], 0.6))
  box(1, 2, 1, 1.6, 1, 2.2, paint([0.05, 0.4, 0.09], 0.5))
  box(2.4, 0.06, 1.1, 2, 0.75, -2.6, paint([0.33, 0.2, 0.1], 0.35))
  const ball = new Mesh(new SphereGeometry(0.55, 48, 32), paint([0.9, 0.9, 0.9], 0.12, 1))
  ball.position.set(-0.4, 0.55, 1.4)
  ball.castShadow = ball.receiveShadow = true
  root.add(ball)
  const lamps: PointLight[] = []
  const glow = new MeshPhysicalNodeMaterial()
  glow.color.setRGB(0, 0, 0)
  glow.emissive.setRGB(1, 0.93, 0.82)
  for (let i = 0; i < 6; i++) {
    const x = ((i % 2) - 0.5) * 3.6
    const z = (Math.floor(i / 2) - 1) * 3.2
    const l = new PointLight(0xfff0dc, LAMP, 14, 2)
    l.position.set(x, Y - 0.25, z)
    lamps.push(l)
    root.add(l)
    const panel = new Mesh(new BoxGeometry(1.2, 0.03, 0.3), glow)
    panel.position.set(x, Y - 0.02, z)
    root.add(panel)
  }
  const setLamps = (on: boolean) => {
    for (const l of lamps) l.intensity = on ? LAMP : 0
    glow.emissiveIntensity = on ? 0.22 : 0
  }
  setLamps(true)
  return {
    root,
    setLamps,
    /** 방 안이면 1. 노출을 실내에 맞추는 데 쓴다 */
    inside: (p: Vector3) => (Math.abs(p.x - AT.x) < X / 2 && Math.abs(p.z - AT.z) < Z / 2 && p.y > y0 && p.y < y0 + Y ? 1 : 0),
    /** 방 안에서 창과 물체를 함께 보는 자리 */
    view: { eye: [AT.x + 3.5, y0 + 1.65, AT.z - 4.5], at: [AT.x - 2.2, y0 + 0.8, AT.z + 2.4] },
  }
}
