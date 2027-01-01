"""실습선의 겉을 짓는다: 선체, 구멍이 줄지어 뚫린 옆면 판과 그 속의 회랑, 거주구와 선교(속은 ship_rooms.py), 둥근 앞면의 단, 굴뚝, 돛대, 구명정, 현문 사다리.

자리표: x = 고물에서 이물로, y = 좌현(-)과 우현(+), z = 물 위의 높이(mesh.Frame의 y는 오른쪽이 +다).
두 배의 치수와 구멍의 자리는 ship_specs.py의 표에 있다. 로드뷰에서 어림한 값이고, 보이지 않는 바다 쪽은 부두 쪽과 같은 꼴로 두었다(추정).
"""
import math
from functools import lru_cache

import numpy as np
from letters import glyphs, triangles
from mesh import Frame, Z
from panes import pane
from parts import bbox, rnd
from shapely.geometry import Polygon, box
from ship_rooms import STAIR, WALL, bridge_plan, deck_plan, edges, rect
from ship_specs import SPECS, rim
from stains import CURTAIN, EARS, GAIN, PIPE, RUN, RUST, SOOT, THIN, stain

WHITE, NAVY, ORANGE, RED = (1., 1., 1.), (.045, .07, .16), (.9, .32, .05), (.78, .085, .028)
CLOTH = (.02, .09, .45)      # 현문 사다리에 두른 천
PAINT = "ship_paint"      # 비바람을 덜 맞는 위층과 회랑 속의 매끈한 흰 칠. 선체의 철판(hull_white)은 이음매가 보인다
SKIN = .14      # 옆면 판의 두께. 구멍의 턱으로 보인다
FAIRLEADS = tuple((t, s) for t in (.05, .13, .72, .86, .95) for s in (-1, 1))      # 계선줄이 나가는 구멍(고물에서의 몫, 뱃전). quayside.mooring이 같은 자리에서 줄을 건다
LEAD_Z = {.05: 6.35, .13: 6.4, .72: 6.45, .86: 8.7, .95: 9.}


def half_beam(t, B):
    """고물(t = 0)에서 이물(t = 1)까지 뱃전의 반폭. 가운데는 나란하고 이물은 뾰족하게, 고물은 조금만 좁힌다."""
    if t < .1: return B / 2 * (.84 + .16 * math.sin(t / .1 * math.pi / 2))
    if t < .76: return B / 2
    u = (t - .76) / .24; return B / 2 * (1 - u ** 2.2) + .25 * u


def nook(B): return .9 if B > 18.5 else 4.2      # 고물의 두 모서리를 둥글린 반지름. 한바다호의 고물은 둥글다


def edge(t, L, B):
    """겉면의 반폭. 고물의 모서리를 둥글린 만큼 half_beam보다 안쪽이다."""
    x, r = t * L, nook(B); return half_beam(t, B) - (r - math.sqrt(max(0., r ** 2 - (r - x) ** 2)) if x < r else 0.) * (1. if r < 2 else .8)


@lru_cache(None)
def hull(L, B, t, z, s=1):
    """선체 겉면의 점(배의 자리표 x, y, z). 가운데는 곧은 벽이고, 이물은 물가에서 좁고 위에서 넓은 나팔꼴에 뱃머리가 앞으로 길게 눕는다. 고물의 면은 물가로 갈수록 안으로 들어간다."""
    top = 12.4 if B > 18.5 else 14.2; b = edge(t, L, B); q = min(1., max(0., (top - z) / (top - .4))); u = min(1., max(0., (t - .72) / .28)); b *= 1 - .56 * u ** 1.15 * q ** 1.2
    low = min(1., max(0., (1.2 - z) / 2.8)); b *= 1 - .18 * low ** 1.6; e = min(1., max(0., (t - .8) / .2)); w = max(0., 1 - t / .09); a = min(1., max(0., 1 - z / 6.5))
    return t * L - 8.2 * e * e * (3 - 2 * e) * q ** 1.05 + (3.2 if B > 18.5 else 4.6) * w * a ** 1.3, s * b, z


@lru_cache(None)
def normal(L, B, t, z, s):
    d = 1e-3; p = lambda *a: np.array(hull(L, B, *a, s)); u = p(min(1, t + d), z) - p(max(0, t - d), z); v = p(t, z + .02) - p(t, z - .02); n = np.cross(u, v); n = n / (np.linalg.norm(n) or 1); return n if n[1] * s > 0 or abs(n[1]) < 1e-6 else -n


def hull_normal(F, L, B, t, z, s): n = normal(L, B, t, z, s); return F.X * n[0] + F.Y * n[1] + Z * n[2]


def on_hull(F, L, B, t, z, s, off=0.): return F.p(*hull(L, B, t, z, s)) + hull_normal(F, L, B, t, z, s) * off


def rod(m, a, b, r, mat, n=8, caps=False, **k):
    """두 점을 잇는 둥근 대. 옆면은 부드러운 법선."""
    a, b = np.asarray(a, float), np.asarray(b, float); t = b - a; t = t / np.linalg.norm(t); u = np.cross(t, Z); u = u / np.linalg.norm(u) if np.linalg.norm(u) > 1e-6 else np.array([1., 0, 0]); v = np.cross(t, u); r1 = k.pop("r1", r); N = [u * math.cos(2 * math.pi * i / n) + v * math.sin(2 * math.pi * i / n) for i in range(n + 1)]
    for p, q in zip(N[:-1], N[1:]):
        m.quad([a + p * r, a + q * r, b + q * r1, b + p * r1], mat, p + q, normals=[p, q, q, p], **k)
        if caps: m.quad([a, a + p * r, a + q * r, a], mat, -t, **k); m.quad([b, b + p * r1, b + q * r1, b], mat, t, **k)


def ball(m, c, r, mat, n=12, k=7, squash=1., **kw):
    """둥근 덮개(위성 안테나, 완충구)."""
    p = lambda a, b: np.array([math.cos(a) * math.cos(b), math.cos(a) * math.sin(b), math.sin(a) * squash]); c = np.asarray(c, float)
    for i in range(k):
        a0, a1 = -math.pi / 2 + math.pi * i / k, -math.pi / 2 + math.pi * (i + 1) / k
        for j in range(n): b0, b1 = 2 * math.pi * j / n, 2 * math.pi * (j + 1) / n; q = [p(a0, b0), p(a0, b1), p(a1, b1), p(a1, b0)]; m.quad([c + v * r for v in q], mat, sum(q), normals=q, **kw)


def smear(m, F, L, B, t, z, s, w, h, tile, tint, a):
    """선체에 붙는 녹과 물 자국(stains.py의 칸). t, z = 흘러나온 자리."""
    n = max(1, round(h / 1.2)); k = len(m); dt = w / 2 / L
    for i in range(n):      # 나팔꼴을 따라 나눠 붙인다
        z0, z1 = z - h * (i + 1) / n, z - h * i / n; P = [on_hull(F, L, B, t - dt * s, z0, s, .025), on_hull(F, L, B, t + dt * s, z0, s, .025), on_hull(F, L, B, t + dt * s, z1, s, .025), on_hull(F, L, B, t - dt * s, z1, s, .025)]; j = len(m); m.quad(P, "void", hull_normal(F, L, B, t, z, s), group="stain", uv=[(0, 0), (1, 0), (1, 1), (0, 1)], tint=tuple(c / GAIN for c in tint), wear=a); m.more[j] = (tile, False, 1 - (i + 1) / n, 1 - i / n)


def quads(P):
    """다각형을 네모들로. 삼각형 둘이 볼록한 네모를 이루면 묶는다(면 수가 절반 가까이 준다)."""
    T = [[tuple(v) for v in t] for t in triangles(P)]; side = {}; used = set()
    for i, t in enumerate(T):
        for k in range(3): side.setdefault(frozenset((t[k], t[(k + 1) % 3])), []).append((i, k))
    for i, t in enumerate(T):
        if i in used: continue
        used.add(i); best = None
        for k in range(3):
            for j, l in side[frozenset((t[k], t[(k + 1) % 3]))]:
                if j in used: continue
                q = [t[k], T[j][(l + 2) % 3], t[(k + 1) % 3], t[(k + 2) % 3]]; c = [(b[0] - a[0]) * (d[1] - b[1]) - (b[1] - a[1]) * (d[0] - b[0]) for a, b, d in zip(q, q[1:] + q[:1], q[2:] + q[:2])]; size = min(abs(v) for v in c)
                if (min(c) > 1e-6 or max(c) < -1e-6) and (best is None or size > best[0]): best = (size, j, q)
        if best: used.add(best[1]); yield best[2]
        else: yield [*t, t[2]]


class Side:
    """옆면 판의 자리표: (x, z) -> 점과 법선. s = 뱃전(-1 좌현, +1 우현), s = 0이면 고물의 평평한 면((y, z))."""
    def __init__(self, F, L, B, s): self.F, self.L, self.B, self.s = F, L, B, s
    def n(self, x, z): return hull_normal(self.F, self.L, self.B, x / self.L, z, self.s) if self.s else -self.F.X
    def p(self, x, z, off=0.): return on_hull(self.F, self.L, self.B, x / self.L, z, self.s, off) if self.s else self.F.p(hull(self.L, self.B, 0., z)[0] - off, x, z)


def cut(h):
    """구멍 하나의 둥근 네모."""
    a, b, z0, z1, kind, slant = h; r = .9 if kind == "b" else min(.34, .46 * min(b - a, z1 - z0)); return Polygon([(a, z0), (b - slant, z0), (b, z1), (a, z1)]).buffer(-r, quad_segs=3).buffer(r, quad_segs=3).simplify(.005)


def skin(m, S, P, xs, zs, off=0., mat="hull_white", tint=WHITE):
    """구멍 뚫린 판을 겉면에 편다. xs, zs = 굽은 면을 나누는 금. off가 음수면 안쪽 면이다."""
    for a, b in zip(xs[:-1], xs[1:]):
        for c, d in zip(zs[:-1], zs[1:]):
            g = P.intersection(box(a, c, b, d))
            if g.is_empty: continue
            o = -1 if off < 0 else 1
            for q in ([[(a, c), (b, c), (b, d), (a, d)]] if abs(g.area - (b - a) * (d - c)) < 1e-6 else quads(g)):
                N = [S.n(*v) * o for v in q]; m.quad([S.p(*v, off) for v in q], mat, sum(N), uv=q, normals=N, tint=tint)


def lip(m, S, ring, zmin=-9.):
    """판의 두께: 구멍의 안턱이나 윗선의 윗면. ring = (x, z)의 고리나 줄."""
    c = np.mean(ring, 0)
    for a, b in zip(ring[:-1], ring[1:]):
        if max(a[1], b[1]) < zmin: continue
        q = [S.p(*a), S.p(*b), S.p(*b, -SKIN), S.p(*a, -SKIN)]; n = np.cross(q[1] - q[0], q[3] - q[0]); mid = (np.array(a) + b) / 2; w = S.p(*(mid + (c - mid) * .1)) - S.p(*mid) if ring[0] == ring[-1] else Z; m.quad(q, "hull_white", n if n @ w > 0 else -n, tint=WHITE)


def gloom(m, S, h):
    """갑판 아래의 방처럼 어두운 속. 구멍 뒤에 검은 면을 댄다."""
    a, b, z0, z1 = h[:4]; m.quad([S.p(x, z, -.7) for x, z in ((a - .5, z0 - .4), (b + .5, z0 - .4), (b + .5, z1 + .3), (a - .5, z1 + .3))], "plastic_dark", S.n((a + b) / 2, z0), tint=(.6, .65, .75))


def hole_gear(m, S, h, gate=None):
    """구멍에 걸친 것: 회랑의 난간이나 가로 살. gate = 난간을 틔울 자리."""
    a, b, z0, z1, kind, slant = h
    if kind == "d": gloom(m, S, h)
    line = lambda z, w, x0, x1, n: [bar(m, S.p(x0 + (x1 - x0) * i / n, z, -.07), S.p(x0 + (x1 - x0) * (i + 1) / n, z, -.07), w) for i in range(n)]; n = 1 if b < .75 * S.L and a > .1 * S.L else 2
    if kind == "v": [line(z, .05, a, b, n) for z in np.arange(z0 + .3, z1 - .1, .36)]
    if kind != "r": return
    for x0, x1 in ([(a, b)] if gate is None or not a < gate < b else [(a, gate - .8), (gate + .8, b)]):
        if x1 - x0 < .3: continue
        for z, w in ((.36, .025), (.68, .045)): line(z0 + z, w, x0, x1 - slant * (1 - z / (z1 - z0)), n)
        for i in range(1, k := max(2, round((x1 - x0) / 1.7))): x = x0 + (x1 - x0) * i / k; bar(m, S.p(x, z0, -.07), S.p(x, z0 + .68, -.07), .035)


def sheet(m, F, P, z, mat, up=1, **k):
    """수평한 다각형 판(갑판, 천장)."""
    for q in quads(P): m.quad([F.p(x, y, z) for x, y in q], mat, Z * up, uv=q, **k)


def deck_shape(L, B, z, x0, x1, inset=.13):
    """뱃전까지 닿는 갑판의 꼴. 고물의 면과 이물의 나팔꼴을 따른다."""
    T = sorted({x0, x1, *[v for v in (*np.arange(0, 12, 1.), *np.arange(.72 * L, L, 2.5)) if x0 < v < x1]}); R = [hull(L, B, x / L, z)[:2] for x in T]; return Polygon([(x, y - inset) for x, y in R] + [(x, inset - y) for x, y in R[::-1]]).buffer(0)


def fence(m, pts, z=None, step=1.9, h=1.0):
    """점들을 잇는 흰 난간. z가 있으면 점의 높이를 그 값으로 한다."""
    for a, b in zip(pts[:-1], pts[1:]):
        a, b = (np.array([*p[:2], p[2] if z is None else z], float) for p in (a, b)); n = max(1, round(np.linalg.norm(b - a) / step))
        for zz, w in ((h, .045), (h * .66, .022), (h * .33, .022)): bar(m, a + Z * zz, b + Z * zz, w)
        for i in range(n): p = a + (b - a) * i / n; bar(m, p, p + Z * h, .036)


def nose(a, tip, y, n=12):
    """둥근 앞면의 평면: 옆에서 꺾이는 x = a부터 코끝 tip까지."""
    T = np.linspace(-math.pi / 2, math.pi / 2, n + 1); return [(a + (tip - a) * math.cos(t) ** .85, y * math.copysign(abs(math.sin(t)) ** .8, t)) for t in T]


def ship(m, F, L, B, name, decks=None, quay=1, kit=None):
    """F = 고물 한가운데의 물 높이에 둔 자리표(x가 이물 쪽). quay = 부두가 있는 쪽(+1이면 Frame의 +y). kit = 가까이에서만 받는 잔 장비의 그릇(없으면 짓지 않는다). 반환: 걷는 데 쓸 값(갑판의 테두리, 벽, 현문의 비탈)."""
    S = SPECS[name]; main, H, decks = S["main"], S["H"], S["decks"]; fx, fz, rise = S["fore"]; K = dict(tint=WHITE); fore_z = lambda x: fz + rise * max(0., (x - fx) / (L - fx)) ** 1.5; y_at = lambda x, z: hull(L, B, x / L, z)[1]
    aft = [0, .1, .4, nook(B) * .6, nook(B), 3., 5., 7.5, .1 * L]; aft = sorted({round(v, 3) for v in aft}); bow = [.72 * L + .28 * L * i / 26 for i in range(27)]; XS = aft + list(np.linspace(.1 * L, .72 * L, 7))[1:-1] + bow; ZA, ZM, ZB = (1.2, 2.5, 4., 6.5, 30.), (1.2, 30.), (1.2, 2.6, 4.2, 5.8, 7.4, 9., 10.6, 30.)
    line = sorted({*[x for x, _ in S["rim"]], *aft, *bow}); top = [(x, rim(S, L, x)) for x in line]
    for s in (-1, 1):
        W = Side(F, L, B, s); gate = S["gate"] if s == quay else None
        for xs in (aft, [.1 * L, .41 * L, .72 * L], bow):      # 물가: 짙은 밑칠과 흰 선체
            for z0, z1, mat, tint in ((-1.6, -.4, "hull_navy", (1, 1, 1)), (-.4, .28, "hull_navy", (1, 1, 1)), (.28, 1.2, "hull_white", WHITE)): skin(m, W, box(0, z0, L, z1), xs, (z0, z1), mat=mat, tint=tint)
        H_ = [(*h, cut(h)) for h in S["holes"]] + [(*h, "o", 0., cut((*h, "o", 0.))) for h in S["bowports"]]; P = Polygon([(0, 1.2), (L, 1.2), *top[::-1]])
        for *_, c in H_: P = P.difference(c)
        for xs, zs in ((aft, ZA), (XS[len(aft) - 1:-len(bow) + 1], ZM), (bow, ZB)): skin(m, W, P, xs, zs)
        inner = P.intersection(box(0, main, L, 40)); skin(m, W, inner, aft, (main, 30.), -SKIN, PAINT); skin(m, W, inner, [.1 * L, .41 * L, .72 * L], (main, 30.), -SKIN, PAINT); skin(m, W, inner, bow[::2], (main, 30.), -SKIN, PAINT)
        for *h, c in H_: lip(m, W, [tuple(q) for q in c.exterior.coords]); hole_gear(m, W, h, gate)
        lip(m, W, top)
        for b in S["bowports"]: x0, x1, z0, z1 = b; m.quad([W.p(x, z, -SKIN) for x, z in ((x0, z0), (x1, z0), (x1, z1), (x0, z1))], "plastic_dark", W.n(x0, z0))      # 줄을 내는 구멍 속은 어둡다
        for a, b in S["stripe"]:      # 물가 위의 가는 남색 줄. 글자 자리에서 끊긴다
            xs = [a, *[x for x in (*aft, *bow) if a < x < b], b]; z = 2.95 if B > 18.5 else 2.55; [m.quad([W.p(u, v, .012) for u, v in ((p, z), (q, z), (q, z + .3), (p, z + .3))], "hull_navy", W.n(p, z)) for p, q in zip(xs[:-1], xs[1:])]
        if B < 18.5: q = [(8.5, 2.55), (11.6, 2.55), (10.4, 3.1), (9.5, 4.1)]; m.quad([W.p(*v, .013) for v in q], "hull_navy", W.n(9, 3))      # 고물 쪽 끝이 지느러미처럼 솟는다
        if kit is not None: ports(kit, W, S, L)
    W = Side(F, L, B, 0); ys = lambda z: hull(L, B, 0., z)[1]; ztop = rim(S, L, 0.)      # 고물의 면
    for z0, z1 in ((-1.6, -.4), (-.4, .28), (.28, 1.2)): m.quad([W.p(y, z) for y, z in ((-ys(z0), z0), (ys(z0), z0), (ys(z1), z1), (-ys(z1), z1))], "hull_white" if z0 > 0 else "hull_navy", -F.X, tint=WHITE if z0 > 0 else (1, 1, 1))
    C = [(*h, cut(h)) for h in S["stern"]]; P = box(-ys(3.), 1.2, ys(3.), ztop)
    for *_, c in C: P = P.difference(c)
    skin(m, W, P, (-20., 20.), ZA); skin(m, W, P.intersection(box(-20, main, 20, 40)), (-20., 20.), (main, 30.), -SKIN, PAINT)
    for *h, c in C: lip(m, W, [tuple(q) for q in c.exterior.coords]); gloom(m, W, h)
    lip(m, W, [(-ys(3.), ztop), (ys(3.), ztop)])
    # 갑판. 바로 위에 집이 선 자리는 도려낸다
    sheet(m, F, deck_shape(L, B, main, 0., fx), main, "deck_green")
    for a, b in zip((q := [fx, *[x for x in bow if fx < x < L - .6], L - .6])[:-1], q[1:]): m.quad([F.p(hull(L, B, x / L, fz)[0], y * (hull(L, B, x / L, fore_z(x))[1] - .13), fore_z(x)) for x, y in ((a, -1), (b, -1), (b, 1), (a, 1))], "deck_green", Z)
    b = y_at(fx, main + 1) - .1; m.quad([F.p(fx, -b, main), F.p(fx, b, main), F.p(fx, y_at(fx, fz) - .1, fz), F.p(fx, .1 - y_at(fx, fz), fz)], "hull_white", -F.X, **K)
    HS = S["house"]; ba, bb, bw = S["bridge"]; s1 = ba + .15; stair_house = rect(s1 - STAIR[1] - WALL, ba, -STAIR[0] - WALL, STAIR[0] + WALL); blocks = [(a, b, w, main + k * H, main + (k + 1) * H) for k, (a, b, w) in enumerate(HS)] + [(a, b, w, z0, z1) for a, b, w, z0, z1, _ in S["cases"]] + [(ba, bb, bw, main + decks * H, 99)]
    def slab(z, P, t=.08):
        up = P
        for a, b, w, z0, z1 in blocks:
            if z0 - .1 <= z < z1 - .1: up = up.difference(box(a, -w, b, w))
        sheet(m, F, up, z + t, "deck_green"); sheet(m, F, P if up is P else up, z, "hull_white", -1, **K)
    for z, a, b in S["plates"]: slab(z, deck_shape(L, B, z + .1, a, b))
    levels = []; shine = []
    for k, bx in enumerate(HS):
        a, b, w = bx; z = main + k * H; rooms, doors, wins = deck_plan(F, k, bx, s1); pts = rect(a, b, -w, w); E = edges(F, pts, wins, z + 1.05, z + 1.75); shell(m, E, z, H, [d for d in doors if d["b"] < 0], level=k, kit=kit)
        levels.append(dict(name=f"{k + 1}갑판" if k else "주갑판", z=z, h=H, rooms=rooms, doors=doors, edges=E, pts=pts)); y = (w + B / 2) / 2
        for s in (-1, 1):      # 회랑 천장의 등. 밤에 갑판을 비춘다
            for c in np.arange(a + 3, min(b, .76 * L) - 2, 7.5):
                if z + H > rim(S, L, c): continue
                m.flat(F, (c - .22, c + .22), (s * y - .07, s * y + .07), z + H - .012, "led", -1, group="emit"); m.box(F, (c - .26, c + .26), (s * y - .1, s * y + .1), (z + H - .06, z + H), "steel_gray", faces="xXyY"); k == 0 and shine.append((*F.p(c, s * y, 0)[:2], z + H - .1, .14))
    z = main + decks * H; h = 2.85; slab(z, box(HS[-1][0] - .35, -HS[-1][2] - .35, HS[-1][1], HS[-1][2] + .35)); rooms, doors, wins = bridge_plan(F, (ba, bb, bw), s1); pts = [(bb, -bw), (bb, bw), (ba, bw), (ba, stair_house[2][1]), (stair_house[0][0], stair_house[2][1]), (stair_house[0][0], stair_house[0][1]), (ba, stair_house[0][1]), (ba, -bw)]; E = edges(F, pts, wins, z + .92, z + 2.2); shell(m, E, z, h, [], wide=True, level=decks, kit=kit)
    levels.append(dict(name="선교", z=z, h=h, rooms=rooms, doors=doors, edges=E, pts=pts, bridge=True)); roof = z + h; bridge_top(m, F, S, B, (ba, bb, bw), z, roof, stair_house)
    for c in S["cases"]: case(m, F, *c)
    for a, tip, z0, z1, w0, w1 in S["noses"]: terrace(m, F, nose(a, tip, min(y_at(a, z0) - .12, bw - .1)), a, z0, z1, w0, w1)
    for z, a, b in S["plates"]:      # 판의 윗선이 낮은 갑판에는 난간을 세운다
        for s in (-1, 1):
            X = [x for x in np.arange(max(a, 1.), min(b, .78 * L), 2.) if rim(S, L, x) < z + .9]; run = []
            for x in [*X, 1e9]:
                if run and x - run[-1] > 2.1:
                    if len(run) > 1: fence(m, [F.p(x_, s * (y_at(x_, z) - .1), max(z + .08, rim(S, L, x_))) for x_ in (run if run[0] < .1 * L else (run[0], run[-1]))], h=1. if rim(S, L, run[0]) < z + .2 else .75)
                    run = []
                run.append(x)
    if S["davit"] == "arm":      # 주갑판의 뱃전과 둥근 고물 위 갑판의 난간
        for s in (-1, 1): fence(m, [F.p(x, s * (B / 2 - .1), main + .1) for x in (20.6, 47.9)])
        q = [hull(L, B, x / L, 10.8)[:2] for x in (2.4, 3.4, 5., 7.5, 11.)]; fence(m, [F.p(x, y - .15, 10.88) for x, y in q[::-1]] + [F.p(x, .15 - y, 10.88) for x, y in q]); [m.quad([F.p(x0, s * (y0 - .1), 10.45), F.p(x1, s * (y1 - .1), 10.45), F.p(x1, s * (y1 - .1), 10.9), F.p(x0, s * (y0 - .1), 10.9)], "hull_white", F.Y * s, **K) for (x0, y0), (x1, y1) in zip(q, q[1:]) for s in (-1, 1)]; x, y = q[0]; m.box(F, (x - .05, x + .05), (-y + .1, y - .1), (10.45, 10.9), "hull_white", faces="xX")
    funnel(m, F, S, kit); radar_mast(m, F, S, kit); zf = fore_z(.915 * L); fm = .915 * L
    rod(m, F.p(fm, 0, zf), F.p(fm, 0, zf + 5.2), .34, "hull_white", n=12, r1=.22); rod(m, F.p(fm, 0, zf + 5.2), F.p(fm, 0, zf + 7.4), .1, "hull_white", n=8)      # 이물의 짧고 굵은 돛대와 난간 두른 받침
    m.box(F, (fm - .9, fm + .9), (-.9, .9), (zf + 4., zf + 4.08), "hull_white"); q = [(fm - .88, -.88), (fm + .88, -.88), (fm + .88, .88), (fm - .88, .88), (fm - .88, -.88)]; fence(m, [F.p(*p, zf + 4.08) for p in q], h=.8, step=.9); tip = hull(L, B, .992, fore_z(L) + 1.1)[0]; rod(m, F.p(tip - .5, 0, fore_z(L)), F.p(tip - .5, 0, fore_z(L) + 3.6), .05, "hull_white", n=6)
    q = [(hull(L, B, t, fore_z(t * L) + 1.1)[:2], fore_z(t * L) + 1.1) for t in (.955, .975, .99)]; fence(m, [F.p(x, .1 - y, z) for (x, y), z in q] + [F.p(x, y - .1, z) for (x, y), z in q[::-1]], h=.75, step=1.2)      # 뱃머리 끝의 난간
    for x, Lb, w, z, paint, y in S["boats"]:
        for s in (-1, 1): lifeboat(m, F, x, s, y, z, Lb, w, paint, S["davit"])
    if kit is not None: hull_gear(kit, F, L, B, S, name); deck_gear(kit, F, L, B, S, name)
    mt = S["mast"]; masts = ((mt["at"] + mt["lean"], mt["top"] + .2), (fm, zf + 7.5))
    for u, zz in masts: m.cyl(F, (u, 0), (zz, zz + .25), .2, "led", n=10, group="emit")      # 마스트등
    for u, zz, p in ((S["cases"][0][0] + 1., main + H * 1.6, .9), (HS[0][1] + 2., main + H - .2, .7), (fm, zf + 4., .9)): shine.append((*F.p(u, 0, 0)[:2], zz, p))      # 고물 갑판, 거주구 앞, 이물 갑판을 비추는 등
    gx = S["gate"]; gy = quay * B / 2; foot = F.p(gx - S["run"], gy + quay * 5.2, 0); dy = lambda x: hull(L, B, x / L, main + 1.)      # 아래 끝은 안벽 끝에서 3m쯤 안쪽
    T = [0., 1., 2.5, 5., 8., 12., *np.arange(18., .7 * L, 6.), *np.arange(.7 * L, fx, 3.), fx]; T = [t for t in T if abs(t - gx) > 1.6]; T = sorted([*T, gx - 1.5, gx + 1.5])
    return dict(name=name, fairleads=[on_hull(F, L, B, t, LEAD_Z[t], s, .02).tolist() for t, s in FAIRLEADS], deck=[F.p(dy(t)[0], s * (dy(t)[1] - .25), 0)[:2].tolist() for s in (-1, 1) for t in (T if s < 0 else T[::-1])], z=main, levels=levels, F=F, top=roof, shine=shine, masts=[(*F.p(u, 0, 0)[:2], zz + .12) for u, zz in masts], ports=[(on_hull(F, L, B, x / L, S["ports"]["z"], s, .03), hull_normal(F, L, B, x / L, S["ports"]["z"], s)) for s in (-1, 1) for x in S["ports"]["at"]],
                house=[F.p(x, y, 0)[:2].tolist() for x, y in levels[0]["pts"]], solids=[[F.p(x, y, 0)[:2].tolist() for x, y in rect(a, b, -w, w)] for a, b, w, z0, z1, _ in S["cases"] if z0 == main], gang=dict(a=foot[:2].tolist(), b=F.p(gx, gy - quay * .3, 0)[:2].tolist(), w=1.2), length=L)


def dim(*k): return "window_far" if rnd("dim", *k) < .42 else "plastic_dark"      # 방을 짓지 않은 창. window_far만 밤에 켜진다


def case(m, F, a, b, w, z0, z1, zw):
    """들어가지 않는 집: 흰 벽과 어두운 창."""
    m.box(F, (a, b), (-w, w), (z0, z1), PAINT, faces="xXyY"); m.flat(F, (a - .2, b + .2), (-w - .2, w + .2), z1 + .06, "deck_green", 1); m.box(F, (a - .2, b + .2), (-w - .2, w + .2), (z1 - .06, z1 + .06), PAINT, faces="xXyY")
    if not zw: return
    for s in (-1, 1):
        for x in np.arange(a + 1.2, b - .8, 2.4): m.box(F, (x - .36, x + .36), (min(s * w, s * (w + .04)), max(s * w, s * (w + .04))), (zw - .38, zw + .38), PAINT, faces="xXzZyY"); m.rect(F, (x - .28, x + .28), (zw - .3, zw + .3), s * (w + .045), dim(round(x, 1), s, z0, round(float(F.o[0]))), s)
    G = Frame(F.p(a, 0, 0), -F.Y[:2], -F.X[:2]); [m.rect(G, (y - .42, y + .42), (zw - .42, zw + .42), .03, dim(round(y, 1), a, round(float(F.o[0]))), 1) for y in np.arange(-w + 1.6, w - 1., 2.9)]


def terrace(m, F, P, a, z0, z1, w0, w1):
    """선교 앞의 둥근 단: 벽, 이어진 어두운 창 띠, 앞으로 조금 내민 지붕과 난간."""
    N = []
    for i in range(len(P)): u = np.subtract(P[min(i + 1, len(P) - 1)], P[max(i - 1, 0)]); u = u / np.linalg.norm(u); N.append(F.X * u[1] - F.Y * u[0])
    for (p, q), (n0, n1) in zip(zip(P[:-1], P[1:]), zip(N[:-1], N[1:])):
        W = lambda o, lo, hi: [F.p(*p, lo) + n0 * o, F.p(*q, lo) + n1 * o, F.p(*q, hi) + n1 * o, F.p(*p, hi) + n0 * o]; m.quad(W(0, z0, z1), PAINT, n0 + n1, normals=[n0, n1, n1, n0]); e = (np.array(q) - p) * .05; r0, r1 = np.array(p) + e, np.array(q) - e
        m.quad([F.p(*r0, w0) + n0 * .03, F.p(*r1, w0) + n1 * .03, F.p(*r1, w1) + n1 * .03, F.p(*r0, w1) + n0 * .03], dim(round(p[1], 1), z0, round(float(F.o[0]))), n0 + n1); m.quad(W(.22, z1 - .1, z1 + .1), PAINT, n0 + n1, normals=[n0, n1, n1, n0]); m.quad([F.p(*p, z1 - .1), F.p(*q, z1 - .1), *W(.22, z1 - .1, z1)[1::-1]], PAINT, -Z)
    sheet(m, F, Polygon([(a - 2.5, P[-1][1]), (a - 2.5, P[0][1]), *[tuple(np.array(p) + [.15, 0]) for p in P]]).buffer(0), z1 + .1, "deck_green"); fence(m, [F.p(*p, z1 + .1) for p in P[1:-1]], step=2.5)


def bridge_top(m, F, S, B, bx, z, roof, sh):
    """선교의 지붕과 차양, 뒤로 내려가는 옆판, 이름 간판."""
    ba, bb, bw = bx; K = dict(tint=WHITE); m.flat(F, (ba - .2, bb + .1), (-bw - .1, bw + .1), roof + .1, "roof_gray", 1); m.flat(F, (ba - .3, bb + .7), (-bw - .25, bw + .25), roof - .02, PAINT, -1, **K); m.flat(F, (ba, bb), (-bw, bw), z - .001, PAINT, -1, **K)
    o, i = (ba - .2, bb + .7, bw + .25), (ba - .2, bb - .3, bw - .15)      # 창 위의 흰 띠는 위로 갈수록 물러난다
    ring = lambda q, zz: [F.p(q[0], -q[2], zz), F.p(q[1], -q[2], zz), F.p(q[1], q[2], zz), F.p(q[0], q[2], zz)]; A, C = ring(o, roof - .02), ring(i, roof + .6)
    for k, n in ((0, -F.Y), (1, F.X), (2, F.Y), (3, -F.X)): m.quad([A[k], A[(k + 1) % 4], C[(k + 1) % 4], C[k]], PAINT, n, **K)
    m.quad([p - Z * .05 for p in C], "roof_gray", Z); fence(m, [*C, C[0]], h=.95, step=2.4); m.box(F, (sh[0][0], ba), (sh[0][1], sh[2][1]), (roof - .01, roof + .07), PAINT, faces="xyYZ")
    a, b, z0 = S["sign"]; big = B > 18.5
    for s in (-1, 1):
        if big: m.box(F, (ba - .1, bb), (min(s * (bw - .12), s * bw), max(s * (bw - .12), s * bw)), (z0, z), PAINT, faces="yYXx", **K)      # 한나라호의 선교는 옆면 판과 한 면으로 이어진다
        y = s * (bw - .02); out = s * (B / 2 + (-.04 if big else .32)); G = lambda x, zz, o=0.: F.p(x, y + s * o, zz); m.quad([G(ba - 5.2, z0), G(ba, z0), G(ba, roof + .5), G(ba - 5.2, z + .5)], PAINT, F.Y * s, **K); m.quad([G(ba - 5.2, z0, -.12), G(ba, z0, -.12), G(ba, roof + .5, -.12), G(ba - 5.2, z + .5, -.12)], PAINT, -F.Y * s, **K)
        for x in (ba - 1., ba - 2.3): m.quad([G(x - .42, z + .9, .02), G(x + .42, z + .9, .02), G(x + .42, z + 1.7, .02), G(x - .42, z + 1.7, .02)], "window_far", F.Y * s)
        rows = (("TRAINING SHIP", .98, z0 + .2, a, b), ("HANNARA", .86, z0 + 1.5, a + 1.4, a + 7.)) if big else (("TRAINING SHIP", .62, z0 + .25, a + .4, b), ("T.S HANBADA", .58, z0 + 1.35, a, b - 1.))
        for text, h, zz, x0, x1 in rows:
            m.box(F, (x0, x1), (min(out, out - s * .1), max(out, out - s * .1)), (zz - .16, zz + h + .16), PAINT); P, w = glyphs(text, h); c = (x0 + x1) / 2; k = min(1., (x1 - x0 - .3) / w)
            for t in triangles(P): v = [F.p(c + s * (u - w / 2) * k, out + s * .05, zz + q) for u, q in t]; m.quad([*v, v[2]], "paint_color", F.Y * s, tint=NAVY)
        m.box(F, (bb - 1.2, bb - .5), (s * (bw + .02) - .1, s * (bw + .02) + .1), (z + .1, z + .5), "plastic_dark"); m.rect(F, (bb - 1.1, bb - .6), (z + .17, z + .43), s * (bw + .13), "led", s, group="emit", tint=(.05, 1., .25) if s > 0 else (1., .04, .02))      # 현등(좌현 빨강, 우현 초록)


def shell(m, E, z, h, doors, wide=False, level=0, kit=None):
    """거주구 한 층의 바깥벽: 구멍 뚫린 벽, 창의 유리와 테, 갑판으로 난 문(걸쇠를 걸어 열어 둔 철문)."""
    for e in E:
        G = e["F"]; holes = list(e["holes"]); gates = []
        for d in doors:
            q = np.array(d["p"]) - e["a"]
            if abs(q @ G.Y[:2]) < .4 and 0 < (u := float(q @ G.X[:2])) < e["L"]: gates.append(u)
        cut = holes + [(u - .5, u + .5, z, z + 2.05) for u in gates]; m.wall(G, (0, e["L"]), (z, z + h), 0, cut, PAINT, 1)
        if kit is not None and not wide:
            for x0, x1, z0, z1 in holes:
                for i, x in enumerate((x0, x1)):
                    if rnd("weep", round(float(e["a"][0]), 1), round(x, 1), level) < .5: stain(kit, G, (x - .12, x + .12), (z + .1, z0 - .05), RUN if i else EARS, RUST, .25 + .4 * rnd("weep2", round(x, 1), level), y=.012)
            for x in np.arange(2.2, e["L"] - 1, 7.): stain(kit, G, (x - .9, x + .9), (z + h - 1.2, z + h - .02), THIN, SOOT, .35, y=.012)
        for x0, x1, z0, z1 in holes:
            m.rect(G, (x0, x1), (z0, z1), -.14, "glass", 1, group="glass", tint=(.62, .74, .76), wear=.01 + .98 * rnd("pane", round(x0, 2), level)); pane(m, G, (x0, x1, z0, z1), -.17, (1, 1, 1), 0, "room", level); t = .05 if wide else .07; f = "steel_gray" if wide else PAINT
            for a, b, c, d in ((x0 - t, x0, z0 - t, z1 + t), (x1, x1 + t, z0 - t, z1 + t), (x0, x1, z0 - t, z0), (x0, x1, z1, z1 + t)): m.box(G, (a, b), (0, .025), (c, d), f, faces="xXYzZ")
            m.reveal(G, (x0, x1, z0, z1), (-.14, 0), f)
        for u in gates:
            m.rect(G, (u - .5, u + .5), (z + 2.05, z + h), -.03, PAINT, -1); m.box(G, (u - .5, u + .5), (-.05, .06), (z, z + .12), "steel_gray", faces="yYZ")
            for a, b, c, d in ((u - .58, u - .5, z, z + 2.13), (u + .5, u + .58, z, z + 2.13), (u - .5, u + .5, z + 2.05, z + 2.13)): m.box(G, (a, b), (0, .05), (c, d), "laminate_white", faces="xXYzZ")
            D = Frame(G.p(u + .56, .07, 0), G.X[:2]); bbox(m, D, (0, 1.0), (0, .05), (z + .1, z + 2.08), "laminate_white", r=.012); bbox(m, D, (.08, .92), (.05, .062), (z + .2, z + 1.98), "laminate_white", r=.006)      # 옆벽에 젖혀 둔 문
            for zz in (.35, 1.05, 1.75): m.beam(D.p(.9, .075, z + zz), D.p(1.0, .075, z + zz + .12), .03, .03, "steel_chrome")
            m.beam(G.p(u - .66, .09, z + .9), G.p(u - .66, .09, z + 1.7), .03, .03, "laminate_white")


def bar(m, a, b, w):
    """난간의 가는 대. 끝 면은 이웃에 가려 뺀다(난간이 수백 m라 면 수가 크게 준다)."""
    n = len(m); m.beam(a, b, w, w, "laminate_white")
    for f in (m.P, m.N, m.UV, m.mat, m.tint, m.group, m.lm, m.wear, m.room, m.glow): del f[n + 4:]


def lifeboat(m, F, x, s, y, z, L=7.6, half=1.12, paint="red", davit="bay"):
    """덮개 있는 구명정과 매다는 팔. y = 배 가운데에서의 거리, z = 용골의 높이. 팔은 칸의 천장에서 내려오는 것(bay)과 갑판에서 뱃전 밖으로 굽은 것(arm) 두 가지다."""
    n = 16; T = [i / n for i in range(n + 1)]; u = half / 1.12; wide = lambda t: half * max(.02, 1 - abs(2 * t - 1) ** 3.2) ** .5; K = [(-1.0, .06), (-.94, .45), (-.8, .78), (-.55, .94), (-.25, 1.), (.1, 1.), (.12, 1.05), (.22, 1.05), (.24, .97), (.45, .92), (.7, .78), (.88, .55), (.98, .26), (1.02, 0)]      # 단면: 용골에서 지붕까지 (높이, 폭의 몫)
    P = lambda t, j, sd: F.p(x + t * L, s * y + sd * wide(t) * K[j][1], z + u * (1. + K[j][0] * (1.0 if K[j][0] < 0 else (.75 + .25 * min(1, wide(t)))) + (.3 * (abs(2 * t - 1) ** 3) if K[j][0] < .3 else 0)))
    def N(t, j, sd):
        q = lambda a, b: P(min(1., max(0., a)), min(len(K) - 1, max(0, b)), sd); v = np.cross(q(t + .02, j) - q(t - .02, j), q(t, j + 1) - q(t, j - 1)); v = v / (np.linalg.norm(v) or 1); o = F.Y * sd * K[j][1] + Z * K[j][0]; return v if v @ o >= 0 else -v
    low = (.8, .8, .76) if paint == "white" else (RED[0] * .9, RED[1], RED[2])
    for t0, t1 in zip(T[:-1], T[1:]):
        for j in range(len(K) - 1):
            for sd in (-1, 1): m.quad([P(t0, j, sd), P(t1, j, sd), P(t1, j + 1, sd), P(t0, j + 1, sd)], "paint_color", F.Y * sd + Z * K[j][0], tint=(.05, .05, .05) if j == 6 else RED if j > 4 else low, normals=[N(t0, j, sd), N(t1, j, sd), N(t1, j + 1, sd), N(t0, j + 1, sd)] if j not in (5, 6, 7) else None)
    for t in (.26, .4, .56, .7):
        for sd in (-1, 1): m.rect(F, (x + t * L - .3, x + t * L + .3), (z + 1.42 * u, z + 1.68 * u), s * y + sd * (half * .94), "plastic_dark", sd)
    for i in range(9):      # 뱃전과 지붕을 두른 흰 반사 띠
        u0 = .12 + .085 * i
        for sd in (-1, 1): m.rect(F, (x + u0 * L, x + (u0 + .035) * L), (z + 1.3 * u, z + 1.36 * u), s * y + sd * (wide(u0) * 1.0 + .01), "paint_color", sd, tint=(.9, .9, .88))
    m.box(F, (x + .74 * L, x + .87 * L), (s * y - .5, s * y + .5), (z + 1.75 * u, z + 2.35 * u), "paint_color", faces="xXyYZ", tint=RED); m.rect(Frame(F.p(x + .87 * L + .01, s * y, 0), F.Y[:2], F.X[:2]), (-.4, .4), (z + 1.95 * u, z + 2.25 * u), 0, "plastic_dark", 1)
    for c in ((x + .13 * L, x + .87 * L) if davit == "bay" else (x - .3, x + L + .25)):
        top = z + 2.05 * u
        if davit == "bay":
            roof = z + 4.9 if L > 9 else z + 4.6; m.box(F, (c - .16, c + .16), (min(s * (y - 2.), s * (y + .5)), max(s * (y - 2.), s * (y + .5))), (roof - .55, roof - .2), PAINT); m.beam(F.p(c, s * (y - 1.5), z - .6), F.p(c, s * (y - 1.5), roof - .3), .26, .3, PAINT); m.beam(F.p(c, s * (y - 1.5), z + .2), F.p(c, s * y, z + .02), .16, .2, PAINT); rod(m, F.p(c, s * y, top - .1), F.p(c, s * y, roof - .5), .025, "steel_gray", n=5); m.box(F, (c - .14, c + .14), (s * y - .12, s * y + .12), (roof - 1.1, roof - .6), "paint_color", tint=(.75, .5, .03))
        else:
            q = [(y - 1.1, z - 3.), (y - .75, z - 1.2), (y - 1.5, z + .6), (y - 1.45, z + 2.4), (y - .7, z + 3.3), (y + .1, z + 3.25)]
            for (a, za), (b, zb) in zip(q[:-1], q[1:]): m.beam(F.p(c, s * a, za), F.p(c, s * b, zb), .24, .2, PAINT)
            i = 1. if c < x else -1.; m.beam(F.p(c, s * (y - 1.3), z - .1), F.p(c, s * y, z - .02), .16, .16, PAINT); m.beam(F.p(c, s * (y + .05), z + 3.2), F.p(c + i, s * (y + .05), z + 3.1), .2, .2, PAINT); rod(m, F.p(c + i, s * y, top - .1), F.p(c + i, s * y, z + 3.1), .025, "steel_gray", n=5)


def funnel(m, F, S, kit):
    """굴뚝: 옆에서 보아 앞이 눕는 사다리꼴, 모서리를 깎은 몸통. 밝은 파랑에 흰 가로줄, 검은 위쪽, 뒤로 누운 배기관과 검은 장대. 줄 가운데의 도형은 교표일 수 있어 비운다."""
    f = S["funnel"]; z0, z1, w = f["z"], f["top"], f["w"]; (a0, a1), (b0, b1) = f["aft"], f["fore"]; four = f["pipes"] == 4; c = .55
    def loop(z, grow=0.): t = (z - z0) / (z1 - z0); a, b = a0 + (a1 - a0) * t - grow, b0 + (b1 - b0) * t + grow; y = w * (1 - .1 * t) + grow; return [F.p(x, v, z) for x, v in ((a + c, -y), (b - c * 2, -y), (b, -y + c * 1.6), (b, y - c * 1.6), (b - c * 2, y), (a + c, y), (a, y - c), (a, c - y))]
    def band(lo, hi, tint, g=0.):
        A, C = loop(lo, g), loop(hi, g); mid = np.mean(A, 0)
        for i in range(8): j = (i + 1) % 8; m.quad([A[i], A[j], C[j], C[i]], "paint_color", (A[i] + A[j]) / 2 - mid, tint=tint)
    BLUE, BLACK = (.012, .07, .36) if four else (.016, .1, .4), (.018, .019, .024); cap = z1 - (.5 if four else 2.7); band(z0, cap, BLUE); band(cap, z1, BLACK, .32 if four else .06); q = loop(z1 - .15, .2 if four else 0.); mid = np.mean(q, 0); [m.quad([q[i], q[(i + 1) % 8], mid, mid], "paint_color", Z, tint=BLACK) for i in range(8)]
    if four: q = loop(cap, .32); mid = np.mean(q, 0); [m.quad([q[i], q[(i + 1) % 8], mid, mid], "paint_color", -Z, tint=BLACK) for i in range(8)]
    else: band(z0, z0 + 2.2, (.02, .05, .15))
    h = cap - z0; rows = [z0 + h * v for v in ((.36, .5, .64, .78) if four else (.3, .44, .58, .72))]; d = h * (.07 if four else .065)
    for s in (-1, 1):
        def at(u, z): t = (z - z0) / (z1 - z0); a, b = a0 + (a1 - a0) * t + c, b0 + (b1 - b0) * t - 2 * c; return F.p(a + (b - a) * u, s * (w * (1 - .1 * t) + .015), z)
        for i, z in enumerate(rows):      # 줄은 가운데에서 비스듬히 끊긴다
            k = .05 * (i - 1.5)
            for u0, u1, e0, e1 in ((0., .36 - k, 0., .05), (.64 - k, 1., -.05, 0.)): m.quad([at(u0 - e0, z), at(u1 - e1, z), at(u1 + e1, z + d), at(u0 + e0 - (e0 and .05), z + d)], "paint_color", F.Y * s, tint=(.86, .88, .9))
    px, pz = f["pole"]; rod(m, F.p(px, 0, z1 - .2), F.p(px, 0, pz), .17, "paint_color", n=8, r1=.09, tint=BLACK); [m.beam(F.p(px - .32, -.18, z), F.p(px - .32, .18, z), .03, .03, "paint_color", tint=BLACK) for z in np.arange(z1, pz - 1., .5)]; [rod(m, F.p(px - .32, v, z1), F.p(px - .32, v, pz - 1.), .018, "paint_color", n=4, tint=BLACK) for v in (-.18, .18)]
    for i in range(f["pipes"]):
        for v in ((-.7, .7) if four else (0.,)): x = (a1 + 1.4 + i * 1.05) if four else a1 + 2.6 + i * 2.4; rod(m, F.p(x + .5, v, z1 - .3), F.p(x - .35, v, z1 + (.75 if four else 1.25)), .24 if four else .3, "paint_color", n=10, caps=True, tint=BLACK)
    for s in (-1, 1): rod(m, F.p(px, 0, pz - .6), F.p(a1 - 2.5, s * 3.4, z0 + .8), .012, "steel_gray", n=3); rod(m, F.p(px, 0, pz - .6), F.p(b0 + 9., s * 3.4, z0 + 1.2), .012, "steel_gray", n=3)      # 장대의 버팀줄


def radar_mast(m, F, S, kit):
    """선교 뒤의 레이더 돛대: 위로 갈수록 뒤로 눕는 굵은 기둥, 앞으로 내민 받침 둘과 도는 레이더, 뒤의 격자 사다리 기둥, 흰 공."""
    q = S["mast"]; x, e, z0, z1 = q["at"], q["lean"], q["z"], q["top"]; h = z1 - z0; at = lambda t: x + e * t
    def post(t0, t1, a0, a1, b0, b1):      # 네모진 통. a = 앞뒤의 반폭, b = 좌우의 반폭
        R = lambda t, a, b: [F.p(at(t) + u * a, v * b, z0 + h * t) for u, v in ((-1, -1), (1, -1), (1, 1), (-1, 1))]; A, C = R(t0, a0, b0), R(t1, a1, b1)
        for i, n in enumerate((-F.Y, F.X, F.Y, -F.X)): m.quad([A[i], A[(i + 1) % 4], C[(i + 1) % 4], C[i]], PAINT, n)
    post(0, .78, 1.05, .5, .75, .45); post(.78, 1., .2, .12, .2, .12)
    for t, w, r in ((.42, 1.9, 1.9), (.68, 1.5, 1.5)):      # 받침과 난간, 레이더
        zz = z0 + h * t; c = at(t); P = [(c - .5, -1.), (c + .7 + w, -.8), (c + .7 + w, .8), (c - .5, 1.)]; m.quad([F.p(*p, zz + .08) for p in P], PAINT, Z); m.quad([F.p(*p, zz) for p in P], PAINT, -Z); [m.quad([F.p(*p, zz), F.p(*v, zz), F.p(*v, zz + .08), F.p(*p, zz + .08)], PAINT, F.p(*p, 0) + F.p(*v, 0) - 2 * F.p(c, 0, 0)) for p, v in zip(P, P[1:] + P[:1])]; m.beam(F.p(c + .4, 0, zz - 1.1), F.p(c + .5 + w, 0, zz), .24, .3, PAINT); fence(m, [F.p(*p, zz + .08) for p in [*P, P[0]]], h=.85, step=1.2)
        g = c + .1 + w; rod(m, F.p(g, 0, zz), F.p(g, 0, zz + 1.), .14, PAINT, n=8); bbox(m, F, (g - .28, g + .28), (-.2, .2), (zz + .98, zz + 1.3), PAINT, r=.03); a = .5 + t; G = Frame(F.p(g, 0, 0), F.X[:2] * math.cos(a) + F.Y[:2] * math.sin(a)); bbox(m, G, (-r, r), (-.1, .1), (zz + 1.32, zz + 1.52), PAINT, r=.03)
    m.beam(F.p(at(.8), -2.6, z0 + h * .8), F.p(at(.8), 2.6, z0 + h * .8), .09, .09, PAINT); m.beam(F.p(at(.92), -1.3, z0 + h * .92), F.p(at(.92), 1.3, z0 + h * .92), .06, .06, PAINT); [rod(m, F.p(at(.8), v, z0 + h * .8), F.p(at(.8), v, z0 + h * .8 + 1.5), .02, PAINT, n=4) for v in (-2.5, -1.4, 1.4, 2.5)]
    lx = x - 3.9 if e > -2.7 else x - 4.; C = [(lx + u, v) for u, v in ((-.35, -.35), (.35, -.35), (.35, .35), (-.35, .35))]; top = z1 - .6      # 격자 기둥
    for i, p in enumerate(C):
        rod(m, F.p(*p, z0), F.p(*p, top), .045, PAINT, n=5); r = C[(i + 1) % 4]
        for k, v in enumerate(np.arange(z0, top - .8, .9)): bar(m, F.p(*(p if k % 2 else r), v), F.p(*(r if k % 2 else p), v + .9), .035)
    for u, v, r, k in S["domes"]: zz = (S["main"] + (S["decks"] + 1) * S["H"] - .4 if S["decks"] == 3 else S["main"] + S["decks"] * S["H"]); rod(m, F.p(u, v, zz), F.p(u, v, zz + k), r * .4, PAINT, n=10); ball(m, F.p(u, v, zz + k + r * .8), r, PAINT, n=16, k=9, squash=1.1)
    for u, v, k in ((x - 9., 3., 6.5), (x - 9., -3., 5.), (x + 6., 5.5, 6.), (x + 6., -5.5, 4.2)): rod(m, F.p(u, v, z0), F.p(u, v, z0 + k), .02, "plastic_white", n=4)


def ports(m, W, S, L):
    """현창 줄과 끄는 배가 미는 자리의 표시."""
    N = 12; z = S["ports"]["z"]
    for x in S["ports"]["at"]:
        c, n = W.p(x, z), W.n(x, z); u = W.F.X; e = lambda g, r, o: c + (u * math.cos(g) + Z * math.sin(g)) * r + n * o
        for i in range(N): a, b = 2 * math.pi * i / N, 2 * math.pi * (i + 1) / N; m.quad([e(a, 0, .012), e(a, .19, .012), e((a + b) / 2, .19, .012), e(b, .19, .012)], "plastic_dark", n); m.quad([e(a, .19, .03), e(b, .19, .03), e(b, .27, .012), e(a, .27, .012)], PAINT, n)
    for x in S["tugs"]:
        glyph_on(m, W.F, L, W.B, x / L, 5.55, W.s, "TUG", .3, NAVY); v = [W.p(x + a * .62, 4.75 + b, .02) for a, b in ((-1, .6), (0, .3), (1, .6), (0, -.25))]; m.quad(v, "paint_color", W.F.Y * W.s, tint=NAVY)


def hull_gear(m, F, L, B, S, name):
    """선체에 붙는 것: 구멍 밑의 녹, 닻과 닻 주머니, 흘수선의 눈금과 만재흘수선, 계선줄 구멍."""
    k = lambda *a: rnd("hull", name, *a); H = lambda t, z, s, off=0.: on_hull(F, L, B, t, z, s, off)
    for s in (-1, 1):
        for i, h in enumerate(S["holes"]):      # 구멍의 아래 귀에서 흐른 옅은 녹
            if h[4] in "ro" and h[2] < 9.6 and h[1] < .8 * L and k("w", s, i) < .6: smear(m, F, L, B, (h[0] + .4 + .5 * k("o", s, i)) / L, h[2] - .02, s, .35 + .4 * k("ww", s, i), .8 + 1.4 * k("h", s, i), (RUN, EARS, THIN)[int(k("t", s, i) * 2.99)], RUST if k("c", s, i) < .5 else SOOT, .25 + .3 * k("a", s, i))
        if B > 18.5:      # 닻이 스치는 자리의 검은 판
            V = [(121.6, 125.8, 6.5), (121.9, 125.2, 5.), (122.3, 124.8, 3.5), (122.8, 124.4, 2.2)]
            for (a, b, z1), (c, d, z0) in zip(V[:-1], V[1:]): m.quad([H(c / L, z0, s, .03), H(d / L, z0, s, .03), H(b / L, z1, s, .03), H(a / L, z1, s, .03)], "paint_color", hull_normal(F, L, B, .93, z0, s), tint=(.02, .02, .024))
        t, z = .93, 6.6; c = H(t, z, s); n = hull_normal(F, L, B, t, z, s); u = H(t + .004, z, s) - H(t - .004, z, s); u = u / np.linalg.norm(u); v = np.cross(n, u); v = v if v[2] > 0 else -v; N = 20      # 닻 주머니: 어두운 타원과 두꺼운 테
        for i in range(N): a, b = 2 * math.pi * i / N, 2 * math.pi * (i + 1) / N; e = lambda g, r, o: c + (u * math.cos(g) * .5 + v * math.sin(g) * .62) * r + n * o; m.quad([e(a, 0, .015), e(a, 1, .015), e((a + b) / 2, 1, .015), e(b, 1, .015)], "plastic_dark", n); m.quad([e(a, 1, .02), e(b, 1, .02), e(b, 1.12, .12), e(a, 1.12, .12)], "hull_white", n + u * math.cos(a) + v * math.sin(a)); m.quad([e(a, 1.12, .12), e(b, 1.12, .12), e(b, 1.28, .0), e(a, 1.28, .0)], "hull_white", n + u * math.cos(a) + v * math.sin(a))
        an = dict(mat="steel_gray", tint=(.2, .2, .22)); g = lambda x_, y_, o=.16: c + u * x_ + v * y_ + n * o; m.beam(g(0, .35), g(0, -1.25), .2, .16, **an); m.beam(g(-.75, -1.3), g(.75, -1.3), .3, .24, **an)      # 닻: 자루, 팔, 두 갈퀴
        for d in (-1, 1): m.quad([g(d * .42, -1.35, .3), g(d * .92, -1.3, .28), g(d * .7, -.2, .3), g(d * .55, -.35, .32)], "steel_gray", n, tint=(.2, .2, .22)); m.beam(g(d * .68, -1.3), g(d * .64, -.3), .16, .12, **an)
        smear(m, F, L, B, t, z - 1.1, s, 1.2, 2.8, PIPE, RUST, .45)
        for i, x in enumerate(np.arange(.05 * L, .9 * L, 9.)): smear(m, F, L, B, x / L, 1.3, s, 9., 1.1, CURTAIN if i % 2 else THIN, (.5, .5, .42), .28)      # 물가의 찌든 띠
        for t in (.045, .5, .92):      # 흘수의 눈금: 20cm마다. 물 위로 나온 것만
            for i, w in enumerate(("56", "58", "6M", "62", "64")): glyph_on(m, F, L, B, t, .42 + .36 * i, s, w, .2, NAVY)
        line = lambda x0, x1, z0, z1, tint=NAVY: m.quad([H(x0 / L, z0, s, .02), H(x1 / L, z0, s, .02), H(x1 / L, z1, s, .02), H(x0 / L, z1, s, .02)], "paint_color", F.Y * s, tint=tint); xm = .47 * L
        for i in range(20): a, b = 2 * math.pi * i / 20, 2 * math.pi * (i + 1) / 20; e = lambda g, r: H((xm + math.cos(g) * r) / L, 1.62 + math.sin(g) * r, s, .02); m.quad([e(a, .15), e(b, .15), e(b, .18), e(a, .18)], "paint_color", F.Y * s, tint=NAVY)      # 만재흘수선
        line(xm - .27, xm + .27, 1.605, 1.635); line(xm + .55, xm + .575, 1.35, 1.9); [line(xm + .575, xm + .82, q, q + .025) for q in (1.35, 1.5, 1.62, 1.76, 1.88)]
    for t, s in FAIRLEADS:      # 계선줄 구멍: 두꺼운 타원 테
        z = LEAD_Z[t]; c = H(t, z, s, .02); n = hull_normal(F, L, B, t, z, s); u = F.X; N = 16
        for i in range(N): a, b = 2 * math.pi * i / N, 2 * math.pi * (i + 1) / N; e = lambda g, r, o: c + (u * math.cos(g) * .3 + Z * math.sin(g) * .2) * r + n * o; m.quad([e(a, 0, .0), e(a, 1, .0), e((a + b) / 2, 1, .0), e(b, 1, .0)], "plastic_dark", n); m.quad([e(a, .95, .03), e(b, .95, .03), e(b, 1.18, .09), e(a, 1.18, .09)], "steel_gray", n); m.quad([e(a, 1.18, .09), e(b, 1.18, .09), e(b, 1.4, -.02), e(a, 1.4, -.02)], "hull_white", n + u * math.cos(a) + Z * math.sin(a))


def glyph_on(m, F, L, B, t, z, s, text, height, tint):
    """선체에 붙는 작은 글자. 가운데가 t다."""
    P, w = glyphs(text, height)
    for q in triangles(P): v = [on_hull(F, L, B, t + s * (a - w / 2) / L, z + b, s, .02) for a, b in q]; m.quad([*v, v[2]], "paint_color", F.Y * s, tint=tint)


def bitts(m, F, x, y, z, ahead=True):
    """쌍기둥 계선주."""
    d = (.42, 0) if ahead else (0, .42); m.box(F, (x - .3 - d[0], x + .3 + d[0]), (y - .26 - d[1], y + .26 + d[1]), (z, z + .1), "steel_gray", faces="xXyYZ")
    for q in (-1, 1): c = (x + q * d[0], y + q * d[1]); rod(m, F.p(*c, z + .1), F.p(*c, z + .72), .15, "steel_gray", n=12); rod(m, F.p(*c, z + .72), F.p(*c, z + .78), .19, "steel_gray", n=12, caps=True)


def winch(m, F, x, y, z, w=1.7):
    """계선 윈치: 받침, 줄 감은 통, 옆의 통, 모터."""
    m.box(F, (x - .5, x + .5), (y - w / 2, y + w / 2), (z, z + .12), "steel_gray", faces="xXyYZ"); R = lambda a, b, r, mat, **k: rod(m, F.p(x, y + a, z + .62), F.p(x, y + b, z + .62), r, mat, n=16, caps=True, **k); R(-w / 2 + .3, w / 2 - .55, .3, "paint_color", tint=(.5, .45, .33)); [R(q, q + .05, .48, "steel_gray", tint=(1.3, 1.6, 1.5)) for q in (-w / 2 + .25, w / 2 - .55)]; R(-w / 2 - .25, -w / 2 + .15, .18, "steel_gray"); bbox(m, F, (x - .4, x + .4), (y + w / 2 - .45, y + w / 2), (z + .1, z + 1.), "steel_gray", r=.04, tint=(1.3, 1.6, 1.5))

def rib(m, F, L, B, S, z, x0, x1, w, sides=(-1, 1)):
    """회랑 천장의 보와 그 밑을 지나는 배관. w = 집의 반폭."""
    for s in sides:
        for x in np.arange(x0 + .9, x1 - .4, 1.9): y = hull(L, B, x / L, z - .2)[1] - .14; m.box(F, (x - .05, x + .05), (min(s * w, s * y), max(s * w, s * y)), (z - .24, z), "hull_white", faces="xXz")
        for d, r, tint in ((.35, .05, (.9, .9, .9)), (.55, .03, (.75, .3, .25)), (.72, .03, (.9, .9, .9))): rod(m, F.p(x0 + .3, s * (w + d), z - .3), F.p(x1 - .3, s * (w + d), z - .3), r, "hull_white", n=5, tint=tint)


def raft(m, F, x, s, y, z):
    """고무보트: 검은 두 튜브, 주황 바닥, 받침."""
    for o in (-.72, .72): rod(m, F.p(x, s * y + o, z + .75), F.p(x + 4.4, s * y + o, z + .75), .3, "plastic_dark", n=10, caps=True); rod(m, F.p(x + 4.4, s * y + o, z + .75), F.p(x + 5.6, s * y + o * .1, z + .95), .3, "plastic_dark", n=10, r1=.24, caps=True)
    for a, b, k in ((0, 4.4, .72), (4.4, 5.5, .4)): m.quad([F.p(x + a, s * y - .72, z + .45), F.p(x + b, s * y - k, z + .5), F.p(x + b, s * y + k, z + .5), F.p(x + a, s * y + .72, z + .45)], "paint_color", -Z, tint=ORANGE); [m.quad([F.p(x + a, s * y + o * .9, z + .25), F.p(x + b, s * y + o * k, z + .4), F.p(x + b, s * y + o * k * 1.3, z + .62), F.p(x + a, s * y + o * 1.0, z + .6)], "paint_color", F.Y * o, tint=ORANGE) for o in (-1, 1)]
    bbox(m, F, (x + 1.2, x + 2.2), (s * y - .3, s * y + .3), (z + .8, z + 1.5), "plastic_dark", r=.05); bbox(m, F, (x - .5, x + .05), (s * y - .28, s * y + .28), (z + .7, z + 1.5), "plastic_dark", r=.06); [m.box(F, (x + q, x + q + .12), (s * y - .8, s * y + .8), (z, z + .45), "steel_gray") for q in (.8, 3.4)]


def deck_gear(m, F, L, B, S, name):
    """갑판의 장비: 회랑 천장의 보와 배관, 계선주와 윈치, 양묘기, 구명뗏목 통, 구명부환, 소화전 함, 탐조등, 창닦이. 걷는 길(뱃전을 따른 통로)은 비운다."""
    main, H, decks = S["main"], S["H"], S["decks"]; fx, fz, rise = S["fore"]; fore_z = lambda x: fz + rise * max(0., (x - fx) / (L - fx)) ** 1.5; ba, bb, bw = S["bridge"]; roof = main + decks * H + 2.85; big = B > 18.5
    for z, a, b in S["plates"]:
        for bx in [*[(h[0], h[1], h[2], main + k * H) for k, h in enumerate(S["house"])], *[(c[0], c[1], c[2], c[3]) for c in S["cases"]]]:
            lo, hi = max(a, bx[0]), min(b, bx[1])
            if hi - lo > 3 and bx[3] < z - 1. and z - bx[3] < 9 and B / 2 - bx[2] > 1.2: rib(m, F, L, B, S, z, lo, hi, bx[2])
    for x in (fx + 2., fx + 12.): [bitts(m, F, x, s * (hull(L, B, x / L, fore_z(x))[1] - 1.1), fore_z(x)) for s in (-1, 1)]
    for s in (-1, 1):      # 양묘기와 닻줄, 고물의 윈치
        x = .885 * L; winch(m, F, x, s * 1.9, fore_z(x), 1.5); [m.beam(F.p(x + .5 + i * .32, s * (1.9 + i * .03), fore_z(x) + .62 - .035 * i), F.p(x + .5 + (i + 1) * .32, s * (1.9 + (i + 1) * .03), fore_z(x) + .62 - .035 * (i + 1)), .13 if i % 2 else .05, .05 if i % 2 else .13, "steel_gray", tint=(.7, .55, .45)) for i in range(14)]
        winch(m, F, 4.2, s * 3., main, 2.)
        for x in (7., 9.5): bitts(m, F, x, s * (hull(L, B, x / L, main + 1)[1] - 2.2), main)
    buoy = [(34.9, 2), (52., 1), (64., 2), (74., 2), (90., 3)] if big else [(33., 1), (53., 2), (66., 1), (72., 3), (14., 2)]
    for s in (-1, 1):
        for x, k in buoy: z = main + (k - 1) * H + .95; lifebuoy(m, F, x, s * (hull(L, B, x / L, z)[1] - .02 if rim(S, L, x) > z or not big else B / 2), z if rim(S, L, x) > z - .6 else rim(S, L, x) + .5, s)
        for x in np.arange(57., 100. if big else 74., 9.):      # 집 벽의 소화전 함과 수밀문
            w = S["house"][0][2]
            for k in range(3 if big else 2): z = main + k * H; y = s * (w + .1); bbox(m, F, (x - .3, x + .3), (min(y, y + s * .2), max(y, y + s * .2)), (z + .5, z + 1.15), "paint_color", r=.02, tint=(.6, .03, .02)); m.box(F, (x + 1.2, x + 2.), (min(s * w, s * (w + .05)), max(s * w, s * (w + .05))), (z + .15, z + 2.), "laminate_white"); m.rect(F, (x + 1.45, x + 1.75), (z + 1.3, z + 1.7), s * (w + .055), "window_far", s)
        rafts = [(62.5 + i * 1.7, B / 2 - 1.1, main + 2 * H + .1) for i in range(3)] if big else [(11.8 + i * 1.7, B / 2 - 1.1, 10.9) for i in range(5)]      # 구명뗏목 통
        for x, y, z in rafts: rod(m, F.p(x, s * y, z + .55), F.p(x + 1.35, s * y, z + .55), .36, "plastic_white", n=14, caps=True); [m.box(F, (x + q, x + q + .06), (s * y - .37, s * y + .37), (z, z + .5), "steel_gray", faces="xXyY") for q in (.25, 1.05)]
        G = Frame(F.p(bb, 0, 0), F.Y[:2], F.X[:2])      # 창닦이와 탐조등
        for y in np.arange(1.4, bw - 1, 2.7): m.beam(G.p(s * y, .05, roof - .62), G.p(s * y + .55, .05, roof - 1.35), .03, .02, "plastic_dark")
        p = lambda q, v=0.: F.p(bb - q, s * (bw - 1.4), roof + .55 + v); rod(m, p(.8), p(.8, .9), .05, "hull_white", n=8); rod(m, p(.95, 1.05), p(.5, 1.), .24, "hull_white", n=14, caps=True); rod(m, p(.499, 1.), p(.49, 1.), .2, "mirror", n=14, caps=True)
        if S["raft"]: raft(m, F, S["raft"][0], s, S["raft"][2], S["raft"][1])
        if not big:      # 구명정 사이의 사다리와 고물 집의 바깥 계단
            for x in (29.3, 38.2): [bar(m, F.p(x, s * (B / 2 - 1.7) + o, main + .1), F.p(x, s * (B / 2 - 1.7) + o, main + 2.7), .05) for o in (-.25, .25)]; [bar(m, F.p(x, s * (B / 2 - 1.7) - .25, main + q), F.p(x, s * (B / 2 - 1.7) + .25, main + q), .03) for q in np.arange(.4, 2.6, .35)]
    for x, Lb, w, z, paint, y in (S["boats"] if S["davit"] == "bay" else []):      # 칸 속: 윈치, 발판과 난간, 수직 사다리, 배관
        for s in (-1, 1):
            iw = 6.2; m.box(F, (x - .4, x + Lb + .5), (min(s * iw, s * (iw + .7)), max(s * iw, s * (iw + .7))), (z + 2.2, z + 2.26), "steel_gray"); fence(m, [F.p(x - .4, s * (iw + .68), z + 2.26), F.p(x + Lb + .5, s * (iw + .68), z + 2.26)], h=.9); winch(m, F, x + Lb * .5, s * (iw + .5), z - .5, .9)
            for c in (x + .13 * Lb, x + .87 * Lb): bbox(m, F, (c - .4, c + .4), (s * 6.6 - .35, s * 6.6 + .35), (z + 3.1, z + 3.9), "steel_gray", r=.04, tint=(1.5, 1.5, 1.5)); m.beam(F.p(c, s * 6.3, z + 1.4), F.p(c, s * 7.6, z + 3.9), .14, .14, "hull_white"); rod(m, F.p(c + .3, s * 6.4, z + 4.2), F.p(c + .3, s * 9.2, z + 4.2), .06, "steel_gray", n=6)
            [bar(m, F.p(x - .7, s * (iw + .1), z - .5 + q), F.p(x - .7, s * (iw + .5), z - .5 + q), .03) for q in np.arange(.3, 4.6, .33)]; [bar(m, F.p(x - .7, s * (iw + o), z - .5), F.p(x - .7, s * (iw + o), z + 4.3), .045) for o in (.1, .5)]
    if big:      # 고무보트를 내리는 접이식 기중기와 차양 걸이
        for s in (-1, 1): x, y = 13.6, s * 7.6; rod(m, F.p(x, y, 8.68), F.p(x, y, 11.4), .42, "hull_white", n=14); bbox(m, F, (x - .6, x + .6), (y - .5, y + .5), (11.4, 12.4), "hull_white", r=.04); m.beam(F.p(x, y, 12.2), F.p(x + 3.4, y, 13.3), .32, .4, "hull_white"); m.beam(F.p(x + 3.4, y, 13.3), F.p(x + 6.2, y, 12.5), .24, .3, "hull_white"); rod(m, F.p(x + 6.2, y, 12.5), F.p(x + 6.2, y, 11.4), .02, "steel_gray", n=4); m.beam(F.p(x + 4., s * 3., 11.4), F.p(x + 8.2, s * 3., 14.2), .3, .2, "hull_white"); m.beam(F.p(x + 1., s * 3., 11.4), F.p(x + 5.2, s * 3., 13.8), .3, .2, "hull_white")
    else: rod(m, F.p(15., 0, 13.2), F.p(15., 0, 15.1), .3, "hull_white", n=12); m.beam(F.p(15.6, 0, 15.2), F.p(8.4, 0, 14.9), .4, .5, "steel_gray"); bbox(m, F, (14.4, 15.8), (-.5, .5), (14.9, 15.9), "steel_gray", r=.05); fence(m, [F.p(5.7, -6.2, 13.26), F.p(5.7, 6.2, 13.26)], h=1.); [fence(m, [F.p(5.7, s * 6.2, 13.26), F.p(19.8, s * 6.2, 13.26)], h=1.) for s in (-1, 1)]
    a = S["cases"][0]; aft_face(m, F, a[0], a[2], main, 2.6, 0)


def lettering(m, F, L, B, name, latin):
    """선체의 글자: 두 현측의 큰 학교 이름(글자마다 자리를 띄운다), 이물 양쪽의 이름, 고물의 이름과 선적항. 교표는 넣지 않는다."""
    from shapely.affinity import translate
    S = SPECS[name + "호"]; T = [*np.linspace(0, .72 * L, 8), *(.72 * L + .28 * L * i / 26 for i in range(1, 27))]; text, c, gap, z, h = S["name"]
    def side(text, height, x, z, s, tint=NAVY):
        """x = 글의 가운데(고물에서 잰 m), z = 글의 밑. 밖에서 보아 왼쪽에서 오른쪽으로 읽힌다(좌현은 이물 쪽이 왼쪽이다)."""
        P, w = glyphs(text, height); P = translate(P, -w / 2, 0)
        for a, b in zip(T[:-1], T[1:]):      # 선체는 단면 사이가 평평하다. 단면에서 글자를 잘라야 꺾인 자리에서 선체에 묻히지 않는다
            u0, u1 = sorted(((a - x) * s, (b - x) * s)); g = P.intersection(box(u0, -9, u1, 9))
            if not g.is_empty: [m.quad([on_hull(F, L, B, (x + s * u) / L, z + v, s, .03) for u, v in q], "paint_color", F.Y * s, tint=tint) for q in quads(g)]
    for s in (-1, 1):
        for i, ch in enumerate(text): side(ch, h, c + s * (i - (len(text) - 1) / 2) * gap, z, s, S["blue"])
        x, zb = S["bow"]; side(name, 1.25, x, zb, s, (.02, .02, .025)); side(latin, .62, x, zb - 1.1, s, (.02, .02, .025))
    for text, h, z in ((name, 1.15, 4.9 if B > 18.5 else 6.4), (latin, .55, 4. if B > 18.5 else 5.5), ("부산", .6, 2.9 if B > 18.5 else 4.5)):      # 고물의 평평한 면. 뒤에서 보면 왼쪽이 좌현이다
        P, w = glyphs(text, h)
        for q in quads(P): m.quad([F.p(hull(L, B, 0., z + v)[0] - .03, u - w / 2, z + v) for u, v in q], "paint_color", -F.X, tint=NAVY)


def aft_face(m, F, x, w, z, h, k):
    """거주구의 뒷벽. 층마다 물러나는 벽이 비어 있으면 종이 상자로 보인다: 닫힌 수밀문, 환기 갤러리, 배관, 소화전 함, 벽등, 케이블 받침."""
    G = Frame(F.p(x, 0, 0), -F.Y[:2], -F.X[:2]); r = lambda i: rnd("aft", round(float(F.o[0])), k, i)
    for y in ([-w + 1.6] if k == 0 else [-w + 1.6, 1.1]):
        bbox(m, G, (y - .5, y + .5), (0, .07), (z + .1, z + 2.0), "hull_white", r=.03); bbox(m, G, (y - .4, y + .4), (.07, .085), (z + .25, z + 1.85), "hull_white", r=.01); rod(m, G.p(y + .3, .12, z + 1.), G.p(y + .3, .12, z + 1.25), .02, "steel_chrome", n=6); [m.box(G, (y - .56, y - .48), (0, .1), (z + q, z + q + .12), "steel_gray", faces="xXYzZ") for q in (.45, 1.5)]; m.box(G, (y - .6, y + .6), (0, .35), (z + 2.15, z + 2.19), "hull_white"); stain(m, G, (y - .6, y + .6), (z + .05, z + 1.1), THIN, RUST, .3, y=.09)
    for i, y in enumerate((w - 1.9, -w * .35)):
        bbox(m, G, (y - .55, y + .55), (0, .06), (z + 1.35, z + 2.15), "hull_white", r=.01); m.rect(G, (y - .48, y + .48), (z + 1.42, z + 2.08), .062, "plastic_dark", 1)
        for q in np.arange(z + 1.44, z + 2.02, .085): m.quad([G.p(y - .48, .1, q), G.p(y + .48, .1, q), G.p(y + .48, .064, q + .06), G.p(y - .48, .064, q + .06)], "hull_white", G.Y + Z * .5)
        stain(m, G, (y - .6, y + .6), (z + .2, z + 1.35), (THIN, EARS)[i], RUST if r(i) < .5 else SOOT, .45, y=.012)
    y = w * .5
    if k in (0, 2): bbox(m, G, (y - .32, y + .32), (0, .24), (z + .3, z + 1.05), "paint_color", r=.015, tint=(.42, .03, .02))
    rod(m, G.p(w - .5, .1, z), G.p(w - .5, .1, z + h - .1), .045, "hull_white", n=8); rod(m, G.p(w - .72, .08, z), G.p(w - .72, .08, z + h - .1), .025, "hull_white", n=6); m.beam(G.p(-w + .3, .07, z + h - .35), G.p(w - .3, .07, z + h - .35), .05, .1, "steel_gray")
    for y in (-w * .7, w * .1): m.box(G, (y - .12, y + .12), (0, .16), (z + h - .55, z + h - .42), "steel_gray"); m.flat(G, (y - .1, y + .1), (.02, .14), z + h - .551, "led", -1, group="emit")


def lifebuoy(m, F, x, y, z, s):
    """난간에 건 구명부환: 주황 고리에 흰 띠 넷."""
    N, M = 20, 8; G = Frame(F.p(x, y, 0), F.X[:2] * s, F.Y[:2] * s)
    for i in range(N):
        a, b = 2 * math.pi * i / N, 2 * math.pi * (i + 1) / N
        for j in range(M): c, d = 2 * math.pi * j / M, 2 * math.pi * (j + 1) / M; q = lambda g, h: G.p(math.cos(g) * (.3 + .07 * math.cos(h)), .07 + .07 * math.sin(h), z + math.sin(g) * (.3 + .07 * math.cos(h))); nr = lambda g, h: (G.X * math.cos(g) + Z * math.sin(g)) * math.cos(h) + G.Y * math.sin(h); m.quad([q(a, c), q(b, c), q(b, d), q(a, d)], "paint_color", nr((a + b) / 2, (c + d) / 2), normals=[nr(a, c), nr(b, c), nr(b, d), nr(a, d)], tint=(.85, .85, .82) if i % 5 == 0 else ORANGE)


def gangway(m, F0, g, z0, z1, name=""):
    """현문 사다리를 부두 높이(z0)에서 갑판(z1)까지 놓는다. g = ship()이 돌려준 값의 gang. 디딤판, 알루미늄 옆보, 기둥과 줄 난간, 아래 끝의 바퀴, 배 이름을 적은 천."""
    a, b = np.array(g["a"]), np.array(g["b"]); d = b - a; Ln = float(np.hypot(*d)); G = Frame((a[0], a[1], 0), d); w = g["w"] / 2; at = lambda u: z0 + (z1 - z0) * u / Ln; n = round(Ln / .3)
    m.quad([G.p(0, -w, z0 - .12), G.p(Ln, -w, z1 - .12), G.p(Ln, w, z1 - .12), G.p(0, w, z0 - .12)], "steel_gray", -Z)
    for i in range(n): u = Ln * (i + .5) / n; m.box(G, (u - .13, u + .13), (-w, w), (at(u) - .03, at(u)), "alu_silver", faces="xXZ")
    for s in (-1, 1):
        m.beam(G.p(0, s * w, z0 - .05), G.p(Ln, s * w, z1 - .05), .22, .05, "alu_silver")
        for h, r in ((1.05, .025), (.55, .012)): rod(m, G.p(0, s * w, z0 + h), G.p(Ln, s * w, z1 + h), r, "alu_silver" if h > 1 else "plastic_white", n=6)
        for u in np.linspace(.05, Ln - .05, 9): rod(m, G.p(u, s * w, at(u)), G.p(u, s * w, at(u) + 1.05), .022, "alu_silver", n=6)
        rod(m, G.p(.1, s * w - .06, z0 - .02), G.p(.1, s * w + .06, z0 - .02), .12, "plastic_dark", n=12, caps=True)
    if name:
        s = 1; P, tw = glyphs(name, .34); u0, u1 = Ln * .18, Ln * .82; q = lambda u, h, y: G.p(u, w * s + y, at(u) + h); m.quad([q(u0, .12, .02), q(u1, .12, .02), q(u1, 1., .02), q(u0, 1., .02)], "paint_color", G.Y * s, tint=CLOTH); m.quad([q(u0, .12, -.02), q(u1, .12, -.02), q(u1, 1., -.02), q(u0, 1., -.02)], "paint_color", -G.Y * s, tint=CLOTH); k = min(1., (u1 - u0 - .4) / tw)
        for r, o in ((1, .03), (-1, -.03)):
            for t in triangles(P): v = [q((u0 + u1) / 2 + r * (x - tw / 2) * k, .56 + (y - .17) * k, o) for x, y in t]; m.quad([*v, v[2]], "paint_color", G.Y * r, tint=(.88, .9, .92))
