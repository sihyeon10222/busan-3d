import type { Vector3 } from 'three/webgpu'
import type { InstanceBlock, InstanceField } from '../../../shared/scene/instance-field'

/** 일을 줄에 세운다. 한 프레임에 조금씩 처리해 멈춤을 막는다(index.ts) */
export type Later = (key: string, job: () => void) => void

/** 도시 전체의 점을 파일 하나로 들고, 카메라 둘레의 타일만 InstanceField에 올린다. 타일의 상세 단계와 상관없이 보인다. */
export class TileStream {
  private shown = new Set<string>()
  private rects: { id: string; x: number; z: number }[]

  constructor(
    readonly field: InstanceField,
    ids: string[],
    private reach: number,
    private block: (id: string, x0: number, z0: number) => InstanceBlock,
    private later: Later,
  ) {
    this.rects = ids.map((id) => ({ id, x: (Number(id.slice(1, 3)) - 9) * 1000, z: -(Number(id.slice(5, 7)) - 9) * 1000 }))
  }

  update(eye: Vector3, scale: number) {
    const far = this.reach * scale
    for (const { id, x, z } of this.rects) {
      const d = Math.hypot(Math.max(x - eye.x, 0, eye.x - x - 1000), Math.max(z - 1000 - eye.z, 0, eye.z - z), Math.max(0, eye.y - 60))
      const has = this.shown.has(id)
      if (!has && d < far) {
        this.shown.add(id)
        this.later(this.field.group.name, () => this.shown.has(id) && this.field.add(id, this.block(id, x, z)))
      } else if (has && d > far + 250) {
        this.shown.delete(id)
        this.field.remove(id)
      }
    }
  }
}
