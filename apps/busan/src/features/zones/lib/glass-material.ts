import { CustomBlending, MeshPhysicalNodeMaterial, OneFactor, OneMinusSrcAlphaFactor, AddEquation } from 'three/webgpu'
import { hash3, stepBl } from '../../../shared/tsl/math'
import { cameraPosition, float, mix, output, positionWorld, saturate, select, uint, uvec3, uniformArray, vec3 } from '../../../shared/tsl/tsl'
import { narrowGlint } from './glass-lighting'
import { normalWorldGeometry, vec4 } from './nodes'
import { flatWorld, noise, tiltNormal, wallFrame } from './surfaces'
import { zoneAttributes } from './vertex'
import { glint } from './window-cards'
import type { ZoneLight } from './zone-light'

/**
 * 얇은 유리. 비침은 구역의 환경 노드가 주고, 그쪽이 건물로 막혀 있으면 어두워진다.
 * 색유리의 투과색은 내보낼 때 뒤쪽 그림에 미리 곱할 수 없어 어두운 정도만 알파에 넣는다.
 */
export const createGlassMaterial = (light: ZoneLight) => {
  const m = new MeshPhysicalNodeMaterial()
  m.name = 'zone-glass'
  narrowGlint(m)
  const at = zoneAttributes()
  // 번호 차례는 vertex.ts의 GLASS. glass2·glass_tint2는 판마다 코팅의 반사와 기울기가 더 크게 갈린다
  const pane = hash3(uvec3(uint(at.par.x.mul(255).round()), uint(41), at.kind)).toVar()
  const F0 = uniformArray([0.056, 0.096, 0.035, 0.044, 0.07, 0.04])
    .element(at.kind)
    .add(uniformArray([0, 0, 0, 0.055, 0.075, 0]).element(at.kind).mul(pane.x))
    .toVar()
  const tiltK = uniformArray([0.014, 0.018, 0.006, 0.014, 0.017, 0])
    .element(at.kind)
    .mul(select(pane.y.greaterThan(0.8).and(at.kind.greaterThan(uint(2))), float(2.6), float(1)))
  const tinted = uniformArray([0, 1, 0, 0, 1, 0]).element(at.kind)
  const n = normalWorldGeometry
  const view = positionWorld.sub(cameraPosition).normalize()
  const cos = saturate(view.dot(n).abs()).toVar()
  const fresnel = F0.add(F0.oneMinus().mul(cos.oneMinus().pow(5))).toVar('zGlassF')
  const h = hash3(uvec3(uint(at.par.x.mul(255).round()), uint(17), at.kind))
    .sub(0.5)
    .mul(tiltK)
  const w = flatWorld(n)
  const wave = noise('y', w.add(h.xy.mul(900)), 1.1)
    .sub(0.5)
    .mul(0.006)
  const fr = wallFrame(n)
  m.normalNode = tiltNormal(n, fr.t, fr.b, h.xy.add(wave))
  m.roughnessNode = float(0.03)
  m.metalnessNode = float(0)
  m.specularColorNode = mix(vec3(1), mix(vec3(0.95, 0.98, 1), at.color, 0.92), tinted).mul(F0.div(0.04))
  const dust = saturate(
    stepBl(noise('y', w, 0.9), 0.45, 0.85)
      .mul(0.055)
      .add(0.012),
  )
  // 원본의 색유리는 제 색을 세제곱해 0.3을 곱한 막을 22% 섞는다. 더 세게 넣으면 어두운 색유리가 갈색 판이 된다
  const film = at.color
    .pow(3)
    .mul(0.3 * 0.22)
    .mul(tinted)
    .add(vec3(0.42, 0.42, 0.4).mul(dust))
  m.colorNode = film
  light.apply(m, film, { mirror: true })
  m.outputNode = vec4(
    light.look.bounce ? output.rgb.min(glint()) : output.rgb,
    saturate(fresnel.add(dust).add(tinted.mul(0.2)).add(float(1).sub(tinted).mul(0.06))),
  )
  m.transparent = true
  m.depthWrite = false
  m.blending = CustomBlending
  m.blendEquation = AddEquation
  m.blendSrc = OneFactor
  m.blendDst = OneMinusSrcAlphaFactor
  m.blendSrcAlpha = OneFactor
  m.blendDstAlpha = OneMinusSrcAlphaFactor
  return m
}
