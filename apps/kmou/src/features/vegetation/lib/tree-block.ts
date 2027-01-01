import type { InstanceBlock } from '../../../shared/scene/instance-field'

/**
 * 먼 단계의 갈래: 가로수, 공원과 숲의 나무(덮개가 없어 그림이 사라지면 빈 땅이 되므로 가장 멀리까지 남긴다), 숲 바닥과 가장자리의 떨기나무, 숲 속의 덤불과 산울타리(먼 단계 없음)
 */
export const FAR = {
  street: { at: 2300, band: 260 },
  lone: { at: 3200, band: 260 },
  shrub: { at: 900, band: 120 },
  // 메시가 없는 갈래는 맨 끝에 둔다. TreeField가 메시의 차례로 갈래를 찾는다
  none: { at: 0, band: 0 },
} as const
export type FarKind = keyof typeof FAR
export const FAR_KINDS = Object.keys(FAR) as FarKind[]

export interface TreeBlock extends Omit<InstanceBlock, 'proto'> {
  kind: Uint16Array
  far: Uint16Array
}

/** 종류 번호에 더해 둔 표시: 이 나무 둘레에는 덤불을 세우지 않는다(길이나 건물에 걸린다). scripts/build_trees.py의 NOSHRUB */
export const NO_SHRUB = 256
/** 색의 넷째 값에 더해 둔 표시: 이웃 나무에 옆이 막힌 숲 나무. scripts/build_trees.py의 WOODS */
export const IN_WOODS = 128
