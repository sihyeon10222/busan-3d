/** 다음 프레임까지 쉰다. 그 프레임의 시각(ms)을 준다. */
export const nextFrame = () => new Promise<number>((r) => requestAnimationFrame(r))

/**
 * 긴 계산을 프레임마다 조금씩 나눠 하는 몫. 일의 매듭마다 `if (pace.spent) await pace.rest()`를 적는다.
 * setTimeout으로 쉬면 한 프레임 사이에 여러 번 돌아와 결국 한꺼번에 하게 되므로 꼭 다음 프레임을 기다린다.
 */
export class Pace {
  private since = performance.now()
  private frame = 0

  /** budget: 한 프레임에 쓸 시간(ms) */
  constructor(private budget: number) {}

  get spent() {
    return performance.now() - this.since >= this.budget
  }

  /** 다음 프레임까지 쉰다. 여러 일이 한 몫을 나눠 쓰면 한 프레임에 하나씩 번갈아 깨어난다. */
  async rest() {
    let t = await nextFrame()
    while (t === this.frame) t = await nextFrame()
    this.frame = t
    this.since = performance.now()
  }
}

/** 받은 타일을 다듬는 잔일들이 함께 쓰는 몫. 타일마다 따로 두면 열 장이 한꺼번에 올 때 프레임마다 열 배를 쓴다 */
export const tilePace = new Pace(3)
