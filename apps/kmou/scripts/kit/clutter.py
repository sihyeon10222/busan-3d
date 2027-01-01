"""사람이 쓰는 흔적: 노트북, 책 더미, 컵, 가방, 겉옷, 종이, 상자. 원점은 놓인 면의 가운데이고(z = 0이 책상이나 바닥), 쓰는 사람은 +x 쪽에 있다.
자리는 interior의 scatter가 성기게 고른다. 가까이에서만 그린다(furniture.LODS)."""
import math

import numpy as np
from mesh import Frame, Z
from parts import bbox
from prints import cell, cover, spine
from shapes import O, grid_faces, lathe, normals, pillow, printed, tube


def p_laptop(m):
    F = Frame(O.p(.0, 0, 0), (1, 0)); bbox(m, F, (-.11, .11), (-.16, .16), (.003, .017), "alu_silver", r=.004); printed(m, (.02, -.085), (.145, -.145), .0174, cell("keyboard"), (0, 0, 1)); m.flat(O, (.035, .095), (-.05, .05), .0173, "alu_silver", 1, tint=(.75, .75, .76))
    a, b = O.p(-.11, .16, .012), O.p(-.11, -.16, .012); up = O.X * -.075 + Z * .205; n = np.cross(b - a, up); n = n / np.linalg.norm(n) * (1 if n @ O.X > 0 else -1); u0, u1, v0, v1 = cell("screen2"); q = lambda s, t, d: a + (b - a) * s + up * t + n * d
    m.quad([q(0, 0, -.006), q(1, 0, -.006), q(1, 1, -.006), q(0, 1, -.006)], "alu_silver", -n); m.quad([q(0, 0, 0), q(1, 0, 0), q(1, 1, 0), q(0, 1, 0)], "plastic_dark", n); m.quad([q(.025, .05, .0006), q(.975, .05, .0006), q(.975, .96, .0006), q(.025, .96, .0006)], "print_screen", n, uv=[(u0, v0), (u1, v0), (u1, v1), (u0, v1)]); [m.quad([q(s, 0, 0), q(s, 1, 0), q(s, 1, -.006), q(s, 0, -.006)], "alu_silver", (b - a) * (s - .5)) for s in (0, 1)]; m.quad([q(0, 1, 0), q(1, 1, 0), q(1, 1, -.006), q(0, 1, -.006)], "alu_silver", up)


def flat_book(m, F, x, y, z, k, open_=False):
    u0, u1, v0, v1 = spine(k); a0, a1, b0, b1 = cover(k); d = dict(mat="print_books"); X, Y = x / 2, y / 2; m.quad([F.p(-X, -Y, z[1]), F.p(X, -Y, z[1]), F.p(X, Y, z[1]), F.p(-X, Y, z[1])], hint=Z, uv=[(a0, b0), (a1, b0), (a1, b1), (a0, b1)], **d); m.quad([F.p(-X, Y, z[0]), F.p(X, Y, z[0]), F.p(X, Y, z[1]), F.p(-X, Y, z[1])], hint=F.Y, uv=[(u0, v1), (u0, v0), (u1, v0), (u1, v1)], **d)
    for P, n in (([(-X, -Y), (X, -Y)], -F.Y), ([(X, -Y), (X, Y)], F.X), ([(-X, -Y), (-X, Y)], -F.X)): m.quad([F.p(*P[0], z[0] + .001), F.p(*P[1], z[0] + .001), F.p(*P[1], z[1] - .001), F.p(*P[0], z[1] - .001)], "paint_color", n, tint=(.72, .69, .6))


def p_books_pile(m):
    z = 0.
    for i, (t, a, w, d) in enumerate(((.034, .1, .26, .19), (.024, -.12, .25, .18), (.03, .3, .24, .17), (.018, -.05, .21, .15))): flat_book(m, Frame(O.p(.01 * i, -.006 * i, 0), (math.cos(a), math.sin(a))), w, d, (z, z + t), 17 * i + 5); z += t


def p_notebook(m):
    """펼친 공책과 펜."""
    F = Frame(O.p(0, 0, 0), (math.cos(.12), math.sin(.12)))
    for s in (-1, 1): Q = np.array([[F.p(x, s * y, .003 + .009 * math.sin(min(1, y / .06) * math.pi * .8)) for y in np.linspace(0, .18, 6)] for x in (-.125, .125)]); N = normals(Q); N = N if N[0, 2] @ Z > 0 else -N; u0, u1, v0, v1 = cell("a4_0" if s < 0 else "a4_3"); grid_faces(m, Q, N, "print_paper", np.array([[(u0 + (u1 - u0) * (1 - t if s > 0 else t), v) for t in np.linspace(0, 1, 6)] for v in (v1, v0)]))
    tube(m, [F.p(.09, .02, .017), F.p(-.03, .08, .017)], .0045, "paint_color", 6, tint=(.04, .08, .3))


def p_papers(m):
    for i, (x, y, a, k) in enumerate(((0, 0, .06, "a4_1"), (.03, -.05, -.2, "a4_2"), (-.03, .12, .35, "a4_3"))): F = Frame(O.p(x, y, 0), (math.cos(a), math.sin(a))); printed(m, (.148, -.148), (.105, -.105), .001 + i * .0012, cell(k), (0, 0, 1), F=F)


def p_mug(m): lathe(m, (0, 0, 0), [(.0, 0), (.034, 0), (.039, .006), (.04, .092), (.036, .093), (.035, .07), (0, .07)], "porcelain", 14); tube(m, [O.p(0, .038, .075), O.p(0, .066, .07), O.p(0, .064, .03), O.p(0, .038, .022)], .0045, "porcelain", 6, .02, 3, False); lathe(m, (0, 0, .0705), [(.0345, 0), (0, .0002)], "paint_color", 12, tint=(.06, .025, .01))


def p_tumbler(m): lathe(m, (0, 0, 0), [(.0, 0), (.03, 0), (.036, .1), (.037, .17)], "plastic_seat", 14); lathe(m, (0, 0, .17), [(.039, 0), (.039, .012), (.03, .018), (0, .019)], "plastic_dark", 14)


def p_paper_cup(m): lathe(m, (0, 0, 0), [(.0, .003), (.027, .003), (.037, .1), (.039, .102), (.036, .102)], "plastic_white", 14); lathe(m, (0, 0, .03), [(.0315, 0), (.0365, .045)], "paint_color", 14, tint=(.32, .2, .1)); lathe(m, (0, 0, .1), [(.039, 0), (.039, .008), (.032, .014), (0, .013)], "plastic_dark", 14)


def p_backpack(m):
    """바닥에 기대 놓은 배낭. 색은 인스턴스가 준다."""
    w = lambda P: P + np.column_stack([.12 * P[:, 2] + .03 * np.sin(P[:, 2] * 9), .015 * np.sin(P[:, 2] * 14), 0 * P[:, 0]]); pillow(m, (-.09, .08), (-.15, .15), (0, .42), "fabric", .07, 3, (.012, 0, .0), warp=w); pillow(m, (-.135, -.07), (-.115, .115), (.03, .23), "fabric", .03, 2, (.01, 0, 0), warp=w, tint=(.8, .8, .8)); tube(m, [O.p(.05, -.03, .43), O.p(.05, -.03, .49), O.p(.05, .03, .49), O.p(.05, .03, .43)], .007, "plastic_dark", 6, .02)
    for y in (-.08, .08): tube(m, [O.p(.12, y, .4), O.p(.19, y * 1.2, .3), O.p(.13, y * 1.1, .06)], .013, "fabric", 6, .1, 4, tint=(.55, .55, .55))


def p_bag_hung(m):
    """의자 등받이에 건 가방. 원점은 의자의 자리(바닥)다."""
    pillow(m, (.225, .32), (-.15, .15), (.34, .68), "fabric", .04, 2, (.012, 0, 0)); [tube(m, [O.p(.27, y, .66), O.p(.23, y, .85), O.p(.19, y, .855)], .009, "fabric", 6, .03, 3, tint=(.7, .7, .7)) for y in (-.08, .08)]; m.side(O, (-.11, .11), (.56, .565), .3335, "steel_kick", 1)


def p_jacket(m):
    """의자 등받이에 걸친 겉옷. 원점은 의자의 자리다."""
    n = 11; S = [(.16, .5), (.165, .66), (.178, .8), (.2, .872), (.235, .872), (.262, .8), (.272, .6), (.268, .42), (.262, .34)]; Y = np.linspace(-1, 1, n); Q = np.array([[O.p(x + .012 * math.sin(y * 8 + i) * (i > 4), y * (.215 + .012 * math.sin(i * 1.7) + .02 * (i > 5)), z - .05 * abs(y) ** 3 * (i in (3, 4))) for y in Y] for i, (x, z) in enumerate(S)]); N = normals(Q); N = N if N[3, 5] @ Z > 0 else -N; uv = np.dstack(np.meshgrid(Y * .22, np.arange(len(S)) * .12)); grid_faces(m, Q, N, "fabric", uv); grid_faces(m, Q - N * .008, -N, "fabric", uv)
    for s in (-1, 1): tube(m, [O.p(.235, s * .2, .84), O.p(.285, s * .245, .6), O.p(.28, s * .235, .38)], .036, "fabric", 8, .1, 3)


def p_carton(m): from_shelving(m, (-.16, .16), (-.22, .22), (0, .3))


def from_shelving(m, x, y, z):
    from shelving import carton
    carton(m, x, y, z)


def p_cartons(m): from_shelving(m, (-.18, .18), (-.26, .26), (0, .34)); from_shelving(m, (-.15, .16), (-.2, .2), (.342, .62)); from_shelving(m, (-.17, .13), (.3, .68), (0, .27))


def p_tray(m):
    """국과 반찬을 담은 식판."""
    bbox(m, O, (-.14, .14), (-.19, .19), (0, .012), "steel_kick", r=.005)
    for x, y, r, c in ((.055, .09, .062, (.8, .79, .74)), (.055, -.085, .055, (.42, .16, .05)), (-.07, .11, .038, (.45, .1, .04)), (-.07, 0, .038, (.14, .26, .06)), (-.07, -.11, .038, (.5, .4, .15))): lathe(m, (x, y, .0125), [(r, 0), (r * .8, .012 if c[0] < .7 else .022), (0, .016 if c[0] < .7 else .03)], "paint_color", 12, tint=c)
    [tube(m, [O.p(.13, -.17 + d, .017), O.p(-.08, -.175 + d, .017)], .003, "steel_chrome", 5) for d in (0, .012)]


def p_cable(m): tube(m, [O.p(0, 0, .006)] + [O.p(.16 + .05 * math.sin(a * 1.7), .14 * math.sin(a), .006) for a in (.6, 1.6, 2.9)] + [O.p(.45, .1, .006), O.p(.62, -.02, .006)], .0045, "plastic_dark", 5, .08, 3); bbox(m, O, (.6, .85), (-.05, .0), (0, .03), "plastic_white", r=.005)
