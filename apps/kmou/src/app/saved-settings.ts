import type { Volumes } from '../shared/lib/feature'
import type { Preset } from './graphics'

/** 보는 사람이 고른 그래픽 설정. 브라우저에 남겨 다음에도 쓴다 */
export interface SavedGraphics {
  /** auto면 기기를 보고 고른다 */
  preset: Preset | 'auto'
  /** 세부 항목(ssr, ao, bloom, aa, gi). 적힌 것만 단계의 기본값을 덮는다 */
  options: Record<string, boolean>
}

const KEY = 'kmou.graphics'
/** '자동'일 때 이 기기가 감당한 가장 높은 단계 */
const AUTO = 'kmou.auto'
/** 고르지 않은 사람의 기본 단계를 이 기기가 버티지 못했을 때, 그 아래의 단계 */
const FIRST = 'kmou.first'
/** 지도가 화면에 떠 있는 동안만 적혀 있는 단계 */
const OPEN = 'kmou.open'
const SOUND = 'kmou.sound'
const VOLUME = 'kmou.volume'
const POSE = 'kmou.pose'
const LOST = 'kmou.lost'
/** 이 시간(ms) 안에 그래픽 장치를 또 잃으면 다시 열어도 소용이 없다 */
const LOST_AGAIN = 60_000

const asPreset = (v: string | null): Preset | null => (v === 'low' || v === 'medium' || v === 'high' || v === 'ultra' ? v : null)

/** 고른 적이 없으면 null */
export const readGraphics = (): SavedGraphics | null => {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as SavedGraphics | null
    if (v && typeof v.preset === 'string' && typeof v.options === 'object') return v
  } catch {
    // 저장소를 못 쓰는 창(사생활 보호 모드 등)에서는 기본값으로 연다
  }
  return null
}

export const saveGraphics = (v: SavedGraphics) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(v))
  } catch {
    // 못 쓰면 이번 한 번만 적용된다
  }
}

export const readCeiling = (): Preset | null => {
  try {
    return asPreset(localStorage.getItem(AUTO))
  } catch {
    return null
  }
}

/** null이면 지운다(보는 사람이 설정을 새로 고르면 다시 재 본다) */
export const saveCeiling = (p: Preset | null) => {
  try {
    if (p) localStorage.setItem(AUTO, p)
    else localStorage.removeItem(AUTO)
    return true
  } catch {
    return false
  }
}

export const readFirst = (): Preset | null => {
  try {
    return asPreset(localStorage.getItem(FIRST))
  } catch {
    return null
  }
}

export const saveFirst = (p: Preset) => {
  try {
    localStorage.setItem(FIRST, p)
  } catch {
    // 못 쓰면 다음에도 처음의 단계로 연다
  }
}

/** 지도가 떠 있는지 적는다. 탭을 떠나거나 닫으면 null로 지운다 */
export const markOpen = (p: Preset | null) => {
  try {
    if (p) sessionStorage.setItem(OPEN, p)
    else sessionStorage.removeItem(OPEN)
  } catch {
    // 못 쓰면 죽은 것을 알아채지 못할 뿐이다
  }
}

/** 지난번에 지도를 보다가 탭이 죽었으면 그때의 단계. iOS는 메모리가 모자라면 알리지 않고 탭을 죽인 뒤 다시 연다. 한 번만 읽힌다 */
export const takeCrashed = (): Preset | null => {
  try {
    const v = asPreset(sessionStorage.getItem(OPEN))
    sessionStorage.removeItem(OPEN)
    return v
  } catch {
    return null
  }
}

/** 소리를 켜 둘지. 한 번 끈 사람에게 다시 들려주지 않는다 */
export const readSound = () => {
  try {
    return localStorage.getItem(SOUND) !== '0'
  } catch {
    return true
  }
}

export const saveSound = (on: boolean) => {
  try {
    localStorage.setItem(SOUND, on ? '1' : '0')
  } catch {
    // 못 쓰면 이번 한 번만 적용된다
  }
}

export const VOLUMES: Volumes = { master: 0.8, ambience: 0.8, effects: 0.8 }

/** 저장된 글에서 소리 크기를 읽는다. 없거나 깨진 칸은 기본값, 벗어난 값은 0~1로 자른다 */
export const parseVolumes = (raw: string | null): Volumes => {
  const out = { ...VOLUMES }
  try {
    const v = JSON.parse(raw ?? 'null') as Partial<Volumes> | null
    for (const k of Object.keys(out) as (keyof Volumes)[]) {
      const n = v?.[k]
      if (typeof n === 'number' && Number.isFinite(n)) out[k] = Math.min(1, Math.max(0, n))
    }
  } catch {
    // 깨진 글이면 기본값으로 연다
  }
  return out
}

export const readVolumes = () => {
  try {
    return parseVolumes(localStorage.getItem(VOLUME))
  } catch {
    return { ...VOLUMES }
  }
}

export const saveVolumes = (v: Volumes) => {
  try {
    localStorage.setItem(VOLUME, JSON.stringify(v))
  } catch {
    // 못 쓰면 이번 한 번만 적용된다
  }
}

/** 설정을 바꿔 다시 열 때 보던 자리를 잇는다. 한 번 읽으면 지운다 */
export interface SavedPose {
  position: number[]
  quaternion: number[]
  time: string
  walking: boolean
}

export const savePose = (p: SavedPose) => {
  try {
    sessionStorage.setItem(POSE, JSON.stringify(p))
  } catch {
    // 못 쓰면 처음 자리에서 다시 연다
  }
}

export const takePose = (): SavedPose | null => {
  try {
    const v = sessionStorage.getItem(POSE)
    sessionStorage.removeItem(POSE)
    return v ? (JSON.parse(v) as SavedPose) : null
  } catch {
    return null
  }
}

/** 그래픽 장치를 잃었다고 적어 둔다. 바로 앞에도 잃었으면 true(다시 열기를 되풀이하지 않는다) */
export const lostAgain = (now = Date.now()) => {
  try {
    const last = Number(sessionStorage.getItem(LOST) ?? 0)
    sessionStorage.setItem(LOST, String(now))
    return now - last < LOST_AGAIN
  } catch {
    return true
  }
}
