import { ClampToEdgeWrapping, Data3DTexture, LinearFilter, RGBAFormat, UnsignedByteType } from 'three/webgpu'
import type { Container } from '../../../shared/lib/container'
import { hash3 } from '../../../shared/tsl/math'
import {
  Fn,
  dot,
  float,
  log2,
  max,
  mix,
  screenCoordinate,
  screenUV,
  smoothstep,
  texture3D,
  uint,
  uniform,
  uvec3,
  vec2,
  vec3,
  vec4,
  type N,
} from '../../../shared/tsl/tsl'
import { world } from '../../../shared/tsl/world'
import { film } from './film'

const lut = (data: Uint8Array, n: number) => {
  const t = new Data3DTexture(data as Uint8Array<ArrayBuffer>, n, n, n)
  t.format = RGBAFormat
  t.type = UnsignedByteType
  t.minFilter = t.magFilter = LinearFilter
  t.wrapS = t.wrapT = t.wrapR = ClampToEdgeWrapping
  t.needsUpdate = true
  return t
}

/** 선형 장면색 -> 흰빛 맞추기 -> 노출 -> Blender AgX(3차원 표) -> 시간대의 현상 -> 비네트와 알갱이 -> 화면 값(sRGB). */
export const createGrade = (look: Container) => {
  const { size, range } = look.head.lut as { size: number; range: [number, number] }
  const soft = lut(look.data.lut_mhc as Uint8Array, size)
  const hard = lut(look.data.lut_hc as Uint8Array, size)
  const frame = uniform(0).onFrameUpdate(({ frameId }: { frameId: number }) => frameId % 251)
  return Fn(([c]: N[]) => {
    const seen = max(world.whiteBalance.mul(c.rgb), 0).mul(vec3(film.balance)).mul(world.exposure).toVar()
    // 렌즈 가장자리의 어두워짐은 필름에 닿는 빛에 걸린다. 화면 값에 곱하면 구석이 회색으로 뜬다
    const p = screenUV.sub(0.5).mul(vec2(2, 1.7))
    const r2 = dot(p, p)
    seen.mulAssign(float(1).add(r2.mul(0.075)).pow(-2))
    const s = log2(max(seen, 2 ** range[0]))
      .sub(range[0])
      .div(range[1] - range[0])
      .clamp(0, 1)
    const at = s.mul((size - 1) / size).add(0.5 / size)
    const g = mix(texture3D(soft, at).level(0).rgb, texture3D(hard, at).level(0).rgb, world.contrast).toVar()
    const y = dot(g, vec3(0.2126, 0.7152, 0.0722)).toVar()
    g.assign(mix(vec3(y), g, film.saturation))
    g.mulAssign(mix(vec3(film.shadow), vec3(film.light), smoothstep(0.15, 0.75, y)))
    // 양 끝은 두고 가운데만 세운다
    g.addAssign(g.sub(0.45).mul(film.contrast.sub(1)).mul(g.mul(g.oneMinus()).mul(4)))
    // 알갱이는 가운데 밝기에서 가장 보이고 흰 곳과 검은 곳에서 사라진다. 세모꼴로 흩어 띠도 함께 지운다
    const h = hash3(uvec3(uint(screenCoordinate.x), uint(screenCoordinate.y), uint(frame))).toVar()
    const tri = h.x.add(h.y).sub(1)
    g.addAssign(tri.mul(film.grain.mul(y.mul(y.oneMinus()).mul(3).add(0.25)).add(1 / 255)))
    return vec4(g.clamp(0, 1), 1)
  }) as N
}
