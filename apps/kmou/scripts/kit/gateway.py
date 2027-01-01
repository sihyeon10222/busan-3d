"""진입 방파제길의 물건과 앵커탑. 모두 로드뷰(2025년 11월, panoid 1202714826, 1202714885, 1202714919, 1202714931)를 보고 지었다. 자리표는 lib/causeway.py의 u, v다.

벽화의 그림은 본뜨지 않고 같은 갈래(물결 띠, 꽃, 갈매기, 무지개, 네모 타일 그림)를 새로 그렸다. 글귀와 학교의 상징 그림은 옮기지 않는다.
"""
import math

import numpy as np
import shapely
from causeway import CANAL, EDGE, GATE, GATE_V, N, PLAZA, RAIL, SEA, SPLIT, START, U, WALK, WALL, WATER, at, strip
from letters import glyphs, plate, write
from mesh import Frame, Z
from parts import bbox
from rotary import TOWER
from shapely.affinity import rotate, scale, translate
from shapely.geometry import Point, Polygon, box

WHITE, YELLOW = "paint_road_white", "paint_road_yellow"
SILVER = dict(tint=(1.15, 1.16, 1.18))


def solid(m, P, F, y0, y1, mat, **k):
    """(x, z) 다각형을 y0~y1로 밀어낸 덩어리."""
    for y, o in ((y1, 1), (y0, -1)): plate(m, F, P, y, mat, o, **k)
    for g in getattr(P, "geoms", [P]):
        for R in (g.exterior, *g.interiors):
            c = np.array(R.coords); s = (1 if R.is_ccw else -1) * (1 if R is g.exterior else -1)
            for a, b in zip(c[:-1], c[1:]): d = b - a; m.quad([F.p(a[0], y0, a[1]), F.p(b[0], y0, b[1]), F.p(b[0], y1, b[1]), F.p(a[0], y1, a[1])], mat, (F.X * d[1] - Z * d[0]) * s, **k)


def mums(m, c, r, tint, seed, n=70):
    """국화 한 포기: 반구에 고르게 흩은 꽃송이와 그 속의 잎. c = 반구의 가운데."""
    c = np.array(c); m.cyl(Frame((*c[:2], c[2]), (1, 0)), (0, 0), (-r * .9, -r * .3), r * .7, "paint_color", n=7, caps="Z", tint=(.06, .1, .03)); rng = np.random.default_rng(seed)
    for i in range(n):
        h = 1 - (i + .5) / n * 1.15; f = i * 2.39996 + rng.uniform(-.2, .2); q = math.sqrt(max(0., 1 - h * h)); o = np.array([math.cos(f) * q, math.sin(f) * q, h]); q = c + o * np.array([r, r, r * .76]) * rng.uniform(.9, 1.06)
        e = np.cross(o, (.3, .2, .9)); e /= np.linalg.norm(e); g = np.cross(o, e); w = r * rng.uniform(.15, .21) * math.sqrt(70 / n); m.quad([q - e * w, q - g * w, q + e * w, q + g * w], "paint_color", o, tint=tuple(v * rng.uniform(.72, 1.1) for v in tint))


def tower(m, z, block, disc):
    """앵커탑: 높이 13m의 네모 기둥이 자루이고, 머리에 구멍 난 둥근 덩이, 기둥에 글자판 일곱, 아래에 두꺼운 닻의 두 팔이 벌어져 선다. 섬에는 밝은 돌바닥과 네 덩이의 낮은 향나무, 방파제 쪽 가장자리에 붉은 꽃 화분."""
    c = np.array(TOWER); W = dict(tint=(1.32, 1.32, 1.32)); disc(c, 10.9, z - .4, z + .16, "curb", tint=(1.2, 1.2, 1.2)); disc(c, 10.6, z, z + .19, "stone_sill", tint=(1.25, 1.22, 1.15)); disc(c, 2.9, z, z + .75, "stucco", **W)
    F = Frame((*c, z + .7), (N[0], N[1])); arm = [(0, 1.2), (.7, 2.5), (1.5, 2.72), (2.15, 3.2), (2.65, 4.05), (2.9, 5.1), (2.55, 5.55), (2.6, 6.45), (3.6, 7.85), (4.5, 6.05), (4.15, 5.6), (4.12, 4.6), (3.95, 3.4), (3.5, 1.9), (2.4, 1.1)]      # 로드뷰 1202714942에서 섬의 지름(21.8m)에 견줘 읽은 팔
    for s in (-1, 1):
        g = Polygon([(s * x, v) for x, v in arm]).buffer(0); solid(m, g.buffer(.12).buffer(-.12), F, -.62, .62, "stucco", **W); solid(m, g.buffer(-.28), F, -.84, .84, "stucco", **W)      # 가운데가 도톰한 팔
    hull = Polygon([(-2.6, 0), (2.6, 0), (3.5, .8), (4.7, 1.45), (4.7, 1.95), (-4.7, 1.95), (-4.7, 1.45), (-3.5, .8)]); solid(m, hull, F, -1.25, 1.25, "stucco", **W); solid(m, box(-4.8, 1.95, 4.8, 2.12), F, -1.35, 1.35, "stucco", **W)      # 팔을 받치는 배 모양의 몸
    solid(m, Polygon([(-.86, 0), (.86, 0), (.68, 11.), (-.68, 11.)]), F, -.9, .9, "stucco", **W); solid(m, box(-1.02, 10.7, 1.02, 11.2), F, -.95, .95, "stucco", **W)
    solid(m, Point(0, 12.05).buffer(.92, quad_segs=10).difference(Point(0, 12.2).buffer(.36, quad_segs=8)), F, -.62, .62, "stucco", **W)
    face = Frame(F.o, -F.X[:2], -F.Y[:2])      # 글자판은 들어오는 쪽에만 있다. 위에서부터 韓國海洋大學校(로드뷰 1202714942). 학교 쪽 면은 민무늬다(로드뷰 1202714996)
    for k, c_ in enumerate("校學大洋海國韓"): y = 3.75 + k * .98; m.box(face, (-.37, .37), (.85, .95), (y, y + .74), "metal_panel", faces="xXYzZ", tint=(.2, .22, .25)); g, w = glyphs(c_, .6); plate(m, face, translate(g, -w / 2, y + .07), .965, "paint_white", 1, tint=(1.3, 1.3, 1.3))
    for a in np.arange(4) * math.pi / 2 + math.atan2(U[1], U[0]) + math.pi / 4:      # 네 덩이의 향나무
        g = Point(c).buffer(9.9, quad_segs=14).difference(Point(c).buffer(5.6, quad_segs=10)).intersection(Polygon([c, *[c + 30 * np.array([math.cos(a + d), math.sin(a + d)]) for d in np.linspace(-.6, .6, 9)]])).buffer(-.3).buffer(.3); top = z + .72; ring = np.array(g.exterior.coords)
        for t in shapely.get_parts(shapely.constrained_delaunay_triangles(g)): q = [(*p, top) for p in t.exterior.coords[:3]]; m.quad([*q, q[2]], "soil", Z, tint=(.42, .62, .25))
        for p, q in zip(ring[:-1], ring[1:]): d = q - p; m.quad([(*p, z + .1), (*q, z + .1), (*q, top), (*p, top)], "soil", np.array([d[1], -d[0], 0.]) * (1 if g.exterior.is_ccw else -1), tint=(.3, .46, .18))
    for k, a in enumerate(np.linspace(-1.25, 1.25, 27) + math.atan2(-U[1], -U[0])):      # 섬 앞쪽에 늘어놓은 국화 화분
        p = c + 10.2 * np.array([math.cos(a), math.sin(a)]); G = Frame((*p, z + .18), (1, 0)); tint = ((.82, .74, .66), (.72, .24, .05), (.84, .8, .74), (.66, .3, .46), (.78, .52, .08))[(k * 7 + k // 3) % 5]; m.cyl(G, (0, 0), (0, .27), .17, "paint_white", n=8)
        mums(m, (*p, z + .5), .29, tint, k)
    block(TOWER, 3.)


def main_gate(m, z, block, draw):
    """정문(로드뷰 1202716242와 1202714726, 스카이뷰): 꽃 섬에 거꾸로 선 층층 받침 위로 배 모양의 흰 판이 길을 가로지르고, 그 위에 얇은 판 열두 장이 계단처럼 어긋나며 바다 쪽으로 15.8m까지 오른다.
    꼭대기에서 줄 네 가닥이 바다 쪽 끝을 잡고, 뭍 쪽은 굵은 띠로 꺾여 내려와 학교 이름이 붙은 층층 벽과 경비실에 닿는다.
    자리표: s = 받침에서 바다 쪽(-v)으로, t = 길을 따라 학교 쪽으로."""
    c0 = at(GATE, GATE_V); h = z(at(GATE, GATE_V - 6)); W = dict(tint=(1.5, 1.5, 1.52)); G_ = dict(tint=(.95, .97, 1.02)); F = Frame((*c0, h), -N, U); flat = Frame(F.o, F.X[:2], -F.Y[:2])
    leaf = lambda s0, s1, d, p=.8: Polygon([(s0 + (s1 - s0) * (1 - math.cos(a)) / 2, d * abs(math.sin(a)) ** p * (1 if a < math.pi else -1)) for a in np.linspace(0, 2 * math.pi, 41)[:-1]])
    def slab(P, z0, z1, mat="stucco", **k):
        """위에서 본 다각형 P(s, t)를 z0~z1로 쌓는다."""
        k = k or W; c = np.array(P.exterior.coords); ccw = P.exterior.is_ccw
        for t in shapely.get_parts(shapely.constrained_delaunay_triangles(P)):
            q = np.array(t.exterior.coords[:3])
            for zz, n in ((z1, Z), (z0, -Z)): v = [F.p(x, y, zz) for x, y in q]; m.quad([*v, v[2]], mat, n, **k)
        for a, b in zip(c[:-1], c[1:]): d = b - a; n = (F.X * d[1] - F.Y * d[0]) * (1 if ccw else -1); m.quad([F.p(*a, z0), F.p(*b, z0), F.p(*b, z1), F.p(*a, z1)], mat, n, **k)
    for k, w in enumerate((1.05, 1.15, 1.3, 1.5, 1.75, 2.05, 2.4)): y = .45 + k * .74; slab(leaf(-w, w, w * 1.15), y, y + .5); slab(leaf(-w * .88, w * .88, w), y + .5, y + .74, **G_)      # 받침: 위로 갈수록 넓다
    # 배 모양의 판과 바다 쪽으로 가늘어지는 끝
    deck = lambda s0, s1, d: Polygon([*[(x, d * math.sin(math.pi * min(1, max(0, (x - s0) / 26.)) ** .8) ** .7 if x < s0 + 24 else max(.9, 2.2 - (x - s0 - 24) * .14)) for x in np.linspace(s0, s1, 40)], *[(x, -(d * math.sin(math.pi * min(1, max(0, (x - s0) / 26.)) ** .8) ** .7 if x < s0 + 24 else max(.9, 2.2 - (x - s0 - 24) * .14))) for x in np.linspace(s1, s0, 40)]]).buffer(0)
    slab(deck(-11.5, 20.5, 4.6), 5.75, 6.7); slab(deck(-11.5, 20.5, 4.6).buffer(-.7), 5.5, 5.75, **G_)
    # 층층의 판: 로드뷰의 화소에서 읽은 양 끝(s)과 윗면의 높이
    for (a, b, y), (a1, b1, y1) in zip(FINS, [*FINS[1:], (6.9, 8.2, 16.3)]):
        d = 1. + (4.2 - 1.) * (16.2 - y) / 8.7; slab(leaf(a, b, d, .62), y - .3, y)
        slab(leaf(max(a, a1) + .25 if a1 > a else a + .3, min(b, b1) - .25, d * .8, .62), y, y1 - .3, **G_)
        slab(leaf(a + .12, b - .12, d * .96, .62), y - .42, y - .3, "metal_panel", tint=(.62, .64, .68))      # 판 밑의 그늘진 골
    slab(leaf(6.6, 8.4, 1.05, 1.), 15.8, 16.2)
    for (a, y), e in (((7.2, 13.9), 12.4), ((7.7, 14.9), 17.6)):
        for q in (-.55, .55): m.beam(F.p(a, q, y), F.p(e, q * 1.5, 6.7), .17, .17, "paint_white")
    # 뭍 쪽: 굵은 띠가 꺾여 내려온다(앞뒤로 한 줄씩). 그 사이와 바깥은 층층이 안으로 들어가는 벽이다
    path = [(-7.5, 6.7), (-9.3, 6.66), (-10.6, 6.35), (-11.6, 5.75), (-12.6, 4.85), (-16.9, .2), (-17.3, -.3)]
    for q in (-1, 1):
        y = 4.0 * q
        for (s0, z0), (s1, z1) in zip(path, path[1:]):
            T = 1.05; d = np.hypot(s1 - s0, z1 - z0); nx, nz = (z1 - z0) / d * T, -(s1 - s0) / d * T; nx, nz = (nx, nz) if nz < 0 else (-nx, -nz)
            A = [(s0, z0), (s1, z1), (s1 + nx, z1 + nz), (s0 + nx, z0 + nz)]
            for yy, o in ((y + .55, 1), (y - .55, -1)): m.quad([F.p(a, yy, b) for a, b in A], "stucco", F.Y * o, **W)
            for (i, j), o in (((0, 1), 1), ((3, 2), -1)): m.quad([F.p(A[i][0], y - .55, A[i][1]), F.p(A[j][0], y - .55, A[j][1]), F.p(A[j][0], y + .55, A[j][1]), F.p(A[i][0], y + .55, A[i][1])], "stucco", Z * o + F.X * (-.6 * o), **W)
    rnd_ = lambda s0, s1, d: box(s0, -d, s1, d).buffer(-.9).buffer(.9, quad_segs=5)
    for k in range(8): y = k * .8; slab(rnd_(-18.3 - k * .42, -11.2 + min(k, 6) * .15, 3.1 + .06 * k), y - (.4 if k == 0 else 0), y + .56); slab(rnd_(-18.1 - k * .42, -11.3 + min(k, 6) * .15, 2.95 + .06 * k), y + .56, y + .8, **G_)
    slab(rnd_(-21.5, -9.5, 3.6), 6.4, 6.7)
    write(m, flat, "국립한국해양대학교", .6, -20.75, 4.5, y=3.62, tint=(.1, .24, .52)); [m.box(flat, (-20.6, -12.2), (3.1, 3.56), (4.2, 5.35), "stucco", faces="xXYzZ", **W)]
    # 경비실: 띠 밑의 흰 벽과 짙은 창
    m.box(F, (-11.4, -7.6), (-3.2, 3.2), (-.3, 4.1), "stucco", faces="xXyYZ", **W); m.box(F, (-7.6, -6.4), (-2.9, -.6), (-.1, 2.75), "metal_panel", faces="xXyYZ", tint=(1.1, 1.12, 1.15))
    for x0, x1, yy, o in ((-11., -8.3, -3.22, -1), (-10.8, -8.3, 3.22, 1)): m.rect(F, (x0, x1), (1.3, 2.5), yy, "window_far", o, tint=(.7, .9, .95))
    m.side(F, (-2.75, -.75), (1.05, 2.4), -6.38, "window_far", 1, tint=(.9, 1.2, 1.25)); m.rect(F, (-7.45, -6.55), (1.05, 2.4), -2.92, "window_far", -1, tint=(.9, 1.2, 1.25))
    m.box(flat, (1.8, 10.2), (1.5, 4.72), (5.82, 6.52), "metal_panel", faces="xXYzZ", tint=(.4, .42, .47)); write(m, flat, "국립한국해양대학교", .42, 3.1, 5.97, y=4.75, tint=(.45, .9, .7))      # 전광판
    # 꽃 섬: 노란 꽃과 세모꼴 안전지대, 붉은 탄력봉
    rng = np.random.default_rng(8); slab(leaf(-2.5, 2.5, 3.), -.1, .24, "curb", tint=(1.2, 1.2, 1.2)); slab(leaf(-2.3, 2.3, 2.8), .24, .4, "soil", tint=(.5, .6, .3))
    for i in range(84):      # 섬을 덮은 노란 국화 포기. 꽃섬을 나선으로 채운다
        a, r = i * 2.39996, math.sqrt((i + 6) / 90); mums(m, F.p(math.cos(a) * r * 2.15, math.sin(a) * r * 2.6, .46), .27, (.8, .56, .03) if i % 6 else (.72, .36, .03), i, 46)
    L = lambda *q: [shapely.transform(Polygon(v), lambda p: c0 - N * p[:, :1] + U * p[:, 1:]) for v in q]
    for tip, o in (((-1.6, -7.2), -1), ((.6, 7.5), 1)):      # 안쪽 세모는 차로에 닿지 않게 짧다
        A, B_ = (-2.9, 2.6 * o), (2.5, 1.9 * o); edge = lambda p, q, w=.16: Polygon([(p[0] - w, p[1]), (p[0] + w, p[1]), (q[0] + w, q[1]), (q[0] - w, q[1])])
        [draw(g, YELLOW) for g in L(*[list(edge(p, q).exterior.coords) for p, q in ((A, tip), (B_, tip))])]
        for f in np.linspace(.12, .92, 5): a, b = np.array(A) * (1 - f) + np.array(tip) * f, np.array(B_) * (1 - f) + np.array(tip) * f; [draw(g, YELLOW) for g in L([a, b, b + (0, .22), a + (0, .22)])]
        for p in (A, B_):
            for f in np.linspace(.05, .9, 5):
                q = np.array(p) * (1 - f) + np.array(tip) * f; G = Frame(F.p(*q, 0), U); m.cyl(G, (0, 0), (0, .78), .045, "paint_color", n=7, caps="Z", tint=(.72, .1, .03)); [m.cyl(G, (0, 0), (y, y + .09), .048, "paint_white", n=7) for y in (.36, .58)]
    for s, t, r in ((5.1, 22., 1), (4.1, 22., -1)):      # 차단기. 차가 드나드는 낮이라 막대를 들어 둔다
        G = F.at(s, t); bbox(m, G, (-.18, .18), (-.15, .15), (0, 1.05), "paint_color", r=.03, tint=(.6, .62, .64)); q0, q1 = G.p(0, 0, .98), G.p(r * .9, 0, 4.4); m.beam(q0, q1, .09, .06, "paint_white", tint=(1, .95, .9)); block(G.p(0, 0, 0)[:2], .35)
    # 물길 끝의 난간: 정문 밑으로 들어가는 자리
    c = [at(WATER - .4, v) for v in np.linspace(7.4, CANAL[1] + .6, 8)]; zs = [z(q) for q in c]
    for q, h_ in zip(c, zs): m.beam((*q, h_), (*q, h_ + 1.1), .07, .07, "steel_white")
    for v in (.35, .7, 1.08): [m.beam((*a, x + v), (*b, y + v), .05, .05, "steel_white") for a, b, x, y in zip(c, c[1:], zs, zs[1:])]
    [block(at(WATER - .4, v), .7) for v in np.arange(7.6, CANAL[1] + .6, 1.)]
    block(c0, 2.6); [block(at(GATE, GATE_V + v), 3.2) for v in (10., 13., 16., 19.)]


# 정문의 판 열두 장: (뭍 쪽 끝, 바다 쪽 끝, 윗면의 높이)
FINS = ((-10., 4., 7.5), (-6.4, 4.5, 8.4), (-4.2, 4.9, 9.2), (-2.5, 5.2, 9.95), (-.9, 5.5, 10.7), (.35, 5.65, 11.45), (1.6, 5.85, 12.1), (2.65, 6., 12.75), (3.6, 6.6, 13.4), (4.4, 7., 14.05), (5.4, 7.45, 14.75), (6.1, 7.9, 15.5))


def rail(m, u0, u1, v, z, heights, post, mat="steel_white", step=2., d=.05, **k):
    """곧은 난간: 기둥과 가로대. 땅의 높이는 12m마다 읽는다."""
    n = max(1, round((u1 - u0) / step)); us = np.linspace(u0, u1, n + 1); zs = [z(at(u, v)) for u in us]
    for u, h in zip(us, zs): m.beam((*at(u, v), h), (*at(u, v), h + post), d * 1.5, d * 1.5, mat, **k)
    far = max(1, round(6 / step))
    for i in range(0, n, far):
        j = min(n, i + far)
        for h in heights: m.beam((*at(us[i], v), zs[i] + h), (*at(us[j], v), zs[j] + h), d, d, mat, **k)


def parapet(m, u0, u1, z, block):
    """방파벽: 높이 1.45m, 위가 0.55m 폭의 밝은 갓. 보도 쪽 면이 조금 눕는다. 그림은 보도 쪽에만 있다."""
    v1 = EDGE - WALK; v0 = v1 - WALL; us = np.linspace(u0, u1, max(2, round((u1 - u0) / 9) + 1)); stone = dict(tint=(.84, .9, 1.02))
    for a, b in zip(us, us[1:]):
        h = [z(at(a, v1 + .6)), z(at(b, v1 + .6))]; P = lambda u, v, y, q: np.array([*at(u, v), h[q] + y]); up = np.array([*N, .12])
        m.quad([P(a, v1, -.3, 0), P(b, v1, -.3, 1), P(b, v1 - .12, 1.38, 1), P(a, v1 - .12, 1.38, 0)], "concrete_smooth", up, **stone); m.quad([P(a, v0, -1.6, 0), P(b, v0, -1.6, 1), P(b, v0, 1.38, 1), P(a, v0, 1.38, 0)], "concrete_smooth", -np.array([*N, 0.]), **stone)
        m.quad([P(a, v1 - .08, 1.45, 0), P(b, v1 - .08, 1.45, 1), P(b, v0 - .05, 1.45, 1), P(a, v0 - .05, 1.45, 0)], "paint_white", Z, tint=(.86, .88, .9)); m.quad([P(a, v1 - .08, 1.36, 0), P(b, v1 - .08, 1.36, 1), P(b, v1 - .08, 1.45, 1), P(a, v1 - .08, 1.45, 0)], "paint_white", up, tint=(.8, .82, .84)); m.quad([P(b, v1 - .1, -.2, 1), P(b, v1 - .1, 1.35, 1), P(b - .03, v1 - .1, 1.35, 1), P(b - .03, v1 - .1, -.2, 1)], "void", up)
        block(at(a, v1), at(b, v1))
    # 벽화: 보도를 걷는 사람이 보는 면. 벽의 기울기를 따라 2cm 앞에 붙인다
    rng = np.random.default_rng(5); blue = [(.05, .2, .62), (.1, .34, .7), (.28, .5, .74), (.62, .72, .8), (.03, .08, .4)]
    def face(u): h = z(at(u, v1 + .6)); return Frame((*at(u, v1 + .03 - .06), h), (-U[0], -U[1]))      # 보도에서 보아 왼쪽이 학교 쪽이다
    def put(P, u, tint, lift=.0): plate(m, face(u), P, .02 + lift, "paint_color", 1, tint=tint)
    def wave(a, b):
        for u in np.arange(a, b, .5):
            f = lambda x: .55 + .2 * math.sin((x - a) * .9); k = int(rng.integers(5)) if math.sin((u - a) * .35) > 0 else 2; put(Polygon([(0, f(u) - .1), (-.5, f(u + .5) - .1), (-.5, f(u + .5) + .1), (0, f(u) + .1)]), u, blue[k])
    def flower(u, c):
        petal = translate(scale(Point(0, 0).buffer(.17, quad_segs=4), 1, .72), .22, 0); [put(translate(rotate(petal, a, origin=(0, 0)), 0, .56), u, c) for a in range(0, 360, 72)]; put(Point(0, .56).buffer(.07, quad_segs=3), u, (.6, .42, .05), .005)
    def gull(u): put(Polygon([(-.5, .78), (-.1, .6), (.08, .52), (.22, .9), (.3, .58), (.55, .5), (.28, .44), (-.05, .46), (-.2, .58)]), u, (.72, .75, .78))
    def bow(u):
        for r, c in ((.62, (.1, .3, .7)), (.5, (.75, .55, .08)), (.38, (.6, .1, .1))): put(Point(0, .25).buffer(r, quad_segs=6).difference(Point(0, .25).buffer(r - .1, quad_segs=6)).intersection(box(-2, .25, 2, 2)), u, c)
    def tiles(u, n=4):
        put(box(-.06, .14, n * 1.25 + .01, .98), u, (.34, .3, .26))
        for i in range(n):
            sky = (.5, .44, .34) if i % 2 else (.3, .42, .52); x = i * 1.25; put(box(x, .2, x + 1.19, .92), u, sky, .006); put(Polygon([(x, .2), (x, .44), (x + .3, .6), (x + .6, .42), (x + .9, .56), (x + 1.19, .4), (x + 1.19, .2)]), u, (.14, .2, .2) if i % 2 else (.08, .2, .36), .01); put(Polygon([(x + .35, .36), (x + .8, .36), (x + .74, .28), (x + .42, .28)]), u, (.7, .7, .66), .014)
    u = u0 + 3
    for k in range(999):
        if u > u1 - 12: break
        if k % 5 == 0: wave(u, u + 11); u += 13
        elif k % 5 == 1: flower(u, (.5, .07, .06)); gull(u + 3.2); u += 6.5
        elif k % 5 == 2: tiles(u + 5); u += 8
        elif k % 5 == 3: bow(u + 1); flower(u + 3.4, (.16, .4, .72)); u += 6.5
        else: gull(u); flower(u + 2.6, (.62, .48, .06)); u += 6


def text(draw, s, u, v, size, mat, back=False, long=1.55):
    """노면 글자. 달려오는 차가 읽도록 길을 따라 늘인다. back이면 나가는 쪽 차로의 글자."""
    g, w = glyphs(s, size); g = scale(translate(g, -w / 2, 0), min(1, 2.75 / w), long, origin=(0, 0)); d, r = (-U, N) if back else (U, -N); o = at(u, v)
    draw(shapely.transform(g, lambda p: o + r * p[:, :1] + d * p[:, 1:]), mat)


def markings(draw):
    """노면의 글자와 동그란 속도 표시, 마름모. 줄과 화살표는 build_decals.py가 긋는다."""
    ring = lambda u, v, back: (draw(shapely.transform(scale(Point(0, 0).buffer(1.15), 1, 1.5).difference(scale(Point(0, 0).buffer(1.02), 1, 1.5)), lambda p: at(u, v) - N * p[:, :1] + U * p[:, 1:]), WHITE), text(draw, "30", u + (1.1 if back else -1.1), v, 1.35, WHITE, back))
    for v in (1.9, 5.5, 9.1): ring(128., v, True)
    for v in (-1.9, -5.4): ring(12., v, False)
    for u in (-90., -190., -290., -395.): [ring(u, v, False) for v in (-1.9, -5.4)]
    for u in (-130., -230.): [ring(u, v, True) for v in (1.9, 5.4)]
    text(draw, "한바다호", 118.8, -1.95, 1., WHITE); text(draw, "한나라호", 122., -1.95, 1., WHITE); text(draw, "천천히", 118.8, -5.5, 1., YELLOW); text(draw, "사람 우선", 122., -5.5, 1., YELLOW)
    text(draw, "일반 차량", -98., 1.9, .9, YELLOW, True); text(draw, "승용 차량", -98., 5.4, .9, WHITE, True); text(draw, "일반 차량", -250., 1.9, .9, YELLOW, True)
    for v in (-1.9, -5.4):
        for u in (48., -60., -215.): o = scale(Point(0, 0).buffer(1, quad_segs=1), .55, 1.5); draw(shapely.transform(o.difference(scale(o, .68, .82)), lambda p: at(u, v) - N * p[:, :1] + U * p[:, 1:]), WHITE)


def plaza(draw, m, z):
    """바다 쪽의 넓은 보행 광장: 밝은 돌 포장에 비스듬한 짙은 돌이 갈마들고, 방파제 들머리에는 동심원 무늬가 있다."""
    for u in np.arange(6., 150, 5.2): draw(Polygon([at(u, PLAZA + 1.2), at(u + 2.5, PLAZA + 1.2), at(u + 4.1, SEA - 1.4), at(u + 1.6, SEA - 1.4)]), "stone_panel", (.62, .66, .7))
    c = at(-7.5, 18.)
    for r, t in ((6.2, (.9, .5, .4)), (4.6, (.75, .76, .78)), (3., (.9, .5, .4)), (1.5, (.75, .76, .78))): draw(Point(c).buffer(r).difference(Point(c).buffer(r - .45)), "stone_panel", t)


def banks(m, z):
    """물길(동삼해수천) 양옆과 끝의 돌 둑. 없으면 땅 밑으로 물이 들여다보인다."""
    a, b = CANAL; ring = [(-43., a), (WATER, a), (WATER, b), (-43., b)]; stone = dict(tint=(1.25, 1.22, 1.15)); inner = at((WATER - 43) / 2, (a + b) / 2)
    for (u0, v0), (u1, v1) in zip(ring, [*ring[1:], ring[0]]):
        n = max(1, round(math.hypot(u1 - u0, v1 - v0) / 4)); P = [at(u0 + (u1 - u0) * i / n, v0 + (v1 - v0) * i / n) for i in range(n + 1)]; d = P[-1] - P[0]; d = d / np.hypot(*d); o = np.array([-d[1], d[0]]); o = o if (inner - P[0]) @ o > 0 else -o
        h = [z(p - o * .7) for p in P]; h = [v if np.isfinite(v) else 2.2 for v in h]; s = 0.
        for p, q, hp, hq in zip(P, P[1:], h, h[1:]):
            L = float(np.hypot(*(q - p))); A, B_ = p + o * .22, q + o * .22
            m.quad([(*A, -2.), (*B_, -2.), (*(q + o * .04), hq + .02), (*(p + o * .04), hp + .02)], "rock", np.array([*o, .05]), uv=[(s, -2.), (s + L, -2.), (s + L, hq), (s, hp)], **stone)
            m.quad([(*(p + o * .1), hp + .03), (*(q + o * .1), hq + .03), (*(q - o * .45), hq + .03), (*(p - o * .45), hp + .03)], "curb", Z, tint=(1.1, 1.1, 1.08)); s += L


def build(m, z, draw, block, disc, fence):
    """z(p) = 그려진 땅의 높이, draw(다각형, 재질, 색) = 땅에 얹기, block = 걷는 사람을 막는 원, fence(a, b) = 막는 선분."""
    tower(m, z(TOWER), block, disc); main_gate(m, z, block, draw); banks(m, z); parapet(m, START, 156., z, fence); markings(draw); plaza(draw, m, z)
    draw(strip(START, 156., EDGE - WALK, EDGE - .16), "paint_color", (.33, .09, .07))      # 붉은 보도
    w = dict(tint=(1.05, 1.05, 1.05)); rail(m, SPLIT + 24, 153., RAIL + .1, z, (.42, .82), .86, step=3., d=.06, **w); rail(m, SPLIT + 24, 158., SEA, z, (.2, .42, .64, .86, 1.08), 1.12, "alu_silver", d=.045, **SILVER)
    for a, b, v in ((SPLIT + 24, 153., RAIL + .1), (SPLIT + 24, 158., SEA), (WATER, -47., CANAL[0] - .35)): fence(at(a, v), at(b, v))
    for u in np.arange(WATER, -48, 9.):      # 물길 가의 가드레일: 낮은 콘크리트 턱 위의 물결 철판 두 줄
        e = min(u + 9., -47.); h = z(at((u + e) / 2, CANAL[0] - .6)); F = Frame((*at(u, CANAL[0] - .35), h), U); bbox(m, F, (0, e - u), (-.16, .16), (0, .32), "concrete_smooth", r=.02); [bbox(m, F, (0, e - u), (-.1, -.04), (y, y + .17), "steel_white", r=.02, tint=(.95, .97, 1.)) for y in (.5, .78)]; [m.beam(F.p(x, 0, .3), F.p(x, 0, .98), .1, .1, "steel_gray") for x in np.arange(.5, e - u, 3.)]
    rail(m, WATER + 6, -50., CANAL[1] + 5.2, z, (.5, 1.), 1.05, "wood_floor", step=2.5, d=.07, tint=(.55, .42, .35)); fence(at(WATER + 6, CANAL[1] + 5.2), at(-50., CANAL[1] + 5.2))
    for s, u in enumerate(np.arange(-415, 156, 1.)):      # 노란 겹줄 사이의 표지병
        if -46 < u < -20: continue
        if s % 2 == 0: p = at(u, 0); bbox(m, Frame((*p, z(p)), U), (-.06, .06), (-.05, .05), (0, .025), "alu_silver", r=.008)
