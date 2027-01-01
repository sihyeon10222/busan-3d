import { Vector4 } from 'three/webgpu'
import { attribute, cos, float, floor, int, mix, sin, smoothstep, step, uniformArray, vec2, vec3, type N } from '../../../shared/tsl/tsl'
import { maps } from '../../../shared/tsl/world'
import { speciesOf } from './species'

/** iColor의 넷째 값: 나무 종류 + 숲이면 128 */
export const treeKind = () => {
  const code = attribute('iColor', 'vec4').a.mul(255).add(0.5).floor()
  const inForest = step(128, code)
  return { kind: int(code.sub(inForest.mul(128))), inForest }
}

/**
 * shared의 instanceTransform과 같은 규약(iPos.w = 세로축 회전, iScale.w = 기울기)을 정점 계산이 적게 드는 꼴로 쓴다.
 * 나무는 기울기가 3도 안쪽이라 사인 대신 각도 그대로를 곱한다.
 */
export const stand = () => {
  const ip = attribute('iPos', 'vec4')
  const is = attribute('iScale', 'vec4')
  const c = cos(ip.w).toVar()
  const s = sin(ip.w).toVar()
  const unit = (1.5 * Math.PI) / 180
  const tz = is.w.mod(256).sub(128).mul(unit)
  const tx = floor(is.w.div(256)).sub(128).mul(unit)
  const spin = (v: N): N => vec3(v.x.mul(c).add(v.z.mul(s)), v.y, v.z.mul(c).sub(v.x.mul(s)))
  return {
    at: ip.xyz,
    size: is.xyz,
    spin,
    /** 원형의 자리 -> 나무 밑동에서 잰 자리 */
    place: (v: N): N => {
      const g = v.mul(is.xyz)
      return spin(vec3(g.x.add(g.y.mul(tz)), g.y, g.z.sub(g.y.mul(tx))))
    },
    /** 그루마다 다른 0~1 */
    random: vec2(ip.x, ip.z).dot(vec2(12.9898, 78.233)).sin().mul(43758.5453).fract(),
  }
}

/** 수종마다의 잎 색 셋과 성질을 원형의 번호로 찾는 표 */
export const speciesTable = (names: string[]) => {
  const all = names.map(speciesOf)
  const color = (k: 0 | 1 | 2) => uniformArray(all.map((s, i) => new Vector4(...s.leaf[k], [s.spread, s.gloss, s.through][k] ?? i)))
  const [a, b, c] = [color(0), color(1), color(2)]
  return (kind: N) => {
    const [fresh, turning, turned] = [a.element(kind), b.element(kind), c.element(kind)]
    return {
      spread: fresh.w,
      gloss: turning.w,
      through: turned.w,
      /** 물든 정도(0~1) -> 색 */
      at: (t: N): N => mix(mix(fresh.rgb, turning.rgb, smoothstep(0.05, 0.5, t)), turned.rgb, smoothstep(0.5, 0.98, t)),
    }
  }
}

/** iColor의 앞 셋: 물든 정도, 색조(누런 쪽 ~ 푸른 쪽), 밝기 */
export const treeTone = () => {
  const c = attribute('iColor', 'vec4')
  return {
    turn: c.r,
    tint: mix(vec3(1.13, 1.02, 0.82), vec3(0.86, 0.98, 1.12), c.g).mul(c.b.mul(0.7).add(0.65)),
  }
}

/** 넓은 숲에서 비탈과 골을 따라 얼룩지는 색. 그루마다의 차이만으로는 멀리서 고른 무늬가 된다. 천천히 변하는 값이라 정점에서 나무의 자리로 읽는다 */
export const standVariety = (): N => {
  const at = attribute('iPos', 'vec4').xz
  const n = maps.noise.sample(at.mul(0.006 / 4)).level(0).x
  const m = maps.noise.sample(at.yx.mul(0.025 / 4).add(0.37)).level(0).x
  return mix(vec3(1.16, 1.04, 0.84), vec3(0.82, 0.95, 1.02), smoothstep(0.25, 0.75, n)).mul(smoothstep(0.2, 0.8, m).mul(0.3).add(0.85))
}

/** 숲에서는 이웃 나무가 옆을 막아 아래로 갈수록 어둡다. height는 나무 높이를 1로 본 자리. */
export const forestShade = (height: N, inForest: N): N => mix(float(1), smoothstep(0.1, 0.85, height).mul(0.72).add(0.28), inForest)

/** 원형 나무의 키(m). 숲에 심는 종류의 평균 */
export const TALL = 8.4
