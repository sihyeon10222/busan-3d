import { fract, screenCoordinate, uniform, type N } from './tsl'

/**
 * show(0~1)만큼의 화소만 남기는 가림(재질의 maskNode). 투명하게 섞지 않고 화소를 흩어 서서히 없앤다.
 * 그림자를 그릴 때도 같은 가림이 쓰이고 그때의 카메라는 그림자 카메라다. show를 카메라의 자리로 셈하지 말고 인스턴스 값으로 받는다.
 */
export const dissolve = (show: N): N => {
  const tick = uniform(0).onFrameUpdate(({ frameId }: { frameId: number }) => (frameId % 32) * 5.588)
  const at = screenCoordinate.xy.add(tick)
  const grain = fract(fract(at.x.mul(0.06711056).add(at.y.mul(0.00583715))).mul(52.9829189))
  return show.greaterThan(grain)
}
