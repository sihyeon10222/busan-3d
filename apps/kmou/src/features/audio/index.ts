import { Vector3 } from 'three/webgpu'
import type { CreateFeature, Feature, Point, Surface, Volumes } from '../../shared/lib/feature'
import { gustAt, mixFor, swellAt } from './lib/mix'
import { nearestShore, type Shore } from './lib/shore'
import { makeStockSlowly } from './lib/stock'
import { createSynth, type Synth } from './lib/synth'

/** 걸음 하나의 길이(m). 세 배쯤 빠르게 걷는 조작에 맞춰 길게 잡았다. 뛰면 더 길어진다 */
const STRIDE = { walk: 1.9, run: 3 }
/** 이보다 빠르면(m/s) 뛰는 것이다 */
const RUN = 6.5
/** 자리의 사정을 다시 살피는 간격(초) */
const EVERY = 0.2

/**
 * 소리. 바탕 소리(파도, 바람, 잎, 항만, 실내의 공조, 밤의 풀벌레)와 효과음(발소리, 문, 승강기, 버스...)을 모두 합성하고, 나는 자리에서 들리게 한다.
 * 브라우저는 사용자가 누르기 전에는 소리를 내지 못하게 하므로, 첫 누름이나 자판 입력에서 흐르게 한다. 가려진 탭에서는 통째로 멈춘다.
 */
export const create: CreateFeature = async (ctx) => {
  const stock = await makeStockSlowly(Math.random)
  let ac: AudioContext | null = null
  let synth: Synth | null = null
  let on = true
  let touched = false
  let volumes: Volumes = { master: 1, ambience: 1, effects: 1 }
  let stopping = 0
  let failed = false
  /** 소리 장치를 연다. 여는 화면 뒤에서 불리므로, 장치가 없거나 막혀 실패해도 앱은 소리 없이 열려야 한다 */
  const start = () => {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AC || failed) return
    try {
      ac = new AC()
      synth = createSynth(ac, { hrtf: !ctx.quality.smallTextures, stock })
      synth.volumes(volumes)
    } catch (e) {
      // 누를 때마다 다시 열려고 하면 그때마다 멈칫한다. 소리 단추로 다시 켤 때만 또 해 본다
      failed = true
      void ac?.close().catch(() => {})
      ac = synth = null
      console.warn('소리를 켜지 못함', e)
    }
  }
  /** 지금 들려야 하는지에 맞춰 켜거나 멈춘다. 끌 때는 잦아든 뒤에 멈춰야 딱 소리가 나지 않는다 */
  const settle = () => {
    // 소리 장치를 처음 여는 데 0.1초를 넘기도 한다. 여는 화면 뒤에서 미리 열어 두고(멈춘 채로), 첫 누름에는 흐르게만 한다
    if (on && !ac) start()
    if (!ac || !synth) return
    const want = on && touched && !document.hidden
    clearTimeout(stopping)
    synth.open(want)
    // 다시 켜는 것은 누름이 있어야 될 때가 있다(전화가 끊긴 뒤의 휴대폰). 안 되면 다음 누름에서 또 한다
    if (want) void ac.resume().catch(() => {})
    else stopping = window.setTimeout(() => void ac?.suspend(), 120)
  }
  const touch = () => {
    touched = true
    if (!ac || ac.state !== 'running') settle()
  }
  for (const e of ['pointerdown', 'keydown', 'touchend']) window.addEventListener(e, touch, { passive: true })
  document.addEventListener('visibilitychange', settle)

  const eye = new Vector3()
  const last = new Vector3()
  const forward = new Vector3()
  const up = new Vector3()
  let walked = 0
  let pace = 0
  let tick = 0
  let clock = 0
  let nextWave = 2
  let nextGull = 12
  let nextHorn = 70
  /** 마지막에 디딘 바닥(시험이 읽는다) */
  let trod: Surface | null = null
  const wet = (x: number, z: number) => ctx.groundAt(x, z) <= 0.05
  let shore: Shore | undefined
  /** 물결 하나가 부서지는 자리: 물이 있는 쪽의 물가를 따라 아무 데나 */
  const breaker = (s: Shore): Point => {
    const half = 0.9 + (Math.PI - 0.9) * s.open
    const turn = between(-half, half)
    const a = Math.atan2(s.z - eye.z, s.x - eye.x) + turn
    const r = Math.max(3, s.far) / Math.max(0.6, Math.cos(turn))
    return { x: eye.x + Math.cos(a) * r, y: 0, z: eye.z + Math.sin(a) * r }
  }
  /** 물 위의 아무 자리. 못 찾으면 null */
  const offshore = (far: number, y: number): Point | null => {
    for (let i = 0; i < 12; i++) {
      const a = Math.random() * Math.PI * 2
      const p = { x: eye.x + Math.cos(a) * far, y, z: eye.z + Math.sin(a) * far }
      if (wet(p.x, p.z)) return p
    }
    return null
  }
  const between = (a: number, b: number) => a + Math.random() * (b - a)

  const feature: Feature & { state(): unknown } = {
    name: 'audio',
    update(dt) {
      ctx.camera.getWorldPosition(eye)
      const moved = Math.hypot(eye.x - last.x, eye.z - last.z)
      last.copy(eye)
      if (!synth || ac?.state !== 'running') return
      ctx.camera.getWorldDirection(forward)
      up.set(0, 1, 0).applyQuaternion(ctx.camera.quaternion)
      synth.listen(eye, forward, up)
      synth.tick(dt)
      // 발소리: 걷는 동안 걸은 거리마다 한 번
      if (ctx.where.walking && moved < 3 && dt > 0) {
        pace += (moved / dt - pace) * Math.min(1, dt * 8)
        const running = pace > RUN
        walked += moved
        if (walked > (running ? STRIDE.run : STRIDE.walk)) {
          walked = 0
          trod = ctx.surface() ?? (ctx.where.indoors ? 'terrazzo' : 'concrete')
          synth.step(trod, running ? 1.4 : 1)
        }
      }
      clock += dt
      if ((tick -= dt) > 0) return
      tick = EVERY
      shore = nearestShore(wet, eye.x, eye.z, shore)
      const height = eye.y - ctx.groundAt(eye.x, eye.z)
      const room = ctx.room()
      const levels = mixFor({ shore: shore.far, height, indoors: ctx.where.indoors, night: ctx.night(), gust: gustAt(clock), room: room?.kind ?? null })
      synth.set({ ...levels, sea: levels.sea * swellAt(clock) }, shore, ctx.foliage())
      // 문턱처럼 방을 알 수 없는 자리에서는 앞 방의 울림을 그대로 둔다
      if (room || !ctx.where.indoors) synth.room(room)
      // 물결과 갈매기와 뱃고동은 물가에서 가끔. 저마다 난 자리에서 들린다
      if (shore.far < 90 && height < 60 && (nextWave -= EVERY) < 0) {
        nextWave = between(3.5, 8)
        synth.play('wave', breaker(shore))
      }
      if (shore.far > 200 || height > 150) return
      if ((nextGull -= EVERY) < 0 && ctx.night() < 0.5) {
        nextGull = between(12, 38)
        const p = offshore(between(35, 110), between(12, 40))
        if (p) synth.play('gull', p)
      }
      if ((nextHorn -= EVERY) < 0) {
        nextHorn = between(120, 320)
        const p = offshore(between(700, 1300), 15)
        if (p) synth.play('horn', p)
      }
    },
    // 멈춰 있는 동안의 소리는 버린다. 쌓아 두면 다시 켤 때 한꺼번에 터진다
    sound(name, at) {
      if (ac?.state !== 'running') return
      // 다가서는 걸음처럼 자리만 옮기는 일은 디딘 바닥의 발소리를 낸다
      if (name === 'step') synth?.step(ctx.surface() ?? 'concrete')
      else synth?.play(name, at)
    },
    soundLoop(name, at, power, key) {
      if (ac?.state === 'running') synth?.loop(name, at, power, key)
    },
    setSound(v) {
      on = v
      failed = false
      // 단추를 눌러 켠 것이면 그 누름이 허락이다. 열면서 부른 것이면 첫 누름을 기다린다
      settle()
    },
    setVolumes(v) {
      volumes = v
      synth?.volumes(v)
    },
    state: () => ({ context: ac?.state ?? null, trod, shore, ...synth?.state() }),
  }
  return feature
}
