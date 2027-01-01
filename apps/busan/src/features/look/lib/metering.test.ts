import { describe, expect, it } from 'vitest'
import { METER_HIGH, METER_LOW, METER_SLACK, WHITE_LEVEL, brightLog, highlightStops, meanLog, meterStops, skyLimited } from './metering'

const encode = (y: number) => Math.round((Math.log2(Math.min(METER_HIGH, Math.max(METER_LOW, y)) / METER_LOW) / Math.log2(METER_HIGH / METER_LOW)) * 255)

describe('밝기 재기', () => {
  it('8비트 로그 휘도의 평균이 로그 평균으로 돌아온다', () => {
    const px = [0.5, 0.5, 2, 2].flatMap((y) => [encode(y), 0, 0, 255])
    expect(meanLog(px)).toBeCloseTo(0, 1)
  })

  it('기준 가까이에서는 그대로 두고, 어두우면 열고, 밝으면 닫는다', () => {
    const range = [-0.5, 2.5] as const
    expect(meterStops(-2, -2, 0.8, range)).toBe(0)
    expect(meterStops(-2.3, -2, 0.8, range)).toBe(0)
    expect(meterStops(-4, -2, 0.8, range)).toBeCloseTo((2 - METER_SLACK) * 0.8)
    expect(meterStops(-1.1, -2, 0.8, range)).toBeCloseTo(-(0.9 - METER_SLACK) * 0.8)
  })

  it('밝은 쪽은 가장 밝은 칸들만의 평균이다', () => {
    const px = [0.01, 0.01, 0.01, 0.01, 0.01, 0.01, 0.01, 1, 1, 1].flatMap((y) => [encode(y), 0, 0, 255])
    expect(brightLog(px, 0.3)).toBeCloseTo(0, 1)
    expect(brightLog(px, 1)).toBeCloseTo(meanLog(px), 5)
  })

  it('밝은 쪽이 흰색을 넘는 만큼만 닫고 한도를 지킨다', () => {
    const white = Math.log2(WHITE_LEVEL)
    expect(highlightStops(white - 1, 0, 0.8, 1)).toBeCloseTo(0)
    expect(highlightStops(white + 0.5, 0, 0.8, 1)).toBeCloseTo(-0.4)
    expect(highlightStops(white + 0.5, -0.5, 0.8, 1)).toBeCloseTo(0)
    expect(highlightStops(white + 4, 0, 0.8, 1)).toBe(-1)
  })

  it('범위를 넘지 않는다', () => {
    const range = [-0.5, 2.5] as const
    expect(meterStops(-12, -2, 0.8, range)).toBe(2.5)
    expect(meterStops(4, -2, 0.8, range)).toBe(-0.5)
  })
})

describe('skyLimited', () => {
  it('밝은 하늘이 넓으면 덜 열고, 그래도 조금은 연다', () => {
    expect(skyLimited(1.5, -2, 0)).toBeCloseTo(Math.log2(0.45) + 2, 6)
    expect(skyLimited(1.5, 1, 0)).toBeCloseTo(0.3, 6)
  })

  it('시간대가 준 값만큼은 하늘이 밝아도 연다', () => {
    expect(skyLimited(1.5, 1, 0, 0.4)).toBeCloseTo(0.4, 6)
    expect(skyLimited(0.2, 1, 0, 0.4)).toBeCloseTo(0.2, 6)
  })

  it('하늘이 거의 보이지 않는 골목은 그대로 연다', () => {
    expect(skyLimited(2.4, -5, -0.4)).toBe(2.4)
  })

  it('닫는 쪽은 건드리지 않는다', () => {
    expect(skyLimited(-0.5, 2, 0)).toBe(-0.5)
  })
})
