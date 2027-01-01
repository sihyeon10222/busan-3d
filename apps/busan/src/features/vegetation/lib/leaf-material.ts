import { DoubleSide, MeshPhysicalNodeMaterial, PhysicalLightingModel } from 'three/webgpu'
import { positionViewDirection } from 'three/tsl'
import { dot, float, normalView, pow, saturate, vec3, type N } from '../../../shared/tsl/tsl'

interface Light {
  lightDirection: N
  lightColor: N
  reflectedLight: { directDiffuse: N }
}

/** 원본 잎 재질: 확산 0.68 + 투과 0.32, 투과한 빛은 (1.25, 1.3, 0.7)배로 누레진다. */
const THROUGH = 0.32
/** 빽빽한 숲의 수관에서 보는 방향과 상관없이 새어 나오는 몫 */
export const SEEP = 0.12

/** 잎 무더기의 햇빛. 앞면은 넓게 감싸는 확산, 뒷면은 잎을 뚫고 나온 빛이고 해를 마주 볼 때 가장 밝다. */
class LeafLighting extends PhysicalLightingModel {
  constructor(
    private albedo: N,
    private open: N,
    private glow: N,
    private seep: N,
  ) {
    super()
  }

  override direct({ lightDirection, lightColor, reflectedLight }: Light) {
    const nl = dot(normalView, lightDirection).toVar()
    // 잎은 저마다 다른 쪽을 보므로 경계가 둥근 공보다 부드럽다
    const front = saturate(nl.add(0.22).div(1.22))
    const toward = pow(saturate(dot(positionViewDirection, lightDirection.negate())), 5)
    // 속이 빽빽해 뚫고 나오는 빛은 적다. 크게 잡으면 역광의 산비탈이 노랗게 뜬다
    const back = saturate(nl.negate().add(0.45).div(1.45)).mul(toward.mul(this.glow).add(this.seep))
    const c = this.albedo.mul(front.mul(1 - THROUGH)).add(this.albedo.mul(vec3(1.25, 1.3, 0.7)).mul(back.mul(THROUGH)))
    reflectedLight.directDiffuse.addAssign(vec3(lightColor).mul(c).mul(this.open).div(Math.PI))
  }
}

/** 나무 재질의 바탕. albedo와 open(수관 속으로 해가 드는 정도)은 화소 노드. */
export class LeafMaterial extends MeshPhysicalNodeMaterial {
  private leafAlbedo: N = vec3(0.05)
  private leafOpen: N = vec3(1)
  private leafGlow: N = float(0.5)
  private leafSeep: N = float(SEEP)

  constructor(name: string) {
    super({ side: DoubleSide })
    this.name = name
    // 앞뒤를 뒤집지 않는다. 음영 법선은 카드가 아니라 수관의 둥근 면을 따른다
    this.forceSinglePass = true
  }

  /** glow = 해를 마주 볼 때 잎이 환해지는 정도, seep = 어느 쪽에서 보든 잎을 비치고 나오는 몫 */
  paint(albedo: N, open: N, glow: N, seep: N = float(SEEP)) {
    this.leafGlow = glow
    this.leafSeep = seep
    this.leafAlbedo = albedo
    this.leafOpen = open
    this.colorNode = albedo
  }

  override setupLightingModel() {
    return new LeafLighting(this.leafAlbedo, this.leafOpen, this.leafGlow, this.leafSeep) as never
  }
}
