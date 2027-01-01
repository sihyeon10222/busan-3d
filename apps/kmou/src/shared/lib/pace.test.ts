import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Pace } from './pace'

/** 프레임을 손으로 넘긴다. now는 performance.now()가 주는 시각(ms) */
let now = 0
let waiting: ((t: number) => void)[] = []
const frame = async () => {
  now += 16
  const run = waiting
  waiting = []
  for (const f of run) f(now)
  for (let i = 0; i < 10; i++) await Promise.resolve()
}

beforeEach(() => {
  now = 0
  waiting = []
  vi.spyOn(performance, 'now').mockImplementation(() => now)
  vi.stubGlobal('requestAnimationFrame', (f: (t: number) => void) => waiting.push(f))
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('Pace', () => {
  it('몫을 다 쓰기 전에는 쉬지 않고, 쉬고 나면 다시 일한다', async () => {
    const pace = new Pace(5)
    now += 4
    expect(pace.spent).toBe(false)
    now += 2
    expect(pace.spent).toBe(true)
    void pace.rest()
    await frame()
    expect(pace.spent).toBe(false)
  })

  it('여러 일이 한 몫을 나눠 쓰면 한 프레임에 몫만큼만 일한다', async () => {
    const pace = new Pace(5)
    const log: string[] = []
    const work = async (name: string) => {
      for (let i = 0; i < 3; i++) {
        await pace.rest()
        log.push(name)
        now += 6
      }
    }
    void work('가')
    void work('나')
    const seen: number[] = []
    for (let i = 0; i < 6; i++) {
      const before = log.length
      await frame()
      seen.push(log.length - before)
    }
    expect(seen).toEqual([1, 1, 1, 1, 1, 1])
    expect(log.filter((n) => n === '나')).toHaveLength(3)
  })
})
