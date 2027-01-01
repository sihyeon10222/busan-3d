/** 차가 앞뒤로 기우는 한도(라디안). 도로 자료에는 비탈을 가로지르며 벽처럼 선 토막이 있어, 그대로 따르면 차가 곤두서 바닥을 드러낸다 */
export const MAX_TILT = (12 * Math.PI) / 180

/** 이보다 가파른 자리(라디안)에는 차를 세워 두지 않는다. 12도로 잘라도 바퀴가 눈에 띄게 뜬다 */
const NO_PARKING = (20 * Math.PI) / 180

export const clampTilt = (pitch: number) => Math.max(-MAX_TILT, Math.min(MAX_TILT, pitch))

export const parkable = (pitch: number) => Math.abs(pitch) <= NO_PARKING

/**
 * 세워 둔 차 자료(traffic/parked의 p_rs)의 기울기를 푼다. 반환은 앞이 들리면 양수(라디안).
 * 자료의 값은 Blender의 y축 회전이라 앞이 들리면 음수다. 그대로 쓰면 오르막의 차가 거꾸로 기운다
 */
export const parkedTilt = (packed: number) => -((packed / 65535) * 180 - 90) * (Math.PI / 180)
