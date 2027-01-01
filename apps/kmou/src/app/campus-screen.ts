import { Euler, GPUTimer, PerspectiveCamera, Quaternion, Scene, Vector3 } from 'three/webgpu'
import {
  CONTROL_DEFAULTS,
  CONTROL_RANGES,
  ExposureMeter,
  FlyControls,
  attachSunShadow,
  createPipeline,
  createRenderer,
  isWebGPU,
  probeWebGPU,
  readControls,
  saveControls,
  sunBeams,
} from '../features/engine'
import { LookController, TIMES, createGrade, film, type PlaceLook, type TimeKey } from '../features/look'
import { Live, Peers, WarpPath, createTogether, flashCut, parsePlace, type Place as Spot } from '../features/online'
import { createSea, updateSea } from '../features/sea'
import { loadArea } from '../features/terrain'
import { text, type Place, type Ui } from '../features/ui'
import { liveUrl } from '../shared/lib/env'
import { nextFrame } from '../shared/lib/pace'
import type { CampusContext, Feature, Volumes } from '../shared/lib/feature'
import { EYE } from '../shared/lib/feature'
import { loadJson, pendingLoads } from '../shared/lib/loader'
import { releaseUploaded } from '../shared/scene/release-uploaded'
import { world } from '../shared/tsl/world'
import { CameraMove } from './camera-move'
import { Tour, type TourStop } from './tour'
import { startFeatures } from './features'
import { PRESETS, changedOptions, firstPreset, optionsOf, pixelRatio, readPreset, withOverrides, type Preset } from './graphics'
import { createLabRoom } from './lab-room'
import { Backing, isWebKit } from './backing'
import { Pace, below, lighter } from './pace'
import { ResizeCover } from './resize-cover'
import {
  lostAgain,
  markOpen,
  readCeiling,
  readFirst,
  saveCeiling,
  saveFirst,
  takeCrashed,
  readGraphics,
  readSound,
  readVolumes,
  saveGraphics,
  savePose,
  saveSound,
  saveVolumes,
  takePose,
} from './saved-settings'

/** 세로로 긴 화면에서 세로 시야각의 상한(도). 가로를 지키면 휴대폰에서 100도를 넘어 휘어 보인다 */
const MAX_VFOV = 74
const HFOV = 62

/** 트인 바닷가의 중립값. 화이트밸런스는 부산 3D의 하늘 화각들이 함께 쓰던 값이다 */
const OPEN_AIR: PlaceLook = {
  exposure: 1.6,
  wb: [
    [0.98653, -0.0198, -0.00347],
    [0.00092, 1.00443, -0.00126],
    [0.0016, 0.00572, 1.0639],
  ],
  haze: 1,
  look: 'mhc',
  clouds: [1, 0, 0],
}
/**
 * 노출을 화면 밝기에 맞추는 규칙. KEY = 화면의 로그 평균 밝기가 노출 뒤에 닿을 값(중간 회색).
 * FOLLOW = 그 차이의 얼마를 따라갈지. 다 따라가면 밤도 낮처럼, 그늘도 양지처럼 보여 장면의 밝고 어두움이 사라진다.
 * 범위는 시간대의 기준 노출에서 더 닫고 여는 한계(스톱)다. white = 낮의 바깥에서 화면의 밝은 쪽(열에 하나)이 노출 뒤에 닿을 값.
 * maxDusk, maxNight = 해질녘과 밤의 바깥에서 여는 한계. 해질녘의 기준 노출은 밤보다 2스톱 닫혀 있어, 밤의 한계를 함께 쓰면 해질녘이 밤보다 어두워진다.
 */
const METER = {
  key: 0.16,
  keyIndoors: 0.3,
  whiteIndoors: 0.7,
  nightDrop: 0.6,
  follow: 0.95,
  min: -5.5,
  max: 4.5,
  maxOutside: 1,
  white: 1.85,
  maxDusk: 1.3,
  maxNight: 0.4,
  up: 1.4,
  down: 3,
}
/** 해질녘의 world.night(look의 NIGHT). 여기서 밤(1)까지 노출의 한계를 잇는다 */
const DUSK = 0.75
/** 처음 보는 자리: 남서쪽 바다 위에서 캠퍼스와 조도를 함께. 세로 화면은 시야가 좁아 더 물러서는데, 같은 쪽으로 물러서면 바다 건너 아파트가 앞을 가려 서쪽으로 비켜난다 */
const FIRST = { wide: new Vector3(-426, 150, 623), tall: new Vector3(-900, 300, 640), at: new Vector3(120, 20, 40) }
/** 처음 자리에서 바로 걷기를 누르면 내려서는 곳: 앵커탑을 지난 중앙로의 보도에서 해사대학관을 본다 */
const GATE = { x: -338, z: 300, to: [-180, 200] }

const params = new URLSearchParams(location.search)
/** 화면 비교와 측정용. 카메라를 고정한다 */
const frozen = params.has('freeze')

export const startCampus = async (root: HTMLElement, ui: Ui | null) => {
  const canvas = document.createElement('canvas')
  root.prepend(canvas)
  Object.assign(canvas.style, { display: 'block', width: '100vw', height: '100vh', touchAction: 'none' })
  canvas.tabIndex = 0
  canvas.setAttribute('aria-label', text.canvas)
  const onStep = (label: string) => ui?.step(label)
  onStep(text.steps.device)
  // 단계가 렌더러의 조명 체계를 정하므로, 장치를 실제로 얻을 수 있는지부터 본다
  const tryGpu = !params.has('webgl') && (await probeWebGPU())
  const machine = { webgpu: tryGpu, touch: matchMedia('(pointer: coarse)').matches }
  const kept = frozen ? { preset: 'auto' as const, options: {} } : readGraphics()
  const saved = kept ?? { preset: firstPreset(machine), options: {} }
  /** 고른 적이 없어 기본 단계로 여는지. 느려도 낮추지 않고, 기기가 죽었을 때만 낮춘다 */
  const untouched = !kept && saved.preset !== 'auto' && !params.has('quality')
  if (untouched) {
    const crashed = takeCrashed()
    const next = crashed && below(crashed)
    if (next) saveFirst(next)
    const mark = () => markOpen(document.hidden ? null : preset)
    addEventListener('pagehide', () => markOpen(null))
    addEventListener('pageshow', mark)
    document.addEventListener('visibilitychange', mark)
  }
  const automatic = saved.preset === 'auto' && !params.has('quality') && !frozen
  const byDevice = readPreset(params, machine, saved.preset)
  // 지난번에 이 기기가 버거워한 단계로 다시 열지 않는다
  const ceiling = automatic ? readCeiling() : untouched ? readFirst() : null
  const preset = ceiling ? lighter(byDevice, ceiling) : byDevice
  if (untouched && !document.hidden) markOpen(preset)
  const picked = withOverrides(PRESETS[preset], params, saved.options)
  // 칸마다 등을 고르는 조명은 WebGL2에서 셰이더 연결 경고를 낸다(그려지기는 한다). WebGPU에서만 쓴다
  const renderer = await createRenderer(canvas, { forceWebGL: !tryGpu, manyLights: tryGpu && picked.manyLights }).catch((e: unknown) => {
    // 여기서 실패하는 까닭은 WebGPU와 WebGL2가 모두 막힌 것뿐이라, three의 속사정 대신 이유를 표시해 넘긴다
    throw Object.assign(e instanceof Error ? e : new Error(String(e)), { kind: 'graphics' })
  })
  const webgpu = isWebGPU(renderer)
  // 앞 프레임을 되읽는 전역 조명과 반사는 WebGPU에서만 켠다
  const graphics = webgpu ? picked : { ...picked, gi: false, reflections: false, manyLights: false, beams: 0 }
  const scene = new Scene()
  const camera = new PerspectiveCamera(50, innerWidth / innerHeight, 0.3, 200000)

  onStep(text.steps.sky)
  const { look, bin } = await LookController.create(scene, renderer, OPEN_AIR)
  onStep(text.steps.ground)
  const ground = await loadArea(graphics.smallTextures)
  onStep(text.steps.sea)
  const sea = await createSea(scene, graphics.smallTextures, graphics.mirror)
  const csm =
    graphics.shadows !== 'off' && !params.has('noshadow')
      ? attachSunShadow(look.sun, renderer, {
          reach: graphics.shadows,
          edge: webgpu ? graphics.shadowEdge : 'plain',
          size: preset === 'ultra' ? 4096 : 2048,
          traa: graphics.traa,
        })
      : null
  if (!csm) {
    look.sun.castShadow = false
    // 실시간 그림자가 없으면 가까운 곳의 그늘도 구운 그늘이 맡아야 한다
    world.shadowFar.value = 1
  }
  const lab = params.has('lab') ? createLabRoom(look, ground.at) : null
  if (lab) scene.add(lab.root)
  onStep(text.steps.campus)
  // 조작은 기능보다 나중에 생긴다. 그때 채운다
  let mover: (eye: Vector3, at: Vector3, seat: number) => void = () => {}
  let nearer: (eye: Vector3, at: Vector3) => void = () => {}
  const ctx: CampusContext = {
    renderer,
    scene,
    camera,
    params,
    groundAt: ground.at,
    night: () => world.night.value,
    quality: {
      distance: graphics.distance,
      smallTextures: graphics.smallTextures,
      traa: graphics.traa,
      grass: graphics.grass,
      mirrorSteps: graphics.mirrorSteps,
      fittings: graphics.fittings,
    },
    roomLights: graphics.manyLights,
    skyLight: (open, indoor, around) => look.skyLight(open, indoor, around),
    skyRadiance: (dir, rough) => look.skyRadiance(dir, rough),
    moveTo: (eye, at, seat) => mover(eye, at, seat ?? 0),
    approach: (eye, at) => nearer(eye, at),
    where: { indoors: false, walking: false, onFoot: false },
    sound: (name, at) => features.forEach((f) => f.sound?.(name, at)),
    soundLoop: (name, at, power, key) => features.forEach((f) => f.soundLoop?.(name, at, power, key)),
    room: () => first((f) => f.room?.()),
    surface: () => first((f) => f.surface?.()),
    foliage: () => first((f) => f.foliage?.()) ?? [],
  }
  /** 답을 아는 첫 기능의 답 */
  const first = <T>(ask: (f: Feature) => T | null | undefined): T | null => {
    for (const f of features) {
      const v = ask(f)
      if (v !== null && v !== undefined) return v
    }
    return null
  }
  const features = await startFeatures(ctx)
  film.grain.value = graphics.grain

  /** 느린 기기에서 해상도와 단계를 낮춰 30프레임을 지킨다. 화면을 찍거나 속도를 잴 때는 쓰지 않는다 */
  const pace = new Pace()
  const keepPace = !frozen && !params.has('perf') && !params.has('nopace')
  /** 그림판의 크기를 다시 정해야 하는지. 캔버스는 크기를 적는 순간 지워지므로 그리기 바로 앞에서, 방금 그린 그림을 덮고 바꾼다(resize-cover.ts) */
  let misfit = true
  const fitted = { width: 0, height: 0, ratio: 0 }
  const mask = new ResizeCover(canvas)
  const device = (renderer.backend as unknown as { device?: GPUDevice }).device
  const backing = !frozen && device && isWebKit(navigator.userAgent) ? new Backing(canvas, device) : null
  const fitCanvas = (covered: boolean) => {
    const ratio = pixelRatio(graphics, innerWidth, innerHeight, devicePixelRatio) * pace.scale
    if (fitted.width !== innerWidth || fitted.height !== innerHeight || fitted.ratio !== ratio) {
      // 덮개가 없으면 이번 장은 옛 크기로 그려 덮개로 삼고 다음 장에 바꾼다
      if (!covered) return
      Object.assign(fitted, { width: innerWidth, height: innerHeight, ratio })
      renderer.setPixelRatio(ratio)
      renderer.setSize(innerWidth, innerHeight)
      mask.extend()
    }
    misfit = false
  }
  const resize = () => {
    misfit = true
    camera.aspect = innerWidth / innerHeight
    const vfov = (2 * Math.atan(Math.tan((HFOV * Math.PI) / 360) / camera.aspect) * 180) / Math.PI
    camera.fov = Math.min(MAX_VFOV, vfov)
    camera.updateProjectionMatrix()
    csm?.updateFrustums()
  }
  window.addEventListener('resize', resize)

  const controls = new FlyControls(camera, canvas)
  controls.groundAt = ground.at
  controls.prefs = readControls()
  controls.onLook = (on) => ui?.looking(on)
  // 건물 안의 벽과 층은 기능이 안다. 기능마다 차례로 걸음을 고친다
  controls.walk = (from, to) => features.reduce((p, f) => f.walk?.(from, p) ?? p, to)
  controls.enabled = !frozen
  if (ui) controls.stick = ui.stick
  const opening = innerWidth > innerHeight ? FIRST.wide : FIRST.tall
  camera.position.copy(opening)
  camera.lookAt(FIRST.at)
  if (lab) {
    camera.position.fromArray(lab.view.eye)
    camera.lookAt(new Vector3().fromArray(lab.view.at))
  }
  // 설정을 바꿔 다시 연 것이면 보던 자리에서 잇는다
  const resume = frozen ? null : takePose()
  if (resume) {
    camera.position.fromArray(resume.position)
    camera.quaternion.fromArray(resume.quaternion)
  }
  controls.sync()
  resize()
  fitCanvas(true)

  const move = new CameraMove(camera)
  const tour = new Tour(camera)
  let stops: TourStop[] = []
  /** 하늘로 끊어 올라갔다 내려앉는 순간 이동. 도중에는 손을 대도 멈추지 않는다 */
  let warp: { path: WarpPath; land(): void } | null = null
  // 손을 대면 자동 이동과 둘러보기를 멈추고 조작을 넘겨받는다
  controls.onUserInput = () => {
    if (move.moving) {
      move.cancel()
      // 가던 도중의 방향에서 잇는다. 그러지 않으면 떠나기 전의 방향으로 고개가 홱 돌아간다
      controls.sync()
    }
    if (tour.active) {
      tour.stop()
      controls.sync()
    }
  }
  const startTour = () => {
    warp = null
    move.cancel()
    controls.walking = false
    controls.seat = 0
    ui?.set({ walking: false })
    tour.start(stops, ground.at)
  }
  mover = (eye, at, seat) => {
    warp = null
    move.cancel()
    // 둘러보는 중에 정보 창에서 층을 고르면 둘러보기가 카메라를 도로 가져간다
    if (tour.active) tour.stop()
    camera.position.copy(eye)
    camera.lookAt(at)
    controls.sync()
    // 승강기와 의자는 걷는 사람의 것이다
    controls.walking = true
    controls.seat = seat
    ui?.set({ walking: true })
  }
  nearer = (eye, at) => move.go(eye, at, () => controls.sync())
  let lamps = true
  const setTime = (t: TimeKey, instant = false) => {
    look.setTime(t, instant)
    ui?.set({ time: t })
  }
  const asked = (params.get('time') ?? resume?.time) as TimeKey | null
  if (asked && TIMES.includes(asked)) look.setTime(asked, true)
  // 구름은 보는 자리와 시간대가 정해진 뒤에 띄운다. 먼저 띄우면 한 벌을 버리고 다시 그린다
  if (!params.has('noclouds')) look.startClouds(graphics.clouds, camera.position)
  // 화면 합성이 구름을 읽으므로 구름 다음에 짠다
  const { pipeline, aoRadius, aoStrength, sceneColor, setIndoor } = createPipeline(
    renderer,
    scene,
    camera,
    createGrade(bin),
    { color: look.air(), beams: csm?.beams && graphics.beams ? sunBeams(csm.beams, graphics.beams) : null, deck: look.deck(graphics.deck, !graphics.traa) },
    {
      ao: graphics.ao,
      bloom: graphics.bloom,
      traa: graphics.traa,
      gi: graphics.gi,
      reflections: graphics.reflections,
      fine: preset === 'ultra',
      tone: graphics.tone,
      sharpen: graphics.sharpen,
      fringe: graphics.fringe,
    },
  )
  /** 화면 아래에 잠깐 띄우는 말과 그 끝(ms) */
  let notice = { text: '', until: 0 }
  /** 둘러보기를 멈추고, 앉아 있던 값을 지운다. 카메라를 옮기는 일은 모두 여기서 시작한다. 앉은 값이 남으면 날아간 곳에서 걷기를 켤 때 공중에 떠 있다 */
  const takeOver = () => {
    warp = null
    if (tour.active) {
      tour.stop()
      controls.sync()
    }
    controls.seat = 0
  }
  /** 가장 가까운, 걸을 수 있는 땅. 처음 화면은 바다 위라 그 자리에서는 걸을 수 없다 */
  const nearestLand = () => {
    const { x, z } = camera.position
    for (let r = 6; r < 900; r += 6)
      for (let k = 0, n = Math.ceil(r / 3); k < n; k++) {
        const a = (k / n) * Math.PI * 2
        const [px, pz] = [x + Math.cos(a) * r, z + Math.sin(a) * r]
        if (controls.canWalk(px, pz)) return new Vector3(px, ground.at(px, pz) + EYE, pz)
      }
    return null
  }
  const setWalking = (on: boolean) => {
    takeOver()
    if (on && camera.position.distanceTo(opening) < 1 && controls.canWalk(GATE.x, GATE.z)) {
      const at = new Vector3(GATE.x, ground.at(GATE.x, GATE.z) + EYE, GATE.z)
      move.go(at, new Vector3(GATE.to[0], at.y + 2, GATE.to[1]), () => {
        controls.sync()
        controls.walking = controls.canWalk()
        ui?.set({ walking: controls.walking })
      })
      return
    }
    if (on && !controls.canWalk()) {
      const land = nearestLand()
      if (land) {
        // 가던 쪽을 그대로 보며 내려선다. 물가에서 조금 더 들어가야 첫걸음에 물에 막히지 않는다
        const ahead = land.clone().sub(camera.position).setY(0).normalize()
        const inner = land.clone().addScaledVector(ahead, 5)
        const at = controls.canWalk(inner.x, inner.z) ? inner.setY(ground.at(inner.x, inner.z) + EYE) : land
        move.go(at, at.clone().addScaledVector(ahead, 20), () => {
          controls.sync()
          controls.walking = controls.canWalk()
          ui?.set({ walking: controls.walking })
        })
        return
      }
      notice = { text: text.walk.hint, until: performance.now() + 3500 }
    }
    controls.walking = on && controls.canWalk()
    ui?.set({ walking: controls.walking })
  }
  if (resume?.walking) controls.walking = controls.canWalk()
  const setLamps = (on: boolean) => {
    lamps = on
    lab?.setLamps(on)
    for (const f of features) f.setLamps?.(on)
    ui?.set({ lamps: on })
  }
  let sound = frozen ? false : readSound()
  const setSound = (on: boolean) => {
    sound = on
    saveSound(on)
    for (const f of features) f.setSound?.(on)
    ui?.set({ sound: on })
  }
  for (const f of features) f.setSound?.(sound)
  let volumes = readVolumes()
  const setVolumes = (v: Volumes) => {
    volumes = v
    for (const f of features) f.setVolumes?.(v)
  }
  setVolumes(volumes)
  /** 건물 앞으로 간다: 지금 보던 방향을 지키며, 건물이 화면에 다 들어올 만큼 물러선 자리 */
  const goTo = (p: Place) => {
    takeOver()
    const dir = camera.getWorldDirection(new Vector3()).setY(0)
    if (dir.lengthSq() < 1e-4) dir.set(0, 0, -1)
    dir.normalize()
    const base = ground.at(p.x, p.z)
    const height = Math.max(8, p.top - base)
    // 앞 건물의 지붕에 가리지 않게 비스듬히 내려다보는 높이로 간다
    const back = Math.max(80, height * 3.2)
    const eye = new Vector3(p.x, 0, p.z).addScaledVector(dir, -back)
    eye.y = Math.max(ground.at(eye.x, eye.z) + 12, base + height * 1.3 + 30)
    controls.walking = false
    ui?.set({ walking: false })
    move.go(eye, new Vector3(p.x, base + height * 0.45, p.z), () => controls.sync())
  }
  /** 시선이 처음 닿는 땅. 하늘이면 null */
  const reach = (from: Vector3, dir: Vector3) => {
    const p = from.clone()
    for (let d = 0; d < 5000;) {
      const step = Math.max(0.25, Math.min(20, (p.y - ground.at(p.x, p.z)) * 0.3))
      d += step
      p.addScaledVector(dir, step)
      if (p.y <= ground.at(p.x, p.z) + 0.05) return p
    }
    return null
  }
  // 함께 보기와 자리 공유
  const live = ui && liveUrl ? new Live(liveUrl) : null
  const peers = new Peers(scene)
  const here = (): Spot => {
    const d = camera.getWorldDirection(new Vector3())
    return { ...camera.position, yaw: Math.atan2(-d.x, -d.z), pitch: Math.asin(Math.max(-1, Math.min(1, d.y))), walking: controls.walking && !tour.active }
  }
  const warpTo = (p: Spot) => {
    controls.stopLook()
    takeOver()
    move.cancel()
    controls.walking = false
    ui?.set({ walking: false })
    const { x, y, z, yaw, pitch } = p
    const land = () => {
      warp = null
      controls.sync()
      controls.walking = p.walking && controls.canWalk()
      ui?.set({ walking: controls.walking })
    }
    const to = { position: new Vector3(x, y, z), yaw, pitch }
    const from = here()
    warp = { path: new WarpPath({ position: camera.position.clone(), yaw: from.yaw, pitch: from.pitch }, to, ground.at), land }
    // 움직임을 줄이라는 설정이면 한 번 번쩍이고 바로 선다
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) warp.path.advance(warp.path.seconds - 0.001)
  }
  if (ui) ui.together = createTogether(live, here, warpTo)
  // 날면서 건물을 누르면 정보 창을 연다. 걷는 동안에는 둘러보다 잘못 누르기 쉬워 열지 않는다
  let tapped = 0
  controls.onTap = (x, y) => {
    if (controls.walking || tour.active) return
    const dir = controls.ray(x, y)
    const from = camera.position.clone()
    const mine = ++tapped
    // 두 번 누름의 첫 번째일 수 있어 잠깐 기다린다
    const second = new Promise((r) => setTimeout(r, 400))
    void Promise.all([Promise.all(features.map((f) => f.pick?.(from, dir))), second]).then(([ids]) => {
      const id = ids.find(Boolean)
      // 가리는 것을 보느라 조금 걸린다. 그사이 다른 곳을 눌렀거나 걷기 시작했으면 버린다
      if (!id || mine !== tapped || controls.walking || tour.active) return
      // 안내의 단추를 누를 수 있게 커서를 돌려준다
      controls.stopLook()
      ui?.showPlace(id)
    })
  }
  // 두 번 누른 자리로 간다. 걷는 동안에는 그 바닥으로, 날 때는 그 앞까지 다가간다
  controls.onDoubleTap = (x, y) => {
    tapped++
    const dir = controls.ray(x, y)
    const from = camera.position.clone()
    const hit = reach(from, dir)
    if (!hit) return
    takeOver()
    if (controls.walking) {
      if (!controls.canWalk(hit.x, hit.z) || ctx.where.indoors) return
      const eye = new Vector3(hit.x, ground.at(hit.x, hit.z) + EYE, hit.z)
      const ahead = dir.clone().setY(0).normalize()
      controls.walking = false
      move.go(eye, eye.clone().addScaledVector(ahead, 20), () => {
        controls.sync()
        controls.walking = controls.canWalk()
        ui?.set({ walking: controls.walking })
      })
      return
    }
    const d = hit.distanceTo(from)
    const eye = hit.clone().addScaledVector(dir, -Math.min(120, Math.max(8, d * 0.3)))
    eye.y = Math.max(eye.y, ground.at(eye.x, eye.z) + EYE + 2)
    move.go(eye, eye.clone().addScaledVector(dir, 50), () => controls.sync())
  }
  window.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return
    // 글자를 치는 칸만 비켜 준다. 소리 손잡이를 옮긴 뒤에도 초점은 거기 남으므로, 다 막으면 창을 닫을 때까지 자판이 먹지 않는다
    if ((e.target as HTMLElement).closest?.('input:not([type=range], [type=radio], [type=checkbox]), textarea')) return
    const i = ['Digit1', 'Digit2', 'Digit3', 'Digit4'].indexOf(e.code)
    if (i >= 0) setTime(TIMES[i])
    if (e.code === 'KeyF') setWalking(!controls.walking)
    if (e.code === 'KeyL') setLamps(!lamps)
    if (e.code === 'KeyE' && controls.walking) ui?.use()
  })
  if (ui) {
    const places = await loadJson<{ places: Place[] }>('campus/cells.json').then(
      (c) => c.places,
      () => [] as Place[],
    )
    stops = places
    // WebGPU가 없으면 앞 프레임을 되읽는 항목은 어느 단계에서도 꺼진다
    const usable = (o: Record<string, boolean>) => (webgpu ? o : { ...o, ssr: false, gi: false })
    const auto = readPreset(new URLSearchParams(), machine)
    const defaults: Record<string, Record<string, boolean>> = { auto: usable(optionsOf(PRESETS[auto])) }
    for (const k of Object.keys(PRESETS) as Preset[]) defaults[k] = usable(optionsOf(PRESETS[k]))
    onStep(text.steps.shaders)
    ui.open(
      {
        time: setTime,
        walk: () => setWalking(!controls.walking),
        lamps: () => setLamps(!lamps),
        sound: () => setSound(!sound),
        volumes: (v) => {
          setVolumes(v)
          saveVolumes(v)
        },
        controls: (v) => saveControls((controls.prefs = v)),
        tour: () => startTour(),
        goTo,
        about: async (id) => {
          for (const f of features) {
            const facts = await f.about?.(id)
            if (facts) return facts
          }
          return null
        },
        apply(next, options) {
          saveGraphics({ preset: next as Preset | 'auto', options: changedOptions(defaults[next] ?? {}, options) })
          saveCeiling(null)
          reopen()
        },
      },
      {
        time: look.time,
        walking: controls.walking,
        lamps,
        sound,
        volumes,
        controls: { now: controls.prefs, initial: CONTROL_DEFAULTS, ranges: CONTROL_RANGES },
        preset: untouched ? preset : saved.preset,
        active: preset,
        webgpu,
        options: optionsOf(graphics),
        defaults,
      },
      places,
    )
  }

  /** 화면 밝기를 재서 노출을 맞춘다. 실내에 들어가면 열리고 밖으로 나오면 닫힌다(눈이 익는 것처럼 천천히). */
  const meter = new ExposureMeter(sceneColor)
  let wanted = 0
  const meterExposure = async () => {
    const l = await meter.measure(renderer)
    if (l === null || !Number.isFinite(l.mean)) return
    const base = Math.log2(world.exposure.value) - look.exposureBias
    // 밤과 해질녘에는 화면을 낮처럼 끌어올리지 않는다. 어두운 장면은 어둡게 남아야 밤으로 읽힌다
    // 방은 흰 벽과 천장이 화면을 채운다. 바깥과 같은 값에 맞추면 흰 벽이 회색으로 찍힌다(사진사가 눈밭에서 노출을 더 여는 까닭)
    const key = (wasIndoors ? METER.keyIndoors : METER.key) * (1 - METER.nightDrop * world.night.value)
    // 밖에서는 화면의 밝은 쪽이 타지 않는 데까지만 연다. 나무 그늘이 화면을 채웠다고 노출을 올리면 햇빛 받은 땅이 하얗게 날아간다.
    // 숲 속처럼 밝은 데가 없으면 더 열린다. 밤의 바깥은 조금만 연다. 다 열면 가로등 아래가 낮처럼 보인다
    const night = world.night.value
    const dark = night <= DUSK ? METER.maxDusk : METER.maxDusk + ((METER.maxNight - METER.maxDusk) * (night - DUSK)) / (1 - DUSK)
    // 강당처럼 천장과 의자가 어두운 방은 평균만 맞추면 밝은 벽과 마루가 날아간다. 밝은 쪽을 보고 0.7스톱까지 닫는다(창이 밝은 방까지 어두워지지 않게 그만큼만)
    const pull = wasIndoors ? Math.min(0, Math.max(-0.7, Math.log2(METER.whiteIndoors) - (l.high - l.mean + Math.log2(key)))) : 0
    const top = wasIndoors ? METER.max : night > 0.5 ? dark : Math.min(METER.maxOutside, Math.log2(METER.white) - l.high - base)
    wanted = Math.max(METER.min, Math.min(top, (Math.log2(key) + pull - l.mean - base) * METER.follow))
  }
  const adaptExposure = (dt: number) => {
    const d = wanted - look.exposureBias
    // 밝은 데로 나오면 빨리, 어두운 데로 들어가면 천천히 익는다. 화면을 찍을 때(freeze)는 바로 맞춘다
    look.exposureBias += frozen ? d * 0.5 : d * (1 - Math.exp(-dt * (d < 0 ? METER.down : METER.up)))
  }

  const debug = {
    ready: false,
    webgpu,
    preset,
    frames: 0,
    frameMs: 0,
    hold: false,
    renderer,
    scene,
    camera,
    controls,
    world,
    look,
    ground,
    lab,
    features,
    setTime,
    goTo,
    tour,
    live,
    warpTo,
    info: {} as Record<string, unknown>,
    /** 주소에 perf가 있을 때 잰 GPU 시간(ms)과 CPU 쪽 그리기 시간의 이동 평균 */
    gpuSamples: [] as number[],
    cpu: 0,
  }
  ;(window as unknown as { __kmou: typeof debug }).__kmou = debug

  /** 보던 자리에서 다시 연다 */
  function reopen() {
    savePose({
      position: camera.position.toArray(),
      quaternion: new Quaternion().copy(camera.quaternion).toArray(),
      time: look.time,
      walking: controls.walking,
    })
    location.reload()
  }
  // 메모리가 모자라거나 드라이버가 다시 시작되면 장치를 잃고 화면이 굳는다. 보던 자리에서 다시 열고, 자동이면 한 단계 낮춘다
  renderer.onDeviceLost = (info) => {
    console.error('그래픽 장치를 잃음', info.api, info.reason, info.message)
    if (info.reason === 'destroyed') return
    renderer.setAnimationLoop(null)
    if (lostAgain()) {
      ui?.fail(text.error.lost)
      return
    }
    const next = automatic || untouched ? below(preset) : null
    if (next) (automatic ? saveCeiling : saveFirst)(next)
    // 다른 앱을 보는 동안 잃었으면 돌아왔을 때 연다
    if (document.hidden) document.addEventListener('visibilitychange', reopen, { once: true })
    else reopen()
  }
  const timer = new GPUTimer(renderer)
  let last = performance.now()
  let calm = 0
  let wasIndoors = false
  /** 가림막을 걷었는지와, 멈칫하지 않고 이어진 프레임의 수 */
  let shown = false
  let steady = 0
  /** 기기가 버겁다는 안내를 띄웠는지 */
  let warned = false
  const frame = () => {
    const now = performance.now()
    if (misfit) fitCanvas(mask.on || frozen)
    const elapsed = now - last
    const dt = Math.min(0.1, elapsed / 1000)
    last = now
    // 둘러보기와 건물로 옮겨 가는 동안에는 조작이 카메라를 건드리지 않는다
    let touring: string | null = null
    if (tour.active) {
      touring = tour.update(dt)
      if (!tour.active) controls.sync()
    } else if (warp) {
      const { path, land } = warp
      const p = path.advance(dt)
      camera.position.copy(p.position)
      camera.quaternion.setFromEuler(new Euler(p.pitch, p.yaw, 0, 'YXZ'))
      if (p.cut) flashCut(root)
      if (path.done) land()
    } else if (!move.update(dt)) controls.update(dt)
    root.classList.toggle('warping', !!warp)
    if (live) {
      if (shown && !warp) live.tell(here(), now)
      peers.update(live.peers, camera, dt)
    }
    if (!debug.hold) {
      if (debug.frames % 6 === 0 && !params.has('noae')) void meterExposure()
      adaptExposure(dt)
      look.update(dt, camera.position, frozen)
    }
    updateSea(sea, camera.position, frozen ? 0 : dt)
    for (const f of features) f.update?.(dt, now / 1000)
    const height = camera.position.y - ground.at(camera.position.x, camera.position.z)
    // 방 안의 넓은 가림은 빛 지도에 구워져 있다. 화면 가림은 다리 밑과 책 사이의 좁은 틈만 맡는다. 바깥의 반경을 그대로 쓰면 모서리마다 얼룩이 두 번 진다
    aoRadius.value = wasIndoors ? 0.5 : Math.min(14, Math.max(2.2, height * 0.035))
    aoStrength.value = wasIndoors ? 0.7 : 1
    // 바다의 반사가 그림자를 잠시 멈췄다 되돌리므로 그 뒤에 정한다
    csm?.schedule(camera)
    const cpu0 = performance.now()
    const timed = debug.frames % 4 === 0 && params.has('perf')
    if (timed) timer.begin()
    pipeline.render()
    backing?.drawn(look.time)
    if (misfit) mask.take()
    else mask.drawn()
    if (timed) void timer.end().then((t) => t && debug.gpuSamples.push(t.delta) > 120 && debug.gpuSamples.shift())
    debug.cpu = debug.cpu * 0.95 + (performance.now() - cpu0) * 0.05
    if (debug.frames % 90 === 60) releaseUploaded(renderer, scene)
    debug.frames++
    calm = pendingLoads() > 0 || features.some((f) => f.busy?.()) ? 0 : calm + 1
    debug.ready = calm > 40
    if (shown) ui?.filling(pendingLoads() + features.filter((f) => f.busy?.()).length, now)
    debug.frameMs = elapsed
    const slower = keepPace ? pace.frame(elapsed, calm < 40) : null
    if (slower === 'scale') misfit = true
    else if (slower === 'preset') {
      const next = below(preset)
      if (next && automatic && saveCeiling(next)) reopen()
      else if (!next && !warned) {
        warned = true
        notice = { text: text.weak, until: performance.now() + 8000 }
      }
    }
    debug.info = { triangles: renderer.info.render.triangles, draws: renderer.info.render.drawCalls, dt }
    const indoors = features.some((f) => f.indoors?.())
    if (indoors !== wasIndoors) {
      setIndoor((wasIndoors = indoors))
      csm?.setIndoor(indoors)
    }
    ctx.where.indoors = indoors
    ctx.where.walking = controls.walking && controls.seat === 0
    ctx.where.onFoot = controls.walking && !tour.active
    ui?.frame(camera, indoors)
    // 처음 여는 기기는 첫 프레임에서 셰이더를 만드느라 오래 멈춘다. 그 전에 가림막을 걷으면 나무와 배가 빠진 그림이 한참 보인다
    if (ui && !shown && ((steady = elapsed < 400 ? steady + 1 : 0) >= 3 || debug.frames > 12)) {
      shown = true
      ui.reveal()
      // 받은 링크로 열었으면 첫 화면에서 그 자리로 내려간다
      const shared = resume ? null : parsePlace(location.search)
      if (shared) warpTo(shared)
    }
    // 할 일과 있는 곳은 초에 몇 번만 묻는다
    if (ui && debug.frames % 10 === 0) {
      let prompt = null
      let place = null
      for (const f of features) {
        prompt ??= f.prompt?.() ?? null
        place ??= f.place?.() ?? null
      }
      ui.prompt(tour.active ? null : prompt)
      ui.place(performance.now() < notice.until ? notice.text : tour.active ? (touring ? text.touring(touring) : null) : place)
    }
  }

  // 가려진 탭에서는 그리지 않는다. 다시 보일 때 그동안의 시간이 한꺼번에 흐르지 않게 시계를 맞춘다
  const run = () => {
    last = performance.now()
    void renderer.setAnimationLoop(document.hidden ? null : frame)
  }
  if (!frozen) document.addEventListener('visibilitychange', run)
  // 첫 프레임이 오래 멈추기 전에 여는 화면의 글이 먼저 그려지게 한다
  await nextFrame()
  await nextFrame()
  run()
}
