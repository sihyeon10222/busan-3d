"""찻길 둘레의 자리를 한 곳에서 정한다: 갓돌로 낮아진 노면, 길가 주차 칸, 횡단보도, 갓돌을 낮춘 자리, 부두의 바닥.

땅(build_ground), 노면의 그림(build_decals), 소품과 차(build_props), 나무(build_trees)가 같은 것을 읽는다. 따로 셈하면 차가 갓돌에 걸치고 나무가 주차 칸에 선다.
노면은 ZONE 안에서만 둘레의 포장보다 SINK만큼 낮다. 포장과 건물 터의 높이는 그대로라 소품, 사람, 문턱이 어긋나지 않는다. 칸과 낮춘 자리의 위치는 추정이다.
"""
import json
import math
from functools import cache

import numpy as np
import precinct
import shapely
import shapely.ops
from causeway import APRON as FAN, FORE, INNER, OUTER, U, at
import shoreway
from cover import BOULEVARD, COVER, landuse
from rotary import ID, ISLAND, R, TOWER, WIDTH
from shapely.geometry import LineString, Point, Polygon, box
from shapely.ops import substring
from webfmt import E0, N0, ROOT

ZONE = box(E0 - 990, N0 - 690, E0 + 330, N0 + 330)      # 해양대 본 캠퍼스와 진입 방파제의 동쪽
SINK, FLUSH, CROWN = .12, .02, .05                       # 갓돌의 높이, 낮춘 자리에 남는 턱, 찻길 가운데가 솟은 높이(m)
KERB, EDGING = .15, .1                                   # 갓돌과 경계석의 폭
WALL = ((E0 - 431.4, N0 - 251.3), (E0 - 263.9, N0 + 36.5))      # 실습선이 닿는 안벽의 두 끝
APRON = 3.                                                # 안벽 쪽에 남는 콘크리트 띠의 폭. 현문 사다리의 발이 1.9m에 놓인다
HUTS = ((96, 105), (232, 241))                            # 전기실이 선 구간
WALK = 4.9                                               # 중앙로의 갓돌에서 보도 안쪽 끝까지
VERGE = 1.7                                              # 그 가운데 갓돌 쪽의 띠: 허리 높이 산울타리와 벚나무가 선다
GANGS = ((126, 142), (263, 279))                          # 현문 사다리 앞을 비우는 구간(WALL을 따라 잰 m)
BAY = 2.3                                                # 길가 주차 칸의 폭
FOOT = ("footway", "path", "pedestrian", "steps", "cycleway")
J = lambda n: json.loads((ROOT / f"campus/osm/{n}.json").read_text())
poly = lambda o, h=(): Polygon(o, h).buffer(0)
smooth = lambda x: (lambda t: t * t * (3 - 2 * t))(np.clip(x, 0, 1))


@cache
def lines():
    """찻길의 줄 [(길, LineString)]. 다리는 뺀다."""
    return [(r, LineString([p[:2] for p in q])) for r in J("roads")["roads"] if r["kind"] not in FOOT and not r["bridge"] for q in r["pts"] if len(q) > 1]


@cache
def drive(): return shapely.unary_union([*[l.buffer(max(1.6, r["width"]) / 2, cap_style="flat", join_style="round") for r, l in lines()], poly(FAN), poly(FORE)]).difference(Point(TOWER).buffer(R - WIDTH / 2, quad_segs=24))


@cache
def bays():
    """길가의 나란한 주차 칸: 위성 사진에서 차가 늘어선 길(cover.json의 bays). 반환: [(바닥 다각형, 가운데 줄)]. 30m마다 끊고, 갈림길 앞은 비운다."""
    out = []; nodes = [Point(p) for p in junctions()]
    for q in COVER["bays"]:
        a, b = Point(q["from"]), Point(q["to"]); r, l = min((v for v in lines() if v[1].length > 40), key=lambda v: v[1].distance(a) + v[1].distance(b)); s, e = l.project(a), l.project(b); way = substring(l, s, e) if s < e else LineString(substring(l, e, s).coords[::-1]); side = q["side"]; hw = r["width"] / 2; n = max(1, round(way.length / 36))
        for i in range(n):
            u, v = way.length * i / n + 3, way.length * (i + 1) / n - 3
            if v - u < 12: continue
            part = substring(way, u, v); part = shapely.simplify(part, .05); inner = part.offset_curve(side * (hw - .05)); outer = substring(part, 1.6, part.length - 1.6).offset_curve(side * (hw + BAY)); ring = Polygon([*inner.coords, *list(outer.coords)[::-1]]).buffer(0)
            if any(ring.distance(p) < 11 for p in nodes) or ring.geom_type != "Polygon": continue
            out.append((ring, substring(part, 1.8, part.length - 1.8).offset_curve(side * (hw + BAY / 2))))
    return out


@cache
def strip(s0, s1, u0, u1):
    """안벽(실습선이 닿는 곧은 벽)을 따라 s0~s1m, 벽에서 뭍으로 u0~u1m인 띠."""
    d = np.subtract(*WALL[::-1]); L = np.hypot(*d); d = d / L; n = np.array([d[1], -d[0]]); a = np.array(WALL[0]); return Polygon([a + d * s + n * u for s, u in ((s0, u0), (s1, u0), (s1, u1), (s0, u1))])


@cache
def berth():
    """부두의 아스팔트. 안벽 쪽의 콘크리트 띠(계선주, 난간, 현문 사다리) 너머부터 부두길까지 한 장이다."""
    way = next(l for l in quay_road()); return strip(8, 286, APRON, 20).intersection(shapely.unary_union([poly(COVER["areas"][0]["outline"]), way.buffer(2.6)])).buffer(0)


@cache
def quay_road(): return tuple(l for r, l in lines() if r["id"] == "w455997172")


@cache
def inner_stalls():
    """부두길 안쪽의 직각 주차 칸 [(가운데, 차 머리 방향)]. 건물과 갈림길이 가까운 자리는 비운다."""
    built = shapely.unary_union([poly(b["outline"]) for b in J("buildings")["buildings"]]); out = []; others = shapely.unary_union([l.buffer(r["width"] / 2 + 1) for r, l in lines() if r["id"] != "w455997172"]); span = strip(14, 206, 0, 40)
    for l in quay_road():
        for s in np.arange(1.3, l.length - 1.3, 2.5):
            a, b = (np.array(l.interpolate(s + e).coords[0]) for e in (-.5, .5)); d = (b - a) / np.hypot(*(b - a)); n = np.array([d[1], -d[0]]); m = (a + b) / 2 + n * 5.1; q = Polygon([m + d * u * 1.25 + n * v * 2.6 for u, v in ((-1, -1), (1, -1), (1, 1), (-1, 1))])
            if span.contains(q) and q.distance(built) > 2. and not q.intersects(others): out.append((m, -n, q))
    return out


@cache
def junctions():
    """폭 5m가 넘는 길이 세 갈래 넘게 만나는 자리."""
    ends = {}; wide = {id(l): r["width"] >= 5 for r, l in lines()}; key = lambda p: (round(p[0], 1), round(p[1], 1))
    for r, l in lines():
        for p in l.coords: ends.setdefault(key(p), []).append(l)
    return [k for k, v in ends.items() if ZONE.contains(Point(k)) and (n := sum(wide[id(l)] for l in v)) + sum(1 for l in v if wide[id(l)] and k not in (key(l.coords[0]), key(l.coords[-1]))) >= 3]


@cache
def crossings():
    """횡단보도 [(가운데, 길을 따라가는 방향, 길 폭)]. 갈림길에서 큰 길은 10.5m, 좁은 길은 8.5m 물러선 자리."""
    out = []; nodes = junctions()
    for r, l in lines():
        w = r["width"]
        if w < 5 or r["id"] == ID: continue
        if r["id"] in (OUTER, INNER):      # 방파제길은 로드뷰에서 본 자리에만 있다(바깥 길목의 것은 build_decals.py의 gate)
            if r["id"] == INNER: c = at(152.5, 1.8); [out.append((c, U, w)) for _ in (0,) if not any(np.hypot(*(c - o[0])) < 2 for o in out)]
            continue
        for p in nodes:
            if l.distance(Point(p)) > .3: continue
            s = l.project(Point(p)); far = 10.5 if w >= 6 or any(q["width"] > 6 and m.distance(Point(p)) < 1 for q, m in lines()) else 8.5
            for t in (s - far, s + far):
                if not 3 < t < l.length - 3 or any(abs(l.project(Point(q)) - t) < 6 and l.distance(Point(q)) < 1 for q in nodes): continue
                a, b = (np.array(l.interpolate(t + e).coords[0]) for e in (-.5, .5)); d = (b - a) / np.hypot(*(b - a)); c = (a + b) / 2
                if l.interpolate(t - 5).distance(l.interpolate(t + 5)) < 9.7: continue      # 도는 길 위에는 긋지 않는다
                if any(np.hypot(*(c - o[0])) < 13 for o in out) or Point(c).distance(Point(ISLAND)) < 14 or shoreway.deck().distance(Point(c)) < 2: continue      # 해안 길에는 횡단보도가 없다
                if r["id"] == BOULEVARD and c[0] - E0 < -325: continue      # 앵커탑 앞에는 횡단보도가 없다. 공학1관 마당의 길 동쪽에만 있다(로드뷰 1202714996)
                out.append((c, d, w))
    return out


@cache
def quay():
    """부두와 물양장의 콘크리트 바닥. cover.json의 quay에서 찻길과 그 보도, 아스팔트를 뺀 것."""
    return shapely.unary_union([poly(a["outline"]) for a in COVER["areas"] if a["kind"] == "quay"]).difference(shapely.unary_union([drive().buffer(2.4), berth()]))


@cache
def lots():
    """갓돌로 두른 주차장. 부두의 주차 자리는 부두 바닥과 같은 높이라 뺀다."""
    out = []
    for g in shapely.get_parts(shapely.unary_union([g for a in landuse() if a["kind"] == "parking" and (g := poly(a["outline"], a["holes"])).intersects(ZONE) and not g.intersects(quay().buffer(3))])):
        a, b = (np.array(p.coords[0]) for p in shapely.ops.nearest_points(g, drive())); L = np.hypot(*(b - a)); out.append(g)
        if .1 < L < 15: c = np.array(g.centroid.coords[0]); a = a + (c - a) / np.hypot(*(c - a)) * 6; b = np.array(shapely.ops.nearest_points(Point(a), drive())[1].coords[0]); d = (b - a) / np.hypot(*(b - a)); out.append(LineString([a, b + d * .6]).buffer(2.8, cap_style="flat"))      # 찻길에서 드는 길
    return shapely.unary_union(out + [g for a in landuse() if a["kind"] == "court" and (g := poly(a["outline"], a["holes"])).intersects(ZONE)])


@cache
def beachway(r=3.6):
    """아치해변 길(로드뷰 1202715808, 1202715777): 갓돌도 보도도 차선도 없는 좁은 아스팔트."""
    return LineString([(E0 + x, N0 - z) for x, z in ((46., 194.6), (51.7, 194.1), (58.4, 190.1), (65.2, 186.2), (72.3, 180.1), (79.5, 173.9), (86.7, 167.7), (93.5, 158.4), (100.3, 149.), (107.2, 139.7), (114., 130.4), (120.9, 121.), (127.7, 111.7))]).buffer(r, cap_style="flat").union(shapely.unary_union([poly(a["outline"]).buffer(max(.4, r - 3.2)) for a in COVER["areas"] if a.get("note") == "해변 길의 끝 마당"]))


@cache
def sunk():
    """둘레보다 낮은 노면 전체(ZONE 안)."""
    g = shapely.unary_union([drive(), lots(), berth(), shoreway.deck(), precinct.surface(), *[q.buffer(.05, join_style="mitre") for *_, q in inner_stalls()], *[b[0] for b in bays()]]).difference(precinct.isles()).difference(beachway()).intersection(ZONE); return shapely.unary_union([p for p in shapely.get_parts(g.buffer(.15, join_style="mitre").buffer(-.15, join_style="mitre")) if p.geom_type == "Polygon" and p.area > 6])


@cache
def ramps():
    """갓돌을 낮춘 자리의 네모들: 횡단보도의 양 끝, 보도가 찻길을 만나는 곳, 부두와 콘크리트 마당으로 드는 문."""
    out = [LineString([c - np.array([-d[1], d[0]]) * (w / 2 + 2.2), c + np.array([-d[1], d[0]]) * (w / 2 + 2.2)]).buffer(1.9, cap_style="flat") for c, d, w in crossings()]
    for r in J("roads")["roads"]:
        if r["kind"] in FOOT and not r["bridge"]:
            for q in r["pts"]:
                l = LineString([p[:2] for p in q])
                if l.intersects(ZONE): out += [p.buffer(r["width"] / 2 + .2) for p in shapely.get_parts(l.intersection(drive().boundary)) if p.geom_type == "Point"]
    out += [Point(p).buffer(4.5) for p in COVER["gates"]]; out += [poly(a["outline"]).buffer(.6) for a in COVER["areas"] if a["kind"] in ("concrete", "dirt", "yard")]
    return shapely.unary_union(out)


def lowered(P):
    """점마다 갓돌이 낮아진 정도(0~1)."""
    g = ramps(); shapely.prepare(g); return smooth(1 - shapely.distance(shapely.points(np.asarray(P, float)), g) / 1.3)


def fade(P):
    """ZONE의 끝과, 낮추지 않은 아치해변 길로 이어지는 곳에서 낮춘 노면을 둘레의 높이로 되돌리는 몫."""
    q = shapely.points(np.asarray(P, float)); return smooth(shapely.distance(q, ZONE.exterior) / 12) * smooth(shapely.distance(q, beachway()) / 7)


def offsets(P, inside):
    """원래 땅에서 얼마나 낮아지는지(m). inside면 노면, 아니면 낮춘 갓돌 뒤의 포장."""
    P = np.asarray(P, float); d = shapely.distance(shapely.points(P), sunk().boundary); k = fade(P)
    if inside: return k * (SINK - CROWN * smooth(d / 2.4) * shapely.dwithin(shapely.points(P), drive(), .01))
    return k * (SINK - FLUSH) * lowered(P) * np.clip(1 - d / 1.5, 0, 1)


def heading(d): return math.atan2(d[1], d[0])


@cache
def stalls():
    """주차 칸 [(가운데, 앞뒤 방향, 폭, 길이, 갈래)]. 갈래: lot 주차장, row 위성 사진에서 읽은 직각 칸의 줄, bay 길가의 나란한 칸, quay 부두의 직각 칸, 해안 길(lib/shoreway.py)의 wall 벽 밑의 나란한 칸과 slant 비스듬한 칸, yard 마당. 자리는 추정이다."""
    out = []; built = shapely.unary_union([poly(b["outline"]).buffer(.8) for b in J("buildings")["buildings"]]); land = shapely.unary_union([poly(q["ext"], q["holes"]) for q in J("coast")["land"]] + [poly(q["ext"], q["holes"]) for s in J("coast")["structures"] for q in s["polys"]]); lanes = shapely.unary_union([l.buffer(r["width"] / 2) for r, l in lines()])
    for a in landuse():
        if a["kind"] != "parking": continue
        P = poly(a["outline"], a["holes"]).intersection(land).difference(built)
        if P.is_empty or P.area < 60: continue
        c = np.array(P.minimum_rotated_rectangle.exterior.coords[:4]); e0, e1 = c[1] - c[0], c[3] - c[0]
        if np.hypot(*e0) < np.hypot(*e1): e0, e1 = e1, e0
        Lu, Lv = np.hypot(*e0), np.hypot(*e1); U, V = e0 / Lu, e1 / Lv; inner = P.difference(lanes.buffer(.9)).buffer(-1.3); shapely.prepare(inner)      # 주차장 안의 통로에는 세우지 않는다
        for v in np.arange(2.7, Lv - 2.4, 7.4):
            for u in np.arange(1.6, Lu - 1.4, 2.55):
                q = c[0] + U * u + V * v
                if inner.contains(Point(q)): out.append((q, V, 2.55, 4.9, "lot"))
    for _, way in bays():
        n = int(way.length // 5.8)
        for i in range(n): a, b = (np.array(way.interpolate(way.length / n * (i + t)).coords[0]) for t in (.4, .6)); out.append(((a + b) / 2, (b - a) / np.hypot(*(b - a)), 2.1, way.length / n, "bay"))
    for q in COVER.get("stalls", []):      # 로드뷰와 위성 사진에서 차가 늘어선 줄. from~to가 차의 머리가 닿는 줄이다
        a, b = np.array(q["from"]), np.array(q["to"]); L = np.hypot(*(b - a)); d = (b - a) / L; n = np.array([-d[1], d[0]]) * q["side"]; w, deep = (5.9, 2.1) if q.get("along") else (2.5, 5.)
        for i in range(k := max(1, int(L // w))): out.append((a + d * L * (i + .5) / k + n * (deep / 2 + .1), d if q.get("along") else n, *((2.1, L / k, "bay") if q.get("along") else (L / k, deep, "row"))))
    # 부두: 안벽 쪽과 부두길 안쪽에 직각으로. 안벽 쪽은 배에 오르는 사다리 앞을 비운다
    d = np.subtract(*WALL[::-1]); d = d / np.hypot(*d); n = np.array([d[1], -d[0]]); room = berth().buffer(.1)
    for s in np.arange(12., 284, 2.5):
        m = np.array(WALL[0]) + d * s + n * (APRON + .75 + 2.5)
        if room.contains(strip(s - 1.25, s + 1.25, APRON, APRON + 9)) and not any(a < s < b for a, b in (*GANGS, *HUTS)): out.append((m, n, 2.5, 5., "quay"))
    clear = precinct.isles().buffer(1.2).union(shapely.unary_union([q[5] for q in precinct.stalls()])); mine = [q[:5] for q in precinct.stalls()] + precinct.lot_stalls() + precinct.beside(); out = [q for q in out if q[4] != "lot" or Point(q[0]).buffer(1.6).disjoint(clear)]
    return out + [(m, h, 2.5, 5., "quay") for m, h, _ in inner_stalls()] + [q[:5] for q in shoreway.stalls()] + mine


@cache
def pits():
    """중앙로 보도의 네모난 나무 자리 [(가운데, 네모)]. 갓돌과 보도 사이의 산울타리 띠에 9m마다."""
    out = []; X = crossings(); nodes = [Point(p) for p in junctions()]
    for r, l in lines():
        if r["id"] != BOULEVARD: continue
        for side in (-1, 1):
            for s in np.arange(5., l.length - 4, 9.):
                a, b = (np.array(l.interpolate(s + e).coords[0]) for e in (-.5, .5)); d = (b - a) / np.hypot(*(b - a)); n = np.array([-d[1], d[0]]) * side; c = (a + b) / 2 + n * (r["width"] / 2 + .2 + VERGE / 2)      # 들머리에서는 보도블록에 뚫린 네모 자리, 그 너머에서는 산울타리 띠 안이다
                if any(p.distance(Point(c)) < 15 for p in nodes) or any(np.hypot(*(c - o[0])) < 11 for o in X): continue
                out.append((c, Polygon([c + d * u * .75 + n * v * .62 for u, v in ((-1, -1), (1, -1), (1, 1), (-1, 1))])))
    return out


def paving(foot, near):
    """건물 둘레와 길가의 보도. foot = 캠퍼스 건물의 바닥, near = 캠퍼스의 범위. 중앙로의 보도는 넓고 나무 자리가 뚫려 있다."""
    wide = shapely.unary_union([l.buffer(r["width"] / 2 + WALK, cap_style="flat") for r, l in lines() if r["id"] == BOULEVARD]); gate = shapely.unary_union([*[Point(p).buffer(13) for p in junctions()], *[Point(c).buffer(w / 2 + 3.2) for c, _, w in crossings()]]); strip_ = shapely.unary_union([l.buffer(r["width"] / 2 + VERGE, cap_style="flat") for r, l in lines() if r["id"] == BOULEVARD]).difference(gate).difference(precinct.paved_kerb()); road = drive().union(sunk()); return shapely.unary_union([foot.buffer(3.5), road.buffer(2.4), wide, precinct.plaza()]).intersection(near).difference(shapely.unary_union([road, precinct.isles(), precinct.verge(), strip_, shoreway.paved(), beachway(8.), *[q for _, q in pits()]]))
