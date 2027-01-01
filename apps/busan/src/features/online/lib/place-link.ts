/** 남에게 건네는 자리: 눈의 위치(m), 보는 쪽(라디안), 걷는 중인지 */
export interface Place {
  x: number
  y: number
  z: number
  yaw: number
  pitch: number
  walking: boolean
}

/** 이보다 먼 좌표는 지도 밖이라 받지 않는다 */
const FAR = 16000
const HIGH = 6000

/** 쉼표로 이은 좌표. 걷는 중이면 끝에 w가 붙는다 */
export const formatPlace = (p: Place) =>
  [p.x.toFixed(1), p.y.toFixed(1), p.z.toFixed(1), p.yaw.toFixed(2), p.pitch.toFixed(2), ...(p.walking ? ['w'] : [])].join(',')

export const linkTo = (p: Place, here: string) => {
  const u = new URL(here)
  // 시험용 값까지 건네지 않는다
  u.search = ''
  u.hash = ''
  return `${u.href}?at=${formatPlace(p)}`
}

/** 링크나 좌표를 읽는다. 방향 없이 "x, y, z"만 적어도 된다. 읽을 수 없으면 null */
export const parsePlace = (raw: string): Place | null => {
  let s = raw.trim()
  const at = /[?&]at=([^&#\s]+)/.exec(s)
  if (at) {
    try {
      s = decodeURIComponent(at[1])
    } catch {
      return null
    }
  }
  const parts = s.split(/[\s,]+/).filter(Boolean)
  const walking = parts.at(-1) === 'w'
  if (walking) parts.pop()
  if (parts.length < 3 || parts.length > 5) return null
  const n = parts.map(Number)
  if (!n.every(Number.isFinite)) return null
  const [x, y, z, yaw = 0, pitch = 0] = n
  if (Math.abs(x) > FAR || Math.abs(z) > FAR || y < -100 || y > HIGH) return null
  return { x, y, z, yaw, pitch: Math.max(-1.5, Math.min(1.5, pitch)), walking }
}
