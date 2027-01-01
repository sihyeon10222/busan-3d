import { FloatType, NearestFilter, NodeMaterial, QuadMesh, RenderTarget, type WebGPURenderer } from 'three/webgpu'
import { dot, log2, max, uv, vec2, vec3, vec4, type N } from '../../../shared/tsl/tsl'

/** 재는 그림의 한 변(화소). 화소마다 화면을 TAPS x TAPS 자리에서 읽어 평균한다 */
const SIZE = 12
const TAPS = 4

/**
 * 화면이 얼마나 밝은지 잰다(사진기의 평균 측광). 장면색을 작은 그림으로 줄여 밝기의 로그를 담고, 그것을 되읽어 평균한다.
 * 가운데를 더 무겁게 친다. 로그 평균이라 창밖의 하늘이나 등불 같은 작은 밝은 면에 덜 끌려간다.
 */
export class ExposureMeter {
  private target = new RenderTarget(SIZE, SIZE, { type: FloatType, depthBuffer: false, magFilter: NearestFilter, minFilter: NearestFilter })
  private quad: QuadMesh
  private busy = false

  /** color = 노출을 곱하기 전의 장면색(선형) */
  constructor(color: N) {
    const m = new NodeMaterial()
    m.name = 'exposure-meter'
    let sum: N = null
    for (let j = 0; j < TAPS; j++)
      for (let i = 0; i < TAPS; i++) {
        const at = uv().add(vec2((i + 0.5) / TAPS - 0.5, (j + 0.5) / TAPS - 0.5).div(SIZE))
        const l = log2(max(dot(color.sample(at).rgb, vec3(0.2126, 0.7152, 0.0722)), 1e-6))
        sum = sum ? sum.add(l) : l
      }
    m.fragmentNode = vec4(sum.div(TAPS * TAPS), 0, 0, 1)
    this.quad = new QuadMesh(m)
  }

  /**
   * 화면 밝기의 로그(밑 2): 평균(mean)과, 열에 하나는 그보다 밝은 값(high). 앞의 측정이 아직 돌아오지 않았으면 null.
   * high는 그늘에 맞춰 노출을 열다가 햇빛 받은 땅을 하얗게 태우지 않으려고 본다
   */
  async measure(renderer: WebGPURenderer): Promise<{ mean: number; high: number } | null> {
    if (this.busy) return null
    this.busy = true
    const before = renderer.getRenderTarget()
    renderer.setRenderTarget(this.target)
    this.quad.render(renderer)
    renderer.setRenderTarget(before)
    const px = (await renderer.readRenderTargetPixelsAsync(this.target, 0, 0, SIZE, SIZE)) as Float32Array
    this.busy = false
    let sum = 0
    let all = 0
    const cells: number[] = []
    for (let j = 0; j < SIZE; j++)
      for (let i = 0; i < SIZE; i++) {
        const x = (i + 0.5) / SIZE - 0.5
        const y = (j + 0.5) / SIZE - 0.5
        const w = 1.4 - 2.2 * (x * x + y * y)
        sum += px[(j * SIZE + i) * 4] * w
        all += w
        cells.push(px[(j * SIZE + i) * 4])
      }
    cells.sort((a, b) => a - b)
    return { mean: sum / all, high: cells[Math.floor(cells.length * 0.88)] }
  }
}
