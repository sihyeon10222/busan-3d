import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { cleanBuildings, cleanPoints } from './public-names.mjs'

const read = (p) => JSON.parse(readFileSync(new URL(`../../campus/${p}`, import.meta.url), 'utf8'))

describe('누구나 받는 자료의 이름', () => {
  it('대조표의 시설과 대학 건물의 이름만 남긴다', () => {
    const buildings = [
      { id: 'a', name: '대학본부', use: 'university' },
      { id: 'b', name: '어느 소아과', use: 'commercial' },
      { id: 'c', name: '국립해양박물관', use: 'public' },
      { id: 'd', name: '새로 생긴 가게', use: 'public' },
    ]
    const out = cleanBuildings({ buildings }, [{ osm: ['c'] }, { osm: null }]).buildings
    expect(out.map((b) => b.name)).toEqual(['대학본부', null, '국립해양박물관', null])
  })

  it('정류장 이름은 빼고 등대 이름은 남긴다', () => {
    const out = cleanPoints({ bus_stops: [{ id: 1, name: '(주)회사' }], seamarks: [{ id: 2, name: 'Jodo' }] })
    expect(out).toEqual({ bus_stops: [{ id: 1, name: null }], seamarks: [{ id: 2, name: 'Jodo' }] })
  })

  it('지금 자료에서 개인 상호가 나가지 않는다', () => {
    const text = JSON.stringify([cleanBuildings(read('osm/buildings.json'), read('inventory.json').facilities), cleanPoints(read('osm/points.json'))])
    expect(text).not.toMatch(/소아과|블루핸즈|세명빌딩|\(주\)|아파트|교회|금고|피아크|한나타워/)
    expect(text).toMatch(/대학본부/)
    expect(text).toMatch(/영도구청/)
  })
})
