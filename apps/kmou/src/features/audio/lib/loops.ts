import type { Point } from '../../../shared/lib/feature'
import { createEngine, firingAt, firingOf } from './engine'
import { bufferOf, distanceTo, ease, filterOf, gainOf, loopOf, movePanner, pannerOf, type Kit } from './kit'
import { airCutoff } from './mix'
import { flagLoop } from './noise'

export type LoopName = 'bus' | 'car' | 'ship' | 'flag'
/** 앱의 시간으로 이보다 오래(초) 부르지 않으면 그 소리는 끝난 것이다. 소리 장치의 시계로 재면 화면이 느리거나 멎은 동안 부르던 소리가 끊긴다 */
const STALE = 0.6

interface Running {
  sources: AudioScheduledSourceNode[]
  /** 세기가 바뀔 때마다. dt = 지난번부터 흐른 시간 */
  drive(power: number, dt: number): void
}
interface LoopKind {
  /** 크기가 그대로인 거리와, 이보다 멀면 만들지 않는 거리(m) */
  ref: number
  reach: number
  gain: number
  /** 바탕 소리의 크기를 따르는지 */
  ambient: boolean
  build(kit: Kit, out: AudioNode): Running
}

const KINDS: Record<LoopName, LoopKind> = {
  // 디젤 버스: 폭발의 배음, 반 박자의 떨림, 박자에 맞춰 숨 쉬는 흡기 잡음, 빠르기를 따르는 바퀴 소리
  bus: {
    ref: 5,
    reach: 220,
    gain: 0.2,
    ambient: false,
    build(kit, out) {
      const { ac } = kit
      const body = filterOf(ac, 'lowpass', 620, 0.8)
      const drone = gainOf(ac, 0.5)
      body.connect(drone).connect(out)
      const parts = (
        [
          [1, 'sawtooth', 0.5],
          [0.5, 'triangle', 0.4],
          [1.503, 'sawtooth', 0.12],
        ] as const
      ).map(([ratio, type, gain]) => {
        const o = ac.createOscillator()
        o.type = type
        o.connect(gainOf(ac, gain)).connect(body)
        return { o, ratio }
      })
      const intake = filterOf(ac, 'bandpass', 700, 0.8)
      const puff = gainOf(ac, 0.3)
      const beat = gainOf(ac, 0.22)
      parts[0].o.connect(beat).connect(puff.gain)
      const air = loopOf(ac, kit.white, 1, 1.3)
      air.connect(intake).connect(puff).connect(out)
      const tyre = gainOf(ac, 0)
      const roll = loopOf(ac, kit.white, 0.7, 2.6)
      roll
        .connect(filterOf(ac, 'bandpass', 950, 0.6))
        .connect(tyre)
        .connect(out)
      parts.forEach(({ o, ratio }) => {
        o.frequency.value = firingAt(0) * ratio
        o.start(0)
      })
      const engine = createEngine()
      return {
        sources: [...parts.map((p) => p.o), air, roll],
        drive(power, dt) {
          const { v, rpm } = engine(power, dt)
          parts.forEach(({ o, ratio }) => ease(ac, o.frequency, firingOf(rpm) * ratio, 0.09))
          const load = Math.min(1, v / 9)
          ease(ac, body.frequency, 620 + 700 * load + (power > v + 0.5 ? 260 : 0), 0.2)
          ease(ac, drone.gain, 0.42 + 0.3 * load, 0.2)
          ease(ac, intake.frequency, 650 + 700 * load, 0.2)
          ease(ac, tyre.gain, 0.9 * load * load, 0.3)
        },
      }
    },
  },
  // 승용차: 엔진은 작고, 달릴 때는 바퀴가 길을 스치는 소리가 거의 전부다. power = 빠르기(m/s)
  car: {
    ref: 4,
    reach: 110,
    gain: 0.16,
    ambient: false,
    build(kit, out) {
      const { ac } = kit
      const motor = ac.createOscillator()
      motor.type = 'sawtooth'
      motor.frequency.value = 28
      const hum = gainOf(ac, 0.14)
      motor
        .connect(filterOf(ac, 'lowpass', 260, 0.7))
        .connect(hum)
        .connect(out)
      motor.start(0)
      const roll = loopOf(ac, kit.white, 0.85, kit.rand() * 3)
      const road = filterOf(ac, 'bandpass', 900, 0.5)
      const tyre = gainOf(ac, 0)
      roll.connect(road).connect(tyre).connect(out)
      return {
        sources: [motor, roll],
        drive(power) {
          const v = Math.min(1, Math.max(0, power) / 14)
          ease(ac, motor.frequency, 28 + 42 * v, 0.4)
          ease(ac, road.frequency, 700 + 700 * v, 0.3)
          ease(ac, tyre.gain, 2.2 * v * v, 0.3)
        },
      }
    },
  },
  // 부두에 댄 배의 발전기와 환기: 낮은 두 음의 맥놀이와 바람 소리
  ship: {
    ref: 16,
    reach: 420,
    gain: 0.16,
    ambient: true,
    build(kit, out) {
      const { ac } = kit
      const tones = [
        [60, 0.4],
        [90.4, 0.22],
        [120.7, 0.14],
      ].map(([f, g]) => {
        const o = ac.createOscillator()
        o.frequency.value = f
        o.connect(gainOf(ac, g)).connect(out)
        o.start(0)
        return o
      })
      const vent = loopOf(ac, kit.white, 0.8, 0.7)
      vent
        .connect(filterOf(ac, 'bandpass', 420, 0.5))
        .connect(gainOf(ac, 0.2))
        .connect(out)
      return { sources: [...tones, vent], drive: () => {} }
    },
  },
  flag: {
    ref: 5,
    reach: 90,
    gain: 0.3,
    ambient: true,
    build(kit, out) {
      const { ac } = kit
      const cloth = loopOf(ac, bufferOf(ac, flagLoop(ac.sampleRate, 5.3, kit.rand)), 1, kit.rand() * 5)
      const g = gainOf(ac, 0)
      cloth.connect(g).connect(out)
      return {
        sources: [cloth],
        drive(power) {
          ease(ac, g.gain, power * power, 0.3)
          ease(ac, cloth.playbackRate, 0.75 + 0.5 * power, 0.3)
        },
      }
    },
  },
}
export const isLoop = (name: string): name is LoopName => name in KINDS

interface Entry {
  run: Running
  panner: PannerNode
  air: BiquadFilterNode
  level: GainNode
  /** 마지막에 부른 때(소리 장치의 시계)와, 그 뒤로 흐른 앱의 시간(초) */
  seen: number
  idle: number
}

/** 자리에서 이어지는 소리들. 부르는 동안만 나고, 부르기를 멈추거나 멀어지면 잦아든 뒤 치운다 */
export const createLoops = (kit: Kit, to: { ambience: AudioNode; effects: AudioNode }) => {
  const { ac } = kit
  const on = new Map<string, Entry>()
  const drop = (id: string, e: Entry) => {
    on.delete(id)
    ease(ac, e.level.gain, 0, 0.12)
    const end = ac.currentTime + 0.9
    e.run.sources.forEach((s) => s.stop(end))
    e.run.sources[0].onended = () => e.panner.disconnect()
  }
  return {
    set(name: LoopName, at: Point, power: number, key = 0) {
      const id = `${name}:${key}`
      const k = KINDS[name]
      const d = distanceTo(kit, at)
      let e = on.get(id)
      // 경계에서 켜졌다 꺼졌다 하지 않게 조금 더 멀어져야 치운다
      if (d > k.reach * (e ? 1.15 : 1)) return
      if (!e) {
        const level = gainOf(ac, 0)
        const air = filterOf(ac, 'lowpass', airCutoff(d), 0.5)
        const panner = pannerOf(kit, at, k.ref)
        level
          .connect(air)
          .connect(panner)
          .connect(k.ambient ? to.ambience : to.effects)
        e = { run: k.build(kit, level), panner, air, level, seen: ac.currentTime, idle: 0 }
        ease(ac, level.gain, k.gain, 0.35)
        on.set(id, e)
      }
      movePanner(kit, e.panner, at, 0.02)
      ease(ac, e.air.frequency, airCutoff(d), 0.2)
      e.run.drive(power, Math.max(0, ac.currentTime - e.seen))
      e.seen = ac.currentTime
      e.idle = 0
    },
    /** 프레임마다 부른다. dt = 앱의 시간. 부르는 쪽과 같은 시계라, 프레임이 느려지면 함께 느려진다 */
    tick(dt: number) {
      for (const [id, e] of on) if ((e.idle += dt) > STALE) drop(id, e)
    },
    names: () => [...on.keys()],
  }
}
