"""북쪽 물가와 해변 길의 끝에 놓인 것: 흰 살 난간과 낮은 턱, 배 올리는 비탈의 철망, 뜬 부두로 내려가는 지붕 통로, 바위 화단과 글 새긴 돌, 회전 섬의 돌 테, 조정 배 시렁, 은빛 아치 쉼터, 콘크리트 창고, 돌 의자와 자전거 보관대, 옹벽과 긴 계단, 나무 시렁 쉼터, 갈색 난간, 넓은 콘크리트 계단.

자리는 campus/cover.json의 north에 적는다(로컬 m). 로드뷰(campus/refs/ledger-north.md)에서 본 방향과 스카이뷰의 자리로 맞췄고 치수는 어림이다.
"""
import math

import numpy as np
from mesh import Frame, Z
from parts import bbox, rnd
from shapely.geometry import LineString, Point, Polygon

WHITE, NAVY, BROWN, CONC = (1.05, 1.08, 1.1), (.02, .07, .2), (.13, .085, .065), (1.9, 1.88, 1.8)


class Site:
    """땅의 높이를 읽는 함수와 막는 선분의 그릇을 함께 들고 다닌다."""

    def __init__(self, m, ground, drape, solid, origin): self.m, self.g, self.drape, self.solid, self.o = m, ground, drape, solid, origin

    def z(self, p): return float(self.g([p])[0])

    def stop(self, *P):
        for a, b in zip(P[:-1], P[1:]): self.solid.append([a[0] - self.o[0], self.o[1] - a[1], b[0] - self.o[0], self.o[1] - b[1]])

    def walk(self, line, step):
        """줄을 step m쯤으로 나눈 (앞 점, 뒤 점, 높이 둘)."""
        l = LineString(line); n = max(1, round(l.length / step)); P = [np.array(l.interpolate(i / n, normalized=True).coords[0]) for i in range(n + 1)]; h = self.g(P); return [(P[i], P[i + 1], float(h[i]), float(h[i + 1])) for i in range(n)]


def fence(s, line, kerb=.35, panel=5):
    """물가의 흰 난간: 낮은 콘크리트 턱 위에 2.4m마다 굵은 기둥, 가는 세로살, 다섯 칸에 하나는 짙은 남색 무늬판."""
    m = s.m; w = dict(tint=WHITE)
    for i, (a, b, za, zb) in enumerate(s.walk(line, 2.4)):
        u = b - a; L = float(np.hypot(*u)); F = Frame((*a, za), u); up = lambda x, h: F.p(x, 0, h + (zb - za) * x / L)
        m.quad([up(0, -.3) + F.Y * .17, up(L, -.3) + F.Y * .17, up(L, kerb) + F.Y * .17, up(0, kerb) + F.Y * .17], "concrete_slab", F.Y, tint=CONC); m.quad([up(0, -.3) - F.Y * .17, up(L, -.3) - F.Y * .17, up(L, kerb) - F.Y * .17, up(0, kerb) - F.Y * .17], "concrete_slab", -F.Y, tint=CONC); m.quad([up(0, kerb) - F.Y * .17, up(L, kerb) - F.Y * .17, up(L, kerb) + F.Y * .17, up(0, kerb) + F.Y * .17], "concrete_slab", Z, tint=CONC)
        m.beam(up(0, kerb), up(0, kerb + 1.22), .12, .12, "paint_color", **w); [m.beam(up(0, kerb + h), up(L, kerb + h), .05, .05, "paint_color", **w) for h in (.1, 1.06)]
        if panel and i % panel == 2: n = F.Y * .025; [m.quad([up(x0, kerb + .12) + n * e, up(x1, kerb + .12) + n * e, up(x1, kerb + 1.04) + n * e, up(x0, kerb + 1.04) + n * e], "paint_color", n * e, tint=t) for x0, x1, t in ((.14, .9, NAVY),) for e in (-1, 1)]; xs = np.arange(1.05, L - .05, .2)
        else: xs = np.arange(.16, L - .05, .2)
        for x in xs: p, q = up(x, kerb + .1), up(x, kerb + 1.06); [m.quad([p - F.X * .012, p + F.X * .012, q + F.X * .012, q - F.X * .012], "paint_color", F.Y * e, **w) for e in (-1, 1)]
        s.stop(a, b)


def curb(s, line, h=.45, w=.5):
    """난간 없는 물가의 낮은 콘크리트 턱."""
    for a, b, za, zb in s.walk(line, 6.):
        F = Frame((*a, 0), b - a); L = float(np.hypot(*(b - a)))
        for y, e in ((w / 2, 1), (-w / 2, -1)): s.m.quad([F.p(0, y, za - .4), F.p(L, y, zb - .4), F.p(L, y, zb + h), F.p(0, y, za + h)], "concrete_slab", F.Y * e, tint=CONC)
        s.m.quad([F.p(0, -w / 2, za + h), F.p(L, -w / 2, zb + h), F.p(L, w / 2, zb + h), F.p(0, w / 2, za + h)], "concrete_slab", Z, tint=CONC); s.stop(a, b)


def mesh_fence(s, line, h=1.5):
    """마름모 철망 울타리. 철망은 성긴 줄로만 그린다."""
    for a, b, za, zb in s.walk(line, 2.5):
        k = dict(tint=(2.6, 2.7, 2.7)); A, B = np.array([*a, za]), np.array([*b, zb]); s.m.beam(A, A + Z * h, .06, .06, "steel_gray", **k); [s.m.beam(A + Z * v, B + Z * v, .045, .045, "steel_gray", **k) for v in (.08, h)]; n = 7
        for i in range(-3, n): t0, t1 = max(0, i / n), min(1, (i + 4) / n); v0, v1 = h * (t0 * n - i) / 4, h * (t1 * n - i) / 4; s.m.beam(A + (B - A) * t0 + Z * v0, A + (B - A) * t1 + Z * v1, .016, .016, "steel_gray", **k); s.m.beam(A + (B - A) * t0 + Z * (h - v0), A + (B - A) * t1 + Z * (h - v1), .016, .016, "steel_gray", **k)
        s.stop(a, b)


def planks(s, line, off=0.):
    """갈색 나무 난간: 1.7m마다 네모 기둥, 가로 널 셋."""
    for a, b, za, zb in s.walk(line, 1.75):
        A, B = np.array([*a, za]), np.array([*b, zb]); k = dict(tint=BROWN); s.m.beam(A - Z * .2, A + Z * 1.2, .14, .14, "paint_color", **k); [s.m.beam(A + Z * v, B + Z * v, .05, .13, "paint_color", **k) for v in (.32, .68, 1.04)]; s.stop(a, b)


def gangway(s, p, to, w=3.2, L=7.):
    """뜬 부두로 내려가는 지붕 통로: 나무 기둥 여섯과 살 지붕."""
    d = np.array(to) - np.array(p); z = s.z(p); F = Frame((*p, z), d); k = dict(tint=(.34, .2, .12)); m = s.m; m.box(F, (0, L), (-w / 2, w / 2), (-.1, .06), "concrete_slab", faces="xXyYZ", tint=(1.2, 1., .8))
    for x in (.2, L / 2, L - .2):
        for y in (-w / 2 + .15, w / 2 - .15): m.beam(F.p(x, y, 0), F.p(x, y, 2.5), .16, .16, "paint_color", **k)
    for y in (-w / 2 + .15, w / 2 - .15): m.beam(F.p(-.5, y, 2.55), F.p(L + .5, y, 2.55), .12, .2, "paint_color", **k)
    for x in np.arange(-.4, L + .5, .35): m.beam(F.p(x, -w / 2 - .3, 2.74), F.p(x, w / 2 + .3, 2.74), .07, .14, "paint_color", tint=(.3, .25, .2))
    m.box(F, (-.5, L + .5), (-w / 2 - .3, w / 2 + .3), (2.82, 2.87), "metal_panel", tint=(.42, .4, .38))


def rocks(s, line, size=.6, step=.9, lift=.12, tint=(1.5, 1.5, 1.5), seed="r"):
    """줄을 따라 놓은 자연석. 모난 덩어리마다 크기와 방향이 다르다."""
    for i, (a, b, za, _) in enumerate(s.walk(line, step)):
        r = lambda j: rnd(seed, round(a[0], 1), round(a[1], 1), i, j); t = r(0) * 3.14; c = (a + b) / 2; h = size * (.55 + .5 * r(1)); rx, ry = size * (.6 + .35 * r(2)), size * (.42 + .25 * r(3)); F = Frame((*c, za - .15), (math.cos(t), math.sin(t))); n = 7; base = [(math.cos(2 * math.pi * (j + .3 * r(j + 4)) / n) * rx, math.sin(2 * math.pi * (j + .3 * r(j + 4)) / n) * ry) for j in range(n)]; top = [(x * .62 + .1 * rx * (r(j + 20) - .5), y * .62) for j, (x, y) in enumerate(base)]; hs = [h * (.8 + .35 * r(j + 30)) + .15 for j in range(n)]; c_ = F.p(0, 0, h + .18); g = .8 + .35 * r(50)
        for j in range(n):
            k = (j + 1) % n; A, B, C, D = F.p(*base[j], 0), F.p(*base[k], 0), F.p(*top[k], hs[k]), F.p(*top[j], hs[j]); s.m.quad([A, B, C, D], "rock", (A + B) / 2 - F.o, tint=tuple(v * g for v in tint)); s.m.quad([D, C, c_, c_], "rock", Z, tint=tuple(v * g for v in tint))


def rubble(s, line, h=1.05):
    """자연석을 모르타르로 쌓은 낮은 벽. 벽면이 조금 눕고 윗선이 들쭉날쭉하다."""
    for i, (a, b, za, zb) in enumerate(s.walk(line, 1.1)):
        F = Frame((*a, 0), b - a); L = float(np.hypot(*(b - a))); t = lambda j: h * (.86 + .28 * rnd("rubble", j)); p, q = za + t(i), zb + t(i + 1)
        for e in (-1, 1): s.m.quad([F.p(0, .3 * e, za - .3), F.p(L, .3 * e, zb - .3), F.p(L, .2 * e, q), F.p(0, .2 * e, p)], "rock", F.Y * e, tint=(1.7, 1.7, 1.66))
        s.m.quad([F.p(0, -.2, p), F.p(L, -.2, q), F.p(L, .2, q), F.p(0, .2, p)], "rock", Z, tint=(1.5, 1.5, 1.45)); s.stop(a, b)


def parapet(s, line, h=.75):
    """굽은 경사로의 흰 난간벽과 그 위의 쇠 난간(해사대학관 정면의 양옆)."""
    for a, b, za, zb in s.walk(line, 1.6):
        F = Frame((*a, 0), b - a); L = float(np.hypot(*(b - a))); k = dict(tint=(1.36, 1.36, 1.36))
        for e in (-1, 1): s.m.quad([F.p(0, .14 * e, za - .6), F.p(L, .14 * e, zb - .6), F.p(L, .14 * e, zb + h), F.p(0, .14 * e, za + h)], "stucco", F.Y * e, **k)
        s.m.quad([F.p(0, -.14, za + h), F.p(L, -.14, zb + h), F.p(L, .14, zb + h), F.p(0, .14, za + h)], "stucco", Z, **k); s.stop(a, b); c = dict(tint=(1.1, 1.0, .8)); s.m.beam(F.p(0, 0, za + h), F.p(0, 0, za + h + .5), .035, .035, "steel_gray", **c); [s.m.beam(F.p(0, 0, za + h + v), F.p(L, 0, zb + h + v), .035, .035, "steel_gray", **c) for v in (.25, .5)]


def retain(s, line, z, drop, out, side):
    """길의 바깥을 받치는 콘크리트 축대. 지형의 삼각망은 4m라 단을 만들지 못해 벽을 out만큼 밖에 세우고 그 사이를 윗면으로 덮는다. side = 벽이 서는 쪽(줄의 왼쪽이 1)."""
    g = LineString(line).offset_curve(out * side, join_style="mitre"); P = [np.array(q[:2], float) for q in line]; Q = [np.array(q[:2], float) for q in g.coords]; k = dict(tint=(1.5, 1.46, 1.36))
    for p, q, a, b in zip(P, P[1:], Q, Q[1:]):
        F = Frame((*a, 0), b - a); L = float(np.hypot(*(b - a))); n = F.Y if np.dot(F.Y[:2], a - p) > 0 else -F.Y; s.m.quad([(*p, z), (*q, z), (*b, z), (*a, z)], "concrete_slab", Z, **k)
        for x0 in np.arange(0, L, 6.): x1 = min(L, x0 + 5.96); s.m.quad([F.p(x0, 0, z - drop), F.p(x1, 0, z - drop), F.p(x1, 0, z), F.p(x0, 0, z)], "concrete_slab", n, **k)


def rockbed(s, ring, stone, face):
    """자연석을 두른 화단과 그 위의 배 모양 바위(글은 옮기지 않는다)."""
    R = Polygon(ring); z = float(np.mean(s.g(ring))); s.drape(R.buffer(-.3), "lawn", lift=.28, tint=(1, 1, 1)); rocks(s, [*ring, ring[0]], .75, .95, seed="bed"); rocks(s, [*R.buffer(-1.1).exterior.coords], .5, 1.6, seed="bed2"); F = Frame((*stone, z + .35), face); m = s.m; n = 18
    for k, (u0, u1, v0, v1, w) in enumerate(((-.95, .95, 0, .75, .42), (-2.3, 2.5, .6, 2.05, .36))):      # 받침돌, 배 모양의 몸돌
        up = lambda u: v1 - (.0 if k == 0 else .5 * math.sin(math.pi * (u - u0) / (u1 - u0)) - .28 * ((u - u0) / (u1 - u0)) ** 3); lo = lambda u: v0 + (0 if k == 0 else .55 * abs(2 * (u - u0) / (u1 - u0) - 1) ** 2.6)
        U = np.linspace(u0, u1, n + 1)
        for a, b in zip(U[:-1], U[1:]):
            for y, e in ((w, 1), (-w, -1)): m.quad([F.p(a, y, lo(a)), F.p(b, y, lo(b)), F.p(b, y * .7, up(b)), F.p(a, y * .7, up(a))], "concrete_smooth", F.Y * e, tint=(.72, .74, .77))
            m.quad([F.p(a, -w * .7, up(a)), F.p(b, -w * .7, up(b)), F.p(b, w * .7, up(b)), F.p(a, w * .7, up(a))], "concrete_smooth", Z, tint=(.8, .82, .85)); m.quad([F.p(a, -w, lo(a)), F.p(b, -w, lo(b)), F.p(b, w, lo(b)), F.p(a, w, lo(a))], "concrete_smooth", -Z, tint=(.5, .5, .5))
        for u, e in ((u0, -1), (u1, 1)): m.quad([F.p(u, -w, lo(u)), F.p(u, w, lo(u)), F.p(u, w * .7, up(u)), F.p(u, -w * .7, up(u))], "concrete_smooth", F.X * e, tint=(.7, .72, .75))
    s.stop(*ring, ring[0])


def roundel(s, c, r):
    """회전 섬: 화강석 경계석, 그 안쪽의 네모난 작은 돌 띠, 잔디."""
    P = Point(*c); s.drape(P.buffer(r).difference(P.buffer(r - .22)), "curb", lift=.16, tint=(1.3, 1.3, 1.3)); s.drape(P.buffer(r - .22).difference(P.buffer(r - .95)), "paver", lift=.15, tint=(1., 1., 1.)); s.drape(P.buffer(r - .95).difference(P.buffer(r - 1.1)), "curb", lift=.2, tint=(1.3, 1.3, 1.3)); s.drape(P.buffer(r - 1.1), "lawn", lift=.2); z = s.z(c); C = [np.array([c[0] + math.cos(t) * r, c[1] + math.sin(t) * r]) for t in np.linspace(0, 2 * math.pi, 41)]
    for a, b in zip(C[:-1], C[1:]): za, zb = s.z(a), s.z(b); s.m.quad([(*a, za - .15), (*b, zb - .15), (*b, zb + .16), (*a, za + .16)], "curb", np.array([*((a + b) / 2 - c), 0]), tint=(1.3, 1.3, 1.3))


def rack(s, p, along, L=9.5, tiers=2):
    """조정 배를 얹은 쇠파이프 시렁. 배는 희고 긴 것이 층마다 둘."""
    F = Frame((*p, s.z(p)), along); m = s.m; k = dict(tint=(2.6, 2.65, 2.7))
    for x in np.linspace(0, L, 4):
        for y in (0, 1.5): m.beam(F.p(x, y, 0), F.p(x, y, 2.3), .05, .05, "steel_gray", **k)
        for v in (.8, 1.55, 2.3): m.beam(F.p(x, 0, v), F.p(x, 1.5, v), .05, .05, "steel_gray", **k)
    for y in (0, 1.5): m.beam(F.p(0, y, 2.3), F.p(L, y, 2.3), .05, .05, "steel_gray", **k)
    for t in range(tiers):
        for y in (.4, 1.1): hull(m, F.at(L / 2, y, .87 + t * .75), L + 1.6, .27, .3, (.95, .95, .93))
    c = [F.p(x, y, 0)[:2] for x, y in ((0, 0), (L, 0), (L, 1.5), (0, 1.5), (0, 0))]; s.stop(*c)


def hull(m, F, L, w, h, tint):
    """가늘고 긴 배의 몸: 양 끝이 뾰족하다."""
    X = np.linspace(-L / 2, L / 2, 13); r = lambda x: w * max(.06, 1 - (2 * abs(x) / L) ** 2.2)
    for a, b in zip(X[:-1], X[1:]):
        for e in (-1, 1): m.quad([F.p(a, 0, .0), F.p(b, 0, .0), F.p(b, e * r(b), h * .6), F.p(a, e * r(a), h * .6)], "ship_paint", F.Y * e - Z * .6, tint=tint); m.quad([F.p(a, e * r(a), h * .6), F.p(b, e * r(b), h * .6), F.p(b, 0, h), F.p(a, 0, h)], "ship_paint", F.Y * e * .4 + Z, tint=tint)


def arbour(s, p, along, L=6.2, D=3.6):
    """은빛 쉼터: 아치꼴 지붕과 끝으로 갈수록 넓어지는 다리 넷, 밑에 나무 의자 둘."""
    F = Frame((*p, s.z(p)), along); m = s.m; k = dict(tint=(1.15, 1.2, 1.25)); A = [(L * i / 12, 2.55 + .62 * math.sin(math.pi * i / 12)) for i in range(13)]
    s.drape(Polygon([F.p(x, y, 0)[:2] for x, y in ((-.4, -.4), (L + .4, -.4), (L + .4, D + .4), (-.4, D + .4))]), "paver", lift=.1, tint=(1, 1, 1))
    for (x0, z0), (x1, z1) in zip(A[:-1], A[1:]):
        for e, d in ((1, .0), (-1, -.12)): m.quad([F.p(x0, -.3, z0 + d), F.p(x1, -.3, z1 + d), F.p(x1, D + .3, z1 + d), F.p(x0, D + .3, z0 + d)], "metal_panel", Z * e, **k)
        for y, e in ((-.3, -1), (D + .3, 1)): m.quad([F.p(x0, y, z0 - .28), F.p(x1, y, z1 - .28), F.p(x1, y, z1 + .03), F.p(x0, y, z0 + .03)], "metal_panel", F.Y * e, **k)
    for x, e in ((0, 1), (L, -1)):
        for y in (0, D):
            for (z0, w0), (z1, w1) in (((0, .32), (1.6, .36)), ((1.6, .36), (2.6, .95))): q = [F.p(x, y - .1, z0), F.p(x + e * w0, y - .1, z0), F.p(x + e * w1, y - .1, z1), F.p(x, y - .1, z1)]; m.quad(q, "metal_panel", -F.Y, **k); m.quad([v + F.Y * .2 for v in q], "metal_panel", F.Y, **k); m.quad([q[1], q[1] + F.Y * .2, q[2] + F.Y * .2, q[2]], "metal_panel", F.X * e, **k); m.quad([q[0], q[0] + F.Y * .2, q[3] + F.Y * .2, q[3]], "metal_panel", -F.X * e, **k)
    for y in (.7, D - 1.1): bbox(m, F, (1., L - 1.), (y, y + .42), (.38, .46), "concrete_slab", r=.01, tint=(1.3, .85, .5)); [m.box(F, (x - .05, x + .05), (y + .05, y + .37), (.1, .38), "steel_gray", faces="xXyY") for x in (1.3, L - 1.3)]


def shed(s, p, along, L=8., D=5., H=3.3, door=(.95, .28, .03)):
    """흰 콘크리트 창고: 앞이 깊게 들어가고 주황 문과 작은 문."""
    F = Frame((*p, s.z(p)), along); m = s.m; k = dict(tint=(1.3, 1.32, 1.34)); m.box(F, (0, L), (0, D), (-.5, H), "stucco", faces="xXyZ", **k); m.wall(F, (0, L), (-.5, H), D, [(.35, L - .35, 0, H - .5)], "stucco", **k); m.reveal(F, (.35, L - .35, 0, H - .5), (D - 1.3, D), "stucco", **k); m.rect(F, (.35, L - .35), (0, H - .5), D - 1.3, "stucco", 1, tint=(1.05, 1.15, 1.2)); m.rect(F, (L * .52, L * .52 + 2.3), (.05, 2.2), D - 1.27, "paint_color", 1, tint=door); m.rect(F, (L * .28, L * .28 + 1.), (.05, 2.2), D - 1.27, "plastic_white", 1, tint=(.85, .8, .68)); s.stop(*[F.p(x, y, 0)[:2] for x, y in ((0, 0), (L, 0), (L, D), (0, D), (0, 0))])


def bench(s, p, along):
    """통돌 의자: 굵은 돌 다리 둘에 두꺼운 상판."""
    F = Frame((*p, s.z(p)), along); k = dict(tint=(1.5, 1.48, 1.42)); bbox(s.m, F, (-1.5, 1.5), (-.28, .28), (.34, .5), "stone_sill", r=.02, **k); [bbox(s.m, F, (x - .3, x + .3), (-.24, .24), (0, .34), "stone_sill", r=.02, **k) for x in (-1.1, 1.1)]


def bikes(s, p, along, L=4.2):
    """자전거 보관대: 초록빛 굽은 지붕과 기둥 둘."""
    F = Frame((*p, s.z(p)), along); m = s.m; A = [(-.2 + 2. * i / 6, 1.95 + .42 * math.sin(math.pi * (.15 + .7 * i / 6))) for i in range(7)]
    for (y0, z0), (y1, z1) in zip(A[:-1], A[1:]): [m.quad([F.p(0, y0, z0 + d), F.p(L, y0, z0 + d), F.p(L, y1, z1 + d), F.p(0, y1, z1 + d)], "glass_panel", Z * e, tint=(.5, 1.3, 1.)) for e, d in ((1, 0), (-1, -.02))]
    for x in (.3, L - .3): m.beam(F.p(x, .1, 0), F.p(x, .1, 2.15), .07, .07, "steel_gray", tint=(1.5, 1.5, 1.5)); m.beam(F.p(x, .1, 2.15), F.p(x, 1.7, 2.2), .05, .05, "steel_gray", tint=(1.5, 1.5, 1.5))
    for x in np.arange(.5, L - .2, .45): m.beam(F.p(x, .6, 0), F.p(x, .6, .55), .03, .03, "steel_gray", tint=(2, 2, 2)); m.beam(F.p(x, .6, .55), F.p(x, 1.3, .3), .03, .03, "steel_gray", tint=(2, 2, 2))


def bulwark(s, line, top, stair):
    """높은 콘크리트 옹벽과 그 앞을 오르는 긴 계단. top = 점마다 벽 위의 높이(땅에서 m), stair = 계단이 시작하는 끝에서 벽을 따라 오르는 길이(m)."""
    m = s.m; l = LineString(line); n = max(2, round(l.length / 1.5)); P = [np.array(l.interpolate(i / n, normalized=True).coords[0]) for i in range(n + 1)]; g = s.g(P); H = np.interp(np.linspace(0, 1, n + 1), np.linspace(0, 1, len(top)), top); k = dict(tint=(1.5, 1.46, 1.36))
    for i in range(n):
        a, b = P[i], P[i + 1]; F = Frame((*a, 0), b - a); L = float(np.hypot(*(b - a))); lo, h0, h1 = min(g[i], g[i + 1]) - 1., g[i] + H[i], g[i + 1] + H[i + 1]; back = -.45
        m.quad([F.p(0, 0, lo), F.p(L, 0, lo), F.p(L, 0, h1), F.p(0, 0, h0)], "concrete_slab", F.Y, **k); m.quad([F.p(0, back, h0), F.p(L, back, h1), F.p(L, 0, h1), F.p(0, 0, h0)], "concrete_slab", Z, **k); m.quad([F.p(0, back, h0 - 2.5), F.p(L, back, h1 - 2.5), F.p(L, back, h1), F.p(0, back, h0)], "concrete_slab", -F.Y, **k)
    for i, e in ((0, -1), (n, 1)): d = (P[1] - P[0]) if i == 0 else (P[n] - P[n - 1]); F = Frame((*P[i], 0), d); m.side(F, (-.45, 0), (g[i] - 1, g[i] + H[i]), 0, "concrete_slab", e, **k)
    s.stop(*P); a, b = P[-1], np.array(l.interpolate(l.length - stair).coords[0]); F = Frame((*a, s.z(a)), b - a, None); out = F.Y if F.Y[:2] @ (np.array(line[1]) - np.array(line[0]))[::-1] * 1 > -9e9 else F.Y
    q = Frame((*P[0], 0), P[1] - P[0]).Y; out = q; rise = float(np.interp((l.length - stair) / l.length, np.linspace(0, 1, len(top)), top)); N = round(rise / .17); w = 1.5; st = dict(tint=(1.75, 1.72, 1.64)); X = F.X; z0 = s.z(a); at = lambda x, y, z: np.array([*a, z0]) + X * x + out * y + Z * z
    for i in range(N):
        x0, x1, z = stair * i / N, stair * (i + 1) / N, rise * (i + 1) / N; m.quad([at(x0, .02, z), at(x1, .02, z), at(x1, w, z), at(x0, w, z)], "concrete_slab", Z, **st); m.quad([at(x0, .02, z - rise / N), at(x0, w, z - rise / N), at(x0, w, z), at(x0, .02, z)], "concrete_slab", -X, **st); m.quad([at(x0, w, -1), at(x1, w, -1), at(x1, w, z), at(x0, w, z)], "concrete_slab", out, **k)
    rail = dict(tint=(2.6, 2.7, 2.8))
    for y in (.1, w - .08):
        for v in (.5, 1.): m.beam(at(0, y, v + .17), at(stair, y, rise + v), .045, .045, "steel_gray", **rail)
        for x in np.linspace(0, stair, max(2, round(stair / 1.4))): m.beam(at(x, y, rise * x / stair), at(x, y, rise * x / stair + 1.05), .04, .04, "steel_gray", **rail)
    return at(stair, w / 2, rise), out


def uphill(s, p, q, w=1.5):
    """비탈을 곧게 오르는 콘크리트 계단과 난간. p에서 q까지 땅의 높이를 따른다."""
    p, q = np.asarray(p, float), np.asarray(q, float); z0, z1 = (p[2] if len(p) > 2 else s.z(p)), s.z(q[:2]) + .05; d = q[:2] - p[:2]; L = float(np.hypot(*d)); F = Frame((*p[:2], z0), d); N = max(3, round(abs(z1 - z0) / .18)); st = dict(tint=(1.75, 1.72, 1.64)); m = s.m; r = z1 - z0
    for i in range(N): x0, x1, z = L * i / N, L * (i + 1) / N, r * (i + 1) / N; m.box(F, (x0, x1), (-w / 2, w / 2), (z - 1.1, z), "concrete_slab", faces="xyYZ", **st)
    for y in (-w / 2, w / 2):
        for v in (.5, 1.): m.beam(F.p(0, y, v), F.p(L, y, r + v), .045, .045, "steel_gray", tint=(2.6, 2.7, 2.8))
        for x in np.linspace(0, L, max(2, round(L / 1.5))): m.beam(F.p(x, y, r * x / L), F.p(x, y, r * x / L + 1.02), .04, .04, "steel_gray", tint=(2.6, 2.7, 2.8))


def pergola(s, p, along, L=8.4, D=3.):
    """나무 시렁 쉼터: 기둥 열, 촘촘한 살 지붕, 뒤쪽의 긴 의자."""
    F = Frame((*p, s.z(p)), along); m = s.m; k = dict(tint=(.27, .24, .21)); s.drape(Polygon([F.p(x, y, 0)[:2] for x, y in ((-.5, -.5), (L + .5, -.5), (L + .5, D + .5), (-.5, D + .5))]), "paint_color", lift=.1, tint=(.14, .1, .08))
    for x in np.linspace(0, L, 5):
        for y in (0, D): m.beam(F.p(x, y, 0), F.p(x, y, 2.5), .16, .16, "paint_color", **k)
    for y in (0, D): m.beam(F.p(-.6, y, 2.58), F.p(L + .6, y, 2.58), .12, .18, "paint_color", **k)
    for x in np.arange(-.5, L + .6, .28): m.beam(F.p(x, -.6, 2.74), F.p(x, D + .6, 2.74), .06, .14, "paint_color", tint=(.16, .12, .1))
    for v in np.arange(1.9, 2.45, .14): m.beam(F.p(0, D, v), F.p(L, D, v), .04, .06, "paint_color", **k)
    bbox(m, F, (.3, L - .3), (D - .75, D - .3), (.4, .47), "paint_color", r=.01, tint=(.24, .12, .06)); [m.box(F, (x - .05, x + .05), (D - .7, D - .35), (.05, .4), "paint_color", faces="xXyY", **k) for x in (.6, L / 2, L - .6)]


def terrace(s, a, b, n, tread=.45, rise=.16):
    """길에서 터로 오르는 넓은 콘크리트 계단. a~b가 맨 아랫단, 왼쪽(a에서 b를 볼 때)으로 오른다."""
    a, b = np.asarray(a, float), np.asarray(b, float); z = min(s.z(a), s.z(b)); d = b - a; L = float(np.hypot(*d)); F = Frame((*a, z), d)
    for i in range(n): m = s.m; m.box(F, (-.3 * i, L), (-tread * n - .5, -tread * i), (rise * i - .6, rise * (i + 1)), "concrete_slab", faces="xXYZ", tint=(1.6, 1.55, 1.42))


def northside(m, ground, drape, solid, origin, N):
    """campus/cover.json의 north에 적은 것을 차례로 짓는다."""
    s = Site(m, ground, drape, solid, origin)
    for l in N["fences"]: fence(s, l)
    for l in N["curbs"]: curb(s, l)
    for l in N["meshes"]: mesh_fence(s, l)
    for l in N["planks"]: planks(s, l)
    for p, q in N["gangways"]: gangway(s, p, q)
    for q in N["rockbeds"]: rockbed(s, q["ring"], q["stone"], q["along"])
    for l in N["rubble"]: rubble(s, l)
    for l in N["parapets"]: parapet(s, l)
    for q in N["retains"]: retain(s, q["line"], q["z"], q["drop"], q["out"], q["side"])
    for c, r in N["roundels"]: roundel(s, c, r)
    for f, k in ((rack, "racks"), (arbour, "arbours"), (shed, "sheds"), (bench, "benches"), (bikes, "bikes"), (pergola, "pergolas")):
        for p, d, *L in N[k]: f(s, p, d, *L)
    for q in N["bulwarks"]:
        top, _ = bulwark(s, q["line"], q["top"], q["stair"])
        if q.get("up"): uphill(s, top, q["up"])
    for a, b, n in N["terraces"]: terrace(s, a, b, n)
    for p in N["pits"]: drape(Point(*p).buffer(.8, cap_style="square"), "lawn", lift=.06)
    return {k: len(v) for k, v in N.items() if isinstance(v, list)}
