import { expect, test } from 'vitest'
import { initials, searchPlaces, type Place } from './search'

const place = (id: string, name: string, aliases: string[] = []): Place => ({
  id,
  name,
  aliases,
  kind: 'lecture',
  zone: 'campus',
  x: 0,
  z: 0,
  top: 0,
  interior: true,
})
const places = [
  place('B1', '공학1관', ['공대1호관']),
  place('A1', '공학2관', ['공대2호관']),
  place('B3', '도서관', ['중앙도서관']),
  place('C1', '해사대학관', ['해사대']),
  place('B2', '어울림관'),
]
const ids = (q: string) => searchPlaces(places, q).map((p) => p.id)

test('첫소리만 모은다', () => {
  expect(initials('도서관')).toBe('ㄷㅅㄱ')
  expect(initials('공학1관 B')).toBe('ㄱㅎ1ㄱ B')
})

test('이름의 일부로 찾고, 그 글자로 시작하는 이름이 먼저 나온다', () => {
  expect(ids('공학')).toEqual(['A1', 'B1'])
  expect(ids('대학')).toEqual(['C1'])
})

test('번호와 별칭, 첫소리로도 찾는다', () => {
  expect(ids('b1')).toEqual(['B1'])
  expect(ids('공대1')).toEqual(['B1'])
  expect(ids('ㄷㅅㄱ')).toEqual(['B3'])
  expect(ids('ㅇㅇㄹ')).toEqual(['B2'])
})

test('빈 말과 없는 말은 아무것도 돌려주지 않는다', () => {
  expect(ids('  ')).toEqual([])
  expect(ids('식물원')).toEqual([])
})
