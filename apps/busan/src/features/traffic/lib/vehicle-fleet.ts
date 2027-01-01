import { Group, type Material } from 'three/webgpu'
import { pickLevels } from './vehicle-levels'
import type { VehicleModel } from './vehicle-models'
import { FLAG, VehicleStream } from './vehicle-stream'

/** 실시간 그림자를 드리우는 거리(m). 그 밖에서는 화면의 한 화소도 되지 않는다 */
export const CAST = 260

/** 차 한 대를 어떻게 그릴지 */
export interface Pose {
  now: Float32Array
  old: Float32Array
  pitch: number
  /** 굴러간 거리(m)와 앞바퀴를 꺾은 각 */
  roll: number
  steer: number
  /** 앞길(전조등이 닿는 곳)의 기울기. 언덕마루에서는 차의 기울기와 달라 빛 웅덩이가 길에 잘린다 */
  slope?: number
  /** 보이는 몫(0~1). 차로 끝과 카메라 코앞에서 준다 */
  alpha: number
  brake: boolean
  /** 세워 둔 차. 전조등과 미등, 택시 표시등을 끈다 */
  parked?: boolean
}

/** 그림자는 승용차 꼴과 상자 꼴 둘을 늘이고 줄여 쓴다. 원형마다 그리면 그림자 세 장에 서른 번을 더 그린다 */
const SHADOWS = ['sedan2', 'bus2']

/**
 * 원형 x 단계마다 그리기 한 번.
 * 단계가 바뀌는 중이거나 옅어지는 차만 점무늬 재질로 따로 그린다. 화소를 버리는 재질은 가려진 면까지 칠하기 때문이다.
 * 그림자는 어느 단계의 차든 먼 상자 하나가 대신 드리운다.
 */
export class VehicleFleet {
  readonly group = new Group()
  private solid: VehicleStream[][]
  private dither: VehicleStream[][]
  private shadows: VehicleStream[]
  private all: VehicleStream[]
  private pick = [0, 0, 0, 0]
  /** 큰 차일수록 멀리서도 크게 보인다 */
  private bulk: number[]
  /** 원형마다 쓸 그림자 꼴과 그 배율(길이, 높이, 폭) */
  private cast: { shape: number; scale: [number, number, number] }[]

  /** solid = 가까운 단계 셋, far = 그 밖의 단계 */
  constructor(models: VehicleModel[], solid: Material, far: Material, dither: Material, shadow: Material) {
    const make = (m: Material, tag: string, rest = m) =>
      models.map((q) => q.lods.map((g, i) => new VehicleStream(g, i > 2 ? rest : m, `car-${tag}-${q.name}-${i}`, false, i > 2 ? 128 : 24)))
    this.solid = make(solid, 'solid', far)
    this.dither = make(dither, 'dither')
    const shapes = SHADOWS.map((n) => models.find((m) => m.name === n)!)
    this.shadows = shapes.map((m) => new VehicleStream(m.lods[3], shadow, `car-shadow-${m.name}`, true, 128))
    this.cast = models.map((m) => {
      const shape = m.size[2] > 2.2 ? 1 : 0
      const of = shapes[shape].size
      // 자세한 단계의 차체가 제 그림자 상자에 묻혀 얼룩지지 않게 조금 줄인다
      return { shape, scale: [(m.size[0] / of[0]) * 0.96, (m.size[2] / of[2]) * 0.94, (m.size[1] / of[1]) * 0.92] }
    })
    this.all = [...this.solid.flat(), ...this.dither.flat(), ...this.shadows]
    this.bulk = models.map((m) => Math.sqrt(Math.max(...m.size) / 4.7))
    this.group.name = 'traffic'
    this.group.add(...this.all.map((s) => s.mesh))
  }

  begin() {
    for (const s of this.all) s.begin()
  }

  /** 그림자만 넣는다. 화면 밖의 차도 그림자는 화면에 들 수 있다 */
  shade(kind: number, p: Pose) {
    const { shape, scale } = this.cast[kind]
    this.shadows[shape].push(p.now, p.now, p.pitch, scale[0], scale[1], scale[2], NONE, 0)
  }

  /** distance = 화각과 품질을 셈한 거리(m) */
  push(kind: number, p: Pose, color: ArrayLike<number>, distance: number) {
    const flags = (p.brake ? FLAG.brake : 0) + (p.parked ? FLAG.parked : 0)
    let n = pickLevels(distance / this.bulk[kind], this.pick)
    // 나머지 몫을 그리는 단계는 옅어질수록 도리어 짙어진다. 옅어지는 차는 두 단계를 섞지 않고 하나만 그린다
    if (n === 2 && p.alpha < 1) {
      if (this.pick[1] < 0.5) this.pick[0] = this.pick[2]
      this.pick[1] = 1
      n = 1
    }
    for (let i = 0; i < n; i++) {
      const show = this.pick[i * 2 + 1] * p.alpha
      const set = show === 1 ? this.solid : this.dither
      set[kind][this.pick[i * 2]].push(p.now, p.old, p.pitch, p.roll, p.steer, show, color, flags)
    }
  }

  end() {
    for (const s of this.all) s.end()
  }
}

const NONE = [0, 0, 0]
