import {
  type Data3DTexture,
  LinearFilter,
  NodeMaterial,
  QuadMesh,
  RenderTarget3D,
  RendererUtils,
  RepeatWrapping,
  UnsignedByteType,
  type WebGPURenderer,
} from 'three/webgpu'
import { hash3 } from '../../../shared/tsl/math'
import { Fn, dot, float, floor, fract, max, min, mix, uint, uniform, uv, uvec3, vec3, vec4, type N } from '../../../shared/tsl/tsl'

/** 칸 번호를 되풀이 주기 안으로 접은 난수 셋(-1~1) */
const corner = (cell: N, period: number, salt: number): N => {
  const c = cell.add(period).mod(period)
  return hash3(uvec3(uint(c.x).add(uint(salt)), uint(c.y), uint(c.z)))
    .mul(2)
    .sub(1)
}

/** 이음매 없는 3차원 기울기 잡음(-1~1쯤) */
const gradient = (p: N, period: number, salt: number): N => {
  const q = p.mul(period).toVar()
  const i = floor(q).toVar()
  const f = q.sub(i).toVar()
  const u = f
    .mul(f)
    .mul(f)
    .mul(f.mul(f.mul(6).sub(15)).add(10))
    .toVar()
  const at = (x: number, y: number, z: number): N => dot(corner(i.add(vec3(x, y, z)), period, salt), f.sub(vec3(x, y, z)))
  const row = (y: number, z: number): N => mix(at(0, y, z), at(1, y, z), u.x)
  return mix(mix(row(0, 0), row(1, 0), u.y), mix(row(0, 1), row(1, 1), u.y), u.z)
}

/** 이음매 없는 3차원 세포 잡음. 세포 한가운데가 1, 경계가 0 */
const cells = (p: N, period: number, salt: number): N => {
  const q = p.mul(period).toVar()
  const i = floor(q).toVar()
  const f = q.sub(i).toVar()
  const d = float(8).toVar()
  for (let z = -1; z <= 1; z++)
    for (let y = -1; y <= 1; y++)
      for (let x = -1; x <= 1; x++) {
        const o = vec3(x, y, z)
        const at = o.add(corner(i.add(o), period, salt).mul(0.5).add(0.5)).sub(f)
        d.assign(min(d, dot(at, at)))
      }
  return d.sqrt().oneMinus().clamp(0, 1)
}

/**
 * 구름의 결. 받는 자료 없이 GPU가 처음 한 번 그린다(128 세제곱에 8MB, 수십 ms).
 * r = 뭉게구름의 덩어리(기울기 잡음을 세포로 부풀린 것), g·b·a = 점점 잔 세포 잡음
 */
export const createCloudNoise = (renderer: WebGPURenderer, size: number) => {
  const rt = new RenderTarget3D(size, size, size, { type: UnsignedByteType, depthBuffer: false })
  const t = rt.texture as Data3DTexture
  t.name = 'cloud-noise'
  t.minFilter = t.magFilter = LinearFilter
  t.wrapS = t.wrapT = t.wrapR = RepeatWrapping
  t.generateMipmaps = false
  const slice = uniform(0)
  const m = new NodeMaterial()
  m.name = 'cloud-noise'
  m.fragmentNode = Fn(() => {
    const p = fract(vec3(uv(), slice)).toVar()
    const billow = gradient(p, 4, 11)
      .add(gradient(p, 8, 23).mul(0.5))
      .add(gradient(p, 16, 37).mul(0.25))
      .add(gradient(p, 32, 41).mul(0.12))
      .mul(0.62)
      .add(0.5)
      .toVar()
    const w4 = cells(p, 4, 101).toVar()
    const w8 = cells(p, 8, 211).toVar()
    const w16 = cells(p, 16, 307).toVar()
    const w32 = cells(p, 32, 401).toVar()
    const lump = w4.mul(0.6).add(w8.mul(0.28)).add(w16.mul(0.12)).toVar()
    // 세포의 볼록함으로 기울기 잡음의 아래쪽을 들어 올리면 꽃양배추처럼 둥근 덩어리가 된다
    const shape = billow
      .sub(lump.oneMinus().mul(0.62))
      .div(max(lump.oneMinus().mul(0.62).oneMinus(), 0.05))
      .clamp(0, 1)
    return vec4(mix(shape, lump, 0.45), w8.mul(0.62).add(w16.mul(0.26)).add(w32.mul(0.12)), w16.mul(0.65).add(w32.mul(0.35)), billow.clamp(0, 1))
  })()
  const quad = new QuadMesh(m)
  const state = RendererUtils.resetRendererState(renderer, {} as never)
  for (let i = 0; i < size; i++) {
    slice.value = (i + 0.5) / size
    renderer.setRenderTarget(rt, i)
    quad.render(renderer)
  }
  RendererUtils.restoreRendererState(renderer, state)
  m.dispose()
  return t
}
