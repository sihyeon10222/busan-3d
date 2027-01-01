import { impulse, type Acoustics } from './acoustics'
import { bufferOf, gainOf, type Kit } from './kit'

/** 방이 바뀔 때 두 울림이 겹치는 시간(초) */
const FADE = 0.35
/** 만들어 둔 울림을 몇 개까지 남길지 */
const KEEP = 8

/**
 * 방의 울림. 자리를 둘 두고 방이 바뀌면 빈 자리에 새 울림을 걸어 겹쳐 넘긴다.
 * 소리가 나는 동안 한 자리의 울림을 갈아 끼우면 꼬리가 뚝 끊기며 딱 소리가 난다.
 */
export const createReverb = (kit: Kit, to: AudioNode) => {
  const { ac } = kit
  const input = gainOf(ac, 1)
  const slots = [0, 1].map(() => {
    const send = gainOf(ac, 0)
    const conv = ac.createConvolver()
    // 힘은 만들 때 맞춰 두었다. 브라우저의 보정은 울림이 길수록 작게 만들어 방의 크기를 지운다
    conv.normalize = false
    const out = gainOf(ac, 0)
    input.connect(send).connect(conv).connect(out).connect(to)
    return { send, conv, out, free: 0, level: 0 }
  })
  const made = new Map<string, AudioBuffer>()
  const bufferFor = (a: Acoustics) => {
    let b = made.get(a.key)
    if (!b) {
      b = bufferOf(ac, ...impulse(a, ac.sampleRate, kit.rand))
      if (made.size >= KEEP) made.delete(made.keys().next().value!)
      made.set(a.key, b)
    }
    return b
  }
  let live = 0
  let key: string | null = null
  const fade = (p: AudioParam, from: number, v: number) => {
    p.setValueAtTime(from, ac.currentTime)
    p.linearRampToValueAtTime(v, ac.currentTime + FADE)
  }
  return {
    input,
    /** 지금 방의 울림을 건다. 방 밖이면 null. 넘기는 중이면 이번에는 두고, 다음에 부를 때 건다 */
    set(a: Acoustics | null) {
      const next = slots[1 - live]
      if ((a?.key ?? null) === key || ac.currentTime < Math.max(next.free, slots[live].free)) return
      key = a?.key ?? null
      const old = slots[live]
      const until = ac.currentTime + FADE + 0.05
      if (old.level > 0) {
        fade(old.send.gain, 1, 0)
        fade(old.out.gain, old.level, 0)
        old.level = 0
        old.free = until
      }
      if (!a) return
      next.conv.buffer = bufferFor(a)
      fade(next.send.gain, 0, 1)
      fade(next.out.gain, 0, a.wet)
      next.level = a.wet
      next.free = until
      live = 1 - live
    },
    key: () => key,
  }
}
