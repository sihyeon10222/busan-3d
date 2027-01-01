import { float, mix, vec3 } from '../../../shared/tsl/tsl'
import { createGround, stepBl } from './ground-base'
import { LAYER as L, type Surfaces } from './surfaces'
import type { ZoneLight } from './zone-light'

/** 서면 교통섬의 잔디: 마른 끝이 섞인 짧은 풀. 가까이는 turf 식생이 덮는다. lib_hero_mats2.py의 lawn(). */
export const createLawnMaterial = (s: Surfaces, light: ZoneLight) =>
  createGround(
    'zone-lawn-ground',
    s,
    light,
    ({ P, gx, gy, near, n0, n1, n2, n3, tint }, out) => {
      const size = s.sizeOf(L.grass)
      const dry = stepBl(n1.mul(0.6).add(n2.mul(0.5)), 0.38, 0.68)
      const c = mix(vec3(0.07, 0.09, 0.03), vec3(0.205, 0.165, 0.088), dry)
        .mul(mix(float(1), n3.mul(0.75).add(0.6), near))
        .mul(tint(L.grass, size).mul(0.7).add(0.3))
        .mul(n0.mul(0.3).add(0.85))
      const bare = stepBl(n1.mul(0.5).add(n0.mul(0.5)), 0.62, 0.72)
      out.color.assign(mix(c, vec3(0.11, 0.082, 0.055).mul(n3.mul(0.5).add(0.75)), bare.mul(0.7)))
      out.rough.assign(0.95)
      out.spec.assign(0.3)
      out.slope.assign(s.relief(P.div(size), float(L.grass), gx.div(size), gy.div(size)).mul(0.8))
    },
    0.45,
  )
