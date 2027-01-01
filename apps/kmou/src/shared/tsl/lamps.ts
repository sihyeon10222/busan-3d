import { Vector4 } from 'three/webgpu'
import {
  Fn,
  If,
  Loop,
  cameraPosition,
  exp,
  float,
  max,
  mix,
  normalWorld,
  positionWorld,
  saturate,
  smoothstep,
  uniform,
  uniformArray,
  vec2,
  vec3,
  type N,
} from './tsl'
import { LAMP_COLOR, LAMP_FULL, LAMP_GAIN, areaUv, insideArea, maps, world } from './world'

/** 한 화소에서 세는 가로등의 수 */
export const LAMP_POINTS = 12
/** 가로등의 빛은 이 거리(m) 안의 것만 하나씩 센다. 그 밖은 구워 둔 그림(maps.lamps)이 맡는다 */
export const LAMP_REACH = 95
/** 갑판등은 이만큼 더 먼 것으로 친다. 갑판등은 그 배의 갑판만 비추는데, 거리만 보고 고르면 부두를 비추는 가로등을 밀어낸다 */
const DECK_FAR = 2

/**
 * 카메라 둘레의 가로등: 자리(x, y, z)와 세기. 등이 없는 칸은 세기가 0이다. 소품(가로등)을 놓는 쪽이 채우고(fillLamps) 바깥 재질과 나무가 읽는다.
 * 가까이는 그림으로 굽지 않는다. 벽과 잎이 등을 마주 본 쪽만 밝아야 하는데 그림에는 방향이 없다.
 */
const lampPoints = uniformArray(Array.from({ length: LAMP_POINTS }, () => new Vector4(0, -1e4, 0, 0)))
/** 하나씩 세는 등이 닿는 거리. 등이 촘촘한 곳에서는 열두 개가 95m보다 가까이에서 끝난다 */
const lampReach = uniform(LAMP_REACH)
const lampCount = uniform(0, 'int')

/**
 * 카메라에서 가까운 차례로 고른 등과, 다음 등(열셋째)까지의 거리로 정한 끝. 끝에서 서서히 꺼져, 세는 등이 바뀔 때 빛이 튀지 않는다.
 * deck = 배열의 이 자리부터는 갑판등이다
 */
export const pickLamps = (lamps: ArrayLike<number>, eye: { x: number; y: number; z: number }, deck = lamps.length) => {
  const near: { d: number; i: number }[] = []
  for (let i = 0; i < lamps.length; i += 4) {
    const d = Math.hypot(lamps[i] - eye.x, lamps[i + 1] - eye.y, lamps[i + 2] - eye.z) * (i < deck ? 1 : DECK_FAR)
    if (d < LAMP_REACH) near.push({ d, i })
  }
  near.sort((p, q) => p.d - q.d)
  const reach = near[LAMP_POINTS]?.d ?? LAMP_REACH
  return {
    reach,
    picked: near.slice(0, LAMP_POINTS).map((n) => ({
      at: [lamps[n.i], lamps[n.i + 1], lamps[n.i + 2]] as const,
      power: lamps[n.i + 3] * LAMP_GAIN * Math.min(1, Math.max(0, (reach - n.d) / (reach * 0.3))),
    })),
  }
}

/** lamps = 등마다 x, y, z, 세기 */
export const fillLamps = (lamps: ArrayLike<number>, eye: { x: number; y: number; z: number }, deck?: number) => {
  const { reach, picked } = pickLamps(lamps, eye, deck)
  lampReach.value = reach
  lampCount.value = picked.length
  const out = lampPoints.array as Vector4[]
  for (let k = 0; k < LAMP_POINTS; k++) {
    const p = picked[k]
    if (p) out[k].set(...p.at, p.power)
    else out[k].set(0, -1e4, 0, 0)
  }
}

/**
 * 등갓. 가로등은 아래를 비춘다: 등보다 높은 벽에는 새어 나온 빛만 조금 닿는다. up = 면에서 등으로 향하는 단위 벡터의 높이 성분.
 * 이것이 없으면 다가갈 때마다 건물의 맨 위층까지 누렇게 밝아진다
 */
const shaded = (up: N): N => smoothstep(-0.1, 0.35, up).mul(0.9).add(0.1)
/** 구운 그림을 벽에서 읽는 몫. 가까운 등을 하나씩 센 값(등갓까지)의 평균에 맞췄다: 등의 높이까지는 땅과 같고 그 위는 새어 나온 빛만 남는다. h = 땅에서의 높이(m) */
const climbed = (h: N): N => mix(float(1), float(0.16), smoothstep(5, 10, h)).mul(exp(h.sub(10).max(0).div(-18)))
/** 벽은 제 앞의 땅이 받은 빛을 받는다. 벽에서 이만큼(m) 나간 자리의 그림을 읽어, 길을 등진 벽이 길가의 벽처럼 밝아지지 않게 한다 */
const AHEAD = 4

/**
 * 밤하늘이 주는 빛(복사조도)의 바닥값. 그려 넣은 밤하늘만으로는 가로등 사이의 잔디와 숲이 완전히 검어 오려 낸 종이처럼 보인다.
 * 실제로는 도시 불빛이 비친 하늘과 둘레가 되비추는 빛이 어둠을 메운다(연출). 등 밑보다 푸르고 훨씬 약하다.
 */
const FILL = [0.00025, 0.00036, 0.00058] as const
/** open = 하늘이 열린 정도(0~1)에 곱수를 얹은 값. 벽은 그대로 받고, 어두운 색인 땅과 잎은 몇 배로 받아야 모양이 읽힌다. facing이면 위를 본 면이 더 밝다 */
export const nightFill = (open: N, facing = true): N =>
  vec3(...FILL)
    .mul(world.lamps)
    .mul(facing ? normalWorld.y.mul(0.35).add(0.65) : 0.75)
    .mul(open)

/** 유리질이 아닌 단단한 면의 프레넬(수직 4%). c = 시선과 면의 법선이 이루는 각의 코사인 */
const grazed = (c: N): N => float(c).abs().oneMinus().max(0).pow(5).mul(0.96).add(0.04)

/** 등 하나가 면에 비친 윤. 확산(반사율 x 빛)과 같은 눈금이라 1/pi는 등의 세기에 이미 들어 있다 */
const sheen = (l: N, v: N, rough: N, n: N): N => {
  const half = l.add(v).normalize().toVar()
  const a2 = rough.pow(4).max(1e-3).toVar()
  const nh = n.dot(half).max(0).toVar()
  const k = nh.mul(nh).mul(a2.sub(1)).add(1).toVar()
  const lh = l.dot(half).max(0).toVar()
  return a2
    .div(
      k
        .mul(k)
        .mul(max(lh.mul(lh), 0.06))
        .mul(rough.mul(rough).add(0.5))
        .mul(4),
    )
    .mul(grazed(lh))
}

/**
 * 비스듬히 볼수록 매끈해 보이는 정도를 넣은 거칠기. 아스팔트와 보도블록은 위에서 보면 거칠지만, 낮은 해나 등을 마주 보고 스쳐 보면
 * 알갱이의 윗면만 이어져 길이 번들거린다. 보통의 반사 식(GGX)은 거칠기가 각과 상관없어 이 윤이 없다
 */
export const slickened = (rough: N, hard: N): N => {
  const c = positionWorld.sub(cameraPosition).normalize().y.abs()
  return float(rough).mul(mix(float(1), float(0.56), c.oneMinus().pow(6).mul(hard)))
}

/**
 * 밤에 가로등이 주는 빛의 세기. 낮에는 셈을 건너뛴다.
 * facing(등으로 향하는 단위 벡터)이 면이 그 등의 빛을 받는 몫을 정하고, broad는 방향을 모르는 먼 등(그림)의 빛에 곱할 몫이다.
 * gloss = 면의 거칠기. 주면 등이 비친 윤(정반사)도 함께 세어 둘째 값으로 돌려준다.
 * 둘은 카메라에서의 거리로 이어진다. 합이 1이라 어느 거리에서나 같은 밝기다. wall = 면의 법선(벽이 제 앞을 읽게 한다).
 * near = 가까운 등을 하나씩 센다. vertex = 정점 셰이더에서 센다(그림의 어느 단계를 읽을지 스스로 정하지 못한다)
 */
const gather = (at: N, facing: (toLamp: N) => N, broad: N, near = true, vertex = false, gloss: N = null, wall: N = null): N =>
  Fn(() => {
    const p = vec3(at).toVar()
    const far = float(broad).toVar()
    const read = (map: N, uv: N): N => (vertex ? map.sample(uv).level(0) : map.sample(uv)).r
    const uv = areaUv(wall ? p.add(vec3(wall.x, 0, wall.z).mul(AHEAD)) : p).toVar()
    const ground = read(maps.terrain, areaUv(p)).toVar()
    const out = float(0).toVar()
    const shine = float(0).toVar()
    const v = cameraPosition.sub(p).toVar()
    const away = v.length().toVar()
    v.divAssign(away)
    const rough = gloss ? float(gloss).toVar() : null
    // 가까운 등은 열두 개뿐이라, 카메라에서 멀어질수록 그 자리를 비추는 등이 빠진다. 빠지기 전에 그림으로 넘긴다
    const w = near ? smoothstep(lampReach.mul(0.35), lampReach.mul(0.7), away).toVar() : float(1)
    If(world.lamps.greaterThan(0.001), () => {
      if (near)
        Loop(lampCount, ({ i }: { i: N }) => {
          const lamp = lampPoints.element(i)
          const d = lamp.xyz.sub(p).toVar()
          const r2 = d.dot(d).max(1).toVar()
          const l = d.div(r2.sqrt()).toVar()
          const got = facing(l).div(r2).mul(lamp.w).mul(shaded(l.y)).mul(w.oneMinus()).toVar()
          out.addAssign(got)
          if (rough) shine.addAssign(sheen(l, v, rough, wall ?? normalWorld).mul(got))
        })
      const baked = (vertex ? maps.lamps.sample(uv).level(0) : maps.lamps.sample(uv)).toVar()
      const l = baked.r
      const h = p.y.sub(ground).max(0).toVar()
      out.addAssign(
        l
          .mul(l)
          .mul(LAMP_FULL * LAMP_GAIN)
          .mul(climbed(h))
          .mul(insideArea(uv))
          .mul(far)
          .mul(w),
      )
      // 배의 갑판등은 그림의 파랑에 따로 있다. 두 배 먼 것으로 쳐서 절반 거리에서 끝나므로 넘기는 자리도 절반이고, 갑판과 거주구가 높아 더 위까지 닿는다
      const deck = near ? smoothstep(lampReach.mul(0.35), lampReach.mul(0.5), away) : float(1)
      out.addAssign(
        baked.b
          .mul(baked.b)
          .mul(LAMP_FULL * LAMP_GAIN)
          .mul(exp(p.y.sub(ground).sub(13).max(0).div(-4)))
          .mul(insideArea(uv))
          .mul(far)
          // 갑판을 비추는 등이라 뱃전에는 조금만 닿는다. 그림에는 방향이 없어 몫으로 줄인다
          .mul(0.35)
          .mul(deck),
      )
      if (rough) {
        // 먼 등의 윤: 비스듬히 보면 등 밑의 빛이 보는 쪽으로 길게 끌린다. 등은 화소 너머에 있으므로 그쪽의 그림을 당겨 읽는다
        const lean = v.xz.length().div(v.y.max(0.02)).toVar()
        const q = maps.lamps.sample(areaUv(p.sub(vec3(v.x, 0, v.z).normalize().mul(lean.mul(2.2).min(13))))).toVar()
        const e = q.r
          .mul(q.r)
          .add(q.b.mul(q.b).mul(0.35))
          .mul(LAMP_FULL * LAMP_GAIN)
        shine.addAssign(e.mul(climbed(h)).mul(insideArea(uv)).mul(w).mul(normalWorld.y.max(0)).mul(grazed(v.y)).mul(rough.oneMinus().mul(2.6)))
      }
      out.mulAssign(world.lamps)
      shine.mulAssign(world.lamps)
    })
    return gloss ? vec2(out, shine) : out
  })()

/** 구운 그림의 빛을 면이 받는 몫: 위를 본 면과 벽은 그대로, 아래를 본 면은 절반 */
const facingGround = (n: N): N => smoothstep(-1, 0, n.y).mul(0.5).add(0.5)

/** 매끈한 땅(찻길, 보도)이 받는 가로등 빛과 거기 비친 윤(저마다 색 포함). 앞의 것에는 반사율을 곱하고 뒤의 것은 그대로 더한다 */
export const lampGround = (rough: N, normal: N = normalWorld): { pool: N; sheen: N } => {
  const n = float(1).mul(normal).toVar()
  const e = gather(positionWorld, (l) => n.dot(l).max(0), facingGround(n), true, false, rough, n).toVar('lampGround')
  return { pool: vec3(...LAMP_COLOR).mul(e.x), sheen: vec3(...LAMP_COLOR).mul(e.y) }
}

/** 단단한 면(땅, 벽, 차)이 받는 가로등 빛(색 포함). 재질의 반사율을 곱해 발광으로 낸다 */
export const lampPool = (): N => {
  const n = normalWorld.toVar()
  return vec3(...LAMP_COLOR).mul(gather(positionWorld, (l) => n.dot(l).max(0), facingGround(n), true, false, null, n))
}

/**
 * 잎이 받는 가로등 빛의 세기. 정점마다 셈해 화소로 넘긴다: 잎은 여러 겹이라 화소마다 세면 겹친 만큼 되풀이한다.
 * 앞면은 넓게 감싸는 확산, 뒷면은 잎을 뚫고 나온 빛이다(features/vegetation의 LeafLighting과 같은 몫). 등을 등진 쪽도 다 검지 않다.
 * normal을 주지 않으면 가까운 등을 세지 않고 구운 그림의 빛만 받는다(먼 나무).
 */
export const lampOnLeaves = (at: N, normal: N = null): N =>
  gather(
    at,
    (l) => {
      const nl = normal.dot(l).toVar()
      return saturate(nl.add(0.35).div(1.35))
        .mul(0.7)
        .add(saturate(nl.negate().add(0.45).div(1.45)).mul(0.3))
    },
    float(0.55),
    !!normal,
    true,
  )
