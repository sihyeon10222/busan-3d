import { rtt } from 'three/tsl'
import { dot, log2, max, screenUV, uniform, vec2, vec3, vec4, type N } from '../../../shared/tsl/tsl'
import { world } from '../../../shared/tsl/world'

/** 가운데 회색(스톱) */
const MIDDLE = Math.log2(0.18)
/** 밝기가 이보다 적게(스톱의 제곱) 흔들리면 결로, 많이 흔들리면 빛과 그늘의 경계로 본다 */
const EDGE = 0.5

/**
 * 지역 노출. 사진가가 그늘을 조금 열고 밝은 벽을 조금 누르듯, 넓은 밝기만 가운데로 모으고 결의 대비는 그대로 둔다.
 * 넓은 밝기는 유도 필터로 잰다: 둘레 안에서 밝기가 크게 갈리는 곳(나무와 하늘의 경계)은 제 값을 따라가므로 테가 생기지 않는다.
 * 1/16 크기 그림 셋으로 계산해 온 화면에서도 0.2ms 안쪽이다.
 */
export const localTone = (color: N) => {
  /** 그늘을 여는 몫, 밝은 곳을 누르는 몫(0~1) */
  const open = uniform(0.27)
  const close = uniform(0.22)
  const stops = (c: N): N =>
    log2(
      dot(max(c.rgb, 0), vec3(0.2126, 0.7152, 0.0722))
        .mul(world.exposure)
        .clamp(2 ** -11, 2 ** 5),
    )
  const target = (node: N, scale: number): N => rtt(node, null as never, null as never, { resolutionScale: scale, depthBuffer: false } as never)
  /** 이웃 화소 사이를 읽어 한 번에 넷씩 평균한다 */
  const around = (read: (uv: N) => N, texel: N, ring: [number, number, number][]): N => {
    const all = ring.reduce((s, r) => s + r[2], 0)
    return ring.map(([x, y, w]) => read(screenUV.add(texel.mul(vec2(x, y)))).mul(w / all)).reduce((a: N, b: N) => a.add(b))
  }
  const four: [number, number, number][] = [
    [-1, -1, 1],
    [1, -1, 1],
    [-1, 1, 1],
    [1, 1, 1],
  ]
  const wide: [number, number, number][] = [-2, 0, 2].flatMap((y) =>
    [-2, 0, 2].map((x) => [x * 0.75, y * 0.75, (x ? 1 : 2) * (y ? 1 : 2)] as [number, number, number]),
  )
  const quarter = target(
    around(
      (uv) => {
        const l = stops(color.sample(uv)).toVar()
        return vec4(l, l.mul(l), 0, 1)
      },
      vec2(1).div(vec2(color.size())),
      four,
    ),
    0.25,
  )
  const sixteenth = target(
    around((uv) => quarter.sample(uv), vec2(1).div(vec2(quarter.size())), four),
    1 / 16,
  )
  const fit = target(
    (() => {
      const m = around((uv) => sixteenth.sample(uv), vec2(1).div(vec2(sixteenth.size())), wide).toVar()
      const spread = m.y.sub(m.x.mul(m.x)).max(0)
      const a = spread.div(spread.add(EDGE)).toVar()
      return vec4(a, m.x.mul(a.oneMinus()), 0, 1)
    })(),
    1 / 16,
  )
  const smooth = target(
    around((uv) => fit.sample(uv), vec2(1).div(vec2(fit.size())), wide),
    1 / 16,
  )
  /** c에 곱할 값 */
  const gain = (c: N): N => {
    const k = smooth.sample(screenUV)
    const off = k.x.mul(stops(c)).add(k.y).sub(MIDDLE).toVar()
    const lift = off.negate().sub(0.4).max(0).mul(open).min(1.5)
    const press = off.sub(1).max(0).mul(close)
    return lift.sub(press).exp2()
  }
  return { gain, open, close, owned: [quarter, sixteenth, fit, smooth] as { dispose(): void }[] }
}
