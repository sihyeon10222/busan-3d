"""로드뷰를 보고 그 건물에만 있는 모양을 짓는다: 서쪽(B1 공학1관, B2 어울림관, B3 도서관, A2 해양인문사회과학대학관, A3 대학본부).

대조표(campus/inventory.json)의 style.extra에 {"kind": 이름, ...}으로 적으면 mass.extras가 아래 KINDS에서 찾아 부른다. 함수의 꼴은 mass.py와 같다: f(m, sp, q, far). far면 멀리서 보는 가벼운 판이다.
본 것은 campus/refs/roadview.md와 facades.md에 적는다. 이름은 w_로 시작한다(구역 파일끼리 이름이 겹치면 뒤의 것이 앞의 것을 조용히 덮는다).
자리는 벽 자리표의 m다: x = 벽을 따라(밖에서 볼 때 왼쪽부터), y = 바깥으로, z = 터에서 잰 높이.
"""
import math

import numpy as np
from letters import plate, triangles
from mass import edge_of, look
from mesh import Frame, Z
from panes import pane
from parts import bbox, rnd
from shapely.geometry import Point, Polygon
from shapes import tube

DARK = (.5, .62, .68)


def arc(cx, cy, r, a0, a1, n): return [(cx + r * math.cos(math.radians(a)), cy + r * math.sin(math.radians(a))) for a in np.linspace(a0, a1, n + 1)]


def prism(m, F, pts, z, mat, cap="Z", skip=(), **k):
    """바닥이 다각형인 기둥. pts = 벽 자리표의 (x, y)를 차례로. 완만하게 꺾인 모서리는 둥글게 비춘다. skip = 빼는 옆면의 번호."""
    P = np.array(pts, float); n = len(P); d = np.roll(P, -1, 0) - P; L = np.hypot(*d.T); s = 1 if Polygon(P).exterior.is_ccw else -1; N = np.column_stack([d[:, 1], -d[:, 0]]) / L[:, None] * s; W = lambda v: F.X * v[0] + F.Y * v[1]; u = np.concatenate([[0], np.cumsum(L)])
    for i in range(n):
        if i in skip: continue
        a, b = P[i], P[(i + 1) % n]; na, nb = ((N[i] + N[j]) / np.linalg.norm(N[i] + N[j]) if N[i] @ N[j] > .8 else N[i] for j in ((i - 1) % n, (i + 1) % n))
        m.quad([F.p(*a, z[0]), F.p(*b, z[0]), F.p(*b, z[1]), F.p(*a, z[1])], mat, W(N[i]), uv=[(u[i], z[0]), (u[i + 1], z[0]), (u[i + 1], z[1]), (u[i], z[1])], normals=[W(na), W(nb), W(nb), W(na)], **k)
    for c, zz, up in (("Z", z[1], 1), ("z", z[0], -1)):
        if c in cap:
            for t in triangles(Polygon(P)): m.quad([F.p(*t[0], zz), F.p(*t[1], zz), F.p(*t[2], zz), F.p(*t[2], zz)], mat, Z * up, uv=[tuple(v) for v in (*t, t[2])], **k)


def w_piers(m, sp, q, far):
    """벽보다 나온 기둥의 줄과 그 위를 잇는 가로보. at = 자리들, 또는 x0에서 x1까지 n칸. z = (아래, 위), beam = 가로보의 높이, sills = 층마다 기둥 사이를 잇는 낮은 띠 [(아래, 위)]. free면 지붕 위로 홀로 솟아 뒤도 보인다."""
    e = edge_of(sp, q["edge"]); F = e["F"]; z0 = sp["z0"]; k = look(sp, q); w, d = q.get("w", .8) / 2, q.get("d", .35); a, b = z0 + q["z"][0], z0 + q["z"][1]; at = q.get("at") or np.linspace(q["x0"], q["x1"], q["n"] + 1).tolist(); h = q.get("beam", 0)
    for x in at: m.box(F, (max(0, x - w), min(e["L"], x + w)), (0, d), (a, b - h), k["mat"], faces="xXY" + ("yZ" if q.get("free") else "") + ("z" if q["z"][0] > .5 else ""), tint=k["tint"])
    lo, hi = max(0, at[0] - w), min(e["L"], at[-1] + w)
    for c, t in [(b - h, b)] * (h > 0) + [(z0 + u, z0 + v) for u, v in q.get("sills", [])]: m.box(F, (lo, hi), (0, d), (c, t), k["mat"], faces="xXYzZ" + ("y" if q.get("free") else ""), tint=k["tint"])


def w_skin(m, sp, q, far):
    """벽의 한 구간을 덮는 다른 재질(파란 타일, 어두운 판). 창 구멍은 그대로 뚫는다. joint = 줄눈의 간격, rise = 지붕 위로 솟은 몸통의 깊이."""
    e = edge_of(sp, q["edge"]); F = e["F"]; z0 = sp["z0"]; k = look(sp, q); x, z, y = (q["x0"], q["x1"]), (z0 + q["z"][0], z0 + q["z"][1]), q.get("y", .05); H = [h for lv in e["holes"] for h in lv if h[0] < x[1] and h[1] > x[0] and z[0] < (h[2] + h[3]) / 2 < z[1]]
    m.wall(F, x, z, y, [] if far else H, k["mat"], tint=k["tint"])
    if y > .1: m.side(F, (0, y), z, x[0], k["mat"], -1, tint=k["tint"]); m.side(F, (0, y), z, x[1], k["mat"], 1, tint=k["tint"]); m.flat(F, x, (0, y), z[1], k["mat"], 1, tint=k["tint"])
    if q.get("rise"): m.box(F, x, (-q["rise"], 0), (sp["top"], z[1]), k["mat"], faces="xXyZ", tint=k["tint"])
    if z[0] - z0 > .5 and y > .1: m.flat(F, x, (0, y), z[0], k["mat"], -1, tint=k["tint"])
    if far:
        for h in H: pane(m, F, h, y + .03, DARK)
        return
    for h in H: m.reveal(F, h, (0, y), k["mat"], tint=k["tint"])
    if q.get("joint"):
        j = q["joint"]; c = tuple(v * 1.9 for v in k["tint"]); n = round((x[1] - x[0]) / j)
        for i in range(1, n): u = x[0] + (x[1] - x[0]) * i / n; m.wall(F, (u - .014, u + .014), z, y + .004, H, k["mat"], tint=c)
        for i in range(1, int((z[1] - z[0]) / j)): u = z[0] + j * i; m.wall(F, x, (u - .014, u + .014), y + .004, H, k["mat"], tint=c)


def slit(m, F, x, z, y, far, w=.2, tint=DARK):
    """돌판에 낸 좁은 창 하나. 벽 안으로 파지 않고 짙은 테로 깊이를 낸다."""
    if not far: m.rect(F, (x - w - .07, x + w + .07), (z[0] - .07, z[1] + .07), y + .006, "alu_bronze", 1)
    pane(m, F, (x - w, x + w, *z), y + .012 if not far else y + .03, tint)


def w_tower(m, sp, q, far):
    """모서리가 둥근 계단탑. x0~x1, 앞으로 d, 뒤로 back. round = 둥근 모서리(l 왼쪽, r 오른쪽), slits = 세로 창의 자리(x0에서), rows = 창이 나는 높이."""
    e = edge_of(sp, q["edge"]); F = e["F"]; z0 = sp["z0"]; k = look(sp, q); x0, x1, d, b, r = q["x0"], q["x1"], q["d"], -q.get("back", 5.), q.get("r", 1.6); n = 3 if far else 10; rl, rr = "l" in q.get("round", "l"), "r" in q.get("round", "l")
    P = [(x0, b)] + (arc(x0 + r, d - r, r, 180, 90, n) if rl else [(x0, d)]) + (arc(x1 - r, d - r, r, 90, 0, n) if rr else [(x1, d)]) + [(x1, b)]; top = z0 + q["top"]
    prism(m, F, P, (z0 - .5, top), k["mat"], tint=k["tint"])
    if not far: prism(m, F, [(u + (.05 if u > (x0 + x1) / 2 else -.05), v + (.05 if v > 0 else -.05)) for u, v in P], (top, top + .12), "stone_sill")
    for z in q.get("rows", []):
        for u in q.get("slits", []): slit(m, F, x0 + u, (z0 + z - .75, z0 + z + .75), d, far)


def w_roof(m, sp, q, far):
    """지붕 위에 뜬 얇은 지붕판과 그것을 받치는 비스듬한 강관(공학1관). top = 윗면, foot = 강관의 발."""
    e = edge_of(sp, q["edge"]); F = e["F"]; z0 = sp["z0"]; x0, x1, y0, y1 = q["x0"], q["x1"], q["y0"], q["y1"]; t, top, foot = q.get("t", .5), z0 + q["top"], z0 + q["foot"]; lo = top - t; edge, steel = (1.75, 1.75, 1.72), (1.6, 2.1, 2.7)
    w = q.get("rim", 2.8); gap = q.get("gap")      # 가운데는 트였다: 판은 둘레에만 있고 밑에서 올려다보면 그 사이로 하늘이 보인다. gap = 안쪽(y0) 판이 계단실에서 끊기는 구간
    for x, y in (((x0, x1), (y1 - w, y1)), *(((a, b), (y0, y0 + w)) for a, b in ((x0, gap[0]), (gap[1], x1)) if gap), *([((x0, x1), (y0, y0 + w))] if not gap else []), ((x0, x0 + w), (y0 + w, y1 - w)), ((x1 - w, x1), (y0 + w, y1 - w))): m.flat(F, x, y, lo, "metal_panel", -1, tint=(.34, .34, .36)); m.flat(F, x, y, top, "metal_panel", 1, tint=(.9, .9, .92)); m.box(F, x, y, (lo, top), "metal_panel", faces="xXyY", tint=edge)
    n = q["n"]; xs = np.linspace(x0 + .7, x1 - .7, n + 1)
    for y, s in ((y1 - 1., -1), (y0 + 1., 1)):
        for i, x in enumerate(xs):
            if gap and y < (y0 + y1) / 2 and gap[0] - .5 < x < gap[1] + .5: continue
            if far: m.rect(F, (x - .1, x + .1), (foot, lo), y, "steel_gray", 1 if s < 0 else -1, tint=steel); continue
            m.beam(F.p(x, y, foot), F.p(x, y, lo), .16, .16, "steel_gray", tint=steel); m.beam(F.p(x, y + s * 3.4, foot), F.p(x, y, lo - .1), .12, .12, "steel_gray", tint=steel)
            if i < n: m.beam(F.p(x, y, foot + .15), F.p(x + (xs[1] - xs[0]) * .55, y, lo - .05), .1, .1, "steel_gray", tint=steel)
        for h in () if far else (.3, .75): m.beam(F.p(xs[0], y, foot + (lo - foot) * h), F.p(xs[-1], y, foot + (lo - foot) * h), .07, .09, "steel_gray", tint=steel)
    for x, y, h, fork in q.get("masts", []):
        if far: continue
        a = F.p(x, y, top); m.beam(a, a + Z * h * (.4 if fork else 1), .07, .07, "paint_white")
        for s in (-1, 1) if fork else (): b = a + Z * h * .4; c = b + F.X * s * .75 + Z * h * .18; m.beam(b, c, .05, .05, "paint_white"); m.beam(c, c + Z * h * .42 + F.X * s * .1, .045, .045, "paint_white")


def w_folded(m, sp, q, far):
    """층마다 모를 딴 참이 튀어나온 노출 콘크리트 바깥 계단. x0~x1, y = 나온 길이, floors = 참이 놓이는 높이들, top = 옆 벽의 꼭대기."""
    e = edge_of(sp, q["edge"]); F = e["F"]; z0 = sp["z0"]; x0, x1, y = q["x0"], q["x1"], q["y"]; pink = tuple(q.get("tint", (1., .86, .82))); c = 1.1; mat = "concrete_smooth"
    m.box(F, (x1, x1 + .7), (0, y * .75), (z0 - .5, z0 + q["top"]), mat, faces="xXYZ", tint=pink); m.box(F, (x0 + .2, x0 + .5), (0, y * .6), (z0 - .5, z0 + q["top"] - 1.5), mat, faces="xXYZ", tint=pink)
    P = [(x0, 0), (x0, y - c), (x0 + c, y), (x1 - c, y), (x1, y - c), (x1, 0)]; In = [(x0 + .16, 0), (x0 + .16, y - c - .07), (x0 + c + .07, y - .16), (x1 - c - .07, y - .16), (x1 - .16, y - c - .07), (x1 - .16, 0)]; zs = [z0 + v for v in q["floors"]]
    for j, z in enumerate(zs):
        prism(m, F, P, (z - .25, z + 1.05), mat, cap="z", skip=(5,), tint=pink)
        for a, b in zip(In[:-1], In[1:]): d = np.array([b[0] - a[0], b[1] - a[1]]); m.quad([F.p(*a, z), F.p(*b, z), F.p(*b, z + 1.05), F.p(*a, z + 1.05)], mat, F.X * ((x0 + x1) / 2 - (a[0] + b[0]) / 2) - F.Y * ((a[1] + b[1]) / 2 - y * .3), tint=pink)
        for a, b, g, h in zip(P[:-1], P[1:], In[1:], In[:-1]): m.quad([F.p(*a, z + 1.05), F.p(*b, z + 1.05), F.p(*g, z + 1.05), F.p(*h, z + 1.05)], mat, Z, tint=pink)
        prism(m, F, In, (z - .1, z), mat, skip=range(6), tint=pink); lo = zs[j - 1] if j else z0
        if far: continue
        for (ax, az), (bx, bz), yy in (((x0 + 1.1, lo), (x1 - 1., (lo + z) / 2), y * .62), ((x1 - 1., (lo + z) / 2), (x0 + 1.1, z), y * .22)): m.beam(F.p(ax, yy, az - .05), F.p(bx, yy, bz - .05), y * .36, .28, mat, tint=pink)
        R = [(u * .97 + (x0 + x1) / 2 * .03, v - .08 * (v > 0)) for u, v in P]
        for a, b in zip(R[:-1], R[1:]): m.beam(F.p(*a, z + 1.32), F.p(*b, z + 1.32), .045, .045, "paint_white")
        for a in R: m.beam(F.p(*a, z + 1.05), F.p(*a, z + 1.32), .035, .035, "paint_white")


def w_slits(m, sp, q, far):
    """둥글린 모서리 곁처럼 창 구멍을 내지 않는 벽의 좁은 창(바깥에서만 보인다)."""
    e = edge_of(sp, q["edge"]); z0 = sp["z0"]
    for z in q["rows"]:
        for x in q["at"]: slit(m, e["F"], x, (z0 + z - .75, z0 + z + .75), 0, far, q.get("w", .22))


def w_vents(m, sp, q, far):
    """층마다 줄지은 둥근 환기구."""
    if far: return
    e = edge_of(sp, q["edge"]); F = e["F"]
    for z in q["rows"]:
        for x in q["at"]: bbox(m, F, (x - .13, x + .13), (0, .2), (sp["z0"] + z - .13, sp["z0"] + z + .13), "alu_silver", r=.06); m.rect(F, (x - .09, x + .09), (sp["z0"] + z - .11, sp["z0"] + z + .03), .203, "grille", 1)


def w_ribbon(m, sp, q, far):
    """완만하게 부른 벽에 끊김 없이 도는 띠창(대학본부). (x0, ya)에서 (x1, yb)까지, 가운데가 bulge만큼 나온다. bands = 띠창의 (아래, 위), z = 벽의 (아래, 위), back = 지붕을 뒤로 덮는 깊이."""
    e = edge_of(sp, q["edge"]); F = e["F"]; z0 = sp["z0"]; k = look(sp, q); wide = max(3, round((q["x1"] - q["x0"]) / 2.9)); n = wide if far else wide * 2; T = np.linspace(0, 1, n + 1); P = np.column_stack([q["x0"] + (q["x1"] - q["x0"]) * T, q["ya"] + (q["yb"] - q["ya"]) * T + 4 * q["bulge"] * T * (1 - T)]); d = np.gradient(P, axis=0); N = np.column_stack([-d[:, 1], d[:, 0]]); N /= np.linalg.norm(N, axis=1, keepdims=True); W = lambda v: F.X * v[0] + F.Y * v[1]; cut = [q["z"][0], *[v for b in q["bands"] for v in b], q["z"][1]]
    for i in range(n):
        a, b = P[i], P[i + 1]; na, nb = W(N[i]), W(N[i + 1]); G = Frame(F.p(*a, 0), (F.p(*b, 0) - F.p(*a, 0))[:2]); L = float(np.hypot(*(b - a))); G = Frame(G.o, G.X[:2], na[:2] + nb[:2])
        for c, t in zip(cut[::2], cut[1::2]): m.quad([F.p(*a, z0 + c), F.p(*b, z0 + c), F.p(*b, z0 + t), F.p(*a, z0 + t)], k["mat"], na, uv=[(i * L, c), (i * L + L, c), (i * L + L, t), (i * L, t)], tint=k["tint"], normals=[na, nb, nb, na])
        for c, t in q["bands"]:
            g = tuple(q.get("glass", (.36, .56, .58))); mid = c + (t - c) * .27; pane(m, G, (0, L, z0 + c, z0 + t), -.12 if not far else -.02, g, room=tuple(.004 + .99 * rnd(w, sp["id"], q["edge"], i if far else i // 2, c) for w in ("lit", "room")))
            if far: continue
            for u, v, z in ((0, .05, (c, t)), (L - .05, L, (c, t)), (0, L, (c, c + .07)), (0, L, (mid - .03, mid + .03)), (0, L, (t - .09, t))): m.rect(G, (u, v), (z0 + z[0], z0 + z[1]), -.05, "alu_bronze", 1)
            m.flat(G, (0, L), (-.14, 0), z0 + c, "stone_sill", 1); m.flat(G, (0, L), (-.14, 0), z0 + t, k["mat"], -1, tint=k["tint"])
        b2 = q.get("back", 0)
        if b2: m.quad([F.p(*a, z0 + cut[-1]), F.p(*b, z0 + cut[-1]), F.p(b[0], b[1] - b2, z0 + cut[-1]), F.p(a[0], a[1] - b2, z0 + cut[-1])], "roof_gray", Z)
    for p, r in ((P[0], -1), (P[-1], 1)) if q.get("back") else (): m.side(F, (p[1] - q["back"], p[1]), (z0 + cut[0], z0 + cut[-1]), p[0], k["mat"], r, tint=k["tint"])


def sheet(m, F, x, z, y, g, far):
    """하늘을 비추는 푸른 유리 한 장. 뒤에 어두운 판을 대 방이 비치지 않는다."""
    m.rect(F, x, z, y, "window_far", 1, tint=tuple(v * 3.4 for v in g))
    if not far: m.rect(F, x, z, y + .02, "glass", 1, group="glass", tint=g, wear=.5)


def w_glass(m, sp, q, far):
    """창 구멍과 상관없이 벽 앞에 대는 커튼월. y = 벽에서 나온 거리, step = (가로, 세로) 살의 간격, solid = 속이 비치지 않고 하늘을 비추는 유리."""
    e = edge_of(sp, q["edge"]); F = e["F"]; z0 = sp["z0"]; x0, x1, y = q["x0"], q["x1"], q.get("y", .1); a, b = z0 + q["z"][0], z0 + q["z"][1]; g = tuple(q.get("glass", (.3, .5, .55))); sx, sy = q.get("step", (1.2, 1.95)); nx, nz = max(1, round((x1 - x0) / sx)), max(1, round((b - a) / sy)); X, H = np.linspace(x0, x1, nx + 1), np.linspace(a, b, nz + 1); f = q.get("frame", "alu_bronze")
    C = np.linspace(x0, x1, max(1, round((x1 - x0) / 6.)) + 1)
    for h0, h1 in zip(H[:-1], H[1:]):
        if q.get("solid"): sheet(m, F, (x0, x1), (h0, h1), y, g, far); continue
        for u, v in zip(C[:-1], C[1:]): pane(m, F, (u, v, h0, h1), y, g)
    if y > .15: m.side(F, (q.get("y0", 0), y), (a, b), x0, f, -1); m.side(F, (q.get("y0", 0), y), (a, b), x1, f, 1); m.flat(F, (x0, x1), (q.get("y0", 0), y), b, f, 1)
    for x in () if far else X: m.rect(F, (x - .03, x + .03), (a, b), y + .05, f, 1); m.side(F, (y, y + .05), (a, b), x - .03, f, -1); m.side(F, (y, y + .05), (a, b), x + .03, f, 1)
    for h in () if far else H: m.rect(F, (x0, x1), (h - .03, h + .03), y + .045, f, 1)
    for h in q.get("rails", ()): m.box(F, (x0, x1), (y + .24, y + .34), (z0 + h, z0 + h + .09), "plastic_white", faces="xXyYzZ")      # 유리 앞에 띄운 흰 가로살


def w_prow(m, sp, q, far):
    """앞이 둥글게 나온 돌판 탑(대학본부 정면의 양 끝). 꼭대기가 바깥쪽(out: -1 왼쪽, 1 오른쪽)으로 휘어 내린다. 층마다 짙은 테의 동그란 창. y = 벽보다 앞에 서는 거리."""
    e = edge_of(sp, q["edge"]); F = e["F"]; z0 = sp["z0"]; k = look(sp, q); x0, x1, d, back = q["x0"], q["x1"], q["d"], q["back"]; n = 6 if far else 16; c, w = (x0 + x1) / 2, (x1 - x0) / 2; R = (w * w + d * d) / (2 * d); t1 = math.asin(w / R); o = q.get("y", 0.); P = [(c + R * math.sin(t), o + d - R + R * math.cos(t)) for t in np.linspace(-t1, t1, n + 1)]; nr = [F.X * math.sin(t) + F.Y * math.cos(t) for t in np.linspace(-t1, t1, n + 1)]
    top = lambda x: z0 + q["top"] - q.get("drop", 1.5) * max(0., ((x - c) / w * q["out"] + 1) / 2) ** 2
    for i in range(n):
        (ax, ay), (bx, by) = P[i], P[i + 1]; m.quad([F.p(ax, ay, z0 - .4), F.p(bx, by, z0 - .4), F.p(bx, by, top(bx)), F.p(ax, ay, top(ax))], k["mat"], nr[i], uv=[(ax, 0), (bx, 0), (bx, top(bx) - z0), (ax, top(ax) - z0)], normals=[nr[i], nr[i + 1], nr[i + 1], nr[i]], tint=k["tint"]); m.quad([F.p(ax, ay, top(ax)), F.p(bx, by, top(bx)), F.p(bx, -back, top(bx)), F.p(ax, -back, top(ax))], "metal_panel", Z, tint=(1.1, 1.12, 1.15))
    for x, s in ((x0, -1), (x1, 1)): m.side(F, (-back, o), (z0 - .4, top(x)), x, k["mat"], s, tint=k["tint"])
    m.rect(F, (x0, x1), (sp["top"], min(top(x0), top(x1))), -back, k["mat"], -1, tint=k["tint"])
    for z in q["rows"]:
        r = q.get("r", .62); ring = Point(c, z0 + z).buffer(r + .2, quad_segs=3 if far else 8); plate(m, F, ring, o + d + .03, "alu_bronze"); plate(m, F, Point(c, z0 + z).buffer(r, quad_segs=3 if far else 8), o + d + .045, "window_far", tint=(1.2, 1.9, 2.1))
        if not far: m.rect(F, (c - r, c + r), (z0 + z - .03, z0 + z + .03), o + d + .05, "alu_bronze", 1)


def w_steps(m, sp, q, far):
    """계단꼴로 깎인 짙은 돌판(도서관 신관). steps = [(x0, x1, 윗높이)]."""
    e = edge_of(sp, q["edge"]); F = e["F"]; z0 = sp["z0"]; k = look(sp, q); H = [h for lv in e["holes"] for h in lv]
    for x0, x1, t in q["steps"]: m.wall(F, (x0, x1), (z0 + q["z"], z0 + t), q["y"], [] if far else H, k["mat"], tint=k["tint"])
    if far:
        for h in H:
            if q["steps"][0][0] < h[0] and h[1] < q["steps"][-1][1] and h[2] > z0 + q["z"]: pane(m, F, h, q["y"] + .03, DARK)


def w_bend(m, sp, q, far):
    """둥글린 모서리(round_at) 밖으로 off만큼 나온 벽의 띠들. bands = [(아래, 위, 재질, 색)], 재질이 glass면 창살을 댄 유리다."""
    from generic import turn
    a, b, t = turn(sp, q["edge"]); r = q["r"]; k = r * math.tan(t / 2); c = b["F"].p(k, -r, 0); z0 = sp["z0"]; n = max(2, round(r * t / (4. if far else 1.5))); A = np.linspace(0, t, n + 1); nr = lambda u: a["F"].Y * math.cos(u) + a["F"].X * math.sin(u)
    for lo, hi, mat, tint, off in q["bands"]:
        for u, v in zip(A[:-1], A[1:]):
            p, s = c + nr(u) * (r + off), c + nr(v) * (r + off); G = Frame((*p[:2], 0), (s - p)[:2]); L = float(np.linalg.norm(s - p)); x = u * r
            if mat == "glass":
                if lo > 4: sheet(m, G, (0, L), (z0 + lo, z0 + hi), 0, tint, far)
                elif q.get("rails"): pane(m, G, (0, L, z0 + lo, z0 + hi), 0, tuple(tint)); [m.box(G, (-.02, L + .02), (.24, .34), (z0 + h, z0 + h + .09), "plastic_white", faces="yYzZ") for h in q["rails"]]
                else: pane(m, G, (0, L, z0 + lo, z0 + hi), 0, tuple(tint))
                if not far: m.rect(G, (0, .06), (z0 + lo, z0 + hi), .04, "alu_silver", 1); [m.rect(G, (0, L), (z0 + h - .03, z0 + h + .03), .035, "alu_silver", 1) for h in np.linspace(lo, hi, max(2, round((hi - lo) / 1.5) + 1))]
                continue
            m.quad([p + Z * (z0 + lo), s + Z * (z0 + lo), s + Z * (z0 + hi), p + Z * (z0 + hi)], mat, nr((u + v) / 2), uv=[(x, lo), (x + L, lo), (x + L, hi), (x, hi)], tint=tuple(tint), normals=[nr(u), nr(v), nr(v), nr(u)])
            for h, up in ((lo, -1), (hi, 1)): m.quad([p + Z * (z0 + h), s + Z * (z0 + h), s - nr(v) * (off + .1) + Z * (z0 + h), p - nr(u) * (off + .1) + Z * (z0 + h)], mat, Z * up, tint=tuple(tint))
    for u in np.arange(.02, t, q.get("pitch", .9) / r) if q.get("fins") and not far else (): fin(m, Frame(c + nr(u) * (r + q.get("fin_at", .25)), np.array([-nr(u)[1], nr(u)[0]])), 0, z0, q["fins"])


GOLD = (.74, .56, .31)


def fin(m, F, x, z0, z): m.box(F, (x - .055, x + .055), (-.22, .24), (z0 + z[0], z0 + z[1]), "plastic_white", faces="xXyYz", tint=GOLD)


def w_fins(m, sp, q, far):
    """유리 앞에 매단 금빛 세로 날개의 줄."""
    F = edge_of(sp, q["edge"])["F"].at(0, q.get("y", .3))
    for x in np.arange(q["x0"] + .2, q["x1"], q.get("step", .95) * (2 if far else 1)): fin(m, F, x, sp["z0"], q["z"])


def w_masts(m, sp, q, far):
    """옥상의 통신 안테나들 [(x, y, 높이)]."""
    F = edge_of(sp, q["edge"])["F"]
    t = sp["z0"] + q["roof"] if "roof" in q else sp["top"]      # roof = 안테나가 선 낮은 동의 지붕(터에서)
    for x, y, h in () if far else q["at"]: m.beam(F.p(x, y, t), F.p(x, y, t + h), .09, .09, "paint_white"); m.box(F, (x - .14, x + .14), (y + .05, y + .2), (t + h - 1.5, t + h), "plastic_white", faces="xXyYzZ")


def casement(m, F, w, y, far, glass=(.42, .62, .68), frame="plastic_white"):
    """벽 면에 붙인 창 하나: (x0, x1, 아래, 위[, 쪽의 수, 가로살의 자리]). 덩어리(w_mass, w_drum)의 창이라 벽을 뚫지 않는다."""
    x0, x1, a, b, n, t = (*w, 1, 0)[:6] if len(w) < 6 else w
    if far: pane(m, F, (x0, x1, a, b), y + .03, glass); return
    f = .07; m.rect(F, (x0 - .06, x1 + .06), (a - .06, b + .06), y + .012, frame, 1); cut = [a, *([a + (b - a) * t] if t else []), b]; X = np.linspace(x0, x1, int(n) + 1)
    for c, d in zip(cut[:-1], cut[1:]):
        for u, v in zip(X[:-1], X[1:]): pane(m, F, (u + f / 2, v - f / 2, c + f / 2, d - f / 2), y + .02, glass)


def w_mass(m, sp, q, far):
    """벽에서 나오거나 지붕에 얹힌 네모 덩어리. 높이는 모두 터에서 잰다. wins = 앞면의 창, left·right = 옆면의 창(앞뒤 자리는 벽 자리표의 y), cap = 갓돌의 두께."""
    e = edge_of(sp, q["edge"]); F = e["F"]; z0 = sp["z0"]; k = look(sp, q); x, y, z = (q["x0"], q["x1"]), (q["y0"], q["y1"]), (z0 + q["z0"], z0 + q["z1"])
    if q.get("round"): m.cyl(F, ((x[0] + x[1]) / 2, (y[0] + y[1]) / 2), z, (x[1] - x[0]) / 2, k["mat"], n=8 if far else 20, tint=k["tint"]); return
    m.box(F, x, y, z, k["mat"], faces="xXyYZ" + ("z" if q["z0"] > .3 else ""), tint=k["tint"]); g = tuple(q.get("glass", (.42, .62, .68))); up = lambda w: (w[0], w[1], z0 + w[2], z0 + w[3], *w[4:])
    for w in q.get("wins", []): casement(m, F, up(w), y[1], far, g, q.get("frame", "plastic_white"))
    for side, G in (("left", Frame(F.p(x[0], 0, 0), F.Y[:2], -F.X[:2])), ("right", Frame(F.p(x[1], 0, 0), F.Y[:2], F.X[:2]))):
        for w in q.get(side, []): casement(m, G, up(w), 0, far, g, q.get("frame", "plastic_white"))
    if "clock" in q:      # 둥근 시계: (x, 높이, 반지름)
        u, h, r = q["clock"]; h += z0; plate(m, F, Point(u, h).buffer(r + .14, quad_segs=3 if far else 8), y[1] + .03, "alu_bronze"); plate(m, F, Point(u, h).buffer(r, quad_segs=3 if far else 8), y[1] + .05, "paint_white", tint=(1.5, 1.5, 1.5))
        for t, w, l in () if far else ((-.9, .07, .55), (1.1, .05, .8)): d = F.X * math.sin(t) + Z * math.cos(t); m.beam(F.p(u, y[1] + .08, h), F.p(u, y[1] + .08, h) + d * r * l, w, .02, "plastic_dark")
    if q.get("cap") and not far: c = q["cap"]; m.box(F, (x[0] - .05, x[1] + .05), (y[0] - .05, y[1] + .05), (z[1], z[1] + c), "stone_sill", faces="xXyYZ")


def w_solar(m, sp, q, far):
    """옥상의 태양광판 밭. x0~x1, y0~y1을 pitch 간격의 줄로 덮는다. 줄은 벽과 나란하고 face(1 = 바깥, -1 = 안쪽)를 보고 기운다. z = 지붕의 높이(터에서), d = 판의 폭, rise = 뒤가 들린 높이."""
    F = edge_of(sp, q["edge"])["F"]; z = sp["z0"] + q["z"] + q.get("lift", .5); d, r, s, p = q.get("d", 1.9), q.get("rise", .45), q.get("face", 1), q.get("pitch", 2.2); x0, x1 = q["x0"], q["x1"]; n = max(1, int((q["y1"] - q["y0"] - d) / p + 1.01))
    for i in range(n):
        y = q["y0"] + p * i; a, b = (y + d, y) if s > 0 else (y, y + d); nr = Z * d + F.Y * s * r; nr = nr / np.linalg.norm(nr)      # a = 낮은 앞 가장자리
        m.quad([F.p(x0, a, z), F.p(x1, a, z), F.p(x1, b, z + r), F.p(x0, b, z + r)], "window_far" if far else "solar_cell", nr, uv=[(0, 0), (x1 - x0, 0), (x1 - x0, d), (0, d)], **(dict(tint=(.5, .65, 1.1)) if far else {}))
        if far: continue
        m.quad([F.p(x0, a, z - .04), F.p(x1, a, z - .04), F.p(x1, b, z + r - .04), F.p(x0, b, z + r - .04)], "alu_silver", -nr); m.beam(F.p(x0, b, z + r - .08), F.p(x1, b, z + r - .08), .06, .06, "alu_silver"); m.beam(F.p(x0, a, z - .08), F.p(x1, a, z - .08), .06, .06, "alu_silver")
        for x in np.linspace(x0 + .3, x1 - .3, max(2, round((x1 - x0) / 4.) + 1)): m.beam(F.p(x, b, z - q.get("lift", .5)), F.p(x, b, z + r), .06, .06, "alu_silver")


def w_stilts(m, sp, q, far):
    """건물을 받치는 은빛 금속판의 둥근 기둥. cols = [(x, y, 꼭대기)], vees = [(x, y, 벌어진 길이, 꼭대기)]: 한 자리에서 벽을 따라 둘로 벌어진 V자."""
    F = edge_of(sp, q["edge"])["F"]; z0 = sp["z0"]; r = q.get("r", .6); tint = tuple(q.get("tint", (1.05, 1.08, 1.14))); n = 8 if far else 20
    for x, y, h in q.get("cols", []):
        m.cyl(F, (x, y), (z0 - .3, z0 + h), r, "metal_panel", n=n, tint=tint)
        for z in () if far else np.arange(1.6, h - .5, 2.1): m.cyl(F, (x, y), (z0 + z, z0 + z + .025), r + .004, "steel_gray", n=n)
    for x, y, w, h in q.get("vees", []):
        for s in (-1, 1): tube(m, [F.p(x + s * .25, y, z0 - .3), F.p(x + s * w, y, z0 + h + .1)], r * .92, "metal_panel", n=n, cap=False, tint=tint)


def w_ramp(m, sp, q, far):
    """윗변이 비스듬한 낮은 벽(계단 옆의 난간벽). 왼쪽 높이 z0에서 오른쪽 높이 z1로."""
    F = edge_of(sp, q["edge"])["F"]; b = sp["z0"]; k = dict(mat=look(sp, q)["mat"], tint=look(sp, q)["tint"]); x0, x1, y0, y1 = q["x0"], q["x1"], q["y0"], q["y1"]; a, c = b + q["z0"], b + q["z1"]; lo = b - .4
    for y, r in ((y1, 1), (y0, -1)): m.quad([F.p(x0, y, lo), F.p(x1, y, lo), F.p(x1, y, c), F.p(x0, y, a)], k["mat"], F.Y * r, tint=k["tint"])
    for x, h, r in ((x0, a, -1), (x1, c, 1)): m.side(F, (y0, y1), (lo, h), x, k["mat"], r, tint=k["tint"])
    m.quad([F.p(x0, y1, a), F.p(x1, y1, c), F.p(x1, y0, c), F.p(x0, y0, a)], "stone_sill", Z)


def w_scissor(m, sp, q, far):
    """층마다 왕복하는 노출 콘크리트 바깥 계단(공학1관 북쪽 동의 끝). 오른쪽(out) 참은 층의 높이에 있고 지붕 같은 윗참이 덮으며, 반 층 위의 왼쪽 참까지 비스듬한 난간벽이 오른다. floors = 층의 높이들, land = 참의 폭, top = 맨 위 덮개."""
    F = edge_of(sp, q["edge"])["F"]; z0 = sp["z0"]; x0, x1, d = q["x0"], q["x1"], q["y"]; s = q.get("out", 1); w = q.get("land", 2.4); t = tuple(q.get("tint", (1., .86, .82))); mat = "concrete_smooth"; h = .95; X = lambda u: x0 + u if s > 0 else x1 - u; L = x1 - x0; span_ = lambda a, b: tuple(sorted((X(a), X(b)))); fl = [0., *q["floors"]]
    def tray(a, b, z, top=0.):      # 참: 바닥판과 앞·옆의 난간벽
        x = span_(a, b); m.box(F, x, (0, d), (z0 + z - .3, z0 + z), mat, faces="xXYzZ", tint=t); m.box(F, x, (d - .15, d), (z0 + z, z0 + z + h), mat, faces="xXyYZ", tint=t); u = X(a) if a > .1 or b < L - .1 and a < .1 else X(b); u = X(b) if b > L - .1 else X(a); m.box(F, (min(u, u - .15 * (1 if u == x[1] else -1)), max(u, u - .15 * (1 if u == x[1] else -1))), (0, d), (z0 + z, z0 + z + h), mat, faces="xXZ", tint=t)
        if not far: m.beam(F.p(x[0], d - .08, z0 + z + h + .22), F.p(x[1], d - .08, z0 + z + h + .22), .05, .05, "paint_white"); [m.beam(F.p(c, d - .08, z0 + z + h), F.p(c, d - .08, z0 + z + h + .22), .035, .035, "paint_white") for c in np.linspace(x[0] + .1, x[1] - .1, 4)]
    for j, z in enumerate(fl):
        if j: tray(L - w, L, z)
        if j == len(fl) - 1: break
        mid = (z + fl[j + 1]) / 2; tray(0, w * .8, mid)
        for a, b, za, zb, ya, yb in ((w * .8, L - w, mid, z, d * .5, d), (w * .8, L - w, mid, fl[j + 1], 0., d * .5)):      # 앞의 오르막은 아래층 참에서, 뒤의 오르막은 위층 참으로
            P = [F.p(X(a), yb, z0 + za), F.p(X(b), yb, z0 + zb)]
            for y, r in ((yb, 1), (yb - .15, -1)) if yb == d else (): m.quad([F.p(X(a), y, z0 + za - .45), F.p(X(b), y, z0 + zb - .45), F.p(X(b), y, z0 + zb + h), F.p(X(a), y, z0 + za + h)], mat, F.Y * r, tint=t)
            if yb == d: m.quad([F.p(X(a), d, z0 + za + h), F.p(X(b), d, z0 + zb + h), F.p(X(b), d - .15, z0 + zb + h), F.p(X(a), d - .15, z0 + za + h)], mat, Z, tint=t)
            m.quad([F.p(X(a), ya, z0 + za), F.p(X(b), ya, z0 + zb), F.p(X(b), yb, z0 + zb), F.p(X(a), yb, z0 + za)], mat, Z, tint=t); m.quad([F.p(X(a), ya, z0 + za - .3), F.p(X(b), ya, z0 + zb - .3), F.p(X(b), yb, z0 + zb - .3), F.p(X(a), yb, z0 + za - .3)], mat, -Z, tint=t)
            if yb == d and not far: m.beam(P[0] + Z * (h + .22) - F.Y * .08, P[1] + Z * (h + .22) - F.Y * .08, .05, .05, "paint_white")
    m.box(F, span_(L - w, L), (0, d), (z0 + q["top"] - 1.5, z0 + q["top"]), mat, faces="xXYzZ", tint=t); m.box(F, span_(L - .25, L), (0, d * .55), (z0 - .3, z0 + q["top"] - 1.5), mat, faces="xXY", tint=t)


def w_rotunda(m, sp, q, far):
    """유리 원통과 그 위의 두꺼운 테(어울림관). (x, y) = 벽 자리표의 가운데, r = 유리의 반지름. arcs = 유리가 도는 구간 [(시작 각, 끝 각, 아래, 위)], 각은 벽의 오른쪽(x)에서 바깥(y)으로 잰 도. rim = (안, 밖, 아래, 위), band = 유리 밑을 두르는 판 [(시작 각, 끝 각, 아래, 위, 색)], fin = (x, y, 폭, 높이): 곁에 선 얇은 돛대."""
    F = edge_of(sp, q["edge"])["F"]; z0 = sp["z0"]; cx, cy, r = q["x"], q["y"], q["r"]; g = tuple(q.get("glass", (.3, .52, .54))); k = look(sp, q); nr = lambda a: F.X * math.cos(a) + F.Y * math.sin(a); at = lambda a, rr, z: F.p(cx + math.cos(a) * rr, cy + math.sin(a) * rr, z0 + z)
    def strips(a0, a1): a0, a1 = math.radians(a0), math.radians(a1); n = max(2, round((a1 - a0) * r / (4.2 if far else 1.55))); return np.linspace(a0, a1, n + 1)
    for a0, a1, lo, hi, *own in q["arcs"]:      # 다섯째 값 = 이 구간만의 반지름
        r = own[0] if own else q["r"]
        A = strips(a0, a1); H = np.linspace(lo, hi, max(1, round((hi - lo) / 1.28)) + 1)
        for a, b in zip(A[:-1], A[1:]):
            p, s = at(b, r, 0), at(a, r, 0); G = Frame((*p[:2], 0), (s - p)[:2]); G = Frame(G.o, G.X[:2], nr((a + b) / 2)[:2]); L = float(np.linalg.norm(s - p)); sheet(m, G, (0, L), (z0 + lo, z0 + hi), 0, g, far)
            if far: continue
            m.box(G, (-.04, .04), (0, .1), (z0 + lo, z0 + hi), "alu_silver", faces="xXY")
            for h in H: m.box(G, (0, L), (0, .07), (z0 + h - .035, z0 + h + .035), "alu_silver", faces="YzZ")
    for a0, a1, lo, hi, tint, *own in q.get("band", []):
        r = own[0] if own else q["r"]
        A = strips(a0, a1)
        for a, b in zip(A[:-1], A[1:]): m.quad([at(a, r + .1, lo), at(b, r + .1, lo), at(b, r + .1, hi), at(a, r + .1, hi)], "plastic_white", nr((a + b) / 2), tint=tuple(tint), normals=[nr(a), nr(b), nr(b), nr(a)])
    r = q["r"]
    if "rim" in q:
        ri, ro, lo, hi = q["rim"]; A = strips(0, 360)
        for a, b in zip(A[:-1], A[1:]):
            n = [nr(a), nr(b), nr(b), nr(a)]; m.quad([at(a, ro, lo), at(b, ro, lo), at(b, ro, hi), at(a, ro, hi)], k["mat"], nr((a + b) / 2), tint=k["tint"], normals=n); m.quad([at(a, r - .2, lo), at(b, r - .2, lo), at(b, ro, lo), at(a, ro, lo)], k["mat"], -Z, tint=k["tint"])
            m.quad([at(a, ri, hi), at(b, ri, hi), at(b, ro, hi), at(a, ro, hi)], "concrete_smooth", Z); m.quad([at(a, ri, hi - .35), at(b, ri, hi - .35), at(b, ri, hi), at(a, ri, hi)], k["mat"], -nr((a + b) / 2), tint=k["tint"]); m.quad([at(0, 0, hi - .3), at(a, ri, hi - .35), at(b, ri, hi - .35), at(b, ri, hi - .35)], "roof_gray", Z, tint=(1.5, 1.5, 1.5))
    if "fin" in q: x, y, w, t, lo, hi = q["fin"]; m.box(F, (x - t / 2, x + t / 2), (y - w / 2, y + w / 2), (z0 + lo, z0 + hi), "paint_white", faces="xXyYZ"); m.beam(F.p(cx, cy, z0 + q["rim"][3] + .2), F.p(x, y, z0 + hi - 1.), .25, .25, "paint_white")


def w_curtain(m, sp, q, far):
    """벽 앞에서 휘어 들어갔다 나오는 유리벽(도서관 신관). path = 벽 자리표의 (x, y)들, z = 유리의 (아래, 위), edge_y = 처마와 바닥판의 앞 가장자리. fins = 금빛 날개의 아래 높이를 자리마다 적은 [(x, 높이)], rail이면 바닥판 가장자리에 유리 난간."""
    F = edge_of(sp, q["edge"])["F"]; z0 = sp["z0"]; lo, hi = z0 + q["z"][0], z0 + q["z"][1]; g = tuple(q.get("glass", (.26, .5, .74))); P = np.array(q["path"], float); d = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(P, axis=0).T))]); n = max(1, round(d[-1] / (4.4 if far else q.get("step", 1.5)))); T = np.linspace(0, d[-1], n + 1); Q = np.column_stack([np.interp(T, d, P[:, i]) for i in (0, 1)]); H = [lo, *(z0 + v for v in q.get("rows", [])), hi]; e = q["edge_y"]; k = look(sp, q)
    for a, b in zip(Q[:-1], Q[1:]):
        p = F.p(*a, 0); G = Frame((*p[:2], 0), (F.p(*b, 0) - p)[:2]); L = float(np.hypot(*(b - a))); G = G if G.Y @ F.Y > 0 else Frame(G.o, G.X[:2], -G.Y[:2])
        if q.get("open"): [pane(m, G, (0, L, u, v), 0, g) for u, v in zip(H[:-1], H[1:])]
        else: sheet(m, G, (0, L), (lo, hi), 0, g, far)
        for h, up in ((hi, -1), (lo, 1)): m.quad([F.p(*a, h), F.p(*b, h), F.p(b[0], e, h), F.p(a[0], e, h)], k["mat"], Z * up, tint=k["tint"])
        if far: continue
        m.box(G, (-.03, .03), (0, .09), (lo, hi), "alu_silver", faces="xXY")
        for h in H: m.box(G, (0, L), (0, .06), (h - .03, h + .03), "alu_silver", faces="YzZ")
        if q.get("rail"): m.rect(F, (min(a[0], b[0]), max(a[0], b[0])), (lo, lo + 1.1), e - .12, "glass", 1, group="glass", tint=(.6, .75, .8), wear=.4); m.beam(F.p(a[0], e - .12, lo + 1.1), F.p(b[0], e - .12, lo + 1.1), .05, .05, "steel_chrome")
    if "fins" in q:
        fx, fz = np.array(q["fins"], float).T; T = np.arange(.4, d[-1], q.get("pitch", 1.45) * (3 if far else 1))
        for t in T: x, y = (float(np.interp(t, d, P[:, i])) for i in (0, 1)); fin(m, F.at(0, y + .32), x, z0, (float(np.interp(x, fx, fz)), q["z"][1]))


def w_ducts(m, sp, q, far):
    """벽에서 비스듬히 나온 굵은 환기통(해양인문사회과학대학관의 길 쪽 벽). rows = 통의 가운데 높이."""
    F = edge_of(sp, q["edge"])["F"]; r = q.get("r", .5)
    for z in q["rows"]:
        for x in q["at"]:
            h = sp["z0"] + z; m.rect(F, (x - .85, x + .85), (h - .75, h + .75), .03, "concrete_smooth", 1, tint=(.8, .8, .82)); a, b = F.p(x - .1, 0, h + .05), F.p(x + .35, 1.15, h); tube(m, [a, b], r, "concrete_smooth", n=8 if far else 18, cap=False, tint=(1.35, 1.33, 1.28))
            if not far: tube(m, [b, b - (b - a) * .7], r * .86, "window_far", n=14, tint=(.5, .5, .5))


def w_cornice(m, sp, q, far):
    """낮은 동의 지붕 둘레를 도는 얇은 처마 띠. poly = 지붕의 고리(동, 북), z = 띠의 윗면(터에서)."""
    R = np.array(q["poly"], float); R = R if Polygon(R).exterior.is_ccw else R[::-1]; z = sp["z0"] + q["z"]; k = look(sp, q)
    for a, b in zip(R, np.roll(R, -1, 0)):
        F = Frame((a[0], a[1], 0), b - a); L = float(np.hypot(*(b - a))); m.box(F, (-.2, L + .2), (-.1, .22), (z - .45, z), k["mat"], faces="YzZxX" if not far else "YZ", tint=k["tint"])


KINDS = dict(w_piers=w_piers, w_skin=w_skin, w_tower=w_tower, w_roof=w_roof, w_folded=w_folded, w_slits=w_slits, w_vents=w_vents, w_ribbon=w_ribbon, w_glass=w_glass, w_prow=w_prow, w_steps=w_steps, w_bend=w_bend, w_fins=w_fins, w_masts=w_masts, w_mass=w_mass, w_solar=w_solar, w_stilts=w_stilts, w_scissor=w_scissor, w_ramp=w_ramp, w_rotunda=w_rotunda, w_curtain=w_curtain, w_ducts=w_ducts, w_cornice=w_cornice)
