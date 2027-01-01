/** 화면에 나오는 모든 말. 장소 설명은 자리와 방향처럼 자료로 확인되는 것만 적는다. */

export type TimeId = 'noon' | 'afternoon' | 'golden' | 'dusk' | 'night'
export type QualityMode = 'auto' | 'high' | 'medium' | 'low'

export const text = {
  title: '부산',
  canvas: '부산 3차원 풍경. 끌면 둘러보고, W A S D 키나 방향키로 움직입니다.',
  loading: {
    label: '불러오는 중',
    steps: { program: '프로그램', light: '하늘과 재질', ground: '땅', tiles: '도시', details: '다리와 나무, 거리' },
    count: (done: number, total: number) => `${done} / ${total}`,
    step: (n: number, total: number) => `${total}단계 중 ${n}단계`,
  },
  controls: { places: '장소', tour: '자동 비행', walk: '걷기', together: '함께', settings: '설정', help: '조작법', info: '정보', close: '닫기' },
  times: { noon: '한낮', afternoon: '오후', golden: '늦은 오후', dusk: '해질녘', night: '밤' } satisfies Record<TimeId, string>,
  timeLabel: '시간대',
  bearing: '보이는 방향의 장소',
  compass: { n: '북', e: '동', s: '남', w: '서' },
  distance: (m: number) => (m < 950 ? `${Math.max(10, Math.round(m / 10) * 10)}m` : `${(m / 1000).toFixed(m < 9950 ? 1 : 0)}km`),
  places: {
    heading: '장소',
    chart: '부산 지도. 누른 곳 위로 날아갑니다.',
    chartHint: '지도를 누르면 그 위로 날아갑니다.',
    key: (n: number) => `${n}번 키`,
    here: '지금 여기',
    regions: '권역으로 바로 가기',
    count: (n: number) => `${n}곳`,
    toRegion: (name: string) => `${name} 권역으로 가기`,
  },
  tour: {
    pause: '멈추기',
    resume: '이어서 비행',
    stop: '끝내기',
    progress: '비행 구간',
    skip: (area: string) => `${area} 구간으로`,
  },
  hello: {
    mouse: '화면을 누르면 마우스로 둘러보고, W A S D로 움직입니다. 다른 조작은 H를 누르면 나옵니다.',
    touch: '한 손가락으로 둘러보고, 왼쪽 아래 조이스틱이나 두 손가락으로 움직입니다.',
  },
  pad: { up: '올라가기', down: '내려가기' },
  walk: {
    on: '걷기를 시작했습니다. F를 누르면 다시 날아오릅니다.',
    onTouch: '걷기를 시작했습니다. 조이스틱으로 걷고, 걷기를 다시 누르면 날아오릅니다.',
    off: '다시 날 수 있습니다.',
    water: '물 위에서는 걸을 수 없습니다. 땅이 보이는 곳에서 다시 누르세요.',
  },
  together: { heading: '함께 보기와 자리 공유' },
  settings: {
    heading: '설정',
    quality: '화질',
    modes: { auto: '자동', high: '높음', medium: '보통', low: '낮음' } satisfies Record<QualityMode, string>,
    hints: {
      auto: '화면이 끊기지 않게 해상도와 보이는 거리를 스스로 맞춥니다.',
      high: '해상도와 거리를 가장 높게 두고 구석의 그늘까지 그립니다.',
      medium: '해상도와 자세한 건물이 보이는 거리를 줄입니다.',
      low: '해상도를 더 낮추고 가까운 그림자를 끕니다.',
    } satisfies Record<QualityMode, string>,
    level: (n: number, of: number) => `지금 ${of}단계 중 ${n}단계`,
    locked: '화질을 낮춰도 빨라지지 않아 처음 단계로 되돌렸습니다.',
    pinned: '주소에 적힌 값으로 고정되어 있습니다.',
    fps: '초당 프레임 보기',
    controls: {
      title: '조작',
      look: '마우스만 움직여 둘러보기',
      looks: { always: '항상', walk: '걸을 때만', off: '끄기' } as Record<string, string>,
      lookHint: '화면을 누르면 시작하고 Esc를 누르면 커서가 돌아옵니다.',
      sliders: {
        walk: ['걷는 속도', (v: number) => `초속 ${v}m`],
        fly: ['나는 속도', (v: number) => `${v}배`],
        sprint: ['Shift 속도', (v: number) => `${v}배`],
        sensitivity: ['마우스 감도', (v: number) => `${v}배`],
      } as Record<string, [string, (v: number) => string]>,
      invert: '마우스 위아래 뒤집기',
      reset: '처음 값으로',
    },
  },
  /** 여는 화면이 걷힌 뒤에도 덜 받았을 때 구석에 보이는 말 */
  filling: {
    line: (percent: number) => `불러오는 중 ${percent}%`,
    note: '다 받으면 더 또렷해집니다',
    slow: '기기나 통신이 느려 조금 더 걸립니다',
  },
  looking: 'Esc를 누르면 커서가 돌아옵니다',
  help: {
    heading: '조작법',
    groups: [
      {
        name: '마우스와 키보드',
        rows: [
          ['누르기', '마우스만 움직여 둘러보기 시작, Esc로 끝내기'],
          ['끌기', '둘러보기'],
          ['휠', '커서 쪽으로 다가가기, 물러나기'],
          ['두 번 누르기', '그 자리로 날아가기'],
          ['W A S D, 방향키', '앞뒤와 옆으로 움직이기'],
          ['Q, E', '내려가기, 올라가기'],
          ['Shift', '빠르게(속도는 설정에서)'],
          ['F', '걷기와 날기 바꾸기'],
          ['1 ~ 9', '장소로 바로 가기'],
          ['T', '자동 비행 시작, 멈춤'],
          ['H', '조작법'],
          ['P', '초당 프레임 보기'],
          ['Esc', '닫기'],
        ],
      },
      {
        name: '손가락',
        rows: [
          ['한 손가락', '둘러보기'],
          ['왼쪽 아래 조이스틱', '앞뒤와 옆으로 움직이기'],
          ['오른쪽 아래 ▲ ▼', '올라가기, 내려가기(날 때)'],
          ['두 손가락 벌리기, 오므리기', '다가가기, 물러나기'],
          ['두 손가락 끌기', '옆과 위아래로 움직이기(걸을 때는 앞뒤와 옆으로 걷기)'],
          ['두 번 두드리기', '그 자리로 날아가기'],
        ],
      },
    ] as { name: string; rows: [string, string][] }[],
    idle: '잠시 움직이지 않으면 화면의 글자가 모두 사라집니다. 마우스를 움직이거나 화면을 두드리면 다시 나옵니다.',
  },
  info: { heading: '정보', home: '다른 지도 고르기' },
  fps: (fps: number, ms: number, tiles: string) => `초당 ${fps}장, ${ms.toFixed(1)}ms, ${tiles}`,
  fpsTiles: (a: number, c: number) => `가까운 조각 ${a}, 중간 조각 ${c}`,
  notice: {
    webgl: '이 브라우저는 WebGPU를 쓸 수 없어 간단한 화질로 보여 드립니다. 최신 Chrome, Edge, Safari에서는 원래 화질로 볼 수 있습니다.',
    dismiss: '알겠습니다',
    arriving: '도착할 거리를 불러오는 중입니다.',
  },
  fatal: {
    start: { title: '도시를 열지 못했습니다', body: '페이지를 다시 열어 보세요. 되풀이되면 최신 Chrome이나 Edge로 열어 보세요.' },
    graphics: {
      title: '이 브라우저에서는 볼 수 없습니다',
      body: 'WebGPU와 WebGL2가 모두 꺼져 있습니다. 브라우저 설정에서 하드웨어 가속을 켜거나 최신 Chrome, Edge, Safari로 열어 주세요.',
    },
    network: { title: '도시 자료를 받지 못했습니다', body: '연결을 확인하고 다시 열어 주세요.' },
    lost: { title: '그래픽 장치가 멈췄습니다', body: '메모리가 모자라거나 장치가 바뀌면 생깁니다. 보던 자리에서 낮은 화질로 다시 엽니다.' },
    retry: '다시 열기',
  },
  credit: {
    osm: '© OpenStreetMap contributors',
    /** 좁은 화면에서 쓰는 짧은 표기. 전체 문구는 정보 창에 있다 */
    osmShort: '© OpenStreetMap',
    osmUrl: 'https://www.openstreetmap.org/copyright',
    more: '출처와 라이선스',
    moreShort: '출처',
  },
}

/** 방향 표시줄과 지도에 새기는 지명 */
export const geo = {
  gwangalli: '광안리',
  seomyeon: '서면',
  nampo: '남포동',
  taejongdae: '태종대',
  bukhang: '북항',
  haeundae: '해운대',
  bongnaesan: '영도 봉래산',
  gwanganBridge: '광안대교',
  centum: '센텀시티',
  hwangnyeongsan: '황령산',
  harborBridge: '부산항대교',
  jangsan: '장산',
  songdo: '송도',
  busanStation: '부산역',
  eomgwangsan: '엄광산',
  gudeoksan: '구덕산',
}

/**
 * views.json의 group 값이자 목록의 머리글. 첫째가 하늘 화각, 다음 다섯이 거리를 따로 지은 구역이고
 * 그 뒤는 도시 전역의 권역을 동쪽에서 서쪽으로 놓았다. 여기 없는 묶음은 views.json에 나온 차례로 뒤에 붙는다
 */
export const groupNames = [
  '하늘에서',
  '광안리',
  '서면',
  '북항',
  '남포동',
  '태종대',
  '해운대',
  '마린시티',
  '센텀시티',
  '수영·민락',
  '남천동',
  '대연동',
  '이기대·용호동',
  '황령산·금련산',
  '문현 금융단지',
  '전포',
  '시민공원·부전',
  '부전동',
  '연산·시청',
  '사직',
  '범일·좌천',
  '감만·신선대 부두',
  '부산역·초량',
  '보수·대청동',
  '영도',
  '흰여울·남항',
  '동삼동',
  '송도',
  '감천',
  '대신동',
  '가야·개금',
  '사상',
  '괴정',
]

/** views.json의 이름은 작업용 제목이라 화면에는 이 말을 쓴다. [이름, 한 줄 설명] */
export const placeText: Record<string, [string, string]> = {
  gw_b: ['광안리 만', '410m 상공에서 해변과 장산 쪽'],
  gw_a: ['광안리 앞바다', '바다 위 250m에서 마주 본 해변'],
  gw_c: ['광안대교와 해운대', '1,200m 상공에서 북동쪽'],
  gw_d: ['광안리 백사장', '62m 높이에서 모래밭을 따라'],
  w7_centum: ['센텀시티와 마린시티', '500m 상공에서 해운대 쪽'],
  w3_seomyeon: ['서면 상공', '500m 높이에서 북동쪽 시가지'],
  w2_bukhang: ['북항과 부산항대교', '600m 상공에서 부두와 영도 쪽'],
  w6_sanbok: ['산복도로에서 북항', '산자락 위 300m에서 항구 쪽'],
  w4_nampo: ['남포동과 영도다리', '400m 상공에서 자갈치 해안과 북항 쪽'],
  w5_taejongdae: ['태종대 절벽', '앞바다 200m 위에서 북동쪽'],
  w1_all: ['부산 전체', '남쪽 바다 위 2,500m에서 북쪽'],

  gwangalli_M1: ['해변에서 본 광안대교', '모래밭 눈높이에서 동쪽 바다'],
  gwangalli_M2: ['민락동 쪽 해변', '모래밭에서 남동쪽'],
  gwangalli_M3: ['광안대교 아래', '수면 가까이에서 올려다본 다리'],
  gwangalli_M4: ['물가에서 본 해변 거리', '바다 쪽에서 서쪽 건물 줄'],
  gwangalli_M5: ['금련산에서 본 광안대교', '308m 높이에서 멀리 당겨 본 바다'],
  gwangalli_C6: ['해변로 산책길', '상가 앞 보도에서 북동쪽'],
  gwangalli_C7: ['해변 뒤 골목', '앞줄 건물 뒤에서 동쪽'],
  gwangalli_C8: ['모래밭에서 본 상가', '해변에서 북서쪽 건물 줄'],

  seomyeon_S1: ['가야대로 상가', '길 건너에서 북쪽 정면'],
  seomyeon_S2: ['특화거리 어귀', '간판 거리에서 황령산 쪽'],
  seomyeon_S3: ['서면교차로', '길가에서 북동쪽 소나무 섬'],
  seomyeon_S4: ['교차로 섬에서 중앙대로', '소나무 섬에서 남쪽'],
  seomyeon_C5: ['서면 먹자골목', '골목 안에서 서쪽'],
  seomyeon_C6: ['서면로', '횡단보도 위에서 북쪽'],

  bukhang_B1: ['친수공원 수로', '보행교 위에서 부산항대교 쪽'],
  bukhang_C2: ['수로 북쪽 산책로', '물가에서 부산항대교 쪽'],
  bukhang_C3: ['부두 남쪽 끝', '안벽에서 부산항대교 쪽'],
  bukhang_C4: ['잔디 둔덕 산책길', '둔덕 사이에서 동쪽'],
  bukhang_C5: ['아치 보행교', '남쪽 물가에서 동쪽'],
  bukhang_D6: ['부산항대교 주탑', '영도 쪽 부두 끝에서 올려다본 다리'],

  nampo_N1: ['부산타워 전망', '156m 높이에서 자갈치 쪽'],
  nampo_N2: ['비프광장', '광장에서 동쪽 거리'],
  nampo_N3: ['자갈치해안로', '해가 지는 서쪽'],
  nampo_C4: ['자갈치 해안 길', '해안 길에서 시장 건물이 있는 동쪽'],
  nampo_C5: ['광복로 네거리', '해를 마주 보는 서쪽'],
  nampo_C6: ['남포길 골목', '골목 안에서 동쪽'],
  nampo_C7: ['중구로', '국제시장 앞에서 북쪽'],

  taejongdae_T1: ['영도등대', '데크 앞에서 북동쪽'],
  taejongdae_T2: ['등대 위 전망', '79m 높이에서 동쪽 바다'],
  taejongdae_T3: ['신선바위 길', '바위 길에서 올려다본 등대'],
  taejongdae_T4: ['고리 조형물 데크', '데크에서 등대와 바다 쪽'],
  taejongdae_T5: ['등대에서 본 절벽 길', '등대 쪽 데크에서 남서쪽'],
  taejongdae_C6: ['태종대 순환도로', '전망대로 가는 길에서 남서쪽'],
}

/** 비행 구간 이름(tour.json) -> 지역과 자막. */
export const tourText: Record<string, { area: string; line: string }> = {
  centum: { area: '센텀시티', line: '수영강을 따라 만으로 내려갑니다' },
  marine: { area: '마린시티', line: '요트경기장을 지나 타워 숲 앞바다를 돕니다' },
  haeundae: { area: '해운대', line: '동백섬에서 해변을 따라 미포까지 갑니다' },
  bridge: { area: '광안대교', line: '바다로 나가 다리 바깥을 서쪽으로 건넙니다' },
  gwangalli1: { area: '광안리', line: '바다 쪽에서 해변으로 들어갑니다' },
  gwangalli2: { area: '광안리', line: '산을 넘어 서면으로 향합니다' },
  seomyeon1: { area: '서면', line: '높이 날아 시가지로 다가갑니다' },
  seomyeon2: { area: '서면', line: '시가지를 돌아 항구 쪽으로 내려갑니다' },
  bukhang1: { area: '북항', line: '부두와 부산항대교가 보이는 쪽으로 돕니다' },
  bukhang2: { area: '북항', line: '바다 위로 낮게 지나갑니다' },
  nampo1: { area: '남포동', line: '바다를 떠나 산자락 쪽으로 오릅니다' },
  nampo2: { area: '남포동', line: '시가지 서쪽을 돌아 바다로 나갑니다' },
  yeongdo: { area: '영도', line: '섬의 남서쪽 바다를 따라갑니다' },
  taejongdae: { area: '태종대', line: '절벽을 돌아 먼바다로 나갑니다' },
  dongsam: { area: '동삼동', line: '먼바다에서 돌아와 영도 남쪽 해안을 오릅니다' },
  huinnyeoul: { area: '흰여울', line: '봉래산 자락을 지나 절벽 마을 앞바다로 내려갑니다' },
  songdo: { area: '송도', line: '남항 어귀를 건너 해수욕장으로 들어갑니다' },
  gamcheon1: { area: '감천', line: '언덕을 넘어 감천항 쪽으로 돕니다' },
  gamcheon2: { area: '감천', line: '비탈 마을을 따라 고개로 오릅니다' },
  daesin: { area: '대신동', line: '고개를 넘어 골짜기 시가지를 지납니다' },
  choryang: { area: '부산역', line: '산복도로 위에서 역과 북항을 내려다봅니다' },
  beomil: { area: '범일·문현', line: '철길을 따라 금융단지 쪽으로 오릅니다' },
  hwangnyeong: { area: '황령산', line: '산마루를 넘으며 광안리와 수영만을 봅니다' },
  yeonsan: { area: '연산동', line: '시가지를 지나 수영강으로 돌아옵니다' },
}

/**
 * 정보 창의 출처 문구. docs/web/survey_publish.md 4절을 옮겼다. 사용자의 뜻에 따라 면책 문구는 넣지 않고 출처만 적는다.
 * files는 이 사이트에 함께 올린 파일로 가는 길이다(data = 자료 폴더, app = 앱의 맨 위).
 */
export const credits: { heading: string; lines: string[]; files?: { text: string; path: string; from: 'data' | 'app' }[] }[] = [
  {
    heading: '도시 데이터',
    lines: [
      '© OpenStreetMap contributors. Open Database License(ODbL) 1.0으로 제공됩니다.',
      'https://www.openstreetmap.org/copyright · https://opendatacommons.org/licenses/odbl/1-0/',
      'Overture Maps Foundation, overturemaps.org (2026-12-16.0)',
      'Building footprints: Qian Shi et al., Zenodo, 2023, doi:10.5281/zenodo.8174931, CC BY 4.0 (수정함)',
      'Building heights: 3D-GloBFP, Che et al., Earth Syst. Sci. Data 16, 5357-5374, 2024, doi:10.5194/essd-16-5357-2024, CC BY 4.0 (수정함)',
      '이 사이트의 도시 형상 데이터(/data의 건물·도로·지형 타일)는 위 자료를 가공한 것이며 ODbL 1.0으로 공개합니다.',
    ],
    files: [{ text: '도시 형상 데이터 내려받기와 가공 방법', path: 'open/index.html', from: 'data' }],
  },
  {
    heading: '지형',
    lines: [
      'produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved',
      'The organisations in charge of the Copernicus programme by law or by delegation do not incur any liability for any use of the Copernicus WorldDEM-30.',
    ],
  },
  {
    heading: '가게 이름과 자리',
    lines: [
      '소상공인시장진흥공단 상가(상권)정보 (공공데이터포털, 2026-09-30)',
      'Overture Maps Foundation (CDLA-Permissive-2.0, Apache-2.0), OpenStreetMap contributors',
    ],
  },
  { heading: '위성 색상', lines: ['Contains modified Copernicus Sentinel data 2026'] },
  { heading: '재질·모델·하늘', lines: ['Poly Haven, ambientCG (CC0 1.0)'] },
  { heading: '색 보정', lines: ['AgX: Troy Sobotka, Blender에 든 판은 Eary Chow. https://github.com/EaryChow/AgX'] },
  { heading: '프로그램', lines: ['three.js, meshoptimizer (MIT)'], files: [{ text: '라이선스 전문', path: 'licenses.txt', from: 'app' }] },
  {
    heading: '간판 글꼴 (SIL Open Font License 1.1)',
    lines: [
      'Noto Sans KR, Black Han Sans, Jua, Song Myung, Do Hyeon, Yeon Sung, East Sea Dokdo, Gasoek One, Gugi, Nanum Gothic, Nanum Myeongjo, Nanum Brush Script, Nanum Pen Script',
    ],
  },
]
