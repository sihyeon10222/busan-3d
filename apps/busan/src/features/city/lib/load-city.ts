import {
  BufferAttribute,
  BufferGeometry,
  ClampToEdgeWrapping,
  DataArrayTexture,
  DataTexture,
  HalfFloatType,
  DataUtils,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  NoColorSpace,
  RedFormat,
  RepeatWrapping,
  RGBAFormat,
  SRGBColorSpace,
  UnsignedByteType,
  type Scene,
  type Texture,
} from 'three/webgpu'
import type { Container } from '../../../shared/lib/container'
import { device } from '../../../shared/lib/device'
import { deferring, loadBin, loadBinFirst, loadJson, loadPixels, loadPixelsFirst, loadPixelsFirstAll, type Pixels } from '../../../shared/lib/loader'
import { shrinkLayers } from '../../../shared/lib/shrink-layers'
import { dropPixels } from '../../../shared/scene/release-uploaded'
import { CITY_SIZE, maps } from '../../../shared/tsl/world'
import { CityStreamer, type TileIndex } from './city-streamer'
import { createFacadeMaterial } from './facade-material'
import { createCanopyMaterial } from './canopy-material'
import { GroundData } from './ground-data'
import { GroundDecals } from './ground-decals'
import { createGroundMaterial, createOuterMaterial, createRingMaterial, createWaterMaterial } from './ground-material'
import { outerFile, pickRing, ringLevel } from './ring-tiles'
import { createRoadMaterial } from './road-material'
import { createRoofMaterial } from './roof-material'
import { wallLayers, type RoomLayers } from './room-kinds'
import { SignData } from './sign-data'
import { createSignMaterial } from './sign-material'
import { decodeTerrain } from './terrain-codes'
import { loadSurfaceDetail, readSurfaceSwitch } from './surface-detail'

const image = (p: Pixels, o: { srgb?: boolean; repeat?: boolean; mips?: boolean } = {}) => {
  const t = new DataTexture(new Uint8Array(p.pixels.buffer), p.width, p.height, RGBAFormat, UnsignedByteType)
  t.colorSpace = o.srgb ? SRGBColorSpace : NoColorSpace
  t.wrapS = t.wrapT = o.repeat ? RepeatWrapping : ClampToEdgeWrapping
  t.generateMipmaps = o.mips ?? true
  t.minFilter = o.mips === false ? LinearFilter : LinearMipmapLinearFilter
  t.magFilter = LinearFilter
  t.anisotropy = 8
  t.needsUpdate = true
  return dropPixels(t)
}

const raw = (data: Uint8Array, size: number, repeat = true) =>
  image({ width: size, height: size, pixels: new Uint8ClampedArray(data.buffer as ArrayBuffer) }, { repeat })

const array = (data: Uint8Array, size: number, layers: number) => {
  const t = new DataArrayTexture(data as Uint8Array<ArrayBuffer>, size, size, layers)
  t.format = RGBAFormat
  t.type = UnsignedByteType
  t.generateMipmaps = true
  t.minFilter = LinearMipmapLinearFilter
  t.magFilter = LinearFilter
  t.anisotropy = 4
  t.needsUpdate = true
  return dropPixels(t)
}

/**
 * 크기가 같은 그림들을 배열 한 장으로(밉 없이). 빛을 받는 재질마다 표본기가 줄어든다.
 * alpha를 주면 그 그림의 빨강을 마지막 층의 남는 알파에 싣는다(webp의 알파에 자료를 담으면 풀 때 색이 깨진다).
 */
const stack = (layers: Pixels[], alpha?: Pixels) => {
  const { width, height } = layers[0]
  const data = new Uint8Array(width * height * 4 * layers.length)
  layers.forEach((p, i) => data.set(p.pixels, i * width * height * 4))
  if (alpha) for (let i = 0, at = (layers.length - 1) * width * height * 4 + 3; i < alpha.pixels.length; i += 4) data[at + i] = alpha.pixels[i]
  const t = new DataArrayTexture(data, width, height, layers.length)
  t.format = RGBAFormat
  t.type = UnsignedByteType
  t.generateMipmaps = false
  t.minFilter = t.magFilter = LinearFilter
  t.needsUpdate = true
  return dropPixels(t)
}

const terrainTexture = (data: Uint8Array, size: number, scale: number, delta: string) => {
  const n = size * size
  const height = new Float32Array(n)
  const out = decodeTerrain(data, size, delta)
  for (let i = 0; i < n; i++) {
    height[i] = out[i] / scale
    out[i] = DataUtils.toHalfFloat(height[i])
  }
  const t = new DataTexture(out, size, size, RedFormat, HalfFloatType)
  t.minFilter = t.magFilter = LinearFilter
  t.needsUpdate = true
  dropPixels(t)
  /** 세계 좌표의 지면 높이(이중 선형 보간) */
  const groundAt = (x: number, z: number) => {
    const u = Math.min(size - 1.001, Math.max(0, ((x + CITY_SIZE / 2) / CITY_SIZE) * size - 0.5))
    const v = Math.min(size - 1.001, Math.max(0, ((z + CITY_SIZE / 2) / CITY_SIZE) * size - 0.5))
    const i = Math.floor(v) * size + Math.floor(u)
    const a = u % 1
    const b = v % 1
    return (height[i] * (1 - a) + height[i + 1] * a) * (1 - b) + (height[i + size] * (1 - a) + height[i + size + 1] * a) * b
  }
  return { texture: t, groundAt }
}

/** 8m 칸마다의 건물 높이(m). 그림의 빨강은 0.8m 단위다(bake_global.py). 첫 화면에는 작은 판을 쓰다가 use로 본래 것을 넣는다 */
const roofHeights = (first: Pixels) => {
  let n = 0
  let red = new Uint8Array(0)
  const use = (p: Pixels) => {
    const next = new Uint8Array(p.width * p.width)
    for (let i = 0; i < next.length; i++) next[i] = p.pixels[i * 4]
    red = next
    n = p.width
  }
  use(first)
  const cell = (v: number) => Math.min(n - 1, Math.max(0, Math.floor(((v + CITY_SIZE / 2) / CITY_SIZE) * n)))
  return { at: (x: number, z: number) => red[cell(z) * n + cell(x)] * 0.8, use }
}

/**
 * 배열 한 장(world.ts의 lowMaps)으로 쌓는 8m 칸의 그림들. 앞의 셋이 층 0~2(지붕, 지평선, 되비침)이고 끝의 구름 밀도장은 마지막 층의 알파에 싣는다.
 * 넷의 크기가 같아야 쌓을 수 있어, 기기 단계가 줄이는 수(app/device-tier.ts)와 작은 판(tools/small-data.py)도 넷이 같아야 한다
 */
const LOW_MAPS = ['rooftop', 'horizon', 'bounce', 'cloud'].map((n) => `global/${n}.webp`)

/** 전역 그림과 재질을 준비하고 타일 스트리머를 돌려준다. */
export const loadCity = async (scene: Scene, onStep: (label: string) => void) => {
  const px = (name: string) => loadPixels(`global/${name}.webp`)
  const set = (node: { value: Texture }, t: Texture) => {
    const old = node.value
    node.value = t
    // 첫 화면에 걸었던 작은 판은 본래 그림이 오면 버린다
    old.dispose()
  }
  /** 작은 판이 있으면 그것으로 먼저 열고, 화면이 열린 뒤 본래 그림으로 바꾼다(shared/lib/loader.ts) */
  const soon = (name: string, upgrade: (p: Pixels) => void) => loadPixelsFirst(`global/${name}.webp`, upgrade)
  const plain = (node: { value: Texture }) => (p: Pixels) => set(node, image(p, { mips: false }))
  // 세 노드(maps.rooftop·horizon·bounce)가 같은 배열을 보므로 하나에만 넣으면 된다
  const useLow = ([rooftop, horizon, bounce, cloud]: Pixels[]) => set(maps.rooftop, stack([rooftop, horizon, bounce], cloud))
  const useDetail = (c: Container) => {
    const { size, tex } = c.head as unknown as { size: number; tex: number }
    set(maps.noise, raw(c.data.noise as Uint8Array, size))
    set(maps.voro, raw(c.data.voro as Uint8Array, size))
    set(maps.detailA, raw(c.data.tex0 as Uint8Array, tex))
    set(maps.detailB, raw(c.data.tex1 as Uint8Array, tex))
  }
  // 먼 지면은 재질과 상관없어 목록이 오는 대로 받기 시작한다. 느린 통신에서 첫 화면이 1초쯤 빨리 열린다
  const ground = loadJson<TileIndex & { tints: number[][] }>('tiles.json').then((all) => {
    const index = { ...all, ...pickRing(all, ringLevel(device.tier, device.ring, new URLSearchParams(location.search).get('ring'))) }
    const streamer = new CityStreamer(index)
    return { index, streamer, far: streamer.loadFarGround() }
  })
  const [{ index, streamer, far }, atlas, detail, shade, outer, shadePx, low] = await Promise.all([
    ground,
    loadBin('global/atlas.bin', device.facadeShrink),
    loadBinFirst('global/detail.bin', useDetail),
    loadBin('global/shade.bin'),
    ground.then(({ index }) => loadBin(outerFile(index))),
    soon('shade', plain(maps.shade)),
    loadPixelsFirstAll(LOW_MAPS, (p) => {
      useLow(p)
      roofs.use(p[0])
    }),
  ])
  // 밤의 불빛은 기다리지 않는다. 낮에 여는 첫 화면에서는 보이지 않아 열린 뒤에 받는다(shared/lib/loader.ts의 LATE).
  // 메모리를 아끼는 기기는 해가 질 때까지 받지도 올리지도 않는다(휴대폰 단계에서 20MB). 낮의 셰이더는 이 그림을 읽지 않는다
  let asked = false
  const dark = () => {
    if (asked) return
    asked = true
    void px('lamps').then(plain(maps.lamps), () => undefined)
  }
  if (!device.leanTiles) dark()
  onStep('도시의 빛과 재질')
  const heights = shade.head.ground as { size: number; scale: number; delta?: string }
  const terrain = terrainTexture(shade.data.ground as Uint8Array, heights.size, heights.scale, heights.delta ?? 'x')
  set(maps.terrain, terrain.texture)
  plain(maps.shade)(shadePx)
  const roofs = roofHeights(low[0])
  useLow(low)
  useDetail(detail)

  // 지면 세부는 기기 단계가 정하고 주소의 ground=가 더 끈다. 분류·거리 그림의 층은 가까운 지면 그림과 같은 번호를 쓴다
  const surface = readSurfaceSwitch(new URLSearchParams(location.search))
  streamer.nearData = new GroundData(device.ground.nearLayers, surface.plain ? 'off' : surface.half ? 'half' : 'full')
  // 작은 판(tools/repack.mjs)이 오면 이미 줄어 있고 실내 층도 없다
  const k = device.facadeShrink / ((atlas.head.shrunk as number | undefined) ?? 1)
  const size = (atlas.head.size as number) / k
  // 실내 그림은 가장 높은 단계만 읽는다. 다른 단계에는 올리지 않는다
  const rooms = device.tier === 0 && device.facade.rooms ? (atlas.head.rooms as RoomLayers | undefined) : undefined
  const layers = rooms ? (atlas.head.layers as number) : wallLayers(atlas.head.layers as number, atlas.head.rooms as RoomLayers | undefined)
  const wall = (a: Uint8Array) => array(shrinkLayers(a.subarray(0, (size * k) ** 2 * 4 * layers), size * k, size * k, layers, k), size, layers)
  const facade = createFacadeMaterial({
    a: wall(atlas.data.facade_a as Uint8Array),
    b: wall(atlas.data.facade_b as Uint8Array),
    tints: index.tints,
    layers,
    rooms,
    version: atlas.head.version as number | undefined,
    sill: atlas.head.sill as number[] | undefined,
    sub: atlas.head.sub as number[] | undefined,
  })
  const roof = createRoofMaterial()
  const signs = new SignData(device.signs.layers)
  const sign = createSignMaterial(signs)
  // 글자는 거리에서 열 때만 기다린다. 하늘에서는 평균색으로 충분하다
  const letters = signs.load().catch((e: unknown) => console.error('간판 글자를 불러오지 못함', e))
  const arrays = { near: streamer.near, far: streamer.far, data: streamer.nearData }
  const decals = surface.decals ? await GroundDecals.load() : null
  streamer.use({
    decals,
    signs,
    building: [facade, roof, sign],
    road: createRoadMaterial(),
    groundNear: createGroundMaterial(arrays, true),
    groundFar: createGroundMaterial(arrays, false),
    canopy: createCanopyMaterial(),
    water: createWaterMaterial(),
    ring: createRingMaterial(),
  })
  scene.add(streamer.group)

  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(outer.data.o_pos, 3))
  g.setAttribute('normal', new BufferAttribute(outer.data.o_nrm, 4, true))
  g.setIndex(new BufferAttribute(outer.data.o_idx, 1))
  const hills = new Mesh(g, createOuterMaterial())
  hills.name = 'outer'
  scene.add(hills)
  onStep('도시 지면')
  // 요철을 끈 단계는 재질 그림(GPU 11MB) 대신 길바닥의 결만 담은 작은 판(0.7MB)을 받는다. 줄눈과 블록은 그림이 아니라 셈이다
  // 가까운 길과 땅의 무늬라 하늘에서 여는 첫 화면에서는 보이지 않는다. 그때는 기다리지 않는다(shared/lib/loader.ts의 LATE)
  const near = Promise.all([surface.plain && !surface.grain ? null : loadSurfaceDetail(!device.surface.relief), decals?.ready, letters])
  await (deferring() ? far : Promise.all([far, near]))
  return { streamer, groundAt: terrain.groundAt, roofAt: roofs.at, dark }
}
