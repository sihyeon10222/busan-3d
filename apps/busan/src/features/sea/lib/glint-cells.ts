import { hash3 } from '../../../shared/tsl/math'
import { Fn, If, abs, dot, float, floor, fract, log2, max, min, mix, sin, smoothstep, uint, uvec3, vec2, type N } from '../../../shared/tsl/tsl'

/** 칸의 한 변 = 화소 하나가 덮는 길이의 몇 배인가. 점 하나가 화소 한둘이 되게 잡았다(1.4면 색종이를 뿌린 것처럼 굵다) */
export const CELL_PIXELS = 0.85
/** 이보다 낮게 스치는 시선에서는 칸을 더 키우지 않는다. 수평선 쪽의 점은 화소 아래로 눌려 고른 빛 띠로 이어진다 */
export const LOWEST_VIEW = 0.14
/** 칸마다 난수를 바꾸는 박자(초) */
const BEAT = 0.32
/** 가장 작은 칸은 2^-4m. 좌표를 정수로 바꿀 때 음수가 되지 않게 더하는 값도 여기서 정한다 */
const FINEST = -4
const OFFSET = 2 ** 22

/** 가까운 물(화소 5~25cm)에서 점을 옆으로 늘리는 배율. 가까운 윤슬은 둥근 점이 아니라 물마루를 따라 누운 조각이다(사진 haeundae_17) */
const WIDEN = 2
export const glintWidth = (footprint: number) => {
  const t = Math.min(1, Math.max(0, (footprint - 0.05) / 0.2))
  return WIDEN + (1 - WIDEN) * t * t * (3 - 2 * t)
}

/**
 * 칸 안에서 켜지는 자리는 시선 방향으로 누운 가는 선이다. 선은 화면에서 앞뒤로 눌려 점이 된다.
 * 칸을 통째로 켜면 스치는 각에서 가로로 긴 줄이 되고, 화소만 한 정사각 칸은 앞뒤로 눌려 화소 안에서 평균이 된다.
 * down = 시선의 내려다보는 정도(세로 성분), footprint = 화소 하나가 덮는 길이(m). 반환: 선의 반폭(칸의 몫)과 선이 칸을 덮는 몫
 */
export const glintStrip = (down: number, footprint = 1) => {
  const half = Math.min(0.5, Math.max(LOWEST_VIEW, down) * glintWidth(footprint))
  // 선의 가장자리 절반은 부드럽게 꺼진다: 덮는 폭 = 2 x (반폭의 3/4)
  return { half, cover: Math.min(1, 1.5 * half) }
}

/**
 * 평균 밝기 mean을 지키면서 점으로 나눈다. 켜진 칸은 적어도 peak만큼 밝고, 평균이 낮은 곳은 켜지는 칸이 드물어진다.
 * 반환: 칸이 켜질 확률과 켜진 선의 밝기. 확률 x 덮는 몫 x 밝기 = mean
 */
export const glintSplit = (mean: number, cover: number, peak: number) => {
  const chance = Math.min(1, mean / (cover * peak))
  return { chance, value: chance > 0 ? mean / (chance * cover) : 0 }
}

/**
 * 화소 하나에 드는 반짝임의 수에서 점의 진하기(0~1)를 정한다. 드물면(1개 이하) 낱개의 점으로 튀고, 많으면 서로 메워 고른 광택이 된다.
 * 수가 n인 무작위 점의 밝기는 평균의 1/sqrt(n)만큼 흔들린다. 이것이 없으면 높이 올라도 점이 화소만 한 크기로 남아 바다에 눈이 내린 것처럼 보인다
 */
export const glintGrain = (count: number) => 1 / Math.sqrt(Math.max(1, count))

/**
 * 반짝임 하나가 화소에 주는 밝기. 물결의 작은 면이 해를 비춘 넓이는 그대로인데 화소가 덮는 수면은 거리의 제곱으로 넓어지므로 넓이에 반비례한다.
 * lone = 수면 1m2에 반짝임이 하나일 때의 밝기, most = 화면에서 넘지 못하는 밝기
 */
export const glintUnit = (lone: number, area: number, most: number) => Math.min(lone / Math.max(area, 1e-6), most)

/** 화소가 덮는 길이(m)와 내려다보는 정도에서 칸의 단계(log2 m)를 정한다. */
export const glintLevel = (footprint: number, down: number) => Math.max(FINEST, Math.log2((footprint * CELL_PIXELS) / Math.max(down, LOWEST_VIEW)))

interface Input {
  /** 수면 위의 자리(동, 남 m) */
  p: N
  /** 화소 하나가 덮는 길이(m) */
  footprint: N
  /** 시선의 내려다보는 정도(세로 성분) */
  down: N
  /** 보는 쪽을 가리키는 수평 단위 벡터 */
  flat: N
  /** 고른 반짝임(화소 안의 평균 밝기, 한 채널) */
  mean: N
  /** 수면 1m2에 반짝임이 하나일 때 그 밝기(mean과 같은 단위) */
  lone: N
  /** 켜진 점 하나의 밝기 상한(mean과 같은 단위) */
  peak: N
  t: N
}

/**
 * 윤슬의 점. 세계 좌표를 화소 크기에 맞춘 칸으로 나누고 칸마다, 박자마다 다른 난수로 켜고 끈다.
 * 반환: mean에 곱할 배율(칸 전체로 평균하면 1). 가까이서는 낱개의 점이 튀고, 화소 하나에 여럿이 드는 거리부터 은빛 광택으로 녹는다.
 * 칸 크기는 2의 거듭제곱이고 두 단계를 섞는다. 한 단계만 쓰면 크기가 바뀌는 거리에 고리가 생긴다.
 */
export const glintCells = ({ p, footprint, down, flat, mean, lone, peak, t }: Input): N =>
  Fn(() => {
    const at = vec2(p).toVar()
    const low = max(down, LOWEST_VIEW).toVar()
    const level = max(log2(footprint.mul(CELL_PIXELS).div(low)), FINEST).toVar()
    const lo = floor(level).toVar()
    const half = min(low.mul(mix(float(WIDEN), float(1), smoothstep(0.05, 0.25, footprint))), 0.5).toVar()
    const cover = min(half.mul(1.5), 1).toVar()
    const unit = min(lone.mul(down).div(footprint.mul(footprint)), peak)
    const count = mean.div(unit.max(1e-9)).toVar()
    const grain = count.max(1).sqrt().reciprocal().toVar()
    const chance = min(count.div(cover), 1).toVar()
    const across = vec2(flat.y.negate(), flat.x).toVar()
    const beat = t.div(BEAT).toVar()
    const out = float(1).toVar()
    // 반짝임이 없는 화소(해의 반대쪽 바다)와 고른 광택이 된 먼 화소는 난수를 만들지 않는다
    If(chance.greaterThan(1e-5).and(grain.greaterThan(0.06)), () => {
      const cell = (l: N): N => {
        const q = at.div(l.exp2()).toVar()
        const id = floor(q).toVar()
        const key = uvec3(uint(id.x.add(OFFSET)), uint(id.y.add(OFFSET)), uint(l.sub(FINEST)))
        // 칸마다 박자의 위상과 선의 자리가 다르다
        const own = hash3(key).toVar()
        const phase = beat.add(own.x).toVar()
        const roll = hash3(
          uvec3(
            key.x,
            key.y,
            uint(floor(phase))
              .mul(uint(7919))
              .add(key.z.mul(uint(131)))
              .add(uint(17)),
          ),
        ).toVar()
        const centre = own.yz.mul(0.5).add(0.25)
        const off = abs(dot(q.sub(id).sub(centre), across))
        const line = smoothstep(half.mul(0.5), half, off).oneMinus()
        // 켜졌다 꺼지는 한 박자의 밝기(평균 1)
        const pulse = sin(fract(phase).mul(Math.PI)).pow(2).mul(2)
        // 켜진 점끼리도 밝기가 다르다(평균 1의 지수분포). 모두 같은 흰색이면 종이 조각을 뿌린 것처럼 보인다
        const glow = roll.y.max(1e-4).log().negate()
        return roll.x.lessThan(chance).select(line.mul(pulse).mul(glow), float(0))
      }
      out.assign(mix(float(1), mix(cell(lo), cell(lo.add(1)), level.sub(lo)).div(chance.mul(cover)), grain))
    })
    return out
  })()
