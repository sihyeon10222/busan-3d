import * as TSL from 'three/tsl'
import type { Texture } from 'three/webgpu'
import { hash3, stepBl } from './math'
import { mirroredSky } from './town-mirror'
import { device } from '../lib/device'
import { CEILING, HORIZON, STREET, TRIM, strideFor } from './town-reach'
import { Fn, If, cameraPosition, float, floor, max, mix, positionWorld, saturate, select, smoothstep, uint, uniform, uvec3, vec3, vec4, type N } from './tsl'
import { bakedSun, besideWall, cityUv, lampLight, maps, skyBands, throughAir, world } from './world'

const { Loop, Break } = TSL as unknown as Record<string, N>

/**
 * 도시 전체의 높이 지도를 걸어 유리에 맞은편 건물과 산, 내려다본 땅을 비추는 스위치. 0이면 구워 둔 하늘 열림으로 가린 몫만 어림한다.
 * 걸음 수는 기기 단계가 정한다(device.facade.skyline). 0인 단계는 걷는 셰이더를 아예 조립하지 않아 이 스위치가 듣지 않는다
 */
export const citySkyline = uniform(1)
/** 골목의 창에 길 건너 벽을 비추는 스위치. 0이면 40m 안에 아무것도 없는 것으로 치고 하늘과 먼 동네만 비춘다 */
export const streetGlass = uniform(1)

const inside = (uv: N): N => {
  const e = uv.sub(0.5).abs()
  return smoothstep(0.492, 0.499, e.x.max(e.y)).oneMinus()
}

/**
 * p에서 dir 쪽으로 보이는 것. x = 하늘이 보이는 몫, y = 걸린 곳까지의 수평 거리(m), z = 그곳의 건물 높이(m), w = 그곳의 땅 높이(m).
 * 내려가는 시선은 땅에, 올라가는 시선은 건물이나 산에 걸린다. 경계는 거리에 비례한 폭으로 부드럽게 넘긴다.
 */
export const lookOverCity: N = Fn(([p, dir]: N[]) => {
  // 셰이더를 조립할 때(재질을 처음 그릴 때) 읽으므로 기기 단계가 정해진 뒤의 값이다
  const stride = strideFor(device.facade.skyline)
  const flat = max(dir.xz.length(), 0.04).toVar()
  const ahead = dir.xz.div(flat).toVar()
  const rise = dir.y.div(flat).toVar()
  const s = float(stride.first).toVar()
  const blocked = float(0).toVar()
  const at = float(stride.first * stride.grow ** stride.steps).toVar()
  const roofs = float(0).toVar()
  const land = float(0).toVar()
  Loop(stride.steps, () => {
    const q = p.xz.add(ahead.mul(s)).toVar()
    const uv = cityUv(vec3(q.x, 0, q.y)).toVar()
    const ground = maps.terrain.sample(uv).level(0).r.toVar()
    const roof = maps.rooftop.sample(uv).level(0).r.mul(255).toVar()
    const soft = s.mul(0.012).add(1.5)
    // 지도의 지붕 높이는 둘레의 최고값을 편 것이라 건물이 실제보다 뚱뚱하다. 그대로 쓰면 하늘이 너무 가려져 유리가 벽빛으로 죽는다
    const a = smoothstep(soft.negate(), soft, ground.add(roof.mul(TRIM)).sub(p.y.add(rise.mul(s))))
      .mul(inside(uv))
      .toVar()
    If(a.greaterThan(blocked), () => {
      blocked.assign(a)
      at.assign(s)
      roofs.assign(roof)
      land.assign(ground)
    })
    If(blocked.greaterThan(0.98).or(p.y.add(rise.mul(s)).greaterThan(CEILING)), () => void Break())
    s.mulAssign(stride.grow)
  })
  return vec4(blocked.oneMinus(), at, roofs, land)
})

/**
 * 비친 면이 받는 하늘빛(확산용 환경의 평균 world.fillSky에 곱하는 몫). 벽은 하늘의 절반과 맞은편을 보고 창과 발코니의 그늘이 섞여 평균보다 어둡다.
 * 지붕과 길은 하늘을 다 본다(온 방향 평균에는 어두운 땅 쪽 절반이 들어 있어 1보다 크다). 연출값
 */
const SKY_ON = { wall: vec3(0.64, 0.68, 0.72), flat: 1.5 } as const

/**
 * lookOverCity가 찾은 자리의 밝기: 해가 드는 벽과 그늘진 벽, 내려다본 지붕과 길, 산, 바다. 밤에는 그 자리의 가로등 빛.
 * 벽의 방향과 색은 알 수 없어 어림한다(연출값). skyUp = 시선을 위로 뒤집어 읽은 하늘(바다가 되비추는 빛)
 */
export const cityColor: N = Fn(([p, dir, seen, skyUp]: N[]) => {
  const flat = max(dir.xz.length(), 0.04)
  const ahead = dir.xz.div(flat).toVar()
  const s = seen.y.toVar()
  const q = p.xz.add(ahead.mul(s)).toVar()
  const ground = seen.w.toVar()
  const y = max(p.y.add(dir.y.div(flat).mul(s)), ground.add(0.5)).toVar()
  const built = smoothstep(2, 5, seen.z).toVar()
  // 지붕보다 위에서 닿았으면 지붕 면이다
  const top = smoothstep(-2, 1, y.sub(ground).sub(seen.z)).mul(built)
  const down = stepBl(dir.y, 0, -0.08)
  const lit = bakedSun(vec3(q.x, y, q.y)).toVar()
  const air = vec3(0.66, 0.84, 1)
  // 그늘진 면이 받는 빛은 보이는 하늘(hazeSky)이 아니라 확산용 환경에서 온다. 보이는 하늘은 그보다 어둡고 푸르다
  const sky = vec3(world.fillSky).toVar()
  const beam = vec3(world.hazeSun)
    .mul(4 * Math.PI)
    .div(air)
    .mul(world.sunUp)
    .mul(lit)
    .toVar()
  // 마주 선 벽은 대개 이쪽을 보지만 절반쯤은 비껴 서 있다
  const onWall = sky.mul(SKY_ON.wall).add(beam.mul(max(ahead.negate().dot(world.sunDir.xz), 0).mul(0.4 / Math.PI)))
  const onFlat = sky.mul(SKY_ON.flat).add(beam.mul(max(world.sunDir.y, 0)).div(Math.PI))
  const block = hash3(uvec3(uint(floor(q.x.div(48)).add(8192)), uint(floor(q.y.div(48)).add(8192)), uint(7))).toVar()
  const wall = mix(float(0.1), float(0.26), block.x).mul(mix(vec3(1, 0.93, 0.84), vec3(0.94, 0.98, 1), block.y))
  const roof = mix(vec3(0.27, 0.27, 0.26), vec3(0.16, 0.25, 0.2), select(block.z.greaterThan(0.7), float(1), float(0)))
  const road = vec3(0.1, 0.1, 0.098)
  const hill = vec3(0.05, 0.066, 0.03)
  const open = mix(hill.mul(0.8), road, down)
  const matter = mix(open, mix(wall, roof, top), built).toVar()
  const out = matter.mul(mix(mix(onFlat, onWall, built), onFlat, top)).toVar()
  // 바다는 하늘을 되비춘다
  const sea = stepBl(ground, 0.6, 0.3).mul(built.oneMinus())
  out.assign(mix(out, skyUp.mul(vec3(0.36, 0.42, 0.46)), sea))
  // 밤에는 그 자리의 가로등과 가게 불빛, 건물이면 켜진 창의 평균
  If(world.night.greaterThan(0.001), () => {
    out.addAssign(
      lampLight(vec3(q.x, y, q.y))
        .mul(matter)
        .div(Math.PI)
        .mul(sea.oneMinus()),
    )
    out.addAssign(vec3(1, 0.8, 0.56).mul(built.mul(top.oneMinus()).mul(0.0011).mul(world.night)))
  })
  // 먼 것은 공기에 묻힌다. 화면의 공기 원근과 같은 두 성분(흰 해무, 푸른 맑은 공기)과 같은 수평선 색이다
  return throughAir(out, dir, s)
})

/**
 * p의 유리(바른 방향 n)가 dir 쪽에서 비추는 길 건너의 집들. rgb = 밝기, a = 하늘을 가린 몫.
 * 유리와 나란한 벽 한 장이 길 건너에 서 있다고 보고, 집마다 높이와 색을 달리한다. 창 줄, 1층의 간판 띠, 사이 골목은 어림한 연출이다.
 * 그림은 공용 노드가 이미 읽는 것(하늘 트임, 구운 그늘)뿐이라 표본기가 늘지 않는다
 */
const acrossStreet: N = Fn(([p, dir, n, above]: N[]) => {
  const out = vec4(0).toVar()
  const uv = cityUv(p).toVar()
  const ground = maps.terrain.sample(uv).level(0).r.toVar()
  const h = p.y.sub(ground).max(0).toVar()
  const roofs = maps.rooftop.sample(uv).level(0).r.mul(255).max(3).toVar()
  const flat = max(dir.xz.length(), 0.04).toVar()
  const ahead = dir.xz.div(flat).toVar()
  // 벽을 따라 비스듬히 나간 시선은 길을 따라가므로 먼 동네(높이 지도)에 맡긴다
  const facing = ahead.dot(n.xz).toVar()
  const share = smoothstep(STREET.roof[0], STREET.roof[1], h.div(roofs))
    .oneMinus()
    .mul(smoothstep(0.1, 0.3, facing))
    .mul(streetGlass)
    .toVar()
  If(share.greaterThan(0.01), () => {
    const bands = skyBands(p.add(n.mul(9))).toVar()
    const limit = bands.x.oneMinus().mul(STREET.low).add(bands.y.oneMinus().mul(STREET.high)).toVar()
    const side = vec3(n.z, 0, n.x.negate()).toVar()
    const across = mix(float(STREET.across[0]), float(STREET.across[1]), bands.y).toVar()
    const s = across.div(facing.max(0.3)).toVar()
    const q = p.xz.add(ahead.mul(s)).toVar()
    const rise = dir.y.div(flat).toVar()
    const y = h.add(rise.mul(s)).toVar()
    const u = q.dot(side.xz).add(4096).toVar()
    const lot = floor(u.div(STREET.house)).toVar()
    const wall = uint(floor(n.x.mul(31).add(n.z.mul(57)).add(128)))
    const house = hash3(uvec3(uint(lot), wall, uint(41))).toVar()
    const more = hash3(uvec3(uint(lot), wall, uint(97))).toVar()
    // 화소 하나가 비친 벽에서 덮는 폭
    const foot = p.sub(cameraPosition).length().add(s).mul(0.0012).add(0.02).toVar()
    const top = limit.mul(mix(float(0.72), float(1.28), house.x)).toVar()
    const shut = smoothstep(foot.div(s).add(0.02), foot.div(s).add(0.02).negate(), rise.sub(top))
    // 집과 집 사이의 틈
    const gap = u.div(STREET.house).fract().sub(0.5).abs().mul(STREET.house).toVar()
    const inGap = smoothstep(4.5 - 0.35, 4.5 - 0.2, gap).mul(select(more.x.lessThan(0.4), float(1), float(0)))
    const grey = mix(float(0.2), float(0.5), house.y).toVar()
    const tone = select(more.y.lessThan(0.22), vec3(0.24, 0.13, 0.095), mix(vec3(1, 0.95, 0.87), vec3(0.93, 0.98, 1), more.y).mul(grey)).toVar()
    const band = (x: N, half: number, w: N): N => smoothstep(float(half).add(w), float(half).sub(w), x)
    const floors = y.div(3).fract().sub(0.52).abs()
    const bays = u
      .div(mix(float(2.3), float(3.2), house.z))
      .fract()
      .sub(0.5)
      .abs()
    const panes = band(floors, 0.24, foot.div(3).add(0.015))
      .mul(band(bays, 0.3, foot.div(2.6).add(0.015)))
      .mul(smoothstep(3.2, 3.6, y))
    // 1층은 어두운 유리와 문, 그 위에 간판 띠
    const shopfront = smoothstep(2.9, 2.6, y).mul(select(bays.lessThan(0.4), float(1), float(0.3)))
    const board = band(y.sub(3.25).abs(), 0.42, foot.add(0.03)).mul(select(more.z.lessThan(0.6), float(0.8), float(0)))
    const hue = more.z
      .mul(10)
      .add(vec3(0, 2.1, 4.2))
      .cos()
      .mul(0.13)
      .add(0.22)
    const paint = mix(mix(tone.mul(shopfront.mul(0.62).oneMinus()), hue, board), vec3(0.055, 0.06, 0.065), panes).toVar()
    const road = vec3(0.1, 0.1, 0.098)
    const matter = mix(paint, road, smoothstep(0.1, -0.1, y)).mul(inGap.mul(0.75).oneMinus())
    const sky = vec3(world.fillSky).mul(SKY_ON.wall).mul(bands.y.mul(0.7).add(0.3))
    const beam = vec3(world.hazeSun)
      .mul(4 * Math.PI)
      .div(vec3(0.66, 0.84, 1))
      .mul(world.sunUp)
    const lit = bakedSun(vec3(q.x, y.add(ground), q.y).sub(vec3(ahead.x, 0, ahead.y).mul(2)))
    const light = sky.add(
      beam
        .mul(max(n.xz.negate().dot(world.sunDir.xz), 0))
        .mul(lit)
        .div(Math.PI),
    )
    const seen = matter.mul(light).toVar()
    If(world.night.greaterThan(0.001), () => {
      seen.addAssign(
        lampLight(vec3(q.x, y.add(ground), q.y))
          .mul(matter)
          .div(Math.PI),
      )
      const lamp = select(hash3(uvec3(uint(floor(u.div(2.7))), uint(floor(y.div(3)).add(8)), wall)).x.lessThan(0.3), float(1), float(0))
      seen.addAssign(vec3(1, 0.8, 0.56).mul(panes.mul(lamp).mul(0.004).mul(world.night)))
    })
    // 낮은 단계는 벽 위로 보이는 것을 하늘로 친다. 그러면 골목의 창이 높이 지도를 걷지 않아(읽기 18번) 이 함수의 읽기(9번 안팎)를 더해도 전보다 가볍다
    out.assign(device.tier === 0 ? vec4(seen, shut.mul(share)) : vec4(mix(above, seen, shut), share))
  })
  return out
})

/** 매끈한 유리가 dir 쪽에서 되비추는 빛: 하늘, 또는 도시 전체 높이 지도에서 찾은 맞은편 */
export const cityMirror = (sky: Texture, dir: N, level: N, face: N): N =>
  Fn(() => {
    const p = vec3(positionWorld).toVar()
    const d = vec3(dir).toVar()
    const n = vec3(face).toVar()
    // 높이 지도가 닿지 않는 먼 곳의 지평선에는 산줄기와 바다 안개가 걸려 있어, 하늘 돔의 맨 아랫단보다 어둡다.
    // 그대로 비추면 수평으로 바라본 먼 고층의 유리가 하늘만큼 희게 뜬다
    const above = mirroredSky(sky, d, level)
      .mul(mix(float(HORIZON.dim), float(1), smoothstep(0, HORIZON.top, d.y)))
      .toVar()
    const out = vec3(above).toVar()
    const walk = () => {
      const seen = lookOverCity(p, d).toVar()
      If(seen.x.lessThan(0.999), () => {
        const flipped = mirroredSky(sky, vec3(d.x, d.y.abs().max(0.02), d.z), level)
        out.assign(mix(cityColor(p, d, seen, flipped), above, saturate(seen.x)))
      })
    }
    const guess = () => {
      // 걸음을 끈 단계: 구워 둔 하늘 열림(지평선 쪽과 그 위)으로 가린 몫만 어림한다. 하늘을 다 비추면 골목의 창이 흰 종이가 된다
      const bands = skyBands(besideWall).toVar()
      const open = mix(bands.x, bands.y, smoothstep(0.15, 0.5, d.y))
      const beam = vec3(world.hazeSun)
        .mul(4 * Math.PI)
        .div(vec3(0.66, 0.84, 1))
        .mul(world.sunUp)
        .mul(bakedSun(besideWall))
      const across = vec3(world.fillSky)
        .mul(SKY_ON.wall)
        .add(beam.mul(0.2 / Math.PI))
        .mul(0.18)
      out.assign(mix(across, above, open))
    }
    // 걸음이 없는 단계(휴대폰)는 걷는 가지를 조립하지 않는다. 셰이더가 짧아지고 조립이 빨라진다
    if (device.facade.skyline > 0) {
      const near = acrossStreet(p, d, n, above).toVar()
      // 길 건너의 벽에 다 가린 시선은 먼 동네를 걷지 않는다
      If(near.a.lessThan(0.99), () => {
        If(citySkyline.greaterThan(0.5), walk).Else(guess)
      })
      out.assign(mix(out, near.rgb, near.a))
    } else guess()
    return out
  })()

/** 벽과 유리가 한 화소에 섞일 때 유리의 거울 반사가 차지하는 몫: 프레넬로 무게를 준다(three가 섞인 반사율을 다시 곱하므로) */
export const mirrorShare = (glass: N, f0Glass: N, f0Wall: N, cosine: N): N => {
  const k = cosine.saturate().oneMinus().pow(5)
  const g = glass.mul(mix(f0Glass, float(1), k))
  const w = glass.oneMinus().mul(mix(f0Wall, float(1), k))
  return g.div(g.add(w).max(1e-5))
}
