import { DataArrayTexture, HalfFloatType, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, RGBAFormat, Vector3 } from 'three/webgpu'
import { dropPixels } from '../../../shared/scene/release-uploaded'
import { Fn, If, mix, select, texture, uniform, vec4, type N } from '../../../shared/tsl/tsl'
import { FRAMES, type WaveLoop, type WaveTile } from './wave-bake'

/**
 * 물결 세 판의 기울기와 높이. 처음 한 번 워커가 한 바퀴를 계산해 그림 배열로 올리고, 그 뒤로는 두 장면 사이를 섞어 읽기만 한다.
 * (매 프레임 GPU에서 사인파를 더하는 방식은 8ms나 들어 버렸다.) 판마다 되풀이 시간이 달라 겹치면 되풀이가 눈에 띄지 않는다.
 * 화소 = (기울기 x, 기울기 z, 높이, 기울기 제곱). 네 번째 값의 밉이 "화소 안에서 사라진 물결"의 분산을 알려 준다.
 */
export class WaveField {
  readonly periods: number[]
  /** 아직 계산 중인 판의 수. 그동안 바다는 잔잔하다 */
  pending: number
  /** 판마다 기울기 제곱의 평균. 계산이 끝나기 전에는 잔잔하므로 0 */
  private variance: { value: number }[]
  private maps: DataArrayTexture[]
  /** x, y = 섞을 두 장면의 번호, z = 섞는 비율 */
  private clocks = [] as { value: Vector3 }[]

  /** size = 그림의 한 변. 워커는 기기 단계의 값을 보지 못하므로 일감과 함께 넘긴다 */
  constructor(
    private tiles: WaveTile[],
    readonly size: number,
  ) {
    this.periods = tiles.map((t) => t.period)
    this.pending = tiles.length
    this.variance = tiles.map(() => uniform(0))
    this.maps = tiles.map((tile, i) => {
      const map = new DataArrayTexture(new Uint16Array(size * size * 4 * FRAMES), size, size, FRAMES)
      map.type = HalfFloatType
      map.format = RGBAFormat
      map.wrapS = map.wrapT = RepeatWrapping
      map.magFilter = LinearFilter
      map.minFilter = LinearMipmapLinearFilter
      map.generateMipmaps = true
      map.anisotropy = 4
      map.needsUpdate = true
      this.clocks[i] = uniform(new Vector3())
      const w = new Worker(new URL('./wave-bake.worker.ts', import.meta.url), { type: 'module' })
      w.onmessage = (e: MessageEvent<WaveLoop>) => {
        ;(map.image as { data: Uint16Array }).data = e.data.pixels
        this.variance[i].value = e.data.variance
        map.needsUpdate = true
        this.pending--
        w.terminate()
      }
      w.postMessage({ tile, size })
      // 올린 뒤에는 CPU 사본을 버린다(세 장이 25MB). 빈 그림을 한 번 올리고 워커의 결과를 한 번 더 올릴 뿐이다
      return dropPixels(map)
    })
  }

  /** 정점에서 판 k를 읽는다. 두 장면을 섞어 매끄럽게 움직인다. */
  sampleLevel(k: number, uv: N, lod: N): N {
    const c = this.clocks[k] as unknown as N
    const at = (layer: N) => texture(this.maps[k], uv).depth(layer.toInt()).level(lod)
    return mix(at(c.x), at(c.y), c.z)
  }

  /**
   * 화소에서 판 k를 읽는다. 가까이에서는 두 장면을 섞고, 멀리에서는 둘 가운데 하나를 화소마다 무작위로 골라
   * 읽는 양을 반으로 줄인 뒤 섞는 일은 시간 누적에 맡긴다. 물결이 화소보다 작아질수록(gone이 1에 가까울수록)
   * 분산의 평균으로 녹아들고, 1이면 아예 읽지 않는다.
   */
  sample(k: number, uv: N, seed: N, near: N, gone: N): N {
    const c = this.clocks[k] as unknown as N
    // 시간 누적 안티에일리어싱이 화소를 여러 번 나눠 읽으므로 한 단계 가까이 또렷한 밉을 쓴다
    const at = (q: N, layer: N) => texture(this.maps[k], q).depth(layer.toInt()).bias(-0.7)
    return Fn(() => {
      const q = uv.toVar()
      const close = near.toVar()
      const pick = seed.lessThan(c.z).toVar()
      const lost = gone.toVar()
      const mean = vec4(0, 0, 0, this.variance[k]).toVar()
      const v = vec4(mean).toVar()
      If(lost.lessThan(1), () => {
        v.assign(at(q, select(close, c.x, select(pick, c.y, c.x))))
        If(close, () => {
          v.assign(mix(v, at(q, c.y), c.z))
        })
        v.assign(mix(v, mean, lost))
      })
      return v
    })()
  }

  update(t: number) {
    this.tiles.forEach((tile, i) => {
      const x = ((((t / tile.loop) % 1) + 1) % 1) * FRAMES
      const a = Math.floor(x) % FRAMES
      this.clocks[i].value.set(a, (a + 1) % FRAMES, x - Math.floor(x))
    })
  }
}
