import { describe, expect, it } from 'vitest'
import { LAYER } from './layers'
import { CLIFF, DECAL, DECK, GLASS, GROUND, LAWN, PARK, PLAIN, SETT, SLAB, TIDE, WALL } from './vertex'

const [names, tex] = await Promise.all(
  ['zone_names', 'zone_tex'].map((f) =>
    Object.entries(import.meta.glob<string>('/../scripts/web/zone_*.py', { query: '?raw', import: 'default' })).find(([k]) => k.includes(f))![1](),
  ),
)
const python = (list: string) => [...new RegExp(`^${list} = \\[(.*?)\\]`, 'ms').exec(names)![1].matchAll(/"([^"]+)"/g)].map((m) => m[1])

describe('재질 번호표', () => {
  it('파이썬의 목록과 차례까지 같다', () => {
    for (const [list, table] of Object.entries({ PLAIN, GLASS, GROUND, DECAL, SETT, SLAB, LAWN, PARK, TIDE, CLIFF, DECK }))
      expect(
        Object.keys(table).sort((a, b) => table[a as never] - table[b as never]),
        list,
      ).toEqual(python(list))
    expect([...WALL]).toEqual(python('WALLS'))
  })

  it('재질 그림의 층 수가 같다', () => {
    const rows = /^LAYERS = \[(.*?)\]\n/ms.exec(tex)![1].match(/\("/g)!
    expect(rows.length).toBe(Object.keys(LAYER).length)
  })
})
