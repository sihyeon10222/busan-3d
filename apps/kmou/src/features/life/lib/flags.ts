import {
  Color,
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  MeshPhysicalNodeMaterial,
  PlaneGeometry,
  RGBAFormat,
  SRGBColorSpace,
  Sphere,
  UnsignedByteType,
  Vector3,
  type Group,
} from 'three/webgpu'
import type { CampusContext, Point } from '../../../shared/lib/feature'
import { movedPosition } from '../../../shared/tsl/motion'
import {
  cross,
  faceDirection,
  float,
  mix,
  normalize,
  positionGeometry,
  saturate,
  sin,
  texture,
  transformNormalToView,
  uniform,
  uv,
  varying,
  vec2,
  vec3,
  type N,
} from '../../../shared/tsl/tsl'
import { dropPixels } from '../../../shared/scene/release-uploaded'
import { Shape } from './shape'
import { createSolidMaterial, light } from './solid-material'
import { paintTaegukgi } from './taegukgi'

/** scripts/build_life.py의 깃대 하나. y가 없으면 땅 위, lean = 높이 1m마다 기우는 거리(배의 고물) */
export interface Pole {
  x: number
  z: number
  y?: number
  h: number
  flag: 'korea' | 'school'
  /** 깃발의 가로(m). 세로는 그 2/3 */
  size: number
  lean?: number[]
}

/** 바람이 부는 쪽(three의 x, z에서 잰 방위, 라디안). 낮의 남서풍이다(연출값) */
const WIND = -0.55
/** 학교 깃발의 바탕(선형). 교표 없는 민무늬 푸른색 */
const SCHOOL = new Color(0.006, 0.055, 0.24)

const picture = () => {
  const p = paintTaegukgi(600)
  const t = new DataTexture(p.pixels, p.width, p.height, RGBAFormat, UnsignedByteType)
  t.colorSpace = SRGBColorSpace
  t.generateMipmaps = true
  t.minFilter = LinearMipmapLinearFilter
  t.magFilter = LinearFilter
  t.anisotropy = 8
  t.needsUpdate = true
  return dropPixels(t)
}

/**
 * 바람에 나부끼는 깃발의 한 점. q = 깃대에서 바깥으로 0~1, 아래(-0.5)에서 위(0.5)로 / 가로 길이 size.
 * 깃대 쪽은 묶여 있고 바깥으로 갈수록 크게 물결치며, 바람이 잦아들면 처진다. 물결은 비스듬히 지나간다.
 */
const cloth = (q: N, time: N, size: number, seed: number): N => {
  const u = q.x
  const v = q.y
  const gust = sin(time.mul(0.43).add(seed))
    .mul(0.5)
    .add(sin(time.mul(1.07).add(seed * 2.7)).mul(0.3))
    .mul(0.5)
    .add(0.5)
  const run = time.mul(6.4).add(seed * 5)
  const wave = sin(u.mul(8.2).add(v.mul(1.7)).sub(run))
    .mul(0.056)
    .add(sin(u.mul(14.5).sub(v.mul(2.6)).sub(run.mul(1.43))).mul(0.018))
    .add(sin(u.mul(4.1).sub(run.mul(0.52)).add(1.3)).mul(0.04))
  const loose = saturate(u.mul(1.5)).mul(mix(float(0.75), float(1.2), gust))
  const drop = u
    .mul(u)
    .mul(mix(float(0.3), float(0.1), gust))
    .add(u.mul(0.03))
  const swing = sin(time.mul(0.31).add(seed * 3)).mul(0.16)
  // 물결치는 만큼 가로로 줄어든다
  const x = u.mul(mix(float(0.88), float(0.95), gust))
  const side = wave.mul(loose).add(swing.mul(x))
  return vec3(x, v.mul(2 / 3).sub(drop), side).mul(size)
}

const createCloth = (ctx: CampusContext, pole: Pole, seed: number, time: N, before: N, map: N) => {
  const m = new MeshPhysicalNodeMaterial({ side: 2 })
  m.name = `life-flag-${pole.flag}`
  const q = positionGeometry.xy.add(vec2(0.5, 0))
  const at = (o: N, t: N = time): N => cloth(q.add(o), t, pole.size, seed)
  m.positionNode = movedPosition(at(vec2(0)), at(vec2(0), before))
  const e = 0.012
  const n = cross(at(vec2(e, 0)).sub(at(vec2(-e, 0))), at(vec2(0, e)).sub(at(vec2(0, -e))))
  m.normalNode = normalize(varying(transformNormalToView(normalize(n)))).mul(faceDirection)
  const albedo = (map ? map.sample(uv()).rgb.mul(0.86) : vec3(SCHOOL.r, SCHOOL.g, SCHOOL.b)).toVar('flagColor')
  m.colorNode = albedo
  m.roughnessNode = float(0.78)
  m.sheen = 0.25
  m.sheenRoughness = 0.6
  light(m, ctx, albedo)
  return m
}

/** 대학본부 앞과 실습선 고물의 깃발. 태극기는 셈으로 그린 그림, 다른 하나는 교표 없는 푸른 깃발이다 */
export const createFlags = (ctx: CampusContext, poles: Pole[], root: Group) => {
  const time = uniform(0)
  const before = uniform(0)
  const korea = texture(picture())
  /** 깃발의 자리(소리가 나는 곳) */
  const tops: Point[] = []
  const s = new Shape()
  poles.forEach((p, i) => {
    const y = p.y ?? ctx.groundAt(p.x, p.z)
    const lean = p.lean?.map((v) => v * 0.16) ?? [0, 0]
    const metal = { color: [0.55, 0.56, 0.57], rough: 0.32, metal: 0.85 }
    const r = p.y === undefined ? 0.062 : 0.045
    if (p.y === undefined)
      s.lathe(
        [p.x, y, p.z],
        [
          [-0.3, 0.3],
          [0.22, 0.26],
          [0.22, 0],
        ],
        { color: [0.42, 0.41, 0.38], rough: 0.8 },
        16,
      )
    s.lathe(
      [p.x, y, p.z],
      [
        [0, r],
        [p.h, r * 0.55],
      ],
      metal,
      12,
      lean,
    )
    // 깃봉
    const ball: [number, number][] = Array.from({ length: 7 }, (_, k) => {
      const a = (k / 6) * Math.PI - Math.PI / 2
      return [p.h + 0.09 + Math.sin(a) * 0.09, Math.cos(a) * 0.085]
    })
    s.lathe([p.x, y, p.z], ball, { color: [0.62, 0.42, 0.1], rough: 0.28, metal: 0.9 }, 12, lean)
    const mesh = new Mesh(new PlaneGeometry(1, 1, 26, 14), createCloth(ctx, p, i * 1.7, time, before, p.flag === 'korea' ? korea : null))
    mesh.name = `life-flag/${i}`
    const top = p.h - 0.12 - p.size / 3
    mesh.position.set(p.x + lean[0] * top + Math.cos(WIND) * 0.06, y + top, p.z + lean[1] * top - Math.sin(WIND) * 0.06)
    mesh.rotation.y = WIND
    tops.push({ x: mesh.position.x, y: mesh.position.y, z: mesh.position.z })
    mesh.castShadow = mesh.receiveShadow = true
    // 물결친 만큼 넉넉히 잡는다. 형상은 1m짜리 네모라 그대로 두면 화면 가장자리에서 사라진다
    mesh.geometry.boundingSphere = new Sphere(new Vector3(), p.size * 1.4)
    root.add(mesh)
  })
  const mast = new Mesh(s.build(), createSolidMaterial(ctx, 'life-pole'))
  mast.name = 'life-poles'
  mast.castShadow = mast.receiveShadow = true
  root.add(mast)
  return {
    update(dt: number) {
      before.value = time.value
      // 사인의 정밀도가 떨어지지 않게 가끔 되감는다. 이때 한 프레임 튀는 것은 100분에 한 번이다
      time.value = time.value > 6000 ? 0 : time.value + dt
      const t = time.value
      // cloth의 gust와 같은 식: 바람이 셀 때 천이 크게 펄럭인다
      tops.forEach((at, i) => {
        const gust = 0.5 + 0.5 * (Math.sin(t * 0.43 + i * 1.7) * 0.5 + Math.sin(t * 1.07 + i * 1.7 * 2.7) * 0.3)
        ctx.soundLoop('flag', at, 0.3 + 0.55 * gust, i)
      })
    },
  }
}
