import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { AREA_ORIGIN, AREA_SIZE } from './world'

test('앱의 범위가 자료를 굽는 쪽(campus/area.json)과 같다', () => {
  const area = JSON.parse(readFileSync(new URL('../../../campus/area.json', import.meta.url), 'utf8')) as {
    origin_east: number
    origin_north: number
    size: number
  }
  expect({ size: AREA_SIZE, ...AREA_ORIGIN }).toEqual({ size: area.size, east: area.origin_east, north: area.origin_north })
})
