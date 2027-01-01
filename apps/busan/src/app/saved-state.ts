import { Vector3 } from 'three/webgpu'
import type { TimeKey } from '../features/look'
import type { Pose } from '../features/tour'
import type { QualityMode } from '../features/ui'

const QUALITY = 'busan3d:quality'
const RESUME = 'busan3d:resume'
const SEEN = 'busan3d:seen'
const MODES: QualityMode[] = ['auto', 'high', 'medium', 'low']

/** 저장소를 막아 둔 브라우저에서는 기억하지 않을 뿐 그대로 돈다. */
const attempt = <T>(f: () => T, otherwise: T) => {
  try {
    return f()
  } catch {
    return otherwise
  }
}

export const readQuality = (params: URLSearchParams): QualityMode | null => {
  const v = (params.get('quality') ?? attempt(() => localStorage.getItem(QUALITY), null)) as QualityMode | null
  return v && MODES.includes(v) ? v : null
}

export const saveQuality = (m: QualityMode) => attempt(() => localStorage.setItem(QUALITY, m), undefined)

/** 처음 온 것이면 true. 부른 뒤로는 false다. */
export const firstVisit = () =>
  attempt(() => {
    const first = !localStorage.getItem(SEEN)
    localStorage.setItem(SEEN, '1')
    return first
  }, false)

interface Resume {
  position: number[]
  yaw: number
  pitch: number
  hfov: number
  time: TimeKey
}

/** 그래픽 장치가 멈췄을 때 보던 자리를 적어 두고, 다시 연 뒤 한 번만 읽는다. */
export const saveResume = (p: Pose, time: TimeKey) =>
  attempt(
    () => sessionStorage.setItem(RESUME, JSON.stringify({ position: p.position.toArray(), yaw: p.yaw, pitch: p.pitch, hfov: p.hfov, time } satisfies Resume)),
    undefined,
  )

export const takeResume = (): { pose: Pose; time: TimeKey } | null =>
  attempt(() => {
    const s = sessionStorage.getItem(RESUME)
    sessionStorage.removeItem(RESUME)
    if (!s) return null
    const r = JSON.parse(s) as Resume
    return { pose: { position: new Vector3(...(r.position as [number, number, number])), yaw: r.yaw, pitch: r.pitch, roll: 0, hfov: r.hfov }, time: r.time }
  }, null)

const TIER_CAP = 'busan3d:tier-cap'
/** 하한을 따르는 기간(ms). 화면을 뽑았다 꽂는 것처럼 메모리와 상관없는 손실도 있어 한 달 뒤에는 다시 시도한다 */
const CAP_AGE = 30 * 86400e3

/** 장치를 잃은 기기에서는 다음부터 그 아래 단계로 연다. 기기가 바뀌면 따르지 않도록 장치 이름을 함께 적는다. */
export const saveTierCap = (tier: number, gpu: string) =>
  attempt(() => localStorage.setItem(TIER_CAP, JSON.stringify({ tier, gpu, at: Date.now() })), undefined)

export const readTierCap = (): { tier: number; gpu: string } | null =>
  attempt(() => {
    const v = JSON.parse(localStorage.getItem(TIER_CAP) ?? 'null') as { tier?: unknown; gpu?: unknown; at?: unknown } | null
    if (!v || typeof v.tier !== 'number' || typeof v.gpu !== 'string' || typeof v.at !== 'number') return null
    return Date.now() - v.at < CAP_AGE ? { tier: v.tier, gpu: v.gpu } : null
  }, null)
