import {
  Data3DTexture,
  LinearFilter,
  Node,
  RGBAFormat,
  UnsignedByteType,
  Vector3,
  type MeshPhysicalNodeMaterial,
  type NodeBuilder,
  type Scene,
  type Texture,
} from 'three/webgpu'
import type { Container } from '../../../shared/lib/container'
import { device } from '../../../shared/lib/device'
import { shrinkLayers } from '../../../shared/lib/shrink-layers'
import {
  Fn,
  If,
  float,
  log2,
  max,
  mix,
  normalWorld,
  pmremTexture,
  positionWorld,
  smoothstep,
  texture3D,
  uniform,
  vec2,
  vec3,
  type N,
} from '../../../shared/tsl/tsl'
import { townMirror } from '../../../shared/tsl/town-mirror'
import { aboveGround, besideWall, interreflect, lampLight, lampSheen, shadeFill, skyBands, sunBounce, world } from '../../../shared/tsl/world'
import { LAMPS_AT, LAMP_FROM, packNits } from './lamp-exposure'
import { normalWorldGeometry, property, vec4 } from './nodes'
import { noise } from './surfaces'

/** 가게와 간판이 구역의 벽에 주는 빛의 채도(1이면 구운 그대로). 낮에는 걸지 않는다 */
export const shopChroma = uniform(1.8)

/** 원본 단위의 휘도(cd/m2) -> 장면 휘도. 구역 재질은 발광을 모두 2배로 켰다(lib_hero_mats.py의 GLOW). */
export const NIT = (0.045 / 683) * 2
/** lamp-exposure.ts의 dimmed와 같은 식 */
const dim = (at: N): N => mix(float(1), float(at).div(world.exposure).min(1), world.night.div(0.6).min(1))

/**
 * 밤에 달빛과 하늘빛이 구역의 면을 밝히는 몫의 상한: 노출이 이 값을 넘으면 넘은 만큼 덜 밝힌다(끄려면 1e6).
 * 골목의 밤 노출은 1000배를 넘어 달빛만으로도 벽과 바닥이 흐린 낮처럼 밝아지고, 노출에 맞춰 눌러 둔 간판과 가게 불빛이 둘레보다
 * 밝지 않았다. 사진(seomyeon_14)의 밤거리는 불빛이 닿지 않는 벽이 거의 검다. 노출에 매어 두어, 밤의 노출이 닫히면 저절로 1이 된다.
 * 해질녘(night 0.75)은 그대로 둔다. 가게 불빛을 구운 구역에만 건다: 북항과 태종대는 달빛이 유일한 빛이라 통째로 검어진다
 */
export const moonCap = uniform(440)

/** zone_soup.py의 nits8을 되돌린다. at = 밤에 맞출 밝기(LAMPS_AT). 비워 두면 어두운 발광은 방의 벽, 밝은 발광은 등으로 본다 */
export const decodeNits = (x: N, at?: N): N =>
  x
    .mul(14)
    .exp2()
    .sub(1)
    .mul(NIT)
    .mul(dim(at ?? mix(float(LAMPS_AT.room), float(LAMPS_AT.lamp), smoothstep(packNits(LAMP_FROM[0]), packNits(LAMP_FROM[1]), x))))

/** 구역마다 고르는 빛의 다듬기(zone.json의 look). 비워 두면 처음 만든 광안리의 모습이다 */
export interface ZoneLook {
  /** 창 안쪽과 가게 안의 면은 햇빛을 받지 않는다. 그림자 지도로는 15cm 들어간 창의 그늘이 나오지 않는다 */
  recess?: boolean
  /** 잎 그림의 밉 치우침. 음수면 또렷하다 */
  leaf?: number
  /** 유리에 비치는 맞은편 건물의 햇빛 세기 */
  bounce?: number
  /**
   * 트인 틈을 원뿔로 보고 그 안의 하늘만 읽는다. 끄면 틈 둘레를 넓게 읽는데,
   * 큰 건물 사이에서는 막혀 있는 지평선의 노을이 섞여 그늘진 벽이 허옇게 뜬다
   */
  canyon?: boolean
  /** 거친 면이 스치는 각에서 되비추는 정도(기본 1) */
  sheen?: number
  /**
   * 산이 지평선의 노을을 가리는 구역. 하늘빛 부피는 둘레 300m의 건물만 세고 먼 산은 모르므로,
   * 서쪽이 트인 벽이 산 너머의 노을까지 받아 두 배로 밝아진다. 이 값만큼 위쪽 하늘을 좁게 읽는다(기본 0)
   */
  hill?: number
}

/** 휘도(cd/m2)를 장면 단위로. 밤에는 decodeNits와 같은 몫으로 누른다 */
export const nits = (q: number): N => float(q * NIT).mul(dim(LAMPS_AT.room))

const blank = () => {
  const t = new Data3DTexture(new Uint8Array([213, 128, 230, 128]), 1, 1, 1)
  t.needsUpdate = true
  return t
}

/**
 * 구역의 하늘빛 부피(scripts/web/zone_light.py). 균일한 하늘에서 온 빛의 1차 구면조화라 법선마다 다른 가림을 준다.
 * 구역마다 하나씩 있고, 구역을 치울 때 함께 버린다.
 */
export class ZoneLight {
  private map = texture3D(blank())
  /**
   * 켜진 간판과 가게가 둘레에 주는 빛(zone_light.py의 glow)의 배율. 0이면 자료에 없는 구역이다.
   * 화소 단계의 표본기가 16개까지라 그림을 따로 두지 못하고 하늘빛 부피의 위쪽에 이어 붙여 둔다
   */
  private glowScale = 0
  private origin = uniform(new Vector3())
  private size = uniform(new Vector3(1, 1, 1))
  private count = uniform(1)
  private on = uniform(0)
  private owned = new Set<{ dispose(): void }>()

  /** 재질을 만들기 전에 정한다 */
  look: ZoneLook = {}

  constructor(private scene: Scene) {}

  /** 가게와 간판의 불빛까지 구운 구역인지 */
  get lit() {
    return this.glowScale > 0
  }

  /** 하늘 그림(pmrem). look 기능이 장면의 환경 노드로 들고 있다 */
  get sky(): Texture | null {
    return (this.scene.environmentNode as unknown as { map: Texture } | null)?.map ?? null
  }

  /** 구역에서 가장 낮은 땅의 높이(m) */
  get base(): N {
    return this.origin.y
  }

  /** 구역과 함께 버릴 재질과 그림을 맡긴다. apply를 부른 재질은 저절로 들어간다. */
  own<T extends { dispose(): void }>(x: T): T {
    this.owned.add(x)
    return x
  }

  dispose() {
    ;(this.map as { value: Data3DTexture }).value.dispose()
    for (const x of this.owned) x.dispose()
    this.owned.clear()
  }

  use(c: Container) {
    const [fullX, fullY, nz] = c.head.size as number[]
    // 기기 단계가 부피를 가로세로로 줄여 올린다. 부피의 크기(m)는 칸을 k로 나누고 남은 끝을 버린 만큼 준다
    // 휴대폰 단계는 이미 줄여 구운 판(tools/repack.mjs)을 받는다. 머리말의 shrunk가 그 몫이다
    const k = device.zones.light / ((c.head.shrunk as number | undefined) ?? 1)
    const [nx, ny] = [Math.floor(fullX / k), Math.floor(fullY / k)]
    const o = c.head.origin as number[]
    const cell = (c.head.cell as number) * k
    const small = (a: Uint8Array) => shrinkLayers(a, fullX, fullY, nz, k) as Uint8Array<ArrayBuffer>
    const sky = small(c.data.sh as Uint8Array)
    const glow = c.data.glow ? small(c.data.glow as Uint8Array) : undefined
    const all = glow ? new Uint8Array(sky.length * 2) : sky
    if (glow) {
      all.set(sky)
      all.set(glow, sky.length)
      // 가림을 셈하지 않은 부피라 벽 뒤로 새는 몫을 덜어 낸다
      this.glowScale = (c.head.glow as number) * NIT * 0.75
    }
    const t = new Data3DTexture(all, nx, ny, glow ? nz * 2 : nz)
    t.format = RGBAFormat
    t.type = UnsignedByteType
    t.minFilter = t.magFilter = LinearFilter
    t.unpackAlignment = 1
    t.needsUpdate = true
    ;(this.map as { value: Data3DTexture }).value = t
    ;(this.origin.value as Vector3).set(o[0], o[1], o[2])
    ;(this.size.value as Vector3).set(nx * cell, 1, ny * cell)
    this.count.value = nz
    this.on.value = 1
  }

  /** 부피에서의 자리. half가 1이면 위쪽에 이어 붙인 불빛, 0이면 하늘빛 */
  private place(p: N, half = 0): N {
    const k = log2(max(p.y.sub(this.origin.y), 0).div(6).add(1)).mul(4.5)
    const at = (w: N) => vec3(p.x.sub(this.origin.x).div(this.size.x), p.z.sub(this.origin.z).div(this.size.z), w)
    if (!this.glowScale) return at(k.add(0.5).div(this.count))
    return at(k.min(this.count.sub(1)).add(0.5).add(this.count.mul(half)).div(this.count.mul(2)))
  }

  /** 가까운 가게와 간판의 불빛(복사휘도 상당). 밤에는 간판처럼 눌러 노출에 맞춘다. */
  private shopLight(p: N): N {
    return Fn(() => {
      const at = vec3(p).toVar()
      const g = vec3(0).toVar()
      // 높은 층에는 거의 닿지 않으므로 읽지 않는다. 화소마다 갈리는 분기라 미분이 드는 표본을 쓸 수 없다
      If(at.y.lessThan(this.origin.y.add(32)), () => void g.assign(this.map.sample(this.place(at, 1)).level(0).rgb))
      // 부피에는 여러 간판의 빛이 섞여 색이 옅다(밝은 칸의 채도 중앙값 0.30). 사진의 골목은 간판 쪽 벽이 그 색으로 물든다. 밝기는 그대로 두고 채도만 편다
      const e = g.mul(g).toVar()
      const y = e.dot(vec3(0.2126, 0.7152, 0.0722))
      return (
        max(mix(vec3(y), e, mix(float(1), shopChroma, world.night)), 0)
          .mul(this.glowScale)
          // 노출이 이 값을 넘으면 넘은 만큼 눌러 가게 불빛이 간판보다 밝아지지 않게 한다. 노출이 닫히면 그만큼 덜 누른다
          .mul(mix(float(1), float(50).div(world.exposure).min(1), world.night))
      )
    })()
  }

  /** (평균, 방향 x, y, z). 구역 상자 밖에서는 도시의 하늘 가림으로 이어진다. */
  field: N = Fn(([p]: N[]) => {
    const uvw = this.place(p).toVar()
    const s = this.map.sample(uvw)
    const edge = (x: N) => smoothstep(0, 0.03, x).mul(smoothstep(0, 0.03, x.oneMinus()))
    const w = edge(uvw.x).mul(edge(uvw.y)).mul(this.on).toVar()
    const out = vec4(s.r.mul(0.6), s.gba.sub(0.5).mul(1.6)).toVar()
    // 도시 가림은 그림 네 장을 읽으므로 상자 밖에서만 계산한다
    If(w.lessThan(0.999), () => {
      const b = skyBands(p)
      const open = mix(b.x, b.y, 0.6)
      out.assign(mix(vec4(open.mul(0.5).add(0.03), 0, open.mul(0.69), 0), out, w))
    })
    return out
  })

  /** 어느 방향에서 보이는 하늘의 비율(0~1). 유리의 비침에 쓴다. */
  toward(f: N, r: N): N {
    if (!this.look.canyon) return smoothstep(0.1, 0.85, f.x.add(f.yzw.dot(r)))
    // 하늘이 보이는 쪽을 원뿔로 보고 그 안에 드는지 견준다. 벽에서 되비친 빛(약 0.04)은 하늘이 아니므로 뺀다
    const open = float(1).sub(f.x.sub(0.04).max(0).mul(2))
    return smoothstep(open.sub(0.12), open.add(0.22), f.yzw.div(max(f.yzw.length(), 1e-3)).dot(r))
  }

  /**
   * 재질에 구역의 하늘빛과 밤 가로등 빛을 건다(도시의 applyCityLight와 같은 자리). m.colorNode를 정한 뒤에 부른다.
   * gloss가 거짓이면 반사도 둘레 하늘의 평균색으로 대신해, 하늘 그림을 한 번만 읽는다.
   */
  apply(m: MeshPhysicalNodeMaterial, albedo: N, o: { emissive?: N; normal?: N; indoor?: N; gloss?: boolean; mirror?: boolean } = {}) {
    this.own(m)
    const shiny = !!o.gloss || !!o.mirror
    // 하늘 그림은 look 기능이 장면의 환경 노드로 들고 있다. 같은 그림을 읽어 시간대가 바뀌어도 따라간다
    const env = this.scene.environmentNode as unknown as { map: Texture; fill?: Texture; bounce?: N } | null
    if (env?.map) m.envNode = new ZoneSkyNode(env.map, env.fill ?? env.map, env.bounce ?? null, this, shiny, !!o.mirror) as never
    if (o.indoor && this.look.recess) m.receivedShadowPositionNode = positionWorld.sub(world.sunDir.mul(smoothstep(0.02, 0.2, o.indoor).mul(1.4))) as never
    if (!shiny && this.look.sheen !== undefined && !m.specularIntensityNode) m.specularIntensityNode = float(this.look.sheen) as never
    // 낮에는 가로등 지도를 읽지 않는다. 불빛을 따로 구운 구역은 지도에 든 가게 몫이 겹치므로 줄인다
    const lamps = Fn(() => {
      const e = vec3(0).toVar()
      If(world.night.greaterThan(0.001), () => void e.assign(lampLight(positionWorld).mul(this.glowScale ? 0.36 : 1)))
      // 방 안은 방의 등이 밝힌다. 거리의 등까지 더하면 가게의 흰 벽이 하얗게 날아간다
      return (
        e
          .mul(albedo)
          .mul(o.indoor ? mix(float(1), float(0.12), o.indoor) : float(1))
          .div(Math.PI)
          // 구역의 길바닥에도 도시와 같은 불빛의 윤기를 준다
          .add(lampSheen(positionWorld, vec3(o.normal ?? normalWorldGeometry).y, aboveGround(positionWorld)).mul(o.indoor ? o.indoor.oneMinus() : float(1)))
      )
    })()
    const near = this.glowScale
      ? lamps.add(
          this.shopLight(positionWorld.add(vec3(o.normal ?? normalWorldGeometry).mul(0.9)))
            .mul(albedo)
            .mul(o.indoor ? mix(float(1), float(0.12), o.indoor) : float(1)),
        )
      : lamps
    m.emissiveNode = o.emissive ? o.emissive.add(near) : near
    // 확산과 반사가 따로 계산되는 두 흐름이라, 함께 쓰는 값은 색 노드에서 먼저 구해 둔다
    const color = m.colorNode as unknown as N
    m.colorNode = Fn(() => {
      const f = this.field(positionWorld.add(vec3(o.normal ?? normalWorldGeometry).mul(0.9)))
      // 가게 안쪽은 유리 앞면으로 드는 낮의 빛을 조금 더 받는다. 밤에는 방의 등이 밝히므로 전의 값으로 둔다
      const inner = mix(float(0.07), float(DAY_INDOOR), shadeFill)
      FIELD.assign(o.indoor ? f.mul(mix(float(1), inner, o.indoor)) : f)
      OUTDOOR.assign(o.indoor ? mix(float(1), inner, o.indoor) : float(1))
      INSIDE.assign(this.inside(positionWorld))
      MOONLIT.assign(this.lit ? mix(float(1), moonCap.div(world.exposure).min(1), smoothstep(0.75, 1, world.night).mul(INSIDE)) : float(1))
      return vec3(color).mul(MOONLIT)
    })() as never
  }

  /** 구역 끝에서 0으로 풀리는 몫. 구역에만 거는 것이 옆의 도시 재질과 밝기를 끊지 않게 한다 */
  private inside(p: N): N {
    const uv = p.xz.sub(vec2(this.origin.x, this.origin.z)).div(vec2(this.size.x, this.size.z)).toVar()
    return smoothstep(0, 0.1, uv.x.min(uv.y).min(uv.x.oneMinus()).min(uv.y.oneMinus()))
  }
}

/**
 * 막힌 골목에서 되비친 햇빛의 배율(1이면 도시와 같고, 0이면 골목에서 끈다). 구역의 하늘빛 부피는 하늘만 세므로 이것이 없으면 낮의 그늘이 거의 검다.
 * 사진(alleys_06, nampo_25)의 그늘진 골목은 볕 든 곳의 1/2~1/4이다. 하늘이 트인 자리와 구역의 끝에서는 1로 풀린다
 */
export const zoneBounce = uniform(3)

/** 낮에 방 안의 면이 바깥 빛을 받는 몫. 앞면이 모두 유리인 가게의 안쪽이다 */
const DAY_INDOOR = 0.18

/** 그 배율이 채우는 빛의 색. 하늘빛 부피가 덜 센 몫은 햇빛만이 아니라 벽이 되비춘 하늘빛도 있어, 해의 노란색을 그대로 부풀리면 골목이 갈색으로 뜬다 */
const ZONE_FILL = vec3(0.82, 1, 1.25)

const FIELD = property('vec4', 'zoneField')
const AROUND = property('vec3', 'zoneAround')
const MOONLIT = property('float', 'zoneMoonlit')
/** 방 안의 면이 덜 받는 몫(0~1) */
const OUTDOOR = property('float', 'zoneOutdoor')
/** 구역의 한가운데면 1, 하늘빛 부피의 가장자리에서 0 */
const INSIDE = property('float', 'zoneInside')

/**
 * 유리에 비친 맞은편 건물. 비친 방향으로 24m 나간 자리에 해를 받는 벽과 창 줄이 있다고 본다.
 * 원본에서는 그늘진 유리벽에 건너편의 노란 벽이 조각조각 비치는데, 하늘만 비추면 유리가 죽은 판처럼 보인다.
 */
const oppositeFacade = (dir: N, base: N): N => {
  const flat = max(dir.xz.length(), 0.05)
  const q = positionWorld.add(dir.mul(float(24).div(flat))).toVar()
  const facing = dir.xz.div(flat)
  // 건너편 벽은 비친 방향의 반대쪽을 본다
  const sun = max(facing.dot(world.sunDir.xz).negate(), 0)
  const along = q.x.mul(facing.y).sub(q.z.mul(facing.x))
  const block = noise('x', vec2(along, 0.5), 0.09)
  const glazing = smoothstep(0.42, 0.5, q.y.div(3.3).fract().sub(0.5).abs())
    .oneMinus()
    .mul(smoothstep(0.3, 0.42, along.div(2.9).add(block.mul(7)).fract().sub(0.5).abs()).oneMinus())
  // 아래층은 앞 건물의 그늘에 들고, 길을 따라 비스듬히 비친 곳에는 벽이 아니라 먼 거리가 있다
  const lit = smoothstep(0.38, 0.62, block)
    .mul(smoothstep(16, 34, q.y.sub(base)))
    .mul(smoothstep(0.25, 0.6, dir.dot(normalWorldGeometry)))
  return world.hazeSun.mul(1.7).mul(sun).mul(lit).mul(glazing.mul(0.75).oneMinus()).mul(world.sunUp)
}

/**
 * 도시의 SkyLightNode를 대신해 구역 재질의 환경광을 준다. 확산은 하늘이 트인 쪽의 색을 읽어 트인 만큼 곱하고,
 * 반사는 그쪽이 막혀 있으면 맞은편 벽이 되비치는 밝기로 바꾼다.
 */
class ZoneSkyNode extends Node {
  static get type() {
    return 'ZoneSkyNode'
  }

  constructor(
    private readonly sky: Texture,
    /** 둘레 하늘의 평균색(확산)을 읽을 그림. 반사에 비치는 하늘(sky)은 눈에 보이는 하늘이라 더 어둡고 푸르다 */
    private readonly fill: Texture,
    /** 되비친 햇빛(look의 SkyLightNode.bounce) */
    private readonly bounce: N | null,
    private readonly light: ZoneLight,
    private readonly gloss: boolean,
    private readonly mirror: boolean,
  ) {
    super('vec3')
  }

  override setup(builder: NodeBuilder) {
    const { getUV, getTextureLevel } = (builder as unknown as { context: { getUV(n: unknown, b: unknown): N; getTextureLevel(n: unknown): N } }).context
    const dir = getUV(this, builder)
    const f = FIELD
    // 빛이 들어오는 쪽 하늘의 평균색. 벽은 앞쪽 지평선을, 골목 바닥은 푸른 천정을 본다.
    // 트인 틈이 좁을수록 그 틈 둘레의 하늘만 읽는다. 넓게 읽으면 막힌 지평선의 노을빛이 섞여 골목이 밝아진다
    const { canyon, bounce, hill } = this.light.look
    const around = () => {
      const lean = canyon ? 0.85 : 1.1
      // 지붕과 높은 층에서는 산 너머까지 트여 있으니 본디대로 넓게 읽는다
      const roof = smoothstep(0.43, 0.56, f.x).max(smoothstep(16, 34, positionWorld.y.sub(this.light.base)))
      const toSky = f.yzw
        .add(vec3(normalWorld).mul(f.x.mul(lean)))
        .add(
          hill
            ? vec3(
                0,
                f.x
                  .mul(hill * 3)
                  .mul(roof.oneMinus())
                  .add(0.02),
                0,
              )
            : vec3(0, 0.02, 0),
        )
        .normalize()
      const wide = smoothstep(0.08, 0.42, f.x)
      return pmremTexture(
        this.fill,
        toSky,
        canyon ? mix(float(0.25), hill ? mix(float(0.5), float(0.8), roof) : float(0.8), wide) : mix(float(0.3), float(0.8), wide),
      )
    }
    if (dir === normalWorld) {
      const open = f.x.add(f.yzw.dot(dir).mul(2 / 3)).max(f.x.mul(0.16))
      const sky = (this.gloss ? around() : AROUND).mul(open)
      if (!this.bounce) return sky
      // 도시(look/lib/sky-light-node.ts)와 같은 식: 되비친 빛은 아래와 옆에서 오고, 위를 보는 면도 둘레의 벽에서 조금 받는다
      const down = normalWorld.y.mul(-0.5).add(0.5)
      return sky
        .add(
          vec3(this.bounce)
            .mul(sunBounce(besideWall))
            .mul(mix(mix(float(0.6), float(0.9), shadeFill), float(1), down))
            .mul(OUTDOOR)
            .mul(mix(vec3(1), ZONE_FILL.mul(zoneBounce), smoothstep(0.3, 0.52, f.x).oneMinus().mul(INSIDE)))
            .div(Math.PI),
        )
        .mul(interreflect(f.x.mul(1.6).min(1)))
    }
    // 확산은 색 노드에서 이미 눌렸다. 되비침만 여기서 누른다
    const mirrored = (x: N) => x.mul(MOONLIT)
    const seen = this.light.toward(f, dir)
    // three는 반사를 확산보다 먼저 계산한다. 무광 재질은 여기서 읽은 평균색을 확산이 이어 쓴다
    if (!this.gloss)
      return Fn(() => {
        AROUND.assign(around())
        return mirrored(AROUND.mul(mix(f.x.mul(0.32), f.x.add(0.45), seen)))
      })()
    if (this.mirror) return mirrored(townMirror(this.sky, dir, getTextureLevel(this), normalWorldGeometry, seen))
    const blocked = around().mul(f.x).mul(0.32)
    // 유리판은 저마다 조금씩 기울어 지평선의 붉은 띠 한 줄만 비추지 않는다. 조금 위를 읽어 하늘색이 돌게 한다
    return mirrored(
      mix(
        bounce ? blocked.add(oppositeFacade(dir, this.light.base).mul(bounce)) : blocked,
        pmremTexture(this.sky, dir.add(vec3(0, 0.16, 0)).normalize(), getTextureLevel(this)),
        seen,
      ),
    )
  }
}
