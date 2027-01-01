import { Break } from 'three/tsl'
import { ClampToEdgeWrapping, DataTexture, LinearFilter, LinearMipmapLinearFilter, NoColorSpace, RGBAFormat, UnsignedByteType } from 'three/webgpu'
import type { CampusContext } from '../../../shared/lib/feature'
import { loadPixels, type Pixels } from '../../../shared/lib/loader'
import { dropPixels } from '../../../shared/scene/release-uploaded'
import { hash3 } from '../../../shared/tsl/math'
import {
  Fn,
  If,
  Loop,
  float,
  floor,
  fract,
  log2,
  max,
  mix,
  normalize,
  select,
  smoothstep,
  texture,
  uint,
  uvec3,
  vec2,
  vec3,
  vec4,
  type N,
} from '../../../shared/tsl/tsl'
import { areaUv, bakedSun, lampLight, lampOf, maps as area, world } from '../../../shared/tsl/world'
import { FIRST, MIRROR, ratioOf } from './mirror-walk'

/** 제 벽에 걸리지 않게 벽에서 떼는 거리(m) */
const OFF = 1.4

const image = (p: Pixels) => {
  const t = new DataTexture(new Uint8Array(p.pixels.buffer), p.width, p.height, RGBAFormat, UnsignedByteType)
  t.colorSpace = NoColorSpace
  t.wrapS = t.wrapT = ClampToEdgeWrapping
  t.generateMipmaps = true
  t.minFilter = LinearMipmapLinearFilter
  t.magFilter = LinearFilter
  t.needsUpdate = true
  return dropPixels(t)
}

/** 유리에 비치는 캠퍼스. at에서 dir 쪽으로 본 휘도(rgb)와, 무엇이든 닿았으면 1(a). 닿지 않았으면 하늘이다 */
export type SceneMirror = (at: N, normal: N, dir: N) => N

/**
 * 유리창이 비추는 맞은편. 캠퍼스를 위에서 본 높이 그림 위로 반사된 시선을 걸어, 처음 만나는 건물과 나무와 땅의 색을 셈한다.
 * 화면 반사는 투명한 유리를 모르고 낮은 단계에는 아예 없다. 찍어 두는 환경맵은 자리마다 어긋나고 바꿔 낄 때 튄다. 이 길은 어느 단계에서나, 어느 자리에서나 같은 답을 준다.
 */
export const createSceneMirror = async (ctx: CampusContext, steps: number): Promise<SceneMirror> => {
  const tag = ctx.quality.smallTextures ? '_s' : ''
  const [h, c] = await Promise.all([loadPixels(`global/mirror_h${tag}.webp`), loadPixels(`global/mirror_c${tag}.webp`)])
  const heights = texture(image(h))
  const colors = texture(image(c))
  const ratio = ratioOf(steps)
  const cells = Math.log2(MIRROR.side / h.width)
  const uvOf = (p: N): N => p.xz.sub(vec2(MIRROR.x, MIRROR.z)).div(MIRROR.side).add(0.5)
  const read = (p: N, lod: N): N =>
    heights
      .sample(uvOf(p))
      .level(lod)
      .rgb.mul(255 * MIRROR.step)
  // 그림 두 장을 나란히 담았다. 가운데 경계에서 이웃 그림이 번지지 않게 반 칸 안쪽만 읽는다
  const paint = (p: N, half: number): N => {
    const uv = uvOf(p).clamp(0.004, 0.996)
    const q = colors.sample(vec2(uv.x.add(half).mul(0.5), uv.y)).level(0.5).rgb
    return q.mul(q)
  }
  const speck = (p: N, size: number, lod: number): N =>
    area.noise
      .sample(vec2(p.x.add(p.z.mul(0.7)), p.y.add(p.z.mul(0.35))).div(size))
      .level(lod)
      .x.sub(0.5)
  return Fn(([at, normal, dir]: N[]) => {
    const from = at.add(vec3(normal.x, 0, normal.z).mul(OFF)).toVar()
    const t = float(0).toVar()
    const next = float(0).toVar()
    const hit = float(0).toVar()
    const leaf = float(0).toVar()
    const q = vec3(from).toVar()
    const lod = float(0).toVar()
    const solid = float(0).toVar()
    const leaves = float(0).toVar()
    /** 그 자리가 단단한 것이나 잎 속인지 본다. 잎은 큰 덩이와 잔가지 두 크기로 들쭉날쭉하고 군데군데 비어 있다 */
    const probe = (p: N, l: N) => {
      const s = read(p, l).toVar()
      solid.assign(p.y.lessThan(s.r).toFloat())
      leaves.assign(0)
      If(
        s.g
          .greaterThan(1)
          .and(p.y.lessThan(s.g.add(2.5)))
          .and(p.y.greaterThan(s.b.sub(2))),
        () => {
          const r = speck(p, 13, 1)
            .add(speck(p, 3.1, 1).mul(0.9))
            .toVar()
          leaves.assign(
            p.y
              .lessThan(s.g.add(r.mul(4.5)))
              .and(p.y.greaterThan(s.b.add(r.mul(4))))
              .toFloat(),
          )
        },
      )
    }
    Loop(steps, () => {
      next.assign(t.mul(ratio).add(FIRST))
      lod.assign(log2(next.sub(t).mul(0.12).max(1)).sub(cells).max(0))
      q.assign(from.add(dir.mul(next)))
      probe(q, lod)
      If(solid.add(leaves).greaterThan(0.5), () => {
        hit.assign(1)
        leaf.assign(solid.oneMinus())
        Break()
      })
      t.assign(next)
    })
    const out = vec4(0).toVar()
    If(hit.greaterThan(0.5), () => {
      // 만난 자리를 반씩 좁힌다
      const a = t.toVar()
      const b = next.toVar()
      for (let k = 0; k < (steps < 12 ? 3 : 5); k++) {
        const m = a.add(b).mul(0.5).toVar()
        probe(from.add(dir.mul(m)), lod.min(1))
        const on = select(leaf.greaterThan(0.5), leaves, solid).greaterThan(0.5)
        a.assign(select(on, a, m))
        b.assign(select(on, m, b))
      }
      q.assign(from.add(dir.mul(b)))
      const uv = areaUv(q)
      const amb = (ctx.skyRadiance(vec3(0, 1, 0), float(1)) as N).rgb.toVar()
      const sun = vec3(world.sunLight).toVar()
      const color = vec3(0).toVar()
      If(leaf.greaterThan(0.5), () => {
        const s = read(q, float(0.5))
        const n = normalize(vec3(dir.x.negate(), 0.9, dir.z.negate()))
        const up = q.y.sub(s.b).div(s.g.sub(s.b).max(1)).saturate()
        const lit = n.dot(world.sunDir).mul(0.6).add(0.4).max(0.06).mul(up.mul(0.8).add(0.2))
        const tone = speck(q, 4.7, 0)
          .mul(1.6)
          .add(speck(q, 1.3, 0).mul(1.6))
          .add(1)
          .max(0.25)
        color.assign(
          paint(q, 1)
            .mul(tone)
            .mul(
              sun
                .mul(lit)
                .mul(0.42)
                .add(amb.mul(up.mul(0.5).add(0.3))),
            ),
        )
      }).Else(() => {
        // 칸마다의 기울기를 그대로 쓰면 곧은 벽이 커튼처럼 주름져 비친다. 넓게 흐려 잰다
        const e = 2.4
        const dx = read(q.add(vec3(e, 0, 0)), float(1.4)).r.sub(read(q.sub(vec3(e, 0, 0)), float(1.4)).r)
        const dz = read(q.add(vec3(0, 0, e)), float(1.4)).r.sub(read(q.sub(vec3(0, 0, e)), float(1.4)).r)
        const slope = vec2(dx, dz).negate().toVar()
        const steep = slope
          .length()
          .div(2 * e)
          .toVar()
        const wall = smoothstep(0.8, 1.5, steep).toVar()
        const side = slope.div(max(slope.length(), 1e-3)).toVar()
        const n = normalize(mix(vec3(0, 1, 0), vec3(side.x, 0.02, side.y), wall))
        const albedo = paint(q.sub(vec3(side.x, 0, side.y).mul(wall.mul(0.9))), 0).toVar()
        const base = area.terrain.sample(uv).level(0).r
        const lit = bakedSun(q.add(n.mul(vec3(2.6, 0.4, 2.6))))
        color.assign(
          albedo.mul(
            sun
              .mul(n.dot(world.sunDir).max(0))
              .mul(lit)
              .div(Math.PI)
              // 그늘진 벽도 맞은편의 볕 든 땅과 벽에서 빛을 받는다. 하늘빛만 주면 낮은 해에서 검은 조각으로 비친다
              .add(amb.mul(wall.oneMinus().mul(0.35).add(0.55)).add(sun.mul(world.sunDir.y.max(0).mul(0.1).add(0.012)).mul(wall))),
          ),
        )
        // 비친 건물에도 창이 있어야 건물로 읽힌다. 층과 칸은 어림이다
        const storey = q.y.sub(base).div(3.8).toVar()
        // 벽을 따른 자리를 법선으로 셈하면 법선이 조금만 흔들려도 칸이 통째로 바뀐다. 두 축 가운데 벽에 더 나란한 쪽을 쓴다
        const bay = select(side.x.abs().greaterThan(side.y.abs()), q.z, q.x).div(3).toVar()
        const fy = fract(storey)
        const fx = fract(bay)
        const pane = smoothstep(0.26, 0.32, fy)
          .mul(smoothstep(0.72, 0.66, fy))
          .mul(smoothstep(0.12, 0.17, fx))
          .mul(smoothstep(0.88, 0.83, fx))
          .mul(smoothstep(1.4, 2.4, steep))
          .mul(smoothstep(110, 60, b))
          .toVar()
        color.assign(mix(color, amb.mul(0.24), pane))
        If(world.lamps.greaterThan(0.001), () => {
          const k = hash3(uvec3(uint(floor(bay).add(9000)), uint(floor(storey).add(50)), uint(7)))
          color.addAssign(albedo.mul(pane.oneMinus()).mul(lampLight(q)))
          color.addAssign(lampOf(k.y).mul(pane).mul(k.x.lessThan(0.45).toFloat()).mul(k.z.add(0.4)).mul(0.004).mul(world.night))
        })
      })
      const e = uvOf(q).sub(0.5).abs()
      // 지붕 선을 스치는 시선은 걸음마다 맞았다 빗나갔다 해서 윤곽이 톱니로 부서진다. 벽 속으로 얕게 든 만큼 하늘과 섞는다
      const depth = read(q.add(dir.mul(1.2)), lod.min(1)).r.sub(q.y)
      const rim = smoothstep(0, b.mul(0.012).add(0.25), depth).max(leaf)
      out.assign(vec4(color, smoothstep(0.5, 0.47, max(e.x, e.y)).mul(rim)))
    })
    return out
  }) as unknown as SceneMirror
}
