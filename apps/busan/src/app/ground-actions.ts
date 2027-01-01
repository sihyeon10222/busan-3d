import { MathUtils, Vector3, type PerspectiveCamera, type Texture, type WebGPURenderer } from 'three/webgpu'
import type { FlyControls } from '../features/engine'
import type { Pose } from '../features/tour'
import { loadBin } from '../shared/lib/loader'
import { KIND_COST, TIGHT_COST, decodeSpots, facing, inSight, type Spots } from './landing-spots'
import { rayToGround, readDepth } from './pick-point'
import { createShore } from './shoreline'

const EYE = 1.7
/** 내려설 자리를 찾는 거리(m)와, 화면 가운데에서 벗어난 몫에 견주어 고개를 돌려야 하는 만큼의 값(반 바퀴) */
const FAR = 3500
const TURN_COST = 0.1

/** 걷기 시작할 자리와 그때 볼 쪽. yaw가 없으면 보던 쪽 그대로 */
export interface Landing {
  position: Vector3
  yaw?: number
}

/** 누른 점, 지도의 점, 걷기 시작할 땅처럼 "거기로 가기"에 필요한 자리를 계산한다. */
export const createGroundActions = (
  renderer: WebGPURenderer,
  camera: PerspectiveCamera,
  controls: FlyControls,
  depth: () => Texture | null,
  ready: (x: number, z: number) => Promise<void> = () => Promise.resolve(),
  /** 그 자리의 건물 높이(땅에서 m) */
  roofAt: (x: number, z: number) => number = () => 0,
) => {
  const { groundAt } = controls
  const above = (p: Vector3) => p.y - controls.floor(p.x, p.z)
  let shore: Promise<void> | null = null
  /** 물가 자료는 걸을 때만 쓰므로 처음 걸으려 할 때 받는다. 받지 못해도 지형 높이로 걷는다 */
  const knowShore = () =>
    (shore ??= loadBin('walk/shore.bin').then(
      (c) => void (controls.shore = createShore(c)),
      (e: unknown) => console.error('물가 자료를 받지 못함', e),
    ))

  let spots: Promise<Spots | null> | null = null
  /** 걷기 시작하기 좋은 자리들. 없으면 화면의 깊이만 보고 고른다 */
  const knowSpots = () => (spots ??= loadBin('walk/spots.bin').then(decodeSpots, () => null))

  /** 화면에 보이는 자리 가운데 한가운데에 가깝고, 고개를 덜 돌려도 앞이 트인 곳 */
  const choose = (s: Spots, shot: Awaited<ReturnType<typeof readDepth>>) => {
    const c = camera.position
    const from = camera.getWorldDirection(new Vector3())
    const yaw = Math.atan2(-from.x, -from.z)
    const list: { position: Vector3; yaw: number; u: number; v: number; score: number }[] = []
    for (let i = 0; i < s.kind.length; i++) {
      const [x, z] = [s.at[i * 2], s.at[i * 2 + 1]]
      if (Math.hypot(x - c.x, z - c.z) > FAR) continue
      const position = new Vector3(x, controls.floor(x, z), z)
      const p = position.clone().project(camera)
      if (Math.abs(p.x) > 0.9 || Math.abs(p.y) > 0.9 || position.clone().sub(c).dot(from) <= 0) continue
      const to = facing(s, i, yaw)
      if (to === null || !controls.canWalk(x, z)) continue
      const [u, v] = [(p.x + 1) / 2, (1 - p.y) / 2]
      const turn = Math.abs(Math.atan2(Math.sin(to.yaw - yaw), Math.cos(to.yaw - yaw))) / Math.PI
      list.push({ position, yaw: to.yaw, u, v, score: Math.hypot(u - 0.5, v - 0.55) + KIND_COST[s.kind[i]] + turn * TURN_COST + to.tight * TIGHT_COST })
    }
    // 건물 뒤에 숨은 자리는 건너뛴다. 그리로 내려가면 어디로 가는지 보이지 않는다
    return list
      .sort((a, b) => a.score - b.score)
      .find((q) => {
        if (!shot) return inSight(c, q.position, (x, z) => groundAt(x, z) + roofAt(x, z))
        const seen = shot.at(q.u, q.v)
        return seen && seen.distanceTo(c) > q.position.distanceTo(c) * 0.985 - 5
      })
  }

  return {
    /** 걷기 전에 물가 자료를 받는다 */
    knowShore,

    /** 화면의 한 점 쪽으로 다가간 자세. 하늘을 눌렀으면 null. */
    async toward(x: number, y: number, hfov: number): Promise<{ pose: Pose; focus: Vector3; ground: boolean } | null> {
      const ray = controls.ray(x, y)
      const from = camera.position.clone()
      if (controls.walking) await knowShore()
      const shot = await readDepth(renderer, camera, depth())
      const p = shot ? shot.at(x / innerWidth, y / innerHeight) : rayToGround(from, ray, groundAt)
      const d = p ? p.distanceTo(from) : Infinity
      if (!p || d > 25000) return null
      const ground = above(p) < 1 && controls.canWalk(p.x, p.z)
      const yaw = Math.atan2(-ray.x, -ray.z)
      const pitch = Math.asin(MathUtils.clamp(ray.y, -1, 1))
      if (controls.walking && ground && d < 200)
        return {
          pose: { position: p.clone().setY(controls.floor(p.x, p.z) + EYE), yaw, pitch: MathUtils.clamp(pitch, -0.12, 0.2), roll: 0, hfov },
          focus: p,
          ground,
        }
      // 바로 앞까지 가면 벽만 보인다. 거리의 1/4은 남긴다
      const position = p.clone().addScaledVector(ray, -MathUtils.clamp(d * 0.25, Math.min(10, d * 0.8), 450))
      position.y = Math.max(position.y, groundAt(position.x, position.z) + (d > 300 ? 14 : EYE))
      return { pose: { position, yaw, pitch, roll: 0, hfov }, focus: p, ground: false }
    },

    /** 지도에서 고른 점이 화면 가운데 오도록 내려다보는 자세. */
    over(x: number, z: number, yaw: number): Pose {
      const h = MathUtils.clamp(camera.position.y, 320, 1100)
      const pitch = -0.42
      const back = h / Math.tan(-pitch)
      const position = new Vector3(x + Math.sin(yaw) * back, 0, z + Math.cos(yaw) * back)
      position.y = h + Math.max(0, groundAt(position.x, position.z) * 0.8)
      return { position, yaw, pitch, roll: 0, hfov: 62 }
    },

    /**
     * 걷기 시작할 자리. 낮게 있으면 바로 아래, 높이 있으면 화면 가운데에 가까운 보도나 골목에서 앞이 트인 곳(landing-spots.ts).
     * 그런 자리가 보이지 않으면 화면에 보이는 평평한 바닥 가운데 한가운데에 가까운 곳.
     */
    async landing(): Promise<Landing | null> {
      const [, s] = await Promise.all([knowShore(), knowSpots()])
      const c = camera.position
      /** 자리의 바닥과 벽을 받아, 벽 속이면 가까운 빈자리로 옮긴다 */
      const settle = async (x: number, z: number, yaw?: number): Promise<Landing | null> => {
        await ready(x, z)
        const at = controls.onFloorOfZone(x, z) ? [x, z] : (controls.walls?.free(x, z, (px, pz) => controls.canWalk(px, pz)) ?? [x, z])
        return { position: new Vector3(at[0], controls.floor(at[0], at[1]) + EYE, at[1]), yaw }
      }
      if (above(c) < 12) return controls.canWalk() ? settle(c.x, c.z) : null
      const shot = await readDepth(renderer, camera, depth())
      const spot = s && choose(s, shot)
      if (spot) return settle(spot.position.x, spot.position.z, spot.yaw)
      if (!shot) return controls.canWalk() ? settle(c.x, c.z) : null
      const flat = (u: number, v: number) => {
        const p = shot.at(u, v)
        return p && above(p) < 1.1 && above(p) > -1.5 && controls.canWalk(p.x, p.z) && p.distanceTo(c) < FAR ? p : null
      }
      let best: { p: Vector3; score: number } | null = null
      for (let v = 0.08; v < 0.98; v += 0.02) {
        for (let u = 0.05; u < 0.96; u += 0.02) {
          const score = Math.hypot(u - 0.5, v - 0.55)
          if (best && score >= best.score) continue
          const p = flat(u, v)
          // 건물 사이 좁은 틈이 아니라 둘레도 바닥인 곳
          const d = 0.004
          if (p && flat(u - d, v) && flat(u + d, v) && flat(u, v - d) && flat(u, v + d)) best = { p, score }
        }
      }
      return best ? settle(best.p.x, best.p.z) : null
    },
  }
}
