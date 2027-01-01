import { DataTexture, DataUtils, HalfFloatType, LinearFilter, RGBAFormat } from 'three/webgpu'
import { dropPixels } from '../../../shared/scene/release-uploaded'
import { matrixOf, sitPose, standPose, walkPose, type Pose, type Skeleton, type Walk } from './gait'

/** 몸짓 하나를 나누는 단계 수. 사이는 표본기가 이어 준다 */
const FRAMES = 32

const WALKS = {
  walk: { stride: 1.3, swing: 1, hips: 0.9 },
  stroll: { stride: 1.16, swing: 0.75, hips: 1.25 },
  strap: { stride: 1.18, swing: 0.7, hips: 1.1, hold: 'strap' },
  texting: { stride: 1.04, swing: 0.55, hips: 0.9, hold: 'phone' },
} satisfies Record<string, Walk>

const CLIPS = {
  ...Object.fromEntries(Object.entries(WALKS).map(([k, w]) => [k, (s: Skeleton, p: number) => walkPose(s, p, w)])),
  idle: (s: Skeleton, p: number) => standPose(s, p, 'idle'),
  phone: (s: Skeleton, p: number) => standPose(s, p, 'phone'),
  talk: (s: Skeleton, p: number) => standPose(s, p, 'talk'),
  sit: (s: Skeleton, p: number) => sitPose(s, p, false),
  'sit-phone': (s: Skeleton, p: number) => sitPose(s, p, true),
} as Record<ClipName, (s: Skeleton, p: number) => Pose>

export type ClipName = keyof typeof WALKS | 'idle' | 'phone' | 'talk' | 'sit' | 'sit-phone'
const NAMES = Object.keys(CLIPS) as ClipName[]

/** 걷는 몸짓이 한 바퀴에 가는 거리(m). 키가 1.74m일 때다 */
export const strideOf = (name: ClipName) => (name in WALKS ? WALKS[name as keyof typeof WALKS].stride : 0)

/** 몸짓을 그림 한 장에 담는다. 가로는 뼈마다 세 칸(행렬의 세 행), 세로는 몸짓마다 FRAMES + 1줄(끝에 첫 줄을 한 번 더) */
export const bakeClips = (s: Skeleton) => {
  const width = s.names.length * 3
  const height = NAMES.length * (FRAMES + 1)
  const data = new Uint16Array(width * height * 4)
  NAMES.forEach((name, c) => {
    for (let f = 0; f <= FRAMES; f++) {
      const pose = CLIPS[name](s, (f % FRAMES) / FRAMES)
      s.names.forEach((_, b) => {
        matrixOf(s, pose, b).forEach((v, k) => (data[((c * (FRAMES + 1) + f) * width + b * 3) * 4 + k] = DataUtils.toHalfFloat(v)))
      })
    }
  })
  const t = new DataTexture(data, width, height, RGBAFormat, HalfFloatType)
  t.minFilter = t.magFilter = LinearFilter
  t.generateMipmaps = false
  t.needsUpdate = true
  return { texture: dropPixels(t), width, height }
}

/** 몸짓과 위상(0~1)이 그림에서 놓인 줄(칸 가운데 기준) */
export const rowOf = (name: ClipName, phase: number) => NAMES.indexOf(name) * (FRAMES + 1) + (((phase % 1) + 1) % 1) * FRAMES + 0.5
