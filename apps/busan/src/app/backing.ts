import type { TimeKey } from '../features/look'

/** 밑그림을 몇 장에 한 번 새로 깔지. 같은 프레임에 내보내면 둘이 함께 빌 수 있어 띄엄띄엄 바꾼다 */
const EVERY = 4
/** 캔버스의 크기가 바뀐 뒤 밑그림의 크기를 바꾸기까지 기다리는 장 수. 함께 바꾸면 그 프레임에 둘 다 빌 수 있다 */
const SETTLE = 16

/** 쓰는 만큼만 적은 WebGPU 캔버스의 모양. lib.dom에 아직 없다 */
interface CanvasContext {
  getCurrentTexture(): GPUTexture
  configure(c: { device: GPUDevice; format: string; usage: number; alphaMode: 'opaque' }): void
}
const contextOf = (c: HTMLCanvasElement) => c.getContext('webgpu') as unknown as CanvasContext | null
/** GPUTextureUsage의 COPY_DST와 RENDER_ATTACHMENT */
const USAGE = 0x02 | 0x10

/** 둘 다 비었을 때 비치는 맨 뒤의 색. 그 시간대 화면의 평균에 가까워야 번쩍이지 않는다 */
const BEHIND: Record<TimeKey, string> = { noon: '#87959c', afternoon: '#82909a', golden: '#6b675f', dusk: '#3a414d', night: '#1b2029' }

/** Safari와 iOS의 모든 브라우저 */
export const isWebKit = (ua: string) => /AppleWebKit/.test(ua) && !/Chrome|Chromium|Edg|Android/.test(ua)

/**
 * 캔버스 바로 뒤에 조금 전에 그린 그림을 깔아 둔다. WebKit은 GPU가 바쁘면 그리기를 마친 프레임에서도 이따금 빈 캔버스를 내보낸다
 * (투어 85초에 많게는 일곱 장). 뒤에 아무것도 없으면 로딩 배경이 번쩍여 화면이 깜빡인다.
 * 2D 캔버스로 베끼면 GPU가 끝나기를 기다려 한 장에 19ms가 든다. 같은 장치의 WebGPU 캔버스로 GPU 안에서 복사한다.
 */
export class Backing {
  private copy = document.createElement('canvas')
  private to = contextOf(this.copy)
  private ready = false
  private frame = 0
  private waited = 0
  private time: TimeKey | null = null

  constructor(
    private canvas: HTMLCanvasElement,
    private device: GPUDevice,
  ) {
    this.copy.setAttribute('aria-hidden', 'true')
    Object.assign(this.copy.style, { position: 'fixed', left: '0', top: '0', width: '100%', height: '100%', pointerEvents: 'none' })
    canvas.before(this.copy)
    // 밑그림보다 앞에 그려지게 한다
    canvas.style.position = 'relative'
  }

  /** 그린 직후, 같은 일 안에서 부른다. 나중에는 캔버스의 그림을 읽지 못한다 */
  drawn(time: TimeKey) {
    if (time !== this.time) {
      this.time = time
      document.documentElement.style.background = document.body.style.background = BEHIND[time]
    }
    const from = contextOf(this.canvas)?.getCurrentTexture()
    if (!from || !this.to) return
    const resized = this.copy.width !== from.width || this.copy.height !== from.height
    if (!resized && this.frame++ % EVERY) return
    if (resized && this.ready && this.waited++ < SETTLE) return
    this.waited = 0
    if (resized || !this.ready) {
      this.ready = true
      this.copy.width = from.width
      this.copy.height = from.height
      this.to.configure({ device: this.device, format: from.format, usage: USAGE, alphaMode: 'opaque' })
    }
    const e = this.device.createCommandEncoder()
    e.copyTextureToTexture({ texture: from }, { texture: this.to.getCurrentTexture() }, [from.width, from.height])
    this.device.queue.submit([e.finish()])
  }
}
