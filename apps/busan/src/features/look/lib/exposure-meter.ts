import { NodeMaterial, QuadMesh, RenderTarget, type Texture, type WebGPURenderer } from 'three/webgpu'
import { float, log2, screenUV, texture, vec2, vec3, vec4, type N } from '../../../shared/tsl/tsl'
import { METER_HIGH, METER_LOW, SKY_SHARE, brightLog, meanLog } from './metering'

const W = 32
const H = 18
/** 몇 프레임에 한 번 잴지 */
const EVERY = 6

/**
 * 그려진 장면의 밝기를 잰다(휘도의 로그 평균). 화각마다 노출을 적어 두던 표 대신, 사진기처럼 보이는 것에 맞춰 노출을 정하는 데 쓴다.
 * 장면 그림을 32x18로 줄여 그리고 CPU로 읽어 온다. 읽기는 한두 프레임 늦게 온다.
 */
export class ExposureMeter {
  /** 마지막으로 잰 값(log2 휘도). 아직 못 쟀으면 null */
  value: number | null = null
  /** 화면의 밝은 쪽 30%의 로그 평균(log2 휘도) */
  bright = 0
  /** 하늘이 차지할 만큼의 밝은 쪽(SKY_SHARE)의 로그 평균(log2 휘도) */
  sky = 0
  private target = new RenderTarget(W, H, { depthBuffer: false })
  private quad: QuadMesh
  private waiting = false
  private frame = 0

  constructor(
    private renderer: WebGPURenderer,
    scene: Texture,
  ) {
    const m = new NodeMaterial()
    // 칸 하나가 화면의 40x40 화소쯤을 덮는다. 네 군데를 읽어 가는 선과 점에 덜 흔들리게 한다
    const taps = [
      [-0.25, -0.25],
      [0.25, -0.25],
      [-0.25, 0.25],
      [0.25, 0.25],
    ].map(([x, y]) => texture(scene, screenUV.add(vec2(x / W, y / H))).rgb.dot(vec3(0.2126, 0.7152, 0.0722)))
    const y: N = taps.reduce((a: N, b: N) => a.add(b)).div(4)
    const code = log2(y.clamp(METER_LOW, METER_HIGH).div(METER_LOW)).div(float(Math.log2(METER_HIGH / METER_LOW)))
    m.fragmentNode = vec4(vec3(code), 1)
    this.quad = new QuadMesh(m)
  }

  /** 매 프레임, 장면을 그리기 전에 부른다(앞 프레임의 장면을 잰다). */
  update() {
    if (this.waiting || this.frame++ % EVERY) return
    const { renderer } = this
    const before = renderer.getRenderTarget()
    renderer.setRenderTarget(this.target)
    this.quad.render(renderer)
    renderer.setRenderTarget(before)
    this.waiting = true
    void renderer
      .readRenderTargetPixelsAsync(this.target, 0, 0, W, H)
      .then((px) => {
        this.bright = brightLog(px as unknown as ArrayLike<number>)
        this.sky = brightLog(px as unknown as ArrayLike<number>, SKY_SHARE)
        this.value = meanLog(px as unknown as ArrayLike<number>)
      })
      .catch(() => undefined)
      .finally(() => (this.waiting = false))
  }
}
