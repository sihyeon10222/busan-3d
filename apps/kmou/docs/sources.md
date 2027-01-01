# 출처

새 자료를 쓰면 여기에 URL, 라이선스, 받은 날짜를 적는다.

## 자료

| 무엇                               | 출처                                            | 라이선스                        | 비고                                                                            |
| ---------------------------------- | ----------------------------------------------- | ------------------------------- | ------------------------------------------------------------------------------- |
| 지형 높이                          | Copernicus DEM GLO-30 (2021)                    | Copernicus 자유 이용, 출처 표기 | 부산 3D가 10m 격자로 가공한 것을 다시 읽음                                      |
| 해안선, 육지 표시                  | © OpenStreetMap contributors                    | ODbL 1.0                        | 부산 3D의 `landmask.npy`                                                        |
| 그늘·하늘 보임·가로등 빛·물가 그림 | 부산 3D가 OSM·Overture·3D-GloBFP 건물로 구운 것 | ODbL 1.0, CC BY 4.0(3D-GloBFP)  | 캠퍼스는 제 형상에서 굽고, 범위 밖의 산과 시가지의 높이만 부산 3D의 것을 읽는다 |
| 바다색의 저주파                    | Copernicus Sentinel-2                           | Copernicus 자유 이용, 출처 표기 |                                                                                 |
| 하늘 네 장, 구름 무늬, 색 보정 표  | 부산 3D의 Blender 장면에서 구운 것              | 아래 "색 보정 표" 참고          |                                                                                 |

## 재질 그림 (모두 CC0)

부산 3D가 받아 둔 것(`../assets/textures`, 모두 CC0): Poly Haven의 brushed_concrete, clean_asphalt, clean_pebbles, damp_beach_sand, forrest_ground_01, granite_tile_03, leafy_grass, long_white_tiles, white_stucco / ambientCG의 AsphaltDamage001, AsphaltDamageSet001, Bricks085, Concrete031, Concrete034, Fabric060, Fabric062, Grass001, Grate002, Leaking001, Leaking004, Leaking005, Leaking006, Leaking007, Leaking010C, ManholeCover003, ManholeCover006, ManholeCover011, MetalPlates004, PaintedPlaster017, PavingStones037, Rock022, TactilePaving003, TactilePaving005.

이 프로젝트가 새로 받은 것(`work/downloads`, 2026-12-30, 로그인 없음):

| 무엇                                         | 주소                                           | 쓰임                        |
| -------------------------------------------- | ---------------------------------------------- | --------------------------- |
| ambientCG OfficeCeiling001 (1K)              | https://ambientcg.com/view?id=OfficeCeiling001 | 천장 타일                   |
| ambientCG Tiles040 (1K)                      | https://ambientcg.com/view?id=Tiles040         | 강의실 바닥                 |
| ambientCG WoodFloor051 (1K)                  | https://ambientcg.com/view?id=WoodFloor051     | 책상 상판, 문짝의 나무 무늬 |
| ambientCG OfficeCeiling005, Terrazzo013 (1K) | https://ambientcg.com                          | 받아만 두고 아직 쓰지 않음  |

## 글꼴

| 무엇              | 출처                                                 | 라이선스    | 쓰임                                                                             |
| ----------------- | ---------------------------------------------------- | ----------- | -------------------------------------------------------------------------------- |
| Noto Sans KR Bold | `../assets/fonts/noto-sans-kr`(부산 3D가 받아 둔 것) | SIL OFL 1.1 | 건물 번호와 선체의 글자. 테두리를 형상으로 바꿔 쓰고 글꼴 파일은 배포하지 않는다 |

## 색 보정 표 (AgX)

Blender의 AgX 보기 변환을 3차원 표로 옮긴 것이다. 정식 라이선스 문서는 없다. Blender판을 만든 EaryChow가 저장소(github.com/EaryChow/AgX) 이슈 9에서 다른 프로젝트에 써도 된다고 답했다. 공개할 때 앱의 정보 창에 출처를 적는다.

## 코드

| 무엇                                                     | 출처                                                                                                                             | 라이선스         |
| -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| three.js 0.188.0                                         | https://github.com/mrdoob/three.js                                                                                               | MIT              |
| meshoptimizer 1.3.0                                      | https://github.com/zeux/meshoptimizer                                                                                            | MIT              |
| 엔진(`src/shared`, `src/features/{engine,look,sea}`)     | 같은 사람이 만든 부산 3D 웹판, 커밋 `b63b87b`                                                                                    | 이 저장소와 같음 |
| 나무를 그리는 코드(`src/features/vegetation/lib`)의 바탕 | 같은 사람이 만든 부산 3D 웹판, 커밋 `b63b87b`. 나무의 원형, 잎과 껍질의 그림은 이 저장소의 `scripts/make_trees.py`가 직접 만든다 | 이 저장소와 같음 |

## 참고로만 본 것

화소를 쓰지 않고 형태와 색, 치수를 읽는 데만 썼다. 건물마다의 기록은 `campus/refs/`에 있다.

| 무엇                                                                 | 주소                                                                     | 본 날      |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------ | ---------- |
| 공식 캠퍼스맵(시설 번호와 이름)                                      | https://www.kmou.ac.kr/UserFiles/web/kmou/Campus%20Map/Campus%20Map.html | 2026-12-30 |
| 카카오맵 로드뷰(2025년 11월 촬영분)                                  | https://map.kakao.com                                                    | 2026-12-30 |
| 카카오맵 일반지도(기관 이름의 자리, 70주년기념관과 어린이집의 자리)  | https://map.kakao.com                                                    | 2026-12-31 |
| 공식 캠퍼스맵의 건물별 사진(외벽, 창, 덩어리 모양)                   | 위의 캠퍼스맵과 같은 주소                                                | 2026-12-31 |
| 카카오맵 로드뷰(로터리 2025년 11월, 해양로301번길 2023년 2월 촬영분) | https://map.kakao.com                                                    | 2026-12-31 |
| 영도구 고시 제2022-45호(시설 조서: 건물마다 층수·건축면적·연면적)    | https://eum.go.kr/web/gs/gv/gvGosiDet.jsp?seq=526145                     | 2026-12-31 |
