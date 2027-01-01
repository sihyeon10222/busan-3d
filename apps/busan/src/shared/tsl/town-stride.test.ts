import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { BAKED, STRIDE, strideAt } from './town-stride'

const script = readFileSync('../scripts/web/bake_tops.py', 'utf8')

describe('비친 건물을 찾는 걸음', () => {
  const gap = (i: number) => strideAt(i) - (i ? strideAt(i - 1) : 0)

  it('끝 걸음까지 한 걸음에 살피는 폭이 걸음보다 넓어 건물을 건너뛰지 않는다', () => {
    for (let i = 0; i < STRIDE.steps; i++) {
      const radius = strideAt(i) < STRIDE.near ? BAKED.wide[0] : BAKED.wide[1]
      expect(gap(i)).toBeLessThanOrEqual(radius * 2)
    }
  })

  it('마지막 걸음이 그림의 여백을 넘어 먼 지평선으로 이어진다', () => {
    expect(strideAt(STRIDE.steps - 1)).toBeGreaterThan(280)
  })
})

describe('높이 그림의 약속', () => {
  it('굽는 스크립트와 셰이더가 같은 값을 쓴다', () => {
    const line = script.match(/SIZE, PAD, TALL, FAR = (\d+), \d+, (\d+)\., (\.\d+)/)!
    expect([+line[1], +line[2], +line[3]]).toEqual([BAKED.size, BAKED.tall, BAKED.far])
    const wide = script.match(/WIDE = \((\d+)\., (\d+)\.\)/)!
    expect([+wide[1], +wide[2]]).toEqual([...BAKED.wide])
  })
})
