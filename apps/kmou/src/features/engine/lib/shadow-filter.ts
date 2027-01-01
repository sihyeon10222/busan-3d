import { If, cos, float, fract, dot, ivec2, screenCoordinate, select, sin, texture, uniform, vec2, Fn, type N } from '../../../shared/tsl/tsl'

/** 가린 것까지의 거리에 곱해 흐림의 반지름을 얻는 값. 해의 겉보기 반지름(0.0047라디안)보다 크게 잡는다. 습한 바다 공기에서는 해 둘레의 밝은 테까지 빛을 준다 */
const SUN_SIZE = 0.0055
/** 황금각. 원판 안에 표본을 고르게 흩는다 */
const GOLDEN = 2.399963

export interface FilterShape {
  /** 표본 수 */
  taps: number
  /** 가린 것을 찾는 표본 수 */
  looks: number
  /** 가장 좁은 흐림의 반지름(그림자 그림의 화소) */
  least: number
  /** 가린 것까지의 거리로 흐림을 정할 때의 가장 넓은 반지름(m). 0이면 늘 least */
  widest: number
  /** 프레임마다 표본을 돌린다. 시간 누적이 없으면 켜지 않는다(지글거린다) */
  spin: boolean
}

const vogel = (i: number, count: number, phi: N): N => {
  const r = Math.sqrt((i + 0.5) / count)
  return vec2(cos(phi.add(i * GOLDEN)), sin(phi.add(i * GOLDEN))).mul(r)
}

/**
 * 그림자의 가장자리. 가린 것이 멀수록 넓게 흐린다(해가 점이 아니라 원반이라서). 나무 밑의 볕 조각은 둥글게 번지고 벽 바로 밑은 또렷하다.
 * 가린 것의 깊이는 표본기 없이 그림의 화소를 바로 읽는다. 화소 단계의 표본기는 이미 한도(16개)에 가깝다.
 * width = 그림자 카메라의 너비(m), depth = 그 카메라의 앞뒤 길이(m). 카메라가 정해진 뒤 채운다.
 */
export const softShadow = (shape: FilterShape, size: number, reversed: boolean) => {
  const width = uniform(100)
  const depth = uniform(3199)
  const frame = uniform(0).onFrameUpdate(({ frameId }: { frameId: number }) => (shape.spin ? frameId % 32 : 0))
  const node = Fn(({ depthTexture, shadowCoord }: { depthTexture: never; shadowCoord: N }) => {
    const at = screenCoordinate.xy.add(frame.mul(5.588238))
    const phi = fract(fract(dot(at, vec2(0.06711056, 0.00583715))).mul(52.9829189))
      .mul(2 * Math.PI)
      .toVar()
    const map = texture(depthTexture)
    const least = float(shape.least / size)
    const taps = (radius: N): N => {
      let lit: N = float(0)
      for (let i = 0; i < shape.taps; i++)
        lit = lit.add(texture(depthTexture, shadowCoord.xy.add(vogel(i, shape.taps, phi).mul(radius))).compare(shadowCoord.z))
      return lit.div(shape.taps)
    }
    if (shape.widest <= 0) return taps(least)
    const search = float(shape.widest).div(width).toVar()
    let sum: N = float(0)
    let count: N = float(0)
    for (let i = 0; i < shape.looks; i++) {
      const q = shadowCoord.xy.add(vogel(i, shape.looks, phi.add(1.3)).mul(search))
      const z = map.load(ivec2(q.mul(size).clamp(0, size - 1))).r
      // 기울어진 면이 스스로를 가린 것으로 세지 않게 찾는 넓이만큼 여유를 둔다
      const nearer = (reversed ? z.sub(shadowCoord.z) : shadowCoord.z.sub(z)).mul(depth).toVar()
      const hit = select(nearer.greaterThan(0.12), float(1), float(0))
      sum = sum.add(nearer.mul(hit))
      count = count.add(hit)
    }
    const seen = count.toVar()
    const gap = sum.div(seen.max(1)).toVar()
    const out = float(1).toVar()
    // 둘레가 모두 가렸으면 그늘 한가운데다. 가장자리에서만 여러 번 읽는다. 하나도 가리지 않았어도 맞닿은 곳의 가는 그림자는 놓칠 수 있어 한 번은 읽는다
    If(seen.greaterThanEqual(shape.looks), () => {
      out.assign(0)
    })
      .ElseIf(seen.greaterThan(0), () => {
        out.assign(taps(gap.mul(SUN_SIZE).min(shape.widest).div(width).max(least)))
      })
      .Else(() => {
        out.assign(texture(depthTexture, shadowCoord.xy).compare(shadowCoord.z))
      })
    return out
  })
  return { node, width, depth }
}
