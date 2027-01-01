import { attribute, uint, varying, type N } from '../../../shared/tsl/tsl'

/** scripts/web/zone_soup.py의 정점 약속과 같은 값. */
export const SPAN = 65535 * 0.0025
export const PAD = [31, 20, 31] as const
export const UV = { wall: 262.14, lane: 400, decal: 16 } as const
export const WALL = [
  'brick_red',
  'brick_brown',
  'tile_beige',
  'tile_gray',
  'white_tile',
  'stucco',
  'painted_cement',
  'painted_panel',
  'white_panel',
  'metal_panel',
  'metal_panel_striped',
  'metal_dark',
  'metal_bronze',
  'stone_gray',
  'stone_beige',
  'granite_dark',
  'concrete',
  'sandwich_panel',
  'corrugated',
  'stone_print_panel',
  'perforated_panel',
  'glass_frame',
] as const
/** 묶음마다 재질의 번호. scripts/web/zone_names.py의 목록과 차례가 같아야 한다(names.test.ts). 번호가 자료에 박혀 있어 끝에만 더한다. */
const numbered = <const T extends readonly string[]>(names: T) => Object.fromEntries(names.map((n, i) => [n, i])) as Record<T[number], number>
export const PLAIN = numbered([
  'paint',
  'acrylic',
  'emit',
  'tape',
  'conc',
  'inner',
  'wood',
  'fabric',
  'roof',
  'shutter',
  'spandrel',
  'cover',
  'soil',
  'quay',
  'spandrel2',
  'roof3',
  'cloth',
])
export const GLASS = numbered(['glass', 'glass_tint', 'glass_shop', 'glass2', 'glass_tint2', 'glass_clear'])
export const GROUND = numbered(['asphalt', 'conc_road', 'paver', 'ring', 'yard', 'gutter', 'granite', 'asphalt2'])
export const DECAL = numbered(['stain', 'film', 'screen', 'mark', 'patch'])
export const SETT = numbered(['sett'])
export const SLAB = numbered(['sett3', 'slab3'])
export const LAWN = numbered(['lawn'])
export const PARK = numbered(['pk:slab', 'pk:lawn', 'pk:apron', 'pk:curb', 'pk:path'])
export const TIDE = numbered(['pk:tide'])
export const CLIFF = numbered(['tj:floor', 'tj:rock', 'tj:stone', 'tj:conc', 'tj:greenroof', 'tj:block', 'tj:white'])
export const DECK = numbered(['tj:deck', 'tj:rail'])

const flat = (n: N): N => varying(n).setInterpolation('flat')

/** 모든 구역 재질이 함께 쓰는 정점 속성. 면마다 같은 값은 보간하지 않는다. */
export const zoneAttributes = () => {
  const col = flat(attribute('col', 'vec4'))
  return {
    // three는 position을 vec3로 등록해 네 번째 값이 늘 1이다. 같은 버퍼를 surface라는 이름으로 한 번 더 달아 읽는다
    kind: flat(uint(attribute('surface', 'vec4').w.mul(65535).round())),
    uv: varying(attribute('uv', 'vec2')),
    color: col.rgb.mul(col.rgb),
    raw: col,
    par: flat(attribute('par', 'vec4')),
  }
}
