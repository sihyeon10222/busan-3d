import { DataArrayTexture, MeshPhysicalNodeMaterial, Vector3 } from 'three/webgpu'
import { device } from '../../../shared/lib/device'
import { bump, hash3, lum, stepBl } from '../../../shared/tsl/math'
import {
  Fn,
  abs,
  attribute,
  cameraPosition,
  cameraViewMatrix,
  ceil,
  dFdx,
  dFdy,
  float,
  floor,
  log2,
  max,
  mix,
  normalView,
  normalWorld,
  normalWorldGeometry,
  normalize,
  positionView,
  positionWorld,
  pow,
  saturate,
  select,
  smoothstep,
  texture,
  uint,
  uniform,
  uniformArray,
  uvec3,
  varying,
  vec2,
  vec3,
  vec4,
  type N,
} from '../../../shared/tsl/tsl'
import { packedUint } from '../../../shared/tsl/packed'
import { TownGlassNode } from '../../../shared/tsl/town-glass-node'
import { DOUBLE_GLAZING, LANES, PANE_TALL, SHEER, TURN, paneSky, paneTurn, smallPane, sparkOf, sunFlash, townFlash } from '../../../shared/tsl/town-panes'
import { citySkyline, mirrorShare, streetGlass } from '../../../shared/tsl/town-skyline'
import { shadeTone, shadeWarmth } from '../../../shared/tsl/town-shade'
import { paintWall, streetTint, townTint } from '../../../shared/tsl/town-tint'
import { cityUv, lampsOn, litByLamps, maps, signBand, softCap, windowLight, world } from '../../../shared/tsl/world'
import { stripes } from './facade-pattern'
import { LEAN, depthReach, recess, roomBehind, unpackSide, wallFrame, windowDepth, windowRooms, windowSheer } from './facade-relief'
import { CAGED, ENTRY, GROUNDED, LOBBY, VARIANTS, pickVariant } from './facade-variant'
import { emptyFront, lobbyCover } from './facade-lobby'
import { shopDaylight, shopInterior, shopKey, shopRooms } from './facade-rooms'
import { wallDetail, wallSurface } from './facade-wall'
import { OFFICE, SHOP_MARK, wallLayers, type RoomLayers } from './room-kinds'

/** 건물 종류 번호(scripts/tiles/kinds.py의 FAMILIES). 31 = 창 없는 벽. */
const FAM = {
  aptOld: 0,
  aptNew: 1,
  aptBack: 2,
  officetel: 3,
  hotel: 4,
  shopOld: 5,
  shopNew: 6,
  villa: 7,
  house: 8,
  curtain: 9,
  office: 10,
  shopfront: 14,
  podium: 15,
  entry: 17,
  home: 18,
  shopLow: 19,
  lane: 20,
  sash: 21,
  blank: 31,
}
const UV_M = 655.34
const SHARP = 0.4

export interface AtlasMaps {
  a: DataArrayTexture
  b: DataArrayTexture
  /** 유리색 표(선형 rgb) */
  tints: number[][]
  /** 그림의 층 수(종류 x 변형 8, 그 뒤에 실내 층) */
  layers: number
  /** 끝에 붙은 가게 실내 그림. 없으면 옛 그림이다 */
  rooms?: RoomLayers
  /** 2 = 높이가 실제 깊이이고 넷째 채널에 칠한 틀이 있는 그림(make_atlas.py). 없으면 옛 그림 */
  version?: number
  /** 층마다 가장 낮은 창·문의 아래턱(칸 높이에 대한 비) */
  sill?: number[]
  /** 종류마다 보조 변형을 쓰는 열의 몫 */
  sub?: number[]
}

/** 가게 틀과 문짝의 색(선형). 알루미늄 은색과 흰색, 검정, 청동색이 많고 칠한 색은 드물다 */
const PAINTS = [
  [0.42, 0.43, 0.44],
  [0.4, 0.41, 0.43],
  [0.62, 0.62, 0.6],
  [0.03, 0.03, 0.035],
  [0.13, 0.075, 0.04],
  [0.03, 0.12, 0.07],
  [0.03, 0.06, 0.2],
  [0.22, 0.03, 0.04],
]

/** 비스듬한 벽의 그림자를 다듬는 스위치. 0이면 그림자 그림이 벽에 비늘과 빗금으로 찍히던 전의 값이다 */
export const wallShadow = uniform(1)

/** 1층의 바닥선이 앞 땅보다 이만큼(m) 넘게 떠 있으면 그 칸의 문과 가게 유리를 그리지 않는다 */
const LIFTED = 0.6

/** 정점 속성을 풀어 외벽·지붕 재질이 함께 쓴다. */
export const wallAttributes = () => {
  const flat = (n: N): N => varying(n).setInterpolation('flat')
  const misc = flat(packedUint('misc', 16))
  const bits = misc.w
  const uvw = varying(attribute('uvw', 'vec4').mul(UV_M))
  const wall = varying(attribute('wall', 'vec4'))
  const acc = varying(attribute('acc', 'vec4'))
  return {
    seed: misc.x,
    bay: float(misc.y).div(1000),
    storey: float(misc.z).div(1000),
    fam: bits.bitAnd(uint(31)),
    per: bits.shiftRight(uint(5)).bitAnd(uint(7)),
    tint: bits.shiftRight(uint(8)).bitAnd(uint(7)),
    mat: bits.shiftRight(uint(11)).bitAnd(uint(7)),
    u: uvw.x,
    v: uvw.y,
    /** 윗변에서 내려온 거리(m) */
    drop: uvw.z,
    /** 벽마다 다른 값(0~1). UV_M을 곱했으므로 되돌린다 */
    wallHash: uvw.w.div(UV_M),
    color: wall.rgb.mul(wall.rgb),
    age: wall.a,
    accent: acc.rgb.mul(acc.rgb),
    frame: acc.a,
  }
}

/** 밤의 가로등 빛을 더한다. deck = 도로 면(고가도로와 다리도 땅에서의 높이로 어두워지지 않는다). 구운 그늘은 해의 색에, 하늘 가림은 환경광 노드에 이미 들어 있어 재질이 할 일이 없다. */
export const applyCityLight = (m: MeshPhysicalNodeMaterial, albedo: N, emissive?: N, deck = false) => {
  const lamps = litByLamps(positionWorld, normalWorld.y, albedo, float(deck ? 1 : 0))
  m.emissiveNode = emissive ? emissive.add(lamps) : lamps
}

/** 외벽. scripts/blender/lib_materials.py의 facade()를 옮긴 것. 창 배치는 배열 그림, 창마다 다른 상태는 정수 난수. */
export const createFacadeMaterial = (atlas: AtlasMaps) => {
  const m = new MeshPhysicalNodeMaterial()
  m.name = 'facade'
  // 스위치의 처음 값은 기기 단계가 정한다(shared/lib/device.ts). 실행 중에는 m.userData.switches의 균일값으로 바꿔 볼 수 있다
  wallDetail.value = device.facade.wall ? 1 : 0
  windowDepth.value = device.facade.depth > 0 ? 1 : 0
  depthReach.value = Math.max(1, device.facade.depth)
  windowRooms.value = device.facade.rooms ? 1 : 0
  /** 가장 높은 단계만 켠다. 아래 단계는 먼 창의 세로줄, 면마다의 기울기, 번쩍임을 셰이더에서 뺀다 */
  const rich = device.tier === 0
  const families = Math.floor(wallLayers(atlas.layers, atlas.rooms) / VARIANTS.perFamily)
  const v2 = atlas.version === 2
  const at = wallAttributes()
  const fh = at.storey.max(0.5)
  const bay = at.bay.max(0.3)
  const cell = vec2(at.u.div(bay).add(1e-4), at.v.div(fh).add(1e-4)).toVar('cell')
  const col = floor(cell.x).toVar()
  const row = floor(cell.y).toVar()
  const f = vec2(cell.x.sub(col), cell.y.sub(row))
  const is = (k: number) => at.fam.equal(uint(k))
  const yes = (c: N) => select(c, float(1), float(0))
  const shop = yes(is(FAM.shopOld).or(is(FAM.shopNew)).or(is(FAM.shopfront)).or(is(FAM.shopLow))).toVar('shop')
  const curtain = yes(is(FAM.curtain)).toVar('curtain')
  const office = yes(is(FAM.office).or(is(FAM.curtain)))
  const apt = yes(is(FAM.aptOld).or(is(FAM.aptNew)).or(is(FAM.aptBack))).toVar('apt')
  const lodging = yes(is(FAM.officetel).or(is(FAM.hotel))).toVar('lodging')
  const homely = yes(is(FAM.villa).or(is(FAM.house)).or(is(FAM.entry)).or(is(FAM.aptBack)).or(is(FAM.home)).or(is(FAM.lane)).or(is(FAM.sash)))
  // 생성기가 앞 길의 높이에 놓은 1층 칸. 문과 창이 땅에 걸리는지 다시 묻지 않는다(셰이더가 읽는 지형은 8m 칸이라 비탈에서 1m 넘게 어긋난다)
  const marked = at.per
    .equal(uint(SHOP_MARK.low))
    .or(at.per.equal(uint(SHOP_MARK.high)))
    .and(is(FAM.shopfront).or(is(FAM.shopLow)))
  const grounded = yes(marked.or(at.per.equal(uint(GROUNDED)).and(is(FAM.shopfront).or(is(FAM.entry)).or(is(FAM.home)).or(is(FAM.shopLow))))).toVar('grounded')

  // 칸이 화면에서 작아지면 무늬 대신 평균으로 넘어간다
  const gx = dFdx(cell).toVar()
  const gy = dFdy(cell).toVar()
  const cellsPerPixel = max(gx.length(), gy.length()).toVar('cellsPerPixel')
  // 시간 누적이 화소 안을 여러 번 나눠 읽으므로 한 단계 선명한 밉을 쓴다. 그대로 두면 창이 원본보다 흐려진다
  const far = smoothstep(0.8, 2, cellsPerPixel).toVar('farK')

  const key = at.seed
    .mul(uint(977))
    .add(uint(floor(at.wallHash.mul(512))))
    .toVar('wallKey')
  const uintCell = (a: N, b: N, salt: number) => uvec3(uint(a.add(4096)), uint(b.add(4096)), key.add(uint(salt)))
  // 가게가 없는 상가·업무 건물의 1층. 민무늬 통유리만 이어지지 않게 가게 앞의 그림(문, 셔터, 작은 창)을 섞어 빌려 쓴다
  const lobby = yes(is(FAM.podium))
    .mul(yes(at.per.equal(uint(LOBBY.mark))))
    .mul(yes(row.equal(0)))
    .mul(yes(emptyFront.greaterThan(0.5)))
    .mul(v2 ? 1 : 0)
    .toVar('lobby')
  const family = select(lobby.greaterThan(0.5), uint(LOBBY.fam), at.fam.min(uint(families - 1))).toVar()
  // 옛 그림에는 변형의 약속이 없으니 칸마다 여덟 가운데서 고른다
  const share = uniformArray(atlas.sub ?? Array.from({ length: families }, () => 1)).element(family)
  // 비탈에서 땅에 걸리는 칸에는 창을 내지 않는다. 칸마다 한 값이 되도록 칸 가운데의 앞 땅을 읽는다
  const along = vec3(normalWorldGeometry.z, 0, normalWorldGeometry.x.negate())
  const front = positionWorld.add(along.mul(float(0.5).sub(f.x).mul(bay))).add(normalWorldGeometry.mul(vec3(2, 0, 2)))
  const floorLine = positionWorld.y.sub(f.y.mul(fh))
  const land = maps.terrain.sample(cityUv(front)).r.toVar('frontLand')
  const usual = pickVariant({
    seed: at.seed,
    fam: family,
    key,
    col,
    per: float(at.per),
    wallHash: at.wallHash,
    share,
    entry: v2 && families > FAM.entry ? FAM.entry : -1,
    grounded,
  })
  const lobbyRoll = hash3(uintCell(col, row, 419)).toVar('lobbyRnd')
  // 바닥선이 길보다 높이 뜬 칸에는 문과 셔터를 달지 않고 턱이 있는 고정창을 둔다
  const lobbyKind = select(
    floorLine.sub(land).greaterThan(LIFTED),
    float(4),
    uniformArray([...LOBBY.variants]).element(uint(lobbyRoll.x.mul(LOBBY.variants.length))),
  )
  const variant = select(lobby.greaterThan(0.5), lobbyKind, usual).toVar('facadeVariant')
  const layer = float(family).mul(VARIANTS.perFamily).add(variant).toVar('facadeLayer')

  const sillAt = uniformArray(atlas.sill ?? Array.from({ length: atlas.layers }, () => 1))
    .element(uint(layer))
    .mul(fh)
  const clear = floorLine.add(select(lobby.greaterThan(0.5), sillAt.max(0.5), sillAt)).sub(land)
  // 창은 아래턱이 땅에 닿을 때까지 남긴다(반지하 창은 흔하다). 문과 가게 유리는 바닥이 0.35m 묻히면 지운다
  const buried = yes(clear.lessThan(select(sillAt.lessThan(0.6), sillAt.sub(0.35), float(0.05)))).mul(grounded.oneMinus())
  // 건물마다 1층의 바닥이 한 높이라, 비탈의 낮은 쪽에서는 바닥선이 길보다 높이 뜬다. 문과 가게 유리가 허공에 걸리지 않게 그런 칸은 민벽으로 둔다.
  // 창은 높이 떠도 어색하지 않아 그대로 둔다. 주거 1층(entry)에서 문인 변형은 ENTRY.doors다
  const isDoor = ENTRY.doors.reduce<N>((acc, v) => acc.add(yes(variant.sub(v).abs().lessThan(0.5))), float(0)).min(1)
  const doorway = yes(is(FAM.shopfront))
    .add(yes(is(FAM.entry)).mul(isDoor))
    .min(1)
  const lifted = doorway
    .mul(yes(row.lessThan(0.5)))
    .mul(yes(clear.sub(sillAt).greaterThan(LIFTED)))
    .mul(grounded.oneMinus())
    .mul(v2 ? 1 : 0)
  const windowed = yes(at.fam.lessThan(uint(families)))
    .mul(yes(at.v.greaterThan(0)))
    .mul(buried.oneMinus())
    .mul(lifted.oneMinus())
    .toVar('windowed')

  // 방범창의 살이 그림에 그려진 칸. 다른 칸에서는 구멍의 가장자리를 살로 잘못 읽어 문틀 둘레에 가는 줄이 선다
  const caged = CAGED.reduce<N>(
    (acc, c) => acc.add(yes(is(c.fam)).mul(c.variants.reduce<N>((sum, v) => sum.add(yes(variant.sub(v).abs().lessThan(0.5))), float(0)))),
    float(0),
  )
    .min(1)
    .toVar('caged')

  // 창의 깊이: 높이 채널을 따라 시선을 걸어 유리 면에 닿는 자리를 찾는다. 색과 깊이가 같은 층(변형)을 읽는다
  const onWall = wallFrame()
  const sampleAt = (t: DataArrayTexture, c: N) => texture(t, c.fract()).depth(layer).grad(gx.mul(SHARP), gy.mul(SHARP))
  const walked = recess({
    f,
    bay,
    storey: fh,
    footprint: cellsPerPixel,
    away: onWall.away,
    sun: onWall.sun,
    depthAt: (c: N) => float(0.5).sub(sampleAt(atlas.b, c).z).max(0).mul(windowed),
    riseAt: (c: N) => sampleAt(atlas.b, c).z.sub(0.5).max(0).mul(windowed),
    sunkAt: (c: N) => {
      const q = sampleAt(atlas.b, c)
      return vec2(float(0.5).sub(q.z).max(0), q.y.mul(caged)).mul(windowed)
    },
    fine: rich,
  }).toVar('walked')
  const g = walked.xy.fract()
  const sunk = unpackSide(walked.w)
  const reveal = sunk.jamb.add(sunk.lintel).toVar('reveal')
  const A = mix(sampleAt(atlas.a, g), vec4(1, 0, 0.5, 0.5), sunk.through).toVar('facadeA')
  const B = sampleAt(atlas.b, g).toVar('facadeB')
  const wv = A.w
  const wu = B.y
  // 방범창: 주택과 빌라의 1~2층 창 절반에 세로 살
  const metres = vec2(dFdx(at.u), dFdy(at.u)).length()
  const barred = homely
    .mul(grounded.oneMinus())
    .mul(yes(row.lessThan(0.5)))
    .mul(yes(hash3(uintCell(col, row, 157)).x.lessThan(0.55)))
    .mul(v2 ? 1 : 0)
  // 살은 밀기 전의 자리(f)에 그린다. 벽 면에 선 것이라 유리와 함께 밀리면 조각난다
  const bars = max(stripes(col.add(f.x).mul(bay), 0.11, 0.016, metres), stripes(wv.sub(0.2), 0.3, 0.035, max(dFdx(wv).abs(), dFdy(wv).abs())))
    .mul(A.x)
    .mul(barred)
    .mul(windowed)
  const glass = A.x.mul(windowed).mul(bars.oneMinus()).mul(reveal.oneMinus()).toVar('glass')
  const frame = max(A.y.mul(windowed), bars)
  // 깊이를 계산하지 않는 거리에서는 인방 그늘을 창 위쪽의 고정된 띠로 남긴다. 다 지우면 창이 벽에 붙은 그림으로 돌아간다
  const flatWindow = max(stepBl(cellsPerPixel.mul(depthReach), 0.03, 0.09), windowDepth.oneMinus()).mul(v2 ? 1 : 0)
  const lintelBand = smoothstep(0.8, 0.93, wv).mul(max(A.x, A.y)).mul(flatWindow).mul(curtain.oneMinus())
  const relief = mix(float(0.5), A.z.mul(lintelBand.mul(0.38).oneMinus()).mul(reveal.mul(0.22).oneMinus()), windowed)
  const accent = B.x.mul(windowed).mul(lobby.oneMinus())
  const painted = v2 ? B.w.mul(windowed) : float(0)

  // 창마다 다른 상태: 블라인드, 커튼, 필름, 불 켜짐
  const r = hash3(uintCell(col, row, 3)).toVar('windowRnd')
  const r2 = hash3(uintCell(col, row, 71)).toVar()
  const h0 = r2.x
  const blind = yes(r.x.lessThan(0.3)).mul(yes(wv.greaterThan(float(1).sub(r.y.mul(1.1).add(0.12)))))
  const drape = yes(r.x.greaterThan(0.36))
    .mul(yes(r.x.lessThan(0.5)))
    .mul(yes(abs(wu.sub(0.5)).greaterThan(float(0.5).sub(r.y.mul(0.34).add(0.08)))))
  const film = yes(r.x.greaterThan(0.56))
    .mul(yes(r.x.lessThan(0.6)))
    .mul(yes(wv.lessThan(0.55)))
  const tints = uniformArray(atlas.tints.map((t) => new Vector3(...(t as [number, number, number]))))
  const coated = select(marked, vec3(0.03, 0.042, 0.05), tints.element(at.tint))
  // 코팅하지 않은 살림집과 가게의 유리는 거의 무색이다. 유리색 표의 푸른 기를 그대로 곱하면 어두운 방이 남색 칠로 보인다
  const tn = mix(coated, vec3(lum(coated)), office.oneMinus().mul(0.75).mul(windowSheer))
  // 유리 뒤의 방. 가까이에서는 방 안이 보이고, 멀어지면 고른 어두운 색으로 넘어간다
  const behind = roomBehind({ g, bay, storey: fh, eye: onWall.eye, rnd: r2, shop, counter: yes(is(FAM.shopfront).or(is(FAM.shopLow))) })
  const roomy = far.oneMinus().mul(windowRooms).toVar('roomy')
  // 1층 가게는 업종마다 그린 실내를 겹겹이 읽는다. 그림을 더 읽으므로 가장 높은 단계에만 둔다
  const counter = yes(is(FAM.shopfront).or(is(FAM.shopLow)))
    .max(lobby)
    .toVar('counter')
  const store =
    rich && device.facade.rooms && atlas.rooms
      ? shopInterior({
          a: atlas.a,
          b: atlas.b,
          rooms: atlas.rooms,
          at: vec2(g.x.mul(bay), g.y.mul(fh)),
          bay,
          storey: fh,
          eye: onWall.eye,
          away: positionWorld.sub(cameraPosition).length(),
          key: shopKey(col, row, key),
          // 생성기가 실제 가게의 업종을 적어 보낸 칸은 그 업종을, 아니면 난수로 고른 업종을 그린다
          kind: select(
            marked,
            float(at.tint).add(select(at.per.equal(uint(SHOP_MARK.high)), float(8), float(0))),
            select(lobby.greaterThan(0.5), float(OFFICE), float(-1)),
          ),
          px: gx.mul(vec2(bay, fh)).mul(SHARP),
          py: gy.mul(vec2(bay, fh)).mul(SHARP),
          footprint: cellsPerPixel,
          on: counter.mul(windowed),
        })
      : null
  const pictured = store ? counter.mul(shopRooms).mul(windowRooms).toVar('pictured') : float(0)
  const room = mix(tn.mul(h0.mul(1.3).add(0.45)).mul(mix(float(0.75), float(1.35), wv)), behind.day.mul(tn.mul(6).add(0.55)), roomy)
  const blindColor = mix(vec3(0.6, 0.57, 0.5), vec3(0.42, 0.44, 0.45), r.z).mul(0.46)
  const drapeColor = select(r.z.greaterThan(0.86), vec3(0.34, 0.27, 0.22), select(r.z.greaterThan(0.7), vec3(0.26, 0.29, 0.33), vec3(0.5, 0.48, 0.43))).mul(
    0.44,
  )
  // 살림집의 창은 거의 다 속커튼이나 흰 안쪽 새시가 비쳐 옅은 회색이다. 이것이 없으면 한낮의 아파트가 흰 판에 난 검은 구멍으로 보인다
  const sheer = yes(r2.y.lessThan(mix(homely.mul(0.72).max(lodging.mul(0.7)).max(shop.mul(counter.oneMinus()).mul(0.4)), float(0.78), apt))).mul(windowSheer)
  const veil = vec3(0.36, 0.37, 0.37)
    .mul(h0.mul(0.7).add(0.45))
    .mul(mix(float(0.75), float(1.1), wv))
  let inner: N = mix(mix(room, veil, sheer.mul(0.8)), blindColor, blind)
  inner = mix(inner, drapeColor, drape)
  inner = mix(inner, mix(vec3(0.5, 0.5, 0.48), vec3(0.45, 0.12, 0.08), r.y), film)
  inner = mix(inner, mix(mix(tn.mul(h0.mul(0.4).add(0.8)), room, roomy), tn.mul(0.7).add(0.01), accent), curtain)
  // 멀리서도 창 줄이 벽보다 어두워야 건물이 줄무늬로 읽힌다
  const innerMean = mix(
    mix(tn.mul(0.85).add(vec3(0.012, 0.012, 0.012)), vec3(0.12, 0.125, 0.128), apt.mul(0.8).add(homely.mul(0.6)).min(0.8).mul(windowSheer)),
    tn,
    curtain,
  )
  inner = mix(inner, innerMean, far)
  // 창이 화소 몇 개로 작아지면 커튼에 든 볕을 더한다(칸마다 다르고, 더 멀어지면 평균)
  const small = smallPane(cellsPerPixel).toVar('smallPane')
  inner = inner.add(
    vec3(...SHEER)
      .mul(mix(r2.y.mul(1.2).add(0.4), float(1), far))
      .mul(small)
      .mul(apt.mul(windowSheer).mul(0.7).oneMinus())
      .mul(curtain.oneMinus()),
  )
  inner = inner.mul(lintelBand.mul(0.45).oneMinus())
  if (store) {
    // 실내는 제 등으로 빛난다(아래의 shopGlow). 바깥빛은 창가의 바닥과 물건까지만 든다
    inner = mix(inner, store.inside.mul(store.near.mul(0.2).add(0.015)), pictured)
    inner = mix(inner, store.stuck.rgb, store.stuck.a.mul(pictured))
  }
  // 빈 1층의 유리는 시트지나 내린 블라인드로 가려져 있거나 사무실이 들여다보인다
  const cover = lobbyCover({ seed: at.seed, roll: lobbyRoll, height: g.y.mul(fh), along: at.u, footprint: metres, on: lobby })
  inner = mix(inner, cover.color, cover.share)

  m.userData.switches = {
    wallDetail,
    windowDepth,
    depthReach,
    windowRooms,
    windowSheer,
    wallShadow,
    shopRooms,
    shopDaylight,
    emptyFront,
    citySkyline,
    streetGlass,
    townTint,
    streetTint,
    shadeWarmth,
    paneSky,
    paneTurn,
    townFlash,
  }
  // 벽: 마감 무늬, 빗물 자국, 밑동 때, 창대 밑의 녹물
  const surface = wallSurface({
    seed: at.seed,
    family: select(at.fam.lessThan(uint(families)), at.fam, uint(families)),
    families,
    u: at.u,
    v: at.v,
    bay,
    storey: fh,
    wallHash: at.wallHash,
    color: paintWall(at.color, at.seed),
    age: at.age,
    windowed,
  })
  const { n1, n2 } = surface
  let wall: N = mix(surface.color, at.accent.mul(n1.mul(0.2).add(0.9)), accent)
  const streak = maps.noise.sample(vec2(at.u.mul(2.2).add(at.wallHash.mul(31)), at.v.mul(0.13)).div(8)).z
  const top = stepBl(at.drop, 3.2, 0)
  const foot = stepBl(at.v, 1.6, -0.4)
  const dirt = saturate(at.age.mul(stepBl(streak, 0.52, 0.78).mul(top.mul(0.55).add(0.16)).add(foot.mul(n2).mul(0.3)).add(0.06)))
  // 그림의 음영이 1배보다 어두운 벽은 창대 밑의 물때다. 낡은 건물일수록 녹물이 든다
  const seep = saturate(float(1).sub(relief.mul(2)).mul(3))
    .mul(frame.oneMinus())
    .mul(at.age)
  wall = mix(wall, wall.mul(vec3(0.42, 0.4, 0.37)), dirt)
    .mul(mix(vec3(1), vec3(0.78, 0.62, 0.48), seep))
    .mul(relief.mul(2))
    // 멀어지면 발코니와 난간 밑의 그늘이 그림의 음영에서 뭉개진다. 층마다의 어두운 띠로 남겨 아파트가 민무늬 판이 되지 않게 한다
    .mul(
      stripes(at.v.sub(fh.mul(0.18)), fh, fh.mul(0.3), dFdx(at.v).abs().max(dFdy(at.v).abs()))
        .mul(yes(at.fam.lessThan(uint(2))))
        .mul(small)
        .mul(0.45)
        .oneMinus(),
    )
  // 주택과 빌라의 창틀은 거의 다 흰색이다. 가게 틀과 문짝은 칸마다 다른 색을 받는다
  const house = hash3(uvec3(key, uint(3), uint(29))).toVar()
  const frameTone = mix(at.frame, max(at.frame, yes(house.z.lessThan(0.75)).mul(0.72)), homely)
  const paint = uniformArray(PAINTS.map((c) => new Vector3(...(c as [number, number, number])))).element(
    uint(floor(hash3(uintCell(mix(col, float(0), lobby), float(0), 233)).x.mul(PAINTS.length))),
  )
  const frameColor = mix(vec3(frameTone), paint, painted).mul(relief.mul(0.6).add(0.7))
  // 창 칸이 화소보다 작아져도 벽 면이 고른 색 한 장이 되지 않게, 창이 많은 열과 민벽 열을 세로줄로 남긴다(줄의 폭은 화소를 따라 커진다)
  const lane = log2(cellsPerPixel.mul(1.6).max(1)).toVar()
  const laneAt = (l: N): N => hash3(uvec3(uint(floor(cell.x.div(l.exp2())).add(4096)), key, uint(l).add(uint(37)))).x
  const lanes = mix(laneAt(floor(lane)), laneAt(floor(lane).add(1)), lane.fract())
  const streaked = mix(float(1), lanes.mul(LANES.span).add(1 - LANES.span * 0.6), smoothstep(LANES.from, LANES.to, cellsPerPixel).mul(windowed).mul(paneSky))
  const base = mix(mix(wall, frameColor, frame), inner, glass)
    .mul(rich ? streaked : float(1))
    .toVar('facadeBase')

  // 불 켜진 창: 오후에는 드물고 밤에는 종류마다 다른 비율로 켜진다
  const litShare = mix(mix(float(0.07), float(0.38), shop), mix(mix(float(0.4), float(0.16), office), float(0.72), shop), world.night)
  const warm = mix(vec3(1, 0.66, 0.34), vec3(1, 0.92, 0.8), mix(h0, float(0.85), office))
  const lit = mix(yes(r.z.greaterThan(float(1).sub(litShare))).mul(blind.mul(0.75).oneMinus()), litShare, far)
  // 낮의 창은 원본과 같은 230nit, 밤에는 집집이 다르게: 대부분 은은하고 드물게 밝다
  const level = mix(r2.y.mul(0.65).add(0.35), r2.y.mul(r2.y).mul(0.42).add(0.05), world.night)
  // 멀어져 창이 한 화소보다 작아지면 화소만 한 칸으로 묶어, 불빛이 고른 회색이 되지 않고 점점이 남게 한다(평균은 같다)
  const step = pow(2, ceil(log2(cellsPerPixel.mul(1.6).max(1))))
  const cluster = hash3(uintCell(floor(cell.x.div(step)), floor(cell.y.div(step)), 211)).x
  const sparkle = mix(float(1), pow(cluster, 5).mul(6), world.night)
  const glow = glass
    .mul(lit)
    .mul(mix(level, mix(float(0.675), float(0.19), world.night).mul(sparkle), far))
    .mul(0.0152)

  // 밤의 창은 따로 정한다: 주거는 집집이 다른 색, 사무실은 층마다 흰 띠, 1층 가게는 거의 다 켜진다. 건물마다 켜진 비율도 다르다
  const nightShare = mix(mix(house.x.mul(0.26).add(0.2), house.x.mul(0.3).add(0.12), office), float(0.74), shop)
  // 가까이에서는 방 안이 읽혀야 종이를 붙인 것처럼 보이지 않는다: 천장등 쪽이 밝고, 커튼이 창의 한쪽을 가리고, 블라인드를 내린 방은 어둡다
  const side = yes(wu.lessThan(r2.z.mul(0.75))).mul(office.oneMinus())
  const curtains = blind
    .mul(0.6)
    .oneMinus()
    .mul(side.mul(0.42).oneMinus())
    .mul(
      smoothstep(0.3, 0.95, mix(wv, f.y, curtain))
        .mul(0.75)
        .add(0.5),
    )
  const shopGlow = store
    ? store.inside
        .mul(store.open)
        .mul(glass)
        .mul(pictured)
        .mul(store.stuck.a.mul(0.96).oneMinus())
        .mul(shopDaylight)
        .mul(cover.share.oneMinus())
        // 사무실과 빈 가게는 낮에 등을 끈 곳이 많다
        .mul(mix(float(1), yes(lobbyRoll.y.lessThan(0.45)), lobby))
        .mul(world.night.oneMinus())
        .div(world.exposure)
    : vec3(0)
  const roomLamp = store
    ? mix(vec3(mix(float(1), behind.lamp, roomy)), store.lamp.mul(store.stuck.a.mul(0.8).oneMinus()), pictured)
    : mix(float(1), behind.lamp, roomy)
  const nightGlow = windowLight(cell, cellsPerPixel, key, nightShare, office.mul(shop.oneMinus()))
    .mul(glass)
    .mul(mix(curtains, float(0.8), far))
    .mul(roomLamp)
    .mul(cover.share.mul(0.6).oneMinus())
    .mul(mix(float(0.0085), float(0.012), shop))

  // 유리의 반사율은 건물마다 다르다: 코팅한 커튼월과 사무동은 0.15~0.35, 주거 창은 0.08~0.12. 면마다 밝기가 갈려야 유리로 읽힌다
  const coating = hash3(uvec3(at.seed, uint(3), uint(29))).x
  // 아파트 창은 새시와 속커튼으로 이미 밝혔다(windowSheer). 먼 창의 겹유리 몫까지 다 걸면 벽보다 밝아진다
  const doubled = small.mul(apt.mul(windowSheer).mul(0.7).oneMinus())
  const F0glass = mix(
    mix(mix(mix(float(0.08), float(0.12), coating), mix(float(0.13), float(0.2), coating), apt.mul(windowSheer)), mix(float(0.1), float(0.16), coating), shop),
    mix(float(0.15), float(0.35), coating),
    office,
  )
    .mul(mix(float(1), float(DOUBLE_GLAZING), doubled))
    // 시트지와 책상이 비치는 낡은 홑유리다. 맞은편 집의 무늬가 또렷하면 유리에 그린 그림처럼 보인다
    .mul(lobby.mul(0.55).oneMinus())
    .toVar('glassF0')
  const F0wall = float(0.034)
  // 창이 화소보다 작아지면 화소 묶음마다 유리인지 벽인지를 유리의 몫대로 뽑는다. 섞인 거칠기 하나로 뭉개면 유리가 비추던 빛이 사라진다
  // 묶음의 크기가 두 배로 바뀌는 거리에서 벽 전체가 한꺼번에 바뀌지 않게, 이웃한 두 크기의 뽑기를 섞는다(windowLight와 같은 방식)
  const grain = log2(cellsPerPixel.mul(1.6).max(1)).toVar('paneGrain')
  // 묶음은 위아래로 길다. 네모난 묶음은 먼 아파트를 소금 뿌린 종이처럼 얼룩지게 한다. 실제로는 같은 창이 층마다 되풀이되어 세로줄로 읽힌다
  const tall = mix(float(1), float(PANE_TALL), paneTurn)
  const lotAt = (l: N): N =>
    hash3(
      uvec3(uint(floor(cell.x.div(l.exp2())).add(4096)), uint(floor(cell.y.div(l.exp2().mul(tall))).add(4096)), key.add(uint(139)).add(uint(l).mul(uint(131)))),
    )
  const lotA = lotAt(floor(grain)).toVar('paneLotA')
  const lotB = lotAt(floor(grain).add(1)).toVar('paneLotB')
  const lot = mix(lotA, lotB, grain.fract())
  const drawn = mix(yes(lotA.x.lessThan(glass)), yes(lotB.x.lessThan(glass)), grain.fract())
  const glossy = mix(glass, drawn, far)
  const lobe = mix(glass, mix(glass, drawn, 0.5), far).toVar('glassLobe')
  const glassRough = mix(float(0.035), float(0.07), curtain)
  const F0 = mix(F0wall, F0glass, lobe)
  m.colorNode = base
  m.roughnessNode = mix(mix(mix(surface.roughness, float(0.92), dirt), float(0.45), frame), glassRough, glossy)
  m.metalnessNode = float(0)
  m.specularColorNode = vec3(F0.div(0.04))
  // 유리판마다의 기울기. 멀어지면 화소 묶음이 한 방향으로 기울어, 해와 밝은 하늘 띠가 점점이 남는다
  const pane = hash3(uintCell(col.mul(2).add(floor(wu.mul(2))), row, 133))
  const slot = floor(grain).exp2()
  const opened = hash3(uintCell(floor(cell.x.div(slot)), floor(cell.y.div(slot)), 171)).toVar('sashRnd')
  const tilt = mix(pane, vec3(lot.y, lot.z, lot.x), far)
    .sub(0.5)
    .mul(mix(mix(float(0.009), float(0.016), curtain), float(TURN.cluster), far.mul(paneTurn)))
    // 창틀이 벽마다 조금씩 틀어져 있어 비친 하늘과 해가 면마다 갈린다
    .add(
      rich
        ? hash3(uvec3(key, uint(61), uint(7)))
            .sub(0.5)
            .mul(vec3(TURN.wall, TURN.wall * 0.6, TURN.wall))
            .mul(paneTurn)
        : vec3(0),
    )
    .mul(glossy)
    .toVar('paneTilt')
  // 벽에 바짝 붙어 보면 줄눈의 요철이 벽돌마다의 비늘로 보인다. 깊이와 같은 각에서 접는다
  const lean = smoothstep(LEAN.flat, LEAN.full, onWall.eye.z)
  const rough = bump(surface.height.mul(frame.max(glass).oneMinus()).mul(lean), normalView, positionView)
  // 구멍의 옆면은 제 방향의 법선을 받는다. 인방 밑은 땅빛만, 창턱 위는 하늘빛을, 문설주는 해를 마주 볼 때만 햇빛을 받는다
  const faceWorld = onWall.along
    .mul(onWall.eye.x.sign())
    .mul(sunk.jamb)
    .add(vec3(0, 1, 0).mul(onWall.eye.y.sign()).mul(sunk.lintel))
  const face = cameraViewMatrix.mul(vec4(faceWorld, 0)).xyz
  m.normalNode = normalize(mix(rough.add(cameraViewMatrix.mul(vec4(tilt, 0)).xyz), face, reveal))
  // 그림자 그림의 한 칸(3~5cm)이 비스듬한 벽에 제 그늘을 비늘처럼 찍는다. 그림자를 찾는 자리를 벽에서 더 띄우고, 해를 마주 볼수록 덜 띄운다
  const skim = normalWorldGeometry.dot(world.sunDir)
  // 해가 벽과 거의 나란하면 돌출한 창과 차양의 그림자 끝이 벽을 따라 몇 m씩 빗금으로 늘어진다. 그런 벽이 받는 볕은 본디 얼마 되지 않아 접는다
  const graze = mix(smoothstep(0.08, 0.32, skim), float(1), reveal)
  ;(m as unknown as { receivedShadowPositionNode: N }).receivedShadowPositionNode = positionWorld.add(
    normalWorldGeometry.mul(mix(float(0.27), float(0.12), smoothstep(0.55, 0.95, skim)).mul(wallShadow)),
  )
  ;(m as unknown as { receivedShadowNode: N }).receivedShadowNode = Fn(([shadow]: N[]) => shadow.mul(sunk.lit).mul(mix(float(1), graze, wallShadow)))
  // 유리에는 하늘과 맞은편 건물·산, 내려다본 땅이 비친다. 유리가 아닌 화소는 살피지 않는다
  m.envNode = new TownGlassNode(
    mirrorShare(lobe, F0glass, F0wall, onWall.eye.z),
    {
      normal: normalize(normalWorldGeometry.add(tilt)),
      roughness: glassRough,
    },
    shadeTone('wall'),
  ) as never
  // 가게 거리의 저층 벽에는 간판 띠의 불빛이 얹힌다(먼 단계에는 간판 형상이 없다). 해질녘에는 노출이 닫힌 만큼 창 불빛을 더 켠다(lampsOn)
  const signs = signBand(cell, cellsPerPixel, key, at.v, front)
  // 어두운 골목의 노출에서는 가까운 큰 창이 고른 흰 판으로 찬다. 방이 읽히는 거리에서는 화면의 밝기를 누른다. 먼 창의 점은 그대로 둔다
  const nightLit = nightGlow.mul(lampsOn).toVar('nightLit')
  const nightSeen = mix(nightLit, softCap(nightLit, 1.6), far.oneMinus())
  const flash = rich ? sunFlash(normalWorldGeometry, opened.x, A.x.mul(windowed).mul(small).mul(sparkOf(cellsPerPixel)), 'sash') : vec3(0)
  applyCityLight(m, base, warm.mul(glow).mul(world.night.oneMinus()).mul(pictured.oneMinus()).add(shopGlow).add(nightSeen).add(signs).add(flash))
  return m
}
