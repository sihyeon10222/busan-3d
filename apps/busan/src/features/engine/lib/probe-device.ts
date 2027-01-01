import { Loop } from 'three/tsl'
import type { BlockFormat } from '../../../shared/lib/block-encode'
import { NodeMaterial, QuadMesh, RenderTarget, type WebGPURenderer } from 'three/webgpu'
import { Fn, float, screenCoordinate, sin, vec4, type N } from '../../../shared/tsl/tsl'

/** 기기 단계를 정하는 데 쓰는 값. 모으기만 하고 판단은 app/device-tier.ts가 한다. */
export interface DeviceProbe {
  webgpu: boolean
  /** 소프트웨어로 그리는 장치 */
  software: boolean
  /** 장치가 알려 준 이름. 기록과, 저장해 둔 단계가 같은 기기의 것인지 가리는 데 쓴다 */
  gpu: string
  /** 배열 그림의 층 수와 그림 한 변의 한도 */
  arrayLayers: number
  textureSize: number
  /** 색 그림에 쓸 블록 압축. 둘 다 읽는 장치에서는 화질이 조금 나은 bc1을 쓴다 */
  blocks: BlockFormat | null
  /** 뒤집힌 깊이를 쓸 수 있는지(WebGL2는 EXT_clip_control이 있어야 한다) */
  clipControl: boolean
  /** 손가락이 주된 입력인지 */
  touch: boolean
  /** 화면의 짧은 변(CSS px) */
  shortSide: number
  /** 램(GB). Chrome 계열만 알려 준다 */
  memory: number | null
  cores: number
  /** 짧은 실측에서 잰 한 장의 시간(ms). 재지 않았으면 null */
  benchMs: number | null
}

type Backend = { isWebGPUBackend?: boolean; device?: GPUDevice; gl?: WebGL2RenderingContext }

const pickBlocks = (bc: boolean, etc: boolean): BlockFormat | null => {
  // 이 맥은 둘 다 읽는다. 휴대폰이 쓰는 쪽을 보려면 주소에 blocks=etc2(없애려면 blocks=none)
  const want = new URLSearchParams(location.search).get('blocks')
  if (want === 'none') return null
  return bc && want !== 'etc2' ? 'bc1' : etc ? 'etc2' : null
}

const SOFTWARE = /swiftshader|llvmpipe|software|basic render/i

/** 시험용: 주소에 maxtex=4096을 주면 그림 한 변의 한도가 그런 기기인 척한다 */
const textureLimit = (real: number) => Math.min(real, Number(new URLSearchParams(location.search).get('maxtex') ?? Infinity) || Infinity)

/** 렌더러를 만든 뒤 부른다. adapter는 WebGPU로 열렸을 때의 것. */
export const probeDevice = (renderer: WebGPURenderer, adapter: GPUAdapter | null): DeviceProbe => {
  const backend = renderer.backend as unknown as Backend
  const screenSide = Math.min(screen.width, screen.height)
  const base = {
    touch: navigator.maxTouchPoints > 0 && matchMedia('(pointer: coarse)').matches,
    // 창을 줄인 데스크톱을 휴대폰으로 보지 않게 창이 아니라 화면을 잰다
    shortSide: screenSide > 0 ? screenSide : Math.min(innerWidth, innerHeight),
    memory: (navigator as { deviceMemory?: number }).deviceMemory ?? null,
    cores: navigator.hardwareConcurrency || 4,
    benchMs: null,
  }
  if (backend.isWebGPUBackend && backend.device) {
    const info = (adapter?.info ?? {}) as Partial<GPUAdapterInfo> & { isFallbackAdapter?: boolean }
    const gpu = [info.vendor, info.architecture, info.device, info.description].filter(Boolean).join(' ')
    return {
      ...base,
      webgpu: true,
      software: info.isFallbackAdapter === true || (adapter as { isFallbackAdapter?: boolean } | null)?.isFallbackAdapter === true || SOFTWARE.test(gpu),
      gpu: gpu || 'webgpu',
      arrayLayers: backend.device.limits.maxTextureArrayLayers,
      textureSize: textureLimit(backend.device.limits.maxTextureDimension2D),
      blocks: pickBlocks(backend.device.features.has('texture-compression-bc'), backend.device.features.has('texture-compression-etc2')),
      clipControl: true,
    }
  }
  const gl = backend.gl
  const ext = gl?.getExtension('WEBGL_debug_renderer_info')
  const gpu = String((gl && ext && gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) || 'webgl2')
  return {
    ...base,
    webgpu: false,
    software: SOFTWARE.test(gpu),
    gpu,
    arrayLayers: gl ? (gl.getParameter(gl.MAX_ARRAY_TEXTURE_LAYERS) as number) : 256,
    textureSize: textureLimit(gl ? (gl.getParameter(gl.MAX_TEXTURE_SIZE) as number) : 4096),
    blocks: pickBlocks(
      !!gl?.getExtension('WEBGL_compressed_texture_s3tc') && !!gl.getExtension('WEBGL_compressed_texture_s3tc_srgb'),
      !!gl?.getExtension('WEBGL_compressed_texture_etc'),
    ),
    clipControl: !!gl?.getExtension('EXT_clip_control'),
  }
}

/** 실측에 쓰는 그림판의 한 변과 한 번에 그리는 장 수, 되풀이하는 횟수 */
const BENCH = { size: 1024, frames: 6, rounds: 3, loops: 160 }

/**
 * 화소 셈이 무거운 네모를 화면 밖 그림판에 몇 장 그려 한 장의 GPU 시간(ms)을 잰다. 0.2초쯤 걸린다.
 * 그린 결과를 한 화소 읽어 올 때까지를 재므로 WebGPU와 WebGL2에서 같은 방식으로 돈다.
 * 다른 프로그램이 GPU를 쓰는 순간에는 길게 나오므로 여러 번 가운데 가장 짧은 것을 쓴다.
 */
export const measureGpu = async (renderer: WebGPURenderer): Promise<number | null> => {
  const target = new RenderTarget(BENCH.size, BENCH.size, { depthBuffer: false })
  const material = new NodeMaterial()
  material.fragmentNode = Fn(() => {
    const v: N = float(0).toVar()
    const p: N = screenCoordinate.xy.mul(0.013)
    Loop(BENCH.loops, ({ i }: { i: N }) => {
      v.addAssign(sin(p.x.add(float(i).mul(0.37)).add(v)).mul(sin(p.y.sub(float(i).mul(0.11)))))
    })
    return vec4(v.mul(0.01).fract(), 0, 0, 1)
  })()
  const quad = new QuadMesh(material)
  const before = renderer.getRenderTarget()
  const draw = async (n: number) => {
    renderer.setRenderTarget(target)
    for (let i = 0; i < n; i++) quad.render(renderer)
    renderer.setRenderTarget(before)
    await renderer.readRenderTargetPixelsAsync(target, 0, 0, 1, 1)
  }
  try {
    // 셰이더를 조립하는 시간은 재지 않는다
    await draw(1)
    let best = Infinity
    for (let r = 0; r < BENCH.rounds; r++) {
      const t0 = performance.now()
      await draw(BENCH.frames)
      best = Math.min(best, (performance.now() - t0) / BENCH.frames)
    }
    return best
  } catch (e) {
    console.warn('기기 실측을 하지 못함', e)
    return null
  } finally {
    renderer.setRenderTarget(before)
    target.dispose()
    material.dispose()
  }
}
