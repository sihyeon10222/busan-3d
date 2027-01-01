import { DataArrayTexture, LinearFilter, LinearMipmapLinearFilter, RGBAFormat, RepeatWrapping, UnsignedByteType } from 'three/webgpu'
import { device } from '../../../shared/lib/device'
import { loadJson, loadPixels } from '../../../shared/lib/loader'
import { dropPixels } from '../../../shared/scene/release-uploaded'
import { surfFits, unpackSurf } from './surface-codes'
import { tidying } from './tidy-marks'
import { hash3 } from '../../../shared/tsl/math'
import {
  cameraViewMatrix,
  float,
  floor,
  max,
  mix,
  saturate,
  smoothstep,
  texture,
  uint,
  uniform,
  uvec3,
  vec2,
  vec3,
  vec4,
  type N,
} from '../../../shared/tsl/tsl'

/**
 * 도로와 지면이 함께 읽는 재질 그림(global/surf.webp, scripts/web/bake_surf.py). 순서와 값은 굽기 스크립트의 LAYERS, zones/tex/index.json과 같아야 한다.
 * size = 그림 한 장이 덮는 길이(m), slope = 기울기 채널의 배율.
 */
export const SURF = {
  asphalt: { layer: 0, size: 4.04, slope: 0.2657 },
  asphaltOld: { layer: 1, size: 3.0, slope: 0.4639 },
  cracked: { layer: 2, size: 2.23, slope: 1.2142 },
  concrete: { layer: 3, size: 2.16, slope: 0.609 },
  granite: { layer: 4, size: 0.5, slope: 0.6743 },
  grass: { layer: 5, size: 1.2, slope: 6.7765 },
  dirt: { layer: 6, size: 2.0, slope: 1.0346 },
  rock: { layer: 7, size: 2.8, slope: 1.1187 },
} as const
export type SurfLayer = (typeof SURF)[keyof typeof SURF]
const LAYERS = Object.keys(SURF).length
/** 밝기 배율이 1, 기울기가 0이 되는 화소. 그림을 받기 전과 덮개가 없을 때 무늬 없는 값이 된다 */
const NEUTRAL = [161, 128, 128, 255]

const arrayOf = (data: Uint8Array<ArrayBuffer>, size: number) => {
  const t = new DataArrayTexture(data, size, size, LAYERS)
  t.format = RGBAFormat
  t.type = UnsignedByteType
  t.wrapS = t.wrapT = RepeatWrapping
  t.generateMipmaps = size > 1
  t.minFilter = size > 1 ? LinearMipmapLinearFilter : LinearFilter
  t.magFilter = LinearFilter
  t.anisotropy = 8
  t.needsUpdate = true
  return t
}

const blank = () => {
  const d = new Uint8Array(4 * LAYERS)
  for (let i = 0; i < LAYERS; i++) d.set(NEUTRAL, i * 4)
  return arrayOf(d, 1)
}

const surf = texture(blank())

/**
 * 새 효과를 끄는 스위치. 낮은 기기 단계에서 값을 0으로 둔다.
 * pattern: 도로와 지면의 무늬(줄눈, 땜질, 분류별 바닥). relief: 법선 요철. decals: 맨홀과 노면 그림. grain: 길바닥의 결(재질 그림의 밝기)만. 무늬를 모두 끈 단계도 작은 그림으로 결은 남긴다.
 */
export const surfaceSwitch = { pattern: uniform(1), relief: uniform(1), decals: uniform(1), grain: uniform(1) }

/**
 * 스위치의 처음 값을 건다. 기기 단계(shared/lib/device.ts의 surface)가 정하고, 주소의 `ground=`가 더 끈다(시험용):
 * `0`은 모두 끔, `flat`은 요철만 끔, `nodecal`은 바닥 그림만 끔, `half`는 분류·거리 그림을 절반 크기로, `rawmark`는 겹친 노면 표시를 그대로.
 * 재질을 만들기 전에 한 번 부른다(모듈을 불러올 때 읽으면 가장 높은 단계의 값으로 굳는다).
 */
export const readSurfaceSwitch = (params: URLSearchParams) => {
  const v = (params.get('ground') ?? '').split(',')
  const d = device.surface
  const off = v.includes('0')
  tidying.on = !v.includes('rawmark')
  const on = { pattern: d.pattern && !off, relief: d.relief && !off && !v.includes('flat'), decals: d.decals && !off && !v.includes('nodecal') }
  surfaceSwitch.pattern.value = on.pattern ? 1 : 0
  surfaceSwitch.relief.value = on.relief ? 1 : 0
  surfaceSwitch.decals.value = on.decals ? 1 : 0
  const grain = d.grain && !off
  surfaceSwitch.grain.value = grain ? 1 : 0
  return {
    /** 분류·거리 그림을 절반 판(_k2, 512)으로 받는다. 가까운 지면 그림을 512로 올리는 단계가 그렇다 */
    half: v.includes('half') || device.ground.nearSize < 1024,
    /** 셋을 모두 껐다. 분류·거리 그림, 재질 그림, 바닥 그림을 받지 않는다 */
    plain: !on.pattern && !on.relief && !on.decals,
    decals: on.decals,
    /** 무늬는 껐지만 길바닥의 결은 작은 그림(surf_s.webp)으로 남긴다 */
    grain,
  }
}

/** 재질 그림을 받아 끼운다. small이면 휴대폰 3단계의 작은 판(한 변 128, GPU 0.7MB).  덮개에 없으면(옛 자료) 무늬 없는 값으로 남는다. */
export const loadSurfaceDetail = async (small = false) => {
  const name = small ? 'surf_s' : 'surf'
  const meta = await loadJson<{ size: number; layers: { name: string; size: number; slope: number }[] }>(`global/${name}.json`).catch(() => null)
  if (!meta) return
  const table = Object.values(SURF)
  if (meta.layers.length !== LAYERS || meta.layers.some((l, i) => Math.abs(l.size - table[i].size) > 1e-3 || Math.abs(l.slope - table[i].slope) > 1e-3))
    console.warn('재질 그림의 층이 SURF 표와 다르다. bake_surf.py와 surface-detail.ts를 맞출 것')
  // 층을 세로로 쌓은 띠 그림이라 통째로 받는다. 장치의 그림 한도(기본 8192)에 맞춰 줄어들면 층이 어긋나 무늬가 늘어진 얼룩이 된다
  const px = await loadPixels(`global/${name}.webp`, { whole: true })
  if (!surfFits(px.width, px.height, meta.size, LAYERS)) return console.warn('재질 그림의 크기가 surf.json과 다르다', px.width, px.height)
  surf.value = dropPixels(arrayOf(unpackSurf(px.pixels, meta.size, LAYERS), meta.size))
}

/** 그림 한 층을 읽는다. uv는 m 단위 좌표를 그림 크기로 나눈 값. 가지 안에서 읽을 때는 가지 밖에서 구한 기울기(gx, gy)를 준다. */
const read = (uv: N, l: SurfLayer, gx?: N, gy?: N): N => {
  const s = surf.sample(uv).depth(l.layer)
  return gx ? s.grad(gx, gy) : s
}

/**
 * 그림 한 장이 화면에서 몇 화소밖에 안 되면 밝기 무늬를 평균(1)으로 보낸다. 그림은 2~4m마다 되풀이되어,
 * 하늘에서 내려다보면 밉으로 흐려진 얼룩이 고른 격자로 드러난다. 화소 크기는 기울기와 같이 두 축의 기하평균으로 잰다.
 */
const calm = (shade: N, size: N | number, gx?: N, gy?: N): N => {
  if (!gx || !gy) return shade
  const footprint = gx.length().mul(gy.length()).sqrt()
  return mix(shade, float(1), smoothstep(float(size).mul(0.03), float(size).mul(0.085), footprint))
}

/** 밝기 배율(평균 1)과 높이의 기울기(가로, 세로)를 한 번에 읽는다. p는 m 단위. */
export const surface = (p: N, l: SurfLayer, gx?: N, gy?: N) => {
  const s = read(p.div(l.size), l, gx?.div(l.size), gy?.div(l.size))
  return {
    shade: calm(s.r.mul(s.r).mul(2.5), l.size, gx, gy),
    slope: s.gb
      .sub(128 / 255)
      .mul((255 / 127) * l.slope)
      .mul(surfaceSwitch.relief),
  }
}

/** 두 층 가운데 하나를 골라 읽는다(pickB가 1이면 b). 한 번만 읽으므로 섞지 않고 고른다. */
export const surfaceMix = (p: N, a: SurfLayer, b: SurfLayer, pickB: N, gx: N, gy: N) => {
  const size = mix(float(a.size), float(b.size), pickB)
  const s = surf
    .sample(p.div(size))
    .depth(mix(float(a.layer), float(b.layer), pickB))
    .grad(gx.div(size), gy.div(size))
  return {
    shade: calm(s.r.mul(s.r).mul(2.5), size, gx, gy),
    slope: s.gb
      .sub(128 / 255)
      .mul(255 / 127)
      .mul(mix(float(a.slope), float(b.slope), pickB))
      .mul(surfaceSwitch.relief),
  }
}

/**
 * 그림의 되풀이를 흩는 좌표. 넓은 잡음(n, 0~1)이 가르는 덩어리마다 그림을 다른 자리에서 읽는다. fray(0~1의 고운 잡음)가 덩어리의 경계를 들쭉날쭉하게 한다.
 * 아스팔트의 굵은 금은 3m마다 되풀이되어, 어느 골목에서나 같은 금이 줄지어 보였다
 */
export const scattered = (p: N, n: N, fray: N): N => {
  const r = hash3(uvec3(uint(floor(n.mul(11).add(fray.mul(0.25)))), uint(5), uint(29)))
  return p.add(r.xy.mul(7.3))
}

/** 폭 w(m)의 선이 화소를 덮는 비율. 화소보다 가늘어지면 그만큼 옅어져 멀리서 깜박이거나 뚝 끊기지 않는다. */
export const line = (dist: N, w: number | N, px: N): N =>
  saturate(float(w).mul(0.5).sub(dist).div(max(px, 1e-5)).add(0.5)).mul(saturate(float(w).div(max(px, 1e-5))))

/** 바닥(위를 보는 면)의 법선을 기울기(동쪽, 북쪽)만큼 기울인 화면 공간 법선. */
export const tiltedNormal = (n: N, slope: N): N =>
  cameraViewMatrix
    .mul(
      vec4(
        vec3(n)
          .sub(vec3(1, 0, 0).mul(slope.x))
          .sub(vec3(0, 0, -1).mul(slope.y))
          .normalize(),
        0,
      ),
    )
    .xyz.normalize()

/** 방위 번호(0~31, 180도를 32단계로)에서 길 방향의 단위 벡터(xz 평면). scripts/tiles/tile_ground.py의 hq()와 짝이다. */
export const headingVector = (index: N): N => {
  const a = float(index).mul(Math.PI / 32)
  return vec2(a.cos(), a.sin())
}
