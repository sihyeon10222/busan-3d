import * as TSL from 'three/tsl'
import { Fn, If, cameraPosition, exp, float, positionWorld, smoothstep, uniform, vec3, type N } from './tsl'
import { bakedSun, besideWall, world } from './world'

const { acos } = TSL as unknown as Record<string, N>

/**
 * 먼 유리를 다듬는 스위치 둘(0이면 끔). 셈만 하고 그림을 읽지 않아 모든 단계에서 켠다.
 * paneSky = 화소 몇 개로 작아진 창의 밝기: 커튼과 얇은 블라인드에 든 볕과 겹유리의 반사. 없으면 볕 든 흰 벽에 검은 구멍이 뚫린 것처럼 보인다.
 * paneTurn = 면과 창 묶음마다 다른 기울기. 비친 하늘과 해의 번쩍임이 면마다, 묶음마다 갈린다
 */
export const paneSky = uniform(1)
export const paneTurn = uniform(1)

/** 창 칸이 화소 14개일 때부터 다듬기 시작해 4개에서 온전하다. 그보다 가까운 창은 방과 깊이를 그린다 */
export const SMALL = { from: 0.07, to: 0.25 } as const
export const smallPane = (cellsPerPixel: N): N => smoothstep(SMALL.from, SMALL.to, cellsPerPixel).mul(paneSky)

/** 볕 든 커튼과 바닥이 유리 밖으로 되돌리는 몫(반사율). 사진의 볕 든 흰 벽에 뚫린 창은 벽의 1/10~1/6 밝기다(aerial_12, 14) */
export const SHEER = [0.05, 0.055, 0.06] as const
/** 겹유리는 면이 넷이라 한 장의 두 배 가까이 되비춘다 */
export const DOUBLE_GLAZING = 1.6
/** 기울기의 폭(rad): 면마다, 화소만 한 창 묶음마다 */
export const TURN = { wall: 0.02, cluster: 0.03 } as const
/** 먼 창 묶음의 세로 길이(가로의 몇 배인가) */
export const PANE_TALL = 5
/** 먼 벽의 세로줄: 창 칸이 화소의 몇 배로 작아질 때 켜지는지와 밝기의 폭 */
export const LANES = { from: 0.3, to: 0.9, span: 0.5 } as const

/**
 * 먼 곳의 번쩍임(0이면 끔). 곧게 선 유리는 해보다 낮은 자리에서만 해를 되비춰, 하늘에서 본 도시에는 반짝이는 것이 하나도 없었다.
 * 사진에는 아래를 밀어 연 창(위로 10~30도 기운다)과 옥상의 스테인리스 물탱크·환기통이 점점이 번쩍인다.
 * 그런 면은 화소보다 작고 해의 상은 눈부시므로, 반사광으로 그리면 시간 누적에서 평균되어 사라진다.
 * 바다의 윤슬처럼 해를 되비추는 각도의 면이 그 칸에 있을 확률로 점을 켠다. 카메라가 움직이면 각도가 바뀌어 켜지는 칸이 달라진다
 */
export const townFlash = uniform(1)
/**
 * 칸이 켜질 가장 큰 확률, 면이 기운 정도의 퍼짐(rad), 화면에서의 밝기(노출을 곱한 값). 원통 물탱크와 둥근 환기통은 거의 모든 방향의 면이 있어 퍼짐이 넓다.
 * 볕 든 흰 벽이 1쯤이라 그보다 훨씬 밝아야 시간 누적을 지나도 점으로 남는다
 */
export const FLASH = {
  sash: { most: 0.028, spread: 0.36, peak: 12 },
  tank: { most: 0.045, spread: 0.6, peak: 12 },
} as const

/**
 * 번쩍이는 면(연 창 한 짝, 물탱크의 한 줄)은 칸의 한 조각이다. 칸이 화소 여럿을 덮는 거리에서 칸을 통째로 켜면 지름 4~6화소의 흰 눈송이가 된다.
 * 칸 하나가 내는 빛의 양을 거리와 상관없이 같게 두려고, 덮는 화소 수만큼 밝기를 나눈다. size = 칸이 화소 몇 개까지 온 밝기인지
 */
export const SPARK = { size: 1.4 } as const
/** 칸 / 화소에서 정하는 밝기의 몫(0~1). 셰이더와 같은 식의 숫자판 */
export const sparkShare = (cellsPerPixel: number) => Math.min(1, (cellsPerPixel * SPARK.size) ** 2)
/** 번쩍임에 곱하는 몫 */
export const sparkOf = (cellsPerPixel: N): N => float(cellsPerPixel).mul(SPARK.size).pow(2).min(1)

/** 면의 바른 방향과 해를 되비추는 방향 사이의 각(rad)에서 칸이 켜질 확률 */
export const flashChance = (angle: number, kind: keyof typeof FLASH) => FLASH[kind].most * Math.exp(-0.5 * (angle / FLASH[kind].spread) ** 2)

/** 번쩍이는 칸의 발광. facing = 면의 바른 방향(세계), roll = 칸의 난수(0~1), amount = 그 화소에서 그런 면이 차지하는 몫 */
export const sunFlash = (facing: N, roll: N, amount: N, kind: keyof typeof FLASH): N =>
  Fn(() => {
    const { most, spread, peak } = FLASH[kind]
    const n = vec3(facing).toVar()
    const sun = vec3(world.sunDir).toVar()
    const half = cameraPosition.sub(positionWorld).normalize().add(sun).normalize()
    const angle = acos(n.dot(half).clamp(-1, 1))
    const chance = exp(angle.div(spread).pow(2).mul(-0.5)).mul(most).toVar()
    const share = float(amount).mul(townFlash).mul(world.sunUp).mul(world.night.oneMinus()).toVar()
    const luck = float(roll).toVar()
    const at = vec3(besideWall).toVar()
    const out = vec3(0).toVar()
    If(luck.lessThan(chance).and(share.greaterThan(0.01)).and(n.dot(sun).greaterThan(0.02)), () => {
      const tint = vec3(world.hazeSun).div(vec3(0.66, 0.84, 1))
      // 확률의 끝에 걸린 칸은 어둡게 두어 카메라가 움직일 때 툭 켜지지 않는다
      const edge = smoothstep(0.6, 1, luck.div(chance)).oneMinus()
      out.assign(tint.div(tint.y.max(1e-5)).mul(bakedSun(at)).mul(edge).mul(share).mul(peak).div(world.exposure))
    })
    return out
  })()
