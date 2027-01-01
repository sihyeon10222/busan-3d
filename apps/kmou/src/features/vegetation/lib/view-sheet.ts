import {
  BufferAttribute,
  ClampToEdgeWrapping,
  Color,
  DoubleSide,
  InstancedBufferGeometry,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  NearestFilter,
  NoBlending,
  NoColorSpace,
  NodeMaterial,
  OrthographicCamera,
  RenderTarget,
  Scene,
  Sphere,
  Vector3,
  type BufferGeometry,
  type Texture,
  type WebGPURenderer,
} from 'three/webgpu'
import { instanceIndex } from 'three/tsl'
import {
  attribute,
  cos,
  cross,
  float,
  floor,
  int,
  mrt,
  normalize,
  positionGeometry,
  saturate,
  select,
  sin,
  texture,
  uniform,
  uniformArray,
  uv,
  varying,
  vec2,
  vec3,
  vec4,
  type N,
} from '../../../shared/tsl/tsl'
import type { TreeAssets, TreeParts } from './tree-assets'
import { cardGeometry } from './tree-assets'

/** 내려다보는 각(도). 눈높이와 산 위, 하늘에서 본 세 높이 사이를 섞는다 */
export const ELEVATIONS = [3, 24, 52]

export interface ViewSheet {
  /** 잎의 밝기, 물든 정도의 치우침, 나무껍질인 정도, 불투명도. 앞의 셋에는 불투명도가 곱해져 있다 */
  tone: Texture
  /** 법선 x, y(그림의 오른쪽과 위), 하늘 보임, 0. 불투명도가 곱해져 있다 */
  shape: Texture
  tile: number
  azimuths: number
  /** 원형의 번호 -> 그림의 줄. 먼 단계가 없으면 0 */
  row: number[]
  rows: number
}

/** 그림 한 칸의 둘레에 비워 두는 화소. 이웃 칸이 새지 않게 한다 */
export const MARGIN = 2
/** 한 칸을 몇 배로 크게 그린 뒤 줄이는지. 잎과 틈이 섞인 비율이 불투명도로 남는다 */
const SS = 4

/**
 * 먼 나무의 그림을 앱이 뜰 때 한 번 찍는다. 가까운 단계의 형상과 그림을 그대로 쓰므로 받을 것이 없고, 단계가 바뀔 때 생김새가 튀지 않는다.
 * 원형마다 모든 방향을 한 번에 그린다(방향 하나가 인스턴스 하나).
 */
export const bakeViews = (renderer: WebGPURenderer, assets: TreeAssets, skip: (name: string) => boolean, tile: number, azimuths: number): ViewSheet => {
  const kinds = assets.names.map((_, i) => i).filter((i) => !skip(assets.names[i]))
  // 원형 하나가 가로는 방위, 세로는 높이인 판 하나다. 한 줄로 늘어놓으면 그림 한 변의 한도(8192)를 넘는다
  const [cols, lines] = [azimuths, ELEVATIONS.length]
  const target = (w: number, h: number, mips: boolean, depth: boolean) => {
    const t = new RenderTarget(w, h, {
      count: 2,
      depthBuffer: depth,
      generateMipmaps: mips,
      minFilter: mips ? LinearMipmapLinearFilter : NearestFilter,
      magFilter: mips ? LinearFilter : NearestFilter,
      colorSpace: NoColorSpace,
    })
    t.textures.forEach((x, i) => {
      x.name = ['tone', 'shape'][i]
      x.wrapS = x.wrapT = ClampToEdgeWrapping
      x.generateMipmaps = mips
    })
    return t
  }
  const big = target(cols * tile * SS, lines * tile * SS, false, true)
  const sheet = target(cols * tile, kinds.length * lines * tile, true, false)
  const frame = uniform(new Vector3())
  const heart = uniform(new Vector3())

  /** 원형의 자리를 방향마다의 칸으로 옮긴다. three의 카메라를 거치지 않고 클립 좌표를 바로 낸다 */
  const view = () => {
    const i = instanceIndex as N
    const a = float(i.mod(azimuths))
      .mul((2 * Math.PI) / azimuths)
      .toVar()
    const e = uniformArray(ELEVATIONS.map((d) => (d * Math.PI) / 180))
      .element(int(i.div(azimuths)))
      .toVar()
    const toward = vec3(cos(a).mul(cos(e)), sin(e), sin(a).mul(cos(e))).toVar()
    const right = vec3(sin(a), 0, cos(a).negate()).toVar()
    const up = cross(toward, right).toVar()
    const p = positionGeometry.sub(vec3(0, frame.x, 0)).div(frame.y)
    const inner = 1 - (2 * MARGIN) / tile
    const at = (v: N, n: number): N => float(v).add(0.5).div(n).mul(2).sub(1)
    const x = at(i.mod(azimuths), cols).add(p.dot(right).mul(inner / cols))
    // 첫 높이가 맨 윗줄이다
    const y = at(i.div(azimuths), lines)
      .negate()
      .add(p.dot(up).mul(inner / lines))
    // 깊이를 뒤집어 쓴다(가까울수록 1). create-renderer.ts의 reversedDepthBuffer
    return {
      toward,
      right,
      up,
      clip: vec4(x, y, p.dot(toward).mul(0.45).add(0.5), 1),
      into: (n: N): N => vec3(n.dot(right), n.dot(up), n.dot(toward)),
    }
  }
  const material = (name: string) => {
    const m = new NodeMaterial()
    m.name = name
    m.side = DoubleSide
    m.blending = NoBlending
    m.fog = false
    m.lights = false
    return m
  }
  const pack = (tone: N, lean: N, wood: N, normal: N, sky: N) => mrt({ tone: vec4(tone, lean, wood, 1), shape: vec4(normal.xy.mul(0.5).add(0.5), sky, 1) })

  const leaf = material('tree-view-leaf')
  {
    const v = view()
    const info = varying(attribute('info', 'vec4'))
    leaf.vertexNode = v.clip
    const tx = texture(assets.leaf, uv()).toVar()
    leaf.maskNode = tx.a.greaterThan(0.42)
    const bent = varying(v.into(normalize(positionGeometry.sub(vec3(0, heart.x, 0)).div(vec3(heart.y, heart.z, heart.y)))))
    const face = varying(v.into(attribute('normal', 'vec4').xyz))
    const f = face.mul(select(face.z.lessThan(0), -1, 1))
    const n = normalize(normalize(bent).mul(0.8).add(normalize(f).mul(0.45)))
    const id = texture(assets.leafId, uv())
    // 가까운 단계(tree-material.ts)의 카드, 가지, 바깥 잎의 치우침을 하나로 모은다
    const lean = info.y.sub(0.5).add(info.z.sub(0.5).mul(0.55)).add(info.x.sub(0.45).mul(0.35)).add(id.r.sub(0.5).mul(0.5))
    const lively = info.y.mul(7.31).fract().mul(0.34).add(0.83)
    leaf.mrtNode = pack(tx.r.mul(lively).mul(id.r.mul(0.3).add(0.85)), saturate(lean.mul(0.5).add(0.5)), float(0), n, info.x)
  }
  const wood = material('tree-view-wood')
  {
    const v = view()
    const info = varying(attribute('info', 'vec4'))
    wood.vertexNode = v.clip
    const n = normalize(varying(v.into(attribute('normal', 'vec4').xyz)))
    wood.mrtNode = pack(info.y.mul(0.25).add(0.25), float(0.5), float(1), n, info.x)
  }
  const shrink = material('tree-view-shrink')
  const place = uniform(0)
  {
    const p = positionGeometry
    const y = float(1).sub(place.add(0.5).sub(p.y.mul(0.5)).div(kinds.length).mul(2))
    shrink.vertexNode = vec4(p.x, y, 0.5, 1)
    shrink.depthTest = false
    shrink.depthWrite = false
    // 네모의 화소마다 큰 그림의 SS x SS 화소를 더한다
    const px = floor(vec2(uv().x, uv().y.oneMinus()).mul(vec2(cols * tile, lines * tile)))
    const sum = big.textures.map((t) => {
      let s: N = vec4(0)
      for (let j = 0; j < SS; j++)
        for (let i = 0; i < SS; i++) {
          const at = px
            .mul(SS)
            .add(vec2(i + 0.5, j + 0.5))
            .div(vec2(cols * tile * SS, lines * tile * SS))
          const q = texture(t, at).level(0).toVar()
          s = s.add(vec4(q.rgb.mul(q.a), q.a))
        }
      return s.div(SS * SS)
    })
    shrink.mrtNode = mrt({ tone: sum[0], shape: sum[1] })
  }

  const spread = (g: BufferGeometry) => {
    const out = new InstancedBufferGeometry()
    out.index = g.index
    for (const [k, a] of Object.entries(g.attributes)) out.setAttribute(k, a as BufferAttribute)
    out.instanceCount = cols * lines
    out.boundingSphere = new Sphere(new Vector3(), 1e9)
    return out
  }
  const mesh = (g: BufferGeometry, m: NodeMaterial) => {
    const o = new Mesh(g, m)
    o.frustumCulled = false
    return o
  }
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1)
  const quad = mesh(cardGeometry(), shrink)
  const flat = new Scene()
  flat.add(quad)
  const before = {
    target: renderer.getRenderTarget(),
    auto: renderer.autoClear,
    color: renderer.getClearColor(new Color() as never),
    alpha: renderer.getClearAlpha(),
  }
  renderer.setClearColor(0x000000, 0)
  const hearts = assets.hearts.array as Vector3[]
  const row = assets.names.map(() => 0)
  const temporary: InstancedBufferGeometry[] = []
  kinds.forEach((kind, k) => {
    row[kind] = k
    const parts: TreeParts = (assets.near ?? assets.mid)[kind]
    const scene = new Scene()
    const g = [spread(parts.leaf), spread(parts.wood)]
    temporary.push(...g)
    scene.add(mesh(g[0], leaf), mesh(g[1], wood))
    frame.value.set(assets.frames[kind].center, assets.frames[kind].radius, 0)
    heart.value.copy(hearts[kind])
    renderer.autoClear = true
    renderer.setRenderTarget(big)
    renderer.render(scene, camera)
    place.value = k
    // 첫 줄에서만 지우고, 나머지 줄은 그 위에 더 그린다
    renderer.autoClear = k === 0
    renderer.setRenderTarget(sheet)
    renderer.render(flat, camera)
  })
  renderer.setRenderTarget(before.target)
  renderer.autoClear = before.auto
  renderer.setClearColor(before.color as never, before.alpha)
  big.dispose()
  for (const m of [leaf, wood, shrink]) m.dispose()
  for (const g of temporary) {
    // 정점은 본디 형상과 나눠 쓰므로 껍데기만 버린다
    g.attributes = {}
    g.index = null
  }
  return { tone: sheet.textures[0], shape: sheet.textures[1], tile, azimuths, row, rows: kinds.length }
}
