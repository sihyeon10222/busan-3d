// 누구나 받는 자료에 남길 이름. 개인 상호를 싣지 않으려고, 남길 것을 적고 나머지는 모두 지운다.

/** 시설 대조표(campus/inventory.json)에 없지만 이름을 남기는 공공 건물: OSM 번호 */
export const PUBLIC_BUILDINGS = new Set([
  'w1365677493', // 동삼2동행정복지센터
  'w1378068239', // 동삼1동 행정복지센터
  'w1379635934', // 동삼지구대
  'w471483837', // 영도구청
  'w471487525', // 영도구 보건소
])

/** 이름을 남기는 지점의 갈래. 정류장 이름에는 회사와 아파트 이름이 섞여 있어 뺀다 */
const NAMED_POINTS = new Set(['traffic_signals', 'seamarks'])

export const cleanBuildings = ({ buildings }, facilities) => {
  const known = new Set(facilities.flatMap((f) => f.osm ?? []))
  const keep = (b) => known.has(b.id) || PUBLIC_BUILDINGS.has(b.id) || b.use === 'university' || b.src === 'manual'
  return { buildings: buildings.map((b) => (keep(b) ? b : { ...b, name: null })) }
}

export const cleanPoints = (points) =>
  Object.fromEntries(Object.entries(points).map(([kind, list]) => [kind, NAMED_POINTS.has(kind) ? list : list.map((p) => ({ ...p, name: null }))]))
