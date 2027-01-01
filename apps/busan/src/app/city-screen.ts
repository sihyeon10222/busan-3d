import { GPUTimer, Matrix4, PerspectiveCamera, Scene, Vector3 } from 'three/webgpu'
import { loadCity, TurfField, WalkFloor, type TileIndex } from '../features/city'
import {
  CONTROL_DEFAULTS,
  CONTROL_RANGES,
  FlyControls,
  attachSunShadow,
  createPipeline,
  createRenderer,
  fitResolution,
  isWebGPU,
  measureGpu,
  readControls,
  saveControls,
  type Occlusion,
  type PipelineSetup,
} from '../features/engine'
import { LookController, createGrade, type TimeKey } from '../features/look'
import { Live, Peers, createTogether, flashCut, parsePlace, type Place } from '../features/online'
import { SEA_IMAGES, createSea, updateSea } from '../features/sea'
import { TourPath, type Pose, type TourData } from '../features/tour'
import { horizonAt, type LoadStep, type QualityMode, type Ui } from '../features/ui'
import { device, setDevice } from '../shared/lib/device'
import { liveUrl } from '../shared/lib/env'
import type { CityContext, Feature } from '../shared/lib/feature'
import { keepLate, loadJson, loadSmallIndex, openLoads, pendingLoads, primePixels, slowLink, whenOpen } from '../shared/lib/loader'
import { spotsLevel } from '../shared/lib/spots-level'
import { cover } from '../shared/scene/cover-test'
import { releaseUploaded } from '../shared/scene/release-uploaded'
import { world } from '../shared/tsl/world'
import { Backing, isWebKit } from './backing'
import { CameraDirector } from './camera-director'
import { createClearings, lookouts, walkways, type ZoneEntry } from './clearings'
import { LOWEST, TIERS, lowerTier, parseTier, resolveTier } from './device-tier'
import { isOn, lateFeatures, startFeatures } from './features'
import { FramePacer } from './frame-pacer'
import { createGroundActions } from './ground-actions'
import { openViews, settleExposure } from './place-light'
import { QualityGovernor } from './quality-governor'
import { NearFade } from './near-fade'
import { FIRST_MODE, levelOf, pixelRatio } from './quality-levels'
import { firstVisit, readQuality, readTierCap, saveQuality, saveResume, saveTierCap, takeResume } from './saved-state'
import { SceneLight } from './scene-light'
import { viewPose, viewQuaternion, type View, type ViewRow } from './view'
import { ResizeCover } from './resize-cover'
import { MAX_VFOV, createViewReadiness, verticalFov } from './view-readiness'

/** 땅에서 이 높이(m) 아래의 도착지는 거리로 친다 */
const STREET = 60
/** 첫 화면. 해변과 만, 산과 도심이 함께 들고 원본 비교에도 쓰는 화각 */
const FIRST = 'gw_b'

const params = new URLSearchParams(location.search)
/** 화면 비교와 속도 측정용. 카메라와 화질을 고정하고 조작 화면을 숨긴다 */
const frozen = params.has('freeze')
/** 이 값들이 주소에 있으면 화질을 자동으로 바꾸지 않는다(측정값이 되풀이되어야 하므로) */
const pinned = frozen || ['dpr', 'distance', 'ao', 'noshadow', 'bloom', 'aa', 'scale', 'gi', 'ssr', 'sharp', 'tone'].some((k) => params.has(k))
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches

export const startCity = async (root: HTMLElement, ui: Ui | null) => {
  const canvas = document.createElement('canvas')
  root.prepend(canvas)
  // 휴대폰 Safari의 100vh는 주소창이 펴졌을 때 보이는 높이보다 크다. 그리는 크기(innerHeight)와 같은 dvh를 쓴다
  Object.assign(canvas.style, { display: 'block', width: '100vw', height: CSS.supports('height', '100dvh') ? '100dvh' : '100vh', touchAction: 'none' })
  canvas.tabIndex = 0
  ui?.describe(canvas)
  const progress = trackLoads(ui)
  progress.start('light')
  const [{ renderer, probe }] = await Promise.all([
    createRenderer(canvas, { forceWebGL: params.has('webgl'), keepModules: params.get('modules') === 'keep' }).catch((e: unknown) => {
      // 여기서 실패하는 까닭은 WebGPU와 WebGL2가 모두 막힌 것뿐이라, three의 속사정 대신 이유를 표시해 넘긴다
      throw Object.assign(e instanceof Error ? e : new Error(String(e)), { kind: 'graphics' })
    }),
    loadSmallIndex(),
  ])
  // 화면을 가리지 않는 도구(고정)는 작은 판을 거치지 않고 처음부터 본래 자료를 받는다
  if (!ui) openLoads()
  const webgpu = isWebGPU(renderer)

  // ---------- 기기 단계 ----------
  // 무엇을 받고 올릴지는 자료를 받기 전에 정해야 한다. 화면 비교 도구(고정)는 실측에 흔들리지 않게 건너뛴다
  const forced = parseTier(params.get('tier'))
  if (forced === null && !pinned) probe.benchMs = await measureGpu(renderer)
  const tier = resolveTier(probe, forced, readTierCap())
  const spec = TIERS[tier]
  setDevice({ ...spec.device, tier, limits: { arrayLayers: probe.arrayLayers, textureSize: probe.textureSize, blocks: probe.blocks } })
  const [views, tiles, zones, walks] = await Promise.all([
    loadJson<ViewRow[]>('views.json').then(openViews),
    loadJson<TileIndex>('tiles.json'),
    loadJson<ZoneEntry[]>('zones/index.json'),
    loadJson<[number, number, number, number][]>('props/walks.json').catch(() => []),
  ])
  const resume = frozen ? null : takeResume()
  const first = views.find((v) => v.id === params.get('view')) ?? views.find((v) => v.id === FIRST)!
  // 밤이나 거리에서 열면 불빛과 숲의 그림이 처음부터 보인다. 낮의 하늘에서 열 때만 뒤로 미룬다
  const startTime = (params.get('time') ?? resume?.time ?? '') as string
  keepLate(startTime !== 'night' && startTime !== 'dusk' && (resume?.pose.position.y ?? first.pos[1]) > 200)
  const scene = new Scene()
  const camera = new PerspectiveCamera(50, innerWidth / innerHeight, 0.3, 200000)
  ui?.horizon(horizonAt(resume?.pose.pitch ?? viewPose(first).pitch, first.hfov, innerWidth / innerHeight, MAX_VFOV))
  // 하늘과 도시는 서로 기다릴 것이 없어 함께 받는다. 바다는 하늘이 다 되어야 만들지만 그림은 미리 부른다
  const cityReady = loadCity(scene, (step) => step === '도시 지면' && progress.start('ground'))
  primePixels(SEA_IMAGES)
  const [{ look, bin }, { streamer, groundAt: terrainAt, roofAt, dark }] = await Promise.all([LookController.create(scene, renderer, first), cityReady])
  let floorAt: (x: number, z: number) => number | null = () => null
  const walkFloor = new WalkFloor(params.get('floor') !== '0', params.get('walls') !== '0')
  /** 정밀한 구역의 땅, 그려지는 길과 지면(2m 격자. 낮게 있을 때만 받는다), 8m 격자의 지형 차례로 쓴다 */
  const groundAt = (x: number, z: number) => floorAt(x, z) ?? walkFloor.at(x, z) ?? terrainAt(x, z)
  settleExposure(views, terrainAt)
  // 카메라 둘레의 풀잎. 끄려면 주소에 turf=0
  const turfAmount = Number(params.get('turf') ?? device.turf)
  const turf =
    turfAmount > 0 && streamer.nearData.size > 1
      ? new TurfField(streamer, walkFloor, (x, z) => floorAt(x, z) !== null, turfAmount, spotsLevel(params) === 2 ? walks : [])
      : null
  if (turf) scene.add(turf.group)
  const sea = await createSea(scene)
  const csm = params.has('noshadow') || !device.shadow.cascades ? null : attachSunShadow(look.sun, renderer, device.shadow)
  if (!csm) look.sun.castShadow = false

  // ---------- 화질 ----------
  const { levels } = spec
  const governor = new QualityGovernor(spec.auto, spec.start)
  // 가장 낮은 단계에서도 장치를 잃었으면 이번 한 번은 그 안의 가장 가벼운 칸으로 연다. 고른 값은 그대로 둔다
  let mode: QualityMode = resume && tier === LOWEST ? 'low' : (readQuality(params) ?? FIRST_MODE)
  let ratio = Number(params.get('dpr') ?? 1.5)
  if (pinned) governor.level = spec.still
  else if (mode !== 'auto') governor.level = levelOf(mode, levels.length)
  /** 주소에 값이 있으면 그것을, 없으면 지금 칸의 값을 쓴다 */
  const flag = (key: string, otherwise: boolean) => (params.has(key) ? params.get(key) !== '0' : otherwise)
  const quality: CityContext['quality'] = { distance: Number(params.get('distance') ?? levels[governor.level].distance) }
  // 화면 합성의 구성은 여기서 한 번 정한다. 주소의 값(gi=0|ao|ssgi, ssr, sharp, tone, aa, bloom)은 켠 것과 끈 것을 견줄 때 쓴다
  const kinds: Record<string, Occlusion> = { '0': 'none', none: 'none', ao: 'ao', '1': 'ssgi', ssgi: 'ssgi' }
  const occlusion = kinds[params.get('gi') ?? ''] ?? device.post.occlusion
  const setup: PipelineSetup = {
    temporal: flag('aa', spec.traa),
    movers: flag('movers', device.post.movers),
    // 가림을 쓰는 칸이 없는 단계에는 노드도 넣지 않는다. 주소의 ao=1이 그 단계에서 가림을 켠다
    occlusion: occlusion === 'none' && params.get('ao') === '1' ? 'ao' : occlusion,
    reflection: flag('ssr', device.post.reflection),
    bloom: flag(
      'bloom',
      levels.some((l) => l.bloom),
    ),
    sharpen: flag('sharp', device.post.sharpen),
    localTone: flag('tone', device.post.tone),
  }
  // 거리에서 앞 건물에 가려진 먼 타일과 야적장을 그리지 않는다. 끄려면 주소에 cover=0
  cover.enabled = flag('cover', true)
  scene.add(cover.group)
  const post = createPipeline(renderer, scene, camera, createGrade(bin), setup, {
    ao: flag('ao', levels[governor.level].ao),
    bloom: flag('bloom', levels[governor.level].bloom),
  })
  const { pipeline, scenePass } = post
  look.attachMeter(scenePass.getTexture('output'))
  const range = { ...streamer.range }

  const setProjection = () => {
    camera.aspect = innerWidth / innerHeight
    const vfov = verticalFov((camera.userData.hfov as number | undefined) ?? 60, camera.aspect)
    camera.fov = frozen ? vfov : Math.min(MAX_VFOV, vfov)
    camera.updateProjectionMatrix()
    csm?.updateFrustums()
  }
  /** 그림판의 크기를 다시 정해야 하는지. 캔버스는 크기를 적는 순간 지워지므로 그리기 바로 앞에서, 방금 그린 그림을 덮고 바꾼다(resize-cover.ts) */
  let misfit = true
  const fitted = { width: 0, height: 0, ratio: 0 }
  const mask = new ResizeCover(canvas)
  const backing =
    !frozen && webgpu && isWebKit(navigator.userAgent) && flag('backing', true)
      ? new Backing(canvas, (renderer.backend as unknown as { device: GPUDevice }).device)
      : null
  const fitCanvas = (covered = true) => {
    // 화질 칸의 배율은 장면의 해상도다. 버퍼는 기기 단계의 상한까지 화면 크기로 두고 시간 누적으로 키운다
    const want = pinned ? Math.min(devicePixelRatio, ratio) : pixelRatio(levels[governor.level], innerWidth, innerHeight, devicePixelRatio)
    const fit = !setup.temporal
      ? { ratio: want, scale: 1 }
      : pinned
        ? { ratio: want, scale: Number(params.get('scale') ?? 1) }
        : fitResolution(want, pixelRatio(spec.output, innerWidth, innerHeight, devicePixelRatio))
    if (fitted.width !== innerWidth || fitted.height !== innerHeight || fitted.ratio !== fit.ratio) {
      // 덮개가 없으면 이번 장은 옛 크기로 그려 덮개로 삼고 다음 장에 바꾼다
      if (!covered) return
      Object.assign(fitted, { width: innerWidth, height: innerHeight, ratio: fit.ratio })
      renderer.setPixelRatio(fit.ratio)
      renderer.setSize(innerWidth, innerHeight)
      mask.extend()
    }
    post.setScale(fit.scale)
    misfit = false
  }
  const resize = () => {
    misfit = true
    setProjection()
  }
  const showQuality = () => ui?.quality({ mode, level: governor.level + 1, levels: spec.auto, locked: governor.locked, pinned })
  const applyLevel = () => {
    const l = levels[governor.level]
    if (!pinned) {
      ratio = l.ratio
      quality.distance = l.distance
      look.sun.castShadow = !!csm && l.shadows
      post.setLevel({ ao: l.ao, bloom: l.bloom })
    }
    // 타일 거리는 고정된 화면에서도 기기 단계를 따른다. 주소의 distance는 기능들의 거리만 바꾼다
    streamer.range = { a: range.a * l.distance, c: range.c * l.distance }
    // 실시간 그림자가 없으면 가까운 곳의 그늘도 구운 그늘이 맡아야 한다
    world.shadowFar.value = csm && look.sun.castShadow ? csm.far : 1
    resize()
    showQuality()
  }
  addEventListener('resize', () => {
    resize()
    governor.rest(performance.now())
  })

  // ---------- 카메라 ----------
  const controls = new FlyControls(camera, canvas)
  controls.groundAt = groundAt
  controls.walls = walkFloor
  controls.prefs = readControls()
  controls.enabled = !frozen
  const director = new CameraDirector(
    camera,
    controls,
    groundAt,
    roofAt,
    setProjection,
    (goal) => ({
      zone: features.some((f) => f.awaited?.()),
      // 하늘의 장소는 먼 단계로도 보인다
      bare: goal.y - terrainAt(goal.x, goal.z) < STREET && streamer.bareAt(goal.x, goal.z),
    }),
    reduced && ui ? (jump) => ui.veil(jump) : null,
    () => streamer.gapAhead,
  )
  // ---------- 함께 보기와 자리 공유 ----------
  const live = ui && liveUrl ? new Live(liveUrl) : null
  const peers = new Peers(scene)
  const here = (): Place => {
    const p = director.pose()
    return { ...p.position, yaw: p.yaw, pitch: p.pitch, walking: controls.walking }
  }
  const warp = (p: Place) => {
    controls.stopLook()
    const position = new Vector3(p.x, Math.max(p.y, groundAt(p.x, p.z) + 1.7), p.z)
    const shore = p.walking ? ground.knowShore() : null
    ui?.place(null)
    ui?.walking(false, true)
    director.warpTo({ position, yaw: p.yaw, pitch: p.pitch }, () => {
      if (!p.walking) return
      void shore!.then(() => {
        if (director.mode !== 'free' || !controls.canWalk()) return
        controls.walking = true
        ui?.walking(true)
      })
    })
    light.travelTo(light.near(position.x, position.y, position.z, p.yaw), true)
  }
  director.onCut = () => flashCut(root)
  const light = new SceneLight(look, views, groundAt, first)
  const ground = createGroundActions(
    renderer,
    camera,
    controls,
    () => scenePass.renderTarget.depthTexture,
    (x, z) => walkFloor.ready(x, z),
    roofAt,
  )
  camera.userData.hfov = first.hfov

  /** 화각으로 바로 옮긴다(시험용 고리도 이것을 쓴다). */
  const go = (v: View) => {
    if (!frozen) director.jump(viewPose(v))
    camera.position.fromArray(v.pos)
    camera.quaternion.copy(viewQuaternion(v))
    camera.userData.hfov = v.hfov
    resize()
    light.jump(v)
  }
  applyLevel()
  go(first)
  fitCanvas()
  const t = params.get('time') as TimeKey | null
  if (t ?? resume?.time) look.setTime((t ?? resume?.time)!, true)
  light.setTime(look.time)
  if (resume) {
    director.jump(resume.pose)
    camera.userData.hfov = resume.pose.hfov
    setProjection()
  }
  // 하늘에서 여는 첫 화면은 먼 단계의 타일로 먼저 채운다. 거리에서 열면 눈앞의 건물이 바뀌는 것이 보여 제 단계로 받는다
  streamer.opening = !!ui && camera.position.y - terrainAt(camera.position.x, camera.position.z) > 150

  // ---------- 기능 ----------
  const features: Feature[] = []
  let starting = true
  let ready = { done: 0, total: 0 }
  const ctx: CityContext = {
    renderer,
    scene,
    camera,
    params,
    groundAt: terrainAt,
    onTile: (show, gone) => streamer.listen(show, gone),
    setTileVariant: (ids, folder, then, seen) =>
      streamer.setVariant(ids, folder, then, async () => {
        // 하늘에서 기다리는 한도를 넘겨 먼저 내려선 거리가 통째로 바뀌는 순간. 그냥 날아서 드나들 때는 덮지 않는다
        if (!ui || !seen || !director.early || director.mode !== 'free') return
        director.early = false
        await ui.mist()
      }),
    primeTileVariant: (ids, folder) => streamer.primeVariant(ids, folder),
    clearings: [...lookouts(terrainAt), ...createClearings(views, zones, terrainAt)],
    walks: spotsLevel(params) === 2 ? walkways(walks) : [],
    has: (name) => isOn(params, name),
    night: () => world.night.value,
    // 투어를 멈춰 두고 직접 나는 동안은 자유 비행이다
    touring: () => director.touring && director.mode !== 'free',
    heading: () => director.focus(),
    quality,
  }
  floorAt = (x, z) => {
    for (const h of features) {
      const y = h.groundAt?.(x, z)
      if (y !== undefined && y !== null) return y
    }
    return null
  }
  controls.walk = (from, to) => features.find((f) => f.walk)?.walk?.(from, to) ?? to
  void startFeatures(
    ctx,
    (f, done, total) => {
      if (f) features.push(f)
      ready = { done, total }
    },
    // 하늘에서 여는 첫 화면은 나무와 차, 거리의 물건을 기다리지 않는다
    streamer.opening ? { names: lateFeatures(look.time === 'night' || look.time === 'dusk'), when: new Promise<void>((r) => whenOpen(r)) } : undefined,
  ).then(() => (starting = false))

  // 형상이 아직 없는 타일의 자리에 낮은 판을 깐다(plates=0이면 끔). 휴대폰 단계는 거리에서 보이지 않는 타일을 낮춘다(rest=0이면 끔)
  streamer.terrainAt = terrainAt
  streamer.plates = flag('plates', true)
  streamer.rests = flag('rest', true)
  /** 옮겨 가는 길에서 볼 타일. 끄려면 주소에 scout=0 */
  const scouting = !frozen && flag('scout', true)
  let route = new Map<string, number>()
  const seenFrom = new Matrix4()
  const sight = createViewReadiness(tiles.tiles, (show) => streamer.listen(show))
  const timer = new GPUTimer(renderer)
  const gpu: number[] = []
  let last = performance.now()
  let frames = 0
  let calm = 0
  // 60Hz 화면에서 16.7ms와 33.3ms가 섞이면 떨려 보인다. 지킬 수 있는 간격으로 고르게 그린다. 끄려면 주소에 pace=0
  const pacer = new FramePacer(!frozen && !pinned && flag('pace', true))
  const debug = {
    ready: false,
    webgpu,
    frames: 0,
    info: {} as Record<string, unknown>,
    views: views.map((v) => v.id),
    go: (id: string) => go(views.find((v) => v.id === id)!),
    setTime: (k: TimeKey) => (frozen ? look : light).setTime(k),
    /** 멈춘 화면에서 카메라를 옮긴 뒤 부른다. 자유 이동 때와 같은 그 자리의 노출과 색을 건다 */
    placeLight: () => {
      const e = camera.matrixWorld.elements
      const p = light.near(camera.position.x, camera.position.y, camera.position.z, Math.atan2(e[8], e[10]))
      look.setPlace(p, true)
      return p.exposure
    },
    renderer,
    scene,
    camera,
    streamer,
    walkFloor,
    world,
    look,
    features,
    hold: false,
    cpu: 0,
    gpu: () => [...gpu].sort((a, b) => a - b)[gpu.length >> 1],
    director,
    live,
    warp,
    governor,
    pacer,
    controls,
    post,
    aoRadius: post.tune.aoRadius,
    aoStrength: post.tune.aoStrength,
    applyLevel,
    tier: { tier, forced: forced !== null, name: spec.name, probe, device },
    ui,
    opened: !ui,
    frameMs: 0,
    gpuSamples: gpu,
  }
  ;(window as unknown as { __busan: typeof debug }).__busan = debug

  // 걷는 동안 눈앞의 나무와 차를 옅게 한다. 끄려면 주소에 nearfade=0
  const nearFade = flag('nearfade', true) ? new NearFade(tier === 0) : null
  /** 첫 장소 이름은 안개가 걷힌 뒤에 뜬다. 그 전에 다른 곳으로 떠나면 띄우지 않는다 */
  let firstCaption = 0
  if (ui) bindUi()
  const opening = ui ? openWhenReady() : null
  const stats = { since: last, count: 0 }

  const frame = (tick: number) => {
    const now = performance.now()
    // 부른 시각은 앞 프레임의 일이 늦게 끝나면 밀린다. 화면의 주기는 새로 고침 신호의 시각으로 잰다
    if (!pacer.tick(tick, misfit)) return
    if (misfit) fitCanvas(mask.on || frozen)
    const elapsed = now - last
    const dt = Math.min(0.1, elapsed / 1000)
    last = now
    if (!frozen) director.update(dt)
    if (!debug.hold) {
      if (frozen) look.update(dt, camera.position)
      else updateLight(dt, now)
    }
    if (look.time === 'dusk' || look.time === 'night' || world.night.value > 0) dark()
    // 몇 프레임에 한 번만 살피면 옮겨 가는 동안 새로 든 타일이 그만큼 늦게 켜진다
    camera.updateMatrixWorld()
    if (frames % 6 === 0 || !seenFrom.equals(camera.matrixWorld)) {
      sight.look(camera)
      seenFrom.copy(camera.matrixWorld)
    }
    if (scouting && (director.mode === 'free' ? route.size : !route.size || frames % 5 === 0)) route = sight.along(camera, director.upcoming())
    const height = camera.position.y - groundAt(camera.position.x, camera.position.z)
    // 옮겨 가는 동안에는 가려진 것이 금방 드러난다. 답이 몇 프레임 늦어 빈자리가 되므로 묻지 않는다
    cover.update(camera.position, director.mode === 'travel' ? Infinity : height, now)
    // 느린 통신에서 먼 타일까지 함께 받으면 도착할 구역이 30초 뒤에야 온다. 그동안은 타일을 둘씩만 받는다
    const awaited = features.some((f) => f.awaited?.())
    streamer.maxInflight = awaited ? 2 : 8
    const goal = director.mode === 'travel' || awaited ? director.focus() : null
    streamer.first = goal && slowLink() && goal.y - terrainAt(goal.x, goal.z) < STREET ? goal : null
    streamer.update(camera.position, frozen ? camera.position : director.focus(), sight, now, route)
    updateSea(sea, camera.position, frozen ? 0 : dt)
    walkFloor.update(camera.position, height)
    turf?.update(camera, height, quality.distance, renderer.domElement.height, frozen ? 0 : dt)
    if (!frozen) {
      const next = director.focus()
      walkFloor.update(next, next.y - terrainAt(next.x, next.z))
    }
    post.tune.aoRadius.value = Math.min(14, Math.max(2.2, height * 0.035))
    for (const f of features) f.update?.(dt, now / 1000)
    const cpu0 = performance.now()
    const timed = frames % 4 === 0 && params.has('perf')
    if (timed) timer.begin()
    nearFade?.update(scene, controls.walking ? camera.position : null)
    // 바다의 반사가 그림자를 잠시 멈췄다 되돌리므로 그 뒤에 정한다
    csm?.schedule(camera)
    pipeline.render()
    if (debug.opened) backing?.drawn(look.time)
    if (misfit) mask.take()
    else mask.drawn()
    if (frames % 90 === 60 && !params.has('keepcpu')) releaseUploaded(renderer, scene)
    if (timed) void timer.end().then((t) => t && gpu.push(t.delta) > 120 && gpu.shift())
    debug.cpu = debug.cpu * 0.95 + (performance.now() - cpu0) * 0.05
    frames++
    const busy = streamer.busy > 0 || starting || features.some((f) => f.busy?.())
    calm = busy ? 0 : calm + 1
    debug.frames = frames
    debug.ready = calm > 40
    debug.frameMs = elapsed
    debug.info = {
      ...streamer.stats(),
      triangles: renderer.info.render.triangles,
      draws: renderer.info.render.drawCalls,
      dt,
      cpu: Number(debug.cpu.toFixed(2)),
      gpu: debug.gpu(),
    }
    if (!ui) return
    opening?.(elapsed, now)
    root.classList.toggle('warping', director.warping)
    if (live) {
      if (debug.opened && director.mode !== 'travel') live.tell(here(), now)
      peers.update(live.peers, camera, dt)
    }
    ui.frame(camera, now)
    const seen = sight.count()
    ui.filling(seen.total - seen.done + streamer.busy + (ready.total - ready.done) + features.filter((f) => f.busy?.()).length, now)
    if (director.touring && director.player) {
      const p = director.player
      ui.touring({ playing: p.state === 'playing', part: p.part, progress: p.time / p.path.duration })
    }
    govern(elapsed, now, busy)
    stats.count++
    if (now - stats.since > 500) {
      const s = streamer.stats()
      ui.stats({ fps: Math.round((stats.count * 1000) / (now - stats.since)), ms: (now - stats.since) / stats.count, a: s.a, c: s.c })
      stats.since = now
      stats.count = 0
    }
  }

  const updateLight = (dt: number, now: number) => {
    const p = director.player
    if (director.mode === 'tour' && p) light.tour(p.path.poseAt(p.time).ev, now)
    else if (director.mode === 'free' && controls.speed > 0.3) light.follow(camera, controls.yaw, now)
    const e = camera.position
    light.update(dt, now, e, director.progress > 0.62 && (director.mode !== 'travel' || e.y - groundAt(e.x, e.z) < 35))
  }

  /** 자료를 받는 동안의 멈춤은 화질 탓이 아니므로 재지 않는다. 투어는 늘 받고 있어 예외로 둔다. */
  function govern(ms: number, now: number, busy: boolean) {
    if (pinned || mode !== 'auto' || !debug.opened) return
    if (ms > 250 || director.mode === 'travel' || (busy && director.mode !== 'tour')) {
      governor.rest(now, 700)
      pacer.rest()
    } else if (governor.sample(ms, now)) {
      applyLevel()
      pacer.rest()
    }
  }

  // 가려진 탭에서는 그리지 않는다. 다시 보일 때 그동안의 시간이 한꺼번에 흐르지 않게 시계를 맞춘다
  let lost = false
  const run = () => {
    last = stats.since = performance.now()
    stats.count = 0
    governor.rest(last)
    pacer.rest()
    void renderer.setAnimationLoop(document.hidden || lost ? null : frame)
  }
  if (!frozen) document.addEventListener('visibilitychange', run)
  run()

  // three는 reason이 'destroyed'인 손실을 알려 주지 않는데, iOS는 메모리가 모자랄 때 그 값을 준다. 장치를 직접 듣는다
  const gpuDevice = (renderer.backend as unknown as { device?: GPUDevice }).device
  const onLost = (detail: string) => {
    lost = true
    run()
    console.error('그래픽 장치를 잃음', detail)
    // 같은 단계로 다시 열면 같은 자리에서 다시 죽는다. 주소로 고른 단계는 시험이라 적지 않는다
    if (forced === null) saveTierCap(lowerTier(tier), probe.gpu)
    ui?.fatal('lost', detail, () => {
      saveResume(director.pose(), light.time)
      location.reload()
    })
  }
  if (webgpu) void gpuDevice?.lost.then((i) => onLost(i.message || i.reason))
  else canvas.addEventListener('webglcontextlost', () => onLost('webglcontextlost'))

  /** 보이는 타일과 기능이 다 켜지고 화면이 고르게 돌 때 안개를 걷는다. */
  function openWhenReady() {
    let steady = 0
    let tilesAt = 0
    return (ms: number, now: number) => {
      if (debug.opened) return
      sight.look(camera)
      const t = sight.count()
      if (t.done < t.total) {
        progress.show('tiles', t.done, t.total)
        return
      }
      tilesAt ||= now
      progress.show('details', ready.done, ready.total)
      const waiting = ready.done < ready.total || features.some((f) => f.busy?.())
      steady = ms < 90 ? steady + 1 : 0
      // 기능 하나가 오래 걸려도 도시는 이미 볼 수 있다. 9초 넘게 붙잡지 않는다
      if ((waiting && now - tilesAt < 9000) || (steady < 8 && now - tilesAt < 14000)) return
      debug.opened = true
      ui!.open()
      streamer.settle()
      openLoads()
      // 조작 안내와 WebGL2 안내는 알림 칸 하나를 함께 쓴다. 조작 안내가 사라진 뒤에 띄운다
      const hello = !resume && firstVisit()
      if (hello) setTimeout(() => ui!.hello(), 3200)
      if (!webgpu) setTimeout(() => ui!.webglNotice(), hello ? 8200 : 1200)
      if (resume) return
      // 받은 링크로 열었으면 첫 화면에서 그 자리로 내려간다
      const shared = parsePlace(location.search)
      if (shared) {
        warp(shared)
        return
      }
      firstCaption = window.setTimeout(() => ui!.place(first.id), 1400)
      if (params.has('view') || reduced) return
      const to = viewPose(first)
      const f = new Vector3(-Math.sin(to.yaw), 0, -Math.cos(to.yaw))
      director.apply({
        ...to,
        position: to.position
          .clone()
          .addScaledVector(f, -170)
          .setY(to.position.y + 24),
      })
      director.moveTo(to, undefined, { seconds: 5, direct: true })
    }
  }

  function bindUi() {
    const u = ui!
    let tour: TourPath | null = null
    const loadTour = async () => {
      tour ??= new TourPath(await loadJson<TourData>('tour.json'))
      u.tourParts(tour.parts)
      return tour
    }
    const move = (p: Pose, to: Parameters<SceneLight['travelTo']>[0], done?: () => void, opt?: Parameters<CameraDirector['moveTo']>[2]) => {
      clearTimeout(firstCaption)
      if (director.touring) director.endTour()
      if (controls.walking) u.walking(false, true)
      director.moveTo(p, done, opt)
      light.travelTo(to, director.flying)
    }
    const setMode = (m: QualityMode) => {
      mode = m
      saveQuality(m)
      governor.locked = false
      governor.level = m === 'auto' ? spec.start : levelOf(m, levels.length)
      governor.rest(performance.now())
      applyLevel()
    }
    const handlers: Parameters<Ui['bind']>[0] = {
      go(id) {
        const v = views.find((x) => x.id === id)
        if (!v) return
        u.place(null)
        move(viewPose(v), v, () => u.place(id))
      },
      flyOver(x, z) {
        const p = ground.over(x, z, director.pose().yaw)
        u.place(null)
        move(p, light.near(p.position.x, p.position.y, p.position.z, p.yaw), undefined, { focus: new Vector3(x, groundAt(x, z), z) })
      },
      time(k) {
        light.setTime(k)
      },
      async walk() {
        if (controls.walking) {
          controls.walking = false
          u.walking(false)
          return
        }
        const to = await ground.landing()
        if (!to) return u.noWalk()
        const at = to.position
        const yaw = to.yaw ?? director.pose().yaw
        const now = director.pose()
        const start = () => {
          controls.walking = true
          u.walking(true)
        }
        if (at.distanceTo(now.position) < 6) {
          director.release()
          // 낮게 떠 있다가 바로 내려선다. 발밑이 벽 속이었으면 가까운 빈자리로 옮겨 선다
          camera.position.x = at.x
          camera.position.z = at.z
          start()
        } else move({ position: at, yaw, pitch: -0.03, roll: 0, hfov: 64 }, light.near(at.x, at.y, at.z, yaw), start)
      },
      quality: setMode,
      stick: (right, forward) => controls.setStick(right, forward),
      lift: (v) => controls.setLift(v),
      tour: {
        async toggle() {
          if (director.touring) {
            director.toggleTour()
            return
          }
          clearTimeout(firstCaption)
          const path = await loadTour()
          u.place(null)
          if (controls.walking) u.walking(false, true)
          director.startTour(path, 0)
        },
        stop: () => director.endTour(),
        async skip(part) {
          const path = await loadTour()
          director.startTour(path, path.parts[part].start)
        },
      },
    }
    director.events = {
      tour: () => !director.touring && u.touring(null),
      waiting: (on) => u.arriving(on),
      part: (name) => u.tourCaption(name),
    }
    controls.onDoubleTap = (x, y) => {
      void ground.toward(x, y, director.pose().hfov).then((r) => {
        if (!r) return
        const { position, yaw } = r.pose
        const walking = controls.walking && r.ground
        director.moveTo(r.pose, () => (controls.walking = walking), { focus: r.focus, direct: true })
        if (!walking) u.walking(false, true)
        light.travelTo(light.near(position.x, position.y, position.z, yaw))
      })
    }
    window.addEventListener('keydown', (e) => {
      if (!debug.opened || e.metaKey || e.ctrlKey || e.altKey || e.repeat) return
      if (u.key(e)) e.preventDefault()
    })
    u.bind(handlers)
    u.controls(controls.prefs, CONTROL_DEFAULTS, CONTROL_RANGES, (v) => saveControls((controls.prefs = v)))
    controls.onLook = (on) => u.looking(on)
    u.together(createTogether(live, here, warp))
    // 거리가 아직 없는 구역의 눈높이 화각은 빈 상자만 보이므로 목록에 올리지 않는다
    u.places(
      views.filter((v) => !v.zone || v.pos[1] > 100 || zones.some((z) => z.name === v.zone)),
      groundAt,
    )
    u.timeIs(light.time)
    showQuality()
  }
}

/** 단계마다 실제로 남은 요청 수를 세어 보인다. 요청은 한꺼번에 줄을 서므로 가장 많았을 때가 모두의 수다. */
const trackLoads = (ui: Ui | null) => {
  let step: LoadStep = 'light'
  let most = 0
  let timer = 0
  const tick = () => {
    const left = pendingLoads()
    most = Math.max(most, left)
    ui?.loading({ step, done: most - left, total: most })
  }
  const start = (s: LoadStep) => {
    step = s
    most = 0
    clearInterval(timer)
    if (ui) timer = window.setInterval(tick, 60)
  }
  return {
    start,
    show(s: LoadStep, done: number, total: number) {
      clearInterval(timer)
      ui?.loading({ step: s, done, total })
    },
  }
}
