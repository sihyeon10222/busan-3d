import {
  BufferAttribute,
  DataTexture,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  MeshPhysicalNodeMaterial,
  RGBAFormat,
  SRGBColorSpace,
  UnsignedByteType,
  Vector4,
  type Group,
} from 'three/webgpu'
import type { Container } from '../../../shared/lib/container'
import { loadJson, loadPixels } from '../../../shared/lib/loader'
import { dropPixels } from '../../../shared/scene/release-uploaded'
import { stepBl } from '../../../shared/tsl/math'
import { movedPosition } from '../../../shared/tsl/motion'
import {
  attribute,
  cameraPosition,
  float,
  mix,
  modelWorldMatrix,
  positionGeometry,
  positionWorld,
  texture,
  uniformArray,
  varying,
  vec2,
  vec3,
  vec4,
  type N,
} from '../../../shared/tsl/tsl'
import { decalBounds } from './decal-bounds'
import { applyCityLight } from './facade-material'
import { noise } from './surface-common'
import { surfaceSwitch } from './surface-detail'
import { OFFSET, SPAN } from './tile-geometry'

interface DecalMeta {
  size: [number, number]
  /** rect = 그림 안의 자리(화소, 왼쪽 위 원점), size = 실제 크기(m), paint = 칠이면 1 */
  items: { name: string; rect: number[]; size: number[]; paint: number; rough: number; metal: number }[]
}

/** 종류 표의 칸 수. scripts/tiles/decal_kinds.py의 목록이 이보다 길어지면 늘린다 */
const KINDS = 48
/** 그리는 거리(m): 뚜껑, 칠 */
const REACH = { cover: 70, paint: 160 }

/**
 * 바닥의 작은 것(맨홀, 빗물받이, 노면 화살표와 글자). 타일의 m_pos·m_rs 점마다 그림 한 벌(global/decals.webp)의 네모를 눕혀 그린다.
 * 타일 하나에 그리기 한 번이고, 가까운 것만 남긴다(멀면 네모를 접어 화소를 쓰지 않는다).
 */
export class GroundDecals {
  readonly material: MeshPhysicalNodeMaterial

  private constructor(
    atlas: N,
    meta: DecalMeta,
    /** 그림이 와서 끼워졌을 때(받지 못했을 때도) 풀린다 */
    readonly ready: Promise<void>,
  ) {
    const [W, H] = meta.size
    const rects = Array.from({ length: KINDS }, (_, i) => {
      const r = meta.items[i]?.rect ?? [0, 0, 0, 0]
      return new Vector4(r[0] / W, r[1] / H, r[2] / W, r[3] / H)
    })
    const shapes = Array.from({ length: KINDS }, (_, i) => {
      const it = meta.items[i]
      return it ? new Vector4(it.size[0], it.size[1], it.paint, it.metal) : new Vector4()
    })
    const m = new MeshPhysicalNodeMaterial()
    m.name = 'ground-decal'
    const ip = attribute('iPos', 'vec4')
    const rs = attribute('iRs', 'vec4')
    const kind = ip.w.mul(65535).round().toInt()
    const shape = uniformArray(shapes).element(kind)
    const rect = varying(uniformArray(rects).element(kind)).setInterpolation('flat')
    const look = varying(vec2(shape.z, shape.w)).setInterpolation('flat')
    const yaw = rs.x.mul(Math.PI * 2)
    const scale = rs.y.mul(65535 / 1024)
    // 노면의 기울기(동쪽, 북쪽). 비탈에서 5m짜리 화살표가 길에 묻히지 않게 네모를 길에 눕힌다
    const slope = rs.zw.mul(65535).sub(32768).div(8192)
    const center = modelWorldMatrix.mul(vec4(ip.xyz, 1)).xyz
    const dist = center.sub(cameraPosition).length()
    const reach = mix(float(REACH.cover), float(REACH.paint), shape.z)
    // 뒤집힌 경계라 smoothstep을 쓸 수 없다
    const shown = stepBl(dist, reach, reach.mul(0.8)).mul(surfaceSwitch.decals)
    const a = positionGeometry.x.mul(shape.x).mul(scale)
    const b = positionGeometry.z.mul(shape.y).mul(scale)
    // 그림의 위쪽이 yaw(동쪽에서 북쪽으로 잰 각)를 향하고, 오른쪽은 그 오른편이다
    const east = yaw.sin().mul(a).add(yaw.cos().mul(b))
    const north = yaw.sin().mul(b).sub(yaw.cos().mul(a))
    const up = east.mul(slope.x).add(north.mul(slope.y)).add(0.03).add(dist.mul(0.0004))
    const alive = shown.greaterThan(0.01).select(float(1), float(0))
    m.positionNode = movedPosition(ip.xyz.add(vec3(east, up, north.negate()).mul(alive).div(SPAN)))
    const uv = vec2(positionGeometry.x.add(0.5), float(0.5).sub(positionGeometry.z))
    const t = atlas.sample(rect.xy.add(uv.mul(rect.zw)))
    const p = positionWorld.xz
    const n1 = noise('y', p, 0.3)
    const n2 = noise('z', p, 3.5)
    const paint = look.x
    // 칠은 얼룩으로 벗겨지고 뚜껑은 쇠의 광택을 낸다
    const worn = stepBl(n2.add(n1.sub(0.5).mul(0.7)), 0.5, 0.78).mul(paint)
    const color = t.rgb.mul(mix(n1.mul(0.4).add(0.6), n1.mul(0.2).add(0.86), paint)).toVar('decalColor') as N
    m.colorNode = color
    m.opacityNode = t.a.mul(worn.mul(0.75).oneMinus()).mul(varying(shown))
    m.alphaTest = 0.4
    m.roughnessNode = mix(float(0.66), float(0.8), paint)
    // 쇠의 광택을 다 주면 하늘이 비쳐 뚜껑이 노면보다 밝아진다
    m.metalnessNode = look.y.mul(0.2)
    applyCityLight(m, color)
    this.material = m
  }

  /** 그림 한 벌을 받는다. 덮개에 없으면(옛 자료) null이고 바닥 그림을 그리지 않는다. */
  static async load() {
    const meta = await loadJson<DecalMeta>('global/decals.json').catch(() => null)
    if (!meta) return null
    const picture = (px: { pixels: ArrayLike<number> & { buffer: ArrayBufferLike }; width: number; height: number }) => {
      const t = new DataTexture(new Uint8Array(px.pixels.buffer as ArrayBuffer), px.width, px.height, RGBAFormat, UnsignedByteType)
      t.colorSpace = SRGBColorSpace
      t.generateMipmaps = true
      t.minFilter = LinearMipmapLinearFilter
      t.magFilter = LinearFilter
      t.anisotropy = 8
      t.needsUpdate = true
      return dropPixels(t)
    }
    // 그림은 기다리지 않는다. 올 때까지는 투명한 한 화소라 아무것도 그려지지 않는다
    const atlas = texture(picture({ pixels: new Uint8Array(4), width: 1, height: 1 }))
    const ready = loadPixels('global/decals.webp').then(
      (px) => {
        const old = atlas.value
        atlas.value = picture(px)
        old.dispose()
      },
      () => undefined,
    )
    return new GroundDecals(atlas, meta, ready)
  }

  /** 타일의 점 묶음으로 인스턴스 메시를 만들어 타일 묶음에 넣는다. */
  add(group: Group, c: Container, x: number, z: number) {
    const pos = c.data.m_pos as Uint16Array | undefined
    const rs = c.data.m_rs as Uint16Array | undefined
    if (!pos || !rs || !pos.length) return
    const g = new InstancedBufferGeometry()
    g.setAttribute('position', new BufferAttribute(new Float32Array([-0.5, 0, 0.5, 0.5, 0, 0.5, 0.5, 0, -0.5, -0.5, 0, -0.5]), 3))
    g.setAttribute('normal', new BufferAttribute(new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]), 3))
    // 네모를 (오른쪽, 위쪽)에서 (동, 북)으로 옮기면 z가 뒤집혀 면의 앞뒤가 바뀐다. 감는 방향을 미리 뒤집어 둔다
    g.setIndex([0, 2, 1, 0, 3, 2])
    g.setAttribute('iPos', new InstancedBufferAttribute(pos, 4, true))
    g.setAttribute('iRs', new InstancedBufferAttribute(rs, 4, true))
    g.instanceCount = pos.length / 4
    g.boundingSphere = decalBounds(pos)
    const mesh = new Mesh(g, this.material)
    mesh.name = 'decals'
    mesh.scale.setScalar(SPAN)
    mesh.position.set(x + OFFSET.x, OFFSET.y, z + OFFSET.z)
    mesh.receiveShadow = true
    mesh.renderOrder = 1
    mesh.matrixAutoUpdate = false
    mesh.updateMatrix()
    group.add(mesh)
  }
}
