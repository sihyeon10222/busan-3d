/** 그림의 약속. scripts/web/bake_tops.py의 SIZE, TALL, FAR, WIDE와 같아야 한다(town-stride.test.ts) */
export const BAKED = { size: 512, tall: 300, far: 0.7, wide: [6, 22] } as const
/**
 * 성긴 걸음(m). 한 걸음마다 둘레의 최고 높이(near까지는 6m, 그 뒤는 22m 안)를 보고, 걸린 구간만 fine번 나눠 살핀다.
 * 걸음의 폭이 이 반지름의 두 배(most)를 넘으면 그 사이의 건물을 건너뛴다.
 */
export const STRIDE = { first: 4, grow: 0.6, most: 44, steps: 12, near: 26, fine: 6 } as const
/** s(m)에서 다음 걸음이 닿는 거리 */
export const nextStride = (s: number) => s + Math.min(s * STRIDE.grow, STRIDE.most)
/** i번째 걸음이 닿는 거리(m) */
export const strideAt = (i: number): number => (i ? nextStride(strideAt(i - 1)) : STRIDE.first)
