/** 구역 영역 [서, 남, 동, 북](동, 북 좌표) */
export type Bounds = readonly [number, number, number, number]

/** 켜기 시작하는 높이(three y, m). 이 위부터 높이 차를 rise배로 친다 */
const LOW = 40

/** 구역 영역까지의 거리(m). p는 three 좌표(z = -북)이고 높이는 LOW 위부터 rise배로 친다 */
export const reach = ([west, south, east, north]: Bounds, p: { x: number; y: number; z: number }, rise = 1) =>
  Math.hypot(Math.max(west - p.x, 0, p.x - east), Math.max(south + p.z, 0, -p.z - north), Math.max(0, p.y - LOW) * rise)

export interface Gate {
  /** 켜는 거리(m) */
  enter: number
  /** 켠 거리의 이만큼 밖으로 나가야 끈다 */
  leave: number
  /** 발밑의 땅에서 이 높이(m) 위로는 켜지 않는다. 없으면 거리만 본다 */
  ceiling?: number
}

/** 한도를 이만큼 넘어야 끈다. 한도 높이에서 오르내릴 때 켜졌다 꺼졌다 하지 않게 한다 */
const SLACK = 1.25

/** 켜도 되는 자리인지. d = reach로 잰 거리, height = 발밑의 땅에서 잰 높이 */
export const mayEnter = (g: Gate, d: number, height: number, enter = g.enter) => d < enter && height < (g.ceiling ?? Infinity)

/** 꺼야 하는 자리인지 */
export const mustLeave = (g: Gate, d: number, height: number) => d > g.enter * g.leave || height > (g.ceiling ?? Infinity) * SLACK

/**
 * 구역을 받기 시작하는 거리. 버리는 거리(forget, 기기 단계가 정한다)보다 안쪽이어야 한다.
 * 밖이면 그 사이에 머무는 동안 받자마자 버리고 다시 받기를 되풀이한다(휴대폰 단계의 전포 상공에서 30초에 2,672번)
 */
export const fetchWithin = (fetch: number, forget: number) => Math.min(fetch, forget * 0.85)
