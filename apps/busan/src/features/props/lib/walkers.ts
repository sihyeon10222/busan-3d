import { Vector3, type Material, type PerspectiveCamera } from 'three/webgpu'
import type { Container } from '../../../shared/lib/container'
import { blocksClearing, type Clearing } from '../../../shared/lib/feature'
import { InstanceField, NO_TILT, type InstanceBlock } from '../../../shared/scene/instance-field'
import {
  attribute,
  cos,
  float,
  normalLocal,
  positionGeometry,
  select,
  sin,
  smoothstep,
  transformNormalToView,
  uniform,
  varying,
  vec2,
  vec3,
  type N,
} from '../../../shared/tsl/tsl'
import { toProto } from './draw-distance'
import { peopleNear } from './near-people'
import { PERSON_LODS, isPerson, type PropAssets } from './prop-assets'
import { createPropMaterial, eye, type PropTransform } from './prop-material'
import { decodeWalkers } from './street-points'
import { rollAt, wearOf } from './street-wear'
import { decodePoints, emptyBlock } from './tile-points'
import { walkPose } from './walk-pose'

/** 한 사람이 오가는 구간의 가장 긴 길이(m). 칸의 가장자리에서 툭 사라지지 않게 그만큼 넉넉히 그린다 */
const ROAM = 50
/** 마주 오는 사람과 부딪치지 않게 가는 쪽의 오른편으로 비켜 걷는 폭(m) */
const KEEP_RIGHT = 0.32
/** 한 걸음의 길이(m). 다리가 벌어지는 각(walk-pose.ts의 SWING)과 맞아야 발이 미끄러지지 않는다 */
const STEP_LENGTH = 0.68
/** 밤에 남는 사람의 몫 */
const NIGHT = 0.4
/** 이 거리(m) 안의 사람은 고운 원형으로 그린다. 바깥은 성긴 원형이고, 바뀌는 자리는 셰이더가 사람마다 정한다 */
const CLOSE = 8
/** 가까운 사람을 다시 추리는 때: 눈이 이만큼(m) 움직였거나 이만큼(초) 지났을 때. 그사이 들어올 사람까지 MARGIN(m)을 넉넉히 본다 */
const MOVED = 1
const EVERY = 0.7
const MARGIN = 3
/** 산책로(props/spots.bin)의 사람이 오가는 길이(m)와 걸음(m/s). 산책로는 굽어 있어 짧게 둔다 */
const STROLL = 5

/**
 * 보도와 골목을 오가는 사람. 사람마다 곧은 구간 하나를 왕복하고, 자리는 시계 하나로 셰이더가 계산한다(프레임마다 CPU가 하는 일이 없다).
 * 인스턴스: iPos = 구간의 시작과 방위, iScale = (구간 길이, 높이 차, 속도 m/s)
 */
export class Walkers {
  readonly field: InstanceField
  /** 8m 안의 고운 사람. 자료에 고운 단계가 없거나 그림자가 가벼운 단계면 null */
  private near: InstanceField | null = null
  private blocks = new Map<string, InstanceBlock>()
  private picked = new Vector3(1e9, 0, 0)
  private wait = 0
  private stale = false
  /** 걸은 시간(초)과 한 프레임 전의 값. 이전 자리를 알아야 시간 누적 안티에일리어싱이 잔상을 남기지 않는다 */
  private clock = uniform(0)
  private before = uniform(0)
  /** 지금 보이는 사람의 몫(0~1). 밤에는 줄인다 */
  private crowd = uniform(1)
  private first: number
  private walking: number
  private group: number
  private names: string[]
  private jointed: boolean

  constructor(
    private assets: PropAssets,
    private clearings: Clearing[],
    /** 남기는 사람의 몫(기기 단계) */
    private keep: number,
    cast: boolean,
    private cell: number,
    /** 코앞의 사람을 고운 원형으로 그릴지(기기 단계) */
    fine: boolean,
  ) {
    const walk = assets.kinds.misc.filter((k) => k.startsWith('walk_') && assets.info[k])
    this.names = [...walk, ...assets.kinds.misc.filter((k) => isPerson(k) && !k.startsWith('walk_') && assets.info[k])]
    this.walking = walk.length
    this.first = walk.length ? assets.kinds.misc.indexOf(walk[0]) : -1
    this.group = assets.groups.indexOf('misc')
    this.jointed = this.names.every((k) => assets.info[k].lods.length >= PERSON_LODS)
    const close = fine && this.jointed
    const protos = this.names.map((k) => {
      const p = toProto(assets, k)
      if (!cast) for (const l of p.lods) l.cast = false
      return { ...p, radius: ROAM }
    })
    this.field = new InstanceField(protos, createPropMaterial(this.transform(close ? 'far' : 'all'), 'walkers') as Material, cell)
    this.field.group.name = 'walkers'
    if (!close) return
    const lods = (k: string) => [{ geometry: assets.geometry(k, 0, 0), until: 200, cast }]
    this.near = new InstanceField(
      this.names.map((name) => ({ name, radius: ROAM, lods: lods(name) })),
      createPropMaterial(this.transform('near'), 'walkers-near') as Material,
      cell,
    )
    this.near.group.name = 'walkers-near'
  }

  get groups() {
    return this.near ? [this.field.group, this.near.group] : [this.field.group]
  }

  /** near = 코앞의 사람만, far = 그 바깥만, all = 모두 */
  private transform(part: 'near' | 'far' | 'all'): PropTransform {
    const ip = attribute('iPos', 'vec4')
    const is = attribute('iScale', 'vec4')
    const color = attribute('iColor', 'vec4')
    const seed = vec2(ip.x, ip.z).dot(vec2(12.9898, 78.233)).sin().mul(43758.5453).fract()
    const pick = vec2(ip.z, ip.x).dot(vec2(39.346, 11.135)).sin().mul(24634.6345).fract()
    // 숨길 사람은 모든 정점을 한 점에 모아 넓이 없는 삼각형으로 만든다
    const shown = select(pick.lessThan(this.crowd), float(1), float(0))
    const joint = this.jointed ? attribute('joint', 'vec4').x : float(0)
    // 서 있는 사람은 속도가 0이다
    const moving = select(is.z.greaterThan(0.01), float(1), float(0))
    const place = (clock: N): { p: N; yaw: N; n: N; anchor: N } => {
      const span = is.x.max(0.01)
      const walked = clock.mul(is.z)
      // 구간을 오가는 삼각파. 사람마다 시작이 달라 한 줄로 서지 않는다
      const lap = walked.div(span.mul(2)).add(seed).fract()
      const back = select(lap.greaterThan(0.5), float(1), float(0))
      const s = select(lap.greaterThan(0.5), lap.oneMinus().mul(2), lap.mul(2)).mul(moving)
      const yaw = ip.w.add(back.mul(Math.PI).mul(moving))
      // 끝에서 돌아설 때 툭 뒤집히지 않게 0.6m 안에서 걸음을 줄인다
      const ease = smoothstep(0, 0.6, s.min(s.oneMinus()).mul(span)).mul(moving)
      const stride = walked
        .div(STEP_LENGTH * 2)
        .add(seed.mul(9))
        .mul(2 * Math.PI)
      const pose = walkPose(positionGeometry, normalLocal, joint, stride, ease)
      const local = pose.p
      const c = cos(yaw)
      const n = sin(yaw)
      const turned = vec3(local.x.mul(c).add(local.z.mul(n)), local.y, local.z.mul(c).sub(local.x.mul(n)))
      const along = vec3(cos(ip.w), 0, sin(ip.w).negate()).mul(span.mul(s))
      const right = vec3(n, 0, c).mul(KEEP_RIGHT).mul(moving)
      const anchor = ip.xyz
        .add(along)
        .add(vec3(0, is.y.mul(s), 0))
        .add(right)
        .toVar()
      const away = anchor.sub(eye).length()
      const mine = part === 'all' ? float(1) : select(away.lessThan(CLOSE), float(part === 'near' ? 1 : 0), float(part === 'near' ? 0 : 1))
      return { p: anchor.add(turned.mul(shown).mul(mine)), yaw, n: pose.n, anchor }
    }
    const now = place(this.clock)
    const c = cos(now.yaw)
    const n = sin(now.yaw)
    const normal = now.n
    return {
      position: now.p,
      before: place(this.before).p,
      normal: transformNormalToView(varying(vec3(normal.x.mul(c).add(normal.z.mul(n)), normal.y, normal.z.mul(c).sub(normal.x.mul(n)))).normalize()),
      color: varying(color.rgb.mul(color.rgb)),
      random: varying(seed).setInterpolation('flat'),
      tall: float(1),
      anchor: now.anchor,
      ...(part === 'near' && {
        cloth: varying(positionGeometry),
        // 카메라에 겹쳐 오는 사람은 옅게 지운다. 화면을 옷자락이 덮는다
        seen: smoothstep(0.55, 1.15, now.anchor.xz.sub(eye.xz).length()),
      }),
    }
  }

  get instances() {
    return this.field.instances + (this.near?.instances ?? 0)
  }

  add(id: string, tile: Container) {
    if (this.first < 0) return
    const b = decodeWalkers(tile, this.group, this.first, this.walking, this.keep)
    if (b) this.put(id, this.clear(b))
    for (let q = 0; q < 4; q++) {
      // 처음부터 타일에 있던 사람(person_)은 걷는 사람을 끈 단계에서도 남긴다
      const s = decodePoints(tile, this.group, this.cell, q, (kind, _, x, y, z) => {
        const k = this.names.indexOf(this.assets.kinds.misc[kind])
        return k < this.walking ||
          (this.keep < 1 && this.assets.kinds.misc[kind].startsWith('stand_') && rollAt(x, z) >= this.keep) ||
          blocksClearing(this.clearings, x, z, 0.6, y, 1.8)
          ? -1
          : k
      })
      if (!s) continue
      for (let i = 0; i < s.count; i++) s.scale.set([0, 0, 0, NO_TILT], i * 4)
      this.put(`${id}/${q}`, s)
    }
  }

  /** 산책로의 사람들. 걷는 원형은 짧은 구간을 오간다 */
  stroll(people: { name: string; x: number; y: number; z: number; yaw: number }[], top: (x: number, y: number, z: number) => number | null) {
    const known = people.filter((p) => this.names.includes(p.name) && rollAt(p.x, p.z) < this.keep)
    if (!known.length) return
    const b = emptyBlock(known.length)
    known.forEach((p, i) => {
      const walks = p.name.startsWith('walk_')
      // 산책로의 윗면은 땅보다 높고 오르내린다. 두 끝의 높이를 그 형상에서 읽어 발이 묻히거나 뜨지 않게 한다
      const y = top(p.x, p.y, p.z) ?? p.y
      const end = walks ? top(p.x + Math.cos(p.yaw) * STROLL, y, p.z - Math.sin(p.yaw) * STROLL) : null
      // 산책로를 벗어나는 사람은 제자리에 선다
      const roams = walks && end !== null
      b.proto[i] = this.names.indexOf(p.name)
      b.pos.set([p.x, y, p.z, p.yaw], i * 4)
      b.scale.set([roams ? STROLL : 0, roams ? end - y : 0, roams ? 1 + rollAt(p.x, p.z, 1) * 0.35 : 0, NO_TILT], i * 4)
    })
    this.put('spots', b)
  }

  remove(id: string) {
    for (const k of [id, ...[0, 1, 2, 3].map((q) => `${id}/${q}`)]) {
      this.field.remove(k)
      this.stale = this.blocks.delete(k) || this.stale
    }
  }

  /** 옷색은 타일에 구운 것(원색이 많다) 대신 자리에서 뽑아 입힌다 */
  private put(id: string, b: InstanceBlock) {
    for (let i = 0; i < b.count; i++) b.color.set(wearOf(rollAt(b.pos[i * 4], b.pos[i * 4 + 2], 2), rollAt(b.pos[i * 4], b.pos[i * 4 + 2], 3)), i * 4)
    this.field.add(id, b)
    this.blocks.set(id, b)
    this.stale = true
  }

  /** 화각 앞을 비워 둔 자리를 지나는 사람은 뺀다. 구간의 양 끝과 가운데를 본다 */
  private clear(b: InstanceBlock): InstanceBlock {
    if (!this.clearings.length) return b
    const keep: number[] = []
    for (let i = 0; i < b.count; i++) {
      const o = i * 4
      const dx = Math.cos(b.pos[o + 3]) * b.scale[o]
      const dz = -Math.sin(b.pos[o + 3]) * b.scale[o]
      const hit = [0, 0.5, 1].some((t) => blocksClearing(this.clearings, b.pos[o] + dx * t, b.pos[o + 2] + dz * t, 1.2, b.pos[o + 1] + b.scale[o + 1] * t, 1.8))
      if (!hit) keep.push(i)
    }
    if (keep.length === b.count) return b
    const out: InstanceBlock = {
      count: keep.length,
      proto: Uint16Array.from(keep, (i) => b.proto[i]),
      pos: new Float32Array(keep.length * 4),
      scale: new Float32Array(keep.length * 4),
      color: new Uint8Array(keep.length * 4),
    }
    keep.forEach((i, j) => {
      out.pos.set(b.pos.subarray(i * 4, i * 4 + 4), j * 4)
      out.scale.set(b.scale.subarray(i * 4, i * 4 + 4), j * 4)
      out.color.set(b.color.subarray(i * 4, i * 4 + 4), j * 4)
    })
    return out
  }

  /** dt = 이번 프레임에 흐른 시간(초). 멈춘 화면에서는 0을 주면 늘 같은 자리에 선다 */
  update(camera: PerspectiveCamera, dt: number, night: number, distance: number) {
    this.before.value = this.clock.value
    this.clock.value += dt
    this.crowd.value = 1 - (1 - NIGHT) * night
    this.field.distance = distance
    this.field.update(camera)
    if (!this.near) return
    this.wait -= dt
    if (this.stale || this.wait < 0 || camera.position.distanceTo(this.picked) > MOVED) {
      this.stale = false
      this.wait = EVERY
      this.picked.copy(camera.position)
      const b = peopleNear(this.blocks.values(), camera.position, CLOSE + MARGIN)
      if (b) this.near.add('near', b)
      else this.near.remove('near')
    }
    this.near.update(camera)
  }
}
