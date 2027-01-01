import { CSMShadowNode } from 'three/addons/csm/CSMShadowNode.js'
import { PCFShadowMap, Vector3, type DirectionalLight, type PerspectiveCamera, type WebGPURenderer } from 'three/webgpu'
import { world } from '../../../shared/tsl/world'
import { shouldRedraw, type CascadeState } from './shadow-schedule'

/** 단계가 끝나는 거리(m). 그보다 먼 곳은 구운 그늘 천장이 맡는다. 단 수가 적은 기기는 가까운 곳만 덮는다 */
const SPLITS_BY_COUNT: Record<number, number[]> = { 1: [110], 2: [70, 320], 3: [55, 220, 700] }
/** 단계마다 몇 프레임에 한 번 다시 그릴지 */
const EVERY = [1, 2, 2]

interface Cascades {
  lights: { shadow: { autoUpdate: boolean } }[]
  updateFrustums(): void
}

export interface SunShadow {
  /** 실시간 그림자가 닿는 거리(m) */
  far: number
  updateFrustums(): void
  /** 그리기 직전에 부른다. 이번 프레임에 어느 단계를 다시 그릴지 정한다 */
  schedule(camera: PerspectiveCamera): void
}

/** 카메라 가까이의 실시간 그림자. 단 수와 그림 크기는 기기 단계가 정한다(기본은 세 단, 2048). */
export const attachSunShadow = (
  light: DirectionalLight,
  renderer: WebGPURenderer,
  opt: { cascades: number; size: number } = { cascades: 3, size: 2048 },
): SunShadow => {
  const SPLITS = SPLITS_BY_COUNT[opt.cascades] ?? SPLITS_BY_COUNT[3]
  const far = SPLITS[SPLITS.length - 1]
  light.castShadow = true
  light.shadow.mapSize.set(opt.size, opt.size)
  light.shadow.bias = -0.0002
  light.shadow.normalBias = 0.08
  light.shadow.camera.near = 1
  light.shadow.camera.far = 3200
  const csm = new CSMShadowNode(light, {
    cascades: SPLITS.length,
    maxFar: far,
    mode: 'custom',
    lightMargin: 1200,
    customSplitsCallback: (n: number, _near: number, f: number, out: number[]) => void out.push(...SPLITS.map((s) => s / f).slice(0, n)),
  } as never)
  csm.fade = true
  ;(light.shadow as unknown as { shadowNode: unknown }).shadowNode = csm
  renderer.shadowMap.type = PCFShadowMap
  world.shadowFar.value = far
  const { lights } = csm as unknown as Cascades
  const last: CascadeState[] = SPLITS.map(() => ({ frame: -1e9, eye: [1e9, 0, 0], ahead: [0, 0, 1], sun: [0, 0, 0] }))
  const ahead = new Vector3()
  let frame = 0
  return {
    far,
    updateFrustums: () => {
      csm.updateFrustums()
      for (const s of last) s.frame = -1e9
    },
    schedule(camera) {
      frame++
      const now = { frame, eye: camera.position.toArray(), ahead: camera.getWorldDirection(ahead).toArray(), sun: light.position.toArray() }
      lights.forEach((l, i) => {
        // 그림자 행렬은 그림과 함께만 바뀌므로, 건너뛴 프레임에도 그림과 자리가 어긋나지 않는다
        l.shadow.autoUpdate = shouldRedraw(last[i], now, EVERY[i], i, SPLITS[i])
        if (l.shadow.autoUpdate) last[i] = now
      })
    },
  }
}
