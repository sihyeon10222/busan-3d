import { FAR_KINDS, IN_WOODS, NO_SHRUB, type TreeBlock } from './tree-block'

const fract = (v: number) => v - Math.floor(v)

/**
 * 숲 바닥의 떨기나무를 숲 나무 둘레에 세운다. 자리는 나무의 자리에서 정해지므로 늘 같다.
 * 파일에 담으면 나무보다 많아 받는 양이 두 배가 된다.
 */
export const undergrowth = (trees: TreeBlock, names: string[], groundAt: (x: number, z: number) => number): TreeBlock => {
  const kinds = [names.indexOf('shrub_a'), names.indexOf('shrub_b')]
  const pick: number[] = []
  for (let i = 0; i < trees.count; i++) if (trees.color[i * 4 + 3] >= IN_WOODS && trees.kind[i] < NO_SHRUB) pick.push(i)
  const n = pick.length
  const out: TreeBlock = {
    count: n,
    pos: new Float32Array(n * 4),
    scale: new Float32Array(n * 4),
    color: new Uint8Array(n * 4),
    kind: new Uint16Array(n),
    far: new Uint16Array(n).fill(FAR_KINDS.indexOf('none')),
  }
  pick.forEach((i, k) => {
    const [x, , z, a] = trees.pos.subarray(i * 4, i * 4 + 4)
    // 나무의 회전각을 씨앗 삼아 1.6~3.2m 떨어진 자리에
    const r = 1.6 + fract(a * 7.3) * 1.6
    const px = x + Math.cos(a * 3.1) * r
    const pz = z + Math.sin(a * 3.1) * r
    const s = 0.7 + fract(a * 3.7) * 0.75
    const kind = kinds[fract(a * 11.9) < 0.6 ? 0 : 1]
    out.kind[k] = kind
    out.pos.set([px, groundAt(px, pz), pz, a * 1.7], k * 4)
    out.scale.set([s, s * (0.85 + fract(a * 5.9) * 0.3), s, trees.scale[i * 4 + 3]], k * 4)
    out.color.set([fract(a * 13.7) * 110, fract(a * 17.3) * 255, fract(a * 23.1) * 255, kind + IN_WOODS], k * 4)
  })
  return out
}
