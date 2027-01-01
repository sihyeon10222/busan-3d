"""2025년의 로드뷰를 보고 그 건물에만 있는 모양을 짓는다: 물가 쪽 건물(해양과학기술관, 공동실험관, 보트보관실, 아라관, 대강당)과 다솜관.

대조표(campus/inventory.json)의 style.extra에 {"kind": "n_이름", ...}으로 적으면 mass.extras가 아래 KINDS에서 찾아 부른다. 함수의 꼴은 mass.py와 같다: f(m, sp, q, far).
벽의 자리는 벽을 따른 m(x), 벽에서 밖으로 m(y), 터에서 잰 높이 m(z)다. 본 자리와 치수는 campus/refs/ledger-north.md에 적는다.
"""
import math

import numpy as np
from letters import plate
from mass import edge_of, look
from mesh import Frame, Z
from panes import pane
from shapely.geometry import LineString, Point, Polygon, box

GLASS, FRAME = (1.1, 1.75, 2.1), (.05, .052, .056)


def cut(a, b, holes):
    """구간 [a, b]에서 holes의 구간들을 뺀 나머지."""
    out = []; x = a
    for u, v in sorted(holes):
        if u > x: out.append((x, min(u, b)))
        x = max(x, v)
        if x >= b: break
    return out + ([(x, b)] if x < b else [])


def lining(m, sp, q, far):
    """벽의 한 네모를 다른 마감으로 덮는다. 창은 비운다. step이 있으면 그 간격으로 살을 세우거나(rib="v") 눕힌다(rib="h"): 짙은 나무 살 벽, 가로 판 벽."""
    e = edge_of(sp, q["edge"]); F = e["F"]; z0 = sp["z0"]; x, z = tuple(q["x"]), (z0 + q["z"][0], z0 + q["z"][1]); y = q.get("y", .03); k = dict(tint=look(sp, q)["tint"]); mat = look(sp, q)["mat"]; H = [h for lv in e["holes"] for h in lv if h[0] < x[1] and h[1] > x[0] and h[2] < z[1] and h[3] > z[0]]; door = sp["door"]
    if door and door[0] == e["i"]: H.append((door[1] - 1.3, door[1] + 1.3, z0 - 1, z0 + 2.9))
    m.wall(F, x, z, y, H, mat, **k)
    if far or not q.get("step"): return
    w, d, p = q.get("w", .09), q.get("d", .06), q["step"]; rib = dict(tint=tuple(q.get("rib_tint", k["tint"])))
    if q.get("rib", "h") == "v":
        for u in np.arange(x[0] + p / 2, x[1], p):
            for a, b in cut(*z, [(h[2] - .05, h[3] + .05) for h in H if h[0] - .04 < u < h[1] + .04]): m.box(F, (u - w / 2, u + w / 2), (y, y + d), (a, b), mat, faces="xXY", **rib)
    else:
        for v in np.arange(z[0] + p / 2, z[1], p):
            for a, b in cut(*x, [(h[0] - .05, h[1] + .05) for h in H if h[2] - .04 < v < h[3] + .04]): m.box(F, (a, b), (y, y + d), (v - w / 2, v + w / 2), mat, faces="YzZ", **rib)


def boxes(m, sp, q, far):
    """벽 자리표의 상자들 [[x0, x1, y0, y1, z0, z1], ...]. 기둥, 이마판, 차양, 발코니처럼 네모난 것은 다 이것으로 짓는다."""
    F = edge_of(sp, q["edge"])["F"]; z0 = sp["z0"]; k = look(sp, q)
    for a, b, c, d, u, v in q["at"]: m.box(F, (a, b), (c, d), (z0 + u, z0 + v), k["mat"], faces=q.get("faces", "xXyYzZ"), tint=k["tint"])


def curtain(m, sp, q, far):
    """유리벽: 벽에서 y만큼 나온 상자(옆면까지 유리)에 세로 살 cols칸, 가로 살 rows[(높이, 갈래)]. 갈래 g = 유리, p = 흰 판. 승강기탑, 로비, 계단실에 쓴다."""
    F = edge_of(sp, q["edge"])["F"]; z0 = sp["z0"]; (a, b), (y0, y1), (u, v) = q["x"], q.get("y", (0, .1)), (z0 + q["z"][0], z0 + q["z"][1]); glass = tuple(q.get("glass", GLASS)); fr = dict(tint=tuple(q.get("frame", FRAME))); n = q["cols"]; rows = q.get("rows") or [(1.9, "g")]; panel = tuple(q.get("panel", (1.0, 1.06, 1.06))); zs = [u]; kinds = []
    i = 0
    while zs[-1] < v - .05: h, g = rows[i % len(rows)]; zs.append(min(v, zs[-1] + h)); kinds.append(g); i += 1
    for c, d, g in zip(zs[:-1], zs[1:], kinds):
        mat, t = ("window_far", glass) if g == "g" else ("plastic_white", panel); m.rect(F, (a, b), (c, d), y1, mat, 1, tint=t)
        if y1 - y0 > .3:
            for x, s in ((a, -1), (b, 1)): m.side(F, (y0, y1), (c, d), x, mat, s, tint=t)
    if y1 - y0 > .3: m.flat(F, (a, b), (y0, y1), v, "roof_gray", 1)
    if far: return
    t = q.get("bar", .07) / 2
    for i in range(n + 1): x = a + (b - a) * i / n; m.box(F, (x - t, x + t), (y1, y1 + .07), (u, v), "paint_color", faces="xXY", **fr)
    for z in zs: m.box(F, (a, b), (y1, y1 + .06), (max(u, z - t), min(v, z + t) if z < v else v + t), "paint_color", faces="YzZ", **fr)
    if y1 - y0 > .6:
        k = max(1, round((y1 - y0) / 1.4))
        for x, s in ((a, -1), (b, 1)):
            for j in range(k): y = y0 + (y1 - y0) * j / k; m.box(F, (x - .05, x + .05), (y - t, y + t), (u, v), "paint_color", faces="xXyY", **fr)
            for z in zs: m.box(F, (x - .05, x + .05), (y0, y1), (max(u, z - t), z + t), "paint_color", faces="xXzZ", **fr)


def frames(m, sp, q, far):
    """벽 앞에 선 문틀 꼴의 기둥과 보. xs = 기둥의 자리, beams = 보의 높이."""
    F = edge_of(sp, q["edge"])["F"]; z0 = sp["z0"]; w, d = q.get("w", .4), q.get("d", .7); y = q.get("y", 0.); k = dict(tint=look(sp, q)["tint"]); mat = look(sp, q)["mat"]; X = q["xs"]; top = q["top"]
    for x in X: m.box(F, (x - w / 2, x + w / 2), (y, y + d), (z0 - .3, z0 + top), mat, faces="xXyYZ", **k)
    for z in q.get("beams", []): m.box(F, (X[0], X[-1]), (y + .02, y + d - .02), (z0 + z - q.get("h", .45), z0 + z), mat, faces="yYzZ", **k)


def brows(m, sp, q, far):
    """층마다 벽에서 내민 짙은 차양 띠와 그것을 받치는 받침쇠(해양과학기술관의 북쪽 면)."""
    F = edge_of(sp, q["edge"])["F"]; z0 = sp["z0"]; a, b = q["x"]; d, h = q.get("d", .9), q.get("h", .85); k = look(sp, q)
    for z in q["zs"]:
        m.box(F, (a, b), (d - .12, d), (z0 + z, z0 + z + h), k["mat"], faces="xXyYzZ", tint=k["tint"]); m.flat(F, (a, b), (0, d), z0 + z + h * .5, k["mat"], 1, tint=k["tint"]); m.flat(F, (a, b), (0, d), z0 + z + h * .5 - .04, k["mat"], -1, tint=k["tint"])
        if not far:
            for x in np.arange(a + .6, b, 1.2): m.beam(F.p(x, 0, z0 + z - .55), F.p(x, d - .1, z0 + z + .08), .05, .05, "steel_gray", tint=(1.6, 1.6, 1.6))
    if not far:
        for x in q.get("posts", []): m.box(F, (x - .12, x + .12), (.02, .3), (z0, z0 + q["zs"][-1]), "paint_white", faces="xXY", tint=(.72, .74, .76))


def decks(m, sp, q, far):
    """층마다의 발코니: 바닥판과 흰 살 난간. round면 반지름 r의 반원(다솜관)."""
    F = edge_of(sp, q["edge"])["F"]; z0 = sp["z0"]; k = look(sp, q); a, b = q["x"]; d = q["d"]; c = (a + b) / 2; n = 8 if far else 18
    for z in q["zs"]:
        if q.get("round"):
            r = (b - a) / 2; P = [(c + math.cos(t) * r, d - r + math.sin(t) * r) for t in np.linspace(0, math.pi, n + 1)] if d > r else [(c + math.cos(t) * r, math.sin(t) * d) for t in np.linspace(0, math.pi, n + 1)]; P = [(b, 0.), *P, (a, 0.)] if d > r else P
            for (x0, y0), (x1, y1) in zip(P[:-1], P[1:]):
                nr = F.X * (y1 - y0) - F.Y * (x1 - x0); m.quad([F.p(x0, y0, z0 + z - .25), F.p(x1, y1, z0 + z - .25), F.p(x1, y1, z0 + z + 1.05), F.p(x0, y0, z0 + z + 1.05)], k["mat"], nr, tint=k["tint"]); m.quad([F.p(x0, y0, z0 + z - .25), F.p(x1, y1, z0 + z - .25), F.p(x1, y1, z0 + z + 1.05), F.p(x0, y0, z0 + z + 1.05)], k["mat"], -nr, tint=k["tint"])
                for v, s in ((z - .25, -1), (z, 1)): m.quad([F.p(c, 0, z0 + v), F.p(x0, y0, z0 + v), F.p(x1, y1, z0 + v), F.p(x1, y1, z0 + v)], k["mat"], Z * s, tint=k["tint"])
                if not far: m.beam(F.p(x0, y0, z0 + z + 1.28), F.p(x1, y1, z0 + z + 1.28), .05, .05, "steel_gray", tint=(1.5, 1.6, 2.)); m.beam(F.p(x0, y0, z0 + z + 1.05), F.p(x0, y0, z0 + z + 1.28), .03, .03, "steel_gray")
            continue
        m.box(F, (a, b), (0, d), (z0 + z - .22, z0 + z), k["mat"], tint=k["tint"])
        for x, y0, y1 in ((a + .04, 0, d), (b - .04, 0, d)): m.beam(F.p(x, y0, z0 + z + 1.08), F.p(x, y1, z0 + z + 1.08), .05, .05, "plastic_white")
        m.beam(F.p(a, d - .05, z0 + z + 1.08), F.p(b, d - .05, z0 + z + 1.08), .06, .06, "plastic_white")
        if not far:
            for x in np.arange(a + .1, b, .24): m.box(F, (x - .018, x + .018), (d - .07, d - .03), (z0 + z, z0 + z + 1.06), "plastic_white", faces="xXyY")


def canopy(m, sp, q, far):
    """기둥에 얹힌 기운 철골 지붕: 벽 자리표의 네모(x, y)를 z = [y0에서의 높이, y1에서의 높이]로 덮고, 밑에 보와 서까래가 드러난다."""
    F = edge_of(sp, q["edge"])["F"]; z0 = sp["z0"]; (a, b), (c, d), (u, v) = q["x"], q["y"], q["z"]; t = q.get("t", .22); k = look(sp, q); at = lambda x, y, dz=0.: F.p(x, y, z0 + u + (v - u) * (y - c) / (d - c) + dz)
    m.quad([at(a, c), at(b, c), at(b, d), at(a, d)], k["mat"], Z, tint=k["tint"]); m.quad([at(a, c, -.06), at(b, c, -.06), at(b, d, -.06), at(a, d, -.06)], k["mat"], -Z, tint=k["tint"]); steel = dict(tint=tuple(q.get("steel", (2.4, 2.45, 2.5))))
    for p, r in (((a, c), (b, c)), ((b, c), (b, d)), ((b, d), (a, d)), ((a, d), (a, c))): m.beam(at(*p, -t / 2), at(*r, -t / 2), .14, t + .1, "steel_gray", **steel)
    if not far:
        for x in np.linspace(a, b, max(3, round((b - a) / 2.6)))[1:-1]: m.beam(at(x, c, -.2), at(x, d, -.2), .12, .24, "steel_gray", **steel)
        for y in np.arange(c + .5, d, .6): m.beam(at(a, y, -.1), at(b, y, -.1), .05, .07, "steel_gray", tint=(.6, .6, .6))
    for x, y in q.get("posts", []): m.cyl(F, (x, y), (z0 - .4, z0 + u + (v - u) * (y - c) / (d - c) - .2), .12, "steel_gray", n=8 if far else 12, **steel)


def podium(m, sp, q, far):
    """탑 앞으로 나온 낮은 단(아라관의 주차장 위). ring = three 좌표의 [x, z] 고리(반시계가 아니어도 된다), z = [밑, 위], posts = 밑을 받치는 기둥의 간격, win = [폭, 높이, 밑, 간격]."""
    from webfmt import E0, N0
    P = Polygon([(x + E0, N0 - z) for x, z in q["ring"]]).buffer(0); R = np.array(P.exterior.coords[:-1]); R = R if P.exterior.is_ccw else R[::-1]; z0 = sp["z0"]; u, v = z0 + q["z"][0], z0 + q["z"][1]; k = look(sp, q); body = sp["poly"].buffer(.3); w, h, s, step = q.get("win", (1.9, 1.7, 1.2, 3.3)); import mapbox_earcut as earcut
    for i in range(len(R)):
        a, b = R[i], R[(i + 1) % len(R)]; L = float(np.hypot(*(b - a))); F = Frame((*a, 0), b - a)
        if body.contains(LineString([a, b]).interpolate(.5, normalized=True)) or L < .2: continue
        n = int((L - 1.2) // step) if L > w + 1.5 else 0; H = [((L - n * step) / 2 + step * (j + .5) - w / 2, (L - n * step) / 2 + step * (j + .5) + w / 2, u + s, u + s + h) for j in range(n)]; m.wall(F, (0, L), (u, v), 0, H, k["mat"], tint=k["tint"]); m.rect(F, (0, L), (v - .9, v), -.25, k["mat"], -1, tint=k["tint"]); m.flat(F, (0, L), (-.25, .05), v, "stone_sill", 1, tint=(1.5, 1.5, 1.5))
        for g in H:
            pane(m, F, g, -.12 if not far else .02, tuple(q.get("glass", (.3, .62, .6))))
            if not far: m.reveal(F, g, (-.14, 0), k["mat"], tint=k["tint"]); m.box(F, ((g[0] + g[1]) / 2 - .03, (g[0] + g[1]) / 2 + .03), (-.12, -.06), (g[2], g[2] + h * .35), "plastic_white", faces="xXY"); m.box(F, (g[0], g[1]), (-.12, -.06), (g[2] + h * .35 - .03, g[2] + h * .35 + .03), "plastic_white", faces="YzZ")
        if q.get("posts"):
            for x in np.arange(.5, L, L / max(1, round(L / q["posts"])) - .001): m.box(F, (x - .35, x + .35), (-.75, -.05), (z0 - .4, u), k["mat"], faces="xXyY", tint=k["tint"])
        if q.get("rail") and not far:
            for z in (.35, .7, 1.05): m.beam(F.p(0, -.15, v + z), F.p(L, -.15, v + z), .04, .04, "alu_silver")
            for x in np.arange(0, L, 1.8): m.beam(F.p(x, -.15, v), F.p(x, -.15, v + 1.05), .04, .04, "alu_silver")
    for zz, r, mat, t in ((u, -1, "metal_panel", (1.1, 1.08, 1.02)), (v - .9, 1, "concrete_slab", (1.2, 1.2, 1.2))):
        for g in earcut.triangulate_float64(R, np.array([len(R)], dtype=np.uint32)).reshape(-1, 3): p = [(*R[j], zz) for j in g]; m.quad([*p, p[2]], mat, Z * r, tint=t)


def hall(m, sp, q, far):
    """대강당: 포물선 아치가 앞뒤로 길게 이어진 껍질. 회전 교차로를 보는 앞면은 흰 벽인데 왼쪽에 모서리가 둥근 큰 유리, 오른쪽 아래는 잿빛 벽돌이고, 가운데에 베이지색 차양과 높은 돌계단이 있다."""
    e = edge_of(sp, q["edge"]); F, L = e["F"], e["L"]; D = q["depth"]; z0 = sp["z0"]; H = q["h"]; la, lb = q["leg"]; n = 16 if far else 44; c = (L + lb - la) / 2; a = (L + la + lb) / 2; white = dict(tint=(1.36, 1.35, 1.33)); k = look(sp, q)
    line = lambda s, dz=0.: [(c + a * s * u, z0 - .5 + (H + dz) * (1 - abs(u) ** 2.2)) for u in np.linspace(-1, 1, n + 1)]; A = line(1.)
    for (x0, za), (x1, zb) in zip(A[:-1], A[1:]):
        nr = np.cross(F.Y, F.X * (x1 - x0) + Z * (zb - za)); nr = nr * (1 if nr[2] > 0 else -1); far_end = .97; p = lambda x, z, y, s=1.: F.p(c + (x - c) * s, y, z0 + (z - z0) * s); m.quad([p(x0, za, -D, far_end), p(x1, zb, -D, far_end), F.p(x1, 1.6, zb), F.p(x0, 1.6, za)], k["mat"], nr, tint=k["tint"], uv=[(x0, 0), (x1, 0), (x1, D), (x0, D)]); m.quad([F.p(x0, .2, za - .35), F.p(x1, .2, zb - .35), F.p(x1, 1.6, zb - .02), F.p(x0, 1.6, za - .02)], "stucco", -nr, **white)
    zone = Polygon(A).intersection(box(-99, z0 - .5, 999, 999)); rim = zone.difference(Polygon(line(.955, -.75)).buffer(0)); body = zone
    lens = box(c - a * .8, z0 + 4.9, c - a * .06, z0 + H - 1.5).intersection(Polygon(line(.9, -1.3)).buffer(0)).buffer(-1.5).buffer(1.5, quad_segs=3 if far else 10); gray = box(c + a * .18, z0 - .5, 99, z0 + H * .62).intersection(body); dx = sp["door"][1] if sp["door"] and sp["door"][0] == q["edge"] else c; up = q["up"]; foyer = box(dx - 5.4, z0 - .5, dx + 5.4, z0 + 3.4); solid = body.difference(lens).difference(foyer).difference(gray)
    plate(m, F, rim, 1.6, "stucco", 1, **white); plate(m, F, solid, .25, "stucco", 1, **white); plate(m, F, gray.difference(foyer), .3, "tile_beige", 1, tint=(.72, .76, .8)); plate(m, F, lens, .05, "window_far", 1, tint=(2.2, 3.2, 3.6)); plate(m, F, Polygon([(c + (x - c) * .97, z0 + (z - z0) * .97) for x, z in A]), -D, "stucco", -1, **white)
    if not far:
        x0, za, x1, zb = lens.bounds
        for x in np.arange(x0 + 1.2, x1 - .3, 1.25): g = LineString([(x, za), (x, zb)]).intersection(lens); m.box(F, (x - .035, x + .035), (.05, .12), (g.bounds[1], g.bounds[3]), "plastic_white", faces="xXY")
        for z in np.arange(za + 1.1, zb - .3, 1.15): g = LineString([(x0, z), (x1, z)]).intersection(lens); m.box(F, (g.bounds[0], g.bounds[2]), (.05, .12), (z - .035, z + .035), "plastic_white", faces="YzZ")
        for x, z in ((c + a * .36, 5.6), (c + a * .36, 2.2)): m.rect(F, (x - .9, x + .9), (z0 + z, z0 + z + 2.1), .33, "window_far", 1, tint=(1.6, 1.3, 1.)); m.box(F, (x - .04, x + .04), (.33, .38), (z0 + z, z0 + z + 2.1), "alu_bronze", faces="xXY")
    gold = dict(tint=(.56, .44, .27)); m.box(F, (dx - 6.6, dx + 6.6), (.2, 3.9), (z0 + 3.4, z0 + 3.95), "paint_color", **gold)      # 베이지색의 얇은 차양. 받치는 기둥이 없다
    hole = (dx - 1.2, dx + 1.2, z0 - .5, z0 + 2.6); m.wall(F, (dx - 5.4, dx + 5.4), (z0 - .3, z0 + 3.4), .12, [hole], "window_far", tint=(.7, .9, 1.))
    if not far:
        for x in np.arange(dx - 5.4, dx + 5.5, 1.2): m.box(F, (x - .04, x + .04), (.12, .2), (z0, z0 + 3.4), "alu_bronze", faces="xXY")
    st = dict(tint=(1.35, 1.3, 1.2)); w = 5.; Y0 = 2.7; m.flat(F, (dx - w, dx + w), (.1, Y0), z0 + .05, "stone_sill", 1, **st); steps = 4 if far else max(4, round(up / .18)); run = q["run"]      # 앞마당까지 내려가는 돌계단과 비스듬한 흰 옆벽
    for i in range(steps): z = z0 + .05 - up * i / steps; y = Y0 + run * i / steps; m.flat(F, (dx - w, dx + w), (y, y + run / steps + .02), z, "stone_sill", 1, **st); m.rect(F, (dx - w, dx + w), (z - up / steps - (.9 if i == steps - 1 else 0), z), y + run / steps, "stone_sill", 1, tint=(1.05, 1., .92))
    for x0, x1 in ((-5., dx - w - .4), (dx + w + .4, L + 5.)):      # 계단 양옆: 1층 높이의 화단과 그 앞의 옹벽
        m.flat(F, (x0, x1), (.1, 5.9), z0 + .03, "lawn", 1, tint=(.9, .9, .75)); m.box(F, (x0, x1), (5.9, 6.2), (z0 - up - 1.2, z0 + .22), "stucco", faces="xXyYZ", tint=(1.25, 1.24, 1.2))
    for s in (-1, 1):
        x = dx + s * (w + .25); Q = [(.2, .95), (Y0, .95), (Y0 + run + .4, .75 - up), (Y0 + run + .4, -up - 1.2), (.2, -up - 1.2)]
        for o in (-.22, .22): P = [F.p(x + o, y, z0 + z) for y, z in Q]; [m.quad([P[0], P[j], P[j + 1], P[j + 1]], "stucco", F.X * (1 if o > 0 else -1), **white) for j in range(1, 4)]
        for (y0, a0), (y1, a1) in zip(Q[:3], Q[1:3]): m.quad([F.p(x - .22, y0, z0 + a0), F.p(x + .22, y0, z0 + a0), F.p(x + .22, y1, z0 + a1), F.p(x - .22, y1, z0 + a1)], "stucco", Z, **white)
        m.rect(F, (x - .22, x + .22), (z0 - up - 1.2, z0 + .75 - up), Y0 + .4 + run, "stucco", 1, **white)


KINDS = {f"n_{k}": f for k, f in dict(lining=lining, boxes=boxes, curtain=curtain, frames=frames, brows=brows, decks=decks, canopy=canopy, podium=podium, hall=hall).items()}
