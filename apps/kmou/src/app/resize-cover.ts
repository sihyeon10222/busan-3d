/** 덮개를 몇 장 그린 뒤에 걷을지. 시간 누적의 기록도 크기가 바뀌면 새로 시작해 첫 장이 거칠다 */
const HOLD = 3

/**
 * 캔버스의 크기를 바꾸는 동안 방금 그린 그림을 위에 덮는다. 캔버스는 크기를 적는 순간 지워지는데, WebKit은 같은 프레임에서
 * 바로 다시 그려도 이따금 빈 캔버스를 한 장 내보내 뒤의 배경이 번쩍인다. 자동 화질이 오르내리면 그때마다 깜빡인다.
 */
export class ResizeCover {
  private copy = document.createElement('canvas')
  private left = 0

  constructor(private canvas: HTMLCanvasElement) {
    this.copy.setAttribute('aria-hidden', 'true')
    Object.assign(this.copy.style, { position: 'fixed', left: '0', top: '0', width: '100%', height: '100%', pointerEvents: 'none', visibility: 'hidden' })
    this.copy.width = this.copy.height = 1
    canvas.after(this.copy)
  }

  get on() {
    return this.left > 0
  }

  /** 그린 직후, 같은 일 안에서 부른다. 나중에는 WebGPU 캔버스의 그림을 읽지 못한다 */
  take() {
    const { width, height } = this.canvas
    this.copy.width = width
    this.copy.height = height
    this.copy.getContext('2d')!.drawImage(this.canvas, 0, 0)
    this.copy.style.visibility = 'visible'
    this.left = HOLD
  }

  /** 덮은 채 크기가 또 바뀌었다 */
  extend() {
    if (this.left) this.left = HOLD
  }

  /** 새 크기로 한 장 그릴 때마다 부른다 */
  drawn() {
    if (!this.left || --this.left) return
    this.copy.style.visibility = 'hidden'
    // 4K 창에서 33MB다. 쓰지 않는 동안 쥐고 있지 않는다
    this.copy.width = this.copy.height = 1
  }
}
