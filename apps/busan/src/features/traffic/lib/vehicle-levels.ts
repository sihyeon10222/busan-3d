/** 단계마다 닿는 거리와, 다음 단계와 겹쳐 섞는 폭(m). 승용차를 60도 화각으로 볼 때의 값 */
export const LEVELS = [
  { until: 36, blend: 6 },
  { until: 105, blend: 16 },
  { until: 320, blend: 40 },
  { until: 850, blend: 90 },
]

/**
 * 거리에 따라 그릴 단계 하나 또는 섞이는 둘을 고른다. out = [단계, 보이는 몫, 다음 단계, 그 나머지 몫]
 * 몫이 음수면 앞 단계가 비운 화소를 그린다. 두 몫을 더하면 늘 화면 전체가 된다.
 */
export const pickLevels = (d: number, out: Float32Array | number[]) => {
  for (let i = 0; i < LEVELS.length; i++) {
    const { until, blend } = LEVELS[i]
    if (d >= until) continue
    out[0] = i
    const t = (until - d) / blend
    if (t >= 1) {
      out[1] = 1
      return 1
    }
    // 몫이 0에 가까우면 그리는 쪽이 두 단계를 모두 건너뛰어, 하필 이 거리에 선 차가 그늘만 남기고 사라진다
    if (t < 0.02) {
      out[0] = i + 1
      out[1] = 1
      return 1
    }
    out[1] = t
    out[2] = i + 1
    out[3] = -t
    return 2
  }
  out[0] = LEVELS.length
  out[1] = 1
  return 1
}

const ramp = (x: number, a: number, b: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

/** 카메라에서 본 차. ahead는 차 앞쪽, side는 옆으로 잰 카메라의 자리(차 가운데 기준, m) */
export interface Sight {
  ahead: number
  side: number
  /** 차 길이의 절반, 폭의 절반 */
  half: number
  wide: number
  /** 카메라에서 차 가운데로 가는 방향이 시선과 같은 쪽인지(코사인) */
  facing: number
}

const gaps = ({ ahead, side, half, wide }: Sight) => [Math.max(0, Math.abs(ahead) - half), Math.max(0, Math.abs(side) - wide)]

/** 차체가 카메라에 닿았는지. 닿은 채로 그리면 껍데기 속이 보인다. room = 남겨 둘 틈(m) */
export const touches = (sight: Sight, room: number) => Math.hypot(...(gaps(sight) as [number, number])) < room

/**
 * 카메라 코앞의 달리는 차를 감출지. 켬과 끔뿐이고 그 사이는 fadeToward가 짧은 시간으로 잇는다.
 * 거리로 옅게 하면 신호 앞에 선 차가 반쯤 옅은 채로 남아 굵은 점무늬 유령이 된다.
 * 차로 한가운데에 선 카메라로 다가오는 차만 미리 감추고, 보도에 서서 옆으로 지나가는 차는 닿을 때만 감춘다.
 * hidden = 지금 감추고 있는지. 문턱에 걸친 차가 켜졌다 꺼졌다 하지 않게 다시 켤 때는 조금 더 떨어져야 한다
 */
export const hides = (sight: Sight, hidden: boolean) => {
  const slack = hidden ? 1 : 0
  if (touches(sight, 0.6 + slack * 0.4)) return true
  if (sight.facing < -0.2) return false
  const [along, beside] = gaps(sight)
  // 큰 차일수록 화면을 많이 가리므로 멀리서부터 비킨다
  return beside < 0.9 + slack * 0.3 && along < 4.4 + sight.half * 0.9 + slack * 1.4
}

/**
 * 멈춘 화면에서 카메라 앞을 막는 차인지. 흐르는 화면에서는 곧 지나가지만, 멈춘 화면에서는 버스 한 대가 거리를 다 가린 채로 남는다.
 * 차 길이에 견준 거리로 본다: 승용차는 5m, 버스는 12m 안에서 시야의 앞쪽에 있을 때. parked는 세워 둔 차라 더 가까이까지 둔다
 */
export const crowds = (sight: Sight, parked = false) =>
  sight.facing > 0.45 && Math.hypot(...(gaps(sight) as [number, number])) < sight.half * (parked ? 0.9 : 2.1) + (parked ? 0.4 : 0.2)

/** 감추거나 다시 켜는 데 걸리는 시간(초) */
export const FADE = 0.28
/** 이어지지 않은 차로 끝에서 이만큼(m) 남으면 감추기 시작한다 */
export const END = 7

/** 감춘 몫(0~1)을 want 쪽으로 dt초만큼 옮긴다. */
export const fadeToward = (now: number, want: boolean, dt: number) => (want ? Math.min(1, now + dt / FADE) : Math.max(0, now - dt / FADE))

/** 감춘 몫을 화면에 남길 화소의 비율로 바꾼다. 시작과 끝이 툭 끊기지 않게 한다 */
export const shown = (hidden: number) => 1 - ramp(hidden, 0, 1)
