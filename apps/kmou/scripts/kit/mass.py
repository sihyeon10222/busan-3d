"""네모 덩어리에 덧붙는 것들: 기둥 현관, 내민 상자를 기둥이 받치는 정면, 둥근 강당, 활 지붕, 아치 껍질, 옥상의 상자, 처마 띠, 건물 번호.

모두 대조표의 style.extra에 {"kind": 이름, ...}으로 적는다. 자리는 벽 번호(edge)와 그 벽을 따른 비율(at, 0~1)로 준다(벽 번호는 외곽선의 차례. 캠퍼스 건물의 외곽선은 저장소에 고정돼 있다).
본 것과 어림은 campus/refs/facades.md에 있다. 실내는 이것들을 모른다(바깥에서만 보인다).
"""
import math

import numpy as np
import shapely
import shapely.ops
from letters import plate, write
from mesh import Frame, Z
from panes import pane
from parts import bbox, fixed_glass
from shapely.geometry import Point, Polygon, box

ZONE_INK = dict(A=(.25, .6, .12), B=(.85, .4, .05), C=(.32, .25, .5), D=(.8, .08, .35), E=(.08, .25, .55), G=(.2, .3, .5))


def edge_of(sp, i): return next(e for e in sp["edges"] if e["i"] == i)


def look(sp, q): return dict(mat=q.get("wall", sp["s"]["wall"]), tint=tuple(q.get("tint", sp["s"]["tint"])))


def porch(m, sp, q, far):
    """기둥이 받치는 평평한 현관 지붕."""
    i = q.get("edge", sp["door"][0]); e = edge_of(sp, i); F = e["F"]; x = sp["door"][1] if i == sp["door"][0] and "at" not in q else e["L"] * q.get("at", .5); w, d, h = q.get("w", 8.), q.get("d", 5.), q.get("h", 3.6); z = sp["z0"]; t = q.get("t", .7); k = look(sp, q); mat, tint = k["mat"], k["tint"]
    bbox(m, F, (x - w / 2, x + w / 2), (0, d), (z + h, z + h + t), mat, r=.03, tint=tint); n = q.get("cols", 2)
    for i in range(n):
        c = x - w / 2 + .7 + (w - 1.4) * i / max(1, n - 1)
        if q.get("round", True): m.cyl(F, (c, d - .8), (z - .3, z + h), .3, "concrete_smooth", n=8 if far else 16)
        else: m.box(F, (c - .3, c + .3), (d - 1.1, d - .5), (z - .3, z + h), mat, faces="xXyY", tint=tint)
    if not far: bbox(m, F, (x - w / 2, x + w / 2), (0, d - .1), (z - .02, z + .1), "stone_sill", r=.02)


def apron(outline, style, steps=False):
    """기둥 정면의 상자가 내민 자리. 터를 여기까지 평평하게 넓힌다(build_ground.py). steps면 그 앞의 계단 자리. 없으면 None."""
    q = next((q for q in (style or {}).get("extra") or [] if q["kind"] == "portico"), None)
    if not q: return None
    P = Polygon(outline).simplify(.15); ring = np.array(P.exterior.coords[:-1]); ring = ring if P.exterior.is_ccw else ring[::-1]; a, c = ring[q["edge"]], ring[(q["edge"] + 1) % len(ring)]; F = Frame((*a, 0), c - a); x = float(np.hypot(*(c - a))) * q.get("at", .5); w = q["w"] / 2 + 1.5
    y0, y1 = (q["d"] + 2.7, q["d"] + 11.4) if steps else (-1, q["d"]); return Polygon([F.p(u, v, 0)[:2] for u, v in ((x - w, y0), (x + w, y0), (x + w, y1), (x - w, y1))])


def drum(m, sp, q, far):
    """기둥 위에 뜬 둥근 덩어리(아산관의 강당). 아래는 유리 로비와 부채꼴 계단."""
    e = edge_of(sp, q["edge"]); F = e["F"]; x, y = e["L"] * q["at"], q["y"]; r, z0 = q["r"], sp["z0"]; zb, zt = z0 + q.get("lift", 4.5), z0 + q["top"]; k = look(sp, q); n = 24 if far else 56
    m.cyl(F, (x, y), (zb, zt), r, k["mat"], n=n, tint=k["tint"], caps="z"); m.cyl(F, (x, y), (zt, zt + .4), r + .15, "concrete_smooth", n=n, caps="Z"); m.cyl(F, (x, y), (z0 - .3, zb), r - 2.6, "window_far", n=n, tint=(.8, 1.1, 1.2))
    for i in range(q.get("cols", 9)): t = math.pi * (i + .5) / q.get("cols", 9); m.cyl(F, (x + math.cos(t) * (r - .8), y + math.sin(t) * (r - .8)), (z0 - .3, zb), .35, "concrete_smooth", n=8 if far else 16)
    if not far:
        for i in range(5): m.cyl(F, (x, y), (z0 - .5, z0 + .62 - .14 * i), r + .4 + .42 * i, "stone_sill", n=n, caps="Z", tint=(1.3, 1.25, 1.2))


def arc(x0, x1, z, rise, n):
    """활 모양 선의 점들(원호). (x, z)."""
    w = (x1 - x0) / 2; R = (w * w + rise * rise) / (2 * rise); t0 = math.asin(min(1., w / R)); return [((x0 + x1) / 2 + R * math.sin(t), z + rise - R + R * math.cos(t)) for t in np.linspace(-t0, t0, n + 1)]


def vault(m, sp, q, far):
    """활 모양 지붕. 벽 자리표의 네모(x0~x1 비율, y0~y1 m)를 벽을 따른 방향으로 덮는다. over가 있으면 처마를 그만큼 내민다."""
    e = edge_of(sp, q["edge"]); F, L = e["F"], e["L"]; x0, x1 = L * q.get("x0", 0.), L * q.get("x1", 1.); y0, y1 = q["y0"], q["y1"]; o = q.get("over", 0.); z = sp["top"] + q.get("z", 0.); k = look(sp, q); A = arc(x0 - o, x1 + o, z, q["rise"], 10 if far else 28)
    for (a, za), (b, zb) in zip(A[:-1], A[1:]):
        nr = np.cross(F.Y, F.X * (b - a) + Z * (zb - za)); nr = nr * (1 if nr[2] > 0 else -1); m.quad([F.p(a, y0 - o, za), F.p(b, y0 - o, zb), F.p(b, y1 + o, zb), F.p(a, y1 + o, za)], k["mat"], nr, uv=[(y0, a), (y0, b), (y1, b), (y1, a)], tint=k["tint"])
    P = Polygon([*A, (x1 + o, z - q.get("skirt", 0.)), (x0 - o, z - q.get("skirt", 0.))]) if q.get("skirt") else Polygon(A); g = q.get("gable", q.get("wall", sp["s"]["wall"])); gt = tuple(q.get("gable_tint", k["tint"])); plate(m, F, P, y1 + o * .9, g, 1, tint=gt); plate(m, F, P, y0 - o * .9, g, -1, tint=gt)


def arch(m, sp, q, far):
    """아치 껍질 건물(대강당). 네모 외곽선 대신 이것이 외벽과 지붕을 맡는다(style.shell). 다리는 외곽선보다 leg만큼 밖에 선다.
    안쪽 방의 천장 모서리는 껍질 밖으로 나오지만 안쪽을 보는 면이라 밖에서는 보이지 않는다."""
    e = edge_of(sp, q["edge"]); F, L = e["F"], e["L"]; D = q["depth"]; leg = q.get("leg", 6.); a = L / 2 + leg; H = q["h"]; z0 = sp["z0"]; n = 16 if far else 48; k = look(sp, q)
    line = lambda s, z=0.: [(L / 2 + a * s * u, z0 - .4 + (H + z) * (1 - abs(u) ** 2.4)) for u in np.linspace(-1, 1, n + 1)]; A = line(1.); B = line(.965, -.55)
    for (x0, za), (x1, zb) in zip(A[:-1], A[1:]):
        nr = np.cross(F.Y, F.X * (x1 - x0) + Z * (zb - za)); nr = nr * (1 if nr[2] > 0 else -1); m.quad([F.p(x0, -D, za), F.p(x1, -D, zb), F.p(x1, 1.2, zb), F.p(x0, 1.2, za)], k["mat"], nr, tint=k["tint"], uv=[(x0, 0), (x1, 0), (x1, D), (x0, D)])
    face = Polygon(A).difference(box(-99, -99, 999, z0 - .4)); blob = lambda x0, x1, za, zb: box(x0, za, x1, zb).intersection(Polygon(line(1., -1.9))).buffer(-1.5).buffer(1.5, quad_segs=3 if far else 8); c = L / 2
    holes = [blob(c - 19, c - 1.6, z0 + .8, z0 + 5.6), blob(c + 1.6, c + 19, z0 + .8, z0 + 5.6), blob(c - 17, c - .7, z0 + 6.7, z0 + 12.), blob(c + .7, c + 17, z0 + 6.7, z0 + 12.)]      # 바깥 모서리가 포물선을 따라 기운다
    gate = [box(x - 1.7, z0 - .4, x + 1.7, z0 + 1.4).union(Point(x, z0 + 1.4).buffer(1.7)) for x in (1.1, L - 1.1)]; door = sp["door"]; hd = box(door[1] - 1.2, z0 - 1, door[1] + 1.2, z0 + 2.5) if door and door[0] == q["edge"] else Polygon()
    for y, r in ((1.2, 1), (-D, -1)):
        P = face
        for h in (*holes, *gate, *([hd.buffer(.3)] if r > 0 else [])): P = P.difference(h)
        plate(m, F, P, y, k["mat"], r, tint=k["tint"])
        for h in holes:
            if r > 0 and not hd.is_empty: h = h.difference(hd.buffer(.3))
            x0, za, x1, zb = h.bounds; plate(m, F, h, y - .35 * r, "window_far", r, tint=(3.3, 3.8, 4.))
            if far: continue
            for x in np.arange(x0 + 1.1, x1 - .4, 1.15): bar(m, F, h, y - .3 * r, (x, za, x, zb), r)
            for z in np.arange(za + 1., zb - .3, 1.05): bar(m, F, h, y - .3 * r, (x0, z, x1, z), r)
            c2 = np.array(h.exterior.coords)
            for p, s in zip(c2[:-1], c2[1:]): m.quad([F.p(p[0], y - .35 * r, p[1]), F.p(s[0], y - .35 * r, s[1]), F.p(s[0], y, s[1]), F.p(p[0], y, p[1])], k["mat"], None, tint=k["tint"])
        for h in gate: plate(m, F, h, y - 3. * r, "void", r)


def flare(m, sp, q, far):
    """아래가 좁고 위로 갈수록 바깥으로 벌어지는 껍질(국립해양박물관). 외곽선은 가장 넓은 윗둘레로 본다. 한쪽은 아래에서부터 굽은 선까지가 빗살 유리다. 잔디 언덕 위에 선다."""
    P = sp["poly"].simplify(1.).buffer(-16).buffer(32).buffer(-16); n = 40 if far else 120; R = np.array([P.exterior.interpolate(i / n, normalized=True).coords[0] for i in range(n)]); R = R if P.exterior.is_ccw else R[::-1]; c = np.array(P.centroid.coords[0]); z0 = sp["z0"]; hill, H = q.get("hill", 3.5), q["h"]; K = 5 if far else 12; k = look(sp, q)
    s = lambda t: q.get("foot", .72) + (1 - q.get("foot", .72)) * t ** .8; tip = lambda i: 1 + .16 * math.cos(math.radians(az[i] - q.get("beak", 300))); az = [math.degrees(math.atan2(*(p - c))) % 360 for p in R]; at = lambda i, t: np.array([*(c + (R[i % n] - c) * s(t)), z0 + hill + H * t * tip(i % n)])
    g0, g1 = q.get("glass", (130, 235)); cut = lambda i: .84 * math.sin(math.pi * (az[i % n] - g0) / (g1 - g0)) ** .55 if g0 < az[i % n] < g1 else 0.
    for i in range(n):
        for a in range(-K if cut(i) + cut(i + 1) > 0 else 0, K):      # 음수 번호는 유리(바닥에서 굽은 선까지), 나머지는 금속판(굽은 선에서 지붕까지). 경계가 굽은 선을 따른다
            g = a < 0; h = lambda j, u: cut(j) * u if g else cut(j) + (1 - cut(j)) * u; t0, t1 = (a + K if g else a) / K, (a + K + 1 if g else a + 1) / K; Q = [at(i, h(i, t0)), at(i + 1, h(i + 1, t0)), at(i + 1, h(i + 1, t1)), at(i, h(i, t1))]; out = np.array([*(R[i] - c), -20.])
            if not g: m.quad(Q, k["mat"], out, uv=[(i * 2.4, t0 * H), (i * 2.4 + 2.4, t0 * H), (i * 2.4 + 2.4, t1 * H), (i * 2.4, t1 * H)], tint=k["tint"]); continue
            m.quad(Q, "window_far", out, tint=(1.6, 2.6, 2.7))
            if not far:
                o = out / np.linalg.norm(out) * .08; m.beam(Q[0] + o, Q[2] + o, .09, .09, "alu_silver"); m.beam(Q[1] + o, Q[3] + o, .09, .09, "alu_silver")
    top = [at(i, 1.) for i in range(n)]; mid = np.array([*c, float(np.mean([p[2] for p in top])) + 1.2])
    for i in range(n):
        a, b = top[i], top[(i + 1) % n]; o = np.array([*(R[i] - c), 0]); o = o / np.linalg.norm(o) * .5; m.quad([a + o, b + o, b + o + Z * .9, a + o + Z * .9], "metal_panel", o, tint=(1.4, 1.4, 1.4)); m.quad([a, b, b + o, a + o], "metal_panel", -Z, tint=(1.3, 1.3, 1.3)); u, v = mid + (a - mid) * (.6, .6, 0) - Z * .5, mid + (b - mid) * (.6, .6, 0) - Z * .5; m.quad([a + o + Z * .9, b + o + Z * .9, v, u], "metal_panel", Z, tint=(1.3, 1.31, 1.33)); m.quad([u, v, v - Z * 4.5, u - Z * 4.5], "metal_panel", -o, tint=(1.2, 1.2, 1.2)); m.quad([u - Z * 4.5, v - Z * 4.5, mid - Z * 5, mid - Z * 5], "wood_floor", Z, tint=(1.1, 1., .85))      # 지붕 가운데의 트인 마당(위성 사진)
        p, r = R[i] - c, R[(i + 1) % n] - c; g = [np.array([*(c + p * 1.18), z0 - .5]), np.array([*(c + r * 1.18), z0 - .5]), np.array([*(c + r * .8), z0 + hill]), np.array([*(c + p * .8), z0 + hill])]; m.quad(g, "lawn", Z, uv=[tuple(v[:2]) for v in g]); m.quad([g[3], g[2], np.array([*c, z0 + hill]), np.array([*c, z0 + hill])], "paver", Z)

    if not far:      # 마당의 둥근 유리 탑과 승강기 탑
        G = Frame((*c, 0), (1, 0)); m.cyl(G, (-6, 4), (mid[2] - 5, mid[2] - 1.2), 5., "window_far", n=28, caps="Z", tint=(1.2, 1.7, 1.8)); m.box(G, (6, 12), (-12, -6), (mid[2] - 5, mid[2] + 1.6), "metal_panel", faces="xXyYZ", tint=(1.2, 1.2, 1.2)); m.cyl(G, (8, 9), (mid[2] - 5, mid[2] - 4.4), 4.2, "lawn", n=24, caps="Z")


def bar(m, F, h, y, seg, r):
    """창 모양 안에만 놓이는 가는 살."""
    from shapely.geometry import LineString
    g = LineString([seg[:2], seg[2:]]).intersection(h)
    for q in getattr(g, "geoms", [g]):
        if q.is_empty or q.length < .2: continue
        x0, z0, x1, z1 = q.bounds; m.rect(F, (x0 - .035, x1 + .035), (z0 - .035, z1 + .035), y, "alu_bronze", r)


def block(m, sp, q, far):
    """덩어리 하나: 벽 자리표의 네모(x0~x1 비율 또는 m, y0~y1 m)를 z0~z1(지붕에서 잰 높이. ground면 터에서)로. windows = 층마다의 띠창 [(아래, 위)]."""
    e = edge_of(sp, q["edge"]); F, L = e["F"], e["L"]; f = lambda v: v * L if abs(v) <= 1 else v; x, y = (f(q["x0"]), f(q["x1"])), (q["y0"], q["y1"]); base = sp["z0"] if q.get("ground") else sp["top"]; z = (base + q["z0"], base + q["z1"]); k = look(sp, q)
    gate, side = None, 1
    if q.get("ground") and sp["door"]:      # 정문을 가리는 덩어리에는 드나드는 구멍을 낸다. 정문은 덩어리의 앞이나 뒤에 있다
        d = edge_of(sp, sp["door"][0]); p = d["F"].p(sp["door"][1], 0, 0) - F.o; u, v = float(p @ F.X), float(p @ F.Y)
        if x[0] + 1.5 < u < x[1] - 1.5 and y[0] - .1 <= v <= y[1] + .1 and abs(abs(d["F"].Y @ F.Y) - 1) < .02: gate, side = (u - 1.45, u + 1.45, z[0] - .02, sp["z0"] + 2.95), 1 if d["F"].Y @ F.Y > 0 else -1
    m.box(F, x, y, z, k["mat"], faces=("xXyZ" if side > 0 else "xXYZ") if gate else "xXyYzZ" if q["z0"] > .5 else "xXyYZ", tint=k["tint"])
    if gate: face = y[1] if side > 0 else y[0]; m.wall(F, x, z, face, [gate], k["mat"], side, tint=k["tint"]); m.reveal(F, gate, (v, face) if side > 0 else (face, v), k["mat"], tint=k["tint"])
    if q.get("cap"): m.box(F, (x[0] - q["cap"], x[1] + q["cap"]), (y[0] - q["cap"], y[1] + q["cap"]), (z[1], z[1] + .3), "concrete_smooth", faces="xXyYzZ")
    for a, b in q.get("windows") or []:
        for yy, r in ((y[1] + .02, 1), (y[0] - .02, -1)):
            cut = [gate[0] - .3, gate[1] + .3] if gate and r == side and base + a < gate[3] else None
            for u, v in ((x[0] + .4, cut[0]), (cut[1], x[1] - .4)) if cut else ((x[0] + .4, x[1] - .4),): m.rect(F, (u, v), (base + a, base + b), yy, "window_far", r)
        for xx, r in ((x[1] + .02, 1), (x[0] - .02, -1)): m.side(F, (y[0] + .4, y[1] - .4), (base + a, base + b), xx, "window_far", r)


def hidden(sp, e):
    """벽 e에서 터에 선 덩어리(block의 ground)가 가리는 구간들. 설비와 얼룩을 달지 않는다."""
    from shapely.geometry import LineString
    out = []
    for q in sp["s"].get("extra") or []:
        if q["kind"].startswith("w_") and q.get("edge") == e["i"] and "x0" in q: out.append((q["x0"] - .3, q["x1"] + .3)); continue      # 구역 파일의 덩어리(west.py)는 그 구간을 통째로 차지한다
        if q["kind"] != "block" or not q.get("ground"): continue
        g = edge_of(sp, q["edge"]); f = lambda v: v * g["L"] if abs(v) <= 1 else v; P = Polygon([g["F"].p(a, b, 0)[:2] for a, b in ((f(q["x0"]), q["y0"]), (f(q["x1"]), q["y0"]), (f(q["x1"]), q["y1"]), (f(q["x0"]), q["y1"]))]).buffer(.3); c = LineString([e["F"].p(0, .1, 0)[:2], e["F"].p(e["L"], .1, 0)[:2]]).intersection(P)
        if not c.is_empty: u = sorted(float((np.array(p) - e["a"]) @ e["F"].X[:2]) for p in c.coords); out.append((u[0] - .3, u[1] + .3))
    return out


def tube(m, sp, q, far):
    """둥근 탑. 층마다 굽은 창(windows)이나 뚜껑."""
    e = edge_of(sp, q["edge"]); F = e["F"]; c = (e["L"] * q["at"], q["y"]); z0 = sp["z0"] - .4; z1 = sp["top"] + q.get("rise", 1.5); k = look(sp, q); r = q["r"]; n = 14 if far else 36; m.cyl(F, c, (z0, z1), r, k["mat"], n=n, tint=k["tint"], caps="Z")
    if q.get("cap"): m.cyl(F, c, (z1 - 1., z1 + .1), r + .35, k["mat"], n=n, tint=k["tint"], caps="zZ")
    for L in sp["levels"] if q.get("slots") else []:      # 밖을 보는 쪽에 흰 테를 두른 세로 창
        for i in range(q["slots"]): t = math.pi * (i + .5) / q["slots"]; G = Frame(F.p(c[0] + math.cos(t) * r, c[1] + math.sin(t) * r, 0), F.X[:2] * math.sin(t) - F.Y[:2] * math.cos(t), F.X[:2] * math.cos(t) + F.Y[:2] * math.sin(t)); m.rect(G, (-.62, .62), (L["z"] + .85, L["z"] + 2.95), .05, "paint_white", 1); pane(m, G, (-.45, .45, L["z"] + 1., L["z"] + 2.8), .07, (.5, .6, .62))
    for L in sp["levels"] if q.get("windows") else []: m.cyl(F, c, (L["z"] + 1., L["z"] + 2.3), r + .02, "window_far", n=n)


def cornice(m, sp, q, far):
    """지붕 둘레를 도는 내민 띠(붉은 처마 띠, 얇은 지붕판)."""
    h, d = q.get("h", 1.2), q.get("d", .5); top = sp["top"] + sp["s"]["parapet"] + q.get("z", 0.); k = look(sp, q); P = sp["poly"]; ring = np.array(P.buffer(d, join_style=2).exterior.coords)[::-1]; ring = ring if Polygon(ring).exterior.is_ccw else ring[::-1]
    for a, b in zip(ring[:-1], ring[1:]):
        F = Frame((a[0], a[1], 0), b - a); L = float(np.hypot(*(b - a))); m.rect(F, (0, L), (top - h, top), 0, k["mat"], 1, tint=k["tint"]); m.flat(F, (0, L), (-d - .3, 0), top - h, k["mat"], -1, tint=k["tint"]); m.flat(F, (0, L), (-d - .3, 0), top, k["mat"], 1, tint=k["tint"])


def solar(m, sp, q, far):
    """옥상에 비스듬히 세운 태양광판의 줄. 멀리서 보는 판에만 쓴다. 가까이에서는 한 대씩 놓는다(fittings.rooftop)."""
    if not far: return
    e = edge_of(sp, q["edge"]); F, L = e["F"], e["L"]; z = sp["top"] + .4
    for i in range(q.get("rows", 3)):
        y = -q.get("y", 3.) - i * 4.4; a, b = L * q.get("x0", .05), L * q.get("x1", .95); m.quad([F.p(a, y, z), F.p(b, y, z), F.p(b, y - 3.2, z + 1.7), F.p(a, y - 3.2, z + 1.7)], "window_far", Z, tint=(.5, .65, 1.1))
        if not far:
            for x in np.arange(a, b + .1, 4.): m.beam(F.p(x, y - 3.2, z - .4), F.p(x, y - 3.2, z + 1.7), .08, .08, "steel_gray")


def code(m, sp, q, far):
    """건물 번호(A3, B2...). 글자의 색은 구역의 색이다."""
    if far: return
    e = edge_of(sp, q["edge"]); t = sp["code"]; h = q.get("h", 1.35); x = e["L"] * q.get("at", .06); top = next((sp["levels"][n]["z"] for a, b, n in e["low"] if a <= x <= b), sp["top"]) + sp["s"]["parapet"]; write(m, e["F"], t, h, e["L"] * q.get("at", .06), top - q.get("down", .4) - h, y=q.get("y", .06), tint=ZONE_INK.get(t[0], (.2, .2, .2)))


KINDS = dict(porch=porch, drum=drum, vault=vault, arch=arch, flare=flare, block=block, tube=tube, cornice=cornice, solar=solar, code=code)


def rooms_at(sp):
    """방이 차지하는 터와 그 꼭대기: [(바깥벽의 두께만큼 들인 윤곽, 높이)]. 낮은 동은 제 지붕까지만이다. 둥글린 모서리의 바깥은 방이 아니라 그 앞에 세운 유리(어울림관의 탑)를 남긴다."""
    from generic import notch      # 이 파일을 먼저 읽는 쪽이라 부를 때 읽는다
    lows = [g for _, g in sp["lows"]]; rest = sp["poly"].difference(shapely.unary_union(lows)) if lows else sp["poly"]
    return [(notch(sp, g).buffer(-.28, join_style=2) if sp["s"].get("round_at") else g.buffer(-.28, join_style=2), z) for g, z in [(rest, sp["top"]), *((g, sp["levels"][n]["z"]) for n, g in sp["lows"])]]


def piece(m, i, s0, s1, t0, t1):
    """면 i의 일부(변 0→1을 따라 s, 변 0→3을 따라 t)를 새 면으로 옮겨 적는다."""
    at = lambda A: np.array([(A[0] * (1 - s) + A[1] * s) * (1 - t) + (A[3] * (1 - s) + A[2] * s) * t for s, t in ((s0, t0), (s1, t0), (s1, t1), (s0, t1))]); n = len(m)
    m.quad(at(m.P[i]), m.mat[i], uv=at(m.UV[i]), tint=m.tint[i], group=m.group[i], lm=m.lm[i], wear=m.wear[i], normals=at(m.N[i]), room=m.room[i], glow=m.glow[i], sheet=m.sheet[i])
    if len(m) > n and i in m.more: m.more[n] = m.more[i]


def trim(m, start, sp):
    """붙인 덩어리의 면에서 방 안으로 들어온 몫을 잘라 낸다. 지붕 위로 솟은 몫은 남긴다.
    덩어리는 밖에서 본 꼴만 생각하고 지어 터 안쪽까지 들어간다. 그대로 두면 강의실 한가운데에 바깥 돌벽이 선다."""
    from shapely.geometry import LineString
    for region, top in rooms_at(sp):
        if region.is_empty: continue
        shapely.prepare(region)
        for i in range(start, len(m)):
            P = m.P[i]; lo, hi = P[:, 2].min(), P[:, 2].max()
            if lo > top - .1: continue
            zone = region; mid = (lo + min(hi, top)) / 2
            for lv, g in sp["open"].items():      # 벽 없이 트인 자리(필로티)에 선 기둥과 벽은 둔다
                L = sp["levels"][lv]
                if L["z"] - .5 < mid < L["z"] + L["h"]: zone = zone.difference(g)
            upright = np.hypot(*(P[0] - P[3])[:2]) < .01 and np.hypot(*(P[1] - P[2])[:2]) < .01; line = LineString(P[[0, 1], :2]) if upright else None
            if not upright or line.length < .01:
                if hi < top - .05 and all(shapely.contains_xy(zone, *q[:2]) for q in P): m.P[i] = np.tile(P[:1], (4, 1))
                continue
            cut = line.intersection(zone)
            if cut.length < .05: continue
            spans = sorted(tuple(sorted(line.project(shapely.geometry.Point(c)) / line.length for c in (g.coords[0], g.coords[-1]))) for g in getattr(cut, "geoms", [cut]) if g.geom_type == "LineString"); x = 0.
            for a, b in spans:
                if a - x > .004: piece(m, i, x, a, 0, 1)
                z0, z1 = P[0, 2], P[3, 2]
                if hi > top + .02 and abs(z1 - z0) > .05: t = (top - .05 - z0) / (z1 - z0); piece(m, i, a, b, *((max(t, 0), 1) if z1 > z0 else (0, min(t, 1))))
                x = max(x, b)
            if 1 - x > .004: piece(m, i, x, 1, 0, 1)
            m.P[i] = np.tile(P[:1], (4, 1))


def doorway(m, start, sp):
    """걸어 드는 정문 앞을 덮은 마감(그려 넣은 유리문, 골판)에 문의 구멍을 낸다. 벽에서 60cm 안에 나란히 선 면만 본다."""
    e = edge_of(sp, sp["door"][0]); F = e["F"]; u0, u1 = sp["door"][1] - .95, sp["door"][1] + .95; z1 = sp["z0"] + 2.25
    for i in range(start, len(m)):
        P = m.P[i]; y = (P[:, :2] - F.o[:2]) @ F.Y[:2]
        if y.max() > .6 or y.min() < -.3 or abs(m.N[i][0][:2] @ F.Y[:2]) < .9 or np.hypot(*(P[0] - P[3])[:2]) > .01 or np.hypot(*(P[1] - P[2])[:2]) > .01 or abs(P[0, 2] - P[1, 2]) > .01 or abs(P[3, 2] - P[2, 2]) > .01: continue
        x = (P[:, :2] - F.o[:2]) @ F.X[:2]; L, H = x[1] - x[0], P[3, 2] - P[0, 2]
        if abs(L) < .02 or abs(H) < .02: continue
        s0, s1 = sorted(np.clip(((u0 - x[0]) / L, (u1 - x[0]) / L), 0, 1)); t0, t1 = sorted(np.clip(((sp["z0"] - .5 - P[0, 2]) / H, (z1 - P[0, 2]) / H), 0, 1))
        if s1 - s0 < .001 or t1 - t0 < .001: continue
        for a in ((0, s0, 0, 1), (s1, 1, 0, 1), (s0, s1, 0, t0), (s0, s1, t1, 1)):
            if a[1] - a[0] > .002 and a[3] - a[2] > .002: piece(m, i, *a)
        m.P[i] = np.tile(P[:1], (4, 1))


def solids(m, start, sp):
    """붙인 덩어리에서 걷는 사람을 막는 선분: 터에서 1m 높이로 자른 자국. 정문으로 드는 길은 비운다. 반환: [(x0, y0, x1, y1)]."""
    from shapely.geometry import LineString
    z = sp["z0"] + 1.; lines = []
    for i in range(start, len(m)):
        P = m.P[i]
        if not P[:, 2].min() < z < P[:, 2].max() or abs(m.N[i][0][2]) > .5: continue
        hits = [P[k, :2] + (P[(k + 1) % 4, :2] - P[k, :2]) * (z - P[k, 2]) / (P[(k + 1) % 4, 2] - P[k, 2]) for k in range(4) if (P[k, 2] < z) != (P[(k + 1) % 4, 2] < z)]
        if len(hits) == 2 and np.hypot(*(hits[1] - hits[0])) > .02: lines.append(LineString(np.round(hits, 2)))
    if not lines: return []
    g = shapely.ops.linemerge(shapely.node(shapely.unary_union(lines))) if len(lines) > 1 else lines[0]; g = g.simplify(.08)
    if sp.get("door"):
        e = edge_of(sp, sp["door"][0]); p = e["F"].p(sp["door"][1], -.5, 0)[:2]; g = g.difference(LineString([p, e["F"].p(sp["door"][1], 9., 0)[:2]]).buffer(1.25, cap_style=2))
    return [(*a, *b) for q in getattr(g, "geoms", [g]) if q.geom_type == "LineString" for a, b in zip(q.coords[:-1], q.coords[1:]) if np.hypot(b[0] - a[0], b[1] - a[1]) > .05]


def smooth(m, start, sp):
    """굽은 몸통(체육관의 타원)의 벽을 매끈하게 비춘다. 외곽선은 8m짜리 곧은 벽이지만, 꼭짓점마다 이웃한 두 벽의 가운데 방향을 주고 그 사이를 잇는다."""
    R = sp["ring"]; n = len(R); D = np.roll(R, -1, 0) - R; L = np.hypot(*D.T); N = np.column_stack([D[:, 1], -D[:, 0]]) / L[:, None]; V = N + np.roll(N, 1, 0); V /= np.hypot(*V.T)[:, None]
    for i in range(start, len(m)):
        P, Q = m.P[i], m.N[i]
        if abs(Q[0][2]) > .2: continue
        out = []
        for p in P:
            t = np.clip(((p[:2] - R) * D).sum(1) / L ** 2, 0, 1); d = np.hypot(*(R + D * t[:, None] - p[:2]).T); k = int(d.argmin())
            if d[k] > .5 or N[k] @ Q[0][:2] < .9: break
            v = V[k] * (1 - t[k]) + V[(k + 1) % n] * t[k]; out.append((*v / np.hypot(*v), 0.))
        if len(out) == 4: m.N[i] = np.array(out)


def extras(m, sp, far=False):
    start = len(m)
    import campus_south, harbour, claddings, north, south, west      # 이 파일의 도구를 쓰므로 부를 때 읽는다
    books = (KINDS, west.KINDS, south.KINDS, north.KINDS, harbour.KINDS, campus_south.KINDS, claddings.KINDS); own = {k: f for b in books for k, f in b.items()}; assert len(own) == sum(map(len, books)), "구역 파일끼리 모양의 이름이 겹친다"
    for q in sp["s"].get("extra") or []: own[q["kind"]](m, sp, q, far)
    if sp.get("rooms") and not sp["s"].get("shell"): trim(m, start, sp)      # 껍질 건물(대강당)은 덩어리가 곧 외벽이다
    if sp.get("rooms") and sp.get("door") and not far: doorway(m, start, sp)
    if not far: sp["solids"] = solids(m, start, sp)
