"""서쪽 구역의 마당에 있는 것: 공학1관 안마당의 둥근 돌바닥과 방사꼴 길, 북쪽 동 앞의 분홍빛 담, 어울림관 옆 쉼터의 지붕, 대학본부 앞의 둥근 못, 태양광 차고.

build_sights.py가 부른다. 자리는 카카오 스카이뷰에서 잰 것이고 모양은 로드뷰에서 본 것이다(campus/refs/ledger-west.md). 차고의 기둥과 쉼터 안의 걸상은 어림이다.
"""
import math

import numpy as np
from mesh import Frame, Z
from shapely.geometry import LineString, Point, Polygon
from webfmt import E0, N0

xz = lambda x, z: np.array([E0 + x, N0 - z])
GREY, PALE, PINK = (.62, .63, .68), (.95, .95, .98), (1., .86, .82)
COURT, R = xz(-352.4, 213.1), 8.1                      # 공학1관 안마당 돌바닥의 가운데와 반지름
POND = xz(-228.6, 294.)                                # 대학본부 앞 못의 가운데
U, V = np.array([.8697, .4936]), np.array([-.4936, .8697])      # 공학1관의 긴 벽을 따라 동쪽, 안마당 쪽(북)


def round_court(m, drape, ground, wall):
    """둥근 돌바닥, 가운데의 나무 자리, 세 갈래 길, 띄엄띄엄 놓은 둥근 디딤돌 줄, 낮은 걸상."""
    at = lambda u, v: COURT + U * u + V * v; z = float(ground([COURT])[0]); drape(Point(COURT).buffer(R, quad_segs=20), "paver", lift=.05, tint=GREY)
    for a, b, w in ((at(-R + .2, .6), at(-20.6, 10.6), 2.7), (at(-.4, R - .2), at(-.9, 16.6), 2.7), (at(R - .2, 1.), at(20.2, 3.4), 3.1)): drape(LineString([a, b]).buffer(w / 2, cap_style="flat"), "paver", lift=.045, tint=PALE)
    for a0, a1 in ((20, 78), (102, 142), (196, 318)):
        for a in np.arange(a0, a1, 4.6): p = COURT + (U * math.cos(math.radians(a)) + V * math.sin(math.radians(a))) * 12.8; drape(Point(p).buffer(.34, quad_segs=3), "stone_sill", lift=.05, tint=PALE)
    for r0, r1, h, mat, t in ((1.9, 1.55, .42, "stone_panel", (1.1, 1.1, 1.15)),):
        F = Frame((*COURT, 0), (1, 0)); m.cyl(F, (0, 0), (z - .2, z + h), r0, mat, n=28, tint=t); m.cyl(F, (0, 0), (z + h - .05, z + h), r0, mat, n=28, caps="Z", tint=t); m.cyl(F, (0, 0), (z + h, z + h + .02), r1, "soil", n=28, caps="Z")
        for q, rr, hh in (((0., 0.), 1.25, 1.1), ((.5, .3), .9, 1.35), ((-.4, .35), .85, 1.2)): dome(m, (*(COURT + np.array(q)), z + h), rr, hh)
    wall([tuple(COURT + np.array([math.cos(a), math.sin(a)]) * 1.9) for a in np.linspace(0, 2 * math.pi, 13)[:-1]])
    for a0, a1 in ((28, 76), (100, 150), (205, 255), (285, 335)):      # 돌바닥 가장자리의 낮은 걸상
        A = np.radians(np.linspace(a0, a1, 9)); P = [COURT + (U * math.cos(a) + V * math.sin(a)) * (R - .5) for a in A]
        for a, b in zip(P[:-1], P[1:]): d = b - a; m.box(Frame((*a, 0), d), (0, float(np.hypot(*d))), (-.2, .2), (z, z + .42), "stone_panel", faces="xXyYZ", tint=(.5, .5, .55))


def dome(m, c, r, h, mat="forest_floor", tint=(.32, .62, .3), n=12, k=4):
    """깎은 둥근 떨기나무."""
    c = np.asarray(c, float); S = [(math.cos(t) * r * (1 if t else .82), math.sin(t) * h) for t in np.linspace(0, math.pi / 2, k + 1)]; A = np.linspace(0, 2 * math.pi, n + 1); p = lambda a, s: c + np.array([math.cos(a) * s[0], math.sin(a) * s[0], s[1]]); nr = lambda a, s: (lambda v: v / np.linalg.norm(v))(np.array([math.cos(a) * s[0] / r, math.sin(a) * s[0] / r, s[1] / h + .05]))
    for a, b in zip(A[:-1], A[1:]):
        for s, t in zip(S[:-1], S[1:]): m.quad([p(a, s), p(b, s), p(b, t), p(a, t)], mat, nr((a + b) / 2, s), tint=tint, normals=[nr(a, s), nr(b, s), nr(b, t), nr(a, t)])


def pink_wall(m, ground, wall):
    """북쪽 동의 서쪽에 선 분홍빛 콘크리트 담 두 토막. 뒤의 산울타리는 build_trees.py가 심는다(cover.json의 hedges)."""
    for a, b in ((xz(-354.6, 182.5), xz(-348.5, 193.7)), (xz(-348., 194.7), xz(-342.5, 204.1))):
        d = b - a; L = float(np.hypot(*d)); F = Frame((*a, 0), d); z = float(ground([(a + b) / 2])[0]); m.box(F, (0, L), (-.15, .15), (z - .5, z + 2.45), "concrete_smooth", faces="xXyY", tint=PINK); m.box(F, (-.04, L + .04), (-.2, .2), (z + 2.45, z + 2.55), "stone_sill", faces="xXyYZ"); n = F.Y[:2] * .15; wall([tuple(a - n), tuple(b - n), tuple(b + n), tuple(a + n)])


def arbor(m, ground, wall):
    """어울림관 옆 붉은 마당의 쉼터 둘: 붉은 갈색 쇠기둥에 얹은 짙은 활 지붕(2012년 로드뷰)."""
    for c, L in ((xz(-300.6, 167.2), 9.4), (xz(-294.9, 178.), 7.6)):
        d = np.array([.43, -.90]); z = float(ground([c])[0]); F = Frame((*c, z), d); A = np.linspace(-1.02, 1.02, 9); R0 = 3.1; P = [(math.sin(a) * R0, 2.5 + math.cos(a) * R0 - 1.62) for a in A]; brown = (.3, .1, .07)
        for (y0, h0), (y1, h1), a in zip(P[:-1], P[1:], (A[:-1] + A[1:]) / 2):
            n = F.Y * math.sin(a) + Z * math.cos(a)
            for s, mat, t, o in ((1, "roof_gray", (.3, .32, .34), .06), (-1, "metal_panel", (.45, .4, .36), 0.)): m.quad([F.p(-L / 2, y0, h0 + o), F.p(L / 2, y0, h0 + o), F.p(L / 2, y1, h1 + o), F.p(-L / 2, y1, h1 + o)], mat, n * s, tint=t)
        for x in np.linspace(-L / 2 + .5, L / 2 - .5, 4):
            for y in (-1.9, 1.9): m.cyl(F, (x, y), (0, 2.75), .09, "paint_color", n=8, tint=brown); q = F.p(x, y, 0)[:2]; wall([tuple(q + np.array(v)) for v in ((-.1, -.1), (.1, -.1), (.1, .1), (-.1, .1))])
            m.beam(F.p(x, -1.9, 2.7), F.p(x, 1.9, 2.7), .09, .12, "paint_color", tint=brown)
        for x in np.linspace(-L / 2 + 1.6, L / 2 - 1.6, 3):
            for y in (-1.1, 1.1): m.box(F, (x - .8, x + .8), (y - .2, y + .2), (.38, .44), "wood_slat", faces="xXyYzZ"); [m.box(F, (x + s * .6 - .04, x + s * .6 + .04), (y - .18, y + .18), (0, .38), "paint_color", faces="xXyY", tint=(.03, .03, .035)) for s in (-1, 1)]


def pond(m, drape, ground, wall):
    """대학본부 앞 잔디 섬의 둥근 못: 푸른 바닥, 분홍 꽃띠, 그 둘레의 돌길."""
    z = float(ground([POND])[0]); F = Frame((*POND, 0), (1, 0)); ring = lambda a, b: Point(POND).buffer(b, quad_segs=14).difference(Point(POND).buffer(a, quad_segs=14)); drape(ring(4.5, 5.5), "paver", lift=.05, tint=PALE); drape(ring(2.6, 4.5), "soil", lift=.05, tint=(1., .8, .6))
    m.cyl(F, (0, 0), (z - .2, z + .42), 2.65, "stone_sill", n=32, tint=(1.15, 1.15, 1.15)); m.cyl(F, (0, 0), (z + .4, z + .42), 2.65, "stone_sill", n=32, caps="Z", tint=(1.15, 1.15, 1.15)); m.cyl(F, (0, 0), (z + .425, z + .43), 2.3, "paint_color", n=32, caps="Z", tint=(.25, .55, .75)); rng = np.random.default_rng(7)
    for i in range(130):
        a, r = rng.uniform(0, 2 * math.pi), rng.uniform(2.95, 4.3); c = POND + np.array([math.cos(a), math.sin(a)]) * r; t = [(.85, .12, .3), (.9, .45, .55), (.95, .75, .2), (.25, .42, .12)][int(rng.choice(4, p=[.35, .2, .12, .33]))]; dome(m, (*c, z + .04), rng.uniform(.14, .24), rng.uniform(.16, .28), "paint_color", t, n=5, k=2)
    wall([tuple(POND + np.array([math.cos(a), math.sin(a)]) * 2.7) for a in np.linspace(0, 2 * math.pi, 13)[:-1]])


def carports(m, ground, wall):
    """대학본부 동쪽 주차장의 태양광 차고 둘: 한쪽으로 기운 판을 굵은 기둥이 비스듬한 팔로 받친다(로드뷰 1202715897)."""
    for c in (xz(-151.1, 265.), xz(-150.9, 230.1)):
        d = np.array([.5, -.866]); L, w = 20.4, 7.2; z = float(ground([c])[0]); F = Frame((*c, z), d); lo, hi = 2.5, 4.3; n = Z * w + F.Y * (hi - lo) * -1; n = n / np.linalg.norm(n); n = n if n[2] > 0 else -n
        h = lambda y: lo + (hi - lo) * (y / w + .5)
        m.quad([F.p(-L / 2, -w / 2, lo), F.p(L / 2, -w / 2, lo), F.p(L / 2, w / 2, hi), F.p(-L / 2, w / 2, hi)], "solar_cell", n, uv=[(0, 0), (L, 0), (L, w), (0, w)]); m.quad([F.p(-L / 2, -w / 2, lo - .08), F.p(L / 2, -w / 2, lo - .08), F.p(L / 2, w / 2, hi - .08), F.p(-L / 2, w / 2, hi - .08)], "alu_silver", -n, tint=(.6, .6, .6))
        for y in np.linspace(-w / 2 + .2, w / 2 - .2, 5): m.beam(F.p(-L / 2, y, h(y) - .15), F.p(L / 2, y, h(y) - .15), .08, .12, "alu_silver")
        for x in (-7., 0., 7.):
            m.cyl(F, (x, .4), (-.3, 2.7), .22, "steel_gray", n=12, tint=(2., 2., 2.)); q = F.p(x, .4, 0)[:2]; wall([tuple(q + np.array(v)) for v in ((-.3, -.3), (.3, -.3), (.3, .3), (-.3, .3))])
            for y in (-w / 2 + .6, w / 2 - .6): m.beam(F.p(x, .4, 2.3), F.p(x, y, h(y) - .25), .16, .2, "steel_gray", tint=(2., 2., 2.))


def courtyards(m, drape, ground, wall):
    """wall = 막는 다각형의 점들(동, 북)을 받는 함수."""
    round_court(m, drape, ground, wall); pink_wall(m, ground, wall); arbor(m, ground, wall); pond(m, drape, ground, wall); carports(m, ground, wall)
