import { Fn, dot, float, max, min, screenSize, screenUV, vec2, vec3, vec4, type N } from '../../../shared/tsl/tsl'
import { world } from '../../../shared/tsl/world'

/**
 * 시간 누적이 흐린 만큼 되살리는 선명함. 밝기를 0~1로 누른 값에서 위아래·좌우 넷과 견줘 대비가 견디는 만큼만 세운다(FSR1의 RCAS와 같은 한도).
 * 선형 장면값에 바로 걸면 밤의 등불과 해 번쩍임 둘레에 검은 테가 생긴다. 부산 3D의 화면 합성에서 가져왔다.
 */
export const sharpened = (t: N, amount: number): N =>
  Fn(() => {
    const px = vec2(1).div(screenSize)
    const pressed = (c: N): N => {
      const y = dot(max(c.rgb, 0), vec3(0.2126, 0.7152, 0.0722)).mul(world.exposure)
      return y.div(y.add(1))
    }
    const c = t.sample(screenUV).toVar()
    const m = pressed(c).toVar()
    const [a, b, d, e] = [
      [0, -1],
      [0, 1],
      [-1, 0],
      [1, 0],
    ].map(([x, y]) => pressed(t.sample(screenUV.add(px.mul(vec2(x, y))))).toVar())
    const lo = min(min(a, b), min(d, e))
    const hi = max(max(a, b), max(d, e))
    const hitMin = min(lo, m).div(hi.mul(4).max(1e-5))
    const hitMax = float(1).sub(max(hi, m)).div(lo.mul(4).sub(4).min(-1e-5))
    // 혼자 튀는 화소(흩뿌려 그린 잎의 가장자리)는 결이 아니라 잡음이다. 튀는 만큼 덜 세운다
    const speck = a
      .add(b)
      .add(d)
      .add(e)
      .mul(0.25)
      .sub(m)
      .abs()
      .div(max(hi, m).sub(min(lo, m)).max(1e-4))
      .clamp(0, 1)
    const lobe = max(float(-0.1875), min(max(hitMin.negate(), hitMax), 0))
      .mul(amount)
      .mul(speck.mul(-0.85).add(1))
    const sharp = a.add(b).add(d).add(e).mul(lobe).add(m).div(lobe.mul(4).add(1)).clamp(0, 0.998)
    const back = (v: N): N => v.div(v.oneMinus())
    const gain = back(sharp)
      .div(max(back(m), 1e-6))
      .clamp(0.5, 2)
    return vec4(c.rgb.mul(gain), c.a)
  })()
