import { describe, expect, it } from 'vitest'
import type { DeviceProbe } from '../features/engine'
import { BENCH_LIMIT, TIERS, lowerTier, parseTier, pickTier, resolveTier, type Tier } from './device-tier'

const desktop: DeviceProbe = {
  webgpu: true,
  software: false,
  gpu: 'apple metal-3',
  arrayLayers: 2048,
  textureSize: 8192,
  blocks: 'bc1',
  clipControl: true,
  touch: false,
  shortSide: 982,
  memory: 16,
  cores: 14,
  benchMs: null,
}
const phone: DeviceProbe = { ...desktop, gpu: 'qualcomm adreno', touch: true, shortSide: 412, memory: 8, cores: 8 }

describe('기기 단계 고르기', () => {
  it('메모리가 넉넉한 데스크톱은 가장 높은 단계다', () => {
    expect(pickTier(desktop)).toBe(0)
  })

  it('램 8GB 노트북은 한 단계 아래다', () => {
    expect(pickTier({ ...desktop, memory: 8 })).toBe(1)
  })

  it('휴대폰은 램 8GB면 2단계, 4GB면 3단계다', () => {
    expect(pickTier(phone)).toBe(2)
    expect(pickTier({ ...phone, memory: 4 })).toBe(3)
  })

  it('메모리를 알려 주지 않는 터치 기기(Safari)는 한 단계 낮게 시작한다', () => {
    expect(pickTier({ ...phone, memory: null, shortSide: 390 })).toBe(3)
    expect(pickTier({ ...phone, memory: null, shortSide: 834 })).toBe(2)
  })

  it('창이 좁아도 터치가 아니면 휴대폰으로 보지 않는다', () => {
    expect(pickTier({ ...desktop, shortSide: 400 })).toBe(0)
  })

  it('WebGL2로만 열리면 휴대폰 단계로 내린다', () => {
    expect(pickTier({ ...desktop, webgpu: false })).toBe(2)
    expect(pickTier({ ...phone, webgpu: false })).toBe(3)
  })

  it('소프트웨어 렌더러와 그림 한 변 4096 기기는 가장 낮은 단계다', () => {
    expect(pickTier({ ...desktop, software: true })).toBe(3)
    expect(pickTier({ ...desktop, textureSize: 4096 })).toBe(3)
  })

  it('배열 그림 층이 기본 한도(256)뿐이면 한 단계 내린다', () => {
    expect(pickTier({ ...desktop, arrayLayers: 256 })).toBe(1)
    expect(pickTier({ ...phone, arrayLayers: 256 })).toBe(3)
  })

  it('실측이 느리면 내리고, 빠르다고 올리지는 않는다', () => {
    expect(pickTier({ ...desktop, benchMs: BENCH_LIMIT[0] + 1 })).toBe(1)
    expect(pickTier({ ...desktop, benchMs: BENCH_LIMIT[1] + 1 })).toBe(2)
    expect(pickTier({ ...desktop, benchMs: BENCH_LIMIT[2] + 1 })).toBe(3)
    expect(pickTier({ ...phone, benchMs: 0.1 })).toBe(2)
    expect(pickTier({ ...phone, memory: 4, benchMs: 0.1 })).toBe(3)
  })

  it('실측의 문턱은 단계가 낮을수록 너그럽다', () => {
    expect(BENCH_LIMIT[0]).toBeLessThan(BENCH_LIMIT[1])
    expect(BENCH_LIMIT[1]).toBeLessThan(BENCH_LIMIT[2])
  })
})

describe('이번에 쓸 단계', () => {
  it('주소의 값이 모든 것을 이긴다', () => {
    expect(resolveTier(phone, 0, { tier: 3, gpu: phone.gpu })).toBe(0)
  })

  it('장치를 잃어 적어 둔 하한은 같은 기기에서만 따른다', () => {
    expect(resolveTier(desktop, null, { tier: 1, gpu: desktop.gpu })).toBe(1)
    expect(resolveTier(desktop, null, { tier: 1, gpu: 'nvidia' })).toBe(0)
    expect(resolveTier(phone, null, { tier: 1, gpu: phone.gpu })).toBe(2)
  })

  it('주소의 값은 0~3만 받는다', () => {
    expect(parseTier('2')).toBe(2)
    expect(parseTier('4')).toBeNull()
    expect(parseTier('')).toBeNull()
    expect(parseTier(null)).toBeNull()
  })

  it('가장 낮은 단계에서는 더 내려가지 않는다', () => {
    expect(lowerTier(0)).toBe(1)
    expect(lowerTier(3)).toBe(3)
  })
})

describe('단계 표', () => {
  const tiers = [0, 1, 2, 3] as Tier[]

  it('단계가 낮을수록 화소와 거리, 그림이 줄어든다', () => {
    for (const t of [1, 2, 3] as Tier[]) {
      const a = TIERS[(t - 1) as Tier]
      const b = TIERS[t]
      expect(b.levels[b.start].pixels).toBeLessThan(a.levels[a.start].pixels)
      expect(b.levels[b.start].distance).toBeLessThan(a.levels[a.start].distance)
      expect(b.device.ground.nearSize * b.device.ground.nearLayers).toBeLessThanOrEqual(a.device.ground.nearSize * a.device.ground.nearLayers)
      expect(b.device.shadow.cascades).toBeLessThanOrEqual(a.device.shadow.cascades)
    }
  })

  it('사다리는 아래로 갈수록 가볍고, 자동은 그림자를 끄고 켜는 칸을 건너지 않는다', () => {
    for (const t of tiers) {
      const { levels, auto, start, still } = TIERS[t]
      for (let i = 1; i < levels.length; i++) {
        expect(levels[i].pixels).toBeLessThanOrEqual(levels[i - 1].pixels)
        expect(levels[i].distance).toBeLessThan(levels[i - 1].distance)
      }
      expect(new Set(levels.slice(0, auto).map((l) => `${l.shadows}${l.ao}${l.bloom}`)).size).toBe(1)
      expect(start).toBeLessThan(auto)
      expect(still).toBeLessThan(levels.length)
    }
  })

  it('그림자를 만들지 않는 단계는 어느 칸에서도 그림자를 켜지 않는다', () => {
    for (const t of tiers) if (!TIERS[t].device.shadow.cascades) expect(TIERS[t].levels.some((l) => l.shadows)).toBe(false)
  })
})
