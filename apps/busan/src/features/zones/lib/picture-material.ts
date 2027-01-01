import { DoubleSide, MeshPhysicalNodeMaterial, type Texture } from 'three/webgpu'
import { lum, stepBl } from '../../../shared/tsl/math'
import { movedPosition } from '../../../shared/tsl/motion'
import { cameraPosition, float, mix, modelWorldMatrix, normalLocal, positionLocal, select, texture, uint, uniform, vec2, vec3 } from '../../../shared/tsl/tsl'
import { LAMPS_AT } from './lamp-exposure'
import { normalWorldGeometry, perMeter, vec4 } from './nodes'
import { flatWorld, noise } from './surfaces'
import { zoneAttributes } from './vertex'
import { decodeNits, type ZoneLight } from './zone-light'

/** 붙인 면(간판, 표시)을 보는 거리에 비례해 바탕에서 조금 띄운다. */
export const lifted = (near = 0.001) =>
  movedPosition(
    positionLocal.add(normalLocal.mul(modelWorldMatrix.mul(vec4(positionLocal, 1)).xyz.sub(cameraPosition).length().mul(0.00035).add(near).mul(perMeter()))),
  )

export interface SignLook {
  /** 간판 색의 채도 배율. 노출을 올린 그늘에서 색이 바래지 않게 원본이 구역마다 다르게 켰다 */
  sat: number
  /** 발광색: 그림의 제곱과 그림을 섞는 비율 */
  glow: [number, number]
}

/**
 * 간판 면의 낡음(끄려면 0). 간판마다의 나이(0~1)에 곱한다. 사진(seomyeon_23)의 간판은 볕에 바래고 빗물 자국과 얼룩이 앉아
 * 새것처럼 고르게 진한 것이 드물다
 */
export const signWear = uniform(1)

/** 간판(0), 창 안 그림(1), 맨홀·점자블록(2), 노면 글자(3). */
export const createPictureMaterial = (pic: { base: Texture; mask: Texture }, light: ZoneLight, look: SignLook | null = null) => {
  const m = new MeshPhysicalNodeMaterial({ side: DoubleSide })
  m.name = 'zone-picture-decal'
  const at = zoneAttributes()
  const is = (k: number) => select(at.kind.equal(uint(k)), float(1), float(0))
  const layer = at.par.w.mul(255).round()
  const raw = texture(pic.base, at.uv).depth(layer).rgb
  const vivid = look
    ? vec3(lum(raw))
        .add(raw.sub(lum(raw)).mul(look.sat))
        .max(0)
    : raw
  const t = (look ? select(at.kind.equal(uint(0)), vivid, raw) : raw).toVar('zPic')
  const mask = texture(pic.mask, at.uv).depth(layer).rg.toVar('zPicMask')
  const w = flatWorld(normalWorldGeometry)
  const n1 = noise('y', w, 1.1).toVar()
  const n2 = noise('z', w, 9).toVar()
  const run = noise('z', vec2(w.x.mul(9), w.y.mul(0.5)), 1)
  const age = at.par.y
  // 가장 새 간판도 조금은 바랬다
  const worn = age.mul(0.7).add(0.3).mul(signWear).toVar()
  // 바램은 색이 빠지고 허옇게 뜨는 것, 얼룩은 위 테두리와 이음매에서 흘러내린 먼지
  const faded = mix(t, vec3(lum(t).mul(0.8).add(0.09)), worn.mul(0.34).mul(n1.mul(0.7).add(0.65)))
  const stain = stepBl(noise('x', w, 0.55), 0.42, 0.72)
    .mul(0.6)
    .add(stepBl(noise('x', vec2(w.x.mul(5), w.y.mul(0.35)), 0.7), 0.5, 0.8).mul(0.6))
    .mul(worn)
    .mul(0.34)
  const sign = faded
    .mul(mix(vec3(1), vec3(0.6, 0.56, 0.5), stain))
    .mul(at.color)
    .mul(mix(vec3(1), vec3(0.94, 0.91, 0.84), age))
    .mul(
      age
        .mul(0.3)
        .mul(stepBl(run, 0.5, 0.8))
        .oneMinus(),
    )
    .mul(n1.mul(0.12).add(0.94))
    .mul(0.92)
  const win = is(1)
  const ground = is(2)
  const road = is(3)
  const color = mix(mix(mix(sign, t.mul(at.color).mul(0.1), win), t.mul(n1.mul(0.5).add(0.68)).mul(n2.mul(0.28).add(0.86)), ground), t.mul(0.75), road).toVar(
    'zPicColor',
  )
  m.colorNode = color
  m.opacityNode = mask.g.mul(mix(float(1), look ? stepBl(n2, 0.16, 0.36) : stepBl(n2, 0.3, 0.52), road))
  m.alphaTest = 0.45
  m.roughnessNode = mix(mix(at.par.z.add(n1.sub(0.5).mul(0.15)), float(0.8), win), mix(float(0.88), float(0.66), at.par.z), ground)
  m.metalnessNode = ground.mul(at.par.z).mul(0.35)
  m.specularColorNode = vec3(mix(float(1), float(0.5), ground))
  m.positionNode = lifted()
  const glow = mix(
    t
      .mul(t)
      .mul(look?.glow[0] ?? 0.45)
      .add(t.mul(look?.glow[1] ?? 0.55))
      .mul(mask.r)
      .mul(noise('x', w, 0.8).mul(0.28).add(0.72)),
    t.mul(at.color),
    win,
  )
  light.apply(m, color, { emissive: glow.mul(decodeNits(at.par.x, mix(float(LAMPS_AT.sign), float(LAMPS_AT.room), win))), indoor: at.raw.w })
  return m
}
