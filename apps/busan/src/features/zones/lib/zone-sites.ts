import { loadJson } from '../../../shared/lib/loader'

export interface ZoneSite {
  /** web/public/data/zones/의 폴더 이름 */
  name: string
  /** 원본 좌표(동, 북)의 한가운데와 반지름(m). 자료를 언제 받을지 정한다 */
  center: [number, number]
  radius: number
  /** 구역을 켜는 거리(m). 없으면 index.ts의 ENTER */
  enter?: number
  /** 발밑의 땅에서 이 높이(m) 위로는 켜지 않는다(서면, 남포). 위에서는 도시 타일이 낫다 */
  ceiling?: number
  /** 식생 기능이 숲을 심지 않을 원 [동, 북, 높이, 반지름]. 공원의 나무를 구역이 따로 세우는 곳이다 */
  clear?: [number, number, number, number][]
}

/**
 * 자료가 준비된 구역. scripts/web/export_zone.py가 다 만든 구역만 적는다.
 * 만드는 중인 구역(CFG의 ready=False)은 주소에 ?zones=<이름,이름>을 붙여야 켜진다.
 */
export const loadSites = async (draft: string | null): Promise<ZoneSite[]> => {
  const list = await loadJson<ZoneSite[]>('zones/index.json')
  const more = (draft?.split(',') ?? []).filter((n) => /^[a-z]+$/.test(n) && !list.some((z) => z.name === n))
  const infos = await Promise.all(
    more.map((n) => loadJson<{ bounds: number[]; enter?: number; ceiling?: number; clear?: ZoneSite['clear'] }>(`zones/${n}/zone.json`)),
  )
  return [
    ...list,
    ...infos.map(({ bounds: [x0, y0, x1, y1], enter, ceiling, clear }, i): ZoneSite => ({
      name: more[i],
      center: [(x0 + x1) / 2, (y0 + y1) / 2],
      radius: Math.hypot(x1 - x0, y1 - y0) / 2,
      enter,
      ceiling,
      clear,
    })),
  ]
}
