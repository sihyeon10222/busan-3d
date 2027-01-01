import { describe, expect, it } from 'vitest'
import { BLOOM, FRAME_WEIGHT, MOVER, TONE, bloomGlare, bloomThreshold, moverWeight, nextFrameWeight, relit, stillness, toneGain } from './post-values'

describe('bloomThreshold', () => {
  it('낮에는 높고 밤에는 낮다', () => {
    expect(bloomThreshold(0)).toBe(BLOOM.day)
    expect(bloomThreshold(1)).toBe(BLOOM.night)
    expect(bloomThreshold(0.5)).toBeCloseTo((BLOOM.day + BLOOM.night) / 2)
    expect(bloomThreshold(3)).toBe(BLOOM.night)
  })
})

describe('bloomGlare', () => {
  it('상한은 늘 문턱보다 위에 있다', () => {
    for (const night of [0, 0.3, 0.7, 1]) expect(bloomGlare(night)).toBeGreaterThan(bloomThreshold(night))
  })
})

describe('nextFrameWeight', () => {
  it('움직이면 바로 오르고 멈추면 서서히 내려가 바닥에서 멈춘다', () => {
    let w = nextFrameWeight(FRAME_WEIGHT.still, true)
    expect(w).toBe(FRAME_WEIGHT.moving)
    expect(nextFrameWeight(w, false)).toBeLessThan(w)
    for (let i = 0; i < 60; i++) w = nextFrameWeight(w, false)
    expect(w).toBe(FRAME_WEIGHT.still)
  })

  it('빛이 바뀐 뒤 열다섯 프레임이면 천 배 밝던 옛 값이 화면에서 사라진다', () => {
    let w = FRAME_WEIGHT.still
    let old = 1000
    for (let i = 0; i < 15; i++) {
      w = nextFrameWeight(w, false, i < FRAME_WEIGHT.hold)
      old *= 1 - w
    }
    expect(old).toBeLessThan(0.05)
  })
})

describe('relit', () => {
  it('시간대를 섞는 중에만 참이다', () => {
    expect(relit([1, 0.2], [1, 0.2])).toBe(false)
    expect(relit([1.0005, 0.2], [1, 0.2])).toBe(false)
    expect(relit([0.95, 0.2], [1, 0.2])).toBe(true)
    // 밤에는 해가 0이다
    expect(relit([0, 0.0002], [0, 0.0002])).toBe(false)
  })
})

describe('toneGain', () => {
  it('가운데 회색 둘레는 손대지 않는다', () => {
    // 하늘 화각의 볕 든 도시(노출 뒤 0.18~0.3)와 하늘(0.45 안팎)이 이 폭 안이다. 그보다 어두운 둘레는 조금씩 열린다
    for (const around of [0.18, 0.3, 0.45]) expect(toneGain(around, 0.1)).toBeCloseTo(1, 10)
    expect(toneGain(0.13, 0.1)).toBeLessThan(1.35)
  })

  it('둘레가 어두우면 어두운 화소를 연다', () => {
    expect(toneGain(0.02, 0.02)).toBeGreaterThan(2.2)
    expect(toneGain(0.0001, 0.0001)).toBeCloseTo(2 ** TONE.openMost, 3)
  })

  it('어두운 둘레 안의 밝은 화소와 밝은 둘레 안의 어두운 화소는 거의 그대로 둔다', () => {
    expect(toneGain(0.02, 1)).toBeLessThan(1.2)
    expect(toneGain(2, 0.02)).toBeGreaterThan(0.99)
  })

  it('둘레가 밝으면 닫되 한도를 넘지 않는다', () => {
    expect(toneGain(0.9, 0.9)).toBeLessThan(1)
    expect(toneGain(50, 50)).toBeGreaterThanOrEqual(2 ** -TONE.closeMost)
  })

  it('같은 둘레에서 밝은 화소가 어두운 화소보다 어두워지지 않는다', () => {
    for (const around of [0.001, 0.01, 0.05, 0.5, 2, 20]) {
      let last = 0
      for (let own = 0.0005; own < 30; own *= 1.03) {
        const y = own * toneGain(around, own)
        expect(y).toBeGreaterThan(last)
        last = y
      }
    }
  })
})

describe('moverWeight', () => {
  const { still, moving } = FRAME_WEIGHT

  it('멈춰 서서 볼 때 움직이는 것만 많이 섞는다', () => {
    expect(moverWeight(still, 0, stillness(still))).toBe(still)
    expect(moverWeight(still, MOVER.from, stillness(still))).toBe(still)
    expect(moverWeight(still, 2, stillness(still))).toBeCloseTo(MOVER.weight)
  })

  it('카메라가 움직이는 동안에는 손대지 않는다', () => {
    expect(stillness(moving)).toBe(0)
    expect(moverWeight(moving, 20, stillness(moving))).toBe(moving)
    // 빛이 바뀌는 동안의 더 큰 몫을 낮추지도 않는다
    expect(moverWeight(FRAME_WEIGHT.relight, 20, stillness(FRAME_WEIGHT.relight))).toBe(FRAME_WEIGHT.relight)
  })
})
