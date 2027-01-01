import type { Foliage, Point } from '../../../shared/lib/feature'
import { ease, filterOf, gainOf, loopOf, movePanner, pannerOf, type Kit } from './kit'
import type { Levels } from './mix'

/** 쉬지 않고 깔리는 소리들. outside = 벽에 막히는 바깥 소리의 길, inside = 방 안의 길 */
export const createAmbience = (kit: Kit, to: { outside: AudioNode; inside: AudioNode }) => {
  const { ac, rand } = kit
  /** 걸러 낸 잡음 한 갈래 */
  const layer = (buffer: AudioBuffer, type: BiquadFilterType, freq: number, q: number, out: AudioNode, rate = 1) => {
    const f = filterOf(ac, type, freq, q)
    const g = gainOf(ac, 0)
    loopOf(ac, buffer, rate, rand() * 5)
      .connect(f)
      .connect(g)
      .connect(out)
    return { f, g }
  }
  // 파도의 바탕: 물가가 있는 쪽으로 넓게. 왼쪽과 오른쪽의 잡음을 물가의 양옆에 따로 둔다
  const sea = filterOf(ac, 'lowpass', 640, 0.4)
  const seaGain = gainOf(ac, 0)
  loopOf(ac, kit.brown).connect(sea).connect(seaGain)
  // 낮은 울림만으로는 작은 스피커에서 들리지 않는다. 물거품이 쏴 하는 가운데 소리를 얹는다
  const wash = filterOf(ac, 'bandpass', 1000, 0.35)
  loopOf(ac, kit.wide, 0.93).connect(wash).connect(gainOf(ac, 0.16)).connect(seaGain)
  const split = ac.createChannelSplitter(2)
  seaGain.connect(split)
  const banks = [0, 1].map((k) => {
    const p = pannerOf(kit, { x: k ? 20 : -20, y: 0, z: -20 }, null, false)
    split.connect(p, k)
    p.connect(to.outside)
    return p
  })
  // 바람: 귓가의 낮은 울림과, 세기에 따라 높이가 오르내리는 가운데 대역
  const rumble = layer(kit.brown, 'lowpass', 190, 0.3, to.outside, 1.17)
  const wind = layer(kit.wide, 'bandpass', 480, 0.6, to.outside)
  const harbour = layer(kit.brown, 'lowpass', 105, 0.4, to.outside, 0.81)
  // 방: 공조의 낮은 잡음과 전등의 가는 떨림(60Hz 전기의 두 배)
  const room = layer(kit.brown, 'lowpass', 210, 0.3, to.inside, 1.31)
  const vent = layer(kit.wide, 'bandpass', 900, 0.4, to.inside, 0.9)
  const hum = ac.createOscillator()
  hum.frequency.value = 120
  const buzz = gainOf(ac, 0)
  hum.connect(buzz).connect(to.inside)
  hum.start(0)
  // 나무: 네 방향마다 잎과 풀벌레를 한 자리에서 낸다
  const bugs = [kit.chirp, kit.trill]
  const sides = [0, 1, 2, 3].map((k) => {
    const p = pannerOf(kit, { x: k < 2 ? 5 : -5, y: 3, z: k % 2 ? 5 : -5 }, null)
    p.connect(to.outside)
    const leaves = gainOf(ac, 0)
    const f = filterOf(ac, 'bandpass', 3000, 0.4)
    // 같은 고리를 쓰되 빠르기와 시작을 어긋나게 해, 사방에서 같은 바스락이 들리지 않게 한다
    loopOf(ac, kit.leaf, 0.86 + 0.11 * k, 1.7 * k)
      .connect(f)
      .connect(leaves)
      .connect(p)
    const insects = gainOf(ac, 0)
    loopOf(ac, bugs[k % 2], 0.96 + 0.03 * k, 2.1 * k)
      .connect(insects)
      .connect(p)
    return { p, f, leaves, insects }
  })
  return {
    /** 크기를 맞춘다. shore = 가장 가까운 물가(open = 물이 둘러싼 정도), trees = 네 방향의 나무 */
    set(l: Levels, shore: Point & { open?: number }, trees: Foliage[]) {
      ease(ac, seaGain.gain, l.sea * 0.36, 0.6)
      ease(ac, rumble.g.gain, l.wind * 0.26, 0.5)
      ease(ac, wind.g.gain, l.wind * 0.24, 0.5)
      ease(ac, wind.f.frequency, 330 + 700 * l.wind, 0.5)
      ease(ac, harbour.g.gain, l.harbour * 0.3, 0.8)
      ease(ac, room.g.gain, l.room * 0.14, 0.4)
      ease(ac, vent.g.gain, l.room * 0.03, 0.4)
      ease(ac, buzz.gain, l.room * 0.006, 0.4)
      const { ear } = kit
      const dx = shore.x - ear.x
      const dz = shore.z - ear.z
      const n = Math.hypot(dx, dz) || 1
      // 두 자리를 벌려 가운데로 몰리지 않게 한다. 갑판처럼 사방이 물이면 양옆으로 마주 보게 둔다
      const half = 0.83 + (Math.PI / 2 - 0.83) * (shore.open ?? 0)
      const ahead = Math.cos(half)
      banks.forEach((p, k) => {
        const s = k ? Math.sin(half) : -Math.sin(half)
        movePanner(kit, p, { x: ear.x + ((dx / n) * ahead - (dz / n) * s) * 20, y: ear.y, z: ear.z + ((dz / n) * ahead + (dx / n) * s) * 20 }, 0.3)
      })
      sides.forEach((s, k) => {
        const t = trees[k]
        const amount = t?.amount ?? 0
        ease(ac, s.leaves.gain, l.leaves * amount * 0.2, 0.5)
        ease(ac, s.f.frequency, 2300 + 1900 * l.leaves, 0.5)
        ease(ac, s.insects.gain, l.insects * amount * 0.09, 0.8)
        if (t && amount > 0.01) movePanner(kit, s.p, t, 0.5)
      })
    },
  }
}
