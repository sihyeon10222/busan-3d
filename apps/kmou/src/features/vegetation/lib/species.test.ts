import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { BARK_COLORS, speciesOf } from './species'
import { FAR_KINDS, IN_WOODS, NO_SHRUB } from './tree-block'

const read = (f: string) => readFileSync(new URL(`../../../../scripts/${f}`, import.meta.url), 'utf8')

test('만드는 쪽의 원형마다 색이 있고, 번호가 색의 넷째 값에 들어간다', () => {
  const list = read('make_trees.py').split('PROTOS = [')[1].split('\n]')[0]
  const names = [...list.matchAll(/\("([a-z]+_[a-z])", (?:P\(|None)/g)].map((m) => m[1])
  expect(names.length).toBeGreaterThan(20)
  expect(names.length).toBeLessThan(IN_WOODS)
  for (const n of names)
    expect(
      speciesOf(n)
        .leaf.flat()
        .every((v) => v > 0 && v < 0.5),
    ).toBe(true)
  expect(BARK_COLORS.length).toBe(4)
})

test('표시와 먼 단계의 차례가 나무를 심는 쪽과 같다', () => {
  const py = read('build_trees.py')
  expect(/^WOODS, NOSHRUB = (\d+), (\d+)/m.exec(py)?.slice(1).map(Number)).toEqual([IN_WOODS, NO_SHRUB])
  expect(JSON.parse(/^FAR = (\[.*\])/m.exec(py)![1])).toEqual(FAR_KINDS)
})
