"""땅의 덮개: OSM의 토지 이용에 위성 사진을 보고 적은 것(campus/cover.json)을 덧댄다. 땅, 나무, 소품이 같은 것을 읽는다.

혁신지구와 해양클러스터는 campus/cover-cluster.json에 따로 적는다(단지 안의 길 yards, 줄지어 선 나무 rows도 있다).

더하는 갈래: yard 단지 안의 아스팔트 길, forest 숲, grove 소나무를 심은 잔디, field 누런 풀밭, pebble 자갈 해변, concrete 콘크리트 마당과 길, dirt 흙길, clearing 숲이 성긴 자리, footway 옹벽 길, parking 주차장, court 갓돌로 두른 아스팔트 마당(칸은 stalls에 따로 적는다), plaza 돌이나 블록을 깐 바닥, quay 부두의 콘크리트 바닥
"""
import json

import shapely
from shapely.geometry import LineString, Point, Polygon
from webfmt import ROOT

COVER = json.loads((ROOT / "campus/cover.json").read_text())
CLUSTER = json.loads((ROOT / "campus/cover-cluster.json").read_text())
BOULEVARD, MEDIAN = "boulevard", 1.      # 중앙로: 가운데에 화단이 있는 분리 도로. MEDIAN = 화단 폭의 반(m)
OPEN = ("concrete", "quay", "dirt", "parking", "court", "plaza", "footway", "yard")


def yards():
    """단지 안의 길. 좁은 고리가 많아 줄마다 두르지 않고 합친 면으로 낸다."""
    g = shapely.unary_union([LineString(q["line"]).buffer(q["width"] / 2, join_style="round") for q in CLUSTER["yards"]]).simplify(.1); ring = lambda c: [[round(x, 2), round(y, 2)] for x, y in c.coords[:-1]]
    return [dict(id=f"yard{i}", kind="yard", outline=ring(p.exterior), holes=[ring(h) for h in p.interiors]) for i, p in enumerate(shapely.get_parts(g))]


def rows():
    """위성 사진에서 나무가 줄지어 선 자리: [(간격, 수종, LineString)]."""
    return [(q["step"], q["sort"], LineString(q["line"])) for q in CLUSTER["rows"]]


def landuse():
    """토지 이용의 목록 [{id, kind, outline, holes}]. 숲에서는 비우는 자리를 뺀다."""
    A = json.loads((ROOT / "campus/osm/landuse.json").read_text())["areas"]; A = [dict(a, kind=COVER["change"].get(a["id"], a)["kind"]) for a in A]; mine = [dict(id=f"cover{i}", kind=a["kind"], outline=a["outline"], holes=a.get("holes", [])) for i, a in enumerate(COVER["areas"] + CLUSTER["areas"])] + yards()
    poly = lambda a: Polygon(a["outline"], a["holes"]).buffer(0); wood = shapely.unary_union([poly(a) for a in A + mine if a["kind"] == "forest"]).difference(shapely.unary_union([poly(a) for a in mine if a["kind"] in OPEN]))
    ring = lambda c: [[round(x, 2), round(y, 2)] for x, y in c.coords[:-1]]
    return [a for a in A + mine if a["kind"] != "forest"] + [dict(id=f"forest{i}", kind="forest", outline=ring(g.exterior), holes=[ring(h) for h in g.interiors]) for i, g in enumerate(shapely.get_parts(wood)) if g.geom_type == "Polygon" and g.area > 20]


def median(roads):
    """중앙로 가운데의 화단(다각형)과 그 가운데 줄. 갈림길과 횡단보도 자리는 비운다."""
    mid = [LineString([p[:2] for p in pts]) for r in roads if r["id"] == BOULEVARD for pts in r["pts"]]; other = [LineString([p[:2] for p in pts]) for r in roads if r["id"] != BOULEVARD for pts in r["pts"] if len(pts) > 1]
    if not mid: return Polygon(), LineString()
    M = shapely.unary_union(mid); ends = [Point(p) for l in mid for p in (l.coords[0], l.coords[-1])]; cross = [g for l in other if l.distance(M) < .5 for g in shapely.get_parts(l.intersection(M.buffer(.3)))]
    line = M.difference(shapely.unary_union([shapely.unary_union(ends + cross).buffer(13.5)])); return line.buffer(MEDIAN, cap_style="round"), line
