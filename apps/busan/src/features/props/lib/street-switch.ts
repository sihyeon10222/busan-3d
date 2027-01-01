/** 거리의 살림을 얼마나 그릴지. 기기 단계(shared/lib/device.ts의 street)가 처음 값을 주고 주소의 street=가 덮어쓴다. */
export interface StreetOptions {
  /** 가게 앞과 문 앞의 물건을 그리는 거리의 배율. 0이면 그리지 않는다 */
  props: number
  /** 걷는 사람 가운데 남기는 몫(0~1). 0이면 없다 */
  walkers: number
  /** 전선: 2 = 모든 가닥과 인입선, 1 = 굵은 줄만, 0 = 없음 */
  wires: number
}

const KEYS = ['props', 'walkers', 'wires'] as const

/**
 * 주소의 street= 값을 읽는다. `plain`은 모두 끈 1차의 모습(전선은 굵은 줄만)이고,
 * `props:0.5,walkers:0,wires:1`처럼 항목마다 줄 수도 있다. 모르는 항목과 숫자가 아닌 값은 버린다.
 */
export const readStreetSwitch = (value: string | null, base: StreetOptions): StreetOptions => {
  if (!value) return { ...base }
  if (value === 'plain') return { props: 0, walkers: 0, wires: 1 }
  const out = { ...base }
  for (const part of value.split(',')) {
    const [k, v] = part.split(':')
    const n = Number(v)
    if (!KEYS.includes(k as (typeof KEYS)[number]) || v === undefined || v === '' || !Number.isFinite(n)) continue
    out[k as (typeof KEYS)[number]] = k === 'wires' ? Math.min(2, Math.max(0, Math.round(n))) : Math.min(k === 'props' ? 2 : 1, Math.max(0, n))
  }
  return out
}
