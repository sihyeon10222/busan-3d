"""부산 3D가 가공해 둔 OSM·Overture 자료에서 우리 범위(campus/area.json)만 꺼내 저장소 안에 둔다.

실행: ../.venv/bin/python -I scripts/extract_osm.py
읽는 것(읽기만): ../data/processed/tiles/<타일>/{buildings,roads,landuse,points}.json, ../data/processed/coast.json
         campus/outlines.json  OSM에 없는 건물을 손으로 적은 외곽선, 지금은 없는 건물(drop), 갈래를 바로잡을 길(roads)
쓰는 것: campus/osm/buildings.json  외곽선(동, 북), 넓이, 이름, 부산 3D의 추정 층수(estimated. 로드뷰로 센 값은 campus/inventory.json이 덮는다)
         campus/osm/roads.json(앵커탑 자리의 네거리는 고리 길로, 중앙로는 분리 도로로 바꾼다. lib/rotary.py), landuse.json, points.json, coast.json(육지와 방파제·부두의 다각형을 범위로 자른 것)
좌표는 부산 3D의 로컬 m(동, 북). 출처: © OpenStreetMap contributors(ODbL), Overture Maps. 이름은 OSM의 것이다.
"""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent / "lib"))
import shapely
from causeway import approach, shore
from precinct import ways
from rotary import boulevard, ring
from shapely.geometry import MultiPolygon, Polygon, box
from webfmt import BUSAN, EAST, NORTH, ROOT, SOUTH, WEST

T = BUSAN / "data/processed/tiles"; OUT = ROOT / "campus/osm"; AREA = box(WEST, SOUTH, EAST, NORTH)
tiles = [f"x{i:02d}_y{j:02d}" for i in range(int((WEST + 9000) // 1000), int((EAST + 9000) // 1000) + 1) for j in range(int((SOUTH + 9000) // 1000), int((NORTH + 9000) // 1000) + 1)]
R = lambda pts: [[round(float(v), 2) for v in p[:2]] for p in pts]
load = lambda t, n: json.loads(p.read_text()) if (p := T / t / n).exists() else {}
dump = lambda n, d: ((OUT / n).write_text(json.dumps(d, ensure_ascii=False, separators=(",", ":"))), print(n, {k: len(v) for k, v in d.items() if isinstance(v, list)}))

B, RD, LU, PT = {}, {}, {}, {}
for t in tiles:
    for b in load(t, "buildings.json").get("buildings", []):
        if AREA.contains(shapely.Point(b["center"][:2])): B[b["id"]] = dict(id=b["id"], name=b.get("name"), outline=R(b["outline"]), holes=[R(h) for h in b.get("holes", [])], area=round(b["area"], 1), ground=round(b.get("ground_z", 0), 2), floors=b.get("floors"), floors_source=b.get("floors_source"), use=b.get("use"), src=b.get("src"))
    for r in load(t, "roads.json").get("roads", []):
        if not r.get("tunnel"): RD.setdefault(r["id"], dict(id=r["id"], kind=r["class"], width=r["width"], bridge=r.get("bridge", False), pts=[]))["pts"].append([[round(float(v), 2) for v in p] for p in r["pts"]])
    for a in load(t, "landuse.json").get("areas", []): LU[(a.get("id"), t)] = dict(id=a.get("id"), kind=a["kind"], outline=R(a["outline"]), holes=[R(h) for h in a.get("holes", [])])
    for k, L in load(t, "points.json").items():
        # 상호(poi)는 꺼내지 않는다. 개인 상호를 지도에 쓰지 않는다는 규칙 때문이다
        if isinstance(L, list) and k != "poi": PT.setdefault(k, []).extend(dict(x=round(q["x"], 2), y=round(q["y"], 2), id=q.get("id"), name=q.get("name"), cat=q.get("cat")) for q in L if AREA.contains(shapely.Point(q["x"], q["y"])))
C = json.loads((BUSAN / "data/processed/coast.json").read_text()); poly = lambda p: Polygon(p["ext"], p.get("holes") or [])
rings = lambda g: [dict(ext=R(q.exterior.coords[:-1]), holes=[R(h.coords[:-1]) for h in q.interiors]) for q in (g.geoms if isinstance(g, MultiPolygon) else [g]) if isinstance(q, Polygon) and q.area > 1]
land = shapely.unary_union([poly(p) for p in C["land"]]).intersection(AREA.buffer(300)); land = shore(land); structures = []
for s in C["structures"]:
    g = shapely.unary_union([poly(p) for p in s["polys"]]).intersection(AREA.buffer(300)); g = shore(g)
    if not g.is_empty: structures.append(dict(id=s["id"], kind=s["kind"], polys=rings(g)))
# 손으로 적은 외곽선(campus/outlines.json): OSM과 Overture에 없는 건물
own = json.loads((ROOT / "campus/outlines.json").read_text()); [B.pop(i, None) for i in own.get("drop", {}).get("ids", [])]
for b in own["buildings"]: B[b["id"]] = dict(id=b["id"], name=b["name"], outline=R(b["outline"]), holes=[], area=b["area"], ground=b["ground"], floors=b["floors"], floors_source=b["floors_source"], use=b["use"], src="manual")
for i, (e, n) in own.get("shift", {}).get("by", {}).items(): B[i].update({k: [[round(x + e, 2), round(y + n, 2)] for x, y in B[i][k]] for k in ("outline",)})      # 로드뷰로 잰 어긋남
for i, v in own.get("roads", {}).get("change", {}).items(): RD[i].update(v)      # 실제와 다른 길의 갈래와 폭
OUT.mkdir(parents=True, exist_ok=True)
dump("buildings.json", dict(buildings=sorted(B.values(), key=lambda b: b["id"]))); dump("roads.json", dict(roads=ways(boulevard(ring(approach(sorted(RD.values(), key=lambda r: r["id"]))))))); dump("landuse.json", dict(areas=sorted(LU.values(), key=lambda a: str(a["id"]))))
dump("points.json", PT); dump("coast.json", dict(land=rings(land), structures=structures))
