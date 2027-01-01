import type { Scene } from 'three/webgpu'

/** 감출 자리 [동, 북, 반지름] */
export type Berth = [number, number, number]

type Hide = (list: Berth[], on: boolean) => void

/**
 * 구역이 켜진 동안(on) 정해진 자리에 댄 배를 감춘다. 북항에서는 크루즈선 모델과 겹치거나 다리를 가로막는 배다(원본도 구역을 켜면 뺐다).
 * 감추는 일은 항만 기능(props/lib/harbor.ts)이 내놓은 userData.hide가 한다.
 */
export class HiddenBerths {
  private want = false
  private done = false
  private tries = 0

  constructor(
    private scene: Scene,
    private berths: Berth[],
  ) {}

  get on() {
    return this.want
  }

  set on(v: boolean) {
    this.want = v
    this.apply()
  }

  /** 항만 기능은 구역보다 늦게 켜질 수 있어 찾을 때까지 가끔 다시 본다 */
  update() {
    if (this.want !== this.done && this.tries++ % 30 === 0) this.apply()
  }

  private apply() {
    if (this.want === this.done || !this.berths.length) return
    const hide = this.scene.getObjectByName('giants')?.userData.hide as Hide | undefined
    if (!hide) return
    hide(this.berths, this.want)
    this.done = this.want
  }
}
