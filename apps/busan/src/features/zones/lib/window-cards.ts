import {
  BufferAttribute,
  BufferGeometry,
  DataArrayTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  MeshPhysicalNodeMaterial,
  RedFormat,
  Vector3,
  type Texture,
} from 'three/webgpu'
import { dropPixels } from '../../../shared/scene/release-uploaded'
import type { Container } from '../../../shared/lib/container'
import { device } from '../../../shared/lib/device'
import { movedPosition } from '../../../shared/tsl/motion'
import { packedUint } from '../../../shared/tsl/packed'
import { attribute, float, mix, output, select, step, texture, uint, uniformArray, uvec3, varying, vec2, vec3, vec4, type N } from '../../../shared/tsl/tsl'
import { hash3 } from '../../../shared/tsl/math'
import { world } from '../../../shared/tsl/world'
import { narrowGlint } from './glass-lighting'
import { LAMPS_AT } from './lamp-exposure'
import { tileMasks, tilesPerSide } from './mask-tiles'
import { normalWorldGeometry } from './nodes'
import { tiltNormal, wallFrame } from './surfaces'
import type { NearCells } from './near-cells'
import { decodeNits, type ZoneLight } from './zone-light'

/** 유리색. scripts/web/zone_buildings.py의 TINTS 차례. */
const TINTS: [number, number, number][] = [
  [0.42, 0.74, 0.8],
  [0.4, 0.62, 0.86],
  [0.6, 0.82, 0.72],
  [0.66, 0.76, 0.72],
  [0.9, 0.94, 0.93],
  [0.62, 0.66, 0.7],
  [0.72, 0.58, 0.44],
  [0.42, 0.46, 0.5],
]

/** 유리에 비친 해의 상한. 노출을 곱해 화면의 흰색을 갓 넘는 밝기라, 번쩍임이 화면을 덮지 않는다 */
export const glint = (): N => float(2.2).div(world.exposure)

/**
 * 먼 창: 창 하나를 판 하나로 그린다. 창틀은 원형마다 구운 덮임 그림, 유리와 가림은 면의 색으로.
 * 가까운 칸(near)이 화면에 올라오면 그 칸의 판은 정점 단계에서 접어 없앤다.
 */
export class WindowCards {
  readonly mesh: Mesh

  /** pictures: 방 안 그림(간판과 같은 쪽). 자료에 c_pic이 있으면 먼 창에도 방 안이 보인다 */
  constructor(c: Container, light: ZoneLight, mask: NearCells, pictures: Texture | null) {
    const [n, px] = c.head.masks as number[]
    const [cx, cy] = c.head.cells as [number, number]
    const side = tilesPerSide(n, device.limits.arrayLayers)
    const packed = side > 1 ? tileMasks(c.data.f_mask as Uint8Array, n, px, side) : { data: c.data.f_mask as Uint8Array, size: px, layers: n }
    const frames = new DataArrayTexture(packed.data as Uint8Array<ArrayBuffer>, packed.size, packed.size, packed.layers)
    frames.format = RedFormat
    frames.minFilter = LinearMipmapLinearFilter
    frames.magFilter = LinearFilter
    frames.generateMipmaps = true
    frames.anisotropy = 8
    frames.unpackAlignment = 1
    frames.needsUpdate = true
    light.own(dropPixels(frames))

    const g = new BufferGeometry()
    g.setAttribute('position', new BufferAttribute(c.data.c_pos, 4, true))
    g.setAttribute('normal', new BufferAttribute(c.data.c_nrm, 4, true))
    g.setAttribute('surface', g.getAttribute('position'))
    for (const k of ['a', 'b', 'c', 'cell']) g.setAttribute(`w_${k}`, new BufferAttribute(c.data[`c_${k}`], 4, true))
    const rooms = pictures && c.data.c_pic
    if (rooms) g.setAttribute('w_pic', new BufferAttribute(c.data.c_pic, 4, true))
    g.setIndex(new BufferAttribute(c.data.c_idx, 1))
    const m = new MeshPhysicalNodeMaterial()
    m.name = 'zone-window'
    narrowGlint(m)
    const o = c.head.origin as number[]
    const s = 65535 * (c.head.step as number)
    const p = attribute('position', 'vec4')
    const world = vec3(p.x.mul(s).add(o[0]), p.y.mul(s).add(o[2]), p.z.mul(s).add(o[1]).negate())
    const cell = packedUint('w_cell', 8)
    const shown = mask.shown(cell.x.add(cx - mask.x0), cell.y.add(cy - mask.y0))
    m.positionNode = movedPosition(mix(world, vec3(0, -500, 0), step(0.5, shown)))
    const uv = varying(vec2(float(cell.z), float(cell.w)).div(255))
    const proto = varying(attribute('surface', 'vec4').w.mul(65535).round()).setInterpolation('flat')
    // 깔아 넣었으면 원형 번호를 (층, 칸)으로 나누고, 이웃 칸이 섞이지 않게 칸 가장자리의 반 화소를 남긴다
    const slot = proto.mod(side * side)
    const inCell = vec2(slot.mod(side), slot.div(side).floor())
      .add(uv.clamp(0.5 / px, 1 - 0.5 / px))
      .div(side)
    const cover = (side > 1 ? texture(frames, inCell).depth(proto.div(side * side).floor()) : texture(frames, uv).depth(proto)).r.toVar('zFrame')
    const flat = (k: string) => varying(attribute(`w_${k}`, 'vec4')).setInterpolation('flat')
    const A = flat('a')
    const B = flat('b')
    const C = flat('c')
    const bits = A.w.mul(255).round()
    const tinted = step(127.5, bits)
    const style = bits.mod(128).div(32).floor()
    const tint = uniformArray(TINTS.map((t) => new Vector3(...t))).element(bits.mod(32).div(4).floor())
    const inTop = step(B.w.oneMinus(), uv.y)
    const inSide = step(float(0.5).sub(B.w.mul(0.5)), uv.x.sub(0.5).abs())
    const inFilm = step(uv.y, B.w)
    const hide = select(style.lessThan(0.5), inTop, select(style.lessThan(1.5), inSide, inFilm)).mul(step(0.01, B.w))
    const frame = A.rgb.mul(A.rgb)
    const shade = B.rgb.mul(B.rgb)
    let room = C.rgb.mul(C.rgb)
    if (rooms) {
      const pic = varying(attribute('w_pic', 'vec4'))
      const layer = pic.z.mul(65535).round()
      const inside = texture(pictures, pic.xy).depth(layer.sub(1).max(0)).rgb
      // 판유리를 두 장 지나고 창 면적보다 방이 어두워, 가까이에서 볼 때보다 덜 밝다
      room = room.mul(mix(vec3(1), inside, step(0.5, layer))).mul(0.6)
    }
    const inner = shade.mul(hide)
    const color = mix(inner.mul(mix(float(0.42), float(0.2), tinted)), frame, cover).toVar('zWindowColor')
    const glass = cover.oneMinus()
    m.colorNode = color
    m.roughnessNode = mix(float(0.05), float(0.42), cover)
    m.metalnessNode = cover.mul(0.25)
    m.specularColorNode = mix(mix(vec3(1.4), mix(vec3(0.95, 0.98, 1), tint, 0.85).mul(2.4), tinted), vec3(1), cover)
    if (rooms) {
      // 판마다 코팅이 달라 하늘을 비추는 정도가 갈린다. 해가 바로 비치는 판은 번쩍임(bloom)이 화면을 덮지 않게 누른다
      const pane = varying(attribute('position', 'vec4').x.mul(913).add(attribute('position', 'vec4').y.mul(377)).sin().mul(43758.5).fract()).setInterpolation(
        'flat',
      )
      m.specularColorNode = mix(mix(vec3(1.4), mix(vec3(1), tint, 0.8).mul(pane.mul(1.5).add(1.7)), tinted), vec3(1), cover)
      m.outputNode = vec4(output.rgb.min(glint()), output.a)
    }
    // 판마다 조금씩 기울어 비친 윤곽이 창에서 창으로 끊긴다(원본의 유리와 같은 폭, 다섯에 하나는 더 크게)
    const lean = varying(
      hash3(uvec3(cell.xy, uint(attribute('normal', 'vec4').x.add(2).mul(977))).add(uvec3(uint(attribute('w_a', 'vec4').x.mul(255)), 0, 0))),
    ).setInterpolation('flat')
    const face = normalWorldGeometry
    const fr = wallFrame(face)
    m.normalNode = tiltNormal(
      face,
      fr.t,
      fr.b,
      lean.xy
        .sub(0.5)
        .mul(0.016)
        .mul(select(lean.z.greaterThan(0.8), float(2.6), float(1))),
    )
    light.apply(m, color, { emissive: room.mul(decodeNits(C.w, LAMPS_AT.room)).mul(hide.mul(0.85).oneMinus()).mul(glass), mirror: true })
    this.mesh = new Mesh(g, m)
    this.mesh.frustumCulled = false
    this.mesh.receiveShadow = true
  }
}
