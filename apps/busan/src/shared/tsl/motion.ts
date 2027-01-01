import { Fn, positionPrevious, vec3, type N } from './tsl'

/**
 * 재질의 positionNode로 정점을 옮길 때 이전 프레임의 자리도 함께 알려 준다.
 * three는 positionNode를 쓰면 이전 자리를 원래 형상 그대로 두어, 시간 누적 안티에일리어싱이 엉뚱한 화소를 끌어온다(잔상).
 */
export const movedPosition = (now: N, before: N = now): N =>
  Fn((builder: { needsPreviousData(): boolean }) => {
    const p = vec3(now).toVar()
    if (builder.needsPreviousData()) positionPrevious.assign(before)
    return p
  })()
