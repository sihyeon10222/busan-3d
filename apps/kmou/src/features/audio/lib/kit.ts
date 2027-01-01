import { airCutoff } from './mix'
import type { Stock } from './stock'
import type { Point } from '../../../shared/lib/feature'

/** 소리를 짓는 데 함께 쓰는 것들. 시험은 OfflineAudioContext를 넣어 같은 길로 소리를 굽는다 */
export interface Kit extends Stock {
  ac: BaseAudioContext
  rand: () => number
  /** 머리의 생김새까지 흉내 내는 자리 계산(HRTF). 가벼운 단계에서는 좌우 크기만 나눈다 */
  hrtf: boolean
  /** 듣는 사람의 자리 */
  ear: Point
}

export const bufferOf = (ac: BaseAudioContext, ...channels: Float32Array[]) => {
  const b = ac.createBuffer(channels.length, channels[0].length, ac.sampleRate)
  channels.forEach((d, i) => b.copyToChannel(d as Float32Array<ArrayBuffer>, i))
  return b
}

export const createKit = (ac: BaseAudioContext, rand: () => number, hrtf: boolean, stock: Stock): Kit => ({
  ac,
  rand,
  hrtf,
  ...stock,
  ear: { x: 0, y: 0, z: 0 },
})

export const gainOf = (ac: BaseAudioContext, v: number) => {
  const g = ac.createGain()
  g.gain.value = v
  return g
}

export const filterOf = (ac: BaseAudioContext, type: BiquadFilterType, freq: number, q = 0.7) => {
  const f = ac.createBiquadFilter()
  f.type = type
  f.frequency.value = freq
  f.Q.value = q
  return f
}

/** 되풀이하는 소리. from = 고리의 어디에서 시작할지(초) */
export const loopOf = (ac: BaseAudioContext, buffer: AudioBuffer, rate = 1, from = 0) => {
  const s = ac.createBufferSource()
  s.buffer = buffer
  s.loop = true
  s.playbackRate.value = rate
  s.start(0, from % buffer.duration)
  return s
}

/** 값을 부드럽게 따라가게 한다. 뚝 바꾸면 딱 소리가 난다 */
export const ease = (ac: BaseAudioContext, p: AudioParam, v: number, tau = 0.4) => p.setTargetAtTime(v, ac.currentTime, tau)

/** 자리에서 나는 소리. ref = 크기가 그대로인 거리(m)이고 그 밖에서는 거리에 반비례한다. ref가 없으면 방향만 준다(크기는 부르는 쪽이 정한다) */
export const pannerOf = (kit: Kit, at: Point, ref: number | null, hrtf = kit.hrtf) => {
  const p = kit.ac.createPanner()
  p.panningModel = hrtf ? 'HRTF' : 'equalpower'
  p.distanceModel = 'inverse'
  p.refDistance = ref ?? 1
  p.rolloffFactor = ref === null ? 0 : 1
  p.positionX.value = at.x
  p.positionY.value = at.y
  p.positionZ.value = at.z
  return p
}

export const movePanner = (kit: Kit, p: PannerNode, at: Point, tau: number) => {
  ease(kit.ac, p.positionX, at.x, tau)
  ease(kit.ac, p.positionY, at.y, tau)
  ease(kit.ac, p.positionZ, at.z, tau)
}

export const distanceTo = (kit: Kit, at: Point) => Math.hypot(at.x - kit.ear.x, at.y - kit.ear.y, at.z - kit.ear.z)

interface Shape {
  /** 시작을 미루는 시간(초) */
  at?: number
  attack?: number
  /** 다 커진 채로 이어지는 시간(초) */
  flat?: number
  hold: number
  gain: number
}

/** 짧은 소리 하나를 짓는 자리. 음과 잡음을 겹쳐 쌓고, 마지막 것이 끝나면 저절로 치운다 */
export class Voice {
  readonly out: GainNode
  private end = 0
  private last: AudioScheduledSourceNode | null = null

  constructor(
    readonly kit: Kit,
    private from: number,
  ) {
    this.out = gainOf(kit.ac, 1)
  }

  private wrap(o: Shape, source: AudioScheduledSourceNode, chain: AudioNode, offset?: number) {
    const t = this.from + (o.at ?? 0)
    const g = gainOf(this.kit.ac, 0)
    g.gain.setValueAtTime(0, t)
    const top = t + (o.attack ?? 0.003)
    const fall = top + (o.flat ?? 0)
    g.gain.linearRampToValueAtTime(o.gain, top)
    if (o.flat) g.gain.setValueAtTime(o.gain, fall)
    g.gain.exponentialRampToValueAtTime(o.gain * 1e-4, fall + o.hold)
    chain.connect(g).connect(this.out)
    const stop = fall + o.hold + 0.01
    if (offset === undefined) source.start(t)
    else (source as AudioBufferSourceNode).start(t, offset)
    source.stop(stop)
    if (stop > this.end) {
      this.end = stop
      this.last = source
    }
  }

  /** 음 하나. to가 있으면 그 높이로 미끄러진다 */
  tone(o: Shape & { freq: number; to?: number; type?: OscillatorType; low?: number }) {
    const { ac } = this.kit
    const s = ac.createOscillator()
    s.type = o.type ?? 'sine'
    const t = this.from + (o.at ?? 0)
    s.frequency.setValueAtTime(o.freq, t)
    if (o.to) s.frequency.exponentialRampToValueAtTime(o.to, t + o.hold)
    this.wrap(o, s, o.low ? s.connect(filterOf(ac, 'lowpass', o.low)) : s)
    return this
  }

  /**
   * 걸러 낸 잡음 하나. 좁게 거를수록 남는 힘이 적으므로 그만큼 키워, gain이 음과 같은 뜻(꼭대기의 크기)이 되게 한다.
   * 그러지 않으면 같은 값을 준 음과 잡음이 13dB쯤 차이 나, 발소리에서 바닥의 결은 묻히고 쿵 소리만 남는다
   */
  hiss(o: Shape & { freq: number; to?: number; q?: number; type?: BiquadFilterType }) {
    const { ac, rand, white } = this.kit
    const s = ac.createBufferSource()
    s.buffer = white
    s.loop = true
    const f = filterOf(ac, o.type ?? 'bandpass', o.freq, o.q ?? 1.2)
    const t = this.from + (o.at ?? 0)
    if (o.to) {
      f.frequency.setValueAtTime(o.freq, t)
      f.frequency.exponentialRampToValueAtTime(o.to, t + (o.attack ?? 0) + (o.flat ?? 0) + o.hold)
    }
    const width = o.type === 'lowpass' ? o.freq : o.freq / (o.q ?? 1.2)
    const even = Math.min(9, 0.6 / Math.sqrt((1.57 * width) / (ac.sampleRate / 2)))
    this.wrap({ ...o, gain: o.gain * even }, s, s.connect(f), rand() * 3)
    return this
  }

  /** 다 지은 뒤 부른다. 끝나면 이어진 것을 모두 뗀다 */
  finish(done: () => void) {
    if (this.last) this.last.onended = done
    else done()
  }
}

/** 소리가 나는 자리에서 듣는 사람까지의 공기. 멀면 먹먹해진다 */
export const airOf = (kit: Kit, at: Point) => filterOf(kit.ac, 'lowpass', airCutoff(distanceTo(kit, at)), 0.5)
