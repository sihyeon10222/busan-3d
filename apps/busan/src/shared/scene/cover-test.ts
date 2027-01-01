import { Box3, BoxGeometry, Group, Mesh, MeshBasicNodeMaterial, Vector3, type WebGPURenderer } from 'three/webgpu'

/** 이만큼(ms) 줄곧 가려져 있어야 가려진 것으로 친다. 가로수나 차가 스칠 때마다 켜졌다 꺼지지 않게 한다 */
const HOLD = 700
/** 땅에서 이 높이(m) 위에서는 재지 않는다. 하늘에서는 가리는 것이 없다. 켜고 끄는 높이를 달리해 경계에서 되풀이하지 않는다 */
const LOW = { on: 70, off: 90 }
/** 몇 프레임에 한 번 재는지 */
const EVERY = 3
/** 이보다 가까운 상자는 늘 보이는 것으로 친다(m). 눈이 상자 안에 있으면 앞면이 없어 가려진 것으로 나온다 */
const NEAR = 60

interface Item {
  mesh: Mesh
  box: Box3
  /** 마지막으로 가려지지 않았던 때(ms) */
  seen: number
  hidden: boolean
}

/** 이어서 가려진 시간으로 가려졌는지 정한다. 보이면 곧바로 풀고, 가려지는 쪽은 HOLD만큼 기다린다. */
export const settleCover = (it: { seen: number; hidden: boolean }, occluded: boolean, now: number) => {
  if (!occluded) {
    it.seen = now
    it.hidden = false
  } else if (now - it.seen > HOLD) it.hidden = true
}

/**
 * 거리에서 앞 건물에 통째로 가려진 큰 묶음(타일, 컨테이너 야적장)을 가려낸다. 화면에 아무것도 쓰지 않는 상자를 장면의 맨 끝에 그려
 * 깊이 검사를 지난 화소가 있는지 GPU에 묻는다(three의 occlusionTest. WebGPU와 WebGL2 모두 된다).
 * 답은 몇 프레임 늦게 온다. 모퉁이를 돌면 먼 묶음이 0.1초쯤 늦게 나타나므로, 바로 곁의 것에는 쓰지 않는다.
 * 묶음을 쥔 쪽이 hidden(key)을 보고 감추거나 내려놓는다.
 */
export class CoverTest {
  readonly group = new Group()
  enabled = true
  /** 이번에 재는 높이에 있는지 */
  private low = false
  private items = new Map<string, Item>()
  private frame = 0
  private now = 0
  private readonly unit = new BoxGeometry(1, 1, 1)
  private readonly material = new MeshBasicNodeMaterial({ colorWrite: false, depthWrite: false })

  constructor() {
    this.group.name = 'cover'
    this.group.visible = false
    this.material.name = 'cover-test'
  }

  /** 묶음의 상자(세계 좌표)를 알린다. 같은 key로 다시 부르면 상자만 바꾼다. */
  watch(key: string, box: Box3) {
    let it = this.items.get(key)
    if (!it) {
      const mesh = new Mesh(this.unit, this.material)
      mesh.name = `cover ${key}`
      ;(mesh as unknown as { occlusionTest: boolean }).occlusionTest = true
      // 가리는 것이 모두 그려진 뒤에 물어야 한다
      mesh.renderOrder = 1000
      mesh.matrixAutoUpdate = false
      const made: Item = { mesh, box: new Box3(), seen: this.now, hidden: false }
      // 답은 같은 그리기 묶음 안에서만 읽을 수 있다
      mesh.onBeforeRender = (renderer) => {
        const answer = (renderer as unknown as WebGPURenderer & { isOccluded(o: Mesh): boolean | null | undefined }).isOccluded(mesh)
        settleCover(made, answer === true, this.now)
      }
      this.items.set(key, (it = made))
      this.group.add(mesh)
    }
    it.box.copy(box)
    box.getCenter(it.mesh.position)
    box.getSize(it.mesh.scale)
    it.mesh.updateMatrix()
    it.mesh.matrixWorldNeedsUpdate = true
  }

  /** 앞의 것에 통째로 가려져 있는지 */
  hidden(key: string) {
    return this.low && !!this.items.get(key)?.hidden
  }

  /** 매 프레임 그리기 전에 부른다. height = 땅에서 잰 카메라의 높이(m) */
  update(eye: Vector3, height: number, now: number) {
    this.now = now
    const low = this.enabled && height < (this.low ? LOW.off : LOW.on)
    // 전에 낮게 있던 자리에서 가려졌던 답이 남아 있으면 새 자리에 내려온 순간 먼 건물이 몇 프레임 사라진다
    if (low && !this.low) for (const it of this.items.values()) settleCover(it, false, now)
    this.low = low
    this.group.visible = this.low && this.frame++ % EVERY === 0
    if (!this.group.visible) return
    for (const it of this.items.values()) {
      const near = it.box.distanceToPoint(eye) < NEAR
      it.mesh.visible = !near
      if (near) settleCover(it, false, now)
    }
  }
}

/** 앱에 하나. app이 장면에 넣고 매 프레임 갱신하며, 기능들은 watch와 hidden만 쓴다 */
export const cover = new CoverTest()
