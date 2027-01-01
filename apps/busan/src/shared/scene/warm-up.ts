import {
  Box3,
  CompressedArrayTexture,
  DataArrayTexture,
  RedFormat,
  Vector3,
  type BufferAttribute,
  type Camera,
  type Material,
  type Mesh,
  type Object3D,
  type Texture,
  type WebGPURenderer,
} from 'three/webgpu'
import { nextFrame } from '../lib/pace'

/** 그림자 단계는 두 프레임에 한 번씩 돌아가며 그려지고 물의 반사도 한 프레임씩 쉰다. 모두 한 번은 지나갈 만큼 그린다 */
const HOLD = 3
/** 삼각형을 이루지 못해 아무것도 칠하지 않는 정점 수. 0으로 두면 크롬이 쓸데없는 그리기라고 콘솔에 적는다 */
const UNSEEN = 1
/** 한 프레임에 쓰려는 시간(ms). 앞 프레임의 길이를 보고 이 안에서 늘리고 줄인다 */
const SHARE = { least: 4, first: 9, most: 20 }
/** 1MB를 올리는 시간(ms). 부르는 쪽은 금방 돌아오지만 GPU 쪽 줄이 밀려 다음 프레임들이 그만큼 늦는다 */
const UPLOAD = 2
/** 화면이 아직 열리지 않아 멈칫해도 되는 때의 몫 */
const HURRY = 150

interface Item {
  mesh: Mesh
  /** 어림한 시간(ms) */
  cost: number
  visible: boolean
  culled: boolean
  count: number
  /** 부를 때 켜 둔 층. 물의 반사(sea)가 그리는 도중에 층을 다시 고르므로 프레임마다 되돌린다 */
  layers: number
  /** 앞으로 더 그릴 프레임 수. 아직 차례가 오지 않았으면 HOLD */
  left: number
  job: Job
}

interface Job {
  items: Item[]
  waiting: number
  hurry: boolean
  /** 아직 조립 중인 그리기 파이프라인 */
  pipelines: Promise<void>[]
  done: (reveal: () => void) => void
}

/** 차례를 기다리거나 준비 중인 메시 */
const warming = new Map<Object3D, Job>()
const queue: Item[] = []
let drawing: Item[] = []
let running = false
let share = SHARE.first

/** 셰이더를 이미 조립한 (재질, 정점 형식). 처음 만나는 것은 한 프레임을 혼자 쓴다 */
const known = new WeakMap<Material, Set<string>>()
const sent = new WeakSet<object>()

const costOf = (m: Mesh) => {
  const { attributes, index } = m.geometry
  let bytes = 0
  let layout = ''
  for (const [name, a] of Object.entries({ ...attributes, index })) {
    if (!a) continue
    layout += `${name}${a.itemSize}${a.array.constructor.name}`
    if (sent.has(a)) continue
    sent.add(a)
    bytes += a.array.byteLength
  }
  const material = m.material as Material
  const layouts = known.get(material) ?? known.set(material, new Set()).get(material)!
  const fresh = !layouts.has(layout)
  layouts.add(layout)
  return 0.5 + (m.castShadow ? 0.9 : 0) + (bytes / 1e6) * UPLOAD + (fresh ? 25 : 0)
}

/** three의 정점 버퍼 장부. 물체를 처음 그릴 때 하는 일(createBuffer와 복사)을 앞당겨 부른다 */
interface Buffers {
  update(a: BufferAttribute, type: number): void
}
const VERTEX = 1
const INDEX = 2
let buffers: Buffers | null = null
/** 이보다 큰 버퍼만 앞당긴다(바이트). 작은 것은 그리면서 올려도 된다 */
const LARGE = 5e5
/** 한 프레임에 앞당겨 올리는 크기(바이트) */
const AHEAD = 5e6
let turn = Promise.resolve()

/**
 * 큰 정점 버퍼를 그리기 전에 한 프레임에 하나둘씩 올려 둔다. 자세한 타일 하나의 외벽이 20MB라, 그리는 프레임에 맡기면 그 한 장이 0.3초를 넘긴다.
 * 여러 묶음이 함께 불러도 차례로 올린다.
 */
const sendLarge = (meshes: Mesh[]) =>
  (turn = turn.then(async () => {
    const had = new Set<BufferAttribute>()
    let owed = 0
    for (const m of meshes)
      for (const a of [...Object.values(m.geometry.attributes), m.geometry.index] as (BufferAttribute | null)[]) {
        if (!buffers || !a?.isBufferAttribute || had.has(a) || a.array.byteLength < LARGE) continue
        had.add(a)
        if (owed && owed + a.array.byteLength > AHEAD) {
          await nextFrame()
          owed = 0
        }
        owed += a.array.byteLength
        buffers.update(a, a === m.geometry.index ? INDEX : VERTEX)
      }
    if (owed) await nextFrame()
  }))

const run = async () => {
  running = true
  let last = await nextFrame()
  while (queue.length || drawing.length) {
    for (const it of drawing) {
      if (--it.left > 0) continue
      it.mesh.visible = false
      if (--it.job.waiting === 0) void Promise.all(it.job.pipelines).then(() => finish(it.job))
    }
    drawing = drawing.filter((it) => it.left > 0)
    let used = 0
    while (queue.length) {
      const it = queue[0]
      if (used && used + it.cost > (it.job.hurry ? HURRY : share)) break
      used += it.cost
      queue.shift()
      it.mesh.visible = true
      drawing.push(it)
    }
    for (const it of drawing) it.mesh.layers.mask = it.layers
    const now = await nextFrame()
    if (now - last > 40) share = Math.max(SHARE.least, share * 0.75)
    else if (now - last < 26) share = Math.min(SHARE.most, share * 1.1)
    last = now
  }
  running = false
}

const finish = (job: Job) => {
  for (const { mesh } of job.items) warming.delete(mesh)
  job.done(() => {
    for (const { mesh, visible, culled, count } of job.items) {
      mesh.visible = visible
      mesh.frustumCulled = culled
      mesh.geometry.drawRange.count = count
    }
  })
}

/** 그리기 기록 하나(three의 RenderObject)에서 쓰는 것 */
interface Drawn {
  object: Object3D
  scene: Object3D
  camera: Camera
}

interface PipelineMaker {
  isWebGPUBackend?: boolean
  createRenderPipeline(o: Drawn, promises: Promise<void>[] | null): void
}

const patched = new WeakSet<object>()

/**
 * 준비 중인 물체의 파이프라인은 뒤에서 만들게 한다. 보통의 그리기는 만들면서 바로 쓰는데, 큰 셰이더 하나를 조립하는 0.4초 동안 화면이 통째로 선다.
 * three의 그리기 길은 만드는 중인 파이프라인의 물체를 건너뛰므로(Pipelines.isReady), compileAsync가 넘기는 것과 같은 목록만 넘겨주면 된다.
 * main을 주면 그 장면을 다른 카메라로 그리는 그림자와 물의 반사도 늘 뒤에서 만든다. 잠깐 비어도 눈에 띄지 않고 매 프레임 다시 그린다.
 * 앱에서 한 번만 부른다.
 */
export const compileBehind = (renderer: WebGPURenderer, main?: { scene: Object3D; camera: Camera }) => {
  buffers = (renderer as unknown as { _attributes: Buffers | null })._attributes
  const backend = renderer.backend as unknown as PipelineMaker
  if (!backend.isWebGPUBackend || patched.has(backend)) return
  patched.add(backend)
  const make = backend.createRenderPipeline.bind(backend)
  const aside = (o: Drawn) => !!main && o.scene === main.scene && o.camera !== main.camera
  backend.createRenderPipeline = (o, promises) => make(o, promises ?? warming.get(o.object)?.pipelines ?? (aside(o) ? [] : null))
}

/**
 * root 아래의 메시를 보이지 않게 미리 그려, 켜는 프레임에 할 일(셰이더 조립, 균일값 버퍼, 정점 올리기)을 없앤다.
 * three r188은 (물체, 재질, 그리는 곳)마다 처음 그릴 때 그리기 기록을 만든다. renderer.compileAsync로는 화면 합성 안쪽 패스의 기록이 만들어지지 않으므로,
 * 제자리에 둔 채 그릴 정점 수만 줄여 진짜 프레임에서 여러 번에 나눠 그린다. 그림자와 물의 반사까지 같은 기록을 쓴다.
 * root는 장면에 붙어 있고 보이는 상태여야 한다. 모두 준비되면 본디 상태로 되돌리는 함수를 준다. 부르는 그 프레임에 나타난다.
 */
export const warmUp = (root: Object3D | Mesh[], hurry = false) =>
  new Promise<() => void>((done) => {
    const job: Job = { items: [], waiting: 0, hurry, pipelines: [], done }
    const add = (o: Object3D) => {
      const mesh = o as Mesh
      if (!mesh.isMesh) return
      const range = mesh.geometry.drawRange
      job.items.push({
        mesh,
        cost: costOf(mesh),
        visible: mesh.visible,
        culled: mesh.frustumCulled,
        count: range.count,
        layers: mesh.layers.mask,
        left: HOLD,
        job,
      })
      mesh.visible = false
      mesh.frustumCulled = false
      range.count = UNSEEN
      warming.set(mesh, job)
    }
    if (Array.isArray(root)) root.forEach(add)
    else root.traverse(add)
    job.waiting = job.items.length
    if (!job.waiting) return finish(job)
    const start = () => {
      queue.push(...job.items)
      if (!running) void run()
    }
    if (hurry || !buffers) start()
    else void sendLarge(job.items.map((it) => it.mesh)).then(start)
  })

/** 한 프레임에 올리는 그림의 크기(바이트) */
const RATE = 4e6
/** 층이 이보다 많은 흑백 그림은 밉을 여기서 만든다(uploadStack) */
const LAYERS = 100

/**
 * 그림을 여러 프레임에 나눠 GPU에 올린다. 2048² 간판 그림 열한 장을 한꺼번에 올리면 화면이 0.5초 멈춘다.
 * 배열 그림은 몇 층씩 올리고, 올린 크기만큼 프레임을 쉰다.
 */
export const uploadTextures = async (renderer: WebGPURenderer, list: Iterable<Texture>, hurry = false) => {
  const webgpu = (renderer.backend as unknown as PipelineMaker).isWebGPUBackend
  let owed = 0
  const settle = async (bytes: number) => {
    owed += bytes
    for (const rate = hurry ? RATE * 20 : RATE; owed >= rate; owed -= rate) await nextFrame()
  }
  for (const t of list) {
    if (t instanceof CompressedArrayTexture) {
      await uploadLayers(
        renderer,
        t,
        t.image.depth,
        (t.mipmaps as { data: ArrayBufferView | null }[]).reduce((n, m) => n + (m.data?.byteLength ?? 0), 0),
        settle,
      )
      continue
    }
    const image = t.image as { data: ArrayBufferView | null; depth?: number } | null
    if (!image?.data) continue
    const bytes = image.data.byteLength
    const layers = t instanceof DataArrayTexture ? t.image.depth : 1
    if (webgpu && t instanceof DataArrayTexture && layers > LAYERS && t.format === RedFormat && t.generateMipmaps) {
      await uploadStack(renderer, t)
      continue
    }
    if (!(t instanceof DataArrayTexture) || bytes <= RATE) {
      renderer.initTexture(t)
      await settle(bytes)
      continue
    }
    await uploadLayers(renderer, t, layers, bytes, settle)
  }
}

/** 배열 그림을 몇 층씩 올린다. bytes는 모든 층의 크기다. */
const uploadLayers = async (
  renderer: WebGPURenderer,
  t: DataArrayTexture | CompressedArrayTexture,
  layers: number,
  bytes: number,
  settle: (bytes: number) => Promise<void>,
) => {
  if (!bytes) return
  const step = Math.max(1, Math.floor((RATE * layers) / bytes))
  // dropPixels가 걸린 그림은 한 번 올리면 사본을 버린다. 마지막 층까지 올린 뒤에 버리게 미룬다
  const after = t.onUpdate
  t.onUpdate = null
  for (let k = 0; k < layers; k += step) {
    const end = Math.min(layers, k + step)
    for (let i = k; i < end; i++) t.addLayerUpdate(i)
    t.needsUpdate = true
    if (end === layers) t.onUpdate = after
    renderer.initTexture(t)
    await settle((bytes / layers) * (end - k))
  }
}

/** 한 바이트짜리 그림 n장(한 변 size)을 가로세로 절반으로 줄인다. 네 화소의 평균이라 GPU가 만드는 밉과 같다. */
export const halve = (from: Uint8Array, size: number, n: number) => {
  const half = size >> 1
  const out = new Uint8Array(half * half * n)
  let o = 0
  for (let k = 0; k < n; k++)
    for (let y = 0; y < half; y++) {
      let i = k * size * size + y * 2 * size
      for (let x = 0; x < half; x++, i += 2) out[o++] = (from[i] + from[i + 1] + from[i + size] + from[i + size + 1] + 2) >> 2
    }
  return out
}

/**
 * 작은 그림 수백 장을 쌓은 배열을 올린다(먼 창의 창틀 64² 875장).
 * three는 층과 밉마다 그리기 묶음을 하나씩 만들어 이 한 장에 5천 개, 0.3초가 든다. 밉을 여기서 만들어 층 전체를 한 번에 옮긴다.
 */
const uploadStack = async (renderer: WebGPURenderer, t: DataArrayTexture) => {
  let data = t.image.data as Uint8Array
  let size = t.image.width
  const n = t.image.depth
  const auto = t as unknown as { mipmapsAutoUpdate: boolean }
  auto.mipmapsAutoUpdate = false
  renderer.initTexture(t)
  for (let level = 1; size > 1; level++) {
    await nextFrame()
    data = halve(data, size, n)
    size >>= 1
    const small = new DataArrayTexture(data as Uint8Array<ArrayBuffer>, size, size, n)
    small.format = t.format
    small.unpackAlignment = 1
    small.needsUpdate = true
    renderer.initTexture(small)
    renderer.copyTextureToTexture(small, t, new Box3(new Vector3(), new Vector3(size, size, n)), null, 0, level)
    small.dispose()
  }
  auto.mipmapsAutoUpdate = true
}
