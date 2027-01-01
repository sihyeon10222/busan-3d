import { Mesh, type Group } from 'three/webgpu'
import type { CampusContext } from '../../../shared/lib/feature'
import { step, vec3 } from '../../../shared/tsl/tsl'
import { world } from '../../../shared/tsl/world'
import type { LightPoints } from '../../../shared/scene/light-points'
import { Shape } from './shape'
import { createSolidMaterial } from './solid-material'

/** 둥근 창의 반지름(m)과, 밤에 불이 켜진 창의 몫 */
const PORT = 0.2
const ON = 0.55

/**
 * 실습선의 밤: 갑판등과 돛대 등의 빛무리, 현측의 둥근 창. 갑판등이 면을 비추는 것은 campus가 맡는다(props의 addLamps).
 * 자리는 배의 형상(scripts/kit/ship.py)이 정한 것이다. lamps = x, y, z, 세기 / ports = x, y, z, 바깥 방향(x, z) / riding = x, y, z
 */
export const createShipLamps = (ctx: CampusContext, at: { lamps: number[][]; ports: number[][]; riding: number[][] }, lights: LightPoints, root: Group) => {
  const s = new Shape()
  at.ports.forEach(([x, y, z, nx, nz], i) => {
    const rim = { color: [0.5, 0.42, 0.24], rough: 0.35, metal: 0.8 }
    // 창마다의 임의 값. 밤에 켜질지와 밝기를 정한다
    const pane = { color: [0.016, 0.02, 0.024], rough: 0.08, key: 0.02 + 0.98 * ((i * 0.618034) % 1) }
    const n = 14
    const dot = (a: number, r: number, out: number): [number, number, number] => [
      x + nx * out + Math.cos(a) * r * -nz,
      y + Math.sin(a) * r,
      z + nz * out + Math.cos(a) * r * nx,
    ]
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2
      const b = ((k + 1) / n) * Math.PI * 2
      s.quad(dot(a, PORT + 0.05, 0.012), dot(a, PORT, 0.03), dot(b, PORT, 0.03), dot(b, PORT + 0.05, 0.012), rim)
      if (k % 2 === 0) s.quad(dot(0, 0, 0.02), dot(b + (b - a), PORT, 0.02), dot(b, PORT, 0.02), dot(a, PORT, 0.02), pane)
    }
  })
  const material = createSolidMaterial(ctx, 'life-ports', (_, key) =>
    vec3(1, 0.8, 0.52)
      .mul(step(1 - ON, key))
      .mul(key.mul(1.7))
      .mul(world.night)
      .div(world.exposure),
  )
  material.side = 2
  const mesh = new Mesh(s.build(), material)
  mesh.name = 'life-ports'
  mesh.receiveShadow = true
  root.add(mesh)
  return {
    update() {
      const night = ctx.night()
      if (night < 0.05) return
      for (const [x, y, z, power] of at.lamps) lights.push(x, y, z, 0.13, [1, 0.9, 0.7], (1.6 + power * 2.2) * night)
      for (const [x, y, z] of at.riding) lights.push(x, y, z, 0.16, [1, 0.95, 0.85], 4.6 * night)
    },
  }
}
