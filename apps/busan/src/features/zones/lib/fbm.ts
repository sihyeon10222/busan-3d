import type { N } from '../../../shared/tsl/tsl'
import { noise } from './surfaces'

/**
 * 원본 재질의 노이즈와 같은 퍼짐으로 읽은 세계 노이즈. 도시의 노이즈 그림은 표준편차가 0.16인데 Blender의 여러 겹 노이즈는
 * 0.07 안팎이라, 원본의 문턱값을 그대로 쓰면 드문드문해야 할 녹물과 얼룩이 절반을 덮는다.
 */
export const fbm = (ch: 'x' | 'y' | 'z' | 'w', p: N, scale: number): N => noise(ch, p, scale).sub(0.5).mul(0.46).add(0.5)
