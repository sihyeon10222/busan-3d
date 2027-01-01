/** 보는 사람이 고르는 조작. 설정 창에서 바꾸면 바로 적용된다 */
export interface ControlPrefs {
  /** 누른 뒤 마우스만 움직여 둘러보는 때: 늘, 걸을 때만, 쓰지 않음 */
  look: 'always' | 'walk' | 'off'
  /** 걷는 속도(m/s) */
  walk: number
  /** 나는 속도의 배율 */
  fly: number
  /** Shift를 눌렀을 때의 배율 */
  sprint: number
  /** 마우스 감도의 배율 */
  sensitivity: number
  /** 마우스를 밀면 아래를 본다 */
  invert: boolean
}

export const CONTROL_DEFAULTS: ControlPrefs = { look: 'always', walk: 5, fly: 1.5, sprint: 4, sensitivity: 1, invert: false }

/** 손잡이의 끝과 한 칸 */
export const CONTROL_RANGES = {
  walk: { min: 1, max: 15, step: 1 },
  fly: { min: 0.5, max: 5, step: 0.5 },
  sprint: { min: 1.5, max: 8, step: 0.5 },
  sensitivity: { min: 0.2, max: 3, step: 0.1 },
} as const

/** 저장된 글을 읽는다. 없거나 깨진 칸은 기본값, 벗어난 값은 끝으로 자른다 */
export const parseControls = (raw: string | null): ControlPrefs => {
  const out = { ...CONTROL_DEFAULTS }
  try {
    const v = JSON.parse(raw ?? 'null') as Partial<ControlPrefs> | null
    if (!v) return out
    if (v.look === 'always' || v.look === 'walk' || v.look === 'off') out.look = v.look
    if (typeof v.invert === 'boolean') out.invert = v.invert
    for (const k of Object.keys(CONTROL_RANGES) as (keyof typeof CONTROL_RANGES)[]) {
      const n = v[k]
      if (typeof n === 'number' && Number.isFinite(n)) out[k] = Math.min(CONTROL_RANGES[k].max, Math.max(CONTROL_RANGES[k].min, n))
    }
  } catch {
    // 깨진 글이면 기본값으로 연다
  }
  return out
}

/** 해양대와 부산이 한 주소에 있어 같은 이름을 쓰면 설정도 함께 쓴다 */
const KEY = 'busan3d:controls'

export const readControls = () => {
  try {
    return parseControls(localStorage.getItem(KEY))
  } catch {
    return { ...CONTROL_DEFAULTS }
  }
}

export const saveControls = (p: ControlPrefs) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(p))
  } catch {
    // 저장소를 못 쓰면 이번 한 번만 적용된다
  }
}
