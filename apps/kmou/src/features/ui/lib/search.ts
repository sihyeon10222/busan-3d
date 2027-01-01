/** 찾을 수 있는 곳 하나(campus/cells.json의 places) */
export interface Place {
  id: string
  name: string
  aliases: string[]
  kind: string
  zone: string
  /** three 좌표의 자리와 지붕 높이 */
  x: number
  z: number
  top: number
  interior: boolean
}

const INITIALS = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ'

/** 한글 음절의 첫소리만 모은다. 한글이 아닌 글자는 그대로 둔다. "도서관" -> "ㄷㅅㄱ" */
export const initials = (s: string) =>
  [...s]
    .map((c) => {
      const k = c.charCodeAt(0) - 0xac00
      return k >= 0 && k < 11172 ? INITIALS[Math.floor(k / 588)] : c
    })
    .join('')

const plain = (s: string) => s.toLowerCase().replace(/\s+/g, '')
const onlyInitials = (s: string) => [...s].every((c) => INITIALS.includes(c))

/**
 * 이름, 별칭, 번호에서 찾는다. 첫소리만 적으면 첫소리로 찾는다("ㄷㅅㄱ" -> 도서관).
 * 차례: 번호가 맞는 것, 이름이 그 글자로 시작하는 것, 이름에 들어 있는 것, 별칭에 있는 것.
 */
export const searchPlaces = (places: Place[], query: string, limit = 8): Place[] => {
  const q = plain(query)
  if (!q) return []
  const byInitial = onlyInitials(q)
  const score = (p: Place) => {
    if (plain(p.id) === q) return 0
    const names = [p.name, ...p.aliases].map(plain)
    const keys = byInitial ? names.map(initials) : names
    if (keys[0].startsWith(q)) return 1
    if (keys[0].includes(q)) return 2
    if (keys.slice(1).some((k) => k.includes(q))) return 3
    return plain(p.id).startsWith(q) ? 4 : -1
  }
  return places
    .map((p) => ({ p, s: score(p) }))
    .filter((r) => r.s >= 0)
    .sort((a, b) => a.s - b.s || a.p.id.localeCompare(b.p.id, 'ko', { numeric: true }))
    .slice(0, limit)
    .map((r) => r.p)
}
