import type { Foliage, Point, Room, Surface, Volumes } from '../../../shared/lib/feature'
import { acousticsOf } from './acoustics'
import { createAmbience } from './ambience'
import { EFFECTS, buildStep, type EffectName } from './effects'
import { Voice, airOf, createKit, ease, filterOf, gainOf, pannerOf } from './kit'
import { createLoops, isLoop } from './loops'
import { taper, type Levels } from './mix'
import { createReverb } from './reverb'
import { makeStock, type Stock } from './stock'

/**
 * 소리를 파일 없이 만들어 낸다(Web Audio). 바탕 소리는 잡음을 걸러 만들고, 짧은 효과음은 그때그때 합성한다.
 * 받는 파일이 없어 처음 받는 양이 늘지 않고, 출처와 라이선스를 따질 것도 없다.
 */

/** 한꺼번에 내는 짧은 소리의 수. 넘치면 새 소리를 버린다 */
const VOICES = 28
/** 눌러 담기 시작하는 크기(dB)와 누르는 비 */
const LIMIT = { threshold: -8, ratio: 12 }
/** 마지막에 넘지 못하게 막는 크기. -1dBFS(0.891) 아래 */
const CEILING = { knee: 0.7, room: 0.17 }

/** 넘치는 소리를 부드럽게 눌러 막는다. 압축기는 갑작스러운 소리의 첫머리를 놓치므로 뒤에서 한 번 더 막는다 */
const limiter = (ac: BaseAudioContext, to: AudioNode) => {
  const press = ac.createDynamicsCompressor()
  press.threshold.value = LIMIT.threshold
  press.knee.value = 0
  press.ratio.value = LIMIT.ratio
  press.attack.value = 0.002
  press.release.value = 0.18
  // 규격의 압축기는 눌린 만큼을 스스로 키운다(최대 감쇠의 0.6제곱). 되돌려 놓아야 작은 소리의 크기가 그대로다
  const full = LIMIT.threshold * (1 - 1 / LIMIT.ratio)
  const back = gainOf(ac, 10 ** ((full * 0.6) / 20))
  const clip = ac.createWaveShaper()
  const curve = new Float32Array(4097)
  for (let i = 0; i < curve.length; i++) {
    const x = (i / (curve.length - 1)) * 2 - 1
    const a = Math.abs(x)
    curve[i] = Math.sign(x) * (a < CEILING.knee ? a : CEILING.knee + CEILING.room * Math.tanh((a - CEILING.knee) / CEILING.room))
  }
  clip.curve = curve
  press.connect(back).connect(clip).connect(to)
  return press
}

export interface SynthOptions {
  rand?: () => number
  hrtf?: boolean
  /** 미리 만들어 둔 고리. 없으면 지금 만든다 */
  stock?: Stock
}
export type Synth = ReturnType<typeof createSynth>

export const createSynth = (ac: BaseAudioContext, o: SynthOptions = {}) => {
  const rand = o.rand ?? Math.random
  const kit = createKit(ac, rand, o.hrtf ?? true, o.stock ?? makeStock(rand))
  // 갈래 -> 크기 -> 낮은 떨림 거르기 -> 눌러 담기 -> 전체 크기 -> 소리 켜고 끄기
  const gate = gainOf(ac, 0)
  gate.connect(ac.destination)
  const master = gainOf(ac, 1)
  master.connect(gate)
  const sum = filterOf(ac, 'highpass', 24, 0.7)
  sum.connect(limiter(ac, master))
  const ambience = gainOf(ac, 1)
  const effects = gainOf(ac, 1)
  ambience.connect(sum)
  effects.connect(sum)
  /** 바깥에서 나는 소리가 지나는 벽: 실내에서는 작고 먹먹해진다 */
  const wall = (to: AudioNode) => {
    const f = filterOf(ac, 'lowpass', 16000, 0.5)
    const g = gainOf(ac, 1)
    f.connect(g).connect(to)
    return { f, g }
  }
  const walls = [wall(ambience), wall(effects)]
  const [outAmbience, outEffects] = walls.map((w) => w.f)
  const reverb = createReverb(kit, effects)
  const bed = createAmbience(kit, { outside: outAmbience, inside: ambience })
  const loops = createLoops(kit, { ambience: outAmbience, effects: outEffects })

  let voices = 0
  let foot = 1
  const unknown = new Set<string>()
  const warn = (name: string) => {
    if (unknown.has(name)) return
    unknown.add(name)
    console.warn(`모르는 소리 이름: ${name}`)
  }
  /** 소리 하나를 지어 길에 잇는다. 자리가 있으면 그 자리에서, 없으면 pan(-1~1)으로 귓가에서 난다 */
  const emit = (build: (v: Voice) => void, to: AudioNode, wet: boolean, place: { at: Point; ref: number } | null, pan: number, delay: number) => {
    if (voices >= VOICES) return
    voices++
    const v = new Voice(kit, ac.currentTime + delay)
    let tail: AudioNode
    if (place) {
      tail = pannerOf(kit, place.at, place.ref)
      v.out.connect(airOf(kit, place.at)).connect(tail)
    } else {
      const p = ac.createStereoPanner()
      p.pan.value = pan
      tail = p
      v.out.connect(tail)
    }
    tail.connect(to)
    // 울림은 방을 채우므로 거리에 따라 줄지 않는다. 멀리서 난 소리일수록 울림이 더 들린다
    if (wet) v.out.connect(reverb.input)
    build(v)
    v.finish(() => {
      voices--
      v.out.disconnect()
      tail.disconnect()
    })
  }

  const { listener } = ac
  let placed = false
  return {
    /** 듣는 사람의 자리와 바라보는 방향, 머리 위 방향 */
    listen(at: Point, forward: Point, up: Point) {
      // 승강기나 건물로 가기처럼 단번에 옮겨 가면 미끄러지지 않고 바로 옮긴다
      const jump = !placed || Math.hypot(at.x - kit.ear.x, at.y - kit.ear.y, at.z - kit.ear.z) > 6
      placed = true
      Object.assign(kit.ear, { x: at.x, y: at.y, z: at.z })
      // 파이어폭스는 듣는 사람의 자리를 AudioParam으로 주지 않는다
      if (!listener.positionX) {
        listener.setPosition(at.x, at.y, at.z)
        listener.setOrientation(forward.x, forward.y, forward.z, up.x, up.y, up.z)
        return
      }
      const put = (p: AudioParam, v: number) => (jump ? p.setValueAtTime(v, ac.currentTime) : p.setTargetAtTime(v, ac.currentTime, 0.02))
      put(listener.positionX, at.x)
      put(listener.positionY, at.y)
      put(listener.positionZ, at.z)
      put(listener.forwardX, forward.x)
      put(listener.forwardY, forward.y)
      put(listener.forwardZ, forward.z)
      put(listener.upX, up.x)
      put(listener.upY, up.y)
      put(listener.upZ, up.z)
    },
    /** 바탕 소리의 크기와 먹먹함을 맞춘다(부드럽게 따라간다) */
    set(l: Levels, shore: Point & { open?: number }, trees: Foliage[]) {
      bed.set(l, shore, trees)
      for (const w of walls) {
        ease(ac, w.f.frequency, l.muffle, 0.15)
        ease(ac, w.g.gain, l.through, 0.15)
      }
    },
    /** 지금 있는 방의 울림. 밖이면 null */
    room: (r: Room | null) => reverb.set(r && acousticsOf(r)),
    play(name: string, at?: Point, delay = 0) {
      const e = EFFECTS[name as EffectName]
      if (!e) return warn(name)
      emit(e.build, e.outside ? (e.ambient ? outAmbience : outEffects) : effects, !e.outside, at ? { at, ref: e.ref } : null, 0, delay)
    },
    /** 발소리 하나. 왼발과 오른발이 번갈아 조금씩 비켜 난다 */
    step(surface: Surface, power = 1, delay = 0) {
      foot = -foot
      emit((v) => buildStep(v, surface, power), effects, true, null, foot * 0.12, delay)
    },
    loop(name: string, at: Point, power: number, key?: number) {
      if (isLoop(name)) loops.set(name, at, power, key)
      else warn(name)
    },
    /** 프레임마다: 더 부르지 않는 이어지는 소리를 치운다. dt = 앱의 시간(초) */
    tick: (dt: number) => loops.tick(dt),
    volumes(v: Volumes) {
      ease(ac, master.gain, taper(v.master), 0.05)
      ease(ac, ambience.gain, taper(v.ambience), 0.05)
      ease(ac, effects.gain, taper(v.effects), 0.05)
    },
    /** 통째로 켜고 끈다. 끄고 0.1초 뒤에는 들리지 않아 멈춰도 된다 */
    open: (on: boolean) => ease(ac, gate.gain, on ? 1 : 0, on ? 0.12 : 0.02),
    /** 시험과 살펴보기용: 지금 도는 것 */
    state: () => ({ voices, loops: loops.names(), reverb: reverb.key() }),
  }
}
