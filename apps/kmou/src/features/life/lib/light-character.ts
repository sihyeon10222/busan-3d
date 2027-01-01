/** 등대 하나의 등질(campus/osm/tags.json). 항로표지 목록의 약호 그대로다: Fl = 섬광(어두운 때가 길다), Iso = 등명암 */
export interface Character {
  character: string
  /** 한 주기에 번쩍이는 수 */
  group: number
  /** 주기(초) */
  period: number
}

/** 섬광 하나가 켜져 있는 시간과, 한 무리 안에서 다음 섬광까지의 시간(초) */
const FLASH = 0.6
const BETWEEN = 1.7
/** 등이 켜지고 꺼지는 데 걸리는 시간(초). 0이면 화면에서 딱딱하게 깜박인다 */
const RAMP = 0.09

/** t초에 등이 켜진 정도(0~1) */
export const lit = ({ character, group, period }: Character, t: number) => {
  const now = ((t % period) + period) % period
  const pulse = (from: number, long: number) => Math.min(1, Math.max(0, Math.min((now - from) / RAMP, (from + long - now) / RAMP)))
  if (character === 'Iso') return pulse(0, period / 2)
  let most = 0
  for (let i = 0; i < group; i++) most = Math.max(most, pulse(i * BETWEEN, FLASH))
  return most
}
