import {
  Color,
  DataArrayTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  RGBAFormat,
  UnsignedByteType,
  Vector3,
  type Group,
  type Material,
} from 'three/webgpu'
import type { CampusContext, Prompt } from '../../../shared/lib/feature'
import { EYE } from '../../../shared/lib/feature'
import { loadBin } from '../../../shared/lib/loader'
import { InstanceField, NO_TILT, packTilt, type InstanceBlock, type Proto, type ProtoLod } from '../../../shared/scene/instance-field'
import { dropPixels } from '../../../shared/scene/release-uploaded'
import { uniform } from '../../../shared/tsl/tsl'
import { fillLamps } from '../../../shared/tsl/lamps'
import { AREA_SIZE, LAMP_COLOR } from '../../../shared/tsl/world'
import { LightPoints } from '../../../shared/scene/light-points'
import { buildGeometry } from './building-geometry'
import { CONTACT_UNTIL, contactPlane, createContactMaterial } from '../../../shared/scene/contact'
import { createCarMaterial } from './materials'
import { text } from './messages'
import { createTraffic } from './traffic'

interface ProtoHead {
  name: string
  count: number
  /** 등이면: 빛나는 자리의 높이와 앞으로 나온 거리(m), 세기 */
  lamp: { y: number; x: number; power: number } | null
  car?: boolean
  /** 자료에 적힌 높이를 늘 쓴다(물가의 테트라포드와 갯바위). 나머지는 0이면 땅에서 읽는다 */
  own?: boolean
}

/** 이 거리(m)까지 그린다. 멀어진 등은 별(shared/scene/light-points)이 맡는다 */
const UNTIL: Record<string, number> = {
  lamp_tall: 420,
  lamp_globe: 260,
  lamp_road: 600,
  lamp_twin: 600,
  lamp_jade: 260,
  lamp_cone: 260,
  lamp_arm: 600,
  lamp_mast: 400,
  lamp_hook: 600,
  lamp_yard: 400,
  bench: 110,
  shelter: 260,
}
/** 차는 단계 셋: 가까이, 중간, 멀리 */
const CAR_UNTIL = [42, 150, 1500]
/** 테트라포드와 갯바위도 단계 둘: 고운 것과 성긴 것. 물가의 선을 이루므로 멀리까지 남긴다 */
const SHORE_UNTIL = [90, 1300]
/** 거리 표에 없는 소품이면 멈춘다. 조용히 기본값을 쓰면 가까이에서만 불쑥 나타나는 것을 놓친다 */
const untilOf = (name: string) => {
  const d = UNTIL[name]
  if (d === undefined) throw new Error(`거리를 정하지 않은 소품: ${name}`)
  return d
}
/** 등의 빛나는 면을 그리는 거리(m). 그 밖에서는 화소보다 작아 깜빡이기만 한다 */
const GLOW_UNTIL = 460
/** 별의 색. 빛 웅덩이보다 조금 희다(등을 바로 보면 덜 노랗다) */
const STAR_COLOR = [1, (LAMP_COLOR[1] + 0.86) / 2, (LAMP_COLOR[2] + 0.6) / 2] as const
/** 멀리서 본 가로등의 세기(화면 밝기 x ㎡): 자료의 세기에 곱하는 값과, 등의 반지름(m) */
const STAR = { power: 5.2, radius: 0.24 }
/**
 * 버스에 앉은 자리(차의 앞, 위, 오른쪽). 버스의 속은 만들지 않았다. 앞유리 바로 뒤, 맨 앞자리의 눈높이에 둔다
 * (더 뒤에 두면 차체의 안쪽 면이 눈앞을 가린다)
 */
const SEAT = [5.15, 2.05, 0.3]
/** 버스의 차체색(선형). 시내버스의 푸른색 */
const BUS_PAINT = new Color(0.1, 0.27, 0.52)

/**
 * 길가의 소품(가로등, 벤치, 버스 쉘터)과 주차된 차, 노선을 오가는 버스, 달리는 차(lib/traffic). 자리는 scripts/build_props.py가 정한다.
 * 카메라 둘레의 가로등 자리를 shared/tsl/lamps에 채워 바깥 재질과 나무가 밤에 그 빛을 받게 한다.
 */
export const createProps = async (ctx: CampusContext, shared: { solid: Material; glow: Material; root: Group }) => {
  const c = await loadBin('campus/props.bin')
  const heads = c.head.protos as ProtoHead[]
  const solid: Proto[] = []
  const cars: Proto[] = []
  const glow: Proto[] = []
  const lamps: number[] = []
  const stars = new LightPoints('lamps')
  stars.begin()
  const block = (n: number): InstanceBlock => ({
    count: n,
    proto: new Uint16Array(n),
    pos: new Float32Array(n * 4),
    scale: new Float32Array(n * 4),
    color: new Uint8Array(n * 4),
  })
  const all = block(heads.reduce((n, h) => n + (h.car ? 0 : h.count), 0))
  const parked = block(heads.reduce((n, h) => n + (h.car ? h.count : 0), 0))
  let pi = 0
  const lit = block(heads.reduce((n, h) => n + (h.lamp ? h.count : 0), 0))
  let at = 0
  let li = 0
  heads.forEach((h, k) => {
    const lods: ProtoLod[] = []
    ;['i', 'j', 'k'].forEach((tag, n) => {
      const geometry = buildGeometry(c, `p${k}${tag}`)
      if (geometry)
        lods.push({
          geometry,
          until: h.car ? CAR_UNTIL[n] : h.own ? SHORE_UNTIL[n] : untilOf(h.name),
          cast: h.car ? n <= (ctx.quality.distance >= 1 ? 1 : 0) : n === 0,
        })
    })
    const shine = buildGeometry(c, `p${k}e`)
    const xf = c.data[`inst${k}_xf`] as Float32Array | undefined
    const ct = c.data[`inst${k}_ct`] as Uint8Array | undefined
    const si = lods.length ? (h.car ? cars : solid).push({ name: h.name, lods }) - 1 : -1
    const gi = shine ? glow.push({ name: h.name, lods: [{ geometry: shine, until: GLOW_UNTIL }] }) - 1 : -1
    if (!xf) return
    for (let j = 0; j < h.count; j++) {
      const [x, high, z, a] = xf.subarray(j * 4, j * 4 + 4)
      const y = h.own ? high : high || ctx.groundAt(x, z)
      if (si >= 0 && h.car) {
        parked.proto[pi] = si
        parked.pos.set([x, y, z, a], pi * 4)
        // 색의 넷째 값 = 비탈에 선 차의 앞뒤 기울기(1.5도 단위). 앞(+x)이 들리는 쪽은 z축 둘레의 음의 각이다
        parked.scale.set([1, 1, 1, ct ? packTilt(0, 128 - ct[j * 4 + 3]) : NO_TILT], pi * 4)
        // 차체색(인스턴스 색은 0~2를 제곱근으로 적는다)
        parked.color.set(ct ? ct.subarray(j * 4, j * 4 + 4) : [180, 180, 180, 0], pi * 4)
        pi++
      } else if (si >= 0) {
        all.proto[at] = si
        all.pos.set([x, y, z, a], at * 4)
        all.scale.set([1, 1, 1, NO_TILT], at * 4)
        all.color.set(ct ? ct.subarray(j * 4, j * 4 + 4) : [180, 180, 180, 0], at * 4)
        at++
      }
      if (gi >= 0 && h.lamp) {
        lit.proto[li] = gi
        lit.pos.set([x, y, z, a], li * 4)
        lit.scale.set([1, 1, 1, NO_TILT], li * 4)
        lit.color.set([255, 255, 255, 0], li * 4)
        li++
        // three의 y축 회전 a는 +x를 (cos a, -sin a)로 돌린다
        const at = [x + Math.cos(a) * h.lamp.x, y + h.lamp.y, z - Math.sin(a) * h.lamp.x] as const
        lamps.push(...at, h.lamp.power)
        // 팔을 뻗은 등만 갓을 쓰고 아래를 비춘다. 공 모양 등은 사방이 같다
        // 범위의 가장자리에서는 땅이 잘려 나가, 밖에서 보면 등만 허공에 뜬다
        if (Math.max(Math.abs(x), Math.abs(z)) < AREA_SIZE / 2 - 60)
          stars.push(...at, STAR.radius, STAR_COLOR, STAR.power * h.lamp.power ** 0.7, at, 0.5, h.lamp.x > 0 ? 1 : 0)
      }
    }
  })
  stars.end()
  shared.root.add(...stars.meshes)
  all.count = at
  const bodies = new InstanceField(solid, shared.solid, 48, 60)
  bodies.distance = ctx.quality.distance
  bodies.add('props', all)
  const heads2 = new InstanceField(glow, shared.glow, 96, 0)
  heads2.add('lamps', lit)
  // 차: 창과 등을 가르는 가림 그림(차종마다 한 장)
  const [layers, width, height] = c.head.masks as number[]
  const masks = new DataArrayTexture(c.data.masks as Uint8Array<ArrayBuffer>, width, height, layers)
  masks.format = RGBAFormat
  masks.type = UnsignedByteType
  masks.generateMipmaps = true
  masks.minFilter = LinearMipmapLinearFilter
  masks.magFilter = LinearFilter
  masks.anisotropy = 8
  masks.needsUpdate = true
  masks.userData = { plates: (c.head.plates as number | undefined) ?? 1 }
  dropPixels(masks)
  parked.count = pi
  const lot = new InstanceField(cars, createCarMaterial(ctx, masks), 48, 60)
  lot.distance = ctx.quality.distance
  lot.add('parked', parked)
  // 원형의 차례를 차와 맞춰, 같은 자리 묶음을 그대로 쓴다
  const under = new InstanceField(
    cars.map((p) => ({ name: `under-${p.name}`, lods: [{ geometry: contactPlane(p.lods[0].geometry), until: CONTACT_UNTIL }] })),
    createContactMaterial(false),
    48,
    0,
  )
  under.distance = ctx.quality.distance
  under.add('parked', parked)
  under.update(ctx.camera)
  bodies.update(ctx.camera)
  heads2.update(ctx.camera)
  lot.update(ctx.camera)
  shared.root.add(bodies.group, heads2.group, lot.group, under.group)

  // 버스: 노선의 두 끝을 오간다. 종점에 서 있는 동안 탈 수 있다
  const line = c.head.bus as { proto: number } | undefined
  const busGeometry = line ? buildGeometry(c, `p${line.proto}i`) : null
  let bus: { mesh: Mesh } | null = null
  if (busGeometry) {
    const mesh = new Mesh(busGeometry, createCarMaterial(ctx, masks, uniform(BUS_PAINT)))
    mesh.name = 'campus-bus'
    mesh.castShadow = mesh.receiveShadow = true
    shared.root.add(mesh)
    bus = { mesh }
  }
  // 달리는 차와 버스: 주차된 차와 같은 원형과 재질을 쓴다. 버스의 원형은 빼고 넘긴다. 버스도 같은 차로 위를 달린다
  const shapes = cars.filter((p) => !p.name.startsWith('bus')).map((p) => ({ lods: p.lods.map((l) => l.geometry) }))
  const traffic = await createTraffic(ctx, shapes, masks, shared.root)
  const spot = new Vector3()
  const ahead = new Vector3()
  /** 버스의 앞뒤 기울기와 빠르기, 탈 수 있게 서 있는지 */
  let now: ReturnType<typeof traffic.bus> = null
  let riding = false
  let seated = false
  /** 지난 프레임에 카메라를 놓은 자리(좌석) */
  const placed = new Vector3()
  /** 달리는 중인지(멈춤 소리를 한 번만 내려고) */
  let rolling = false

  const eye = new Vector3()
  /** 가로등이 끝나고 갑판등이 시작하는 자리 */
  const street = lamps.length
  return {
    /** 다른 기능이 세운 등(배의 갑판등)을 더한다. x, y, z, 세기 */
    addLamps(points: number[][]) {
      for (const p of points) lamps.push(p[0], p[1], p[2], p[3])
    },
    update(dt: number) {
      bodies.update(ctx.camera)
      heads2.update(ctx.camera)
      stars.level = ctx.night()
      lot.update(ctx.camera)
      under.update(ctx.camera)
      ctx.camera.getWorldPosition(eye)
      traffic.ride(riding)
      traffic.update(dt)
      now = traffic.bus()
      if (bus && now) {
        spot.set(now.x, now.y, now.z)
        ahead.set(now.dx, 0, now.dz)
        bus.mesh.position.copy(spot)
        const a = Math.atan2(-ahead.z, ahead.x)
        bus.mesh.rotation.set(0, a, now.pitch, 'YXZ')
        // 엔진은 차의 뒤에 있다
        ctx.soundLoop('bus', { x: spot.x - ahead.x * 4, y: spot.y + 1, z: spot.z - ahead.z * 4 }, now.v)
        // 다 멈춰 설 때 한 번, 바람 빠지는 소리
        if (now.v > 3) rolling = true
        else if (rolling && now.v < 0.6) {
          rolling = false
          ctx.sound('brake', { x: spot.x, y: spot.y + 0.5, z: spot.z })
        }
        if (riding) {
          // 일어서서 걸으면 내린 것이다
          // 걷기를 끄거나(날기, 건물로 가기, 둘러보기) 일어서 걸으면 내린 것이다. 그러지 않으면 카메라가 좌석에 묶인다
          // 층 고르기처럼 다른 곳으로 단번에 옮겨 간 것도 내린 것이다. 이때 좌석으로 되돌려 쓰면 가려던 곳에 닿지 못한다
          if (seated && (ctx.where.walking || !ctx.where.onFoot || ctx.camera.position.distanceTo(placed) > 0.5)) riding = false
          else {
            seated = true
            const [f, up, right] = SEAT
            ctx.camera.position.set(spot.x + ahead.x * f - ahead.z * right, spot.y + up, spot.z + ahead.z * f + ahead.x * right)
            placed.copy(ctx.camera.position)
          }
        }
      }
      ctx.camera.getWorldPosition(eye)
      fillLamps(lamps, eye, street)
    },
    /** 버스 곁에서 타기, 탄 동안 내리기 */
    prompt(): Prompt | null {
      if (!bus) return null
      if (riding)
        return {
          label: text.busOff,
          run: () => {
            riding = false
            // 문 쪽(오른쪽) 땅에 내려선다
            const x = spot.x - ahead.z * 2.6
            const z = spot.z + ahead.x * 2.6
            const y = ctx.groundAt(x, z) + EYE
            ctx.moveTo(new Vector3(x, y, z), new Vector3(x + ahead.x * 5, y, z + ahead.z * 5))
          },
        }
      if (!now?.standing || Math.hypot(spot.x - eye.x, spot.z - eye.z) > 7 || Math.abs(eye.y - spot.y) > 4) return null
      return {
        label: text.busOn,
        run: () => {
          riding = true
          seated = false
          const [f, up, right] = SEAT
          const p = new Vector3(spot.x + ahead.x * f - ahead.z * right, spot.y + up, spot.z + ahead.z * f + ahead.x * right)
          // 앉은 것으로 둔다. 걸음이 눈높이를 고치지 않고, 움직이면 일어선다
          ctx.moveTo(p, p.clone().addScaledVector(ahead, 6), 0.4)
        },
      }
    },
    /** 버스에 타고 있는지 */
    riding: () => riding,
  }
}
