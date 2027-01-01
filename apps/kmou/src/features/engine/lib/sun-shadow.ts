import { CSMShadowNode } from 'three/addons/csm/CSMShadowNode.js'
import {
  DepthTexture,
  GreaterEqualCompare,
  LessEqualCompare,
  PCFShadowMap,
  RenderTarget,
  Vector3,
  type Matrix4,
  type DirectionalLight,
  type OrthographicCamera,
  type PerspectiveCamera,
  type WebGPURenderer,
} from 'three/webgpu'
import type { N } from '../../../shared/tsl/tsl'
import { world } from '../../../shared/tsl/world'
import type { BeamSource } from './sun-beams'
import { softShadow, type FilterShape } from './shadow-filter'
import { shadowBias, shouldRedraw, type CascadeState } from './shadow-schedule'

/** full = 세 단계로 700m까지. near = 두 단계로 190m까지(가벼운 화질). 실시간 그림자가 없으면 지붕 아래로 해가 샌다 */
export type ShadowReach = 'near' | 'full'
/** 단계가 끝나는 거리(m). 그보다 먼 곳은 구운 그늘 천장이 맡는다. */
const SPLITS: Record<ShadowReach, number[]> = { full: [38, 190, 700], near: [45, 190] }
/** 단계마다 몇 프레임에 한 번 다시 그릴지 */
const EVERY: Record<ShadowReach, number[]> = { full: [1, 2, 2], near: [1, 3] }
/** 그림자 카메라의 앞뒤 끝(m) */
const NEAR = 1
const FAR = 3200

/** 흐림의 꼴. plain = 고른 폭, soft = 가린 것이 멀수록 넓게(가까운 두 단계만) */
export type ShadowEdge = 'plain' | 'soft' | 'finest'

const shapes = (edge: ShadowEdge, traa: boolean): FilterShape[] => {
  const plain = { taps: 5, looks: 0, least: 1, widest: 0, spin: false }
  if (edge === 'plain') return [plain, plain, plain]
  const taps = edge === 'finest' ? 16 : 7
  return [
    { taps, looks: edge === 'finest' ? 8 : 6, least: 1.1, widest: 0.22, spin: traa },
    { taps: edge === 'finest' ? 12 : 6, looks: edge === 'finest' ? 8 : 5, least: 1, widest: 0.45, spin: traa },
    { ...plain, spin: traa },
  ]
}

interface CascadeShadow {
  autoUpdate: boolean
  bias: number
  normalBias: number
  filterNode?: N
  mapSize: { width: number; set(w: number, h: number): void }
  camera: OrthographicCamera
  matrix: Matrix4
}
interface Cascades {
  lights: { shadow: CascadeShadow }[]
  updateFrustums(): void
  _init(builder: unknown): void
  _shadowNodes: { setupRenderTarget(shadow: CascadeShadow, builder: unknown): { shadowMap: RenderTarget; depthTexture: DepthTexture } }[]
}

export interface SunShadow {
  updateFrustums(): void
  /** 그리기 직전에 부른다. 이번 프레임에 어느 단계를 다시 그릴지 정한다 */
  schedule(camera: PerspectiveCamera): void
  /** 카메라가 건물 안에 있는지 알린다 */
  setIndoor(indoor: boolean): void
  /** 공기의 빛줄기가 읽을 그림자(가운데 단계) */
  beams: BeamSource | null
}

export interface ShadowOptions {
  reach?: ShadowReach
  edge?: ShadowEdge
  /** 가장 가까운 단계의 그림 크기(화소) */
  size?: number
  traa?: boolean
}

/**
 * 가까운 단계의 깊이 여유(그림자 그림의 깊이 3,200m에 견준 몫). 바깥의 값으로는 방 안에서 벽 바로 뒤의 얇은 띠가 그늘에서 빠져 벽 모서리로 햇빛이 띠처럼 샌다.
 * 방 안의 면은 해를 비스듬히 받는 일이 드물어 0.04m면 된다
 */
const INDOORS = { depth: 0.04, normal: 0.035 }

/** 카메라 가까이의 실시간 그림자. */
export const attachSunShadow = (light: DirectionalLight, renderer: WebGPURenderer, o: ShadowOptions = {}): SunShadow => {
  const reach = o.reach ?? 'full'
  const splits = SPLITS[reach]
  const every = EVERY[reach]
  const far = splits[splits.length - 1]
  light.castShadow = true
  light.shadow.mapSize.set(2048, 2048)
  light.shadow.camera.near = NEAR
  light.shadow.camera.far = FAR
  const csm = new CSMShadowNode(light, {
    cascades: splits.length,
    maxFar: far,
    mode: 'custom',
    lightMargin: 1200,
    customSplitsCallback: (n: number, _near: number, f: number, out: number[]) => void out.push(...splits.map((s) => s / f).slice(0, n)),
  } as never)
  csm.fade = true
  ;(light.shadow as unknown as { shadowNode: unknown }).shadowNode = csm
  renderer.shadowMap.type = PCFShadowMap
  world.shadowFar.value = far
  const inner = csm as unknown as Cascades
  const { lights } = inner
  const form = shapes(o.edge ?? 'plain', !!o.traa)
  const filters: ReturnType<typeof softShadow>[] = []
  let indoor = false
  /** 깊이 여유를 단계마다 화소 크기에 맞춘다. 한 값(0.64m)을 함께 쓰면 가까운 그림자의 맨 아래가 빠져 물체가 떠 보인다 */
  const fit = () =>
    lights.forEach(({ shadow }, i) => {
      const width = shadow.camera.right - shadow.camera.left
      const b = shadowBias(width / shadow.mapSize.width, form[i].least)
      const near = indoor && i === 0
      shadow.bias = -(near ? Math.min(b.depth, INDOORS.depth) : b.depth) / (FAR - NEAR)
      shadow.normalBias = near ? Math.min(b.normal, INDOORS.normal) : b.normal
      if (filters[i]) filters[i].width.value = width
    })
  const reversed = (renderer as unknown as { reversedDepthBuffer: boolean }).reversedDepthBuffer
  const sizes = splits.map((_, i) => (i === 0 && o.size) || 2048)
  // 깊이 그림을 three가 재질을 지을 때 만들면 화면 합성 셰이더가 먼저 지어져 읽을 것이 없다. 미리 만들어 넘긴다
  const depths = sizes.map((size) => {
    const t = new DepthTexture(size, size)
    t.name = 'sun-shadow'
    t.compareFunction = reversed ? GreaterEqualCompare : LessEqualCompare
    return t
  })
  // 단계의 그림자는 첫 재질을 지을 때 복제되어 생긴다. 셰이더에 묶이기 전에 거르개를 끼운다
  const init = inner._init.bind(csm)
  inner._init = (builder) => {
    init(builder)
    lights.forEach(({ shadow }, i) => {
      shadow.mapSize.set(sizes[i], sizes[i])
      inner._shadowNodes[i].setupRenderTarget = () => ({
        shadowMap: new RenderTarget(sizes[i], sizes[i], { count: 0, depthTexture: depths[i] }),
        depthTexture: depths[i],
      })
      filters[i] = softShadow(form[i], sizes[i], reversed)
      filters[i].depth.value = FAR - NEAR
      shadow.filterNode = filters[i].node
    })
    fit()
  }
  const last: CascadeState[] = splits.map(() => ({ frame: -1e9, eye: [1e9, 0, 0], ahead: [0, 0, 1], sun: [0, 0, 0] }))
  const ahead = new Vector3()
  let frame = 0
  return {
    beams: splits.length > 1 ? { map: depths[1], size: sizes[1], matrix: () => lights[1]?.shadow.matrix ?? null, far: splits[1], reversed } : null,
    setIndoor: (on) => {
      indoor = on
      fit()
    },
    updateFrustums: () => {
      csm.updateFrustums()
      fit()
      for (const s of last) s.frame = -1e9
    },
    schedule(camera) {
      frame++
      const now = { frame, eye: camera.position.toArray(), ahead: camera.getWorldDirection(ahead).toArray(), sun: light.position.toArray() }
      lights.forEach((l, i) => {
        // 그림자 행렬은 그림과 함께만 바뀌므로, 건너뛴 프레임에도 그림과 자리가 어긋나지 않는다
        l.shadow.autoUpdate = shouldRedraw(last[i], now, every[i], i, splits[i])
        if (l.shadow.autoUpdate) last[i] = now
      })
    },
  }
}
