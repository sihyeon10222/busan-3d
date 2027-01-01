import { DataArrayTexture, LinearFilter, RGBAFormat, UnsignedByteType, Vector4, type Texture } from 'three/webgpu'
import * as TSL from 'three/tsl'
import { loadJson, loadPixels } from '../lib/loader'
import { dropPixels } from '../scene/release-uploaded'
import { hash3, stepBl } from './math'
import {
  Fn,
  If,
  atan,
  cameraPosition,
  float,
  floor,
  fract,
  int,
  max,
  mix,
  pmremTexture,
  positionWorld,
  saturate,
  select,
  smoothstep,
  texture,
  uint,
  uniformArray,
  uvec3,
  vec2,
  vec3,
  vec4,
  type N,
} from './tsl'
import { BAKED, STRIDE } from './town-stride'
import { airColor, cityUv, farCeiling, lampLight, maps, world } from './world'

const { Loop, Break } = TSL as unknown as Record<string, N>

/** 구역 하나의 높이 그림이 덮는 네모(scripts/web/bake_tops.py) */
interface Patch {
  west: number
  north: number
  side: number
  base: number
}

const PATCHES = 5
const { size: SIZE, tall: TALL, far: FAR } = BAKED

const layers = (px: Uint8Array<ArrayBuffer>, w: number, h: number, n: number) => {
  const t = new DataArrayTexture(px, w, h, n)
  t.format = RGBAFormat
  t.type = UnsignedByteType
  t.minFilter = t.magFilter = LinearFilter
  t.unpackAlignment = 1
  t.needsUpdate = true
  return t
}

const tops = texture(layers(new Uint8Array(4), 1, 1, 1))
const patches = uniformArray(Array.from({ length: PATCHES }, () => new Vector4(0, 0, 0, 0)))

let started = false
/** 높이 그림을 한 번만 받는다. 받기 전이나 구역 밖에서는 lookAcross의 w가 0이라 부르는 쪽이 어림값을 쓴다 */
const load = () => {
  if (started) return
  started = true
  void Promise.all([loadPixels('zones/tops.webp'), loadJson<{ size: number; zones: Patch[] }>('zones/tops.json')])
    .then(([p, info]) => {
      const n = info.size
      // 끝의 한 장에는 구역마다 한 줄씩 먼 지평선이 들어 있다
      const out = new Uint8Array(n * n * (PATCHES + 1) * 4)
      out.set(p.pixels)
      ;(tops as unknown as { value: Texture }).value = dropPixels(layers(out, n, n, PATCHES + 1))
      info.zones.forEach((z, i) => (patches.array as Vector4[])[i].set(z.west, -z.north, z.side, z.base))
    })
    .catch((e: unknown) => console.error('건물 높이 그림을 받지 못함', e))
}

/** q(동, 남)를 덮는 높이 그림의 차례. 없으면 -1 */
const patchAt: N = Fn(([q]: N[]) => {
  const out = int(-1).toVar()
  for (let i = 0; i < PATCHES; i++) {
    const b = patches.element(i)
    const u = q.sub(b.xy)
    out.assign(select(u.x.min(u.y).greaterThan(0).and(u.x.max(u.y).lessThan(b.z)), int(i), out))
  }
  return out
})

/**
 * 높이 그림의 몫(0~1). 그림의 테두리에서 RIM(m) 안쪽까지 0에서 1로 오른다. 정밀한 걸음과 도시 전체 걸음은 비친 하늘의 밝기가
 * 지평선 가까이에서 1.7배까지 달라, 바로 바꾸면 테두리에 걸친 유리벽에 세로 단이 진다
 */
const RIM = 60
export const topsShare: N = Fn(([q]: N[]) => {
  const out = float(0).toVar()
  for (let i = 0; i < PATCHES; i++) {
    const b = patches.element(i)
    const u = q.sub(b.xy)
    const v = b.z.sub(u)
    out.assign(max(out, smoothstep(0, RIM, u.x.min(u.y).min(v.x).min(v.y))))
  }
  return out
})

/** 구역 바닥에서 이 높이(m)까지만 머리 위의 것을 내민 층(처마)으로 본다. 그보다 위는 높이 뜬 지붕이다. bake_tops.py의 HANGING과 비슷한 값 */
const LOW = 16

/** 그림에 담긴 값을 해발 높이(m)로 */
const metres = (v: N, base: N): N => v.mul(v).mul(TALL).add(base)

/**
 * p에 있는 유리에서 dir 쪽으로 보이는 것. x = 하늘이 보이면 1, y = 부딪힌 곳까지의 수평 거리(m), z = 그 지붕의 높이(m), w = 높이 그림의 차례 + 1(그림 밖이면 0).
 * 하늘빛 부피는 방향이 셋뿐이라 "2층 창에는 맞은편 건물이, 3층 창에는 하늘이" 비치는 것을 가르지 못한다.
 */
export const lookAcross: N = Fn(([p, dir, n]: N[]) => {
  const out = vec4(1, 0, 0, 0).toVar()
  const layer = patchAt(p.xz).toVar()
  If(layer.greaterThanEqual(0), () => {
    const box = vec4(patches.element(layer)).toVar()
    const flat = max(dir.xz.length(), 0.04).toVar()
    const ahead = dir.xz.div(flat).toVar()
    const rise = dir.y.div(flat).toVar()
    // 제 건물의 칸을 다시 밟지 않게 벽에서 한 칸 넘게 나가서 떠난다
    const from = p.xz.add(n.xz.mul(box.z.mul(1.3 / SIZE).add(0.8))).toVar()
    const read = (s: N): N =>
      tops
        .sample(from.add(ahead.mul(s)).sub(box.xy).div(box.z))
        .depth(layer)
        .level(0)
    // 높은 층의 머리 위로 내민 지붕은 가림이 아니다. 높이 그림은 그 밑이 비었는지 모르므로, 지붕을 벗어난 자리에서 살피기 시작한다
    const roofed = metres(read(float(0)).r, box.w)
      .sub(p.y)
      .greaterThan(2)
      .and(p.y.sub(box.w).greaterThan(LOW))
    from.addAssign(select(roofed, ahead.mul(12), vec2(0)))
    const s = float(STRIDE.first).toVar()
    const before = float(0).toVar()
    const hit = float(0).toVar()
    const inner = float(0).toVar()
    Loop(STRIDE.steps, () => {
      const v = read(s).toVar()
      const around = metres(select(s.lessThan(STRIDE.near), v.g, v.b), box.w)
      // 내려가는 광선은 구간의 끝이, 올라가는 광선은 구간의 처음이 낮다
      If(around.greaterThan(p.y.add(rise.mul(select(rise.greaterThan(0), before, s)))), () => {
        const gap = s.sub(before).div(STRIDE.fine).toVar()
        inner.assign(before)
        Loop({ start: int(0), end: int(STRIDE.fine), type: 'int', name: 'k' }, ({ k }: { k: N }) => {
          // 화소마다 자리를 어긋나게 살피면 걸을 때 윤곽이 점무늬로 자글거린다. 모두 같은 거리를 본다
          const u = before.add(gap.mul(float(k).add(1))).toVar()
          If(metres(read(u).r, box.w).greaterThan(p.y.add(rise.mul(u))), () => {
            hit.assign(1)
            s.assign(u)
            before.assign(inner)
            Break()
          })
          inner.assign(u)
        })
      })
      If(hit.greaterThan(0.5), () => void Break())
      before.assign(s)
      s.addAssign(s.mul(STRIDE.grow).min(STRIDE.most))
    })
    If(hit.greaterThan(0.5), () => {
      Loop(3, () => {
        const mid = before.add(s).mul(0.5).toVar()
        If(metres(read(mid).r, box.w).greaterThan(p.y.add(rise.mul(mid))), () => void s.assign(mid)).Else(() => void before.assign(mid))
      })
      out.assign(vec4(0, s, metres(read(s.add(4)).r, box.w), float(layer).add(1)))
    }).Else(() => {
      const turn = atan(ahead.y.negate(), ahead.x)
        .div(Math.PI * 2)
        .add(1)
        .fract()
      const v = tops
        .sample(vec2(turn, float(layer).add(0.5).div(SIZE)))
        .depth(int(PATCHES))
        .level(0).r
      out.assign(vec4(smoothstep(-0.006, 0.006, rise.sub(v.mul(v).mul(FAR))), 4000, box.w, float(layer).add(1)))
    })
  })
  return out
})

/** 땅 가까이에서 내민 층의 밑에 든 벽이면 1. 벽에서 한 칸 넘게 나간 자리가 아직 제 건물 안인지로 안다 */
export const underEave: N = Fn(([p, n]: N[]) => {
  const out = float(0).toVar()
  const layer = patchAt(p.xz).toVar()
  If(layer.greaterThanEqual(0), () => {
    const b = vec4(patches.element(layer)).toVar()
    const u = p.xz
      .add(n.xz.mul(b.z.mul(1.3 / SIZE)))
      .sub(b.xy)
      .div(b.z)
    out.assign(select(p.y.sub(b.w).lessThan(LOW), smoothstep(2, 5, metres(tops.sample(u).depth(layer).level(0).r, b.w).sub(p.y)), float(0)))
  })
  return out
})

/** 높이 그림에서 q(동, 남)에 있는 벽이 보는 쪽. 지붕 한가운데처럼 고른 곳이면 fallback */
const facingAt: N = Fn(([q, layer, fallback]: N[]) => {
  const b = vec4(patches.element(layer)).toVar()
  const u = q.sub(b.xy).div(b.z).toVar()
  const at = (x: number, y: number): N =>
    tops
      .sample(u.add(vec2(x, y).mul(float(3.4).div(b.z))))
      .depth(layer)
      .level(0).r
  const g = vec2(at(-1, 0).sub(at(1, 0)), at(0, -1).sub(at(0, 1))).toVar()
  return select(g.length().greaterThan(0.01), g.normalize(), fallback)
})

const band = (x: N, lo: number, hi: number, w: N): N =>
  smoothstep(float(lo).sub(w), float(lo).add(w), x).mul(smoothstep(float(hi).sub(w), float(hi).add(w), x).oneMinus())

/** lookAcross가 찾은 자리의 밝기: 해가 드는 벽과 그늘진 벽, 창 줄, 간판의 색 얼룩, 땅, 먼 산. 셈은 어림이고 색은 연출값이다. */
export const acrossColor: N = Fn(([p, dir, n, seen]: N[]) => {
  const flat = max(dir.xz.length(), 0.04)
  const ahead = dir.xz.div(flat).toVar()
  const s = seen.y.toVar()
  const q = p.xz.add(ahead.mul(s)).toVar()
  const y = p.y.add(dir.y.div(flat).mul(s)).toVar()
  // 구운 그늘은 벽 앞의 바깥 칸에서 읽는다. 벽 자리의 값은 지붕 위의 것이다
  const front = q.sub(ahead.mul(s.mul(0.5).min(6)))
  const uv = cityUv(vec3(front.x, 0, front.y)).toVar()
  const ground = maps.terrain.sample(uv).level(0).r.toVar()
  // 지금 시간대의 그늘 천장(늦은 오후, 한낮, 오후 가운데 world.ceiling이 고른 것)
  const lit = smoothstep(-2, 2, y.sub(ground).sub(farCeiling(maps.shade.sample(uv).level(0))))
  const air = vec3(0.66, 0.84, 1)
  // 그늘진 벽이 받는 빛은 확산용 환경의 평균이다. 보이는 하늘(hazeSky)은 그보다 어둡고 푸르다
  const sky = vec3(world.fillSky).toVar()
  const beam = vec3(world.hazeSun)
    .mul(4 * Math.PI)
    .div(air)
    .mul(world.sunUp)
    .toVar()
  // 길 건너의 벽은 대개 이쪽을 마주 보지만, 모퉁이의 옆 벽만 해를 받기도 한다
  const wallward = facingAt(q, int(seen.w.max(1).sub(1)), n.xz.negate()).toVar()
  const sun = beam.mul(max(wallward.dot(world.sunDir.xz), 0).div(Math.PI)).toVar()
  const h = y.sub(ground).toVar()
  const key = uint(max(seen.z.sub(ground), 0).mul(2))
  const house = hash3(uvec3(key, uint(17), uint(5))).toVar()
  // 가로 자리는 유리의 방향을 축으로 잰다. 높이 그림에서 읽은 벽의 방향은 칸마다 흔들리는데, 좌표가 수 km라 조금만 틀어져도 창 줄이 빗살로 부서진다
  const sideways = wallward.dot(n.xz).abs().lessThan(0.7)
  const along = select(sideways, q.dot(n.xz), q.x.mul(n.z).sub(q.y.mul(n.x))).toVar()
  // 골목처럼 맞은편이 가까우면 그 벽도 하늘을 거의 받지 못해 어둡고, 어림한 간판 얼룩은 판 하나를 차지하는 색 조각으로 보인다
  const wide = smoothstep(6, 45, s).toVar()
  // 화소 하나가 비친 벽에서 덮는 폭. 창 줄이 이보다 잘면 평균으로 넘어간다
  const foot = p.sub(cameraPosition).length().add(s).mul(0.0011)
  const storey = house.y.mul(0.7).add(3)
  const bay = house.z.mul(1.6).add(2.2)
  const glass = band(fract(h.div(storey)), 0.28, 0.82, foot.div(storey).add(0.01)).mul(band(fract(along.div(bay)), 0.14, 0.86, foot.div(bay).add(0.01)))
  // 높이 그림의 칸이 1~2m라 맞은편이 가까우면 창 모양이 계단으로 부서진다. 그때도 평균을 쓴다
  const window = mix(glass, float(0.38), max(smoothstep(0.25, 0.8, foot.div(storey)), wide.oneMinus()))
  const plain = mix(float(0.12), float(0.45), house.x).mul(mix(vec3(1, 0.92, 0.82), vec3(0.94, 0.98, 1), house.y))
  const paint = select(house.z.greaterThan(0.84), vec3(0.27, 0.16, 0.12), plain)
  // 아래층에는 간판의 색이 옅은 얼룩으로 비친다
  const cell = hash3(uvec3(uint(floor(along.div(2.9)).add(8192)), uint(floor(h.div(1.7)).add(64)), key)).toVar()
  const hue = cell.y
    .add(vec3(0, 0.33, 0.67))
    .mul(Math.PI * 2)
    .cos()
    .mul(0.16)
    .add(0.26)
  const board = select(cell.x.greaterThan(0.58), float(0.6), float(0))
    .mul(band(h, 3.2, 13, float(1.2)))
    .mul(wide)
  const wall = mix(paint, hue, board).mul(window.mul(board.oneMinus()).mul(0.9).oneMinus())
  const road = vec3(0.085, 0.084, 0.082)
  const hill = vec3(0.05, 0.066, 0.03)
  const built = smoothstep(2, 4, seen.z.sub(ground))
  // 떠나자마자 부딪힌 것은 머리 위의 처마다
  const matter = select(h.lessThan(1.1), road, mix(hill, wall, built))
    .mul(smoothstep(0.5, 2, s).mul(0.8).add(0.2))
    .toVar()
  // 그늘진 벽은 하늘빛만 받는다. 낮은 층일수록 맞은편에 가려 어둡다(연출값)
  const light = sky
    .mul(mix(float(0.3), mix(float(1), float(0.78), built), saturate(h.div(34))))
    .mul(mix(float(0.18), float(1), wide))
    .add(sun.mul(lit).mul(wide.mul(0.5).add(0.3)))
  const distant = s.greaterThan(3000)
  const out = select(distant, mix(hill.mul(sky.mul(1.8)), airColor(dir), 0.3), matter.mul(light)).toVar()
  // 내려다본 유리에는 바다가 비친다. 바다는 다시 하늘을 비추므로 땅보다 밝고 푸르다
  const sea = stepBl(ground, 0.6, 0.3)
    .mul(stepBl(h, 2.5, 1.5))
    .mul(select(distant, float(0), float(1)))
  out.assign(mix(out, vec3(world.hazeSky).mul(vec3(0.42, 0.5, 0.55)), sea))
  // 밤에는 맞은편의 가로등과 가게 불빛을 받은 벽이 비친다
  If(world.night.greaterThan(0.001).and(distant.not()), () => {
    out.addAssign(
      lampLight(vec3(front.x, y, front.y))
        .mul(matter)
        .div(Math.PI),
    )
  })
  return out
})

/**
 * 유리에 비친 하늘. 환경맵에는 확산광에 쓰는 색(skyTint)이 곱해져 있는데, 원본은 거울에 비친 하늘에 눈에 보이는 하늘의 색을 쓴다.
 * 그대로 읽으면 푸르러야 할 유리가 크림색 판이 된다. 경계의 높이는 scripts/blender/render_hero.py의 grade()와 같다.
 */
export const mirroredSky = (sky: Texture, dir: N, level: N): N => {
  const low = mix(vec3(world.skyLow), vec3(world.skyMid), smoothstep(0, 0.1, dir.y))
  return pmremTexture(sky, dir, level).mul(mix(low, vec3(world.skyHigh), smoothstep(0.1, 0.42, dir.y)).div(vec3(world.skyTint)))
}

/** 매끈한 유리가 dir 쪽에서 되비추는 빛. guess는 높이 그림이 없는 곳에서 하늘이 보이는 정도(0~1) */
export const townMirror = (sky: Texture, dir: N, level: N, n: N, guess: N): N => {
  load()
  return Fn(() => {
    const p = vec3(positionWorld).toVar()
    const d = vec3(dir).toVar()
    const face = vec3(n).toVar()
    const near = float(guess).toVar()
    const above = mirroredSky(sky, d, level).toVar()
    const seen = lookAcross(p, d, face).toVar()
    const open = select(seen.w.greaterThan(0.5), seen.x, near)
    const out = above.mul(open).toVar()
    If(open.lessThan(0.999), () => {
      // 높이 그림이 없으면 30m 앞의 벽을 본 것으로 친다
      const what = select(seen.w.greaterThan(0.5), seen, vec4(0, 30, p.y.add(6), 0))
      out.addAssign(acrossColor(p, d, face, what).mul(open.oneMinus()))
    })
    return out
  })()
}
