import type { Surface } from '../../../shared/lib/feature'
import type { Voice } from './kit'
import { STEPS } from './steps'

/** 방 안의 물건을 만질 때 나는 소리: 자판기와 정수기의 단추, 음료가 떨어짐, 집어 듦, 캔 따기, 물 따르기, 마시기, 블라인드, 스크린의 모터, 칠판 지우기와 쓰기 */
type HandledName = 'button' | 'drop' | 'pick' | 'openCan' | 'pour' | 'sip' | 'blind' | 'motor' | 'wipe' | 'marker'
export type EffectName = 'door' | 'doorClose' | 'lift' | 'switch' | 'sit' | 'gull' | 'horn' | 'ownHorn' | 'wave' | 'brake' | HandledName

interface Effect {
  build(v: Voice): void
  /** 크기가 그대로 들리는 거리(m) */
  ref: number
  /** 바깥에서 나는 소리(실내에서는 벽에 막힌다) */
  outside?: boolean
  /** 바탕 소리의 크기를 따르는지. 아니면 효과음의 크기를 따른다 */
  ambient?: boolean
}

export const EFFECTS: Record<EffectName, Effect> = {
  // 손잡이의 걸쇠가 풀리고 문짝이 바람을 밀며 돈다
  door: {
    ref: 1.5,
    build: (v) =>
      v
        .hiss({ freq: 2300, q: 2.5, hold: 0.025, gain: 0.16 })
        .tone({ freq: 210, to: 140, hold: 0.06, gain: 0.1 })
        .hiss({ freq: 1700, q: 3, hold: 0.02, gain: 0.1, at: 0.07 })
        .hiss({ freq: 380, to: 220, q: 0.8, attack: 0.12, hold: 0.4, gain: 0.035, at: 0.08 }),
  },
  // 문이 돌아와 문틀에 닿고 걸쇠가 걸린다. 닿는 때는 문짝이 도는 빠르기(초에 2.4)와 맞춘다
  doorClose: {
    ref: 1.5,
    build: (v) =>
      v
        .hiss({ freq: 240, to: 420, q: 0.8, attack: 0.25, hold: 0.2, gain: 0.03 })
        .tone({ freq: 96, to: 58, hold: 0.2, gain: 0.13, at: 0.4 })
        .hiss({ freq: 420, q: 0.9, hold: 0.09, gain: 0.08, at: 0.4 })
        .hiss({ freq: 2000, q: 2.5, hold: 0.025, gain: 0.08, at: 0.43 }),
  },
  // 도착을 알리는 두 음, 이어서 문이 미끄러져 열린다
  lift: {
    ref: 2,
    build: (v) => {
      for (const [freq, at] of [
        [987.8, 0],
        [784, 0.34],
      ])
        v.tone({ freq, hold: 1.1, gain: 0.13, at }).tone({ freq: freq * 2.01, hold: 0.5, gain: 0.03, at })
      v.hiss({ freq: 520, q: 0.7, attack: 0.25, hold: 1.1, gain: 0.03, at: 0.55 })
        .tone({ freq: 74, attack: 0.2, hold: 1.1, gain: 0.05, at: 0.55 })
        .tone({ freq: 88, to: 60, hold: 0.14, gain: 0.12, at: 1.75 })
    },
  },
  switch: { ref: 3, build: (v) => v.hiss({ freq: 2700, q: 2, hold: 0.018, gain: 0.2 }).hiss({ freq: 1500, q: 2, hold: 0.025, gain: 0.12, at: 0.022 }) },
  sit: {
    ref: 1.5,
    build: (v) =>
      v
        .hiss({ freq: 300, q: 0.7, attack: 0.03, hold: 0.22, gain: 0.05 })
        .tone({ freq: 118, to: 82, hold: 0.12, gain: 0.08, at: 0.04 })
        .tone({ freq: 410, to: 330, type: 'triangle', attack: 0.03, hold: 0.1, gain: 0.012, at: 0.14 }),
  },
  button: {
    ref: 1.5,
    build: (v) => v.hiss({ freq: 1900, q: 2, hold: 0.02, gain: 0.12 }).tone({ freq: 1320, attack: 0.004, hold: 0.16, gain: 0.03, at: 0.02 }),
  },
  drop: {
    ref: 1.5,
    build: (v) => {
      for (const [at, g] of [
        [0, 1],
        [0.16, 0.45],
        [0.27, 0.2],
      ])
        v.tone({ freq: 132, to: 84, hold: 0.13, gain: 0.2 * g, at })
          .tone({ freq: 610, hold: 0.09, gain: 0.05 * g, at })
          .hiss({ freq: 1250, q: 1.5, hold: 0.04, gain: 0.1 * g, at })
    },
  },
  pick: {
    ref: 1.5,
    build: (v) => v.hiss({ freq: 1100, q: 0.8, attack: 0.02, hold: 0.09, gain: 0.05 }).hiss({ freq: 2400, q: 2, hold: 0.02, gain: 0.05, at: 0.06 }),
  },
  openCan: {
    ref: 1.5,
    build: (v) =>
      v
        .hiss({ freq: 3100, q: 2, hold: 0.03, gain: 0.18 })
        .tone({ freq: 860, to: 520, hold: 0.05, gain: 0.06 })
        .hiss({ freq: 6200, to: 4200, q: 0.8, attack: 0.02, hold: 0.55, gain: 0.07, at: 0.03 }),
  },
  // 물이 차오를수록 컵의 울림이 높아진다
  pour: {
    ref: 1.5,
    build: (v) => {
      v.hiss({ freq: 1500, to: 2600, q: 0.7, attack: 0.08, flat: 2, hold: 0.3, gain: 0.045 })
      for (let t = 0.05; t < 2.2; t += 0.05 + v.kit.rand() * 0.07) {
        const f = (520 + 420 * (t / 2.2)) * (0.8 + v.kit.rand() * 0.5)
        v.tone({ freq: f, to: f * 1.5, attack: 0.006, hold: 0.05, gain: 0.014, at: t })
      }
    },
  },
  sip: {
    ref: 1.5,
    build: (v) =>
      v.hiss({ freq: 2300, to: 3400, q: 1, attack: 0.12, hold: 0.16, gain: 0.035 }).tone({ freq: 210, to: 120, attack: 0.02, hold: 0.1, gain: 0.05, at: 0.34 }),
  },
  // 블라인드: 얇은 날들이 차례로 부딪친다
  blind: {
    ref: 1.5,
    build: (v) => {
      v.hiss({ freq: 1700, q: 0.7, attack: 0.1, flat: 1.4, hold: 0.3, gain: 0.03 })
      for (let t = 0; t < 1.75; t += 0.035 + v.kit.rand() * 0.025)
        v.hiss({ freq: 2600 + v.kit.rand() * 1400, q: 3, attack: 0.001, hold: 0.018, gain: 0.03 + v.kit.rand() * 0.03, at: t })
    },
  },
  motor: {
    ref: 2,
    build: (v) =>
      v
        .tone({ freq: 118, type: 'sawtooth', low: 700, attack: 0.15, flat: 3.2, hold: 0.25, gain: 0.05 })
        .tone({ freq: 236.8, type: 'triangle', attack: 0.15, flat: 3.2, hold: 0.25, gain: 0.025 })
        .hiss({ freq: 800, q: 0.7, attack: 0.15, flat: 3.2, hold: 0.25, gain: 0.018 })
        .hiss({ freq: 1500, q: 2, hold: 0.03, gain: 0.08, at: 3.55 }),
  },
  // 지우개를 세 번 문지른다
  wipe: {
    ref: 1.5,
    build: (v) =>
      [0, 0.36, 0.72].forEach((at, k) => void v.hiss({ freq: k % 2 ? 1500 : 1200, to: k % 2 ? 1000 : 1700, q: 0.8, attack: 0.1, hold: 0.24, gain: 0.05, at })),
  },
  marker: {
    ref: 1.5,
    build: (v) =>
      [0, 0.13, 0.25].forEach((at) => {
        const f = 2500 + v.kit.rand() * 900
        v.hiss({ freq: f, to: f * 1.2, q: 3, attack: 0.02, hold: 0.09, gain: 0.03, at }).hiss({ freq: 900, q: 1.5, hold: 0.02, gain: 0.04, at })
      }),
  },
  // 갈매기: 치솟았다 떨어지는 울음이 점점 짧고 낮아진다
  gull: {
    ref: 22,
    outside: true,
    ambient: true,
    build: (v) => {
      const r = v.kit.rand
      const top = 1500 + r() * 500
      const n = 3 + Math.floor(r() * 4)
      let at = 0
      for (let k = 0; k < n; k++) {
        const f = top * (1 - 0.05 * k)
        const hold = 0.34 - 0.025 * k
        v.tone({ freq: f * 0.72, to: f, type: 'triangle', attack: 0.05, hold: 0.09, gain: 0.05, at })
        v.tone({ freq: f, to: f * 0.62, type: 'sawtooth', low: 3600, attack: 0.05, hold, gain: 0.045, at: at + 0.06 })
        v.hiss({ freq: f * 1.6, q: 3, attack: 0.05, hold: hold * 0.7, gain: 0.012, at: at + 0.06 })
        at += hold + 0.1 + r() * 0.08
      }
    },
  },
  // 뱃고동: 두 나팔이 조금 어긋나 맥놀이가 생기고, 산에 부딪혀 두 번 돌아온다
  horn: {
    ref: 420,
    outside: true,
    ambient: true,
    build: (v) => {
      for (const [at, g, low] of [
        [0, 1, 620],
        [1.1, 0.22, 360],
        [2.3, 0.1, 240],
      ])
        for (const [freq, k] of [
          [116.5, 0.1],
          [117.6, 0.08],
          [174.6, 0.035],
        ])
          v.tone({ freq, type: 'sawtooth', low, attack: 0.35, hold: 3.6, gain: k * g, at })
    },
  },
  // 타고 있는 배의 기적: 선교 바로 위에서 난다. 먼 배의 것과 달리 벽에 막히지 않고 효과음의 크기를 따른다
  ownHorn: {
    ref: 20,
    build: (v) => {
      for (const [freq, gain] of [
        [116.5, 0.07],
        [117.6, 0.055],
        [174.6, 0.025],
      ])
        v.tone({ freq, type: 'sawtooth', low: 760, attack: 0.3, hold: 3.2, gain, at: 0 })
    },
  },
  // 물결 하나: 부풀어 올랐다가 부서지고, 자갈 사이로 빠진다
  wave: {
    ref: 14,
    outside: true,
    ambient: true,
    build: (v) => {
      const size = 0.6 + v.kit.rand() * 0.4
      v.hiss({ freq: 260, to: 520, type: 'lowpass', q: 0.4, attack: 1.3, hold: 2.6, gain: 0.16 * size })
        .hiss({ freq: 1300, to: 600, q: 0.5, attack: 0.5, hold: 2.4, gain: 0.055 * size, at: 1 })
        .hiss({ freq: 3200, to: 1900, q: 0.6, attack: 0.9, hold: 2.8, gain: 0.02 * size, at: 1.4 })
    },
  },
  // 버스가 서며 공기 브레이크가 빠지는 소리
  brake: {
    ref: 5,
    outside: true,
    build: (v) =>
      v
        .hiss({ freq: 3600, to: 1700, q: 0.6, attack: 0.015, hold: 0.75, gain: 0.14 })
        .hiss({ freq: 2600, q: 0.8, attack: 0.01, hold: 0.22, gain: 0.07, at: 0.95 }),
  },
}

/** 발소리 하나. power = 걸음의 세기(걷기 1, 뛰기 1.5쯤) */
export const buildStep = (v: Voice, surface: Surface, power: number) => {
  const s = STEPS[surface]
  const r = v.kit.rand
  // 같은 소리가 되풀이되면 기계처럼 들린다. 걸음마다 높이와 크기를 조금씩 흔든다
  const pitch = 0.92 + r() * 0.16
  const loud = power * (0.8 + r() * 0.3)
  const toe = 0.075 + r() * 0.02
  v.tone({ freq: s.thump.freq * pitch, to: s.thump.freq * pitch * 0.65, hold: s.thump.hold, gain: s.thump.gain * loud })
  v.hiss({ freq: s.tap.freq * pitch, q: s.tap.q, hold: s.tap.hold, gain: s.tap.gain * loud })
  v.hiss({ freq: s.tap.freq * pitch * 1.15, q: s.tap.q, hold: s.tap.hold * 0.8, gain: s.tap.gain * loud * 0.45, at: toe })
  if (s.brush) v.hiss({ freq: s.brush.freq * pitch, q: 0.6, attack: 0.03, hold: s.brush.hold, gain: s.brush.gain * loud, at: 0.01 })
  if (s.grit)
    for (let k = 0; k < s.grit.count; k++)
      v.hiss({
        freq: s.grit.freq * (0.75 + r() * 0.5),
        q: 2,
        attack: 0.001,
        hold: 0.008 + r() * 0.012,
        gain: s.grit.gain * loud * (0.4 + r() * 0.6),
        at: r() * s.grit.spread,
      })
  for (const m of s.ring ?? []) v.tone({ freq: m.freq * pitch, hold: m.hold, gain: m.gain * loud })
}
