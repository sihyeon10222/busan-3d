import type { WebGPURenderer } from 'three/webgpu'

/** 마지막으로 쓴 뒤 이만큼(ms) 지나면 놓는다. 재질 하나는 화면, 그림자, 반사의 파이프라인을 몇 프레임에 나눠 만든다 */
const IDLE = 8000

interface Stage {
  code: string
  stage: string
  name: string
}
interface Backend {
  isWebGPUBackend?: boolean
  device: { createShaderModule(d: { code: string; label: string }): unknown }
  get(o: object): { module?: { readonly module: unknown; entryPoint: string } }
  createProgram(p: Stage): void
}

/**
 * 파이프라인을 다 만든 셰이더 모듈을 놓는다. three r188은 모듈을 끝까지 쥐는데, 크롬의 GPU 프로세스가 모듈마다 풀어 놓은 셰이더를 함께 쥐어
 * 휴대폰 단계에서도 80MB쯤이 남는다(WGSL 140만 자). 같은 셰이더로 파이프라인을 또 만들 때는 글에서 다시 만든다.
 * three 판을 올리면 WebGPUBackend.createProgram과 WebGPUPipelineUtils가 module을 읽는 자리를 확인한다.
 */
export const releaseModules = (renderer: WebGPURenderer, idle = IDLE) => {
  const backend = renderer.backend as unknown as Backend
  if (!backend.isWebGPUBackend) return
  backend.createProgram = (p) => {
    const make = () => backend.device.createShaderModule({ code: p.code, label: p.stage + (p.name ? `_${p.name}` : '') })
    let held: unknown = make()
    let timer: ReturnType<typeof setTimeout> | undefined
    const rest = () => {
      clearTimeout(timer)
      timer = setTimeout(() => (held = null), idle)
    }
    rest()
    backend.get(p).module = {
      get module() {
        rest()
        return (held ??= make())
      },
      entryPoint: 'main',
    }
  }
}
