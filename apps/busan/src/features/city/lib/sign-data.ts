import {
  DataArrayTexture,
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  NearestFilter,
  NoColorSpace,
  RGBAFormat,
  RGBAIntegerFormat,
  UnsignedByteType,
  UnsignedIntType,
  Vector2,
  type Mesh,
} from 'three/webgpu'
import type { Container } from '../../../shared/lib/container'
import { loadJson, loadPixels } from '../../../shared/lib/loader'
import { dropPixels } from '../../../shared/scene/release-uploaded'
import { texture, uniform, uniformArray, type N } from '../../../shared/tsl/tsl'
import { LAYER, LayerPool, givers } from './sign-record'

interface LetterSheet {
  cols: number
  rows: number
  /** 숫자 0~9의 글자 번호(아파트의 동 번호) */
  digits: number[]
}

interface Held {
  data: Uint32Array
  first: number
  layers: number
  meshes: Set<Mesh>
}

const TEXELS = LAYER.width * LAYER.height

/**
 * 간판이 읽는 두 그림: 가까운 타일의 간판 기록(타일마다 층 몇 장)과 도시가 함께 쓰는 글자의 거리장 한 장.
 * 글자 그림은 첫 화면이 열린 뒤에 온다. 그때까지와 층이 모자랄 때는 정점에 실린 평균색으로 그린다.
 */
export class SignData {
  readonly records: DataArrayTexture
  readonly letters: N
  /** 글자 그림의 칸 수(가로, 세로) */
  readonly grid = uniform(new Vector2(1, 1))
  /** 글자 그림이 와 있으면 1 */
  readonly ready = uniform(0)
  readonly digits: N = uniformArray(Array.from({ length: 10 }, () => 0))
  private pool: LayerPool
  /** 지금 화면에 있는 타일의 기록 */
  private held = new Map<Uint32Array, Held>()

  constructor(layers: number) {
    this.pool = new LayerPool(layers)
    const t = new DataArrayTexture(new Uint32Array(TEXELS * 4 * layers), LAYER.width, LAYER.height, layers)
    t.format = RGBAIntegerFormat
    t.type = UnsignedIntType
    t.minFilter = t.magFilter = NearestFilter
    t.generateMipmaps = false
    t.needsUpdate = true
    this.records = t
    const none = new DataTexture(new Uint8Array(4), 1, 1, RGBAFormat, UnsignedByteType)
    none.needsUpdate = true
    this.letters = texture(none)
  }

  /** 글자 그림 네 장을 한 장의 네 채널로 합쳐 올린다. 한 장으로 받으면 손실 압축이 채널을 섞는다. */
  async load() {
    const sheet = await loadJson<LetterSheet>('global/letters.json')
    let out: Uint8Array<ArrayBuffer> | null = null
    let size = [0, 0]
    // 푼 그림은 장마다 30MB라 한 장씩 푼다
    for (let k = 0; k < 4; k++) {
      const p = await loadPixels(`global/letters_${k}.webp`)
      out ??= new Uint8Array(p.width * p.height * 4)
      size = [p.width, p.height]
      for (let i = 0; i < out.length; i += 4) out[i + k] = p.pixels[i]
    }
    const t = new DataTexture(out, size[0], size[1], RGBAFormat, UnsignedByteType)
    t.colorSpace = NoColorSpace
    t.generateMipmaps = true
    t.minFilter = LinearMipmapLinearFilter
    t.magFilter = LinearFilter
    t.needsUpdate = true
    const old = this.letters.value
    this.letters.value = dropPixels(t)
    old.dispose()
    this.grid.value.set(sheet.cols, sheet.rows)
    sheet.digits.forEach((d, i) => (this.digits.array[i] = d))
    this.ready.value = 1
  }

  /** 남은 층 수(확인 도구가 읽는다) */
  get free() {
    return this.pool.free
  }

  /**
   * 타일의 간판 기록을 층에 올리고 그 자리를 간판 메시에 적는다. 한 타일의 간판은 메시 여럿으로 나뉘지만 기록은 하나다.
   * 메시가 모두 버려지면 층을 돌려받는다. 자리가 없어 기다리던 타일은 share()가 챙긴다.
   */
  attach(mesh: Mesh, c: Container) {
    const data = c.data.s_rec as Uint32Array | undefined
    mesh.userData.record = -1
    if (!data) return
    let r = this.held.get(data)
    if (!r) this.held.set(data, (r = { data, first: -1, layers: LayerPool.needed(data.length / 4), meshes: new Set() }))
    r.meshes.add(mesh)
    if (r.first < 0) this.place(r)
    mesh.userData.record = r.first
    const held = r
    const back = () => {
      mesh.removeEventListener('dispose' as never, back)
      held.meshes.delete(mesh)
      if (held.meshes.size) return
      this.held.delete(held.data)
      if (held.first < 0) return
      this.pool.give(held.first, held.layers)
      held.first = -1
    }
    mesh.addEventListener('dispose' as never, back)
  }

  /** 층을 얻지 못한 타일에 가까운 것부터 자리를 준다. 빈자리가 없으면 훨씬 먼 타일의 층을 거둔다. 매 프레임 부르지만 기다리는 타일이 있을 때만 일한다. */
  share(eye: { x: number; z: number }) {
    const waiting = [...this.held.values()].filter((r) => r.first < 0)
    if (!waiting.length) return
    const away = (r: Held) => {
      const [m] = r.meshes
      return m ? Math.hypot(m.position.x - eye.x, m.position.z - eye.z) : Infinity
    }
    for (const w of waiting.sort((p, q) => away(p) - away(q))) {
      this.place(w)
      if (w.first >= 0) continue
      const held = [...this.held.values()].filter((r) => r.first >= 0)
      for (const g of givers(
        held.map((r) => ({ away: away(r), of: r })),
        away(w),
      )) {
        this.pool.give(g.first, g.layers)
        g.first = -1
        for (const m of g.meshes) m.userData.record = -1
        this.place(w)
        if (w.first >= 0) break
      }
    }
  }

  private place(r: Held) {
    r.first = this.pool.take(r.layers)
    if (r.first < 0) return
    ;(this.records.image.data as unknown as Uint32Array).set(r.data, r.first * TEXELS * 4)
    for (let k = 0; k < r.layers; k++) this.records.addLayerUpdate(r.first + k)
    this.records.needsUpdate = true
    for (const m of r.meshes) m.userData.record = r.first
  }
}
