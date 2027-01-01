import type { InstanceBlock } from '../../../shared/scene/instance-field'

/**
 * 먼 단계의 갈래: 가로수, 덮개 위로 솟아 멀리까지 남는 숲 나무, 덮개가 떠오르기 전까지만 틈을 메우는 숲 나무,
 * 공원처럼 드문드문 선 나무(덮개가 없어 그림이 사라지면 빈 땅이 되므로 가장 멀리까지 남긴다), 숲 바닥의 덤불(먼 단계 없음)
 */
export const FAR = {
  street: { at: 2300, band: 260 },
  core: { at: 1250, band: 220 },
  fill: { at: 580, band: 70 },
  lone: { at: 3200, band: 260 },
  /** 빈 비탈의 덤불과 어린 나무. 숲 바닥의 덤불과 달리 하늘에서 바로 보여 먼 단계의 그림이 있어야 한다 */
  bush: { at: 1500, band: 220 },
  // 메시가 없는 갈래는 맨 끝에 둔다. TreeField가 메시의 차례로 갈래를 찾는다
  scrub: { at: 0, band: 0 },
} as const
export type FarKind = keyof typeof FAR
export const FAR_KINDS = Object.keys(FAR) as FarKind[]

export interface TreeBlock extends Omit<InstanceBlock, 'proto'> {
  kind: Uint16Array
  far: Uint16Array
  /** 가로수와 공원 나무면 true */
  street?: boolean
}

export const farIndex = (k: FarKind) => FAR_KINDS.indexOf(k)

/** 타일 남서쪽 모서리의 three 좌표. 타일은 여기서 동쪽(+x)과 북쪽(-z)으로 1000m */
export const tileOrigin = (id: string) => ({ x: (Number(id.slice(1, 3)) - 9) * 1000, z: -(Number(id.slice(5, 7)) - 9) * 1000 })

/** 색 곱수(0~2)를 InstanceField의 제곱근 부호로 적는다. */
export const encodeTint = (r: number, g: number, b: number) => [r, g, b].map((v) => Math.round(Math.sqrt(Math.min(1, Math.max(0, v / 2))) * 255))
