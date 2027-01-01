import { DoubleSide, MeshPhysicalNodeMaterial, PhysicalLightingModel } from 'three/webgpu'
import { positionViewDirection } from 'three/tsl'
import { dot, float, mix, normalView, normalize, pow, saturate, vec3, type N } from '../../../shared/tsl/tsl'
import { nightFill } from '../../../shared/tsl/lamps'
import { lum } from '../../../shared/tsl/math'
import { LAMP_COLOR, world } from '../../../shared/tsl/world'

interface Light {
  lightDirection: N
  lightColor: N
  reflectedLight: { directDiffuse: N; directSpecular: N }
}

export interface LeafPaint {
  /** 반사율(선형) */
  albedo: N
  /** 화면을 보는 쪽으로 돌린, 잎 한 장 한 장의 앞(시점 공간). 해는 이것으로 받는다. 재질의 normalNode는 수관의 부드러운 면이고 하늘빛이 읽는다 */
  leaf: N
  /** 해가 드는 정도(0~1). 그림자 그림이 못 보는 수관 속의 어두움 */
  sun: N
  /** 하늘이 보이는 정도(0~1) */
  sky: N
  /** 잎이 빛을 통과시키는 정도 */
  through: N
  /** 밀랍질의 윤기 */
  gloss: N
  /** 눈앞이면 0, 잎 한 장이 화소보다 작아지는 거리면 1. 잎마다의 밝고 어두움이 둥근 수관의 명암으로 뭉개진다 */
  blur: N
  /** 정점에서 센 가로등 빛의 세기(shared/tsl/lamps의 lampOnLeaves) */
  lamps: N
}

/** 잎을 뚫고 나온 빛은 붉은 쪽과 푸른 쪽을 잎이 먹어 노란 풀빛이 된다. 물든 잎은 제 색이 더 짙어진다 */
export const glowOf = (albedo: N): N => albedo.mul(vec3(1.32, 1.42, 0.5)).add(albedo.mul(albedo).mul(vec3(1.6, 1.2, 0)))

/** 잎 하나가 받는 햇빛: 해를 보는 면의 확산과 윤기, 등진 면으로 새어 나온 빛. */
class LeafLighting extends PhysicalLightingModel {
  constructor(private p: LeafPaint) {
    super()
  }

  override direct({ lightDirection, lightColor, reflectedLight }: Light) {
    const { albedo, leaf, sun, through, gloss, blur } = this.p
    const nl = dot(leaf, lightDirection).toVar()
    const round = dot(normalView, lightDirection).toVar()
    // 잎은 저마다 다른 쪽을 보므로, 멀어서 뭉개진 수관의 경계는 공보다 부드럽다
    const front = mix(saturate(nl.add(0.08).div(1.08)), saturate(round.add(0.35).div(1.35)), blur)
    const toward = pow(saturate(dot(positionViewDirection, lightDirection.negate())), 3)
    const back = mix(saturate(nl.negate().add(0.12).div(1.12)), saturate(round.negate().add(0.6).div(1.6)).mul(0.55), blur).mul(toward.mul(0.7).add(0.75))
    const light = vec3(lightColor).mul(sun).toVar()
    reflectedLight.directDiffuse.addAssign(light.mul(albedo.mul(front).add(glowOf(albedo).mul(back).mul(through))).div(Math.PI))
    const half = normalize(lightDirection.add(positionViewDirection))
    const nh = saturate(dot(leaf, half))
    // 거칠기 0.42의 GGX. 잎은 반듯하지 않아 거울처럼 또렷하지 않다
    const a2 = 0.031
    const q = nh
      .mul(nh)
      .mul(a2 - 1)
      .add(1)
    const spec = float(a2 / Math.PI)
      .div(q.mul(q))
      .mul(0.009)
      .mul(saturate(nl.mul(3)))
      .min(0.5)
    reflectedLight.directSpecular.addAssign(light.mul(spec).mul(gloss).mul(blur.oneMinus()))
  }
}

/** 나무 재질의 바탕 */
export class LeafMaterial extends MeshPhysicalNodeMaterial {
  private paint_!: LeafPaint

  constructor(name: string) {
    super({ side: DoubleSide })
    this.name = name
    // 앞뒤를 뒤집지 않는다. 음영 법선은 카드가 아니라 수관의 둥근 면을 따른다
    this.forceSinglePass = true
  }

  /** normalNode를 정한 뒤에 부른다(밤하늘의 빛이 그 법선을 읽는다). */
  paint(p: LeafPaint) {
    this.paint_ = p
    const { albedo, sky, lamps } = p
    this.colorNode = albedo
    this.roughnessNode = float(0.55)
    this.specularIntensityNode = p.gloss.mul(0.4).mul(p.blur.mul(0.8).oneMinus())
    // 하늘빛은 수관 속까지 이리저리 흩어져 들어가므로 햇빛만큼 어두워지지 않는다
    this.aoNode = sky.mul(0.86).add(0.14)
    // 해를 받은 잎과 땅이 수관 속을 되비춘다. 이 빛이 없으면 나무 밑에서 올려다본 잎이 새까맣다
    const scatter = vec3(world.sunLight).mul(world.sunUp).mul(vec3(world.sunDir).y.max(0).mul(0.8).add(0.2)).mul(sky.mul(0.05).add(0.014))
    // 등은 수관 아래에 있어 햇빛보다 덜 가려진다. 노란 등을 받은 초록 잎은 색이 빠져 보인다(전구색에는 초록과 파랑이 적다)
    const lit = vec3(...LAMP_COLOR)
      .mul(lamps)
      .mul(mix(float(0.22), float(0.72), sky))
    this.emissiveNode = glowOf(albedo)
      .mul(scatter)
      .add(mix(vec3(lum(albedo)), albedo, 0.72).mul(lit))
      // 어두우면 눈이 색을 덜 느낀다. 초록을 그대로 두면 등이 없는 숲의 잎이 스스로 빛나는 것처럼 보인다
      .add(mix(vec3(lum(albedo)), albedo, 0.6).mul(nightFill(mix(float(0.8), float(2.2), sky), false)))
  }

  override setupLightingModel() {
    return new LeafLighting(this.paint_) as never
  }
}

/** 나무 재질에 하늘빛을 거는 일. 기능이 문맥의 하늘빛으로 채워 넘긴다(재질은 문맥을 모른다) */
export type TreeLight = (m: MeshPhysicalNodeMaterial) => void
