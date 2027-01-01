import { Vector3 } from 'three/webgpu'
import { hash3, modFloor, stepBl } from '../../../shared/tsl/math'
import { dFdx, dFdy, float, floor, max, mix, round, select, smoothstep, uint, uniform, uniformArray, uvec3, vec2, vec3, type N } from '../../../shared/tsl/tsl'
import { maps } from '../../../shared/tsl/world'
import { stripes } from './facade-pattern'

/** 벽의 마감. 사진의 주택가에서 읽은 다섯 가지(docs/web/v2/photo_street.md 3.3~3.5, D3) */
export const WALL = { paint: 0, tile: 1, brick: 2, dryvit: 3, panel: 4 } as const

/**
 * 외벽 종류마다 건물 난수(0~1)를 자르는 자리: [판(석재·금속), 타일, 드라이비트]까지의 누적 몫. 나머지는 미장 페인트.
 * 벽돌은 벽색이 붉을 때만 쓴다(벽색은 건물 전체가 같아 난간과 본체가 어긋나지 않는다).
 * 끝의 한 줄은 종류를 모르는 벽(난간, 옥탑, 기단)의 몫이다.
 */
export const WALL_CUTS: readonly (readonly [number, number, number])[] = [
  [0, 0.05, 0.1], // apt_old
  [0, 0, 0.05], // apt_new
  [0.04, 0.25, 0.45], // apt_back
  [0.3, 0.7, 1], // officetel
  [0.4, 0.8, 1], // hotel
  [0.15, 0.6, 0.8], // shop_old
  [0.8, 1, 1], // shop_new
  [0.1, 0.5, 0.8], // villa
  [0, 0.12, 0.2], // house
  [1, 1, 1], // curtain
  [0.75, 1, 1], // office
  [0.04, 0.25, 0.45], // side
  [0, 0.3, 0.4], // school
  [0, 0, 0], // industrial
  [0.3, 0.6, 0.7], // shopfront
  [0.8, 1, 1], // podium
  [0, 0, 0.05], // corridor
  [0.15, 0.5, 0.7], // entry
  [0.15, 0.5, 0.7], // home
  [0.3, 0.6, 0.7], // shop_low
  [0.1, 0.5, 0.8], // lane
  [0, 0.12, 0.2], // sash
  [0.04, 0.25, 0.45], // 종류 없음
]

/** 같은 규칙의 숫자판(시험용) */
export const wallKindNumber = (cuts: readonly [number, number, number], roll: number, red: boolean) =>
  red ? WALL.brick : roll < cuts[0] ? WALL.panel : roll < cuts[1] ? WALL.tile : roll < cuts[2] ? WALL.dryvit : WALL.paint

/** 벽 무늬를 끄는 스위치(0이면 민벽). 휴대폰 단계에서 끈다 */
export const wallDetail = uniform(1)

interface WallInput {
  seed: N
  /** 외벽 종류(0 ~ families-1). 종류 없는 벽은 families */
  family: N
  families: number
  u: N
  v: N
  bay: N
  storey: N
  wallHash: N
  color: N
  age: N
  /** 창 있는 벽이면 1 */
  windowed: N
}

/**
 * 벽의 마감 무늬: 10cm 타일 격자, 벽돌과 층 사이 띠, 드라이비트의 층 줄눈, 석재·금속 판의 줄눈.
 * 줄눈은 화소가 덮는 몫으로 그려, 멀어지면 깜박이지 않고 평균색으로 넘어간다.
 * 돌려주는 값: 색, 거칠기, 높이(m. 법선 요철에 쓴다)
 */
export const wallSurface = (w: WallInput) => {
  const fu = vec2(dFdx(w.u), dFdy(w.u)).length().toVar('wallFootU')
  const fv = vec2(dFdx(w.v), dFdy(w.v)).length().toVar('wallFootV')
  const foot = max(fu, fv)
  const building = hash3(uvec3(w.seed, uint(5), uint(41))).toVar('wallOfBuilding')
  const rows = [...WALL_CUTS.slice(0, w.families), WALL_CUTS[WALL_CUTS.length - 1]]
  const cut = uniformArray(rows.map((c) => new Vector3(...c))).element(w.family.min(uint(w.families)))
  const red = stepBl(w.color.x.div(w.color.z.max(0.01)), 1.7, 2.6)
  const kind = select(
    red.greaterThan(0.5),
    float(WALL.brick),
    select(
      building.x.lessThan(cut.x),
      float(WALL.panel),
      select(building.x.lessThan(cut.y), float(WALL.tile), select(building.x.lessThan(cut.z), float(WALL.dryvit), float(WALL.paint))),
    ),
  ).toVar('wallKind')
  const is = (k: number): N => select(kind.sub(k).abs().lessThan(0.5), float(1), float(0)).mul(wallDetail)
  const id = (a: N, b: N): N => hash3(uvec3(uint(a.add(8192)), uint(b.add(8192)), w.seed))
  // 낱장마다 다른 밝기는 낱장이 보일 때만
  const each = smoothstep(0.02, 0.09, foot).oneMinus()

  const wallUv = vec2(w.u.add(w.wallHash.mul(97)), w.v)
  const n1 = maps.noise.sample(wallUv.mul(0.35 / 4)).x
  const n2 = maps.noise.sample(wallUv.mul(2.6 / 8)).z
  const fine = maps.noise.sample(wallUv.mul(9 / 32)).w
  const concrete = maps.detailB.sample(wallUv.div(2.6)).a.mul(2)
  const tone = w.color.mul(0.9).mul(n1.mul(0.12).add(0.94))

  // 미장 페인트: 콘크리트 결과 층마다의 옅은 이음
  const slab = stripes(w.v, w.storey, 0.03, fv)
  const paint = tone.mul(mix(float(1), concrete, 0.45)).mul(slab.mul(0.1).oneMinus())

  // 타일: 10cm 격자, 4~5mm 줄눈
  const grout = max(stripes(w.u, 0.1, 0.005, fu), stripes(w.v, 0.1, 0.005, fv))
  const tileTone = id(floor(w.u.div(0.1)), floor(w.v.div(0.1)))
    .x.sub(0.5)
    .mul(0.1)
    .mul(each)
    .add(1)
  const tile = mix(tone.mul(1.05).mul(tileTone), mix(tone.mul(0.5), vec3(0.3, 0.3, 0.29), 0.4), grout)

  // 벽돌: 0.20 x 0.06에 10mm 흰 줄눈, 한 줄씩 반 장 어긋난다. 건물의 60%는 층마다 화강석 띠(0.24)
  const course = floor(w.v.div(0.07))
  const shifted = w.u.add(modFloor(course, float(2)).mul(0.105))
  const bed = stripes(w.v, 0.07, 0.011, fv)
  // 줄이 화소보다 잘면 어긋난 세로 줄눈이 줄마다 깜박인다. 평균으로 넘긴다
  const head = mix(stripes(shifted, 0.21, 0.011, fu), float(0.011 / 0.21), smoothstep(0.02, 0.06, fv))
  const mortar = max(bed, head)
  const brickTone = id(floor(shifted.div(0.21)), course)
    .x.sub(0.5)
    .mul(0.3)
    .mul(each)
    .add(1)
  const band = stripes(w.v.add(0.12), w.storey, 0.24, fv)
    .mul(select(building.y.lessThan(0.6), float(1), float(0)))
    .mul(w.windowed)
  const brick = mix(
    mix(tone.mul(brickTone).mul(n2.mul(0.2).add(0.9)), vec3(0.4, 0.39, 0.37), mortar),
    vec3(0.36, 0.355, 0.34).mul(fine.mul(0.3).add(0.85)),
    band,
  )

  // 드라이비트: 잔 알갱이와 층마다의 수평 줄눈
  const groove = stripes(w.v, w.storey, 0.02, fv)
  const dryvit = tone.mul(fine.mul(0.1).add(0.95)).mul(groove.mul(0.45).oneMinus())

  // 석재·금속 판: 창 칸과 층에 맞춘 줄눈. 판마다 밝기가 조금 다르다
  const pu = select(w.windowed.greaterThan(0.5), w.bay.div(max(round(w.bay.div(0.75)), 1)), float(0.75))
  const pv = w.storey.div(max(round(w.storey.div(0.95)), 1))
  const seam = max(stripes(w.u, pu, 0.008, fu), stripes(w.v, pv, 0.008, fv))
  const metal = select(building.z.lessThan(0.35), float(1), float(0))
  const sheet = id(floor(w.u.div(pu)), floor(w.v.div(pv)))
    .x.sub(0.5)
    .mul(0.1)
    .mul(smoothstep(0.2, 0.8, foot).oneMinus())
    .add(1)
  const panel = mix(tone.mul(sheet).mul(mix(fine.mul(0.16).add(0.92), float(1), metal)), tone.mul(0.22), seam)

  // 스위치가 꺼지면 다섯 몫이 모두 0이라 민벽이 남는다
  const plain = w.color.mul(0.86).mul(n1.mul(0.28).add(0.86)).mul(n2.mul(0.1).add(0.95))
  const share = [is(WALL.paint), is(WALL.tile), is(WALL.brick), is(WALL.dryvit), is(WALL.panel)]
  const blend = (plainValue: N, values: N[]): N => values.reduce<N>((acc, v, i) => mix(acc, v, share[i]), plainValue)
  // 바닥선 밑: 비탈에서 길까지 내려온 아랫단. 벽 마감이 그대로 이어지면 창 없는 민벽이 되므로 돌을 쌓은 축대나 시멘트 기단으로 바꾼다
  const below = stepBl(w.v, 0, -0.04).mul(wallDetail)
  const layer = floor(w.v.div(0.32))
  const stagger = w.u.add(modFloor(layer, float(2)).mul(0.31))
  const joint = max(stripes(w.v, 0.32, 0.025, fv), stripes(stagger, 0.62, 0.025, fu))
  const block = id(floor(stagger.div(0.62)), layer)
    .x.mul(0.35)
    .mul(smoothstep(0.1, 0.4, foot).oneMinus())
    .add(0.82)
  const stone = mix(vec3(0.3, 0.29, 0.27).mul(block).mul(fine.mul(0.4).add(0.8)), vec3(0.13, 0.125, 0.115), joint)
  const cement = vec3(0.34, 0.335, 0.32).mul(concrete.mul(0.5).add(0.5)).mul(n1.mul(0.3).add(0.85))
  const masonry = select(building.z.lessThan(0.45), stone, cement)
  const color = mix(blend(plain, [paint, tile, brick, dryvit, panel]), masonry, below)
  const finish = blend(float(0.82), [
    float(0.86),
    mix(float(0.3), float(0.9), grout),
    mix(mix(float(0.9), float(0.95), mortar), float(0.55), band),
    float(0.93),
    mix(mix(float(0.42), float(0.3), metal), float(0.9), seam),
  ])
  const roughness = mix(finish, float(0.92), below)
  const height = blend(float(0), [
    concrete.sub(1).mul(0.0012),
    grout.mul(-0.002),
    mortar.mul(-0.004).add(band.mul(0.008)),
    groove.mul(-0.008).add(fine.sub(0.5).mul(0.0008)),
    seam.mul(-0.006),
  ])
  // 요철은 화소가 1cm보다 작을 때만 읽힌다. 그 밖에서는 줄눈이 낱장 폭의 비탈로 번져 비늘이 된다
  return { color, roughness, height: height.mul(smoothstep(0.003, 0.011, foot).oneMinus()), n1, n2, kind }
}
