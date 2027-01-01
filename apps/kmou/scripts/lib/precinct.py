"""교정의 가운데와 남쪽: OSM에 없거나 어긋난 길, 직각 주차 줄, 태양광 지붕의 주차장, 길가의 나란한 칸, 잔디 섬, 나무를 심는 줄, 보도의 색.

로드뷰를 자리마다 보고 적었다(campus/refs/ledger-street.md). 길의 폭과 칸은 로드뷰의 화소에서 쟀고, 태양광 지붕, 잔디 섬, 공학2관 북쪽 주차장, 솔숲의 자리는 카카오맵 스카이뷰의 어림이다(10m 안팎까지 틀린다).
좌표는 three의 x, z로 적고 쓸 때 로컬 m(동, 북)로 바꾼다. 땅, 노면의 그림, 소품, 나무가 같은 것을 읽는다. 물가의 길은 lib/shoreway.py가 맡는다.
"""
import math
from functools import cache

import numpy as np
import shapely
from rotary import ISLAND
from cover import BOULEVARD
from shapely.geometry import LineString, Point, Polygon, box
from webfmt import E0, N0

EAST, HALL, LAB, PORCH = "east-way", "hall-way", "lab-way", "porch-way"      # 도서관~체육관의 넓은 길, 레포츠센터와 아산관 사이, 공학2관의 북쪽
SHIFT = 3.                                                # OSM의 줄은 실제 길의 가운데보다 3m 서쪽에 있다(로드뷰 두 자리에서 잰 가운데 줄)
WIDTHS = {EAST: 8., "w455997160": 7., "w455997167": 6.6, "w455997169": 6.}
ISLE, RING = 6.7, 12.3                                    # 로터리 섬의 반지름과 그 둘레를 도는 길의 바깥 반지름. 동서남북 어디서 재도 같아 원이다
# 직각 주차 줄: (길, 어느 쪽(+1 = 적은 차례로 갈 때 왼쪽), 시작, 끝). 시작과 끝은 길에 내린 점이다
ROWS = [(EAST, -1, (-112., 262.), (-143., 208.)), (EAST, -1, (-176., 150.), (-205., 99.)), (EAST, 1, (-112., 262.), (-137., 219.)), (HALL, -1, (-163., 312.), (-131., 374.)), (HALL, 1, (-163., 310.), (-148., 340.))]
DEPTH, PITCH = 5., 2.5
BESIDE = [("w455997160", (-217., 328.), (-281., 363.), 1), ("w455997160", (-160., 297.), (-123., 277.), -1), ("w455997169", (-110., 281.), (-95., 304.), 1)]      # 길가의 나란한 칸: (길, 시작, 끝, 어느 쪽(+1 = 적은 차례로 갈 때 왼쪽))
LOT = [(-347.5, 351.), (-310.4, 331.), (-318., 316.4), (-355., 336.5)]      # 공학2관 북쪽의 주차장
CARPORTS = [((-161.2, 231.), (-151.8, 248.2), 7.6), ((-158.7, 255.), (-150.2, 270.4), 6.4), ((-138.8, 245.), (-130.4, 260.4), 6.4)]      # 본부 동쪽 주차장의 태양광 지붕: 긴 쪽의 두 끝(가운데 줄)과 폭
ISLES = [(-149.6, 314.1, 2.3), (-143.6, 325.7, 2.3), (-137.9, 337., 2.3), (-132.8, 350., 2.2), (-155.3, 303.2, 1.8), (-139., 299.5, 2.2), (-127., 290., 2.2), (-117.5, 309., 1.9), (-121., 326., 1.9)]      # 체육관 앞 주차장의 잔디 섬(x, z, 반지름). 소나무가 선다
# 가로수와 줄나무: (간격, 수종, 점들). 수종 juniper는 깎은 잎 토막을 겹쳐 세운 층진 향나무다
PLANTING = [(7.4, "cherry", [(-324.2, 293.), (-297., 277.6)]), (7.4, "cherry", [(-286., 271.3), (-275., 265.2)]), (8.2, "cherry", [(-315.5, 257.), (-288., 241.2)]), (11., "pine", [(-312.5, 252.6), (-290., 239.8)]), (6.2, "pine", [(-189.3, 91.), (-160.3, 143.5)]), (6.4, "pine", [(-124., 207.), (-98.2, 250.)]), (7.5, "cherry", [(-148.5, 219.5), (-122., 265.5)]), (4.6, "juniper", [(-170.3, 318.5), (-153.3, 350.)]), (4.8, "juniper", [(-349.6, 372.), (-341.8, 385.6)]), (4.4, "juniper", [(-323.9, 423.3), (-310., 448.7)]), (5.5, "juniper", [(-343., 218.5), (-360.5, 230.5)]), (30., "juniper", [(-375.5, 219.), (-373.9, 220.4)]), (5.2, "juniper", [(-160.5, 31.), (-139.3, 19.2)]), (3.8, "juniper", [(-8.2, -142.4), (2.6, -153.2)]), (3.6, "juniper", [(-45.2, 12.7), (-55.2, 17.6)]), (7.3, "juniper", [(-304.7, 344.5), (-317.5, 351.4)]), (7.9, "juniper", [(-331.1, 358.8), (-338.2, 362.6)]), (4.4, "round", [(-240.5, 247.5), (-233.5, 250.5), (-228.5, 262.), (-222., 281.5)]),
            (8.5, "pine", [(-208., 333.), (-224., 342.)]), (8.5, "pine", [(-247., 355.), (-283., 375.5)]), (7.5, "cherry", [(-345., 351.7), (-309., 332.2)]), (8., "cherry", [(-348., 333.), (-319., 317.)]), (5.4, "pine", [(-112., 347.), (-84.5, 334.)]), (7., "pine", [(-121., 345.), (-113., 357.)]), (8.5, "pine", [(-283.5, 169.), (-262., 157.)]), (7.5, "cherry", [(-246., 149.), (-212., 131.)]), (5., "round", [(-172.2, 296.2), (-122.8, 269.6)]), (7., "pine", [(-205., 306.5), (-181., 293.5)]), (4.6, "pine", [(-118.5, 283.), (-103., 310.)]), (5.2, "pine", [(-122., 288.), (-108., 313.)]), (5.5, "pine", [(-93., 309.), (-84., 314.5)])]
DASHED = (HALL, LAB, "w455997167")      # 가운데가 노란 점선인 길
PLAIN = (EAST, HALL, LAB, PORCH, "w455997160", "w455997167", "w455997169", "w470919833", "w470919834", "w463039472")      # 경계석 곁에 노란 줄이 없는 길
SKIP = (EAST, HALL, LAB, PORCH, "w455997160", "w455997169", "w470919833", "w470919834", "w463039472")      # 12m마다 벚나무를 세우지 않는 길
WOOD = [(-297., 188.), (-199., 137.), (-184., 160.), (-184., 190.), (-240., 222.), (-246., 196.), (-262., 190.), (-262., 226.), (-272., 232.)]      # 가운데 마당의 솔숲. 남서쪽과 오솔길 둘레는 비었다
GREY = [(-360., 384.), (-360., 345.), (-300., 313.), (-262., 335.), (-243., 318.), (-222., 318.), (-128., 268.), (-146., 228.), (-134., 218.), (-200., 88.), (-170., 70.), (20., 300.), (20., 385.), (-300., 500.)]      # 보도가 잿빛 블록인 곳
PLAZA = [(-224., 95.), (-201.5, 131.), (-186., 124.5), (-206.5, 88.)]      # 도서관 신관의 벽에서 길까지 이어진 포장

xy = lambda p: np.array([p[0] + E0, N0 - p[1]])
ring = lambda P: Polygon([xy(p) for p in P]).buffer(0)
ISLAND_ = np.array(ISLAND)


def ways(roads):
    """campus/osm/roads.json의 길을 로드뷰에 맞춘다: 동쪽 길을 떼어 옮기고, 없던 두 길을 넣고, 폭을 고친다. 점을 나눠 쓰던 길들은 함께 옮겨 이어진 채로 둔다."""
    if any(r["id"] == EAST for r in roads): return roads
    near = lambda p, q: math.hypot(p[0] - q[0], p[1] - q[1]) < 1.2; out = []; moved = {}; a, b = xy((-106., 267.)), xy((-213., 81.)); n = np.array([(b - a)[1], -(b - a)[0]]) / np.hypot(*(b - a))
    for r in roads:
        if r["id"] != "w455997162": out.append(r); continue
        P = r["pts"][0]; i, j = (next(k for k, p in enumerate(P) if near(p, q)) for q in (a, b)); i, j = sorted((i, j)); own = P[i:j + 1]; rest = [q for q in (P[:i + 1], P[j:]) if len(q) > 1]; east = []
        for k, p in enumerate(own):
            s = SHIFT * min(1., min(k, len(own) - 1 - k) / 2); q = [round(p[0] + n[0] * s, 2), round(p[1] + n[1] * s, 2), *p[2:]]; east.append(q); moved[tuple(p[:2])] = q
        out += [dict(r, pts=rest + r["pts"][1:]), dict(r, id=EAST, pts=[east])]
    out = [r if r["id"] == EAST else dict(r, pts=[[moved.get(tuple(p[:2]), p) if r["id"] in ("w761589254", "w761589255", "w761589256", "w463039472") else p for p in q] for q in r["pts"]]) for r in out]
    def vertex(at, ids): return min((p for r in out if r["id"] in ids for q in r["pts"] for p in q), key=lambda p: math.hypot(p[0] - xy(at)[0], p[1] - xy(at)[1]))
    def split(at, rid):
        """길의 줄에 점 하나를 끼운다. 새 길이 여기서 갈라진다."""
        r = next(r for r in out if r["id"] == rid); q = Point(xy(at)); best = min(((LineString([u[:2], v[:2]]).distance(q), i, k) for i, P in enumerate(r["pts"]) for k, (u, v) in enumerate(zip(P, P[1:])))); _, i, k = best; P = r["pts"][i]; L = LineString([P[k][:2], P[k + 1][:2]]); c = L.interpolate(L.project(q)); t = L.project(q) / L.length; p = [round(c.x, 2), round(c.y, 2), *[round(u + (v - u) * t, 2) for u, v in zip(P[k][2:], P[k + 1][2:])]]; r["pts"][i] = P[:k + 1] + [p] + P[k + 1:]; return p
    deep = lambda p, z: [round(float(v), 2) for v in xy(p)] + ([z] if z is not None else []); h0 = split((-167.4, 301.3), "w455997160"); h1 = vertex((-115., 401.), ("w470920141",)); z = h0[2] if len(h0) > 2 else None
    out.append(dict(id=HALL, kind="service", width=6.6, bridge=False, pts=[[h0, *[deep(p, z) for p in ((-160.7, 311.3), (-143.3, 345.1), (-126., 378.8))], h1]])); l0 = vertex((-360., 365.), ("w470919835",)); l1 = vertex((-289., 332.), ("w470919833",)); out.append(dict(id=LAB, kind="service", width=6., bridge=False, pts=[[l0, deep((-351.5, 360.), z), deep((-301.6, 333.3), z), l1]]))
    out.append(dict(id=PORCH, kind="service", width=6.6, bridge=False, pts=[[vertex((-319.2, 274.3), (BOULEVARD,)), *[deep(p, None if z is None else z) for p in ((-323.6, 266.), (-329., 256.), (-331.5, 251.5))]]]))      # 중앙로에서 공학1관 현관 앞마당으로 드는 길(로드뷰 1202714996, 스카이뷰)
    return [dict(r, width=WIDTHS.get(r["id"], r["width"])) for r in out]


@cache
def _lines():
    import street
    return {r["id"]: l for r, l in sorted(street.lines(), key=lambda q: q[1].length)}


def along(rid, p, q):
    """길 rid를 p에서 q까지 따라가는 [(점, 방향, 왼쪽 수직)]을 주는 함수와 길이."""
    l = _lines()[rid]; a, b = l.project(Point(xy(p))), l.project(Point(xy(q))); s = 1 if b > a else -1
    def at(t): u = a + s * t; c, e = (np.array(l.interpolate(np.clip(u + d, 0, l.length)).coords[0]) for d in (-.5, .5)); d = (e - c) / np.hypot(*(e - c)) * s; return np.array(l.interpolate(u).coords[0]), d, np.array([-d[1], d[0]])
    return at, abs(b - a)


@cache
def stalls():
    """직각 주차 칸 [(가운데, 차 머리 방향, 폭, 길이, 갈래)]."""
    import street
    out = []; built = shapely.unary_union([street.poly(b["outline"]) for b in street.J("buildings")["buildings"]]); way = street.drive()
    for rid, side, p, q in ROWS:
        at, L = along(rid, p, q); w = next(r["width"] for r, _ in street.lines() if r["id"] == rid) / 2
        for t in np.arange(PITCH / 2, L, PITCH):
            c, d, n = at(t); m = c + n * side * (w + DEPTH / 2 + .05); box_ = Polygon([m + d * u * PITCH / 2 + n * v * DEPTH / 2 for u, v in ((-1, -1), (1, -1), (1, 1), (-1, 1))])
            if box_.distance(built) > 1. and box_.buffer(-.25).disjoint(way): out.append((m, n * side, PITCH, DEPTH - .1, "perp", box_))
    return out


@cache
def _beside():
    import street
    out, floor = [], []
    for rid, p, q, side in BESIDE:
        at, L = along(rid, p, q); w = next(r["width"] for r, _ in street.lines() if r["id"] == rid) / 2; n = max(1, int(L // 5.9)); edge = [[at(t)[0] + at(t)[2] * side * (w + o) for t in np.linspace(a, L - a, 2 * n + 1)] for o, a in ((-.05, 0), (2.25, 1.4))]; floor.append(Polygon([*edge[0], *edge[1][::-1]]).buffer(0))
        for i in range(n): c, d, v = at(L / n * (i + .5)); out.append((c + v * side * (w + 1.1), d, 2.1, L / n, "bay"))
    return out, floor


def beside(): return _beside()[0]


@cache
def isles():
    """노면 가운데의 잔디 섬: 로터리와 주차장의 소나무 섬."""
    return shapely.unary_union([Point(ISLAND_).buffer(ISLE, quad_segs=16), *[Point(xy((x, z))).buffer(r, quad_segs=3) for x, z, r in ISLES]])


@cache
def surface():
    """더하는 노면: 직각 칸, 로터리를 도는 길, 공학2관 북쪽의 주차장."""
    return shapely.unary_union([*[q[5].buffer(.06, join_style="mitre") for q in stalls()], *_beside()[1], Point(ISLAND_).buffer(RING, quad_segs=24), ring(LOT)])


@cache
def verge():
    """로터리를 도는 길의 바깥 갓돌과 산울타리가 선 띠. 보도는 그 너머에 있다."""
    return Point(ISLAND_).buffer(RING + 1.9, quad_segs=24).difference(Point(ISLAND_).buffer(RING - .5, quad_segs=24))


def fore():
    """중앙로의 들머리에서 보도가 갓돌에 바로 닿는 자리(로드뷰 1202714996, 1202715004, 1202715008): 남쪽은 도서관으로 가는 길까지, 북쪽은 공학1관 마당의 길까지다.
    그 너머는 갓돌 쪽이 산울타리 띠다. 반환: [(쪽(+1 = 북), 시작, 끝)], 중앙로의 줄."""
    import street
    r, l = max(((r, l) for r, l in street.lines() if r["id"] == street.BOULEVARD), key=lambda q: q[1].length); at = lambda x, z: l.project(Point(xy((x, z)))); flip = l.coords[0][0] > l.coords[-1][0]; L = l.length
    ends = [(-1, at(-272., 247.5)), (1, at(-319.2, 274.3))]
    return [(-s if flip else s, *((L - (L - e), L) if flip else (0., e))) for s, e in ends], l, r["width"]


@cache
def paved_kerb():
    """그 자리의 갓돌에서 띠의 폭까지."""
    import street
    runs, l, w = fore(); return shapely.unary_union([shapely.ops.substring(l, a, b).buffer(side * (w / 2 + street.VERGE), single_sided=True) for side, a, b in runs])


def hedgerow(walk, drive):
    """중앙로의 갓돌 바로 안쪽에서 산울타리가 이어지는 자리. 보도가 찻길에 닿는 곳(갈림길, 횡단보도)은 빠진다."""
    import street
    return shapely.unary_union([l.buffer(r["width"] / 2 + street.VERGE, cap_style="flat") for r, l in street.lines() if r["id"] == street.BOULEVARD]).difference(paved_kerb()).difference(drive.buffer(.3)).difference(walk.buffer(.25))


@cache
def plaza(): return ring(PLAZA)


@cache
def grey(): return ring(GREY).union(plaza().buffer(6))


def lot_stalls():
    """공학2관 북쪽 주차장의 두 줄."""
    a, b, c, d = (xy(p) for p in LOT); u = (b - a) / np.hypot(*(b - a)); v = (d - a) - u * ((d - a) @ u); D = np.hypot(*v); v /= D; P = ring(LOT).buffer(-.2); out = []
    for o in (2.6, D - 2.6):
        for s in np.arange(1.5, np.hypot(*(b - a)) + 4, PITCH):
            m = a + u * s + v * o; q = Polygon([m + u * i * 1.25 + v * j * 2.4 for i, j in ((-1, -1), (1, -1), (1, 1), (-1, 1))])
            if P.contains(q): out.append((m, v, PITCH, 4.9, "perp"))
    return out
