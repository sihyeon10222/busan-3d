import { ClampToEdgeWrapping, Data3DTexture, LinearFilter, RGBAFormat, UnsignedByteType } from 'three/webgpu'
import type { Container } from '../../../shared/lib/container'
import { Fn, fract, float, log2, max, screenCoordinate, screenUV, sin, dot, texture3D, vec2, vec3, vec4, type N } from '../../../shared/tsl/tsl'
import { world } from '../../../shared/tsl/world'

const lut = (data: Uint8Array, n: number) => {
  const t = new Data3DTexture(data as Uint8Array<ArrayBuffer>, n, n, n)
  t.format = RGBAFormat
  t.type = UnsignedByteType
  t.minFilter = t.magFilter = LinearFilter
  t.wrapS = t.wrapT = t.wrapR = ClampToEdgeWrapping
  t.needsUpdate = true
  return t
}

/**
 * 선형 장면색 -> 화이트밸런스 -> 노출 -> 색 보정 표(3차원) -> 화면 값(sRGB).
 * 표는 Blender AgX에 사진 통계로 맞춘 밝기 곡선과 채도를 걸어 구운 한 장이다(scripts/web/bake_light.py look).
 */
export const createGrade = (look: Container) => {
  const { size, range } = look.head.lut as { size: number; range: [number, number] }
  const table = lut(look.data.lut_photo as Uint8Array, size)
  return Fn(([c]: N[]) => {
    const lin = max(world.whiteBalance.mul(c.rgb), 0).mul(world.exposure)
    const s = log2(max(lin, 2 ** range[0]))
      .sub(range[0])
      .div(range[1] - range[0])
      .clamp(0, 1)
    const at = s.mul((size - 1) / size).add(0.5 / size)
    const g = texture3D(table, at).level(0).rgb.toVar()
    const p = screenUV.sub(0.5).mul(2)
    g.mulAssign(float(1).sub(max(p.x.mul(p.x).add(p.y.mul(p.y).mul(0.8)).sub(0.35), 0).mul(0.055)))
    // 띠가 생기지 않게 반 단계의 잡음을 섞는다
    const n = fract(sin(dot(screenCoordinate.xy, vec2(12.9898, 78.233))).mul(43758.5453))
      .sub(0.5)
      .div(255)
    return vec4(vec3(g.add(n)), 1)
  }) as N
}
