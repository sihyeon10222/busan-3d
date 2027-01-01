import { NoToneMapping, WebGPURenderer } from 'three/webgpu'
import { probeDevice } from './probe-device'
import { releaseModules } from './shader-modules'

interface RendererOptions {
  forceWebGL?: boolean
  /** 다 쓴 셰이더 모듈을 놓지 않는다(three 본래대로). 견줄 때 쓴다 */
  keepModules?: boolean
}

const open = async (canvas: HTMLCanvasElement, opt: RendererOptions) => {
  const adapter = opt.forceWebGL ? null : await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' })
  const requiredLimits = adapter
    ? {
        maxTextureArrayLayers: Math.min(2048, adapter.limits.maxTextureArrayLayers),
        maxBufferSize: adapter.limits.maxBufferSize,
        maxStorageBufferBindingSize: adapter.limits.maxStorageBufferBindingSize,
        // WebGL2와 WebGPU 기본 한도가 16장이다. 더 열어 두면 이 장비에서만 통과하는 재질이 생긴다
        maxSampledTexturesPerShaderStage: Math.min(16, adapter.limits.maxSampledTexturesPerShaderStage),
      }
    : undefined
  const renderer = new WebGPURenderer({
    canvas,
    antialias: false,
    // 캔버스에는 화면 합성의 네모 한 장만 그린다. 장면의 깊이는 화면 합성의 그림판이 따로 갖는다
    depth: false,
    reversedDepthBuffer: true,
    powerPreference: 'high-performance',
    requiredLimits,
    forceWebGL: opt.forceWebGL,
  } as never)
  renderer.toneMapping = NoToneMapping
  renderer.shadowMap.enabled = true
  await renderer.init()
  if (!opt.keepModules) releaseModules(renderer)
  return { renderer, probe: probeDevice(renderer, adapter ?? null) }
}

/** 렌더러를 만든다. WebGPU가 있다고 해 놓고 장치를 내주지 않는 기기(차단 목록의 드라이버, 메모리 부족)는 WebGL2로 다시 연다. */
export const createRenderer = async (canvas: HTMLCanvasElement, opt: RendererOptions = {}) => {
  try {
    return await open(canvas, opt)
  } catch (e) {
    if (opt.forceWebGL) throw e
    console.warn('WebGPU로 열지 못해 WebGL2로 다시 엶', e)
    return open(canvas, { ...opt, forceWebGL: true })
  }
}

export const isWebGPU = (r: WebGPURenderer) => (r.backend as unknown as { isWebGPUBackend?: boolean }).isWebGPUBackend === true
