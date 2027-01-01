"""명세(spec.py)를 받아 건물의 외부를 짓는다: 벽마다 창턱과 유리, 출입구, 지붕과 난간벽, 옥상 물건.

창 구멍과 층의 높이는 명세가 정한다. 방을 지은 건물(spec.rooms)은 창 너머의 어두운 속을 두지 않는다(방이 대신한다).
"""
import math

import mapbox_earcut as earcut
import numpy as np
import shapely
import fittings
import stains
from letters import plate, write
from mass import extras, hidden
from mesh import Frame, Z
from panes import BARE, kind_of, lit_key, pane
from parts import bbox, rnd
from shapely.geometry import Polygon
from spec import GLASS


def tri(m, a, b, c, mat, hint, **k): m.quad([a, b, c, c], mat, hint, **k)


def nose(m, F, hole, mat, bevel=True):
    """창턱의 코: 벽에서 5cm 나온 돌. 앞 모서리를 깎아 빛을 받게 한다. 밑면이 벽에 가는 그늘을 만든다."""
    x0, x1, z, d, t = hole[0] - .04, hole[1] + .04, hole[2], .055, .05; r = .01 if bevel else 0; m.flat(F, (x0, x1), (0, d - r), z, mat, 1); m.rect(F, (x0, x1), (z - t, z - r), d, mat, 1); m.flat(F, (x0, x1), (0, d), z - t, mat, -1)
    if bevel:
        m.quad([F.p(x0, d, z - r), F.p(x1, d, z - r), F.p(x1, d - r, z), F.p(x0, d - r, z)], mat, F.Y + Z)
        for x, s in ((x0, -1), (x1, 1)): m.side(F, (0, d), (z - t, z), x, mat, s)


def simple_window(m, F, hole, depth, wall, glass=(.5, .62, .68), frame="alu_bronze", void=True, kind=0, level=0, own=None):
    """걸어 들어가지 않는 건물의 창: 벽 두께만큼 들어간 유리와 테, 창턱의 코. 창 너머의 방은 화면이 셈해 그린다(panes.py)."""
    x0, x1, z0, z1 = hole; t = .06; key = lit_key(F, hole); sill = "stone_sill" if kind == 0 else "alu_silver"
    m.reveal(F, hole, (-depth, 0), wall, sill=sill)
    if kind == 0: nose(m, F, hole, sill, False)      # 바깥 동네의 집과 아파트 창 4만 개에는 달지 않는다. 그림자까지 삼각형이 50만 개 는다
    if void: pane(m, F, (x0 + t, x1 - t, z0 + t, z1 - t), -depth + .01, glass, kind, of=hole)
    else: m.rect(F, (x0 + t, x1 - t), (z0 + t, z1 - t), -depth + .01, "glass", 1, group="glass", tint=glass, wear=key); pane(m, F, (x0, x1, z0, z1), -depth - .035, glass, kind, "room", level, of=hole, own=own)
    bars = [(x0, x0 + t, z0, z1), (x1 - t, x1, z0, z1), (x0 + t, x1 - t, z0, z0 + t), (x0 + t, x1 - t, z1 - t, z1)]; w = x1 - x0
    bars += [((x0 + x1) / 2 - t / 2, (x0 + x1) / 2 + t / 2, z0 + t, z1 - t)] if w < 2.6 else [(x0 + w * q - t / 2, x0 + w * q + t / 2, z0 + t, z1 - t) for q in (.25, .75)]
    for a, b, c, d in bars: m.rect(F, (a, b), (c, d), -depth + .03, frame, 1)


def sash_window(m, F, hole, depth, wall, glass, frame, kind=0, level=0, room=True, sill=True, own=None, transom=0.):
    """해양대 건물의 창: 벽에서 도드라진 테와, 앞뒤로 어긋난 창짝. 걸어 다가가는 건물이라 납작한 테(simple_window)로는 종이처럼 보인다. 스물에 하나쯤은 창짝 하나를 밀어 열어 두었다."""
    x0, x1, z0, z1 = hole; t, s = .05, .04; yo = -depth + .055; key = lit_key(F, hole); m.reveal(F, hole, (-depth, 0), wall, sill="stone_sill")
    if sill: nose(m, F, hole, "stone_sill")
    for a, b, c, d in ((x0, x0 + t, z0, z1), (x1 - t, x1, z0, z1), (x0 + t, x1 - t, z0, z0 + t), (x0 + t, x1 - t, z1 - t, z1)): m.rect(F, (a, b), (c, d), yo, frame, 1)
    m.reveal(F, (x0 + t, x1 - t, z0 + t, z1 - t), (-depth - .02, yo), frame); n = 1 if x1 - x0 < .8 else 2 if x1 - x0 < 2.5 else 4; w = (x1 - x0 - 2 * t) / n; slid = n > 1 and rnd("slid", round(float(F.o[0]), 1), round(x0, 1), round(z0, 1)) < .06
    for i in range(n):
        a = x0 + t + w * i - (.02 if i % 2 else 0); b = x0 + t + w * (i + 1) + (0 if i % 2 else .02 if i < n - 1 else 0); y = -depth + (.004 if i % 2 else .03)
        if slid and i == 1: a, b = a - w * .62, b - w * .62
        for u0, u1, v0, v1 in ((a, a + s, z0 + t, z1 - t), (b - s, b, z0 + t, z1 - t), (a + s, b - s, z0 + t, z0 + t + s), (a + s, b - s, z1 - t - s, z1 - t)): m.rect(F, (u0, u1), (v0, v1), y, frame, 1)
        m.side(F, (y - .034, y), (z0 + t + s, z1 - t - s), a + s, frame, 1); m.side(F, (y - .034, y), (z0 + t + s, z1 - t - s), b - s, frame, -1)      # 창살의 두께. 비스듬히 보면 앞면은 한 화소가 안 돼 점선으로 끊긴다
        m.rect(F, (a + s, b - s), (z0 + t + s, z1 - t - s), y - .012, "glass", 1, group="glass", tint=glass, wear=(key * 7.31 + i * .37) % .99 + .005)
    if transom: z = z0 + (z1 - z0) * transom; m.rect(F, (x0 + t, x1 - t), (z - .035, z + .035), yo - .01, frame, 1); m.flat(F, (x0 + t, x1 - t), (-depth, yo - .01), z + .035, frame, 1)      # 위의 고창을 가르는 가로대
    if room: pane(m, F, (x0, x1, z0, z1), -depth - .035, glass, kind, "room", level, of=hole, own=own)


def entrance(m, F, at, z0, s, void=True, w=2.4, canopy=True, level=0):
    """정문: 유리 양문과 그 위의 캐노피, 앞의 낮은 단."""
    h = 2.5; x0, x1 = at - w / 2, at + w / 2
    m.reveal(F, (x0, x1, z0, z0 + h), (-.3, 0), s["wall"]); glass = (.6, .68, .7); hole = (x0, x1, z0, z0 + h)
    if void: pane(m, F, hole, -.28, glass)
    else:
        for a, b in ((x0, at), (at, x1)): m.rect(F, (a, b), (z0, z0 + h), -.28, "glass", 1, group="glass", tint=glass, wear=.31 + .3 * (a < at))
        pane(m, F, hole, -.34, glass, 0, "room", level)
    for x in (at - .16, at + .16): m.cyl(F, (x, -.2), (z0 + .8, z0 + 1.5), .016, "steel_chrome", n=6)
    for a, b in ((x0, x0 + .07), (x1 - .07, x1), (at - .04, at + .04)): m.rect(F, (a, b), (z0, z0 + h), -.26, "alu_silver", 1)
    m.rect(F, (x0, x1), (z0 + h - .08, z0 + h), -.26, "alu_silver", 1)
    if canopy: bbox(m, F, (x0 - .9, x1 + .9), (0, 1.9), (z0 + h + .25, z0 + h + .45), "concrete_smooth", r=.02); bbox(m, F, (x0 - .6, x1 + .6), (0, 1.5), (z0 - .02, z0 + .14), "stone_sill", r=.015)
    return (x0 - .4, x1 + .4, z0, z0 + h + .5)


FASCIA = .35      # 트인 층의 천장이 윗층 바닥보다 내려온 깊이(보와 천장판)


def skins(sp, s):
    """벽을 층마다의 재질로 나눈 띠: [(z0, z1, 재질, 색)]. 층의 값에 wall이나 band(아래쪽의 다른 색 띠: 높이와 색)가 있으면 그 층만 다르다."""
    top = sp["top"] + s["parapet"]; out = []; one = s.get("level") or {}
    for k, L in enumerate(sp["levels"]):
        L = dict(L, **one); a = sp["z0"] - .6 if k == 0 else L["z"]; b = top if k == len(sp["levels"]) - 1 else L["z"] + L["h"]; w = L.get("wall", s["wall"]); t = tuple(L.get("tint", s["tint"])); parts = []
        if L.get("band"): h, bt, *bw = L["band"]; parts.append((a, L["z"] + h, bw[0] if bw else w, tuple(bt))); a = L["z"] + h
        for q in (*parts, (a, b, w, t)):
            if out and out[-1][2:] == q[2:]: out[-1] = (out[-1][0], *q[1:])
            else: out.append(q)
    return out


def faces(m, sp, e, s, holes, y=0.):
    for a, b, w, t in skins(sp, s): m.wall(e["F"], (0, e["L"]), (a, b), y, [h for h in holes if h[2] < b and h[3] > a], w, tint=t)


def above(sp, lv):
    """층 lv의 바로 위도 트인 자리(기둥이 두 층을 한꺼번에 오르는 곳). 그 사이에는 천장과 보가 없다."""
    return shapely.unary_union([g for k, g in sp["pilotis"] if k == lv + 1])


def gap_holes(sp, e):
    """바깥 벽에서 비울 자리: 필로티의 트인 구간과, 낮은 동의 지붕 위."""
    pil = {lv for lv, _ in sp["pilotis"]}; lift = sp["s"]["parapet"]; Z0 = lambda lv: sp["levels"][lv]["z"]; out = [(x0, x1, Z0(n) + lift, sp["top"] + 9) for x0, x1, n in e["low"]]
    for lv, g in e["gaps"].items():
        if lv not in pil: continue
        a = Z0(lv) - (.7 if lv == 0 else 0); b = a + sp["levels"][lv]["h"] + (.7 if lv == 0 else 0); up = e["gaps"].get(lv + 1, []) if lv + 1 in pil else []
        for x0, x1 in g: out += [(x0, x1, a, b - FASCIA)] + [(u, v, b - FASCIA - .01, b) for p, q in up for u, v in [(max(x0, p), min(x1, q))] if v - u > .05]
    return out


def turn(sp, i):
    """벽 i가 시작하는 모서리에서 벽의 방향이 꺾이는 각."""
    a, b = sp["edges"][sp["edges"].index(next(e for e in sp["edges"] if e["i"] == i)) - 1], next(e for e in sp["edges"] if e["i"] == i); return a, b, math.acos(max(-1., min(1., float(a["F"].X @ b["F"].X))))


def rounded(sp, e):
    """둥글린 모서리(style.round_at: [{edge, r}]. 그 벽이 시작하는 모서리)가 벽 e에서 잘라 내는 구간들."""
    out = []
    for q in sp["s"].get("round_at") or []:
        a, b, t = turn(sp, q["edge"]); k = q["r"] * math.tan(t / 2)
        if e is b: out.append((-.01, k))
        if e is a: out.append((e["L"] - k, e["L"] + .01))
    return out


def notch(sp, g):
    """지붕 g에서 둥글린 모서리의 바깥을 뺀 것."""
    for q in sp["s"].get("round_at") or []:
        a, b, t = turn(sp, q["edge"]); k = q["r"] * math.tan(t / 2); p = b["a"]; c = b["F"].p(k, -q["r"], 0)[:2]; g = g.difference(Polygon([p, p - a["F"].X[:2] * k, c, p + b["F"].X[:2] * k]).difference(shapely.geometry.Point(c).buffer(q["r"] + .01, quad_segs=10)))
    return max(g.geoms, key=lambda v: v.area) if hasattr(g, "geoms") else g


def corner(m, sp, q, far):
    """둥글린 모서리의 벽. 이웃한 벽의 재질과 층 띠를 그대로 두른다. 방의 모서리는 이 벽 밖으로 조금 나오지만 안쪽을 보는 면이라 밖에서는 보이지 않는다."""
    a, b, t = turn(sp, q["edge"]); r = q["r"]; k = r * math.tan(t / 2); c = b["F"].p(k, -r, 0); n = max(2, round(t / (.5 if far else .16))); top = next(z for x0, x1, z in tops(sp, b) if x1 > k) + sp["s"]["parapet"]; A = np.linspace(0, t, n + 1); nr = lambda u: a["F"].Y * math.cos(u) + a["F"].X * math.sin(u)
    for z0, z1, w, tint in skins(sp, b["s"]):
        z1 = min(z1, top)
        for u, v in zip(A[:-1], A[1:]) if z1 > z0 else (): m.quad([c + nr(u) * r + Z * z0, c + nr(v) * r + Z * z0, c + nr(v) * r + Z * z1, c + nr(u) * r + Z * z1], w, nr((u + v) / 2), uv=[(u * r, z0), (v * r, z0), (v * r, z1), (u * r, z1)], tint=tint, normals=[nr(u), nr(v), nr(v), nr(u)])
    for u, v in zip(A[:-1], A[1:]): m.quad([c + nr(u) * (r + .04) + Z * (top + .05), c + nr(v) * (r + .04) + Z * (top + .05), c + nr(v) * (r - .3) + Z * (top + .05), c + nr(u) * (r - .3) + Z * (top + .05)], "stone_sill", Z); m.quad([c + nr(u) * (r - .25) + Z * (top - .8), c + nr(v) * (r - .25) + Z * (top - .8), c + nr(v) * (r - .25) + Z * top, c + nr(u) * (r - .25) + Z * top], b["s"]["wall"], -nr((u + v) / 2), tint=b["s"]["tint"])


def tops(sp, e):
    """벽을 따라 지붕의 높이가 다른 구간들: [(x0, x1, 지붕 높이)]."""
    out, x = [], 0.
    for x0, x1, n in sorted(e["low"]): out += [(x, x0, sp["top"]), (x0, x1, sp["levels"][n]["z"])]; x = x1
    cut = rounded(sp, e); lo, hi = max([b for a, b in cut if a < 0], default=0.), min([a for a, b in cut if a > 0], default=e["L"])
    out, x = [(max(a, lo), min(b, hi), t) for a, b, t in (*out, (x, e["L"], sp["top"]))], e["L"]
    return [t for t in (*out, (x, e["L"], sp["top"])) if t[1] - t[0] > .02]


def tower(m, sp, e, x0, x1, holes, T):
    """계단실의 유리 탑: 층마다의 큰 창을 한 장의 커튼월로 잇는다. 창 사이(층의 바닥이 지나는 자리)는 어두운 판을 뒤에 댄다. 지붕 위로 조금 솟는다."""
    F, s = e["F"], e["s"]; zs = sp["levels"][T.get("from", 0)]["z"] + (.0 if T.get("from", 0) else .3) - .1; top = sp["top"] + s["parapet"] + T.get("rise", 1.2); g = tuple(T.get("glass", (.16, .3, .5))); mine = sorted(h for h in holes if h[0] > x0 - .3 and h[1] < x1 + .3 and h[2] > zs); z = zs; back = tuple(T.get("back", (.5, .9, 1.7)))
    for h in mine + [(x0, x1, top, top)]:
        m.rect(F, (x0 - .25, x1 + .25), (z, h[2]), .015, "window_far", 1, tint=back); z = h[3]
        if h[3] > h[2]: m.rect(F, (x0 - .25, h[0]), h[2:], .015, "window_far", 1, tint=back); m.rect(F, (h[1], x1 + .25), h[2:], .015, "window_far", 1, tint=back)
    a, b = x0 - .3, x1 + .3; rail = [h[2] - .15 for h in mine[1:]] + [h[3] for h in mine]; n = max(1, round((b - a) / 1.1)); xs = np.linspace(a, b, n + 1); zz = sorted({zs, top, *(r for r in rail if zs + .3 < r < top - .3)}); f = "alu_bronze"
    for x in xs: bbox(m, F, (x - .0275, x + .0275), (.04, .18), (zs, top), f, r=.004)
    for z in [zs + .03, top - .03, *rail]: bbox(m, F, (a, b), (.05, .17), (z - .0275, z + .0275), f, r=.004)
    for i in range(n):      # 살 사이마다 유리 한 장. 장마다 조금씩 다르게 비춘다
        for j in range(len(zz) - 1): m.rect(F, (xs[i], xs[i + 1]), (zz[j], zz[j + 1]), .14, "glass", 1, group="glass", tint=g, wear=.01 + .98 * rnd("tower", round(x0, 1), i, j))
    for x, r in ((a, -1), (b, 1)): m.side(F, (0, .14), (zs, top), x, "alu_bronze", r)
    m.flat(F, (a, b), (0, .14), zs, "alu_bronze", -1)
    if T.get("rise", 1.2) > .05: m.box(F, (a, b), (-2.6, 0), (sp["top"], top), "window_far", faces="xXy", tint=back); m.flat(F, (a, b), (-2.6, .14), top, "alu_bronze", 1)


def dress(m, sp, e, s, holes):
    """창 무리 둘레의 테두리(group)와 칸 사이의 세로 띠(fins)."""
    F = e["F"]; B = e["bays"]
    if not B: return
    lo = (s.get("fins") or {}).get("from", 0); zt = sp["top"] + s["parapet"]
    if s.get("group"):
        q = s["group"]; k = q.get("m", .18)
        for lv in e["holes"]:
            for a, b in zip(B[:-1], B[1:]):
                hs = [h for h in lv if h in holes and a <= (h[0] + h[1]) / 2 <= b and h[1] - h[0] > .8]
                if hs: g = (min(h[0] for h in hs), max(h[1] for h in hs), min(h[2] for h in hs), max(h[3] for h in hs)); m.wall(F, (g[0] - k, g[1] + k), (g[2] - k, g[3] + k), .02, hs if q.get("fill") else [g], q.get("wall", s["wall"]), tint=tuple(q.get("tint", (.6, .6, .6))))
    if s.get("spandrel"):      # 창 밑과 아래층 창 위 사이의 다른 재질(붉은 벽돌 창 밑판)
        q = s["spandrel"]; ends = q.get("bays"); n = len(B) - 1; k = q.get("m", .1)
        for lv, L in zip(e["holes"], sp["levels"]):
            for i, (a, b) in enumerate(zip(B[:-1], B[1:])):
                hs = [h for h in lv if h in holes and a <= (h[0] + h[1]) / 2 <= b]
                if not hs or ends and ends <= i < n - ends: continue
                m.rect(F, (min(h[0] for h in hs) - k, max(h[1] for h in hs) + k), (L["z"] + q.get("lo", .05), min(h[2] for h in hs)), .02, q.get("wall", "brick_red"), 1, tint=tuple(q.get("tint", (1, 1, 1))))
    if s.get("round"):      # 동그란 창: 네모 구멍의 네 귀를 벽으로 가린다
        for h in [h for k, lv in enumerate(e["holes"]) if s["round"] is True or k in s["round"] for h in lv if h in holes]:
            c = ((h[0] + h[1]) / 2, (h[2] + h[3]) / 2); rr = min(h[1] - h[0], h[3] - h[2]) / 2 - .03; k = .12; plate(m, F, shapely.geometry.box(h[0] - k, h[2] - k, h[1] + k, h[3] + k).difference(shapely.geometry.Point(c).buffer(rr, quad_segs=6)), .02, s["wall"], tint=s["tint"])
    if s.get("fins"):
        f = s["fins"]; w = f.get("w", .5) / 2
        for x in B:
            zt = next(t for a, b, t in tops(sp, e) if x <= b + .01) + s["parapet"]
            if any(h[0] < x + w and h[1] > x - w for h in holes): continue      # 정문이나 계단실의 큰 유리를 가리지 않는다
            m.box(F, (max(.0, x - w), min(e["L"], x + w)), (0, f.get("d", .14)), (sp["levels"][lo]["z"] - (FASCIA if lo and e["gaps"] else 0), zt), f.get("wall", s["wall"]), faces="xXYzZ", tint=tuple(f.get("tint", s["tint"])))


def piloti(m, sp, far=False):
    """트인 층: 천장판, 둥근 기둥, V자 기둥, 뒷벽."""
    s = sp["s"]
    for lv, g in sp["pilotis"]:
        L = sp["levels"][lv]; zt = L["z"] + L["h"] - FASCIA; rest = g.difference(above(sp, lv).buffer(.1, join_style=2))
        for q in getattr(rest, "geoms", [rest]):
            if q.area < 1: continue
            ring = np.array(shapely.geometry.polygon.orient(q).exterior.coords[:-1])
            for t in earcut.triangulate_float64(ring, np.array([len(ring)], dtype=np.uint32)).reshape(-1, 3): tri(m, *((*ring[i], zt) for i in t), "metal_panel", -Z, tint=(1.3, 1.3, 1.3))
    for n, g in sp["lows"]: roof_tris(m, np.array(shapely.geometry.polygon.orient(notch(sp, g)).exterior.coords[:-1]), sp["levels"][n]["z"], "roof_gray")
    for e in sp["inner"]:
        L = sp["levels"][e["level"]]; F = e["F"]; hs = list(e["holes"][e["level"]]); keep = []; last = e["level"] == len(sp["levels"]) - 1; zt = L["z"] + L["h"] + (s["parapet"] if last else 0) if not e["piloti"] else L["z"] + L["h"] - FASCIA
        if not e["piloti"] and last: m.rect(F, (0, e["L"]), (sp["top"], zt), -.25, s["wall"], -1, tint=s["tint"]); m.flat(F, (0, e["L"]), (-.25, 0), zt, "stone_sill", 1)
        if e.get("door"): x, w = e["door"]; entrance(m, F, x, L["z"], s, void=not sp.get("rooms"), w=w, canopy=False, level=e["level"]); keep = [(x - w / 2, x + w / 2, L["z"], L["z"] + 2.5)]
        own = e["piloti"] and "wall" in L; m.wall(F, (0, e["L"]), (L["z"] - (FASCIA if own else .3 if e["piloti"] else 0.), zt), 0, hs + keep, L["wall"] if own else s["wall"], tint=L.get("tint", s["tint"]) if own else s["tint"])
        for h in hs: pane(m, F, h, .02, (.5, .62, .68), kind_of(s)) if far else simple_window(m, F, h, GLASS, s["wall"], void=not sp.get("rooms"), frame=s.get("frame", "alu_bronze"), kind=kind_of(s), level=e["level"], own=(sp.get("blinds") or {}).get((e["i"], h)))
    for c in sp["columns"]:
        if c.get("own"): continue
        p, r, (za, zb) = c["p"], c["r"], c["z"]
        if c.get("v") is None: m.cyl(Frame((p[0], p[1], 0), (1, 0)), (0, 0), (za, zb), r, "concrete_smooth", n=8 if far else 20)
        else:
            for sg in (-1, 1): q = p + c["v"] * sg; m.beam((*(p + c["v"] * sg * .12), za), (*q, zb), .42, .3, "paint_white")


def roof_tris(m, ring, z, roof):
    for t in earcut.triangulate_float64(ring, np.array([len(ring)], dtype=np.uint32)).reshape(-1, 3): tri(m, *((*ring[i], z) for i in t), roof, Z)


def highest(sp, every=False):
    """맨 위 지붕의 고리: 외곽선에서 낮은 동을 뺀 것. every = 낮은 동이 갈라놓은 덩어리 모두(가장 큰 것이 먼저)."""
    ring = lambda g: np.array(shapely.geometry.polygon.orient(notch(sp, g)).exterior.coords[:-1])
    if not sp["lows"]: out = [ring(sp["poly"]) if sp["s"].get("round_at") else sp["ring"]]
    else: g = sp["poly"].difference(shapely.unary_union([g for _, g in sp["lows"]]).buffer(.02)); out = [ring(q) for q in sorted(getattr(g, "geoms", [g]), key=lambda q: -q.area) if q.area > 2 or g.geom_type == "Polygon"]
    return out if every else out[0]


def roof_of(sp): s = sp["s"]; return "roof_green" if s.get("roof") == "green" or s["kind"] in ("house", "villa") and rnd("roofc", sp["id"]) < .6 else "roof_gray"


def building(m, sp, kit=None, inst=None):
    """명세 하나를 짓는다. 지은 건물의 높이(터에서 난간벽 위까지)를 돌려준다. kit = 가까이에서만 받는 잔 설비와 얼룩의 그릇, inst = 되풀이되는 설비의 자리(fittings.py)."""
    s = sp["s"]; ring = sp["ring"]; z0 = sp["z0"]; top = sp["top"] + s["parapet"]; near = sp["interior"]; kind = kind_of(s); age = sp.get("age", .5); inst = {} if inst is None else inst
    extras(m, sp); shell = s.get("shell")      # 껍질이 따로 있는 건물(대강당)은 네모 벽과 지붕을 짓지 않는다
    for e in [] if shell else sp["edges"]:
        F, L, se = e["F"], e["L"], e["s"]; holes = [h for lv in e["holes"] for h in lv]; level = {h: i for i, lv in enumerate(e["holes"]) for h in lv}; keep = gap_holes(sp, e); frame = se.get("frame", "alu_bronze"); glass = tuple(se.get("glass", (.5, .62, .68))); shut = [(x0 - .2, x1 + .2) for g in e["gaps"].values() for x0, x1 in g] + hidden(sp, e)
        if sp["door"] and e["i"] == sp["door"][0]:
            box = entrance(m, F, sp["door"][1], z0, se, void=not sp.get("rooms")); holes = [h for h in holes if not (h[0] < box[1] and h[1] > box[0] and h[2] < box[3])]; keep = keep + [(box[0] + .4, box[1] - .4, z0, z0 + 2.5)]; shut.append((box[0] - .8, box[1] + .8))
        cut = rounded(sp, e); holes = [h for h in holes if not any(a < h[1] and b > h[0] for a, b in cut)]; keep = keep + [(a, b, -99., 999.) for a, b in cut]; shut += cut
        faces(m, sp, e, se, holes + keep)
        for h in holes: sash_window(m, F, h, GLASS, se["wall"], glass, frame, kind, level[h], bool(sp.get("rooms")), not (se.get("round") and (se["round"] is True or level[h] in se["round"])), (sp.get("blinds") or {}).get((e["i"], h)), se.get("transom", 0.)) if near else simple_window(m, F, h, GLASS, se["wall"], glass, frame, not sp.get("rooms"), kind, level[h])
        dress(m, sp, e, se, holes); towers = ([(*x, se["tower"]) for x in e.get("stair", [])] if se.get("tower") else []) + e["strips"]; shut += [(x0 - .5, x1 + .5) for x0, x1, _ in towers]
        for x0, x1, T in towers: tower(m, sp, e, x0, x1, holes, T)
        for x0, x1, t in tops(sp, e): m.rect(F, (x0, x1), (t, t + s["parapet"]), -.25, se["wall"], -1, tint=se["tint"]); fittings.coping(m, F, x0, x1, t + s["parapet"], "alu_silver" if se["wall"].startswith("metal") else "stone_sill")
        if kit is None or L < 1.2: continue
        soil(kit, sp, e, holes, age, shut)
        if near: fittings.dress_wall(kit, sp, e, holes, inst, age, shut)
        elif L > 5 and rnd("ac-far", sp["id"], e["i"]) < .5:      # 바깥 동네는 실외기만 조금
            for h in holes:
                if h[1] - h[0] > 1.2 and h[2] - z0 > 2 and rnd("ac", sp["id"], e["i"], round(h[0], 1), round(h[2], 1)) < (.0 if s["kind"] == "apartment" else .22): fittings.put(inst, "ac_wall", F, h[0] + .6, 0, h[2] - .95, tint=(.95, .93, .86))
    if s.get("gable") and len(sp["levels"]) > 8:      # 옆벽의 동 번호. 실제 번호가 아니다
        e = max((e for e in sp["edges"] if e["s"].get("level", {}).get("kind") == "blank" and e["L"] > 7), key=lambda e: e["L"], default=None)
        if e: write(m, e["F"], str(101 + int(rnd("no", sp["id"]) * 18)), 2.4, e["L"] / 2 - 2.9, top - 7.5, y=.03, tint=tuple(.7 * v for v in s["band"]))
    if shell: return top - z0
    for q in s.get("round_at") or []: corner(m, sp, q, False)
    piloti(m, sp); high = highest(sp); roof = roof_of(sp)
    for g in highest(sp, True): roof_tris(m, g, sp["top"], roof)
    if s.get("rooftop", True): fittings.rooftop(m, sp, high, sp["top"], inst, near)
    if near and kit is not None:
        if s["kind"] in ("dorm", "library", "student", "admin") or rnd("rail", sp["id"]) < .4:
            for e in sp["edges"]:
                for x0, x1, t in tops(sp, e):
                    if x1 - x0 > 1 and t == sp["top"]: fittings.roof_rail(kit, e["F"], x0 + .1, x1 - .1, t + s["parapet"] + .07)
        if sp["door"]: fittings.doorway(kit, sp, inst)
    return top - z0


def soil(m, sp, e, holes, age, shut):
    """벽 하나의 얼룩: 창턱마다, 갓돌 밑, 벽 밑. 물은 아래 창에서 끊긴다."""
    F, L, s = e["F"], e["L"], e["s"]; z0 = sp["z0"]; metal = s["wall"].startswith("metal"); a = age * (.55 if metal else 1.)
    if a < .08 or L < 1.2: return
    round_ = s.get("round"); rounds = {h for k, lv in enumerate(e["holes"]) if round_ and (round_ is True or k in round_) for h in lv}
    for h in holes:
        if h in rounds: continue      # 동그란 창에는 물이 흘러내릴 귀가 없다
        below = max([q[3] for q in holes if q[0] < h[1] + .2 and q[1] > h[0] - .2 and q[3] <= h[2]], default=z0 + .1); stains.under_sill(m, F, h, h[2] - .06 - below - .03, a, s["wall"].startswith("brick"))
    if e["low"]: return
    t = sp["top"] + s["parapet"]; high = max([h[3] for h in holes], default=t - 3.5); stains.under_coping(m, F, L, t, t - high - .05, a, shut)
    if not e["gaps"] and sp["s"]["kind"] != "apartment": stains.at_foot(m, F, L, z0, a, shut)


def building_far(m, sp):
    """멀리서 보는 건물: 벽마다 네모 한 장, 창마다 어두운 네모 한 장, 지붕. 창틀과 창턱, 옥상 물건은 없다(500m 밖에서는 한 화소가 안 된다).
    가까운 판(building)의 삼각형이 20분의 1쯤 된다. 높이를 돌려준다."""
    s = sp["s"]; ring = sp["ring"]; z0 = sp["z0"]; top = sp["top"] + s["parapet"]
    extras(m, sp, far=True)
    if s.get("shell"): return top - z0
    for e in sp["edges"]:
        F = e["F"]; cut = rounded(sp, e); faces(m, sp, e, e["s"], gap_holes(sp, e) + [(a, b, -99., 999.) for a, b in cut])
        for lv in e["holes"]:
            for h in [h for h in lv if not any(a < h[1] and b > h[0] for a, b in cut)]: pane(m, F, h, .03, tuple(e["s"].get("glass", (.5, .62, .68))), BARE if sp.get("rooms") else kind_of(s), own=(sp.get("blinds") or {}).get((e["i"], h)))
        for x0, x1, T in ([(*x, e["s"]["tower"]) for x in e.get("stair", [])] if e["s"].get("tower") else []) + e["strips"]: m.rect(F, (x0, x1), (sp["levels"][T.get("from", 0)]["z"], top + T.get("rise", 1.2)), .1, "window_far", 1, tint=tuple(T.get("back", (.5, .9, 1.7))))
    for q in s.get("round_at") or []: corner(m, sp, q, True)
    piloti(m, sp, far=True)
    for g in highest(sp, True): roof_tris(m, g, top - .15, roof_of(sp))
    return top - z0
