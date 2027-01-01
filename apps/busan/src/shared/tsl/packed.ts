import { attribute, vec4, uvec4, type N } from './tsl'

/**
 * u8·u16 정수 네 개짜리 정점 속성을 정수로 읽는다. 속성은 반드시 정규화(BufferAttribute의 셋째 인자 true)로 단다.
 * three r188은 WebGPU에서 정규화하지 않은 u8·u16 속성을 32비트로 넓혀 올린다. 외벽의 misc 하나가 정점당 8바이트가 아니라 16바이트를 쓴다.
 * 정규화한 값에 최댓값을 곱해 반올림하면 f32의 정밀도 안에서 원래 정수가 그대로 나온다(packed.test.ts).
 */
export const packedUint = (name: string, bits: 8 | 16): N => uvec4(vec4(attribute(name, 'vec4')).mul(PACKED[bits]).round())

export const PACKED = { 8: 255, 16: 65535 } as const
