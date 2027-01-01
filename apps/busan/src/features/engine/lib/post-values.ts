/**
 * 화면 합성의 값. 사진 대조판으로 정했고 까닭은 docs/web/v2/work_post.md에 적었다.
 * 셰이더가 읽는 값과 같은 식을 시험할 수 있게 순수 함수로도 둔다.
 */

/** 번짐. 문턱과 눈부심 상한은 노출을 곱한 화면 밝기다 */
export const BLOOM = {
  strength: 0.16,
  radius: 0.5,
  /** 낮의 문턱. 유리와 차의 해 번쩍임만 넘는다 */
  day: 9,
  /** 밤의 문턱(가장 센 채널로 잰다)과 그 위로 서서히 켜지는 폭. 켜진 간판(화면 밝기 1.5~3)의 둘레가 제 색으로 번진다 */
  night: 1.125,
  soft: 1.6,
  /**
   * 밤에 번짐을 키우는 배율과 밤의 폭(0이면 좁은 밉이 세고 1이면 넓은 밉이 세다). 전구와 간판의 둘레만 번져야 한다.
   * 낮의 폭(0.5)에 2.5배로 두면 넓은 밉이 골목 전체에 뿌연 막을 깔아 화면의 가운뎃값이 7(L*) 올랐다
   */
  nightGain: 1.7,
  nightRadius: 0.05,
  /** 번짐에 넘기는 밝기의 상한. 해와 윤슬은 수백까지 올라가 그대로 넘기면 해를 마주 본 거리의 간판과 나무가 하얗게 덮인다 */
  glareDay: 12,
  glareNight: 14,
}

const byNight = (day: number, dark: number, night: number) => day + (dark - day) * Math.min(1, Math.max(0, night))
export const bloomThreshold = (night: number) => byNight(BLOOM.day, BLOOM.night, night)
export const bloomGlare = (night: number) => byNight(BLOOM.glareDay, BLOOM.glareNight, night)

/**
 * 시간 누적에서 새 프레임의 몫. 멈춰 있을 때는 적게 섞어 가는 선까지 모으고, 움직일 때는 많이 섞는다.
 * TAAU는 가는 선의 기록을 자르지 않고 지키는데, 적게 섞는 채로 움직이면 지나간 창살과 전선이 검은 점으로 남고 잎이 뭉개진다.
 * 장면의 빛이 바뀌는 동안(시간대를 섞을 때)과 카메라가 먼 자리로 건너뛴 프레임은 relight만큼 섞는다. 낮의 장면값은 밤의 천 배라,
 * 자르지 않고 지킨 가는 선의 옛 값이 밤 화면에 흰 점과 줄로 수백 프레임 남는다. 바뀜이 멎은 뒤에도 hold 프레임을 더 이어 옛 값을 다 턴다.
 */
export const FRAME_WEIGHT = { still: 0.025, moving: 0.16, settle: 0.9, relight: 0.55, hold: 12 }

export const nextFrameWeight = (last: number, moved: boolean, relit = false, w = FRAME_WEIGHT) =>
  relit ? w.relight : Math.max(moved ? w.moving : w.still, last * w.settle)

/**
 * 카메라가 멈춰 있을 때 움직이는 것(걷는 사람, 차)과 그 둘레에서 새 프레임의 몫. 몫을 화면 전체로 0.025까지 내려 두면 몸이 번지고
 * 지나간 자리가 옷 색의 줄로 남는다. 1에 가깝게 두면 발밑의 가는 선이 프레임마다 깜박인다.
 * from~to = 움직임으로 치기 시작하는 화면 속도(화소/프레임), around = 둘레를 살피는 거리(화소)
 */
export const MOVER = { weight: 0.5, from: 0.08, to: 0.3, around: [2, 5] }

/** 화소 하나의 몫. speed = 그 화소와 둘레에서 가장 빠른 움직임, still = 카메라가 멈춰 있는 정도(0~1). 셰이더와 같은 식이다 */
export const moverWeight = (base: number, speed: number, still: number, m = MOVER) => {
  const t = Math.min(1, Math.max(0, (speed - m.from) / (m.to - m.from)))
  return base + Math.max(0, m.weight - base) * t * t * (3 - 2 * t) * still
}

/** 카메라가 멈춰 있는 정도. 날아가는 동안에는 온 화면이 움직이므로 0이어야 한다. 아니면 누적이 사라진다 */
export const stillness = (weight: number, w = FRAME_WEIGHT) => Math.min(1, Math.max(0, (w.moving - weight) / (w.moving - w.still)))

/** 이 거리(m)를 한 프레임에 넘으면 날아간 것이 아니라 건너뛴 것이다. 가장 빠른 비행이 초당 1km 안팎이라 30장에서 33m쯤이다 */
export const LEAP = 60
/** 장면의 빛이 한 프레임에 이 몫 넘게 바뀌면 시간대를 섞는 중이다. 구름이 흐르거나 노출이 눈에 익는 것은 장면의 빛을 바꾸지 않는다 */
export const RELIT = 0.004
/** 빛의 세기 둘(지금, 지난 프레임)이 시간대를 섞는 만큼 갈렸는지. 세기는 해와 하늘빛처럼 0보다 큰 값들이다 */
export const relit = (now: readonly number[], last: readonly number[]) => now.some((v, i) => Math.abs(v - last[i]) > RELIT * Math.max(v, last[i], 1e-9))

/** 화면 공간 간접광(SSGI). radius는 화면 폭의 몫에 가까운 값(노드의 단위), albedo는 받는 면의 평균 반사율 */
export const GI = { strength: 1, radius: 12, thickness: 1, intensity: 10, albedo: 0.3 }

/**
 * 화면 공간 반사(SSR). distance·thickness는 m, skyOut은 건물이 가린 몫만큼 빼는 하늘 반사의 양.
 * glare는 비추는 쪽 밝기의 상한(노출 뒤)이다. 간판과 등은 화면 흰색의 수십 배라 그대로 비추면 어두운 노면에 흰 얼룩으로 넘친다
 */
export const REFLECT = { strength: 1, glare: 2.5, distance: 120, thickness: 0.5, quality: 0.35, skyOut: 1 }

/** 선명함의 세기(0~1) */
export const SHARPEN = 0.5

/**
 * 지역 노출. 둘레(화면 높이의 rows분의 sigma쯤으로 흐린 로그 휘도)가 가운데 회색(노출 뒤 0.18)에서 얼마나 벗어났는지로 연다.
 * open* = 어두운 둘레를 여는 쪽, close* = 밝은 둘레를 닫는 쪽. From = 손대지 않는 폭(스톱), Share = 그 밖의 몫, Most = 한도(스톱).
 * openKnee = 어두운 둘레 안에서도 이 밝기(노출 뒤)를 넘는 화소는 여는 양이 빠르게 줄고, closeKnee = 밝은 둘레 안에서도 이보다 어두운 화소는 닫지 않는다.
 * 무릎이 없으면 어두운 다리 밑에 붙은 하늘에 밝은 테가, 하늘에 붙은 건물 윗단에 어두운 테가 생긴다.
 * openMost는 3까지다. 그보다 크면 더 밝은 화소가 더 어둡게 나온다(post-values.test.ts)
 */
export const TONE = {
  strength: 1,
  rows: 48,
  sigma: 3,
  openFrom: 0.4,
  openShare: 0.75,
  openMost: 1.7,
  openKnee: 0.2,
  closeFrom: 1.5,
  closeShare: 0.6,
  closeMost: 1.2,
  closeKnee: 0.3,
}

/**
 * 지역 노출이 한 화소에 곱하는 수. around = 둘레의 밝기, own = 그 화소의 가장 밝은 채널(둘 다 노출을 곱한 선형값).
 * pipeline.ts의 셰이더와 같은 식이다.
 */
export const toneGain = (around: number, own: number, t = TONE) => {
  const below = Math.log2(0.18) - Math.log2(around)
  const up = Math.min(t.openMost, Math.max(0, below - t.openFrom) * t.openShare)
  const down = Math.min(t.closeMost, Math.max(0, -below - t.closeFrom) * t.closeShare)
  const open = (2 ** up - 1) / (1 + (own / t.openKnee) ** 2)
  const close = (1 - 2 ** -down) / (1 + (t.closeKnee / own) ** 2)
  return 1 + (open - close) * t.strength
}
