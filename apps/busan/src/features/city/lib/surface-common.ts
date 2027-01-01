import { Vector3 } from 'three/webgpu'
import { cameraPosition, float, mix, positionWorld, select, smoothstep, uniform, vec3, type N } from '../../../shared/tsl/tsl'
import { maps } from '../../../shared/tsl/world'

/** 젖은 모래의 거칠기. 더 매끄러우면 늦은 오후에 파란 하늘을 또렷이 비춰 물가를 따라 보랏빛 띠가 선다 */
export const WET_SAND_ROUGH = 0.45

export const yes = (c: N) => select(c, float(1), float(0))
export const near = (a: number, b: number) => smoothstep(a, b, positionWorld.sub(cameraPosition).length()).oneMinus()
/** 세계 좌표의 노이즈. scale은 Blender Noise의 Scale(1/m), 채널마다 기본 칸 수가 다르다. */
export const noise = (ch: 'x' | 'y' | 'z' | 'w', p: N, scale: number) => maps.noise.sample(p.mul(scale / { x: 4, y: 4, z: 8, w: 32 }[ch]))[ch]

/**
 * 도시 모래에 곱하는 색(끄려면 1). 해가 2배가 된 뒤 화면 값이 (250, 238, 224)로 떠서 구역의 모래(zones/lib/sand-material.ts의 sandTone)와
 * 경계가 졌다. 사진의 볕 든 모래는 (210, 186, 162)쯤이다
 */
export const citySandTone = uniform(new Vector3(0.6, 0.56, 0.52))
export const toned = (c: N, sand: N): N => c.mul(mix(vec3(1), citySandTone, sand))

/** 가파른 자연 사면: 층이 진 바위 */
export const bedrock = (P: N, n1: N, n2: N): N => {
  const bed = P.y
    .mul(1.15)
    .add(noise('x', P.xz, 0.05).mul(11))
    .add(n1.mul(4))
    .sin()
  return vec3(0.125, 0.108, 0.088)
    .mul(n1.mul(0.75).add(0.42).add(n2.mul(0.35)))
    .mul(bed.mul(0.14).add(0.86))
}
