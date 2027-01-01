import {
  DirectionalLight,
  Frustum,
  HalfFloatType,
  LinearFilter,
  LinearMipmapLinearFilter,
  MathUtils,
  Matrix4,
  Mesh,
  MeshBasicNodeMaterial,
  PerspectiveCamera,
  QuadMesh,
  RenderTarget,
  RendererUtils,
  Vector3,
  type BufferAttribute,
  type InstancedBufferGeometry,
  type Object3D,
  type Scene,
  type WebGPURenderer,
} from 'three/webgpu'
import { cameraPosition, mrt, output, positionWorld, texture, uniform, uv, vec2, vec4, type N } from '../../../shared/tsl/tsl'
import { world } from '../../../shared/tsl/world'
import { placeMirrorCamera } from './mirror-view'

/** 물에 비칠 물체만 담는 층 */
const LAYER = 7
/** 이 높이(m)를 넘으면 일반 건물은 빼고 다리와 랜드마크만 비춘다 */
const CITY_BELOW = 120
const HIGHEST = { day: 900, night: 2200 }
/** 이보다 먼 일반 건물의 윤곽은 높이 그림(sky-reflection.ts)이 맡는다 */
const CITY_REACH = 1500
/** 비추는 물체의 가장 작은 반지름(m) */
const LARGE = 9
const FAR = 9000
/** 흩어진 배 하나가 차지한다고 보는 반지름(m). 가장 긴 배의 절반 남짓 */
const SHIP = 190
/** 낮에 이보다 먼 배만 보이면 반사를 그리지 않는다(m) */
const FAR_SHIP = 2400
/** 흩어진 것을 한 형상으로 묶었다고 보는 반지름(m) */
const SCATTERED = 900
/** 밤의 반사 그림을 세로로 접는 배수(2의 거듭제곱). sky-reflection.ts가 이만큼 낮은 밉으로 읽는다 */
export const FOLD = 16
/** 밤의 세기(world.night)가 이보다 크면 접은 그림을 쓴다 */
const DARK = 0.3

/** 타입 선언이 구현과 달라(장면 인자가 빠져 있다) 실제 모양을 적는다 */
const swap = RendererUtils as unknown as Record<
  'resetRendererAndSceneState' | 'restoreRendererAndSceneState',
  (r: WebGPURenderer, s: Scene, state: object) => object
>

interface CascadeNode {
  lights?: { shadow: { autoUpdate: boolean } }[]
}

/**
 * 수면에 비친 큰 물체들. 수면 아래로 뒤집힌 카메라에서 다리와 랜드마크, 가까운 건물의 벽만 반해상도로 한 번 더 그린다.
 * 하늘은 그리지 않고(알파 0) 셰이더가 환경맵에서 읽으므로 두 반사가 겹치지 않는다.
 */
export class Mirror {
  readonly color: N
  /** r = 뒤집힌 카메라에서 물체까지 거리(m), g = 물체가 덮은 몫. 밉으로 흐려 읽어야 트러스처럼 성긴 물체에서도 거리가 튀지 않는다 */
  readonly reach: N
  /**
   * 1이면 color가 세로로만 FOLD배 접은 그림이다. 물결은 밤의 불빛을 옆으로는 거의 퍼뜨리지 않고 세로로 길게 끄는데,
   * 밉은 가로도 함께 흐려 주탑과 창의 빛줄기를 뭉갠다. 바다의 화소 단계는 표본기 16개를 다 써서 그림을 더 묶지 못하고 바꿔 끼운다.
   */
  readonly folded = uniform(0)
  /** 뒤집힌 카메라의 투영 x 시점 행렬 */
  readonly matrix = uniform(new Matrix4())
  /** 0 = 꺼짐(아주 높은 곳), 1 = 켜짐 */
  readonly on = uniform(0)
  /** 반사 그림의 세로 화소 수 / 세로 화각(rad) */
  readonly pixelsPerRadian = uniform(400)
  /** 화면 해상도에 대한 반사 그림의 배율 */
  scale = 0.5
  enabled = true
  private target: RenderTarget
  private outputs: N
  private streaks: RenderTarget
  private fold: QuadMesh
  private camera = new PerspectiveCamera(50, 1, 0.5, FAR)
  private state = {}
  private countdown = 0
  /** 마지막으로 그린 때의 눈 자리와 보는 방향 */
  private drawn = { eye: new Vector3(Infinity, 0, 0), ahead: new Vector3() }
  private rested = false
  private cascades: CascadeNode | null = null
  /** 이번에 고른 비출 물체들 */
  private shown: Mesh[] = []
  /** 비출 것이 화각에 있는 정도(sees) */
  private strength = 1

  constructor() {
    this.target = new RenderTarget(8, 8, {
      count: 2,
      type: HalfFloatType,
      generateMipmaps: true,
      minFilter: LinearMipmapLinearFilter,
      magFilter: LinearFilter,
      depthBuffer: true,
    })
    const [color, reach] = this.target.textures
    color.name = 'mirrorColor'
    reach.name = 'mirrorReach'
    this.color = texture(color)
    this.reach = texture(reach)
    this.outputs = mrt({ mirrorColor: output, mirrorReach: vec4(positionWorld.sub(cameraPosition).length(), 1, 0, 1) })
    this.camera.layers.set(LAYER)
    this.streaks = new RenderTarget(8, 8, {
      type: HalfFloatType,
      generateMipmaps: true,
      minFilter: LinearMipmapLinearFilter,
      magFilter: LinearFilter,
      depthBuffer: false,
    })
    // 두 줄의 경계를 읽어 한 번에 두 줄씩 평균한다
    const m = new MeshBasicNodeMaterial()
    m.name = 'mirror-fold'
    const from = texture(color)
    const row = from.size().y.toFloat().reciprocal()
    let sum: N = vec4(0)
    for (let i = 1 - FOLD / 2; i < FOLD / 2; i += 2) sum = sum.add(from.sample(uv().add(vec2(0, row.mul(i)))).level(0))
    m.fragmentNode = sum.div(FOLD / 2)
    this.fold = new QuadMesh(m)
  }

  /** 큰 물체에 반사 층을 켠다. 타일과 다른 기능의 물체는 언제든 붙고 떨어지므로 가끔 다시 고른다. */
  private pick(scene: Scene, eye: Vector3, low: boolean) {
    const at = new Vector3()
    this.shown = []
    const visit = (o: Object3D, root: boolean) => {
      for (const c of o.children) {
        if (c instanceof DirectionalLight) {
          c.layers.enable(LAYER)
          this.cascades = ((c.shadow as unknown as { shadowNode?: CascadeNode }).shadowNode ?? null) as CascadeNode | null
          continue
        }
        if (root && SKIP.test(c.name)) continue
        const m = c as Mesh
        if (m.isMesh) {
          const g = m.geometry
          if (!g.boundingSphere) g.computeBoundingSphere()
          const s = g.boundingSphere!
          const r = s.radius * m.matrixWorld.getMaxScaleOnAxis()
          const d = at.copy(s.center).applyMatrix4(m.matrixWorld).distanceTo(eye) - r
          const material = Array.isArray(m.material) ? m.material[0] : m.material
          // 랜드마크도 타일의 외벽 재질을 함께 쓴다. 타일의 메시는 이름이 없다. 구역의 건물도 일반 건물처럼 다룬다
          const city = (CITY.has(material.name) && m.name === '') || material.name.startsWith('zone-')
          const instanced = (m as unknown as { isInstancedMesh?: boolean }).isInstancedMesh === true
          // 흩어진 물체 묶음(shared/scene/instance-field.ts)은 테두리 구가 없는 셈이라 크기로 거를 수 없다. 이름으로 고른다
          const field = s.radius > 1e8
          const big = field ? BIG_FIELD.test(m.name) || (low && BOAT_FIELD.test(m.name)) : r > LARGE && d < Math.min(FAR, r * (low ? 60 : 30))
          const show = !instanced && !material.transparent && !FLAT.test(material.name) && !SMALL.test(m.name) && (city ? low && d < CITY_REACH : big)
          if (show) {
            m.layers.enable(LAYER)
            this.shown.push(m)
          } else m.layers.disable(LAYER)
        }
        if (c.children.length) visit(c, false)
      }
    }
    visit(scene, true)
  }

  /**
   * 비출 것이 화각에 있는 정도(0~1). 트인 바다만 볼 때 그리기와 셰이더의 읽기를 통째로 건너뛴다.
   * 그려 놓은 그림의 가장 작은 밉으로 알아보면 안 된다: 밉은 홀수 줄을 줄일 때 가장자리를 버려, 그림의 크기에 따라 차 있는데도 비었다고 읽힌다
   */
  private sees(c: PerspectiveCamera) {
    const sides = new Frustum()
      .setFromProjectionMatrix(new Matrix4().multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse), c.coordinateSystem, c.reversedDepth)
      .planes.slice(0, 4)
    const at = new Vector3()
    const within = (p: Vector3, r: number) => sides.every((s) => s.distanceToPoint(p) > -r)
    const night = world.night.value > DARK
    let most = 0
    for (const m of this.shown) {
      if (!m.visible) continue
      const g = m.geometry as InstancedBufferGeometry
      const s = g.boundingSphere!
      if (s.radius < 1e8) {
        const r = s.radius * m.matrixWorld.getMaxScaleOnAxis()
        // 온 바다에 흩어진 등대를 한 덩어리로 묶은 형상은 늘 화각에 든다. 낮에는 그것만으로 그리지 않는다
        if ((night || r < SCATTERED) && within(at.copy(s.center).applyMatrix4(m.matrixWorld), r)) return 1
        continue
      }
      // 흩어진 묶음: 배처럼 몇 안 되면 하나씩 보고, 가로등처럼 많으면 있는 것으로 친다. 낮의 먼 배는 물결에 묻혀 비치지 않으므로 서서히 거둔다
      const now = g.getAttribute('iNow') as BufferAttribute | undefined
      if (!now || g.instanceCount > 64) return 1
      for (let i = 0; i < g.instanceCount; i++) {
        if (!within(at.set(now.getX(i), now.getY(i), now.getZ(i)), SHIP)) continue
        if (night) return 1
        most = Math.max(most, 1 - MathUtils.smoothstep(at.distanceTo(c.position), FAR_SHIP * 0.7, FAR_SHIP))
      }
    }
    return most < 0.02 ? 0 : most
  }

  render(renderer: WebGPURenderer, scene: Scene, camera: PerspectiveCamera, level: number, width: number, height: number) {
    const h = camera.position.y - level
    // 밤의 빛기둥은 높이 날아도 또렷하다. 낮에는 화소보다 작은 물결에 묻힌다
    const top = world.night.value > DARK ? HIGHEST.night : HIGHEST.day
    const want = this.enabled && h > 0.05 ? 1 - MathUtils.smoothstep(h, top * 0.6, top) : 0
    this.on.value = want * this.strength
    if (want <= 0) return
    const w = Math.max(8, Math.round(width * this.scale))
    const v = Math.max(8, Math.round(height * this.scale))
    // 그림과 그때의 행렬을 함께 쓰므로 한 프레임 묵은 그림도 제자리에 비친다. 크게 움직이지 않았으면 두 프레임에 한 번만 그린다
    const ahead = camera.getWorldDirection(new Vector3())
    const still = this.drawn.eye.distanceTo(camera.position) < 0.5 + h * 0.04 && this.drawn.ahead.dot(ahead) > 0.9992
    this.rested = !this.rested && still && this.target.width === w && this.target.height === v
    if (this.rested) return
    this.drawn.eye.copy(camera.position)
    this.drawn.ahead.copy(ahead)
    if (this.countdown-- <= 0) {
      this.pick(scene, camera.position, h < CITY_BELOW)
      this.countdown = 22
    }
    if (this.target.width !== w || this.target.height !== v) {
      this.target.setSize(w, v)
      this.streaks.setSize(w, Math.ceil(v / FOLD))
    }

    const c = this.camera
    const range = placeMirrorCamera(c, camera, level)
    this.strength = this.sees(c)
    this.on.value = want * this.strength
    if (this.strength <= 0) {
      // 다음 프레임에 다시 본다
      this.drawn.eye.set(Infinity, 0, 0)
      return
    }

    const lights = this.cascades?.lights ?? []
    // 그림자 차례(engine/lib/sun-shadow.ts)가 이번 프레임에 쉬게 한 단계를 되살리지 않도록 값을 기억했다 되돌린다
    const scheduled = lights.map((l) => l.shadow.autoUpdate)
    lights.forEach((l) => (l.shadow.autoUpdate = false))
    const auto = scene.matrixWorldAutoUpdate
    scene.matrixWorldAutoUpdate = false
    swap.resetRendererAndSceneState(renderer, scene, this.state)
    renderer.setClearColor(0x000000, 0)
    renderer.setRenderTarget(this.target)
    renderer.setMRT(this.outputs)
    renderer.render(scene, c)
    const dark = world.night.value > DARK
    if (dark) {
      renderer.setMRT(null)
      renderer.setRenderTarget(this.streaks)
      this.fold.render(renderer)
    }
    this.color.value = dark ? this.streaks.texture : this.target.textures[0]
    this.folded.value = dark ? 1 : 0
    swap.restoreRendererAndSceneState(renderer, scene, this.state)
    scene.matrixWorldAutoUpdate = auto
    lights.forEach((l, i) => (l.shadow.autoUpdate = scheduled[i]))

    this.matrix.value.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse)
    this.pixelsPerRadian.value = v / range
  }
}

/** 작거나 잎처럼 성긴 물체뿐인 기능은 비추지 않는다 */
const SKIP = /^(sea|outer|vegetation|trees|props|night)/
const CITY = new Set(['facade'])
/** 늘 비추는 큰 배와 크레인. 작은 배는 상공에서 화소 몇 개뿐인데 둘레의 물이 그 배까지의 거리로 읽혀 고리가 생기므로 낮게 날 때만 비춘다 */
const BIG_FIELD = /^(water-lights|container_ship|cargo_ship|passenger_ship|sts_crane|gantry_crane)/
const BOAT_FIELD = /^(fishing_boat|yacht|tug|barge)|^$/
/** 랜드마크의 볼트판, 받침 같은 잔부품 묶음(landmark-geometry.ts의 small). 물결에 뭉개져 보이지 않는데 삼각형은 많다 */
const SMALL = /\/7$/
/** 바닥에 깔리거나 가늘어 수면에서 보이지 않는 재질(구역의 zone-*도 같은 규칙). shade = 그림자만 드리우는 상자라 비추면 물에 검은 얼룩이 진다 */
const FLAT = /^(sea|outer|roof|sign|wire|canopy)|ground|road|sand|water|decal|(?<!campus-)window|frame|foam|shade/
