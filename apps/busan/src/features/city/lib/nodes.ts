/** shared/tsl/tsl.ts에 없는 TSL 함수. 같은 까닭(타입 추론이 깨짐)으로 느슨한 타입을 쓴다. */
import * as TSL from 'three/tsl'
import type { N } from '../../../shared/tsl/tsl'

export const { Discard, Loop, property, textureLoad, textureSize } = TSL as unknown as Record<string, N>
