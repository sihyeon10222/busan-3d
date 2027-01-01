import type { WebGPURenderer } from 'three/webgpu'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { releaseModules } from './shader-modules'

const program = { code: 'fn main() {}', stage: 'vertex', name: 'road' }
const fake = (webgpu = true) => {
  const kept = new Map<object, { module?: { module: unknown } }>()
  const made: { code: string; label: string }[] = []
  const backend = {
    isWebGPUBackend: webgpu,
    device: { createShaderModule: (d: { code: string; label: string }) => made[made.push(d) - 1] },
    get: (o: object) => kept.get(o) ?? kept.set(o, {}).get(o)!,
    createProgram: vi.fn(),
  }
  return { backend, made, renderer: { backend } as unknown as WebGPURenderer }
}

describe('셰이더 모듈 놓기', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())

  it('쓰는 동안에는 하나를 쥐고, 쉰 뒤에 다시 쓰면 같은 글로 새로 만든다', () => {
    const f = fake()
    releaseModules(f.renderer, 1000)
    f.backend.createProgram(program)
    const held = f.backend.get(program).module!
    const first = held.module
    vi.advanceTimersByTime(900)
    expect(held.module).toBe(first)
    vi.advanceTimersByTime(1100)
    expect(held.module).not.toBe(first)
    expect(f.made.map((d) => [d.code, d.label])).toEqual([
      ['fn main() {}', 'vertex_road'],
      ['fn main() {}', 'vertex_road'],
    ])
  })

  it('WebGL2에서는 아무것도 바꾸지 않는다', () => {
    const f = fake(false)
    const before = f.backend.createProgram
    releaseModules(f.renderer)
    expect(f.backend.createProgram).toBe(before)
  })
})
