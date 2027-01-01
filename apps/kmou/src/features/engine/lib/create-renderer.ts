import { ClusteredLighting } from 'three/addons/lighting/ClusteredLighting.js'
import { NoToneMapping, WebGPURenderer } from 'three/webgpu'

/** WebGPU 장치를 실제로 얻을 수 있는지. navigator.gpu가 있어도 어댑터를 못 받는 기기(막힌 드라이버, 일부 가상 환경)가 있다. */
export const probeWebGPU = async () => !!(await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' }).catch(() => null))

/** manyLights: 실내등처럼 점광이 많을 때 화면을 칸으로 나눠 칸마다 닿는 등만 계산한다(Forward+). */
export const createRenderer = async (canvas: HTMLCanvasElement, opt: { forceWebGL?: boolean; manyLights?: boolean } = {}) => {
  const adapter = opt.forceWebGL ? null : await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' })
  const requiredLimits = adapter
    ? {
        maxTextureArrayLayers: Math.min(2048, adapter.limits.maxTextureArrayLayers),
        maxBufferSize: adapter.limits.maxBufferSize,
        maxStorageBufferBindingSize: adapter.limits.maxStorageBufferBindingSize,
        maxSampledTexturesPerShaderStage: Math.min(24, adapter.limits.maxSampledTexturesPerShaderStage),
      }
    : undefined
  const renderer = new WebGPURenderer({
    canvas,
    antialias: false,
    reversedDepthBuffer: true,
    powerPreference: 'high-performance',
    requiredLimits,
    forceWebGL: opt.forceWebGL,
  } as never)
  renderer.toneMapping = NoToneMapping
  if (opt.manyLights) (renderer as unknown as { lighting: unknown }).lighting = new ClusteredLighting(256, 32, 24, 32)
  renderer.shadowMap.enabled = true
  await renderer.init()
  return renderer
}

export const isWebGPU = (r: WebGPURenderer) => (r.backend as unknown as { isWebGPUBackend?: boolean }).isWebGPUBackend === true
