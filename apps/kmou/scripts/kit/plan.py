"""층의 평면을 만든다: 외곽선을 날개(네모)로 나누고, 날개마다 복도와 방을 놓고, 문으로 잇는다.

실내 자료가 없으므로 배치는 추정이다. 맞추는 것은 밖에서 보이는 것뿐이다: 외곽선, 층수, 창의 자리(방을 나누는 벽이 창을 가르지 않는다).
틀은 우리나라 대학 건물의 흔한 꼴이다. 폭이 넉넉한 날개는 가운데 복도 양쪽에 방(중복도), 좁은 날개는 한쪽 복도(편복도), 더 좁으면 방만 잇는다.
계단, 승강기, 화장실은 모든 층에서 같은 자리에 둔다.

좌표: 외곽선의 가장 긴 변에 맞춰 돌린 자리표(R 자리표)에서 네모로 계산하고, 마지막에 로컬 좌표(동, 북)의 다각형으로 되돌린다.
"""
import math

import numpy as np
import shapely
import shapely.ops
from parts import rnd
from shapely.geometry import LineString, MultiPolygon, Point, Polygon, box
from spec import WALL_T

T = .15            # 방 사이 벽의 두께
CORE = ("stair", "elev", "wc_m", "wc_f")
# 유형마다 층에 놓는 방의 차례: (방 종류, 가장 좁은 폭, 가장 넓은 폭). 차례를 돌려 가며 쓴다
PROGRAM = dict(
    lecture=[("lecture", 9., 12.5), ("office", 3.2, 4.6), ("office", 3.2, 4.6), ("lecture", 9., 12.5), ("seminar", 5.5, 7.5), ("lab", 7., 9.5), ("office", 3.2, 4.6)],
    lab=[("lab", 7.5, 10.5), ("lab", 7.5, 10.5), ("office", 3.2, 4.6), ("prep", 3., 4.5), ("lab", 7.5, 10.5), ("seminar", 5.5, 7.5)],
    admin=[("office", 5.5, 8.5), ("office", 3.4, 4.8), ("meeting", 6., 8.5), ("office", 5.5, 8.5), ("office", 3.4, 4.8), ("archive", 3., 4.5)],
    library=[("reading", 14., 22.), ("stacks", 12., 20.), ("office", 4., 6.), ("seminar", 5.5, 7.5)],
    student=[("club", 5., 7.), ("club", 5., 7.), ("lounge", 8., 12.), ("office", 3.4, 4.8), ("club", 5., 7.)],
    dorm=[("dorm", 3.0, 4.0)] * 7 + [("lounge", 6., 8.)],
    gym=[("locker", 5., 7.), ("office", 3.4, 4.8), ("fitness", 9., 14.), ("storage", 3., 4.5)],
    hall=[("office", 3.4, 4.8), ("meeting", 6., 8.5), ("storage", 3., 4.5)],
    annex=[("workshop", 6., 10.), ("storage", 3., 5.), ("office", 3.2, 4.6)],
)
# 1층에 먼저 놓는 방
GROUND = dict(lecture=[("lecture", 11., 15.)], admin=[("office", 8., 12.)], library=[("reading", 16., 24.)], student=[("cafeteria", 16., 26.), ("shop", 5., 8.)], dorm=[("office", 4., 6.), ("lounge", 7., 10.), ("laundry", 4., 6.)], gym=[("fitness", 10., 16.)], lab=[("lab", 9., 12.)])
# 창이 없는 안쪽 띠(고리 복도의 가운데)에 놓는 방
INNER = dict(dorm=[("lounge", 6., 9.), ("storage", 3., 5.), ("storage", 3., 5.), ("laundry", 4., 6.), ("storage", 3., 5.), ("storage", 3., 5.)], lab=[("lab", 7., 10.), ("prep", 3., 4.5), ("storage", 3., 5.)], library=[("stacks", 10., 18.), ("archive", 4., 6.)])
INNER_ANY = [("meeting", 5., 8.), ("storage", 3., 5.), ("prep", 3., 4.5), ("archive", 3., 5.), ("seminar", 5.5, 7.5)]
BIG = dict(gym="court", hall="auditorium")      # 가장 큰 날개를 통째로 쓰는 큰 방


def rot(p, a):
    """로컬 좌표를 R 자리표로(-a만큼 돌린다)."""
    p = np.asarray(p, float); c, s = math.cos(a), math.sin(a); return np.column_stack([p[..., 0] * c + p[..., 1] * s, -p[..., 0] * s + p[..., 1] * c]) if p.ndim > 1 else np.array([p[0] * c + p[1] * s, -p[0] * s + p[1] * c])


def unrot(g, a): return shapely.affinity.rotate(g, math.degrees(a), origin=(0, 0))


def rectify(P, a):
    """외곽선을 가로변과 세로변만으로 다시 그린다(R 자리표). 조금 비뚠 변을 바로잡는다. 못 하면 None."""
    S = P.simplify(.6); pts = rot(np.array(S.exterior.coords[:-1]), a); n = len(pts)
    if n < 4: return None
    d = np.roll(pts, -1, 0) - pts; cls = [abs(v[0]) >= abs(v[1]) for v in d]; k0 = next((k for k in range(n) if cls[k - 1] != cls[k]), None)
    if k0 is None: return None
    runs = []
    for k in range(n):
        i = (k0 + k) % n
        if runs and runs[-1][0] == cls[i]: runs[-1][1].append(i)
        else: runs.append((cls[i], [i]))
    if len(runs) % 2 or len(runs) < 4: return None
    val = []
    for h, idx in runs:
        w = np.array([np.hypot(*d[i]) for i in idx]); mid = np.array([(pts[i] + pts[(i + 1) % n]) / 2 for i in idx]); val.append(float((mid[:, 1 if h else 0] * w).sum() / w.sum()))
    V = [(val[(r + 1) % len(runs)], val[r]) if runs[r][0] else (val[r], val[(r + 1) % len(runs)]) for r in range(len(runs))]; R = Polygon(V)
    if not R.is_valid or R.area < 6: return None
    Pr = Polygon(rot(np.array(P.exterior.coords[:-1]), a))
    return shapely.geometry.polygon.orient(R) if R.symmetric_difference(Pr).area < .16 * Pr.area else None


def wings(R):
    """네모로만 된 다각형을 큰 네모부터 차례로 덜어 낸다. 반환: [(x0, y0, x1, y1)] 큰 것부터."""
    pts = [c for ring in (R.exterior, *R.interiors) for c in ring.coords]; xs = sorted({round(x, 2) for x, y in pts}); ys = sorted({round(y, 2) for x, y in pts}); nx, ny = len(xs) - 1, len(ys) - 1
    free = np.array([[R.contains(Point((xs[i] + xs[i + 1]) / 2, (ys[j] + ys[j + 1]) / 2)) for j in range(ny)] for i in range(nx)]); out = []
    while free.any():
        best = None; blocked = np.pad(np.cumsum(np.cumsum(~free, 0), 1), ((1, 0), (1, 0)))
        for i0 in range(nx):
            for i1 in range(i0 + 1, nx + 1):
                for j0 in range(ny):
                    for j1 in range(j0 + 1, ny + 1):
                        if blocked[i1, j1] - blocked[i0, j1] - blocked[i1, j0] + blocked[i0, j0]: break
                        a = (xs[i1] - xs[i0]) * (ys[j1] - ys[j0])
                        if best is None or a > best[0]: best = (a, i0, i1, j0, j1)
        _, i0, i1, j0, j1 = best; free[i0:i1, j0:j1] = False; out.append((xs[i0], ys[j0], xs[i1], ys[j1]))
    return out


class Wing:
    """날개 하나. u = 긴 쪽, v = 짧은 쪽."""

    def __init__(self, k, r):
        self.k = k; self.r = r; x0, y0, x1, y1 = r; self.h = (x1 - x0) >= (y1 - y0); self.L, self.W = (x1 - x0, y1 - y0) if self.h else (y1 - y0, x1 - x0); self.corr = None; self.bands = []; self.box = box(*r)

    def b(self, u0, u1, v0, v1):
        x0, y0 = self.r[:2]; return box(x0 + u0, y0 + v0, x0 + u1, y0 + v1) if self.h else box(x0 + v0, y0 + u0, x0 + v1, y0 + u1)

    def uv(self, p): return (p[0] - self.r[0], p[1] - self.r[1]) if self.h else (p[1] - self.r[1], p[0] - self.r[0])


def outside(R, bx, side, d=.4):
    """네모의 한 변(0 = 왼쪽, 1 = 아래, 2 = 오른쪽, 3 = 위) 바로 바깥이 건물 밖인가."""
    x0, y0, x1, y1 = bx.bounds; p = [(x0 - d, (y0 + y1) / 2), ((x0 + x1) / 2, y0 - d), (x1 + d, (y0 + y1) / 2), ((x0 + x1) / 2, y1 + d)][side]; return not R.contains(Point(p))


def territory(R, Pin, bx, others):
    """R 자리표의 네모가 차지하는 실제 바닥: 건물 밖과 닿은 변은 외벽 안쪽 면까지 넓히고, 이웃과 닿은 변은 벽 두께의 절반을 물린다."""
    x0, y0, x1, y1 = bx.bounds; e = [3.6 if outside(R, bx, s) else 0 for s in range(4)]; g = box(x0 - e[0], y0 - e[1], x1 + e[2], y1 + e[3]).intersection(Pin).difference(others.buffer(T / 2, join_style=2))
    if isinstance(g, MultiPolygon): g = max(g.geoms, key=lambda q: q.area)
    return g if isinstance(g, Polygon) and g.area > 1.5 else None


def along(sp, a, w, v_line, lv):
    """날개의 한 긴 변(v = v_line)에 놓인 외벽의 칸 경계와 창 구간을 u로 옮긴다. 반환: (칸 경계들, [(u0, u1)] 창 구간)."""
    bays, wins = [], []
    for e in sp["edges"] + [e for e in sp["inner"] if e["level"] == lv]:
        p0, p1 = (w.uv(rot(e["F"].p(x, 0, 0)[:2], a)) for x in (0, e["L"]))
        if abs(p1[0] - p0[0]) < .9 * e["L"] or abs((p0[1] + p1[1]) / 2 - v_line) > 1.6 or max(p0[0], p1[0]) < 0 or min(p0[0], p1[0]) > w.L: continue
        f = lambda x: p0[0] + (p1[0] - p0[0]) * x / e["L"]; bays += [f(x) for x in e["bays"]] + [p0[0], p1[0]]; wins += [tuple(sorted((f(h[0]), f(h[1])))) for h in e["holes"][lv]]
    return sorted(bays), sorted(wins)


def clear(u, wins, lo, hi):
    """벽이 창을 가르지 않게 자리를 옮긴다."""
    for a, b in wins:
        if a - .2 < u < b + .2: u = b + .25 if b + .25 < hi - 1.5 else a - .25
    return min(max(u, lo), hi)


def partition(u0, u1, bays, wins, want):
    """[u0, u1]을 방으로 나눈다. want()가 (종류, 가장 좁은 폭, 가장 넓은 폭)을 준다. 칸 경계가 범위 안에 있으면 거기서, 없으면 창을 피해 자른다."""
    out = []; u = u0
    while u1 - u > 2.4:
        kind, lo, hi = want(); cs = [c for c in bays if u + lo - .3 <= c <= u + hi]; c = cs[0] if cs else clear(u + lo, wins, u + 2., u1)
        if u1 - c < 2.4: c = u1
        out.append([kind, u, c]); u = c
    if out: out[-1][2] = u1
    elif u1 - u0 > 1.2: out.append([want()[0], u0, u1])
    return out


def layout(sp, P, inner, primary):
    """조각 하나(대개 건물 전체)를 날개로 나눠 층마다 방을 놓는다. inner = 이 조각의 바닥(외벽 안쪽 면까지), primary = 정문과 승강기를 두는 조각.
    반환: (층마다의 방 [dict(kind, poly(로컬 좌표의 다각형), core, tall)], 정문 (변 번호, 벽을 따른 자리) 또는 None, 날개 요약). 네모로 바로잡지 못하면 None."""
    s = sp["s"]; kind = sp["kind"]; ring = np.array(P.exterior.coords[:-1]); v = np.roll(ring, -1, 0) - ring; k = int(np.argmax(np.hypot(*v.T))); a = math.atan2(v[k][1], v[k][0])
    Pin = Polygon(rot(np.array(inner.exterior.coords[:-1]), a)); n = len(sp["levels"]); R = rectify(P, a); multi = n > 1; dorm = kind == "dorm"
    if R is None or R.area < 30: return None
    W = wings(R); thin = [box(*r) for r in W[1:] if min(r[2] - r[0], r[3] - r[1]) < 3.2]; W = [r for r in W[:1]] + [r for r in W[1:] if min(r[2] - r[0], r[3] - r[1]) >= 3.2]; hall = None
    if thin: R = R.difference(shapely.unary_union(thin).buffer(.01))      # 폭 3m 남짓의 자투리에는 방을 두지 않는다. 이웃 방이 외벽까지 넓어져 차지한다
    if kind in BIG and min(W[0][2] - W[0][0], W[0][3] - W[0][1]) >= 12 and max(W[0][2] - W[0][0], W[0][3] - W[0][1]) >= 20:      # 큰 방 옆에 계단과 사무실이 드는 띠를 뗀다
        x0, y0, x1, y1 = W[0]; W = [(x0 + 7, y0, x1, y1), (x0, y0, x0 + 7, y1)] + W[1:] if x1 - x0 >= y1 - y0 else [(x0, y0 + 7, x1, y1), (x0, y0, x1, y0 + 7)] + W[1:]; hall = 0
    W = [Wing(k, r) for k, r in enumerate(W)]; main = W[1] if hall is not None else W[0]; small = P.area < 150
    lobby = Point(*rot(np.array(s["hall_at"], float), a)) if s.get("hall_at") and primary else None
    # 날개마다 복도와 방 띠. 띠: u0~u1, v0~v1, vo = 창이 난 쪽의 v(없으면 None), core = 계단·화장실을 두는 띠
    for w in W:
        band = lambda v0, v1, vo, core=False, u0=0., u1=None: dict(u0=u0, u1=w.L if u1 is None else u1, v0=v0, v1=v1, vo=vo, core=core); cw = 2.0 if dorm else 2.4
        if lobby is not None and w.box.contains(lobby): w.mode = "hall"; w.bands = []; w.corr = w.b(0, w.L, 0, w.W)      # 정문이 난 이음 동: 통째로 현관 홀
        elif w.k == hall: w.mode = "big"; w.bands = []
        elif small or w.W < 6. or w.L < 9: w.mode = "cells"; w.bands = [band(0, w.W, 0, w is main)]
        elif w.W >= 22 and w.L >= 30 and w.W - 2 * (d := 5.6 if dorm else 8.) - 2 * cw >= 3.:
            w.mode = "ring"; w.corr = w.b(d, w.L - d, d, w.W - d).difference(w.b(d + cw, w.L - d - cw, d + cw, w.W - d - cw))
            w.bands = [band(d + cw, w.W - d - cw, None, True, d + cw, w.L - d - cw), band(0, d, 0), band(w.W - d, w.W, w.W), band(d, w.W - d, None, False, 0, d), band(d, w.W - d, None, False, w.L - d, w.L)]
        elif w.W >= 10.5:
            cw = 3.0 if w.W >= 19 else cw; c = w.W / 2; w.mode = "double"; w.corr = w.b(0, w.L, c - cw / 2, c + cw / 2); w.bands = [band(0, c - cw / 2, 0, True), band(c + cw / 2, w.W, w.W)]
        else:
            cw = min(cw, 2.0); out0, out1 = (outside(R, w.box, sd) for sd in ((1, 3) if w.h else (0, 2)))      # 복도는 다른 날개와 닿은 쪽에, 둘 다 밖이면 v가 큰 쪽에
            w.mode = "single"; hi = not (out1 and not out0); w.corr = w.b(0, w.L, w.W - cw, w.W) if hi else w.b(0, w.L, 0, cw); w.bands = [band(0, w.W - cw, 0, True)] if hi else [band(cw, w.W, w.W, True)]
    # 복도의 끝이 다른 날개에 닿으면 그 날개의 복도까지 뻗는다
    for w in W:
        if w.corr is None or w.mode == "ring": continue
        x0, y0, x1, y1 = w.corr.bounds
        for sgn in (-1, 1):
            far = box(x1 if sgn > 0 else x0 - 16, y0, x1 + 16 if sgn > 0 else x0, y1) if w.h else box(x0, y1 if sgn > 0 else y0 - 16, x1, y1 + 16 if sgn > 0 else y0)
            hit = [h for o in W if o is not w and o.corr is not None and (h := far.intersection(o.corr)).area > .2]
            if not hit: continue
            hit = [q for h in hit for q in (h.geoms if hasattr(h, "geoms") else [h]) if q.area > .2]; ext = box(*shapely.unary_union([w.corr, min(hit, key=lambda h: h.distance(w.corr))]).bounds)
            if R.buffer(.05).contains(ext): w.corr = ext
    strips = [w.corr for w in W if w.corr is not None]; C = shapely.unary_union(strips) if strips else Polygon()
    # 출입구: 가장 큰 날개(큰 방이 있으면 그 옆 띠)의 긴 변 가운데, 건물 밖과 닿은 쪽
    ent = None
    for v_line, sd in ((0, 1 if main.h else 0), (main.W, 3 if main.h else 2)) if primary and lobby is None else ():
        free = outside(R, main.box, sd)
        for e in sp["edges"]:
            if not free and e["i"] != s.get("door"): continue      # 변의 가운데가 다른 날개에 가려도, 적어 둔 정문의 벽은 밖과 닿아 있다
            p0, p1 = (main.uv(rot(e["F"].p(x, 0, 0)[:2], a)) for x in (0, e["L"]))
            if abs(p1[0] - p0[0]) < .9 * e["L"] or abs((p0[1] + p1[1]) / 2 - v_line) > 1.6 or e["L"] < 4: continue
            u = min(max(p0[0] + (p1[0] - p0[0]) * s["door_at"] if e["i"] == s.get("door") and s.get("door_at") is not None else main.L / 2, min(p0[0], p1[0]) + 2), max(p0[0], p1[0]) - 2); x = (u - p0[0]) / (p1[0] - p0[0]) * e["L"]
            if ent is None or (e["i"] == s.get("door"), e["L"]) > (ent[0] == s.get("door"), ent[3]): ent = (e["i"], x, v_line, e["L"], u)
    if ent is None and primary and sp["door"]: ent = (*sp["door"], None, 0, 0)
    # 벽 없이 트인 자리(필로티)를 R 자리표의 네모로. 건물 밖과 닿은 변은 조금 넓혀 바로잡은 외곽선과의 틈을 없앤다
    opened = {}
    for lv, g in sp["open"].items():
        bs = []
        rects = [r for q in getattr(g, "geoms", [g]) for q in [Polygon(rot(np.array(q.exterior.coords[:-1]), a))] for r in ([q.bounds] if q.area > .9 * box(*q.bounds).area else [r for r in wings(rectify(q.simplify(.05), 0.) or box(*q.bounds)) if min(r[2] - r[0], r[3] - r[1]) > .6])]      # ㄱ자로 트인 자리는 네모 여럿으로 나눈다
        for r in rects: bx = box(*r); e = [1. if outside(R, bx, sd) else 0. for sd in range(4)]; x0, y0, x1, y1 = bx.bounds; bs.append(box(x0 - e[0], y0 - e[1], x1 + e[2], y1 + e[3]))
        opened[lv] = shapely.unary_union(bs)
    # 모든 층에 같은 자리에 두는 것: 계단, 승강기, 화장실. 띠의 앞머리와 끝에서 자리를 뗀다. 어느 층에서든 트인 자리에는 두지 않는다
    fixed = {}; square = lambda q: isinstance(q, Polygon) and not q.is_empty and q.area > .97 * box(*q.bounds).area
    for w in W:
        more = next((c for c in s.get("more_cores") or [] if w.box.contains(Point(*rot(np.array(c["in"], float), a)))), None)
        if more:      # 떨어져 선 동의 계단: 그 날개(in = 그 안의 한 점)에 벽 자리표로 적은 자리
            e = next(e for e in sp["edges"] if e["i"] == more["edge"]); w.bands[0]["core"] = True; fixed[w.k] = (sorted([[kd, *sorted(w.uv(rot(e["F"].p(x, 0, 0)[:2], a))[0] for x in xs)] for kd, *xs in more["at"]], key=lambda c: c[1]), []); continue
        bd = next((b for b in w.bands if b["core"]), None); taken = lambda b: max((o.intersection(q := w.b(b["u0"], b["u1"], b["v0"], b["v1"])).area / q.area for o in opened.values()), default=0.)
        if bd is not None and opened and taken(bd) > .5 and (alt := min(w.bands, key=taken)) is not bd and taken(alt) < .5 and alt["vo"] is not None: bd["core"] = False; alt["core"] = True; bd = alt      # 고정된 칸의 띠가 트인 자리에 들면 복도 건너편 띠로 옮긴다
        if bd is None or w.mode == "cells" and not (multi and w is main): continue
        def room_for(areas):
            s0, s1 = bd["u0"], bd["u1"]
            for q in (o.intersection(w.b(s0, s1, bd["v0"], bd["v1"])) for g in areas for o in getattr(g, "geoms", [g])):
                if q.area > .5: ua, ub = sorted((w.uv(q.bounds[:2])[0], w.uv(q.bounds[2:])[0])); s0, s1 = (s0, ua) if ua - s0 > s1 - ub else (ub, s1)
            return s0, s1
        s0, s1 = room_for(opened.values())
        if s1 - s0 < 12 and sp["lows"]: s0, s1 = room_for([opened[lv] for lv in {lv for lv, _ in sp["pilotis"]}])      # 통째로 층수가 적은 날개: 계단은 그 지붕 밑까지만 오른다
        put = s.get("cores") if w is main else None      # 계단탑의 자리를 아는 건물: 벽 자리표로 적은 자리에 그대로 둔다
        if put:
            e = next(e for e in sp["edges"] if e["i"] == put["edge"]); v = w.uv(rot(e["F"].p(e["L"] / 2, 0, 0)[:2], a))[1]; near = min(w.bands, key=lambda b: abs((b["v0"] + b["v1"]) / 2 - v)); bd["core"] = False; near["core"] = True
            fixed[w.k] = (sorted([[kd, *sorted(w.uv(rot(e["F"].p(x, 0, 0)[:2], a))[0] for x in (x0, x1))] for kd, x0, x1 in put["at"]], key=lambda c: c[1]), []); continue
        # 계단은 네모난 칸에만 놓인다. 바로잡은 외곽선으로는 네모라도 실제 외벽에 비스듬히 잘리는 모서리면 창고를 두고 그 안쪽으로 물린다
        fit = lambda c0, c1: square(w.b(c0, c1, bd["v0"], bd["v1"]).intersection(Pin))
        _, wins = along(sp, a, w, bd["vo"], min(1, n - 1)) if bd["vo"] is not None else ([], []); head, tail = [], []; u = s0; first = primary and (w is main or w.mode == "ring")
        want = (["stair"] if multi else []) + ([] if w.mode == "cells" else (["elev"] if n >= 3 and first else []) + (["wc_m", "wc_f"] if first or w.L >= 38 else []))
        for kd in want:
            c = clear(u + dict(stair=3.2, elev=2.6, wc_m=3.6, wc_f=3.6)[kd], wins, u + 2.2, s1)
            if kd == "stair" and not fit(u, c) and s1 - c > 12: head.append(["storage", u, c]); u = c; c = clear(u + 3.2, wins, u + 2.2, s1)
            if s1 - c < (2.5 if w.mode == "cells" else 6): break
            head.append([kd, u, c]); u = c
        if multi and s1 - s0 >= 46:
            c = clear(s1 - 3.2, wins, u + 6, s1 - 2.2)
            if not fit(c, s1): tail.append(["storage", c, s1]); s1 = c; c = clear(s1 - 3.2, wins, u + 6, s1 - 2.2)
            tail.append(["stair", c, s1])
        fixed[w.k] = (head, tail)
        if w is main and ent and ent[2] is not None and bd["vo"] is not None and abs(bd["vo"] - ent[2]) < .1 and any(c[1] - 1.5 < ent[4] < c[2] + 1.5 for c in head + tail):      # 정문이 계단이나 화장실로 나지 않게 고정된 칸을 비켜 옮긴다
            e = next(e for e in sp["edges"] if e["i"] == ent[0]); p0, p1 = (w.uv(rot(e["F"].p(x, 0, 0)[:2], a))[0] for x in (0, e["L"])); lo = max(min(p0, p1) + 2, head[-1][2] if head else 0) + 1.6; hi = min(max(p0, p1) - 2, tail[0][1] if tail else w.L) - 1.6
            if lo < hi: v = min(max(ent[4], lo + 2), max(lo, hi)); ent = (ent[0], (v - p0) / (p1 - p0) * e["L"], ent[2], ent[3], v)
    levels = []; ground = GROUND.get(kind, []) if primary else []; R0, C0, Pin0 = R, C, Pin
    for lv in range(n):
        seq = PROGRAM.get(kind, PROGRAM["annex"]); turn = [0]; took = [0]; skip = int(rnd("plan", sp["id"], lv, round(P.area)) * 7) + lv * 3
        def want():
            if lv == 0 and took[0] < len(ground): took[0] += 1; return ground[took[0] - 1]      # 1층에 먼저 놓는 방은 창 없는 안쪽 방과 차례를 따로 센다
            turn[0] += 1; return seq[(turn[0] + skip) % len(seq)]
        inner = INNER.get(kind, INNER_ANY)
        def want_inner(): turn[0] += 1; return inner[(turn[0] + skip) % len(inner)]
        boxes = []; lob = []      # (종류, R 자리표의 네모, 고정 여부)
        R, C, Pin = (R0.difference(opened[lv]), C0.difference(opened[lv]), Pin0.difference(opened[lv].buffer(WALL_T, join_style=2))) if lv in opened else (R0, C0, Pin0)      # 트인 자리에는 방도 복도도 없다. 그 앞에는 외벽과 같은 두께의 벽이 선다
        for w in W:
            if w.mode == "big":
                if lv == 0: boxes.append((BIG[kind], w.box, False))
                continue
            for bd in w.bands:
                bays, wins = along(sp, a, w, bd["vo"], lv) if bd["vo"] is not None else ([], []); head, tail = fixed.get(w.k, ([], [])) if bd["core"] else ([], [])
                if len([b for b in bays if bd["u0"] < b < bd["u1"]]) < (bd["u1"] - bd["u0"]) / 9: bays = sorted(set(bays) | {bd["u0"] + s["bay"] * i for i in range(1, int((bd["u1"] - bd["u0"]) / s["bay"]))})
                band = w.b(bd["u0"], bd["u1"], bd["v0"], bd["v1"]).difference(C.buffer(.01)); pieces = [g for g in (band.geoms if isinstance(band, MultiPolygon) else [band]) if isinstance(g, Polygon) and g.area > 2.5]
                for g in pieces:
                    ua, ub = sorted((w.uv(g.bounds[:2])[0], w.uv(g.bounds[2:])[0])); made = sorted([c[:] for c in head + tail if c[1] >= ua - .05 and c[2] <= ub + .05], key=lambda c: c[1]); gaps = []; x = ua
                    for c in made + [["", ub, ub]]:      # 고정된 칸 사이의 빈 구간마다 방을 채운다
                        if c[1] - x > .05: gaps.append((x, c[1]))
                        x = c[2]
                    for lo, hi in gaps:
                        if lv == 0 and w is main and w.corr is not None and ent and ent[2] is not None and bd["vo"] is not None and abs(bd["vo"] - ent[2]) < .1 and lo < ent[4] < hi:      # 로비: 출입구 뒤의 칸
                            l0 = max(lo, clear(ent[4] - 3.6, wins, lo, hi)); l1 = min(hi, clear(ent[4] + 3.6, wins, lo, hi)); made += partition(lo, l0, bays, wins, want) + [["lobby", l0, l1]] + partition(l1, hi, bays, wins, want)
                        else: made += partition(lo, hi, bays, wins, want if bd["vo"] is not None else want_inner)
                    for kd, c0, c1 in made:
                        q = w.b(c0, c1, bd["v0"], bd["v1"]).intersection(g)
                        if isinstance(q, Polygon) and q.area > 1.5: (lob if kd == "lobby" else boxes).append((kd, box(*q.bounds) if square(q) else q, kd in CORE))
        Cl = shapely.unary_union([C] + [b for _, b, _ in lob]); rooms = []      # 로비는 복도에 합친다
        rest = R.difference(shapely.unary_union([b for _, b, _ in boxes] + [Cl] + ([W[hall].box] if hall is not None else [])).buffer(.02))
        for g in (rest.geoms if isinstance(rest, MultiPolygon) else [rest]):      # 어느 날개에도 들지 못한 자투리는 창고로
            if isinstance(g, Polygon) and g.area > 3: boxes.append(("storage", g, False))
        full = shapely.unary_union([b for _, b, _ in boxes] + [Cl])
        for kd, b, core in boxes:
            g = territory(R, Pin, b, full.difference(b.buffer(.01))) if b.area > .97 * box(*b.bounds).area else b.buffer(-T / 2).intersection(Pin)
            if isinstance(g, MultiPolygon): g = max(g.geoms, key=lambda q: q.area)
            if g is not None and isinstance(g, Polygon) and g.area > 1.5: rooms.append(dict(kind=kd, poly=g, core=core, tall=kd in BIG.values() and n > 1))
        if not Cl.is_empty:      # 복도는 네모 조각으로 나눈다. 조각이 볼록해야 바닥을 네모 한 장으로 깔고 빛을 빨리 굽는다. 조각 사이는 벽 없이 트여 있다
            grow = lambda q: box(*[q.bounds[i] + (-3.6, -3.6, 3.6, 3.6)[i] * outside(R, q, i) for i in range(4)]); taken = shapely.unary_union([b for _, b, _ in boxes] + ([W[hall].box] if hall is not None and lv else [])).buffer(T / 2, join_style=2)
            pieces = [box(*r) for c in (Cl.geoms if isinstance(Cl, MultiPolygon) else [Cl]) for r in wings(c) if (r[2] - r[0]) * (r[3] - r[1]) > .3]
            for i, q in enumerate(pieces):
                g = grow(q).intersection(Pin).difference(taken).difference(shapely.unary_union(pieces[:i] + pieces[i + 1:])) if len(pieces) > 1 else grow(q).intersection(Pin).difference(taken)
                for c in (g.geoms if isinstance(g, MultiPolygon) else [g]):
                    if isinstance(c, Polygon) and c.area > 1.: rooms.append(dict(kind="corridor", poly=c, core=False, tall=False))
        for i, r in enumerate(rooms):      # 넓힌 자리가 겹치면 먼저 놓인 방이 갖는다
            for o in rooms[:i]:
                if r["kind"] != "corridor" and o["kind"] != "corridor" and r["poly"].intersects(o["poly"]) and r["poly"].intersection(o["poly"]).area > .02:
                    g = r["poly"].difference(o["poly"].buffer(T, join_style=2)); r["poly"] = max(g.geoms, key=lambda q: q.area) if isinstance(g, MultiPolygon) else g
        levels.append([dict(kind=r["kind"], poly=unrot(r["poly"], a), core=r["core"], tall=r["tall"]) for r in rooms if isinstance(r["poly"], Polygon) and r["poly"].area > 1.5])
    return levels, ent[:2] if ent else None, [dict(mode=w.mode, L=round(w.L, 1), W=round(w.W, 1)) for w in W]


def single(sp, inner, primary, alone):
    """네모로 바로잡을 수 없는 조각(둥글거나 비스듬한 것): 층마다 방 하나. 체육관과 강당은 위층까지 뚫린 방 하나다.
    건물이 이 조각 하나뿐이고 여러 층이면 가장 긴 벽에 계단을 붙인다(다른 조각이 있으면 계단은 그쪽에 있다)."""
    n = len(sp["levels"]); tall = sp["kind"] in BIG and n > 1; kind = BIG.get(sp["kind"]) or dict(annex="workshop", library="reading", student="lounge", dorm="lounge").get(sp["kind"], "office"); stair = None
    if alone and n > 1 and not tall:
        high = inner.difference(shapely.unary_union([g for _, g in sp["lows"]])) if sp["lows"] else inner      # 낮은 동에 계단을 두면 그 지붕 밑에서 끝나 위층에 오르지 못한다
        for e in sorted(sp["edges"], key=lambda e: -e["L"]):
            F = e["F"]; first = min(2.5, e["L"] / 4)
            for u in (first, *np.arange(first + .5, e["L"] - 3.5, .5)):
                q = Polygon([F.p(u, -WALL_T, 0)[:2], F.p(u + 3.2, -WALL_T, 0)[:2], F.p(u + 3.2, -WALL_T - 6.2, 0)[:2], F.p(u, -WALL_T - 6.2, 0)[:2]]).intersection(high)
                if not high.contains(Point(F.p(u + 1.6, -WALL_T - 7.2, 0)[:2])): continue      # 계단은 짧은 변으로 드나든다. 그 앞에 방이 있어야 한다
                if isinstance(q, Polygon) and q.area > max(14, 0 if stair is None else stair.area): stair = q      # 비스듬한 벽에 잘린 자리는 계단의 두 줄이 들어가지 않는다
                if stair is not None and stair.area > 19.83: break
            if stair is not None and stair.area > 19.83: break
    room = inner if stair is None else inner.difference(stair.buffer(T, join_style=2)); room = max(room.geoms, key=lambda q: q.area) if isinstance(room, MultiPolygon) else room
    def at(lv):      # 낮은 동의 지붕 위에는 방이 없다
        low = [g for k, g in sp["lows"] if k <= lv]; rest = inner if stair is None else inner.difference(stair.buffer(T, join_style=2)); g = rest.difference(shapely.unary_union(low).buffer(WALL_T, join_style=2)) if low else room
        return max(getattr(g, "geoms", [g]), key=lambda q: q.area)
    return [([dict(kind=kind, poly=g, core=False, tall=tall)] if (g := at(lv)).area > 4 else []) + ([dict(kind="stair", poly=stair, core=True, tall=False)] if stair is not None else []) for lv in range(1 if tall else n)]


def trim(sp, levels):
    """방 하나짜리 조각의 방에서 그 층의 트인 자리(필로티, 낮은 동의 지붕 위)를 뺀다."""
    out = []
    for lv, rooms in enumerate(levels):
        if lv in sp["open"]:
            g = sp["open"][lv].buffer(WALL_T, join_style=2); rooms = [dict(r, poly=max(getattr(q, "geoms", [q]), key=lambda v: v.area)) for r in rooms for q in [r["poly"].difference(g)] if not q.is_empty and q.area > 6]
        out.append(rooms)
    return out


def split_bends(P, right=False):
    """직각이 아닌 각도로 꺾인 외곽선을 꺾인 자리(오목 꼭짓점)에서 자른다. 굽은 건물도 조각마다 따로 바로잡으면 날개로 나눌 수 있다.
    right면 직각으로 꺾인 자리에서도 자른다(비스듬한 덩어리와 반듯한 덩어리가 붙은 건물)."""
    pts = np.array(P.simplify(.6).exterior.coords[:-1]); n = len(pts); parts = [P]
    for i in range(n):
        u, v = pts[i] - pts[i - 1], pts[(i + 1) % n] - pts[i]; u, v = u / np.hypot(*u), v / np.hypot(*v); turn = math.degrees(math.atan2(u[0] * v[1] - u[1] * v[0], u @ v))
        if turn > -9 or turn < -75 and not right: continue      # 반시계 고리에서 오른쪽으로 꺾인 곳이 오목하다. 직각에 가까운 것은 날개 나누기가 맡는다
        d = np.array([-u[1], u[0]]) + np.array([-v[1], v[0]]); d = d / np.hypot(*d); k = next((j for j, q in enumerate(parts) if q.contains(Point(pts[i] + d * .4))), None)
        if k is None: continue
        hits = LineString([pts[i] + d * .3, pts[i] + d * 300]).intersection(parts[k].boundary); hs = [h for h in (hits.geoms if hasattr(hits, "geoms") else [hits]) if h.geom_type == "Point"]
        if not hs: continue
        h = min(hs, key=lambda h: h.distance(Point(pts[i]))); cut = shapely.ops.split(parts[k], LineString([pts[i] - d * .05, np.array(h.coords[0]) + d * .05])); got = [q for q in cut.geoms if isinstance(q, Polygon) and q.area > 12]
        if len(got) >= 2: parts[k:k + 1] = got
    return sorted(parts, key=lambda q: -q.area)


def round_cuts(sp):
    """둥글린 모서리(generic.corner)마다 (꼭짓점, 두 벽에서 둥글기가 시작하는 점)."""
    out = []
    for c in sp["s"].get("round_at") or []:
        j = next(i for i, e in enumerate(sp["edges"]) if e["i"] == c["edge"]); a, b = sp["edges"][j - 1], sp["edges"][j]; k = c["r"] * math.tan(math.acos(max(-1., min(1., float(a["F"].X @ b["F"].X)))) / 2); out.append((b["a"], b["a"] - a["F"].X[:2] * k, b["a"] + b["F"].X[:2] * k))
    return out


def make_plan(sp):
    """명세 하나의 모든 층 평면. 반환: dict(mode, angle, levels=[dict(rooms, doors)], entrance, stats, wings).
    rooms: dict(id, kind, poly(로컬 좌표의 고리), core, tall) — 복도와 로비도 방이다. tall = 위층까지 뚫린 큰 방. doors: dict(a, b, p, d, w) — b가 -1이면 건물 밖."""
    P = sp["poly"]; n = len(sp["levels"]); e0 = max(sp["edges"], key=lambda e: e["L"]); a = math.atan2(e0["F"].X[1], e0["F"].X[0]); inner = P.buffer(-WALL_T, join_style=2); stats = dict(rooms=0, repaired=0, lost=0, lost_rooms=[])
    if not isinstance(inner, Polygon) or inner.is_empty: return dict(mode="none", angle=a, levels=[], entrance=sp["door"], stats=stats, wings=[])
    for p, q, v in round_cuts(sp): inner = inner.difference(Polygon([p, q, v]).buffer(WALL_T, join_style=2))      # 둥글린 모서리에서는 방의 모서리도 비스듬히 자른다. 그대로 두면 방이 둥근 벽 밖으로 비어져 나온다
    # 통째로 날개로 나눌 수 있으면 그대로, 안 되면 꺾인 자리에서(그래도 하나면 직각으로 꺾인 자리에서도) 잘라 조각마다 나눈다
    given = [q for q in shapely.ops.split(P, LineString(sp["s"]["cut"])).geoms if q.area > 12] if sp["s"].get("cut") else []      # 조각을 나누는 선을 대조표에 적은 건물
    whole = None if given else layout(sp, P, inner, True); parts = [P] if whole else split_bends(P); parts = split_bends(P, True) if not whole and len(parts) == 1 else parts; parts = sorted(given, key=lambda q: -q.area) or parts; per = []; ent = None; summary = []; modes = set(); lone = []
    for i, part in enumerate(parts):
        pin = part.intersection(inner)
        if len(parts) > 1: pin = pin.difference(shapely.unary_union(parts[:i] + parts[i + 1:]).buffer(T / 2, join_style=2))      # 조각 사이에는 벽 하나가 선다
        pin = max(pin.geoms, key=lambda q: q.area) if isinstance(pin, MultiPolygon) else pin
        if not isinstance(pin, Polygon) or pin.area < 4: continue
        got = whole or (None if sp["kind"] in BIG else layout(sp, part, pin, i == 0))      # 강당과 체육관의 조각은 방으로 나누지 않는다
        if got is None: per.append(trim(sp, single(sp, pin, i == 0, len(parts) == 1))); modes.add("single"); ent = sp["door"] if i == 0 else ent; lone.append((len(per) - 1, pin, i == 0))
        else: per.append(got[0]); ent = got[1] if i == 0 else ent; summary += got[2]; modes.add("wings")
    if n > 1 and lone and len(per[lone[0][0]]) > 1 and not any(r["kind"] == "stair" for q in per for r in q[0]):      # 어느 조각에도 계단이 없으면 방 하나짜리 조각에 붙인다
        j, pin, first = lone[0]; per[j] = single(sp, pin, first, True)
    want = next((e for e in sp["edges"] if e["i"] == sp["s"].get("door") and sp["s"].get("door_at") is not None), None)
    if want and (not ent or ent[0] != want["i"]): ent = (want["i"], want["L"] * sp["s"]["door_at"])      # 사진에서 본 정문의 벽에 복도가 닿지 않으면 그 벽 뒤의 방이 로비 노릇을 한다. 실제 문은 다른 데 있고 보이는 문은 그림뿐인 것보다 낫다
    levels = []
    for lv in range(n):
        rooms = [dict(r, id=0) for q in per if lv < len(q) for r in q[lv] if r["core"] or r["poly"].area > 2.5]
        if not rooms: continue
        if lv == 0 and sp["s"].get("hall"):      # 차 대는 지붕 밑의 정문: 트인 자리에 닿은 현관 홀(대조표에 적은 다각형)을 방들에서 떼어 낸다. 문은 아래의 "트인 자리로 난 뒷문"이 낸다
            g = Polygon(sp["s"]["hall"]).intersection(inner).difference(sp["open"][0].buffer(WALL_T, join_style=2) if 0 in sp["open"] else Polygon()).difference(shapely.unary_union([r["poly"].buffer(.01) for r in rooms if r["kind"] == "corridor" or r["core"]])); g = max(getattr(g, "geoms", [g]), key=lambda q: q.area); ent = ent if sp["s"].get("door") is not None else None
            cut = [(r, r["poly"].difference(g.buffer(T, join_style=2))) for r in rooms if r["kind"] != "corridor" and not r["core"]]; rooms = [r for r in rooms if r["kind"] == "corridor" or r["core"]] + [dict(r, poly=max(getattr(q, "geoms", [q]), key=lambda v: v.area)) for r, q in cut if not q.is_empty and q.area > 4] + [dict(kind="corridor", poly=box(*g.bounds) if g.area > .999 * box(*g.bounds).area else g.simplify(.02), core=False, tall=False, id=0)]
        if given:      # 비스듬한 조각과 네모난 날개 사이에 남은 쐐기꼴 자리도 방이다
            rest = inner.difference(shapely.unary_union([r["poly"].buffer(T, join_style=2) for r in rooms] + ([sp["open"][lv].buffer(WALL_T, join_style=2)] if lv in sp["open"] else []))).buffer(-.6, join_style=2).buffer(.6, join_style=2)
            rooms += [dict(kind="lounge", poly=q.simplify(.05), core=False, tall=False, id=0) for q in getattr(rest, "geoms", [rest]) if isinstance(q, Polygon) and q.area > 10]
        for i, r in enumerate(rooms): r["id"] = i
        doors = connect(rooms, lv, stats)
        if lv == 0 and ent:      # 정문: 로비(복도)에서, 복도가 없으면 그 벽 뒤의 방에서 밖으로
            e = next(e for e in sp["edges"] if e["i"] == ent[0]); p = e["F"].p(ent[1], 0, 0)[:2]; cs = [r for r in rooms if r["kind"] == "corridor" and r["poly"].distance(Point(p)) < 1.]; host = min(cs or rooms, key=lambda r: r["poly"].distance(Point(p)))
            doors.append(dict(a=host["id"], b=-1, p=p, d=e["F"].X[:2], w=2.4 if host["kind"] == "corridor" else 1.8 if want or host["poly"].area > 120 else 1.0, edge=ent[0], x=ent[1]))
        for e in sp["inner"]:      # 트인 자리로 난 뒷문: 복도가 그 벽에 닿는 곳
            for r in rooms:
                if not e["piloti"] or e["level"] != lv or r["kind"] != "corridor": continue
                if lv and (lv - 1) in sp["open"] and sp["open"][lv - 1].contains(Point(e["F"].p(e["L"] / 2, .6, 0)[:2])): continue      # 그 아래층도 트여 디딜 바닥이 없다
                xs = [float((np.array(q) - e["a"]) @ e["F"].X[:2]) for q in r["poly"].exterior.coords[:-1] if abs((np.array(q) - e["a"]) @ e["F"].Y[:2] + WALL_T) < .3]
                if len(xs) < 2 or max(xs) - min(xs) < 1.6: continue
                lo, hi = min(xs), max(xs); w = min(2., hi - lo - .3); body = P.difference(sp["open"].get(lv, Polygon())); free = lambda x: not any(Point(c["p"][:2]).distance(LineString([e["F"].p(x, .1, 0)[:2], e["F"].p(x, 2.6, 0)[:2]])) < c["r"] + .5 for c in sp["columns"]) and LineString([e["F"].p(x, .25, 0)[:2], e["F"].p(x, 2., 0)[:2]]).buffer(.5, cap_style=2).intersection(body).area < .02
                x = next((v for v in sorted(np.arange(lo + w / 2 + .15, hi - w / 2 - .1, .2), key=lambda v: abs(v - (lo + hi) / 2)) if free(v)), None)      # 기둥이나 꺾인 벽이 문 앞을 막는 자리는 비켜 간다
                if x is None: continue
                e["door"] = (x, w); e["holes"][lv] = [h for h in e["holes"][lv] if h[1] < x - w / 2 - .1 or h[0] > x + w / 2 + .1]; doors.append(dict(a=r["id"], b=-1, p=e["F"].p(x, 0, 0)[:2], d=e["F"].X[:2], w=w, edge=e["i"], x=x)); break
        stats["rooms"] += len(rooms)
        levels.append(dict(rooms=[dict(id=r["id"], kind=r["kind"], core=r["core"], tall=r["tall"], poly=ring_of(r["poly"])) for r in rooms], doors=[dict(d, p=[round(float(v), 3) for v in d["p"]], d=[round(float(v), 4) for v in d["d"]]) for d in doors]))
    if not sp["s"].get("cores") and sp["s"].get("glaze", True): glaze_stairs(sp, levels)      # glaze = false: 창의 자리를 사진에서 잰 건물이라 계단실의 창을 바꾸지 않는다
    return dict(mode="parts" if len(parts) > 1 else "wings" if "wings" in modes else "single", angle=a, levels=levels, entrance=tuple(ent[:2]) if ent else None, stats=stats, wings=summary)


def glaze_stairs(sp, levels):
    """밖과 닿은 계단실의 외벽을 층마다 큰 유리로 바꾼다. 우리나라 학교 건물의 계단실은 흔히 세로로 긴 유리 띠다(공학1관도 그렇다).
    명세의 창 구멍을 고치므로 외부와 실내가 함께 바뀐다."""
    if not levels: return
    for r in levels[0]["rooms"]:
        if r["kind"] != "stair": continue
        ring = np.array(r["poly"])
        for e in sp["edges"]:
            q = ring - e["a"]; near = np.abs(q @ e["F"].Y[:2] + WALL_T) < .25
            if near.sum() < 2: continue
            xs = (q @ e["F"].X[:2])[near]; x0, x1 = xs.min() + .25, xs.max() - .25
            if x1 - x0 < 1.2 or (e["s"].get("level") or {}).get("kind") == "blank": continue      # 창 없는 끝 벽이라고 적은 곳은 그대로 막아 둔다
            e.setdefault("stair", []).append((x0, x1))
            roof = min((n for a, b, n in e["low"] if a < x1 and b > x0), default=len(sp["levels"]))      # 층수가 적은 동이면 그 지붕 밑까지만 뚫는다. 그 위는 벽이 없는 하늘이다
            for lv, L in enumerate(sp["levels"][:roof]):
                if L["kind"] not in ("open", "blank"): e["holes"][lv] = [h for h in e["holes"][lv] if h[1] < x0 - .1 or h[0] > x1 + .1] + [(x0, x1, L["z"] + (1. if lv == 0 else .25), L["z"] + L["h"] - .5)]


def ring_of(g):
    """다각형의 바깥 고리(반시계). 다듬다가 꼬인 것은 풀어서 가장 큰 조각을 쓴다."""
    g = g.simplify(.02)
    if not g.is_valid: g = g.buffer(0)
    if isinstance(g, MultiPolygon): g = max(g.geoms, key=lambda q: q.area)
    return [[round(float(x), 3), round(float(y), 3)] for x, y in shapely.geometry.polygon.orient(g).exterior.coords[:-1]]


def shared(pa, pb):
    """두 방이 벽 하나를 사이에 두고 맞닿은 곧은 구간 가운데 가장 긴 것(가운데 선). 없으면 None."""
    g = pa.buffer(T * .75, join_style=2).intersection(pb.buffer(T * .75, join_style=2))
    if g.is_empty or g.area < .06: return None
    if isinstance(g, MultiPolygon): g = max(g.geoms, key=lambda q: q.area)
    r = g.minimum_rotated_rectangle
    if not isinstance(r, Polygon): return None
    c = np.array(r.exterior.coords[:4]); e0, e1 = c[1] - c[0], c[2] - c[1]; l0, l1 = np.hypot(*e0), np.hypot(*e1)
    return LineString([(c[0] + c[3]) / 2, (c[1] + c[2]) / 2]) if l0 >= l1 else LineString([(c[0] + c[1]) / 2, (c[2] + c[3]) / 2])


def connect(rooms, lv, stats):
    """방마다 복도로 난 문을 내고, 그래도 닿지 않는 방과 복도 조각은 닿는 이웃으로 문을 낸다. 끝내 닿지 못한 방의 수를 stats에 적는다."""
    doors = []; corr = [r for r in rooms if r["kind"] == "corridor"]
    for i, r in enumerate(corr):      # 복도 조각이 맞닿은 자리는 벽 없이 트여 있다
        for o in corr[:i]:
            g = r["poly"].boundary.intersection(o["poly"].boundary)
            for ln in (g.geoms if hasattr(g, "geoms") else [g]):
                if ln.geom_type == "LineString" and ln.length > .6:
                    c = np.array(ln.coords); v = c[-1] - c[0]; doors.append(dict(a=r["id"], b=o["id"], p=(c[0] + c[-1]) / 2, d=v / np.hypot(*v), w=float(np.hypot(*v)), open=True))
            if (g.is_empty or g.length < .6) and (sg := shared(r["poly"], o["poly"])) is not None and sg.length > 1.2:      # 꺾인 건물의 조각 사이: 벽 두께만큼 떨어진 복도 끝을 튼다
                c = np.array(sg.coords); v = c[1] - c[0]; doors.append(dict(a=r["id"], b=o["id"], p=(c[0] + c[1]) / 2, d=v / np.hypot(*v), w=float(np.hypot(*v)) - .1, open=True, gap=True))
    def door(r, o, seg, two=False):
        L = seg.length; w = 1.8 if r["kind"] in ("auditorium", "court", "cafeteria", "reading") and L >= 2.1 else 1.0 if L >= 1.5 else .85
        if L < w + .3: return False
        ts = [min(1.1 + w / 2, L / 2)] + ([L - 1.1 - w / 2] if two and L > 7 else []); v = np.array(seg.coords[1]) - np.array(seg.coords[0]); v = v / np.hypot(*v)
        for t in ts: doors.append(dict(a=r["id"], b=o["id"], p=np.array(seg.coords[0]) + v * t, d=v, w=w))
        return True
    for r in rooms:
        if r["kind"] == "corridor": continue
        segs = [(c, sg) for c in corr if (sg := shared(r["poly"], c["poly"])) is not None and sg.length > 1.1]
        if r["kind"] == "stair": segs = stair_sides(r["poly"], corr) or segs
        if segs: c, sg = max(segs, key=lambda q: q[1].length); door(r, c, sg, two=r["kind"] in ("lecture", "lab", "reading", "cafeteria", "auditorium", "court", "fitness"))
    if not rooms: return doors
    seed = max(corr or rooms, key=lambda r: r["poly"].area)["id"]
    seeds = [seed]

    def reached():
        seen = set(seeds); todo = list(seeds)
        while todo:
            i = todo.pop()
            for d in doors:
                for x, y in ((d["a"], d["b"]), (d["b"], d["a"])):
                    if x == i and y >= 0 and y not in seen: seen.add(y); todo.append(y)
        return seen
    reach = reached(); changed = True
    while changed:      # 닿지 않는 방과 복도 조각: 이미 닿은 이웃으로 문을 낸다(복도가 먼저)
        changed = False
        for r in rooms:
            if r["id"] in reach: continue
            near = [(o, sg) for o in rooms if o["id"] in reach and (sg := shared(r["poly"], o["poly"])) is not None and sg.length > 1.2]
            if r["kind"] == "stair": near = stair_sides(r["poly"], [o for o in rooms if o["id"] in reach]) or near
            if near:
                o, sg = max(near, key=lambda q: (q[0]["kind"] == "corridor", q[1].length))
                if door(r, o, sg): stats["repaired"] += 1; reach = reached(); changed = True
        if not changed and (isle := next((r["id"] for r in rooms if r["kind"] == "stair" and r["id"] not in reach), None)) is not None: seeds.append(isle); reach = reached(); changed = True      # 낮은 동이 갈라놓은 윗층의 덩어리: 아래에서 올라온 계단에서부터 다시 잇는다
    lost = [r for r in rooms if r["id"] not in reach]; stats["lost"] += len(lost); stats["lost_rooms"] += [(lv, r["kind"], round(r["poly"].area)) for r in lost]
    return doors


def stair_sides(poly, pool):
    """계단실이 이웃(pool)과 맞닿은 변 가운데 짧은 쪽의 것들: [(이웃, 벽 가운데 선)]. 계단실의 문은 짧은 변에 낸다. 긴 변에 내면 계단을 놓을 길이가 나오지 않는다."""
    ring = np.array(poly.exterior.coords[:-1]); n = len(ring); c = np.array(poly.minimum_rotated_rectangle.exterior.coords[:3]); e0, e1 = c[1] - c[0], c[2] - c[1]; long = e0 if np.hypot(*e0) >= np.hypot(*e1) else e1; long = long / np.hypot(*long); out = []
    if not poly.exterior.is_ccw: ring = ring[::-1]
    for i in range(n):
        a, b = ring[i], ring[(i + 1) % n]; v = b - a; L = float(np.hypot(*v))
        if L < 1.2 or abs(v @ long) / L > .3: continue
        o = np.array([v[1], -v[0]]) / L      # 반시계 고리의 바깥쪽
        for q in pool:
            if all(q["poly"].contains(Point(a + v * t + o * (T + .2))) for t in (.2, .5, .8)): out.append((q, LineString([a + v * .08 + o * T / 2, b - v * .08 + o * T / 2])))
    return out
