import type { BlockFormat } from './block-encode'

/**
 * 기기 단계가 시작할 때 한 번 정하는 선택지. "무엇을 받고 올릴지"가 여기 있고, 화질 단계는 이 안에서 화소와 거리만 오르내린다.
 * 메모리는 한번 올리면 되돌리기 어려워 실행 중에는 바꾸지 않는다. app이 렌더러를 만든 직후, 자료를 받기 전에 채우고 기능은 읽기만 한다.
 * 새 효과를 단계에서 끄려면 여기에 선택지를 더하고 app/device-tier.ts의 표에서 값을 준다.
 */
export interface DeviceOptions {
  /** 0 데스크톱 상, 1 노트북·내장 그래픽, 2 휴대폰 상, 3 휴대폰 기본·WebGL2 */
  tier: number
  /** 장치가 받는 한도. 배열 그림의 층 수와 그림의 한 변, 읽을 수 있는 블록 압축(없으면 null) */
  limits: { arrayLayers: number; textureSize: number; blocks: BlockFormat | null }
  /** 구역의 간판과 재질 색 그림을 블록으로 압축해 올린다(shared/lib/block-encode.ts). GPU 메모리가 1/8이 되고 색이 조금 뭉개진다 */
  compress: boolean
  /** 줄여 올릴 그림. 경로에 맞는 첫 규칙의 수로 한 변을 나눈다(shared/lib/loader.ts) */
  images: { match: RegExp; shrink: number }[]
  /** 가까운 지면 그림의 한 변과 층 수, 먼 지면 그림의 한 변 */
  ground: { nearSize: number; nearLayers: number; farSize: number }
  /** 외벽 무늬 배열의 한 변을 나누는 수 */
  facadeShrink: number
  /**
   * 구역: shrink = 재질과 간판 그림의 한 변을 나누는 수, slope = 재질 요철 그림의 한 변을 나누는 수, light = 하늘빛 부피의 가로세로를 나누는 수,
   * compact = 늘 그리는 형상의 위치를 1cm 칸의 정수로 담고(메모리 절반) 간판의 발광·불투명도 그림을 한 번 더 절반으로 줄인다.
   * forget = 이만큼 멀어지면 구역의 메모리를 돌려주는 거리(m),
   * reach = 가까운 칸(창틀, 간판 테, 고운 부품)을 켜는 거리의 배율. 1보다 작으면 부품의 가장 고운 단계도 쓰지 않는다
   */
  zones: { shrink: number; slope: number; light: number; compact: boolean; forget: number; reach: number }
  /** 실시간 그림자의 단 수(0이면 구운 그늘만)와 그림의 한 변 */
  shadow: { cascades: number; size: number }
  /**
   * 시야 밖의 타일은 가장 먼 단계로만 쥔다. 끄면 거리만으로 단계를 정한다.
   * 켜면 JS 힙과 받는 양이 줄지만, 고개를 돌렸을 때 새로 보이는 먼 숲과 건물이 받아지는 동안 거칠게 보인다
   */
  leanTiles: boolean
  /**
   * 외벽·유리·지붕의 2차 효과. wall = 벽 마감 무늬와 요철, depth = 창의 깊이(0 끔, 1 켬, 2면 화면에서 두 배 큰 창부터 = 절반 거리까지만),
   * rooms = 유리 뒤의 방, skyline = 유리가 도시 높이 지도를 걷는 걸음 수(0이면 걷지 않고 구운 하늘 열림으로 어림한다), roof = 지붕의 덧칠·얼룩·요철
   */
  facade: { wall: boolean; depth: number; rooms: boolean; skyline: number; roof: boolean }
  /**
   * 도로와 지면의 2차 효과. pattern = 무늬(줄눈, 땜질, 분류별 바닥), relief = 법선 요철, decals = 맨홀과 노면 그림.
   * grain = 길바닥의 결. 앞의 셋을 꺼도 켜 두면 작은 판(128 화소, 0.7MB)으로 결만 남긴다.
   * 셋을 모두 끄면 분류·거리 그림, 재질 그림, 바닥 그림을 받지 않는다. 분류·거리 그림의 크기와 층 수는 ground.nearSize·nearLayers를 따른다(512면 절반 판)
   */
  surface: { pattern: boolean; relief: boolean; decals: boolean; grain: boolean }
  /** 빛의 2차 효과(look.effects의 처음 값). air = 맑은 공기의 푸른 산란, bounce = 되비친 햇빛, meter = 측광, clouds = 뭉게구름과 그 그림자,
   * dome = 뭉게구름을 담는 하늘 그림의 폭(높이는 1/8, 두 장. 8192면 67MB, 4096이면 17MB, 2048이면 4MB). clouds가 꺼지면 만들지 않는다 */
  light: { air: boolean; bounce: boolean; meter: boolean; clouds: boolean; dome: number }
  /**
   * 화면 합성의 구성(features/engine의 PipelineSetup이 된다). 효과 노드와 MRT가 걸려 있어 시작할 때만 정한다.
   * occlusion = 화면 공간 가림(none 없음, ao 가림만, ssgi 볕 든 면에서 번지는 간접광까지), reflection = 화면 공간 반사(법선·표시 그림판 두 장이 는다),
   * sharpen = 시간 누적 뒤의 선명함, tone = 지역 노출(어두운 골목을 열고 밝은 하늘을 닫는다. 끄면 화면의 밝기가 단계마다 달라진다),
   * movers = 멈춰 서서 볼 때 걷는 사람과 차를 또렷하게(화소마다 움직임 그림을 아홉 번 읽는다)
   */
  post: { occlusion: 'none' | 'ao' | 'ssgi'; reflection: boolean; sharpen: boolean; tone: boolean; movers: boolean }
  /**
   * 밤 불빛의 2차 효과(shared/tsl/world.ts의 nightFx의 처음 값). shopHue = 가게 빛의 색, signBand = 가게 거리 저층 벽의 간판 띠 불빛,
   * farCore = 먼 등의 일부를 밝은 심지로, townFill = 둘레의 거리에서 되비쳐 벽에 닿는 옅은 빛(등불 지도를 네 번 더 읽는다),
   * streaks = 큰길을 흐르는 차의 빛줄기(차로 구간을 GPU에 올린다), sheen = 길바닥에 번진 불빛의 윤기(등불 지도를 네 번 더 읽는다),
   * glints = 길바닥에 길쭉하게 비친 등과 간판을 그리는 몫(0이면 자료도 받지 않는다. 센 것부터 남기고 거리도 줄인다),
   * gloss = 차창과 도장에 비친 거리의 불빛(등불 지도를 두 번 더 읽는다). 앞의 셋은 끄면 화소 셈만 조금 준다
   */
  night: { shopHue: boolean; signBand: boolean; farCore: boolean; townFill: boolean; streaks: boolean; sheen: boolean; glints: number; gloss: boolean }
  /**
   * 바다. waves = 물결 그림의 한 변(128이면 세 장이 33.6MB, 64면 8.4MB. 줄이면 화소 셋보다 짧은 잔물결이 거칠기로 넘어간다),
   * glint = 윤슬을 점으로 나누기, mirror = 뒤집힌 카메라로 그리는 반사 그림의 배율(화면에 대한 몫. 0이면 그리지 않고 높이 그림의 어림 윤곽만 비춘다)
   */
  sea: { waves: number; glint: boolean; mirror: number }
  /**
   * 거리의 살림(features/props). props = 가게 앞과 문 앞의 물건을 그리는 거리의 배율(0이면 그리지 않는다),
   * walkers = 사람 가운데 남기는 몫(0~1), people = 8m 안의 사람을 고운 원형(삼각형 4천)으로 그릴지, wires = 전선(2 모든 가닥과 인입선, 1 굵은 줄만, 0 없음),
   * cars = 달리는 차의 빽빽함(1이 사진의 큰길. features/traffic),
   * spots = 장소마다의 볼거리(2 산책로와 공원의 살림까지, 1 바위섬·등대·케이블카 같은 구조물만 성긴 형상으로, 0 없음).
   * 비우면 0단계는 2, 나머지는 1이다(shared/lib/spots-level.ts)
   */
  street: { props: number; walkers: number; people: boolean; wires: number; cars: number; spots?: 0 | 1 | 2 }
  /** 간판. layers = 가까운 타일의 간판 기록을 담는 층 수(층마다 0.26MB. 모자란 타일은 글자 없이 평균색), relief = 채널 글자의 옆면과 그림자 */
  signs: { layers: number; relief: boolean }
  /** 나무. shape = 형상(잎 카드)으로 그리는 거리의 배율, brush = 덤불을 심는 몫(0이면 없음), pits = 가로수 밑동의 보호판 */
  trees: { shape: number; brush: number; pits: boolean }
  /**
   * 도시 범위(9km) 밖의 띠 타일: 2 모두, 1 가장 먼 단계만, 0 없음(features/city의 ring-tiles.ts).
   * 비우면 0단계는 2, 나머지는 1이다. 주소의 ring=0~2가 먼저다
   */
  ring?: 0 | 1 | 2
  /** 카메라 둘레의 풀밭에 세우는 풀잎의 거리 배율(1이면 52m. 0이면 심지 않고 바닥의 무늬만). 1보다 작으면 발밑의 가장 빽빽한 겹도 뺀다 */
  turf: number
}

export const device: DeviceOptions = {
  tier: 0,
  limits: { arrayLayers: 2048, textureSize: 16384, blocks: null },
  compress: false,
  images: [],
  ground: { nearSize: 1024, nearLayers: 20, farSize: 256 },
  facadeShrink: 1,
  zones: { shrink: 1, slope: 1, light: 1, compact: false, forget: 2600, reach: 1 },
  shadow: { cascades: 3, size: 2048 },
  leanTiles: false,
  facade: { wall: true, depth: 1, rooms: true, skyline: 13, roof: true },
  surface: { pattern: true, relief: true, decals: true, grain: true },
  light: { air: true, bounce: true, meter: true, clouds: true, dome: 8192 },
  post: { occlusion: 'ao', reflection: true, sharpen: true, tone: true, movers: true },
  night: { shopHue: true, signBand: true, farCore: true, townFill: true, streaks: true, sheen: true, glints: 1, gloss: true },
  sea: { waves: 128, glint: true, mirror: 0.5 },
  street: { props: 1, walkers: 1, people: true, wires: 2, cars: 1 },
  signs: { layers: 40, relief: true },
  trees: { shape: 1, brush: 1, pits: true },
  turf: 1,
}

export const setDevice = (o: Partial<DeviceOptions>) => Object.assign(device, o)

/** 이 경로의 그림을 올릴 때 한 변을 나눌 수(1이면 그대로). */
export const shrinkOf = (path: string) => device.images.find((r) => r.match.test(path))?.shrink ?? 1
