import { expect, test } from 'vitest'
import { VOLUMES, parseVolumes } from './saved-settings'

test('저장된 소리 크기를 읽고, 벗어난 값은 자른다', () => {
  expect(parseVolumes('{"master":0.5,"ambience":0,"effects":3}')).toEqual({ master: 0.5, ambience: 0, effects: 1 })
})

test('없거나 깨진 값은 기본값으로 채운다', () => {
  expect(parseVolumes(null)).toEqual(VOLUMES)
  expect(parseVolumes('{oops')).toEqual(VOLUMES)
  expect(parseVolumes('{"master":"loud","effects":0.2}')).toEqual({ ...VOLUMES, effects: 0.2 })
  expect(parseVolumes('3')).toEqual(VOLUMES)
})
