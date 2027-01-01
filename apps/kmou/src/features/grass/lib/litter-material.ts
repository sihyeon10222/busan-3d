import { DoubleSide, MeshPhysicalNodeMaterial } from 'three/webgpu'
import { COVER, canopyUv, groundMap } from '../../../shared/tsl/ground-map'
import { lampOnLeaves, nightFill } from '../../../shared/tsl/lamps'
import { movedPosition } from '../../../shared/tsl/motion'
import {
  cos,
  float,
  mix,
  normalLocal,
  positionGeometry,
  select,
  sin,
  smoothstep,
  step,
  transformNormalToView,
  varying,
  vec3,
  type N,
} from '../../../shared/tsl/tsl'
import { LAMP_COLOR, maps as area } from '../../../shared/tsl/world'
import { again, createScatter, readGround } from './scatter'
import { field as instanced } from './tuft'
import type { Layer } from './window'

/**
 * 떨어진 잎 하나: 가운데 맥에서 접히고 끝이 말린 잎 모양의 판(삼각형 여덟).
 * position = (가로, 말린 높이, 세로). 길이가 1이다
 */
export const leafGeometry = (instances: number) => {
  const pos: number[] = []
  const idx: number[] = []
  const rows = [
    [-0.5, 0.02],
    [-0.28, 0.25],
    [0.02, 0.31],
    [0.28, 0.2],
    [0.5, 0.01],
  ]
  for (const [z, w] of rows) {
    const curl = z * z * 0.5
    pos.push(-w, curl + w * 0.42, z, 0, curl, z, w, curl + w * 0.42, z)
  }
  for (let r = 0; r < rows.length - 1; r++) {
    const a = r * 3
    idx.push(a, a + 1, a + 4, a, a + 4, a + 3, a + 1, a + 2, a + 5, a + 1, a + 5, a + 4)
  }
  return instanced({ position: [pos, 3] }, idx, instances)
}

/** 잔돌의 몸: 점 열둘을 이웃 면이 나눠 써, 면이 스물뿐인데도 음영은 물에 닳은 돌처럼 둥글다 */
export const pebbleGeometry = (instances: number) => {
  const f = (1 + Math.sqrt(5)) / 2
  const pos = [-1, f, 0, 1, f, 0, -1, -f, 0, 1, -f, 0, 0, -1, f, 0, 1, f, 0, -1, -f, 0, 1, -f, f, 0, -1, f, 0, 1, -f, 0, -1, -f, 0, 1]
  const idx = [
    0, 11, 5, 0, 5, 1, 0, 1, 7, 0, 7, 10, 0, 10, 11, 1, 5, 9, 5, 11, 4, 11, 10, 2, 10, 7, 6, 7, 1, 8, 3, 9, 4, 3, 4, 2, 3, 2, 6, 3, 6, 8, 3, 8, 9, 4, 9, 5, 2,
    4, 11, 6, 2, 10, 8, 6, 7, 9, 8, 1,
  ]
  const nrm = pos.map((v) => v / Math.hypot(1, f))
  return instanced({ position: [nrm.map((v) => v / 2), 3], normal: [nrm, 3] }, idx, instances)
}

/** 솔방울: 비늘이 엇갈려 벌어진 몸. 줄마다 뾰족한 끝과 틈을 번갈아 둔다 */
export const coneGeometry = (instances: number) => {
  const pos: number[] = []
  const nrm: number[] = []
  const idx: number[] = []
  const [rows, round] = [6, 14]
  for (let r = 0; r <= rows; r++)
    for (let k = 0; k <= round; k++) {
      const f = r / rows
      const open = (k + r) % 2 ? 1.18 : 0.72
      const w = Math.sin(Math.min(1, f * 1.15 + 0.12) * Math.PI) * 0.36 * (r === 0 || r === rows ? 0.4 : open)
      const a = (k / round) * Math.PI * 2
      pos.push(f - 0.5 + (open - 1) * 0.1, Math.cos(a) * w, Math.sin(a) * w)
      nrm.push(0.25, Math.cos(a) * open, Math.sin(a) * open)
      if (r < rows && k < round) {
        const i = r * (round + 1) + k
        idx.push(i, i + round + 2, i + round + 1, i, i + 1, i + round + 2)
      }
    }
  return instanced({ position: [pos, 3], normal: [nrm, 3] }, idx, instances)
}

const finish = (m: MeshPhysicalNodeMaterial, tint: N, root: N) => {
  const albedo = varying(tint).toVar('litter')
  m.colorNode = albedo
  m.metalnessNode = float(0)
  m.emissiveNode = albedo.mul(
    vec3(...LAMP_COLOR)
      .mul(varying(lampOnLeaves(root, vec3(0, 1, 0))))
      .add(nightFill(float(1.1), false)),
  )
}

/** 낙엽. 나무 밑에 많고, 바람에 밀려 갓돌 밑의 측구에 모인다 */
export const createLeafMaterial = (o: Layer & { seed: number; size: number }) => {
  const m = new MeshPhysicalNodeMaterial({ side: DoubleSide })
  m.name = 'grass-leaves'
  m.forceSinglePass = true
  const field = createScatter(o, o.seed)
  const key = field.hash.z
  const r1 = again(key, 23.9).toVar()
  const r2 = again(key, 57.3).toVar()
  const r3 = again(key, 88.1).toVar()
  const g = readGround(field.root)
  const crown = groundMap.canopy.sample(canopyUv(field.root)).level(0).toVar()
  const drift = area.noise.sample(field.root.div(7.7)).level(0).x
  const trees = crown.r.add(crown.b).mul(1.8).min(1)
  const isRoad = g.cover.equal(COVER.road).toFloat()
  const isPaved = g.cover.equal(COVER.paved).toFloat()
  // 차가 다니는 노면에는 거의 남지 않고, 갓돌 밑 한 뼘에 쌓인다
  const gutter = smoothstep(0.05, 0.42, g.kerb).oneMinus().mul(isRoad)
  const here = mix(mix(float(0.62), float(0.5), isPaved), float(0.12), isRoad)
  const share = trees
    .mul(here.add(gutter.mul(3)).add(smoothstep(0, 0.3, g.edge).oneMinus().mul(0.25)))
    .add(gutter.mul(0.3))
    .mul(smoothstep(0.28, 0.66, drift).mul(1.35).add(0.12))
  const y = g.y.toVar()
  const away = field.away(field.root, y)
  const alive = step(r1, share).mul(step(0.5, g.cover.toFloat())).mul(g.inside.toFloat())
  const size = float(o.size).mul(r2.mul(0.7).add(0.65)).mul(field.fade(away, r3)).mul(alive).toVar()
  const a = r1.mul(97).toVar()
  const [c, s] = [cos(a), sin(a)]
  const [tx, tz] = [r2.sub(0.5).mul(0.5), r3.sub(0.5).mul(0.5)]
  const turn = (v: N): N => vec3(v.x.mul(c).add(v.z.mul(s)), v.y, v.z.mul(c).sub(v.x.mul(s)))
  // 은행잎은 부채꼴이라 짧고 넓다
  const fan = step(0.001, crown.b.sub(crown.r))
  const p = positionGeometry.mul(vec3(mix(float(1), float(1.7), fan), select(r3.greaterThan(0.6), float(-0.8), float(1)), mix(float(1), float(0.72), fan)))
  const lifted = vec3(p.x, p.y.add(p.x.mul(tx)).add(p.z.mul(tz)).add(0.17), p.z)
  // 풀 위에 앉은 잎은 줄기 끝에 걸려 조금 떠 있다
  const rest = select(g.cover.lessThan(COVER.paved), float(0.02), float(0.002))
  m.positionNode = movedPosition(vec3(field.root.x, y.add(rest), field.root.y).add(turn(lifted.mul(size))))
  m.normalNode = transformNormalToView(varying(turn(vec3(positionGeometry.x.sign().mul(-0.38).sub(tx), 1, tz.negate()).normalize()))).normalize()
  const brown = mix(vec3(0.075, 0.04, 0.019), vec3(0.19, 0.098, 0.034), r2)
  const bright = mix(vec3(0.24, 0.062, 0.018), vec3(0.29, 0.185, 0.032), r3)
  const old = mix(brown, bright, step(0.66, r1.mul(7.7).fract()))
  finish(m, mix(old, vec3(0.4, 0.28, 0.03).mul(r2.mul(0.4).add(0.8)), fan), vec3(field.root.x, y, field.root.y))
  m.roughnessNode = float(0.7)
  m.specularIntensityNode = float(0.4)
  return { material: m, field }
}

/** 구르는 것 하나를 제멋대로 돌려 놓는다 */
const tumble = (h: N) => {
  const [c, s] = [cos(h.mul(131)), sin(h.mul(131))]
  return (v: N): N => vec3(v.x.mul(c).add(v.z.mul(s)), v.y, v.z.mul(c).sub(v.x.mul(s)))
}

/** 잔돌: 포장과 흙이 만나는 가장자리와 갓돌 밑, 비탈에 */
export const createPebbleMaterial = (o: Layer & { seed: number }) => {
  const m = new MeshPhysicalNodeMaterial()
  m.name = 'grass-pebbles'
  const field = createScatter(o, o.seed)
  const key = field.hash.z
  const r1 = again(key, 31.7).toVar()
  const r2 = again(key, 71.9).toVar()
  const r3 = again(key, 13.3).toVar()
  const g = readGround(field.root)
  const paved = g.cover.greaterThanEqual(COVER.paved).toFloat()
  const rim = smoothstep(0.02, 0.32, g.edge.min(g.kerb)).oneMinus().mul(paved)
  const wild = g.cover.equal(COVER.wild).toFloat()
  const share = rim.mul(0.5).add(paved.mul(0.014)).add(wild.mul(0.05))
  const y = g.y.toVar()
  const size = r2
    .mul(r2)
    .mul(r2)
    .mul(0.022)
    .add(0.005)
    .mul(field.fade(field.away(field.root, y), r3))
    .mul(step(r1, share))
    .mul(g.inside.toFloat())
  const turn = tumble(r1)
  const shape = vec3(1, 0.62, 0.78)
  m.positionNode = movedPosition(
    vec3(field.root.x, y, field.root.y).add(
      turn(
        positionGeometry
          .mul(shape)
          .add(vec3(0, 0.2, 0))
          .mul(size),
      ),
    ),
  )
  m.normalNode = transformNormalToView(varying(turn(normalLocal.div(shape)))).normalize()
  finish(m, mix(vec3(0.1, 0.095, 0.085), vec3(0.26, 0.245, 0.215), r3), vec3(field.root.x, y, field.root.y))
  m.roughnessNode = float(0.85)
  return { material: m, field }
}

/** 솔방울: 소나무 수관 밑에만 */
export const createConeMaterial = (o: Layer & { seed: number }) => {
  const m = new MeshPhysicalNodeMaterial()
  m.name = 'grass-cones'
  const field = createScatter(o, o.seed)
  const r1 = again(field.hash.z, 19.1).toVar()
  const r2 = again(field.hash.z, 61.3).toVar()
  const g = readGround(field.root)
  const pine = groundMap.canopy.sample(canopyUv(field.root)).level(0).g
  const y = g.y.toVar()
  const size = r2
    .mul(0.022)
    .add(0.04)
    .mul(field.fade(field.away(field.root, y), r2))
    .mul(step(r1, pine.mul(0.75)))
    .mul(g.inside.toFloat())
    .mul(step(0.5, g.cover.toFloat()))
    .mul(step(g.cover.toFloat(), COVER.paved - 0.5))
  const turn = tumble(r1)
  m.positionNode = movedPosition(vec3(field.root.x, y, field.root.y).add(turn(positionGeometry.add(vec3(0, 0.3, 0)).mul(size))))
  m.normalNode = transformNormalToView(varying(turn(normalLocal))).normalize()
  // 비늘의 끝은 밝고 틈은 어둡다
  const deep = smoothstep(0.1, 0.36, positionGeometry.yz.length())
  finish(m, mix(vec3(0.02, 0.012, 0.008), vec3(0.15, 0.088, 0.048), deep), vec3(field.root.x, y, field.root.y))
  m.roughnessNode = float(0.8)
  return { material: m, field }
}
