"""로드뷰를 보고 그 건물에만 있는 모양을 짓는다: 남쪽과 동쪽(A1, A4~A12)과 혁신지구(G1, G2, G5).

대조표(campus/inventory.json)의 style.extra에 {"kind": 이름, ...}으로 적으면 mass.extras가 아래 KINDS에서 찾아 부른다. 함수의 꼴은 mass.py와 같다: f(m, sp, q, far). far면 멀리서 보는 가벼운 판이다.
본 것은 campus/refs/roadview.md와 facades.md에 적는다.
"""
import math

import numpy as np
from letters import plate, write
from mass import edge_of, look
from mesh import Frame, Z
from panes import pane
from parts import bbox, rnd
from shapely.geometry import Point, Polygon, box

RAIL = (1.2, 1.2, 1.2)
at_level = lambda sp, v: sp["levels"][v]["z"] if v < len(sp["levels"]) else sp["top"]      # 층 번호로 적은 높이. 층수와 같으면 지붕


def spot(x, z): return np.array([x + 1352., -z - 4300.])      # three의 자리(x, z)를 로컬 m로


def ring_of(P):
    """반시계로 도는 둘레의 점들(끝점은 뺀다)."""
    r = np.array(P.exterior.coords[:-1]); return r if P.exterior.is_ccw else r[::-1]


def curtain(m, ring, z, mat, soft=True, **k):
    """둘레를 따라 세운 벽. 35도보다 덜 꺾이는 자리는 법선을 이어 둥글게 보이게 한다."""
    n = len(ring); d = np.roll(ring, -1, 0) - ring; L = np.linalg.norm(d, axis=1); N = np.column_stack([d[:, 1], -d[:, 0], np.zeros(n)]) / L[:, None]; u = np.concatenate([[0], np.cumsum(L)])
    for i in range(n):
        a, b = ring[i], ring[(i + 1) % n]; e = lambda j: (N[i] + N[j]) / np.linalg.norm(N[i] + N[j]) if soft and N[i] @ N[j] > .82 else N[i]; p, q = e((i - 1) % n), e((i + 1) % n)
        m.quad([(*a, z[0]), (*b, z[0]), (*b, z[1]), (*a, z[1])], mat, N[i], uv=[(u[i], z[0]), (u[i + 1], z[0]), (u[i + 1], z[1]), (u[i], z[1])], normals=[p, q, q, p], **k)


def lid(m, P, z, mat, up=1, **k):
    """다각형 판(지붕, 밑면)."""
    import mapbox_earcut as earcut
    r = ring_of(P)
    for t in earcut.triangulate_float64(r, np.array([len(r)], dtype=np.uint32)).reshape(-1, 3): p = [(*r[i], z) for i in t]; m.quad([*p, p[2]], mat, Z * up, uv=[tuple(r[i]) for i in (*t, t[2])], **k)


def rail(m, a, b, far, h=1.1, every=1.6, mat="paint_white", tint=RAIL):
    """두 점을 잇는 가는 난간(기둥과 가로대 셋). 멀리서는 윗대만."""
    a, b = np.asarray(a, float), np.asarray(b, float); L = np.linalg.norm(b - a); n = max(1, round(L / every))
    for z in (h,) if far else (h, h * .66, h * .33): m.beam(a + Z * z, b + Z * z, .05, .05, mat, tint=tint)
    if not far:
        for i in range(n + 1): p = a + (b - a) * i / n; m.beam(p, p + Z * h, .05, .05, mat, tint=tint)


def label(m, sp, q, far):
    """벽에 붙은 글자(건물 번호와 이름). x는 벽을 따른 m, z는 지붕에서 잰 높이."""
    if not far: e = edge_of(sp, q["edge"]); write(m, e["F"], q["text"], q["h"], q["x"] if q["x"] >= 0 else e["L"] + q["x"], sp["top"] + q["z"], y=q.get("y", .08), tint=tuple(q["tint"]))


def brick_tower(m, sp, q, far):
    """체육관 둘레의 둥근 벽돌 탑: 층마다 흰 인방과 창턱을 댄 창, 흰 갓돌, 몸통과 잇는 검붉은 상자. 자리는 three의 x, z다."""
    k = look(sp, q); c = spot(q["x"], q["z"]); r, z0, h = q["r"], sp["z0"], q["h"]; n = 20 if far else 48; G = Frame((*c, 0), (1, 0)); m.cyl(G, (0, 0), (z0 - 2.5, z0 + h), r, k["mat"], n=n, tint=k["tint"], caps="Z")
    m.cyl(G, (0, 0), (z0 + h - .05, z0 + h + .28), r + .14, "stucco_white", n=n); m.cyl(G, (0, 0), (z0 + h + .1, z0 + h + .2), r, "metal_panel", n=n, caps="Z", tint=(1.1, 1.13, 1.16)); mid = np.mean(sp["ring"], 0) - c; away = math.atan2(-mid[1], -mid[0]); w = mid / np.linalg.norm(mid); B = Frame((*(c + w * (r - .8)), 0), (w[1], -w[0]), w); m.box(B, (-1.9, 1.9), (0, q.get("link", 5.)), (z0 - .5, z0 + h - 2.2), "stucco", faces="xXZ", tint=(.5, .1, .09))
    for z in (1.15, 4.9):
        for i in range(-5, 6):
            t = away + i * .44; d = np.array([math.cos(t), math.sin(t)]); W = Frame((*(c + d * r * math.cos(.5 / r)), 0), (-d[1], d[0]), d); a, b = z0 + z, z0 + z + 1.65; pane(m, W, (-.5, .5, a, b), .03, (.3, .42, .5))
            for x, y in (((-.72, .72), (b, b + .24)), ((-.72, .72), (a - .22, a))): m.box(W, x, (-.1, .13), y, "stucco_white", faces="Y" if far else "xXYzZ")
            if not far: m.rect(W, (-.5, .5), ((a + b) / 2 - .03, (a + b) / 2 + .03), .05, "plastic_dark", 1); [m.rect(W, x, (a, b), .05, "plastic_dark", 1) for x in ((-.5, -.44), (.44, .5))]
    if q.get("text") and not far:
        t0 = math.radians(q["face"])
        for s, t in zip(q["text"], (.14, -.14)):      # 글자마다 벽을 따라 돌려 붙인다. 방위는 북에서 시계 방향
            a = math.pi / 2 - t0 - t; d = np.array([math.cos(a), math.sin(a)]); write(m, Frame((*(c + d * r), 0), (-d[1], d[0]), d), s, 1.15, -.5, z0 + h - 1.3, y=.06, tint=(.35, .95, .75))


def wave(m, sp, q, far):
    """둘레의 아랫부분에 두른 검붉은 띠. 위 가장자리는 흰 줄을 두르고 물결처럼 오르내린다."""
    u = 0.; step = 2.6 if far else 1.1; turns = max(1, round(sum(e["L"] for e in sp["edges"]) / q["wave"])) / sum(e["L"] for e in sp["edges"]); h = lambda s: q["h"] + q["amp"] * math.sin(s * turns * 2 * math.pi); z0 = sp["z0"]; door = sp["door"]
    for e in sp["edges"]:
        F, L = e["F"], e["L"]; n = max(1, round(L / step)); xs = np.linspace(0, L, n + 1)
        for a, b in zip(xs[:-1], xs[1:]):
            lo = z0 + 3.3 if door and e["i"] == door[0] and abs((a + b) / 2 - door[1]) < 2.2 else z0 - .6; za, zb = max(lo, z0 + h(u + a)), max(lo, z0 + h(u + b))
            m.quad([F.p(a, .04, lo), F.p(b, .04, lo), F.p(b, .04, zb), F.p(a, .04, za)], "stucco", F.Y, tint=(.4, .075, .07)); m.quad([F.p(a, .05, za), F.p(b, .05, zb), F.p(b, .05, zb + .28), F.p(a, .05, za + .28)], "stucco_white", F.Y)
        u += L


def hall(m, sp, q, far):
    """아산관의 강당: 기둥 위에 뜬 둥근 덩어리(한쪽은 곧은 벽으로 본채에 닿는다), 물러선 유리벽, 높은 바닥, 부채꼴 돌계단과 가운데 화단."""
    e = edge_of(sp, q["edge"]); F = e["F"]; x, y, r = q["x"], q["y"], q["r"]; z0 = sp["z0"]; fl, zb, zt = z0 + q["floor"], z0 + q["lift"], z0 + q["top"]; k = look(sp, q); at = lambda a, d, z=0.: F.p(x + math.cos(a) * d, y + math.sin(a) * d, z)
    plan = lambda o: Polygon([F.p(*p, 0)[:2] for p in Point(x, y).buffer(r + o, quad_segs=6 if far else 16).union(box(x - 4, -.3, x + r + o, y)).simplify(.01).exterior.coords]); P = plan(0.); R = ring_of(P)
    curtain(m, R, (zb, zt), k["mat"], tint=k["tint"]); lid(m, P, zb, "metal_panel", -1, tint=(1.2, 1.2, 1.2)); lid(m, P, zt - .1, "roof_gray"); curtain(m, ring_of(plan(.12)), (zt - .35, zt + .12), "stone_light"); lid(m, plan(.12), zt + .12, "stone_light"); lid(m, plan(-.3), zt + .14, "roof_gray")
    curtain(m, ring_of(plan(-2.8)), (fl, zb), "window_far", tint=(1.0, 1.9, 1.9)); curtain(m, ring_of(plan(.15)), (z0 - .8, fl), k["mat"], tint=k["tint"]); lid(m, plan(.15), fl, "stone_sill", tint=(1.25, 1.22, 1.16))
    if not far:
        for z in np.arange(zb + 2.1, zt - 1, 2.1): curtain(m, ring_of(plan(.015)), (z, z + .09), k["mat"], tint=tuple(.35 * v for v in k["tint"]))
        g = plan(-2.72).exterior; n = round(g.length / 1.5)
        for i in range(n): p = g.interpolate(i * g.length / n).coords[0]; m.beam((*p, fl), (*p, zb), .07, .12, "alu_silver")
        for z in (fl + .05, fl + 2.5, zb - .05): curtain(m, ring_of(plan(-2.7)), (z - .04, z + .04), "alu_silver")
    for i in range(q["cols"]): a = math.radians(-8 + 196 * i / (q["cols"] - 1)); m.cyl(F, (x + math.cos(a) * (r - .9), y + math.sin(a) * (r - .9)), (fl, zb), .42, "stone_light", n=8 if far else 20)
    a0, a1 = (math.radians(v) for v in q["stairs"]); n = 4 if far else 12; A = np.linspace(a0, a1, 10 if far else 28); tr = .4 * 12 / n; rise = q["floor"] / n
    for i in range(n):
        z, d0, d1 = fl - rise * (i + .0), r + .15 + tr * i, r + .15 + tr * (i + 1)
        for s, t in zip(A[:-1], A[1:]): m.quad([at(s, d0, z), at(t, d0, z), at(t, d1, z), at(s, d1, z)], "stone_sill", Z, tint=(1.35, 1.32, 1.26)); m.quad([at(s, d1, z - rise), at(t, d1, z - rise), at(t, d1, z), at(s, d1, z)], "stone_sill", at((s + t) / 2, 1.) - at((s + t) / 2, 0.), tint=(.95, .93, .9))
    far_r = r + .15 + tr * n; low = z0 - .3
    for a, w in ((a0, .3), (a1, .3), (math.radians(q["bed"]), 3.4)):      # 양 끝의 낮은 벽과 계단을 둘로 가르는 화단
        u = at(a, 1.) - at(a, 0.); G = Frame(at(a, 0.) * [1, 1, 0], (u[1], -u[0]), u[:2]); top, end = fl + .55, z0 + (.75 if w < 1 else 1.0)
        for s, f in ((-1, -w / 2), (1, w / 2)): m.quad([G.p(f, r, low), G.p(f, far_r + .3, low), G.p(f, far_r + .3, end), G.p(f, r, top)], k["mat"], G.X * s, tint=k["tint"])
        m.quad([G.p(-w / 2, r, top), G.p(w / 2, r, top), G.p(w / 2, far_r + .3, end), G.p(-w / 2, far_r + .3, end)], "turf" if w > 1 else "stone_light", Z, tint=(1.2, 1.4, 1.) if w > 1 else (1, 1, 1)); m.rect(G, (-w / 2, w / 2), (low, end), far_r + .3, k["mat"], 1, tint=k["tint"])
        if w > 1: m.box(G, (-w / 2 + .3, w / 2 - .3), (r + .9, far_r - .5), (z0 + .8, fl + .75), "turf", faces="xXyYZ", tint=(1.6, 1.5, .9))
    if not far: rail(m, F.p(x + r, .3, fl), F.p(x + r, y, fl), far, tint=(.8, .8, .8)); S = np.linspace(math.radians(0), a0, 5); [rail(m, at(s, r, fl), at(t, r, fl), far, tint=(.8, .8, .8)) for s, t in zip(S[:-1], S[1:])]


def canopy(m, sp, q, far):
    """굵은 둥근 기둥이 받치는 두꺼운 현관 지붕(50주년 기념관). 밑면은 네모 우물 반자, 위 가장자리에 내민 테."""
    e = edge_of(sp, q["edge"]); F = e["F"]; a, b, d, t = q["x0"], q["x1"], q["d"], q["t"]; z = sp["z0"] + q["h"]; k = look(sp, q); m.box(F, (a, b), (0, d), (z, z + t), k["mat"], faces="xXYZ", tint=k["tint"]); m.box(F, (a - .18, b + .18), (0, d + .18), (z + t - .3, z + t + .1), "stone_light", faces="xXYzZ"); m.box(F, (a - .06, b + .06), (0, d + .06), (z, z + .32), "stone_light", faces="xXYZ")
    for x, y in q["cols"]: m.cyl(F, (x, y), (sp["z0"] - .6, z), q["r"], "stone_light", n=10 if far else 28)
    m.flat(F, (a, b), (0, d), sp["z0"] + .3, "stone_sill", 1, tint=(1.3, 1.28, 1.22)); m.box(F, (a, b), (0, d), (sp["z0"] - .6, sp["z0"] + .3), "stone_sill", faces="xXY", tint=(1.1, 1.08, 1.05)); warm = (1.35, 1.25, 1.02)
    if far: m.flat(F, (a, b), (0, d), z, "stucco", -1, tint=warm); return
    nx, ny = round((b - a) / 1.9), round(d / 1.9); ux, uy = (b - a) / nx, d / ny; m.flat(F, (a, b), (0, d), z + .28, "stucco", -1, tint=warm); g = .28
    for i in range(nx + 1): x = a + ux * i; m.box(F, (x - g, x + g), (0, d), (z, z + .28), "stucco", faces="xXz", tint=warm)
    for j in range(ny + 1): y = uy * j; m.box(F, (a, b), (max(0, y - g), min(d, y + g)), (z + .004, z + .28), "stucco", faces="yYz", tint=warm)


def gate(m, sp, q, far):
    """방의 배치가 정문을 다른 벽에 낸 건물의 길 쪽 유리문(보이기만 한다)."""
    F = edge_of(sp, q["edge"])["F"]; a, b = q["x0"], q["x1"]; z, t = sp["z0"] + q.get("z", .1), sp["z0"] + q["h"]; m.rect(F, (a, b), (z, t), .06, "window_far", 1, tint=(.7, 1., 1.)); m.box(F, (a - .1, b + .1), (0, .14), (t, t + .12), "alu_silver", faces="xXYzZ")
    if not far: [m.box(F, (x - .035, x + .035), (.06, .13), (z, t), "alu_silver", faces="xXY") for x in np.linspace(a, b, round((b - a) / 1.15) + 1)]


def attic(m, sp, q, far):
    """난간벽처럼 올린 맨 위층(방은 모른다): 벽마다 작은 창을 고르게 내고 그 위에 지붕을 덮는다. 벽은 style.parapet이 맡는다."""
    z = sp["top"]; lid(m, sp["poly"].buffer(-.2), z + sp["s"]["parapet"] - .25, "roof_gray")
    for i, w in q["edges"].items():
        e = edge_of(sp, int(i)); F, L = e["F"], e["L"]; n = w["n"]; a, b = w.get("x0", 1.5), w.get("x1", L - 1.5)
        for j in range(n):
            c = a + (b - a) * (j + .5) / n; h = (c - w["w"] / 2, c + w["w"] / 2, z + w["sill"], z + w["sill"] + w["h"]); pane(m, F, h, .03, (.3, .5, .58))
            if not far: k = .09; m.wall(F, (h[0] - k, h[1] + k), (h[2] - k, h[3] + k), .05, [h], "plastic_white"); m.rect(F, h[:2], (h[3] - .55, h[3] - .48), .05, "plastic_white", 1)


def piers(m, sp, q, far):
    """칸마다 벽보다 나온 벽기둥과, 드문드문 다른 색을 칠한 창 밑. 층의 범위와 비울 구간을 준다."""
    e = edge_of(sp, q["edge"]); F = e["F"]; lo, hi = at_level(sp, q.get("from", 0)) - (.6 if not q.get("from") else 0), at_level(sp, q["to"]) + q.get("rise", 0.); w, d = q.get("w", .6) / 2, q.get("d", .3); k = look(sp, q); gap = lambda x: any(a <= x <= b for a, b in q.get("skip", []))
    for j, x in enumerate(e["bays"]):
        if gap(x): continue
        m.box(F, (max(0, x - w), min(e["L"], x + w)), (0, d), (lo, hi), k["mat"], faces="xXYZ", tint=k["tint"])
        if not far and j % 3 == 1: m.cyl(F, (x + w + .1, .14), (lo + .6, hi), .06, "alu_silver", n=6)
    if q.get("rail") and not far:      # 창의 가운데를 가르는 가로대. 아랫줄 창이 짧아 보인다
        for h in [h for lv in e["holes"][:q["to"]] for h in lv if 1.5 < h[1] - h[0] < 5]: m.rect(F, h[:2], (h[2] + (h[3] - h[2]) * .42 - .04, h[2] + (h[3] - h[2]) * .42 + .04), -.1, "alu_bronze", 1)
    for j, (a, b) in enumerate(zip(e["bays"][:-1], e["bays"][1:])):
        for v in range(1, q["to"]):
            if q.get("patch") and not gap((a + b) / 2) and rnd("patch", sp["id"], q["edge"], j, v) < .2: z = at_level(sp, v); m.rect(F, (a + w, b - w), (z - .35, z + .8), .02, "stucco", 1, tint=tuple(q["patch"]))


def corner(m, sp, q, far):
    """홀로 선 모서리 기둥과 층마다의 세모 발코니(공학2관의 양 끝). 벽 edge가 시작하는 모서리에 선다."""
    e = edge_of(sp, q["edge"]); n = len(sp["edges"]); f = sp["edges"][sp["edges"].index(e) - 1]; a, r = q["a"], q["r"]; d = e["F"].Y + f["F"].Y; c = np.array([*e["a"], 0.]); tip = c + d * r; p, s = e["F"].p(a, 0, 0), f["F"].p(f["L"] - a, 0, 0); k = look(sp, q); top = sp["levels"][q["to"]]["z"] if q["to"] < len(sp["levels"]) else sp["top"] + sp["s"]["parapet"]; G = Frame(tip, e["F"].X[:2], e["F"].Y[:2]); m.box(G, (-.5, .5), (-.5, .5), (sp["z0"] - .6, top + .9), "stucco", faces="xXyYZ", tint=(1.08, 1.08, 1.14))
    for v in range(1, q["to"] + 1):
        z = at_level(sp, v); lo, hi = z - .55, z + (.8 if v < q["to"] else .5)
        for u, w, o in ((p, tip, e["F"].Y), (tip, s, f["F"].Y)): m.quad([u + Z * lo, w + Z * lo, w + Z * hi, u + Z * hi], k["mat"], o, tint=k["tint"]); m.quad([u + Z * lo, w + Z * lo, w + Z * hi, u + Z * hi], k["mat"], -o, tint=k["tint"])
        for zz, up in ((lo, -1), (z if v < q["to"] else hi, 1)): m.quad([p + Z * zz, tip + Z * zz, s + Z * zz, c + Z * zz], k["mat"], Z * up, tint=k["tint"])
    for v in range(0, q["to"]):      # 발코니 안쪽은 바닥까지 짙은 유리다
        z = at_level(sp, v) + (.9 if v == 0 else .1); h = sp["levels"][v]["h"] - (1.9 if v == 0 else .8)
        for E, x in ((e, (.25, a - .3)), (f, (f["L"] - a + .3, f["L"] - .25))): pane(m, E["F"], (*x, z, z + h), .05, (.3, .42, .44))


def brow(m, sp, q, far):
    """위층을 덮은 유리벽이 아래층까지 내려온 자리(양 끝은 비스듬히 깎였다)."""
    e = edge_of(sp, q["edge"]); z = at_level(sp, q["level"]); a, b = q["x0"], q["x1"]; d, c = q["down"], q["cut"]; L = [(a + (c if q.get("left") else 0), z - d), (b - (0 if q.get("left") else c), z - d), (b, z + .35), (a, z + .35)]; plate(m, e["F"], Polygon(L), .16, "window_far", tint=tuple(q["tint"]))
    if not far:
        for x in np.arange(a + c if q.get("left") else a, b if q.get("left") else b - c, 1.12): m.box(e["F"], (x - .03, x + .03), (.16, .2), (z - d, z), "alu_bronze", faces="xXY")
        m.box(e["F"], (L[0][0], L[1][0]), (.0, .22), (z - d - .08, z - d), "alu_bronze", faces="xXYzZ")


def crown(m, sp, q, far):
    """공학2관 옥상 한가운데: 빗살 판을 두른 상자와 그 위에 뜬 철골 살 지붕."""
    e = edge_of(sp, q["edge"]); F = e["F"]; a, b, d = q["x0"], q["x1"], q["d"]; z = sp["top"]; h = q["h"]; m.box(F, (a, b), (-d, .12), (z, z + h), "metal_panel", faces="xXyYZ", tint=(.62, .6, .56)); g = (.95, .97, 1.)
    if not far: [m.box(F, (a, b), (.12, .2), (zz, zz + .07), "steel_gray", faces="YzZ") for zz in np.arange(z + 1.2, z + h, .3)]
    y0, y1, zt = -d, q.get("over", 2.6), z + h + 1.3
    for x in (a - 1, b + 1): m.beam(F.p(x, y0, zt), F.p(x, y1, zt + .5), .3, .35, "metal_white", tint=g); m.beam(F.p(a + .2 if x < a else b - .2, -.2, z + h), F.p(x, -.2, zt), .22, .22, "metal_white", tint=g)
    for i in range(3 if far else 8): t = i / (2 if far else 7); m.beam(F.p(a - 1, y0 + (y1 - y0) * t, zt + .5 * t), F.p(b + 1, y0 + (y1 - y0) * t, zt + .5 * t), .18, .2 if i else .35, "metal_white", tint=g)


def clad(m, sp, q, far):
    """벽의 한 구간을 다른 판으로 덮는다(창 구멍은 비운다). 낮은 동의 지붕 위로는 올라가지 않는다."""
    e = edge_of(sp, q["edge"]); top = at_level(sp, q["to"]) + sp["s"]["parapet"] - .02; z = (at_level(sp, q.get("from", 0)) - (0 if q.get("from") else .6), top); x = tuple(v * e["L"] if abs(v) <= 1 else v for v in (q["x0"], q["x1"])); m.wall(e["F"], x, z, .03, [h for lv in e["holes"] for h in lv], q["wall"], tint=tuple(q["tint"]))


def bridge(m, sp, q, far):
    """두 건물의 3층과 5층을 잇는 철골 구름다리: 가새 든 옆면, 바닥과 지붕판, H형강 기둥."""
    e = edge_of(sp, q["edge"]); F, x, L = e["F"], q["x"], q["len"]; w, h = 1.35, 2.7; ink = dict(mat="steel_gray", tint=(.2, .25, .24)); n = 4 if far else 9
    for v in q["levels"]:
        z = at_level(sp, v) - .1; dz = q.get("drop", 0.) * v
        p = lambda s, t, u: F.p(x + s * w, L * t, z + u - dz * t)
        for u, mat, g in ((0., "concrete_smooth", (.55, .57, .56)), (h, "metal_panel", (.85, .87, .88))):
            m.quad([p(-1, 0, u), p(1, 0, u), p(1, 1, u), p(-1, 1, u)], mat, Z, tint=g); m.quad([p(-1, 0, u - .25), p(1, 0, u - .25), p(1, 1, u - .25), p(-1, 1, u - .25)], ink["mat"], -Z, tint=ink["tint"])
        for s in (-1, 1):
            for u in (-.15, h - .05): m.beam(p(s, 0, u), p(s, 1, u), .18, .36, **ink)
            m.quad([p(s * .96, 0, .1), p(s * .96, 1, .1), p(s * .96, 1, h - .2), p(s * .96, 0, h - .2)], "window_far", F.X * s, tint=(.8, 1., 1.))
            for i in range(n + 1): m.beam(p(s, i / n, 0), p(s, i / n, h), .12, .14, **ink)
            if not far:
                for i in range(n): m.beam(p(s, i / n, 0 if i % 2 else h), p(s, (i + 1) / n, h if i % 2 else 0), .09, .1, **ink)
                m.beam(p(s, 0, 1.1), p(s, 1, 1.1), .07, .07, **ink)
    top = at_level(sp, max(q["levels"])); base = sp["z0"]
    for t in q["cols"]:
        for s in (-1, 1):
            G = Frame(F.p(x + s * (w + .1), L * t, 0), F.X[:2], F.Y[:2]); m.box(G, (-.06, .06), (-.2, .2), (base - .5, top), ink["mat"], faces="xXyY", tint=ink["tint"]); [m.box(G, (-.2, .2), y, (base - .5, top), ink["mat"], faces="xXyY", tint=ink["tint"]) for y in ((-.22, -.16), (.16, .22))]
            if not far: m.box(G, (-.45, .45), (-.45, .45), (base - .5, base + .35), "concrete_smooth", faces="xXyYZ")
        for z in np.arange(base + 2.5, top - 1, 4.): m.beam(F.p(x - w, L * t, z), F.p(x + w, L * t, z), .2, .25, **ink)


def rig(m, sp, q, far):
    """케미컬탱커 훈련 설비: 파란 상자, 그 위의 흰 철골 두 단, 난간과 계단, 흰 기둥과 탱크, 배관, 돛대."""
    e = edge_of(sp, q["edge"]); F = e["F"]; (a, b), (c, d) = q["x"], q["y"]; z = sp["z0"]; h = 4.5; blue = dict(tint=(.1, .42, 1.15)); wh = dict(tint=(1.1, 1.13, 1.16)); W = "metal_white"
    m.box(F, (a + 1.5, b), (c, d), (z - .4, z + h), "metal_panel", faces="xXyYZ", **blue)
    if not far:
        for x in np.arange(a + 1.5, b, .9): m.box(F, (x, x + .14), (d, d + .12), (z, z + h), "metal_panel", faces="xXY", **blue)
        m.rect(F, (a + 3, a + 5.2), (z + 1.6, z + 3.4), d + .14, "window_far", 1, tint=(.7, .8, .9))
    for y in (c, (c + d) / 2, d + .9):
        for x in (a, (a + b) / 2, b + .5): m.cyl(F, (x, y), (z - .4, z + 8.2 if x < b else z + h + .4), .1, W, n=6, **wh)
    for u, x0, x1, y0, y1 in ((h + .25, a - .2, b + .6, c - .2, d + 1.1), (h + 3.6, a - .2, (a + b) / 2 + .6, c - .2, d + 1.1)):
        m.box(F, (x0, x1), (y0, y1), (z + u, z + u + .16), "steel_gray", faces="xXyYzZ", tint=(1.1, 1.15, 1.2)); P = [F.p(x0, y0, z + u + .16), F.p(x1, y0, z + u + .16), F.p(x1, y1, z + u + .16), F.p(x0, y1, z + u + .16)]
        for i in range(4): rail(m, P[i], P[(i + 1) % 4], far)
    m.cyl(F, (a + 4.3, d + 1.6), (z - .4, z + 7.2), .55, W, n=10 if far else 20, caps="Z", **wh); m.cyl(F, (b - 2.4, (c + d) / 2), (z + h + .4, z + h + 2.9), 1.05, W, n=10 if far else 22, caps="Z", **wh); m.cyl(F, (a + 1.2, c + 1.2), (z + 8, z + 11.4), .16, W, n=6, **wh); m.cyl(F, (a + 4.2, c + 1.), (z + 8, z + 10.4), .3, W, n=8, caps="Z", **wh)
    if far: return
    for i, y in enumerate((c + .6, c + 1.1, c + 1.6, d - .8)): zz = z + h + .9 + .25 * (i % 2); m.beam(F.p(a, y, zz), F.p(b + .3, y, zz), .16, .16, W, **wh); m.beam(F.p(a + 1. + i, y, zz), F.p(a + 1. + i, y, zz + 2.7), .14, .14, W, **wh)
    for i in range(7): x = a + .8 + i * 1.5; m.cyl(F, (x, d + .5), (z + h + .4, z + h + 1.5), .09, "paint_color", n=6, tint=((.6, .05, .04), (.1, .3, .7), (.75, .5, .03))[i % 3])
    s0, s1 = F.p(a - 3.6, d + .4, z), F.p(a, d + .4, z + h + .3)      # 땅에서 첫 단까지 오르는 비스듬한 계단
    for y in (0, .9): o = F.Y * y; m.beam(s0 + o, s1 + o, .08, .22, W, **wh); rail(m, s0 + o, s1 + o, far)
    for i in range(14): p = s0 + (s1 - s0) * (i + .5) / 14; G = Frame(p, F.X[:2], F.Y[:2]); m.box(G, (-.13, .13), (0, .9), (-.02, .02), "steel_gray", faces="YyzZ")
    for a0, b0 in ((a, a + 3.6), (a + 3.6, a)): m.beam(F.p(a0, d + .9, z + h + .4), F.p(b0, d + .9, z + h + 3.6), .08, .08, W, **wh)


def ribbon(m, sp, q, far):
    """층마다 모서리를 감는 띠창(벽 위에 덧댄 유리). 둘째 면은 이웃한 벽이다."""
    for i, x0, x1 in q["runs"]:
        e = edge_of(sp, i); F = e["F"]; a, b = (v if v >= 0 else e["L"] + v for v in (x0, x1 if x1 else e["L"]))
        for v in q["levels"]:
            z = at_level(sp, v) + q["sill"]; t = z + q["h"]; m.rect(F, (a, b), (z, t), .05, "window_far", 1, tint=tuple(q["tint"]))
            if not far: n = max(1, round((b - a) / 1.3)); [m.box(F, (x - .035, x + .035), (.05, .1), (z, t), "alu_bronze", faces="xXY") for x in np.linspace(a + .035, b - .035, n + 1)]; [m.box(F, (a, b), (.05, .1), (u - .035, u + .035), "alu_bronze", faces="YzZ") for u in (z + .035, t - .6, t - .035)]


def loggia(m, sp, q, far):
    """트인 복도의 굵은 난간벽. 트인 자리는 style.open이 낸다."""
    e = edge_of(sp, q["edge"]); k = look(sp, q)
    for v in q["levels"]: z = at_level(sp, v); m.box(e["F"], (q["x0"], q["x1"]), (-.22, .02), (z - .75, z + 1.15), k["mat"], faces="yYZz", tint=k["tint"])


def stair_run(m, sp, q, far):
    """벽을 따라 2층으로 오르는 바깥 콘크리트 계단과 그 난간벽."""
    e = edge_of(sp, q["edge"]); F = e["F"]; a, b, d = q["x0"], q["x1"], q["d"]; z0, z1 = sp["z0"], at_level(sp, 1); n = 5 if far else 24; k = dict(tint=(1.15, 1.13, 1.1)); s = (b - a) / n; t = (z1 - z0) / n
    for i in range(n): x = (b - s * (i + 1), b - s * i); m.box(F, x, (0, d), (z0 - .4 if i < n * .4 else z0 + t * i - .5, z0 + t * (i + 1)), "concrete_smooth", faces="XYZz", **k)
    lo = F.p(b, d, z0), F.p(a, d, z1); m.quad([lo[0] - Z * .2, lo[1] - Z * .3, lo[1] + Z * 1.1, lo[0] + Z * 1.1], "stone_light", F.Y); m.quad([p - F.Y * .16 for p in (lo[0] - Z * .2, lo[1] - Z * .3, lo[1] + Z * 1.1, lo[0] + Z * 1.1)], "stone_light", -F.Y); m.quad([lo[0] + Z * 1.1, lo[1] + Z * 1.1, lo[1] + Z * 1.1 - F.Y * .16, lo[0] + Z * 1.1 - F.Y * .16], "stone_light", Z)
    m.box(F, (a - 2.6, a), (0, d), (z1 - .35, z1), "concrete_smooth", faces="xYzZ", **k); m.box(F, (a - 2.6, a), (d - .16, d), (z1, z1 + 1.1), "stone_light", faces="xyYZ")


def solar_roof(m, sp, q, far):
    """옥상에 세운 태양광판 지붕. 난간벽보다 높이 뜨고 처마처럼 조금 나온다."""
    e = edge_of(sp, q["edge"]); F = e["F"]; z = sp["top"] + q["z"]
    for x0, x1, y0, y1 in q["areas"]:
        p = [F.p(x0, y0, z), F.p(x1, y0, z), F.p(x1, y1, z + q["rise"]), F.p(x0, y1, z + q["rise"])]; m.quad(p, "solar_cell", Z); m.quad([v - Z * .14 for v in p], "steel_gray", -Z, tint=(.5, .5, .5))
        for i in range(4): a, b = p[i], p[(i + 1) % 4]; m.quad([a - Z * .14, b - Z * .14, b, a], "alu_silver", (a + b) / 2 - sum(p) / 4)
        if not far:
            for x in np.linspace(x0 + .8, x1 - .8, max(2, round((x1 - x0) / 4))):
                for y, h in ((y0 + (y1 - y0) * .12, .12), (y0 + (y1 - y0) * .88, .88)): m.beam(F.p(x, y, sp["top"]), F.p(x, y, z + q["rise"] * h - .1), .1, .1, "steel_gray")


KINDS = dict(label=label, gate=gate, brick_tower=brick_tower, wave=wave, hall=hall, canopy=canopy, attic=attic, piers=piers, corner=corner, brow=brow, crown=crown, clad=clad, bridge=bridge, rig=rig, ribbon=ribbon, loggia=loggia, stair_run=stair_run, solar_roof=solar_roof)
