// 이 장비의 WebGPU 어댑터 한도와 WebGL2 한도·확장을 읽는다. 실행: node limits.mjs
import { launch, takeSlot, URL0 } from './lib.mjs'

const free = await takeSlot()
const b = await launch()
const p = await b.newPage()
// 앱을 띄우지 않고 같은 출처의 빈 문서에서 읽는다(secure context가 필요해 localhost 주소를 쓴다)
await p.goto(URL0 + 'icon.svg')
const out = await p.evaluate(async () => {
  const r = { gpu: null, gl: null, nav: {} }
  r.nav = {
    ua: navigator.userAgent,
    deviceMemory: navigator.deviceMemory,
    hardwareConcurrency: navigator.hardwareConcurrency,
    maxTouchPoints: navigator.maxTouchPoints,
    dpr: devicePixelRatio,
    coarse: matchMedia('(pointer: coarse)').matches,
    hover: matchMedia('(hover: hover)').matches,
  }
  if (navigator.gpu) {
    const a = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' })
    if (a) {
      const keys = [
        'maxTextureDimension2D',
        'maxTextureDimension3D',
        'maxTextureArrayLayers',
        'maxSampledTexturesPerShaderStage',
        'maxSamplersPerShaderStage',
        'maxBindGroups',
        'maxBindingsPerBindGroup',
        'maxUniformBuffersPerShaderStage',
        'maxUniformBufferBindingSize',
        'maxStorageBufferBindingSize',
        'maxBufferSize',
        'maxVertexBuffers',
        'maxVertexAttributes',
        'maxInterStageShaderVariables',
        'maxColorAttachments',
        'maxColorAttachmentBytesPerSample',
      ]
      r.gpu = {
        info: a.info ? { vendor: a.info.vendor, architecture: a.info.architecture, device: a.info.device, description: a.info.description } : null,
        limits: Object.fromEntries(keys.map((k) => [k, a.limits[k]])),
        features: [...a.features].sort(),
        fallback: a.info?.isFallbackAdapter,
      }
    }
  }
  const c = document.createElementNS('http://www.w3.org/1999/xhtml', 'canvas')
  const gl = c.getContext('webgl2')
  if (gl) {
    const g = (k) => gl.getParameter(gl[k])
    const dbg = gl.getExtension('WEBGL_debug_renderer_info')
    r.gl = {
      renderer: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : null,
      MAX_TEXTURE_SIZE: g('MAX_TEXTURE_SIZE'),
      MAX_3D_TEXTURE_SIZE: g('MAX_3D_TEXTURE_SIZE'),
      MAX_ARRAY_TEXTURE_LAYERS: g('MAX_ARRAY_TEXTURE_LAYERS'),
      MAX_TEXTURE_IMAGE_UNITS: g('MAX_TEXTURE_IMAGE_UNITS'),
      MAX_VERTEX_TEXTURE_IMAGE_UNITS: g('MAX_VERTEX_TEXTURE_IMAGE_UNITS'),
      MAX_COMBINED_TEXTURE_IMAGE_UNITS: g('MAX_COMBINED_TEXTURE_IMAGE_UNITS'),
      MAX_VERTEX_ATTRIBS: g('MAX_VERTEX_ATTRIBS'),
      MAX_VARYING_COMPONENTS: g('MAX_VARYING_COMPONENTS'),
      MAX_VERTEX_UNIFORM_BLOCKS: g('MAX_VERTEX_UNIFORM_BLOCKS'),
      MAX_FRAGMENT_UNIFORM_BLOCKS: g('MAX_FRAGMENT_UNIFORM_BLOCKS'),
      MAX_UNIFORM_BLOCK_SIZE: g('MAX_UNIFORM_BLOCK_SIZE'),
      MAX_DRAW_BUFFERS: g('MAX_DRAW_BUFFERS'),
      MAX_SAMPLES: g('MAX_SAMPLES'),
      MAX_RENDERBUFFER_SIZE: g('MAX_RENDERBUFFER_SIZE'),
      extensions: gl.getSupportedExtensions(),
    }
  }
  return r
})
console.log(JSON.stringify(out, null, 1))
await b.close()
free()
