import type { Object3D, PerspectiveCamera } from 'three/webgpu'
import type { CityContext } from '../../../shared/lib/feature'
import type { Maker, Paints } from './materials'
import type { WalkMap } from './walk'
import type { ZoneInfo } from './zone-view'

/** 구역만의 물체를 만들 때 받는 것 */
export interface SiteContext {
  ctx: CityContext
  info: ZoneInfo
  paints: Paints
  walk: WalkMap
}

/** 구역과 함께 켜지고 꺼지고 버려지는 것. 재질과 그림은 paints.light.own()에 맡긴다 */
export interface SiteExtra {
  root?: Object3D
  update?(camera: PerspectiveCamera, dt: number): void
  busy?(): boolean
  /** 구역이 화면에 나타나고 사라지는 바로 그 프레임에 부른다. 구역이 대신하는 랜드마크를 감추고 되돌리는 자리다(꺼진 동안에는 update를 부르지 않는다) */
  shown?(on: boolean): void
}

/** sites/<구역>.ts가 내보내는 것. 모두 없어도 된다 */
export interface SiteModule {
  /** 이 구역에만 있는 그리기 묶음의 재질, 또는 공용 재질을 이 구역에서만 바꿔 쓸 것 */
  materials?: Record<string, Maker>
  /** 구역의 형상이 다 올라간 뒤 한 번 부른다 */
  dress?(site: SiteContext): Promise<SiteExtra | void> | SiteExtra | void
}

const files = import.meta.glob<{ site: SiteModule }>('./sites/*.ts')

/** 구역 이름으로 파일을 찾는다. 목록이 따로 없으므로 파일을 더하기만 하면 된다. */
export const loadSite = async (zone: string): Promise<SiteModule> => (await files[`./sites/${zone}.ts`]?.())?.site ?? {}
