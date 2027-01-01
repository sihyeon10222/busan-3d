import { float, floor, fract, mix, smoothstep, vec2, type N } from '../../../shared/tsl/tsl'

/**
 * 숲의 수종 갈래를 자리(동, 남)만으로 정한다. 덮개 재질(셰이더)과 숲에 심는 나무(CPU)가 같은 식을 써야
 * 솔숲으로 칠한 덮개 밑에 솔이 선다. 그림을 읽지 않으므로 표본기를 쓰지 않는다.
 */
export const SPECIES = {
  /** 갈래 덩어리의 크기(m)와 그 가장자리를 흩는 잔 무늬의 크기 */
  patch: 170,
  ragged: 47,
  /** 이 값 아래는 솔숲. 부산의 산은 곰솔이 촘촘하다(사진의 황령산·태종대). 0.47에서는 둥근 활엽수가 절반을 넘어 연둣빛 덩어리가 늘어섰다 */
  pine: 0.56,
  /** 영도 남쪽 끝과 태종대의 바닷바람 받는 비탈은 해송이 많다. 남쪽(three z, m)으로 갈수록 문턱을 이만큼 올린다 */
  coast: { from: 4800, to: 6600, more: 0.24 },
  /** 대숲 덩어리의 크기(m)와 문턱. 대숲은 마을 가까운 숲 가장자리에만 선다 */
  grove: 85,
  bamboo: 0.74,
}

const frac = (v: number) => v - Math.floor(v)

/**
 * 사인을 쓰지 않는 해시(0~1). 사인은 GPU마다 끝자리가 달라 CPU의 값과 맞출 수 없다.
 * 셰이더는 32비트 실수로 계산하므로 여기서도 단계마다 32비트로 자른다. 아니면 끝자리가 달라져 다른 값이 된다.
 */
export const hash2 = (x: number, y: number) => {
  const f = Math.fround
  const a = f(frac(f(x * f(0.1031))))
  const b = f(frac(f(y * f(0.1031))))
  const d = f(f(a * f(b + f(33.33))) + f(f(b * f(a + f(33.33))) + f(a * f(a + f(33.33)))))
  return f(frac(f(f(f(a + d) + f(b + d)) * f(a + d))))
}

/** 격자점의 난수를 부드럽게 이은 잡음(0~1). */
export const valueNoise = (x: number, y: number) => {
  const ix = Math.floor(x)
  const iy = Math.floor(y)
  const fx = x - ix
  const fy = y - iy
  const ux = fx * fx * (3 - 2 * fx)
  const uy = fy * fy * (3 - 2 * fy)
  const top = hash2(ix, iy) + (hash2(ix + 1, iy) - hash2(ix, iy)) * ux
  const bottom = hash2(ix, iy + 1) + (hash2(ix + 1, iy + 1) - hash2(ix, iy + 1)) * ux
  return top + (bottom - top) * uy
}

const ramp = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

/** 솔숲과 활엽수림을 가르는 값. 작을수록 솔숲이고 SPECIES.pine이 문턱이다 */
export const speciesField = (x: number, z: number) =>
  valueNoise(x / SPECIES.patch, z / SPECIES.patch) * 0.72 +
  valueNoise(x / SPECIES.ragged + 7.3, z / SPECIES.ragged - 3.1) * 0.28 -
  ramp(SPECIES.coast.from, SPECIES.coast.to, z) * SPECIES.coast.more

/** 대숲이 설 수 있는 덩어리인지(0~1). 숲 가장자리인지는 부르는 쪽이 따로 본다 */
export const bambooField = (x: number, z: number) => valueNoise(x / SPECIES.grove + 13.7, z / SPECIES.grove + 5.9)

export type Species = 'pine' | 'broadleaf' | 'bamboo'

/** 그 자리의 갈래. edge = 숲 가장자리(마을 쪽)인지 */
export const speciesAt = (x: number, z: number, edge: boolean): Species =>
  edge && bambooField(x, z) > SPECIES.bamboo ? 'bamboo' : speciesField(x, z) < SPECIES.pine ? 'pine' : 'broadleaf'

const hashNode = (p: N): N => {
  const a = fract(p.x.mul(0.1031)).toVar()
  const b = fract(p.y.mul(0.1031)).toVar()
  const d = a
    .mul(b.add(33.33))
    .add(b.mul(a.add(33.33)).add(a.mul(a.add(33.33))))
    .toVar()
  return fract(a.add(d).add(b.add(d)).mul(a.add(d)))
}

const noiseNode = (p: N): N => {
  const i = floor(p).toVar()
  const f = fract(p)
  const u = f
    .mul(f)
    .mul(float(3).sub(f.mul(2)))
    .toVar()
  const top = mix(hashNode(i), hashNode(i.add(vec2(1, 0))), u.x)
  const bottom = mix(hashNode(i.add(vec2(0, 1))), hashNode(i.add(vec2(1, 1))), u.x)
  return mix(top, bottom, u.y)
}

/** 0~1의 부드러운 잡음(셰이더). valueNoise와 같은 식 */
export const fieldNoise = (p: N): N => noiseNode(p)

/**
 * 셰이더 쪽의 같은 식. xz = 세계 좌표(동, 남). pine과 bamboo는 0~1의 몫이고 경계가 한두 그루 폭으로 풀린다.
 * edge = 숲 가장자리인 정도(0~1)
 */
export const speciesNodes = (xz: N, edge: N) => {
  const s = noiseNode(xz.div(SPECIES.patch))
    .mul(0.72)
    .add(noiseNode(xz.div(SPECIES.ragged).add(vec2(7.3, -3.1))).mul(0.28))
    .sub(smoothstep(SPECIES.coast.from, SPECIES.coast.to, xz.y).mul(SPECIES.coast.more))
  const g = noiseNode(xz.div(SPECIES.grove).add(vec2(13.7, 5.9)))
  return {
    pine: smoothstep(SPECIES.pine - 0.03, SPECIES.pine + 0.03, s).oneMinus(),
    bamboo: smoothstep(SPECIES.bamboo - 0.02, SPECIES.bamboo + 0.03, g).mul(edge),
  }
}
