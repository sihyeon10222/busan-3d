import { expect, test } from 'vitest'
import { PRESETS, changedOptions, firstPreset, optionsOf, pixelRatio, readPreset, withOverrides } from './graphics'

const q = (s: string) => new URLSearchParams(s)

test('주소에 적은 단계가 기기 판단보다 앞선다', () => {
  expect(readPreset(q('quality=ultra'), { webgpu: false, touch: true })).toBe('ultra')
  expect(readPreset(q('quality=nope'), { webgpu: true, touch: false })).toBe('high')
})

test('WebGPU가 없으면 낮음, 되는 휴대폰은 중간, 컴퓨터는 높음으로 시작한다', () => {
  expect(readPreset(q(''), { webgpu: false, touch: false })).toBe('low')
  expect(readPreset(q(''), { webgpu: true, touch: true })).toBe('medium')
  expect(readPreset(q(''), { webgpu: true, touch: false })).toBe('high')
})

test('화면 배율은 기기 배율, 단계의 상한, 화소 예산 가운데 가장 작은 값이다', () => {
  expect(pixelRatio(PRESETS.low, 390, 844, 3)).toBe(1.5)
  expect(pixelRatio(PRESETS.high, 3840, 2160, 2)).toBeCloseTo(Math.sqrt(3.7e6 / (3840 * 2160)))
  expect(pixelRatio(PRESETS.ultra, 1512, 860, 1)).toBe(1)
})

test('저장한 단계는 기기 판단보다 앞서고 주소의 값보다는 뒤다', () => {
  expect(readPreset(q(''), { webgpu: true, touch: false }, 'low')).toBe('low')
  expect(readPreset(q('quality=ultra'), { webgpu: true, touch: false }, 'low')).toBe('ultra')
  expect(readPreset(q(''), { webgpu: true, touch: true }, 'auto')).toBe('medium')
})

test('세부 항목은 저장한 값 위에 주소의 값이 덮인다', () => {
  const g = withOverrides(PRESETS.high, q('ssr=0'), { ssr: true, ao: false })
  expect(optionsOf(g)).toMatchObject({ ssr: false, ao: false, bloom: true })
})

test('단계를 바꿔 적용하면 그 단계의 기본값이 돈다', () => {
  // 높음에서 아무것도 건드리지 않고 낮음을 골라 적용한다: 저장되는 세부 항목이 없어야 낮음이 낮음으로 돈다
  const shown = optionsOf(PRESETS.low)
  const saved = changedOptions(optionsOf(PRESETS.low), shown)
  expect(saved).toEqual({})
  expect(optionsOf(withOverrides(PRESETS.low, q(''), saved))).toMatchObject({ ssr: false, ao: false, aa: false })
  // 중간에서 최고로: 반사가 켜진다
  expect(optionsOf(withOverrides(PRESETS.ultra, q(''), changedOptions(optionsOf(PRESETS.ultra), optionsOf(PRESETS.ultra)))).ssr).toBe(true)
})

test('손으로 바꾼 항목만 저장되고 다시 열어도 남는다', () => {
  const saved = changedOptions(optionsOf(PRESETS.high), { ...optionsOf(PRESETS.high), ssr: false })
  expect(saved).toEqual({ ssr: false })
  expect(optionsOf(withOverrides(PRESETS.high, q(''), saved))).toMatchObject({ ssr: false, ao: true })
})

test('고르지 않은 사람의 컴퓨터는 최고, 휴대폰은 높음으로 열고, WebGPU가 없으면 자동에 맡긴다', () => {
  expect(firstPreset({ webgpu: true, touch: false })).toBe('ultra')
  expect(firstPreset({ webgpu: true, touch: true })).toBe('high')
  expect(firstPreset({ webgpu: false, touch: false })).toBe('auto')
})
