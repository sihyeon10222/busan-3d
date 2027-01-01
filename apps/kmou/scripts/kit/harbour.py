"""로드뷰를 보고 그 건물에만 있는 모양을 짓는다: 혁신지구 캠퍼스(G1, G2, G3, G5)와 해양클러스터 기관(K3, K8~K11 따위).

대조표(campus/inventory.json)의 style.extra에 {"kind": "h_이름", ...}으로 적으면 mass.extras가 아래 KINDS에서 찾아 부른다. 함수의 꼴은 mass.py와 같다: f(m, sp, q, far). far면 멀리서 보는 가벼운 판이다.
자리는 벽 번호(edge)와 그 벽을 따른 m(x), 벽에서 나온 m(y), 터에서 잰 높이(z)로 준다. 층 번호로 적는 높이(from, to)는 그 층의 바닥이고, 층수와 같으면 지붕이다.
본 것은 campus/refs/roadview.md의 "혁신지구와 해양클러스터"에 있다.
"""
import math

import numpy as np
from letters import glyphs, plate, write
from mass import edge_of, look
from mesh import Frame, Z
from panes import pane
from parts import rnd
from shapely.geometry import Polygon
from south import at_level, lid, rail, ring_of, spot

BLUE = (.36, .74, 1.65)      # 짙은 파란 커튼월(window_far에 곱한다)
OPEN = ("stone_light", "paint_white", "metal_white")
ink = lambda q, mat="stone_light": dict(mat=q.get("wall", mat), tint=tuple(q.get("tint", (1, 1, 1))))
reach = lambda e, v: v if v >= 0 else e["L"] + v      # 음수는 벽 끝에서 잰 자리


def roof_at(sp, e, x):
    """벽을 따른 자리 x의 지붕 높이(낮은 동이면 그 지붕)."""
    return next((sp["levels"][n]["z"] for a, b, n in e["low"] if a <= x <= b), sp["top"])


def boxes(m, sp, q, far):
    """상자 여럿: 띠판, 벽기둥, 차양, 굴뚝. list의 하나 = [x0, x1, y0, y1, z0, z1(, 재질, 색)]. detail이면 가까이에서만."""
    if far and q.get("detail"): return
    F = edge_of(sp, q["edge"])["F"]; k = ink(q); base = sp["top"] if q.get("roof") else sp["z0"]
    for x0, x1, y0, y1, z0, z1, *s in q["list"]: m.box(F, (x0, x1), (y0, y1), (base + z0, base + z1), s[0] if s else k["mat"], tint=tuple(s[1]) if len(s) > 1 else k["tint"])


def cells_of(sp, q):
    """유리벽에 파인 네모 구멍들: [(x0, x1, z0, z1)]. check = 층마다 반 칸씩 어긋난 바둑판, holes = 하나씩 적은 것([x0, x1, 아래층, 위층])."""
    out = []; lo, h = q.get("sill", .45), q.get("h", 2.9); c = q.get("check")
    if c:
        for v in range(q["from"], q["to"]):
            at = c["a"] if (q["to"] - 1 - v) % 2 == 0 else c["b"]
            for i in range(c["n"]):
                x = at + c["period"] * i
                if not any(a < x + c["w"] and b > x and lv <= v <= hv for a, b, lv, hv in q.get("holes", [])): out.append((x, x + c["w"], at_level(sp, v) + lo, at_level(sp, v) + lo + h))
    return out + [(a, b, at_level(sp, lv) + lo, at_level(sp, hv) + lo + h) for a, b, lv, hv in q.get("holes", [])]


def skin(m, sp, q, far):
    """벽보다 앞으로 나온 유리벽(커튼월). 뒤에 어두운 판을 대고 그 앞에 살 사이마다 유리 한 장을 세운다. 네모 구멍(cells_of)은 벽까지 파여 방의 창이 그대로 보인다."""
    e = edge_of(sp, q["edge"]); F = e["F"]; x0, x1 = q["x0"], q["x1"]; y = q.get("y", .9); z0 = at_level(sp, q["from"]) + q.get("lo", 0.); z1 = at_level(sp, q["to"]) + q.get("hi", 0.); back = tuple(q.get("tint", BLUE)); H = cells_of(sp, q); w = .16; white = dict(mat="stone_light", tint=(1, 1, 1)); wide = [(a - w, b + w, c - w, d + w) for a, b, c, d in H]
    m.wall(F, (x0, x1), (z0, z1), y, H if far else wide, "window_far", tint=back); m.flat(F, (x0, x1), (0, y), z0, "metal_white", -1, tint=(.85, .85, .85)); m.flat(F, (x0, x1), (0, y), z1, "metal_white", 1)
    for x, s in ((x0, -1), (x1, 1)): m.side(F, (0, y), (z0, z1), x, "window_far", s, tint=back)
    for a, b, c, d in H:
        if far: m.rect(F, (a, b), (c, d), .2, "window_far", 1, tint=(.9, .9, .9)); m.side(F, (.2, y), (c, d), b, **white, right=-1); m.flat(F, (a, b), (.2, y), c, **white); continue
        m.reveal(F, (a, b, c, d), (0, y + .05), white["mat"]); g = (a - w, b + w, c - w, d + w); m.wall(F, g[:2], g[2:], y + .05, [(a, b, c, d)], white["mat"])
        for s, u in ((-1, g[0]), (1, g[1])): m.side(F, (y, y + .05), g[2:], u, white["mat"], s)
        m.flat(F, g[:2], (y, y + .05), g[2], white["mat"], -1); m.flat(F, g[:2], (y, y + .05), g[3], white["mat"], 1)
    if far: return
    n = max(1, round((x1 - x0) / q.get("pitch", 1.43))); xs = np.linspace(x0, x1, n + 1); zs = [z0]; f = q.get("frame", "alu_bronze"); free = lambda u, v: not any(a < u < b and c < v < d for a, b, c, d in wide)
    for v in range(q["from"], q["to"]): zs += [at_level(sp, v) + .95, at_level(sp, v + 1)] if q.get("split", True) else [at_level(sp, v + 1)]
    zs = sorted({round(v, 3) for v in zs if z0 < v < z1} | {round(z0, 3), round(z1, 3)}); t = .03; key = (sp["id"], q["edge"], round(x0, 1))
    for j, (c, d) in enumerate(zip(zs[:-1], zs[1:])):
        for i, (a, b) in enumerate(zip(xs[:-1], xs[1:])):
            hit = [g for g in wide if g[0] < b and g[1] > a and g[2] < d and g[3] > c]; r = .01 + .98 * rnd("skin", *key, i, j)
            if not hit: m.rect(F, (a, b), (c, d), y + .05, "glass", 1, group="glass", tint=tuple(q.get("glass", (.16, .3, .5))), wear=r)
            else: m.wall(F, (a, b), (c, d), y + .05, hit, "glass", group="glass", tint=tuple(q.get("glass", (.16, .3, .5))), wear=r)
    for x in xs:      # 살은 구멍에서 끊는다
        for c, d in zip(zs[:-1], zs[1:]):
            if free(x, (c + d) / 2): m.rect(F, (x - t, x + t), (c, d), y + .07, f, 1); m.side(F, (y, y + .07), (c, d), x - t, f, -1); m.side(F, (y, y + .07), (c, d), x + t, f, 1)
    for v in zs:
        for a, b in zip(xs[:-1], xs[1:]):
            if free((a + b) / 2, v): m.rect(F, (a, b), (v - t, v + t), y + .07, f, 1); m.flat(F, (a, b), (y, y + .07), v + t, f, 1)


def zones(m, sp, q, far):
    """벽의 세로 구역마다 다른 색을 칠한다(창 구멍은 비운다). runs의 하나 = [x0, x1(, 색)]. 층마다 가로 줄눈을 긋는다."""
    e = edge_of(sp, q["edge"]); F = e["F"]; k = ink(q, "stucco"); holes = [h for lv in e["holes"] for h in lv]; lo = at_level(sp, q.get("from", 0)) - (0 if q.get("from") else .6); y = q.get("y", .03)
    for a, b, *c in q["runs"]:
        a, b = reach(e, a), reach(e, b) if b else e["L"]; hi = min(at_level(sp, q.get("to", 99)), roof_at(sp, e, (a + b) / 2)); hi += sp["s"]["parapet"] - .02 if hi == roof_at(sp, e, (a + b) / 2) else 0; m.wall(F, (a, b), (lo, hi), y, holes, k["mat"], tint=tuple(c[0]) if c else k["tint"])
        if y > .06: m.side(F, (0, y), (lo, hi), a, k["mat"], -1, tint=tuple(c[0]) if c else k["tint"]); m.side(F, (0, y), (lo, hi), b, k["mat"], 1, tint=tuple(c[0]) if c else k["tint"])
        if not far and q.get("joint", True):
            for L in sp["levels"]:
                if lo + .5 < L["z"] < hi - .5: m.wall(F, (a, b), (L["z"] - .05, L["z"] - .02), y + .004, holes, "plastic_dark", tint=(1, 1, 1))


def slats(m, sp, q, far):
    """가로 골이 진 판(끝 벽의 반). 골의 그늘을 가는 줄로 긋는다."""
    F = edge_of(sp, q["edge"])["F"]; a, b = q["x0"], q["x1"]; lo, hi = at_level(sp, q["from"]), at_level(sp, q["to"]) + q.get("hi", 0.); k = ink(q, "metal_white"); m.rect(F, (a, b), (lo, hi), .05, k["mat"], 1, tint=k["tint"])
    if far: return
    for x, s in ((a, -1), (b, 1)): m.side(F, (0, .05), (lo, hi), x, k["mat"], s, tint=k["tint"])
    for z in np.arange(lo + .4, hi - .1, q.get("pitch", .42)): m.rect(F, (a, b), (z, z + .035), .055, "steel_gray", 1, tint=(.9, .9, .9))


def louvers(m, sp, q, far):
    """나란한 두 창 사이의 세로 살 판(실외기 자리). 흰 것과 갈색이 섞인다."""
    for i in q["edges"]:
        e = edge_of(sp, i); F = e["F"]
        for v in range(q.get("from", 1), len(sp["levels"])):
            hs = sorted(e["holes"][v]); L = sp["levels"][v]
            for j, (a, b) in enumerate(zip(hs[:-1], hs[1:])):
                g = b[0] - a[1]
                if not .5 < g < 1.6: continue
                x = (a[1] + .12, b[0] - .12); z = (L["z"] + .35, a[3]); dark = rnd("louver", sp["id"], i, j, v) < .35; c = (.34, .3, .28) if dark else (.97, .97, 1.)
                if far: dark and m.rect(F, x, z, .05, "stucco_white", 1, tint=c); continue
                m.box(F, x, (0, .07), z, "stucco_white", faces="xXYzZ", tint=c)
                for zz in np.arange(z[0] + .1, z[1] - .05, .16): m.rect(F, (x[0] + .06, x[1] - .06), (zz, zz + .05), .075, "steel_gray", 1, tint=(.5, .5, .5) if dark else (1.6, 1.6, 1.6))


def frame(m, sp, q, far):
    """창 여럿을 한꺼번에 두르는 굵은 네모 테(승선생활관의 보라 갈색 테)."""
    F = edge_of(sp, q["edge"])["F"]; a, b = q["x0"], q["x1"]; lo, hi = at_level(sp, q["from"]) + .2, at_level(sp, q["to"]) - .25; t, d = q.get("t", .55), q.get("d", .7); k = ink(q, "stucco_white"); c = dict(tint=k["tint"])
    m.wall(F, (a, b), (lo, hi), d, [(a + t, b - t, lo + t, hi - t)], k["mat"], **c); m.reveal(F, (a + t, b - t, lo + t, hi - t), (.03, d), k["mat"], **c); m.box(F, (a, b), (0, d), (lo, hi), k["mat"], faces="xXzZ", **c)


def prow(m, sp, q, far):
    """승선생활관의 남동쪽 모서리: 지붕 밑에서 꺾여 내려오는 회색 판. 바깥 가장자리는 아래로 갈수록 안으로 기운다. 그 안쪽의 벽은 유리다(style.strips)."""
    e = edge_of(sp, q["edge"]); F = e["F"]; k = ink(q, "metal_panel"); c = dict(tint=k["tint"]); top = sp["top"] + sp["s"]["parapet"] + .7; lo = at_level(sp, 1) + 1.0; out, w, L, h, d = q["out"], q["w"], q["len"], q["h"], q["deep"]; P = [(-out, top), (-q["foot"], lo), (w, lo), (w, top - h), (L, top - h), (L, top)]; y = .3
    plate(m, F, Polygon(P), y, k["mat"], 1, **c); plate(m, F, Polygon([(-out, top), (-q["foot"], lo), (-.02, lo), (-.02, top)]), 0., k["mat"], -1, **c)
    for (a, za), (b, zb) in zip(P, P[1:] + P[:1]): n = F.X * (zb - za) - Z * (b - a); m.quad([F.p(a, 0, za), F.p(b, 0, zb), F.p(b, y, zb), F.p(a, y, za)], k["mat"], -n, **c)
    m.box(F, (-out, 0), (-d, 0), (top - h, top), k["mat"], faces="xyzZ", **c); m.box(F, (0, .4), (-d, 0), (sp["top"], top), k["mat"], faces="yXZ", **c)


def lattice(m, sp, q, far):
    """혜초관의 칸마다: 흰 벽기둥, 창 오른쪽의 회색 판, 검은 세로 살 난간, 창 밑의 얇은 턱(드물게 하늘색). plain = 벽기둥을 세우지 않는 구간(나무색 벽)."""
    for i in q["edges"]:
        e = edge_of(sp, i); F = e["F"]; B = e["bays"]; lo = q.get("from", 2); w = q.get("w", .36); skip = q.get("plain", {}).get(str(i), []); off = lambda x: any(a < x < b for a, b in skip); z0 = at_level(sp, lo)
        for x in B:
            hi = roof_at(sp, e, x) + sp["s"]["parapet"]
            if off(x) or any(a < x < b for a, b in q.get("bare", {}).get(str(i), [])): continue
            m.box(F, (max(0, x - w), min(e["L"], x + w)), (0, .32), (z0, hi), "stucco_white", faces="xXY" if far else "xXYzZ")
        if far: continue
        for v in range(lo, len(sp["levels"])):
            L = sp["levels"][v]
            for h in e["holes"][v]:
                if h[1] - h[0] > 2.6 or h[3] - h[2] < 1.9: continue
                b = next((b for b in B if b > h[1]), h[1] + .8); g = (h[1] + .1, b - w); x = (h[0] - .06, h[1] + .06); z = h[2] + .06
                if not off(h[0]) and g[1] - g[0] > .2: m.rect(F, g, (L["z"], L["z"] + L["h"] - .2), .03, "stucco", 1, tint=(.82, .85, .9))
                m.box(F, (h[0] - .15, g[1] if g[1] > g[0] else h[1] + .15), (0, .22), (L["z"] - .2, L["z"] + .02), "stucco_white", faces="YzZxX", tint=(.45, .75, 1.) if rnd("lip", sp["id"], i, v, round(h[0])) < .1 else (.92, .93, .95))
                for u, s in ((z, .04), (z + 1.06, .05)): m.box(F, x, (.1, .14), (u, u + s), "steel_gray", faces="YzZ", tint=(.28, .28, .3))
                n = round((x[1] - x[0]) / .13)
                for j in range(n + 1): u = x[0] + (x[1] - x[0]) * j / n; m.rect(F, (u - .011, u + .011), (z, z + 1.06), .125, "steel_gray", 1, tint=(.28, .28, .3))


def mullions(m, sp, q, far):
    """넓은 창의 살: 세로 n줄과 가로 둘. 구멍의 폭이 min보다 넓은 것만."""
    if far: return
    for i in q["edges"]:
        e = edge_of(sp, i); F = e["F"]
        for v in q["levels"]:
            for a, b, c, d in e["holes"][v]:
                if b - a < q.get("min", 4): continue
                for u in np.linspace(a, b, round((b - a) / q.get("pitch", 1.05)) + 1)[1:-1]: m.rect(F, (u - .03, u + .03), (c, d), -.06, "plastic_dark", 1)
                for z in (c + (d - c) * .36, c + (d - c) * .66): m.rect(F, (a, b), (z - .03, z + .03), -.06, "plastic_dark", 1)


def stripes(m, sp, q, far):
    """벽을 덮는 세로 색 판의 줄(혜초관 서쪽 끝). 층마다 가는 틈, 판에는 세로 골."""
    F = edge_of(sp, q["edge"])["F"]; n = len(sp["levels"])
    for a, b, c, *t in q["runs"]:
        c = tuple(c); mat = t[0] if t else "stucco_white"; z1 = at_level(sp, q.get("to", n)) + (sp["s"]["parapet"] - .05 if q.get("full", True) else 0)
        if far: m.rect(F, (a, b), (at_level(sp, q["from"]), z1), .05, mat, 1, tint=c); continue
        for v in range(q["from"], q.get("to", n)):
            z = (at_level(sp, v) + .05, at_level(sp, v + 1) - .03 if v + 1 < q.get("to", n) else z1); m.box(F, (a, b), (0, .05), z, mat, faces="xXYzZ", tint=c)
            for u in np.arange(a + .45, b - .2, .45): m.rect(F, (u, u + .025), z, .055, mat, 1, tint=tuple(.62 * w for w in c))


def hip(m, sp, q, far):
    """여덟모 지붕 여럿: 벽보다 조금 나온 처마, 골이 진 비탈 여덟 면, 꼭대기의 납작한 유리 뚜껑. at = 가운데의 three 자리."""
    k = ink(q, "metal_white"); R, r, h = q["r"], q.get("cap", 1.7), q["h"]; z = sp["top"] + q.get("z", 0.); th = math.radians(q["turn"]) + math.pi / 8; c = dict(tint=k["tint"]); dark = dict(tint=tuple(.6 * v for v in k["tint"]))
    for x, y in q["at"]:
        o = spot(x, y); P = lambda i, d, zz: np.array([o[0] + d * math.cos(th + i * math.pi / 4), o[1] - d * math.sin(th + i * math.pi / 4), zz])
        for i in range(8):
            a, b, e, f = P(i, R, z), P(i + 1, R, z), P(i + 1, r, z + h), P(i, r, z + h); mid = (a + b) / 2 - np.array([*o, z]); n = np.cross(b - a, f - a); n = n * np.sign(n[2]); n = n / np.linalg.norm(n)
            m.quad([a, b, e, f], k["mat"], n, **c); m.quad([a - Z * .45, b - Z * .45, b, a], k["mat"], mid, **dark); g, l = P(i, R - 1.5, z - .45), P(i + 1, R - 1.5, z - .45); m.quad([a - Z * .45, b - Z * .45, l, g], "metal_white", -Z)
            m.quad([f, e, e + Z * .5, f + Z * .5], "metal_white", mid); t = np.array([*o, z + h + .95]); m.quad([f + Z * .5, e + Z * .5, t, t], "window_far", Z, tint=(2., 3., 3.))
            if far: continue
            m.beam(a + Z * .05, f + Z * .05, .16, .14, k["mat"], **dark); N = round(np.linalg.norm(b - a) / .55)
            for j in range(1, N): s = j / N; u0 = a + (b - a) * s; d = abs(2 * s - 1); v0 = f + (e - f) * .5; top = u0 + (v0 - (a + b) / 2) * min(1., (1 - d) * np.linalg.norm(b - a) / max(.01, np.linalg.norm(b - a) - np.linalg.norm(e - f))); m.beam(u0 + n * .03, top + n * .03, .05, .07, k["mat"], **c)


def barcode(m, sp, q, far):
    """벽에 흩어진 길고 짧은 세로 판(막대 그림 같은 벽)."""
    for e in sp["edges"]:
        if e["L"] < 3: continue
        F = e["F"]; hs = [h for lv in e["holes"] for h in lv]; H = sp["top"] - sp["z0"]; n = int(e["L"] / .62)
        for i in range(n):
            x = .3 + (e["L"] - .6) * i / n
            for j in range(3):
                r = rnd("bar", sp["id"], e["i"], i, j); h = 1.1 + 2.2 * rnd("barh", sp["id"], e["i"], i, j); z = sp["z0"] + .6 + (H - 1.2 - h) * rnd("barz", sp["id"], e["i"], i, j)
                if r < q.get("share", .3) and not any(a < x + .55 and b > x and c < z + h and d > z for a, b, c, d in hs): m.rect(F, (x, x + .5), (z, z + h), .02 + .004 * j, "stucco_white", 1, tint=(.3, .33, .36) if r < .16 else (.5, .53, .56))


def poles(m, sp, q, far):
    """옥상의 흰 깃대."""
    F = edge_of(sp, q["edge"])["F"]; z = sp["top"] + q.get("z", 0.)
    for x in q["xs"]: m.cyl(F, (x, q.get("y", -.6)), (z, z + q.get("h", 8.)), .09, "paint_white", n=4 if far else 8)


def upright(m, sp, q, far):
    """벽에 세로로 쓴 글자. words의 하나 = [글자들, 키]. x는 글자의 가운데, z는 지붕에서 잰 맨 위."""
    if far: return
    F = edge_of(sp, q["edge"])["F"]; z = sp["top"] + q["z"]
    for text, h in q["words"]:
        for ch in text: w = glyphs(ch, h)[1]; write(m, F, ch, h, q["x"] - w / 2, z - h, y=q.get("y", .12), tint=tuple(q["tint"])); write(m, F, ch, h, q["x"] - w / 2 - .05, z - h - .04, y=q.get("y", .12) - .05, tint=(.5, .48, .6)); z -= h * 1.5


def pergola(m, sp, q, far):
    """옥상 가장자리를 따라 뜬 살 지붕과 그 기둥. 위아래의 높이는 지붕에서 잰다."""
    F = edge_of(sp, q["edge"])["F"]; a, b, y0, y1 = q["x0"], q["x1"], q["y0"], q["y1"]; z = sp["top"] + q["z"]; k = ink(q, "stucco_white"); c = dict(tint=k["tint"])
    for y in (y0, y1): m.box(F, (a, b), (y - .12, y + .12), (z, z + .5), k["mat"], **c)
    if far: m.flat(F, (a, b), (y0, y1), z + .25, k["mat"], 1, **c); m.flat(F, (a, b), (y0, y1), z + .2, k["mat"], -1, **c); return
    for x in np.arange(a + .3, b, q.get("pitch", 1.)): m.box(F, (x - .06, x + .06), (y0, y1), (z + .05, z + .42), k["mat"], faces="xXzZ", **c)
    for x in np.linspace(a + .5, b - .5, max(2, round((b - a) / 8) + 1)): m.beam(F.p(x, y0, sp["top"]), F.p(x, y0, z), .25, .25, k["mat"], **c)
    if q.get("rail"): rail(m, F.p(a, y1 + .2, sp["top"] + sp["s"]["parapet"]), F.p(b, y1 + .2, sp["top"] + sp["s"]["parapet"]), far, h=.9)


def panels(m, sp, q, far):
    """옥상의 비스듬한 태양광판. areas의 하나 = [x0, x1, y0, y1, 아래 끝의 높이, 위 끝의 높이](터에서 잰다). 가까이에서는 다리를 세운다."""
    F = edge_of(sp, q["edge"])["F"]; g = sp["z0"]
    for x0, x1, y0, y1, z0, z1 in q["areas"]:
        p = [F.p(x0, y0, g + z1), F.p(x1, y0, g + z1), F.p(x1, y1, g + z0), F.p(x0, y1, g + z0)]; m.quad(p, "solar_cell", Z); m.quad([v - Z * .12 for v in p], "steel_gray", -Z, tint=(.8, .8, .8))
        for i in range(4): a, b = p[i], p[(i + 1) % 4]; m.quad([a - Z * .12, b - Z * .12, b, a], "alu_silver", (a + b) / 2 - sum(p) / 4)
        if far: continue
        for x in np.linspace(x0 + .6, x1 - .6, max(2, round((x1 - x0) / 5))):
            for y, z in ((y0 + .4, z1), (y1 - .4, z0)): m.beam(F.p(x, y, g + q["roof"]), F.p(x, y, g + z - .15), .1, .1, "steel_gray")
        for x in np.arange(x0 + 2.1, x1, 2.1): a, b = F.p(x, y0, g + z1 + .012), F.p(x, y1, g + z0 + .012); m.quad([a - F.X * .025, a + F.X * .025, b + F.X * .025, b - F.X * .025], "alu_silver", Z)


def inner_glass(m, sp, q, far):
    """트인 층의 안쪽 벽을 덮는 로비의 유리. 방 쪽 창은 그대로 두고 그 둘레만 덮는다."""
    for e in sp["inner"]:
        if e["level"] not in q["levels"] or not e["piloti"] or e["L"] < q.get("min", 8): continue
        F = e["F"]; L = sp["levels"][e["level"]]; z0, z1 = L["z"] + .1, L["z"] + L["h"] - .05; hs = e["holes"][e["level"]]; door = e.get("door"); hs = hs + ([(door[0] - door[1] / 2 - .1, door[0] + door[1] / 2 + .1, L["z"] - 1, L["z"] + 2.6)] if door else [])
        if e["L"] > q.get("stone", 1e9):      # 긴 벽은 유리가 아니라 돌판에 창을 띄엄띄엄 낸 것이다(로드뷰 1202716099, 1202716038)
            m.wall(F, (.1, e["L"] - .1), (z0, z1), .04, hs, "stone_light", tint=(1.25, 1.24, 1.22)); n = max(1, round(e["L"] / 7.1))
            for i in range(n):
                x = e["L"] * (i + .5) / n; w, a, b = q.get("win", (1.15, .9, 2.9))
                if any(h[0] < x + w and h[1] > x - w for h in hs): continue
                m.rect(F, (x - w, x + w), (L["z"] + a, L["z"] + b), .07, "window_far", 1, tint=(.9, 1.1, 1.2))
                for u in () if far else (x - w, x, x + w): m.box(F, (u - .04, u + .04), (.07, .13), (L["z"] + a, L["z"] + b), "alu_bronze", faces="xXY")
            continue
        m.wall(F, (.1, e["L"] - .1), (z0, z1), .04, hs, "window_far", tint=tuple(q.get("tint", (.8, 1.2, 1.5))))
        if not far:
            for x in np.linspace(.1, e["L"] - .1, round(e["L"] / 1.5) + 1): m.wall(F, (x - .04, x + .04), (z0, z1), .08, hs, "alu_silver")
            m.wall(F, (.1, e["L"] - .1), (z1 - 1.2, z1 - 1.12), .08, hs, "alu_silver")


def trestle(m, sp, q, far):
    """비스듬한 기둥: posts의 하나 = [x0, y0, x1, y1, z0, z1, 굵기](터에서 잰다). V자는 둘을 적는다."""
    F = edge_of(sp, q["edge"])["F"]; k = ink(q, "stucco_white"); g = sp["z0"]
    for x0, y0, x1, y1, z0, z1, w in q["posts"]: m.beam(F.p(x0, y0, g + z0), F.p(x1, y1, g + z1), w, w, k["mat"], tint=k["tint"])


def bow(m, sp, q, far):
    """벽 끝의 둥근 탑(해양경찰서). 세로 홈창 한 줄. 자리는 벽 자리표의 (x, y)."""
    F = edge_of(sp, q["edge"])["F"]; k = ink(q, "stucco_white"); z0, z1 = sp["z0"] - .5, sp["top"] + q["rise"]; c = (q["x"], q["y"]); m.cyl(F, c, (z0, z1), q["r"], k["mat"], n=14 if far else 36, caps="Z", tint=k["tint"])
    for a in q.get("slots", []): t = math.radians(a); d = F.X * math.cos(t) + F.Y * math.sin(t); G = Frame(F.p(*c, 0) + d * (q["r"] * .995), (-d[1], d[0]), d[:2]); m.rect(G, (-.35, .35), (z0 + 5, z1 - 2), .03, "window_far", 1, tint=(1., 1.2, 1.4))


def mast(m, sp, q, far):
    """옥상의 통신탑: 아래가 넓은 격자 기둥과 둥근 접시."""
    F = edge_of(sp, q["edge"])["F"]; z = sp["top"]; W = "metal_white"
    for x, y, h in q.get("towers", []):
        m.cyl(F, (x, y), (z, z + h * .6), .55, W, n=5 if far else 10); m.cyl(F, (x, y), (z + h * .6, z + h), .16, W, n=4 if far else 6)
        for u in (.42, .6): m.cyl(F, (x, y), (z + h * u, z + h * u + .5), 1.25, W, n=6 if far else 14, caps="zZ")
    for x, y, r in q.get("dishes", []):
        c = F.p(x, y, z + 2.2 + r * .6); d = np.array([*(-F.Y[:2] * .3 + F.X[:2] * .5), .8]); d /= np.linalg.norm(d); s = np.cross(d, Z); s /= np.linalg.norm(s); t = np.cross(s, d); n = 8 if far else 18; P = [c + (s * math.cos(a) + t * math.sin(a)) * r + d * r * .35 for a in np.linspace(0, 2 * math.pi, n + 1)]; m.cyl(F, (x, y), (z, z + 2.2), .25, W, n=6)
        for a, b in zip(P[:-1], P[1:]): m.quad([c, a, b, b], "paint_white", d); m.quad([c, a, b, b], "paint_white", -d)


def ribs(m, sp, q, far):
    """지붕을 가로지르는 흰 살의 줄(해양과학기술원 연구동, 크루즈터미널). 활 지붕이면 rise만큼 부푼다."""
    F = edge_of(sp, q["edge"])["F"]; k = ink(q, "metal_white"); z = sp["top"] + q["z"]; a, b = q["y0"], q["y1"]; rise = q.get("rise", 0.); n = 2 if not rise else 4 if far else 10
    for x in np.linspace(q["x0"], q["x1"], q["n"] // (2 if far else 1)):
        y = np.linspace(a, b, n); h = z + rise * (1 - ((y - (a + b) / 2) / ((b - a) / 2)) ** 2)
        for i in range(n - 1): m.beam(F.p(x, y[i], h[i]), F.p(x, y[i + 1], h[i + 1]), q.get("w", .3), q.get("d", .5), k["mat"], tint=k["tint"])


def tent(m, sp, q, far):
    """둥근 천막 지붕: 가운데가 솟은 네모꼴의 막."""
    F = edge_of(sp, q["edge"])["F"]; x, y, a, b, h, z = q["x"], q["y"], q["a"], q["b"], q["h"], sp["z0"] + q["z"]; n = 5 if far else 12; u = np.linspace(-1, 1, n + 1); H = lambda s, t: z + h * max(0., 1 - s * s * .9) * max(0., 1 - t * t * .9); P = lambda s, t: F.p(x + a * s, y + b * t, H(s, t))
    for s0, s1 in zip(u[:-1], u[1:]):
        for t0, t1 in zip(u[:-1], u[1:]): p = [P(s0, t0), P(s1, t0), P(s1, t1), P(s0, t1)]; m.quad(p, "paint_white", Z); m.quad(p, "paint_white", -Z)
    for s in (-.92, .92):
        for t in (-.92, 0, .92): m.cyl(F, (x + a * s, y + b * t), (sp["z0"] - .3, H(s, t)), .16, "paint_white", n=6)


def stair(m, sp, q, far):
    """벽 끝의 바깥 계단: 층마다 내민 콘크리트 바닥과 난간벽, 사이를 잇는 비스듬한 판."""
    F = edge_of(sp, q["edge"])["F"]; a, b, d = q["x0"], q["x1"], q["d"]; k = ink(q, "concrete_smooth"); c = dict(tint=k["tint"]); n = len(sp["levels"])
    for v in range(1, n):
        z = at_level(sp, v); m.box(F, (a, b), (0, d), (z - .25, z), k["mat"], **c); m.box(F, (a, b), (d - .18, d), (z, z + 1.1), k["mat"], faces="xXyYZ", **c)
        for x in (a, b - .18): m.box(F, (x, x + .18), (0, d - .18), (z, z + 1.1), k["mat"], faces="xXyZ", **c)
        w = at_level(sp, v - 1); m.beam(F.p(a + .6 if v % 2 else b - .6, d * .6, w), F.p(b - .6 if v % 2 else a + .6, d * .6, z), d * .45, .3, k["mat"], **c)
    for x in (a + .2, b - .2): m.box(F, (x - .2, x + .2), (d - .4, d), (sp["z0"] - .4, at_level(sp, n - 1)), k["mat"], faces="xXyY", **c)


KINDS = {f"h_{f.__name__}": f for f in (boxes, skin, zones, slats, louvers, frame, prow, lattice, mullions, stripes, hip, barcode, poles, upright, pergola, panels, inner_glass, trestle, bow, mast, ribs, tent, stair)}
