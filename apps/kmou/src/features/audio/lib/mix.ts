/** 소리의 크기를 정하는 데 쓰는, 지금 자리의 사정 */
export interface Scene {
  /** 물가까지의 거리(m). 멀면 큰 값 */
  shore: number
  /** 땅 위의 높이(m) */
  height: number
  indoors: boolean
  /** 0 = 낮, 1 = 밤 */
  night: number
  /** 지금 부는 바람(0~1). 바람 소리와 잎과 깃발이 함께 따른다 */
  gust: number
  /** 있는 방의 종류. 밖이면 null, 버스 안이면 bus */
  room: string | null
}

/** 켜 둔 소리 갈래마다의 크기(0~1) */
export interface Levels {
  sea: number
  wind: number
  /** 부두와 항만에서 깔리는 낮은 웅웅거림 */
  harbour: number
  /** 나무가 바로 곁에 있을 때의 잎 소리와 풀벌레. 나무의 많고 적음은 방향마다 따로 곱한다 */
  leaves: number
  insects: number
  /** 실내의 공조와 전등 */
  room: number
  /** 바깥 소리가 벽을 지나 들어오는 몫과, 그때 남는 높은 소리의 끝(Hz) */
  through: number
  muffle: number
}

const clamp = (v: number) => Math.min(1, Math.max(0, v))

/** 공조가 센 방과 조용한 방. 없으면 0.3 */
const HUM: Record<string, number> = {
  lab: 0.42,
  workshop: 0.4,
  cafeteria: 0.45,
  court: 0.35,
  auditorium: 0.22,
  stair: 0.12,
  dorm: 0.16,
  reading: 0.2,
  stacks: 0.24,
  bus: 0,
}

/**
 * 자리에 따라 바탕 소리를 섞는다.
 * 파도는 물가에서 크고 250m쯤에서 사라지며, 높이 날수록 바람이 커진다. 밤에는 바람이 잦고 파도와 항만의 소리가 또렷하다.
 * 실내에서는 바깥 소리가 벽에 막혀 작고 먹먹해지고, 공조 소리가 깔린다. 버스 안은 유리 한 겹이라 덜 막힌다.
 */
export const mixFor = (s: Scene): Levels => {
  const near = clamp(1 - s.shore / 250)
  const low = clamp(1 - s.height / 400)
  const aboard = s.room === 'bus'
  const inside = s.indoors || aboard
  const calm = 1 - 0.45 * s.night
  return {
    sea: near * near * low * (0.55 + 0.25 * s.night),
    wind: (0.1 + 0.5 * clamp(s.height / 250)) * calm * (0.55 + 0.9 * s.gust),
    harbour: clamp(1 - s.shore / 900) * clamp(1 - s.height / 700) * (0.25 + 0.3 * s.night),
    leaves: (0.12 + 0.88 * s.gust * s.gust) * calm,
    insects: s.night * 0.5,
    room: inside ? (HUM[s.room ?? ''] ?? 0.3) : 0,
    through: aboard ? 0.4 : s.indoors ? 0.12 : 1,
    muffle: aboard ? 1800 : s.indoors ? 700 : 16000,
  }
}

/** 바람의 세기(0~1). 주기가 서로 어긋난 물결을 겹쳐, 잦아들었다 몰아치기를 되풀이하되 같은 박자가 돌아오지 않는다 */
export const gustAt = (t: number) => {
  const w = 0.5 * Math.sin(t * 0.19) + 0.3 * Math.sin(t * 0.43 + 1.7) + 0.2 * Math.sin(t * 1.13 + 0.6)
  const u = clamp(0.5 + 0.5 * w)
  return u * u * (3 - 2 * u)
}

/** 파도가 밀려왔다 빠지는 박자(0.55~1). 8초 안팎으로 밀려오되 큰 물결과 작은 물결이 번갈아 온다 */
export const swellAt = (t: number) => 0.775 + 0.225 * Math.sin(t * 0.78) * (0.7 + 0.3 * Math.sin(t * 0.17 + 1))

/** 손잡이의 자리(0~1)를 소리의 배율로. 귀는 배율이 아니라 비로 듣는다. 곧이곧대로 쓰면 손잡이의 위쪽 절반이 거의 같게 들린다 */
export const taper = (v: number) => clamp(v) ** 2

/** 먼 소리는 높은 소리부터 공기에 먹힌다. 거리(m)에서 남는 높은 소리의 끝(Hz) */
export const airCutoff = (distance: number) => Math.max(700, 20000 / (1 + distance / 130))
