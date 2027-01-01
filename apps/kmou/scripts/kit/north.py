"""로드뷰를 보고 그 건물에만 있는 모양을 짓는다: 북쪽(C, D, E 구역).

대조표(campus/inventory.json)의 style.extra에 {"kind": 이름, ...}으로 적으면 mass.extras가 아래 KINDS에서 찾아 부른다. 함수의 꼴은 mass.py와 같다: f(m, sp, q, far). far면 멀리서 보는 가벼운 판이다.
본 것은 campus/refs/roadview.md와 facades.md에 적는다.
"""
import math

import numpy as np
from letters import plate
from mass import edge_of, look
from mesh import Frame, Z
from panes import pane
from shapely.geometry import Point, box

WHITE = (1.38, 1.38, 1.38)


def prism(m, F, ring, y, mat, ends="yY", skip=(), **k):
    """벽면(x, z)의 볼록한 다각형을 y 방향으로 밀어낸 덩어리. skip = 짓지 않을 옆면의 번호."""
    c = np.mean(ring, 0); n = len(ring)
    for i in range(n):
        if i in skip: continue
        a, b = ring[i], ring[(i + 1) % n]; mid = ((a[0] + b[0]) / 2 - c[0], (a[1] + b[1]) / 2 - c[1]); d = (b[1] - a[1], a[0] - b[0]); s = 1 if d[0] * mid[0] + d[1] * mid[1] > 0 else -1
        m.quad([F.p(a[0], y[0], a[1]), F.p(b[0], y[0], b[1]), F.p(b[0], y[1], b[1]), F.p(a[0], y[1], a[1])], mat, (F.X * d[0] + Z * d[1]) * s, **k)
    for e, v, s in (("y", y[0], -1), ("Y", y[1], 1)):
        if e in ends:
            for i in range(1, n - 1): m.quad([F.p(ring[0][0], v, ring[0][1]), F.p(ring[i][0], v, ring[i][1]), F.p(ring[i + 1][0], v, ring[i + 1][1]), F.p(ring[i + 1][0], v, ring[i + 1][1])], mat, F.Y * s, uv=[ring[0], ring[i], ring[i + 1], ring[i + 1]], **k)


def slab(m, a, b, c, d, t, mat, **k):
    """네 점(a-b가 윗선, d-c가 밑선)의 판을 두께 t로. 비스듬한 난간벽에 쓴다."""
    a, b, c, d = (np.asarray(p, float) for p in (a, b, c, d)); n = np.cross(b - a, Z); n = n / np.linalg.norm(n) * t / 2
    m.quad([a + n, b + n, c + n, d + n], mat, n, **k); m.quad([a - n, b - n, c - n, d - n], mat, -n, **k); m.quad([a - n, b - n, b + n, a + n], mat, Z, **k)
    for p, q, o in ((a, d, a - b), (b, c, b - a)): m.quad([p - n, p + n, q + n, q - n], mat, o, **k)


def portico(m, sp, q, far):
    """해사대학관의 정면: 굵은 기둥 다섯과 양 끝 벽기둥이 5층 높이로 서서 좁은 창이 줄지은 상자를 받친다. 기둥은 뒤쪽 벽의 창 칸 사이에 맞춰 선다. mass.portico의 자리와 값(터를 넓히는 apron이 읽는다)을 그대로 쓴다."""
    e = edge_of(sp, q["edge"]); F = e["F"]; c = e["L"] * q["at"]; w, d = q["w"], q["d"]; a, b = c - w / 2, c + w / 2; z0 = sp["z0"]; k = dict(tint=look(sp, q)["tint"]); mat = look(sp, q)["mat"]; zb, zt = sp["levels"][-1]["z"] - .35, sp["top"] + sp["s"]["parapet"] + .55
    n = q["windows"]; W = [(a + 1.1 + (w - 2.2) * (i + .5) / n - .36, a + 1.1 + (w - 2.2) * (i + .5) / n + .36, zb + 2.5, zb + 4.8) for i in range(n)]
    m.wall(F, (a, b), (zb + .7, zt), d, W, mat, **k); m.quad([F.p(a, d - .5, zb), F.p(b, d - .5, zb), F.p(b, d, zb + .7), F.p(a, d, zb + .7)], mat, F.Y - Z, **k); m.flat(F, (a, b), (0, d - .5), zb, mat, -1, **k)
    for h in W:
        pane(m, F, h, d - .3 if not far else d + .02, (.42, .58, .58))
        if not far: m.reveal(F, h, (d - .3, d), mat, **k)
    for x, r in ((a, -1), (b, 1)): m.side(F, (-6, d), (zb + .7, zt), x, mat, r, **k); m.side(F, (-6, d - .5), (zb, zb + .7), x, mat, r, **k)
    m.flat(F, (a, b), (-14, d), zt - .5, "roof_gray", 1); m.rect(F, (a, b), (sp["top"], zt), -14, mat, -1, **k); m.box(F, (a - .12, b + .12), (d - .4, d + .12), (zt - .12, zt + .12), "concrete_smooth", faces="xXyYzZ")
    for x in (a, b): m.box(F, (x - .12, x + .12) if x == a else (x - .12, x + .12), (-14, d - .4), (zt - .12, zt + .12), "concrete_smooth", faces="xXZ")
    g = q["grid"]; N = q["cols"] + 1; lo = c - g * N / 2; pw = 1.4
    for x in (lo, lo + g * N): m.box(F, (x - pw, x + pw), (0, d - .7), (z0 - .5, zb), mat, faces="xXY", **k)
    for i in range(1, N):
        x = lo + g * i; m.box(F, (x - .72, x + .72), (d - 2.3, d - .8), (z0 - .5, zb), mat, faces="xXyY", **k); m.box(F, (x - .4, x + .4), (0, d - 2.3), (zb - .75, zb), mat, faces="xXz", **k)
    if not far: m.box(F, (lo, lo + g * N), (d - 2.0, d - 1.1), (zb - .6, zb), mat, faces="yYz", **k)      # 기둥머리를 잇는 보
    steps(m, F, a + 1., b - 1., d, z0, q["drop"], far)


def steps(m, F, a, b, y0, z0, drop, far):
    """앞의 길까지 내려가는 넓은 돌계단과, 바깥으로 벌어지며 비스듬히 내려오는 흰 옆벽. 디딤판은 굽은 비탈(build_ground.py의 smoothstep, 9m)에 맞춘다."""
    st = dict(tint=(1.62, 1.52, 1.36)); m.flat(F, (a, b), (0, y0 + 2.6), z0 + .06, "stone_sill", 1, **st); n = 5 if far else round(drop / .165); T = np.linspace(0, 1, 400); S = T * T * (3 - 2 * T) * .7 + T * .3; Y = [y0 + 2.6 + 9 * float(np.interp(i / n, S, T)) for i in range(n + 1)]
    for i in range(n):
        z = z0 + .06 - drop * i / n; m.flat(F, (a, b), (Y[i], Y[i + 1] + .03), z, "stone_sill", 1, **st); m.rect(F, (a, b), (z - drop / n, z - .03), Y[i + 1], "stone_sill", 1, tint=(1.36, 1.28, 1.15)); m.rect(F, (a, b), (z - .03, z), Y[i + 1] + .03, "stone_sill", 1, **st)
    ze = z0 - drop; m.rect(F, (a, b), (ze - 1.2, ze), Y[-1] + .02, "stone_sill", 1, tint=(1.36, 1.28, 1.15))
    for x, s in ((a - .25, -1), (b + .25, 1)):
        slab(m, F.p(x, y0 - .7, z0 + 1.05), F.p(x, y0 + 3., z0 + 1.05), F.p(x, y0 + 3., z0 - 1), F.p(x, y0 - .7, z0 - 1), .5, "stucco", tint=WHITE); slab(m, F.p(x, y0 + 3., z0 + 1.05), F.p(x + 1.6 * s, y0 + 12.2, ze + .6), F.p(x + 1.6 * s, y0 + 12.2, ze - 1), F.p(x, y0 + 3., ze - 1), .5, "stucco", tint=WHITE)


def lathe(m, F, c, prof, mat, n=32, hide=None, **k):
    """반지름과 높이의 선 [(r, z), ...]을 돌려 만든 둥근 몸. 둥근 탑의 어깨와 꼭대기 테에 쓴다. hide(자리, 높이)가 참인 면은 짓지 않는다(방 안으로 벽이 들어가지 않게)."""
    A = [2 * math.pi * i / n for i in range(n + 1)]; at = lambda a, r, z: F.p(c[0] + math.cos(a) * r, c[1] + math.sin(a) * r, z); rad = lambda a: F.X * math.cos(a) + F.Y * math.sin(a)
    for (r0, z0), (r1, z1) in zip(prof[:-1], prof[1:]):
        h = math.hypot(r1 - r0, z1 - z0); nr = lambda a: rad(a) * (z1 - z0) / h + Z * (r0 - r1) / h
        for a, b in [q for q in zip(A[:-1], A[1:]) if not (hide and hide(at((q[0] + q[1]) / 2, max(r0, r1), 0)[:2], (z0 + z1) / 2))]: m.quad([at(a, r0, z0), at(b, r0, z0), at(b, r1, z1), at(a, r1, z1)], mat, nr((a + b) / 2), normals=[nr(a), nr(b), nr(b), nr(a)], uv=[(a * 3, z0), (b * 3, z0), (b * 3, z1), (a * 3, z1)], **k)


def rod(m, a, b, r, mat, n=14, **k):
    """비스듬한 둥근 기둥."""
    a, b = np.asarray(a, float), np.asarray(b, float); t = (b - a) / np.linalg.norm(b - a); s = np.cross(t, Z); s = s / np.linalg.norm(s) if np.linalg.norm(s) > 1e-6 else np.array([1., 0, 0]); u = np.cross(s, t); nr = lambda i: s * math.cos(2 * math.pi * i / n) + u * math.sin(2 * math.pi * i / n); L = float(np.linalg.norm(b - a))
    for i in range(n): m.quad([a + nr(i) * r, a + nr(i + 1) * r, b + nr(i + 1) * r, b + nr(i) * r], mat, nr(i + .5), normals=[nr(i), nr(i + 1), nr(i + 1), nr(i)], uv=[(i * .2, 0), (i * .2 + .2, 0), (i * .2 + .2, L), (i * .2, L)], **k)


def indoors(sp, p, z):
    """자리가 그 높이에서 방이 있는 곳인지. 트인 자리와 낮은 동의 위는 바깥이다."""
    if not sp["interior"] or z > sp["top"]: return False
    lv = max((i for i, L in enumerate(sp["levels"]) if L["z"] <= z), default=0); P = sp["poly"]; return (P.difference(sp["open"][lv]) if lv in sp["open"] else P).buffer(-.05).contains(Point(p))


def turret(m, sp, q, far):
    """기숙사(아치관, 가온관)의 둥근 탑. bands면 층마다 바깥을 보는 쪽에 굽은 띠창, cap이면 꼭대기에 두꺼운 둥근 테와 작은 네모 창 두 줄(계단탑). face = 창이 보는 방향(벽의 바깥이 90)."""
    e = edge_of(sp, q["edge"]); F = e["F"]; c = (e["L"] * q["at"], q["y"]); r = q["r"]; z0 = sp["z0"] + q.get("base", -.6); top = q.get("top", sp["top"] + sp["s"]["parapet"] - sp["z0"]) + sp["z0"]; n = 16 if far else 36; k = dict(tint=look(sp, q)["tint"]); mat = look(sp, q)["mat"]
    P = [(r, z0), (r, top - 2.6), (r + .5, top - 2.), (r + .5, top - .3), (r + .2, top), (0, top)] if q.get("cap") else [(r, z0), (r, top - .45), (r - .15, top - .12), (r - .5, top), (r - .7, top), (r - .7, top - .5), (0, top - .5)]
    P = [(r, v["z"]) for v in sp["levels"] if z0 < v["z"] < P[1][1] - .1] + P[1:]; P = [(r, z0), *P]
    lathe(m, F, c, P if not far or q.get("cap") else [*P[:-5], (r, top), (0, top)], mat, n, hide=lambda p, h: indoors(sp, p, h), **k); face = math.radians(q.get("face", 90)); span = math.radians(q.get("span", 150)); z = sp["z0"]; fh = q.get("fh", 3.1); R = r + .04

    def at(t): return Frame(F.p(c[0] + math.cos(t) * R, c[1] + math.sin(t) * R, 0), F.X[:2] * math.sin(t) - F.Y[:2] * math.cos(t), F.X[:2] * math.cos(t) + F.Y[:2] * math.sin(t))
    if q.get("cap"):
        for i in range(int((top - 3 - z) / fh)):
            for t in (face - .5, face + .5): G = at(t); pane(m, G, (-.28, .28, z + fh * i + 1.3, z + fh * i + 1.9), .03, (.5, .6, .62))
        return
    N = 4 if far else 8; w = R * math.tan(span / N / 2)
    for i in range(round(max(0, z0 - z) / fh) if "base" in q else 0, int((top - z - .5) / fh) if span else 0):
        a, b = z + fh * i + 1.05, z + fh * i + 2.5
        for j in range(N):
            G = at(face + span * ((j + .5) / N - .5)); pane(m, G, (-w, w, a, b), .0, (.4, .52, .52))
            if not far:
                m.box(G, (-.035, .035), (0, .05), (a, b), "plastic_white", faces="xXY"); m.rect(G, (-w, w), (a + .95, a + 1.), .03, "plastic_white", 1); m.box(G, (-w, w), (0, .1), (a - .1, a), "stucco", faces="YzZ", **k); m.box(G, (-w, w), (0, .06), (b, b + .06), "stucco", faces="YzZ", **k)


def panels(m, sp, q, far):
    """벽에 붙은 색판: 창 사이의 칸마다, 층마다. bays = 칸 번호들(없으면 하나 걸러)."""
    e = edge_of(sp, q["edge"]); F = e["F"]; B = e["bays"]; w = q.get("w", .9) / 2
    for i in range(1, len(B) - 1):
        if (i in q["bays"]) if "bays" in q else i % 2:
            for L in sp["levels"][q.get("from", 0):]: m.box(F, (B[i] - w, B[i] + w), (0, .07), (L["z"] + .9, L["z"] + 2.5), "paint_color", faces="Y" if far else "xXYzZ", tint=tuple(q["tint"]))


def passage(m, sp, q, far):
    """둥근 지붕을 인 통로(기숙사 입구). 벽에서 밖으로 len만큼 나간다."""
    e = edge_of(sp, q["edge"]); F = e["F"]; x = e["L"] * q["at"]; z = sp["z0"] + q.get("z", 0); n = 6 if far else 14; r = q.get("r", 1.7); y = (q.get("y", 0.), q.get("y", 0.) + q["len"]); k = dict(tint=WHITE); t = .22; h = 1.9
    for s in (-1, 1):
        for rr, o in ((r, -1), (r + t, 1)): m.side(F, y, (z - .8, z + h), x + s * rr, "stucco", s * o, **k)
    A = [math.pi * i / n for i in range(n + 1)]; p = lambda a, rr: (x + math.cos(a) * rr, z + h + math.sin(a) * rr)
    for a, b in zip(A[:-1], A[1:]):
        u = F.X * math.cos((a + b) / 2) + Z * math.sin((a + b) / 2)
        for rr, o in ((r, -1), (r + t, 1)): (x0, z0), (x1, z1) = p(a, rr), p(b, rr); m.quad([F.p(x0, y[0], z0), F.p(x1, y[0], z1), F.p(x1, y[1], z1), F.p(x0, y[1], z0)], "stucco", u * o, **k)
        (x0, z0), (x1, z1), (x2, z2), (x3, z3) = p(a, r), p(a, r + t), p(b, r + t), p(b, r); m.quad([F.p(x0, y[1], z0), F.p(x1, y[1], z1), F.p(x2, y[1], z2), F.p(x3, y[1], z3)], "stucco", F.Y, **k)
    for s in (-1, 1): m.rect(F, tuple(sorted((x + s * r, x + s * (r + t)))), (z - .8, z + h), y[1], "stucco", 1, **k)


def stilts(m, sp, q, far):
    """국제교류협력관의 밑: 노출 콘크리트 터벽 위의 마당, 거기서 비스듬히 벌어져 올라가 뜬 덩어리를 받치는 굵은 둥근 기둥, 밑면의 격자판, 길가의 넓은 계단과 난간벽. 뜬 앞동은 벽 5(끝)와 6(길가), 뒷동은 벽 2다."""
    E, S = edge_of(sp, 5), edge_of(sp, 6); F, G = E["F"], S["F"]; w, n = E["L"], S["L"]; z0, zp, zb = sp["z0"], sp["levels"][1]["z"], sp["levels"][3]["z"] - .35; con = "stucco"; raw = dict(tint=(.74, .74, .73)); D = 17.2
    m.flat(F, (0, w), (-D, 0), zp + .02, "paver", 1, tint=(.9, .88, .85)); steel = dict(tint=(.35, .36, .38))
    for x, y, dx, dy in ((1.3, -2.2, -.5, 1.9), (w - 1.3, -2.2, .5, 1.9), (1.4, -8.2, -.6, 1.4), (w - 1.4, -8.2, .6, 1.4), (1.6, -14.4, -.5, -1.), (w - 1.6, -14.4, .5, -1.)): rod(m, F.p(x, y, zp - .1), F.p(x + dx, y + dy, zb + .1), .52, con, 8 if far else 20, **raw)
    K = edge_of(sp, 2)      # 뒷동의 트인 층에 선 곧은 기둥
    m.flat(K["F"], (0, K["L"]), (-3.4, 0), sp["levels"][2]["z"] + .02, "paver", 1, tint=(.9, .88, .85))
    for x in (2., 8., 14., 19.): m.cyl(K["F"], (x, -.9), (sp["levels"][2]["z"] - .1, zb + .1), .38, con, n=8 if far else 18, **raw)
    m.rect(K["F"], (0, K["L"]), (sp["levels"][2]["z"] - .02, sp["levels"][2]["z"] + .9), .03, "glass_panel", 1, tint=(.6, .8, .78))
    if not far:
        for i in range(3):
            for j in range(7): m.flat(F, (.9 + i * 2.5, 2.3 + i * 2.5), (-2.2 - j * 2.3, -.8 - j * 2.3), zb - .03, "grille", -1, tint=(.35, .35, .36))
        for H, L in ((F, w), (G, n)):      # 난간과 폼타이 구멍
            for z in (.35, .7, 1.05): m.box(H, (0, L), (-.2, -.16), (zp + z - .02, zp + z + .02), "steel_gray", faces="yYzZ", **steel)
            for x in np.arange(.1, L, 1.6): m.box(H, (x, x + .05), (-.2, -.15), (zp, zp + 1.07), "steel_gray", faces="xXyY", **steel)
            for x in np.arange(.6, L - .3, 1.2):
                for z in np.arange(z0 + .5, zp, .9): m.rect(H, (x - .025, x + .025), (z - .025, z + .025), .012, "plastic_dark", 1)
            m.rect(H, (0, L), (zp - 1.72, zp - 1.69), .01, "plastic_dark", 1)
    st = dict(tint=(.5, .45, .41)); N = 4 if far else 26; a, b = 1.5, 13.5; h = zp - z0      # 길을 따라 오르는 나무 디딤 계단
    for i in range(N): x = a + (b - a) * i / N; z = z0 + h * (i + 1) / N; m.flat(G, (x, x + (b - a) / N), (.0, 3.2), z, "concrete_slab", 1, **st); m.side(G, (0., 3.2), (z - h / N, z), x, con, -1, tint=(.7, .68, .66))
    m.flat(G, (b, n), (0, 3.2), zp, "concrete_slab", 1, **st); m.box(G, (b, n), (3.2, 3.55), (z0 - .5, zp + .9), con, faces="xXyYZ", **raw); m.side(G, (0, 3.2), (z0 - .5, zp), n, con, 1, **raw)
    slab(m, G.p(a - 1.2, 3.37, z0 + .8), G.p(b, 3.37, zp + .9), G.p(b, 3.37, z0 - .5), G.p(a - 1.2, 3.37, z0 - .5), .35, con, **raw)


def oriel(m, sp, q, far):
    """벽에서 나온 흰 테의 유리 상자를 층마다 하나씩(국제교류협력관의 끝 면)."""
    e = edge_of(sp, q["edge"]); F = e["F"]; a, b = q["x"]; d = q.get("d", .7); k = dict(tint=WHITE)
    for L in sp["levels"][q["from"]:]:
        u, v = L["z"] + .45, L["z"] + L["h"] - .55; m.box(F, (a, b), (0, d), (u, v), "stucco", faces="xXzZ", **k); m.wall(F, (a, b), (u, v), d, [(a + .15, b - .15, u + .15, v - .15)], "stucco", **k); pane(m, F, (a + .15, b - .15, u + .15, v - .15), d - .08, (.42, .6, .6))
        if not far:
            for i in range(1, 4): x = a + (b - a) * i / 4; m.rect(F, (x - .03, x + .03), (u, v), d - .03, "plastic_white", 1)
            m.rect(F, (a, b), (v - .85, v - .8), d - .03, "plastic_white", 1)


def span_of(e, q, a=0., b=1.): f = lambda v: v * e["L"] if abs(v) <= 1 else v; return f(q.get("x0", a)), f(q.get("x1", b))


def infill(m, sp, q, far):
    """층 사이의 벽돌: 아래 창의 위에서 위 창의 밑까지를 창 칸마다 붉은 벽돌로 메운다(다솜관). 칸 사이는 흰 기둥으로 남는다."""
    e = edge_of(sp, q["edge"]); F = e["F"]; a, b = span_of(e, q)
    for k in q["levels"]:
        for h in e["holes"][k]:
            if h[0] < a or h[1] > b: continue
            z = max([g[3] for g in e["holes"][k - 1] if g[0] < h[1] and g[1] > h[0]], default=h[2] - 1.6); m.rect(F, (h[0] - .12, h[1] + .12), (z + .06, h[2] - .07), .025, "brick_red", 1, tint=tuple(q.get("tint", (.8, .55, .5))))
    for x in [x for x in e["bays"] if a - .5 < x < b + .5] if q.get("posts") else []: m.box(F, (x - .28, x + .28), (0, .32), (sp["levels"][q["posts"][0]]["z"], sp["levels"][q["posts"][1]]["z"]), "stucco", faces="xXY", tint=WHITE)


def jut(m, sp, q, far):
    """위층만 벽보다 앞으로 나온 덩어리. 창은 같은 자리에 깊게 뚫린다."""
    e = edge_of(sp, q["edge"]); F = e["F"]; a, b = span_of(e, q); d = q["d"]; lo, hi = q["levels"]; L = sp["levels"]; z0 = L[lo]["z"] - q.get("down", .2); z1 = L[hi]["z"] + L[hi]["h"] + (sp["s"]["parapet"] if hi == len(L) - 1 else 0) + q.get("up", 0); k = dict(tint=look(sp, q)["tint"]); mat = look(sp, q)["mat"]
    H = [h for lv in e["holes"][lo:hi + 1] for h in lv if h[0] > a + .1 and h[1] < b - .1]
    if q.get("round"):      # 배의 창처럼 둥근 창
        W = box(a, z0, b, z1); R = [Point((h[0] + h[1]) / 2, (h[2] + h[3]) / 2).buffer(q["round"], quad_segs=3 if far else 8) for h in H]
        for c in R: W = W.difference(c); plate(m, F, c, d - .12, "window_far", 1, tint=(.9, 1., 1.05)); plate(m, F, c.buffer(.14).difference(c), d + .04, "plastic_white", 1); b0 = c.bounds; x = (b0[0] + b0[2]) / 2; m.rect(F, (x - .03, x + .03), (b0[1], b0[3]), d - .1, "alu_bronze", 1)
        plate(m, F, W, d, mat, 1, **k)
    else: m.wall(F, (a, b), (z0, z1), d, H, mat, **k)
    m.flat(F, (a, b), (0, d), z0, mat, -1, **k); m.flat(F, (a, b), (-.3, d), z1, "stone_sill", 1)
    for x, s in ((a, -1), (b, 1)): m.side(F, (0, d), (z0, z1), x, mat, s, **k)
    for h in [] if q.get("round") else H:
        if far: pane(m, F, h, d + .02, (.45, .58, .6))
        else: m.reveal(F, h, (0, d), mat, **k)


def awning(m, sp, q, far):
    """벽에 비스듬히 달린 긴 차양(붉은 기와)."""
    e = edge_of(sp, q["edge"]); F = e["F"]; a, b = span_of(e, q); z = sp["levels"][q["level"]]["z"] + q.get("z", 0); d, h = q["d"], q["h"]; t = tuple(q["tint"]); m.quad([F.p(a, 0, z + h), F.p(b, 0, z + h), F.p(b, d, z), F.p(a, d, z)], "paint_color", F.Y * h + Z * d, tint=t); m.rect(F, (a, b), (z - .22, z), d, "paint_color", 1, tint=t); m.flat(F, (a, b), (0, d), z - .22, "stucco", -1, tint=WHITE)
    for x, s in ((a, -1), (b, 1)): m.quad([F.p(x, 0, z + h), F.p(x, d, z), F.p(x, d, z - .22), F.p(x, 0, z - .22)], "paint_color", F.X * s, tint=t)
    if not far:
        for x in np.arange(a + .6, b, .6): m.beam(F.p(x, 0, z + h + .02), F.p(x, d, z + .02), .09, .07, "paint_color", tint=t)


def helix(m, sp, q, far):
    """벽 끝에 붙은 흰 나선 계단: 가운데 기둥과, 층마다 한 바퀴 도는 둥근 난간판(예섬관)."""
    if q.get("of") and sp["id"] != q["of"]: return
    e = edge_of(sp, q["edge"]); F = e["F"]; c = (e["L"] * q["at"], q["y"]); r = q["r"]; k = dict(tint=look(sp, q)["tint"]); z0 = sp["z0"]; H = sp["top"] - z0 + q.get("rise", 0); turns = q.get("turns", len(sp["levels"])); n = (12 if far else 30) * turns; lift = H / turns; at = lambda i, rr, dz: F.p(c[0] + math.cos(a0 + 2 * math.pi * i * turns / n) * rr, c[1] + math.sin(a0 + 2 * math.pi * i * turns / n) * rr, z0 + H * i / n + dz); a0 = math.radians(q.get("from", -60)); rad = lambda i: F.X * math.cos(a0 + 2 * math.pi * i * turns / n) + F.Y * math.sin(a0 + 2 * math.pi * i * turns / n)
    m.cyl(F, c, (z0 - .5, z0 + H + 1.1), .45, "stucco", n=8 if far else 16, caps="Z", **k)
    for i in range(n):
        for rr, o in ((r, 1), (r - .16, -1)): m.quad([at(i, rr, -.3), at(i + 1, rr, -.3), at(i + 1, rr, .95), at(i, rr, .95)], "stucco", rad(i + .5) * o, normals=[rad(i) * o, rad(i + 1) * o, rad(i + 1) * o, rad(i) * o], **k)
        m.quad([at(i, r - .16, .95), at(i + 1, r - .16, .95), at(i + 1, r, .95), at(i, r, .95)], "stucco", Z, **k); m.quad([at(i, .4, -.3), at(i + 1, .4, -.3), at(i + 1, r, -.3), at(i, r, -.3)], "stucco", -Z, **k); m.quad([at(i, .4, 0), at(i + 1, .4, 0), at(i + 1, r - .16, 0), at(i, r - .16, 0)], "concrete_smooth", Z)


def lattice(m, sp, q, far):
    """벽에서 나온 흰 격자 상자(해양과학기술관의 앞 동)."""
    e = edge_of(sp, q["edge"]); F = e["F"]; a, b = span_of(e, q); z = (sp["z0"] + q["z0"], sp["z0"] + q["z1"]); d = q["d"]; k = dict(tint=WHITE); nx, nz = q["grid"]; w, h = (b - a) / nx, (z[1] - z[0]) / nz
    m.box(F, (a, b), (0, d), z, "stucco", faces="xXzZ", **k); H = [(a + w * i + .16, a + w * (i + 1) - .16, z[0] + h * j + .16, z[0] + h * (j + 1) - .16) for i in range(nx) for j in range(nz)]; m.wall(F, (a, b), z, d, H, "stucco", **k); m.rect(F, (a, b), z, d - .3, "window_far", 1, tint=(.7, .85, .95))
    if not far:
        for g in H: m.reveal(F, g, (d - .3, d), "stucco", **k)


def flight(m, sp, q, far):
    """비탈을 따라 벽 앞으로 내려가는 긴 계단과 양옆의 낮은 벽. line = 벽에서의 거리와 터에서 잰 높이의 꺾은선."""
    e = edge_of(sp, q["edge"]); F = e["F"]; x = e["L"] * q["at"]; w = q["w"] / 2; Y, H = (np.array(v, float) for v in zip(*q["line"])); z0 = sp["z0"]; drop = H[0] - H[-1]; n = 5 if far else max(3, round(drop / .17)); y = [float(np.interp(drop * i / n, H[0] - H, Y)) for i in range(n + 1)]; m.flat(F, (x - w, x + w), (0, y[0]), z0 + H[0], "stone_sill", 1, tint=(1.2, 1.15, 1.05))
    for i in range(n): z = z0 + H[0] - drop * i / n; m.flat(F, (x - w, x + w), (y[i], y[i + 1] + .02), z, "stone_sill", 1, tint=(1.2, 1.15, 1.05)); m.rect(F, (x - w, x + w), (z - drop / n, z), y[i + 1], "stone_sill", 1, tint=(.85, .8, .72))
    for s in (-1, 1):
        for i in range(len(Y) - 1): X = x + s * (w + .2); slab(m, F.p(X, Y[i], z0 + H[i] + .55), F.p(X, Y[i + 1], z0 + H[i + 1] + .55), F.p(X, Y[i + 1], z0 + H[i + 1] - 1.2), F.p(X, Y[i], z0 + H[i] - 1.2), .4, "stucco", tint=(1.1, 1.08, 1.02))


def stripes(m, sp, q, far):
    """벽에 붙은 얇은 판: [(x0, x1, z0, z1)](벽을 따른 m, 터에서 잰 높이. z1이 0이면 지붕까지). 분홍빛 벽기둥, 여닫이 철문, 환기구에 쓴다."""
    F = edge_of(sp, q["edge"])["F"]
    for a, b, u, v in q["at"]: m.box(F, (a, b), (0, q.get("d", .08)), (sp["z0"] + u, sp["z0"] + v if v else sp["top"] + sp["s"]["parapet"]), q.get("wall", "stucco"), faces="xXYzZ", tint=tuple(q["tint"]))


def posts(m, sp, q, far):
    """땅에서 지붕까지 벽 밖에 선 네모 기둥: 창 칸 every개마다 하나(해사대학 신관)."""
    e = edge_of(sp, q["edge"]); F = e["F"]
    for x in e["bays"][::q.get("every", 2)]: m.box(F, (x - q["w"] / 2, x + q["w"] / 2), (-.3, q["d"]), (sp["z0"] - .5, sp["top"] + sp["s"]["parapet"]), look(sp, q)["mat"], faces="xXyYZ", tint=look(sp, q)["tint"])


def discs(m, sp, q, far):
    """둥근 창: [(벽을 따른 m, 터에서 잰 높이, 반지름)]."""
    F = edge_of(sp, q["edge"])["F"]
    for x, z, r in q["at"]: c = Point(x, sp["z0"] + z).buffer(r, quad_segs=3 if far else 8); y = q.get("y", 0) + .05; plate(m, F, c, y, "window_far", 1, tint=(.9, 1., 1.05)); plate(m, F, c.buffer(.1).difference(c), y + .02, "steel_gray", 1)


def storeys(m, sp, q, far):
    """벽 하나를 낀 좁은 동만 위로 더 올린 층들(가온관의 남쪽 동). 계단이 낮은 동에만 있어 방으로는 지을 수 없으므로 바깥만 짓는다. 창 너머는 화면이 그린다."""
    from generic import simple_window
    e = edge_of(sp, q["edge"]); F, L, D = e["F"], e["L"], q["deep"]; z0 = sp["top"]; fh = q["fh"]; n = q["floors"]; zt = z0 + fh * n + sp["s"]["parapet"]; k = dict(tint=look(sp, q)["tint"]); mat = look(sp, q)["mat"]; w, h, sill = sp["s"]["win"]; B = e["bays"]
    H = [((a + b - w) / 2, (a + b + w) / 2, z0 + fh * i + sill, z0 + fh * i + sill + h) for i in range(n) for a, b in zip(B[:-1], B[1:])]
    for G in (F.at(0, .03), F.at(L, -D - .03).flip()):
        m.wall(G, (0, L), (z0, zt), 0, [] if far else H, mat, **k)
        for g in H: pane(m, G, g, .03, (.5, .62, .66), 1) if far else simple_window(m, G, g, .16, mat, (.5, .62, .66), sp["s"]["frame"], True, 1)
    for x, s in ((0, -1), (L, 1)): m.side(F, (-D - .03, .03), (z0, zt), x, mat, s, **k)
    m.flat(F, (0, L), (-D, 0), zt - .9, "roof_gray", 1)
    for G in (F, F.at(L, -D).flip()): m.rect(G, (0, L), (zt - .9, zt), -.25, mat, -1, **k); m.flat(G, (0, L), (-.25, .06), zt, "stone_sill", 1)
    for i in q.get("bays") or []:
        for j in range(n): m.box(F, (B[i] - .4, B[i] + .4), (.03, .1), (z0 + fh * j + .9, z0 + fh * j + 2.5), "paint_color", faces="Y" if far else "xXYzZ", tint=tuple(q["panel"]))


KINDS = dict(storeys=storeys, discs=discs, portico=portico, turret=turret, panels=panels, passage=passage, stilts=stilts, oriel=oriel, infill=infill, jut=jut, awning=awning, helix=helix, lattice=lattice, flight=flight, stripes=stripes, posts=posts)
