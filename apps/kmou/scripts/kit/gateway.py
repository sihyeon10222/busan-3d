"""진입 방파제길의 물건과 앵커탑. 모두 로드뷰(2025년 11월, panoid 1202714826, 1202714885, 1202714919, 1202714931)를 보고 지었다. 자리표는 lib/causeway.py의 u, v다.

벽화의 그림은 본뜨지 않고 같은 갈래(물결 띠, 꽃, 갈매기, 무지개, 네모 타일 그림)를 새로 그렸다. 글귀와 학교 표지는 옮기지 않는다.
"""
import math

import numpy as np
import shapely
from causeway import CANAL, EDGE, GATE, N, PLAZA, RAIL, SEA, SPLIT, START, U, WALK, WALL, WATER, at, strip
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


def tower(m, z, block, disc):
    """앵커탑: 높이 13m의 네모 기둥이 자루이고, 머리에 구멍 난 둥근 덩이, 기둥에 글자판 일곱, 아래에 두꺼운 닻의 두 팔이 벌어져 선다. 섬에는 밝은 돌바닥과 네 덩이의 낮은 향나무, 방파제 쪽 가장자리에 붉은 꽃 화분."""
    c = np.array(TOWER); W = dict(tint=(1.32, 1.32, 1.32)); disc(c, 10.9, z - .4, z + .16, "curb", tint=(1.2, 1.2, 1.2)); disc(c, 10.6, z, z + .19, "stone_sill", tint=(1.25, 1.22, 1.15)); disc(c, 2.9, z, z + .75, "stucco", **W)
    F = Frame((*c, z + .7), (N[0], N[1])); arm = [(0, 0), (2.3, .35), (3.5, 1.7), (4., 3.6), (4.05, 4.5), (4.75, 4.15), (3.95, 6.9), (2.35, 5.1), (3., 4.85), (2.85, 3.6), (2.1, 2.5), (.8, 2.2)]
    for s in (-1, 1): solid(m, Polygon([(s * x, v) for x, v in arm]).buffer(.18).buffer(-.18), F, -.75, .75, "stucco", **W)
    solid(m, Polygon([(-.86, 0), (.86, 0), (.68, 11.), (-.68, 11.)]), F, -.9, .9, "stucco", **W); solid(m, box(-1.02, 10.7, 1.02, 11.2), F, -.95, .95, "stucco", **W)
    solid(m, Point(0, 12.05).buffer(.92, quad_segs=10).difference(Point(0, 12.2).buffer(.36, quad_segs=8)), F, -.62, .62, "stucco", **W)
    for k in range(7): plate(m, F, box(-.3, 3.9 + k * .98, .3, 4.5 + k * .98), -.93, "window_far", -1, tint=(.7, .75, .8))      # 글자판은 들어오는 쪽에만 있다. 학교 쪽 면은 민무늬다(로드뷰 1202714996)
    for a in np.arange(4) * math.pi / 2 + math.atan2(U[1], U[0]) + math.pi / 4:      # 네 덩이의 향나무
        g = Point(c).buffer(9.9, quad_segs=14).difference(Point(c).buffer(5.6, quad_segs=10)).intersection(Polygon([c, *[c + 30 * np.array([math.cos(a + d), math.sin(a + d)]) for d in np.linspace(-.6, .6, 9)]])).buffer(-.3).buffer(.3); top = z + .72; ring = np.array(g.exterior.coords)
        for t in shapely.get_parts(shapely.constrained_delaunay_triangles(g)): q = [(*p, top) for p in t.exterior.coords[:3]]; m.quad([*q, q[2]], "soil", Z, tint=(.42, .62, .25))
        for p, q in zip(ring[:-1], ring[1:]): d = q - p; m.quad([(*p, z + .1), (*q, z + .1), (*q, top), (*p, top)], "soil", np.array([d[1], -d[0], 0.]) * (1 if g.exterior.is_ccw else -1), tint=(.3, .46, .18))
    for a in np.linspace(-1.25, 1.25, 27) + math.atan2(-U[1], -U[0]): p = c + 10.2 * np.array([math.cos(a), math.sin(a)]); G = Frame((*p, z + .18), (1, 0)); m.cyl(G, (0, 0), (0, .3), .2, "paint_white", n=8); m.cyl(G, (0, 0), (.3, .48), .24, "paint_color", n=7, caps="Z", tint=(.5, .03, .03) if int(a * 20) % 3 else (.55, .35, .02))
    block(TOWER, 3.)


def main_gate(m, z, block):
    """정문(로드뷰 1202714726과 1202716242): 가운데 섬의 층층 받침 위로 길이 47m의 흰 보가 길을 가로지르고, 그 위에 열두 겹의 깃이 바다 쪽으로 기울며 18m까지 오른다. 꼭대기에서 줄 네 가닥이 보의 바다 쪽 끝을 잡고, 보의 물길 쪽은 굽어 내려가 땅에 닿는다.
    자리표: s = 받침에서 바다 쪽(-v)으로, t = 길을 따라."""
    h = z(at(GATE, -2.2)); W = dict(tint=(1.34, 1.34, 1.36)); F = Frame((*at(GATE, 0), h), -N, U); leaf = lambda s0, s1, d: Polygon([(s0 + (s1 - s0) * (1 - math.cos(a)) / 2, d * math.sin(a) ** .8 if a < math.pi else -d * abs(math.sin(a)) ** .8) for a in np.linspace(0, 2 * math.pi, 29)[:-1]])
    def slab(P, z0, z1, mat="stucco", **k):
        """위에서 본 다각형 P(s, t)를 z0~z1로 쌓는다."""
        k = k or W; c = np.array(P.exterior.coords); ccw = P.exterior.is_ccw
        for t in shapely.get_parts(shapely.constrained_delaunay_triangles(P)):
            q = np.array(t.exterior.coords[:3])
            for zz, n in ((z1, Z), (z0, -Z)): v = [F.p(x, y, zz) for x, y in q]; m.quad([*v, v[2]], mat, n, **k)
        for a, b in zip(c[:-1], c[1:]): d = b - a; n = (F.X * d[1] - F.Y * d[0]) * (1 if ccw else -1); m.quad([F.p(*a, z0), F.p(*b, z0), F.p(*b, z1), F.p(*a, z1)], mat, n, **k)
    for k, (w, d) in enumerate(((1.7, 1.25), (1.9, 1.35), (2.25, 1.55), (2.7, 1.8), (3.2, 2.1), (3.9, 2.5))): slab(leaf(-w, w, d), .5 + k * .98, .5 + k * .98 + .62); slab(leaf(-w * .8, w * .8, d * .75), .5 + k * .98 + .62, .5 + (k + 1) * .98)      # 받침
    # 보: 바다 쪽은 곧게 뻗으며 가늘어지고, 물길 쪽은 굽어 내려간다. 밑면에 깃이 선다
    line = [(20., 7.35, .55, 1.1), (16., 7.4, .8, 1.5), (4., 7.55, 1.05, 2.9), (-8., 7.55, 1.1, 3.9), (-14., 7.35, 1.1, 4.1), (-18., 6.6, 1.05, 4.1), (-21.5, 5.1, 1., 3.9), (-24.5, 3., .95, 3.5), (-27., .7, .9, 3.), (-28., -.3, .9, 2.8)]
    for (s0, z0, t0, d0), (s1, z1, t1, d1) in zip(line, line[1:]):
        P = lambda s, zz, d, q: F.p(s, q * d, zz)
        for q0, q1, e0, e1, n in ((-1, 1, 0, 0, Z), (-1, 1, 1, 1, -Z)): m.quad([P(s0, z0 - e0 * t0, d0, q0), P(s1, z1 - e0 * t1, d1, q0), P(s1, z1 - e0 * t1, d1, q1), P(s0, z0 - e0 * t0, d0, q1)], "stucco", n, **W)
        for q in (-1, 1): m.quad([P(s0, z0 - t0, d0, q), P(s1, z1 - t1, d1, q), P(s1, z1, d1, q), P(s0, z0, d0, q)], "stucco", F.Y * q, **W)
    m.cyl(Frame((*(F.o + F.X * 20)[:2], h), U), (0, 0), (6.8, 7.35), 1.1, "stucco", n=12, caps="zZ", **W)
    for s in np.arange(-26.5, -9, 1.3): zz = float(np.interp(s, [-28, -27, -24.5, -21.5, -18, -14, -8], [-.3, .7, 3., 5.1, 6.6, 7.35, 7.55])); lo = max(0., zz - 2.1); [bbox(m, F.at(s, q * 3.1), (-.12, .12), (-.9, .9), (lo, zz - .9), "stucco", r=.02, **W) for q in (-1, 1) if zz > 1.6]
    # 깃: 로드뷰 두 장의 화소에서 읽은 층마다의 양 끝
    east = (2.2, 3.4, 4.3, 4.9, 5.6, 6.2, 6.8, 7.4, 8.1, 9.3, 10.3, 11.3); west = (-9.6, -7.3, -5.3, -3.5, -1.9, -.4, 1.1, 2.5, 3.9, 5.2, 6.8, 7.9)
    for k, (a, b) in enumerate(zip(west, east)):
        y = 7.95 + k * .93; d = 2.9 - k * .135; slab(leaf(a, b, d), y, y + .3)
        if k < 11: slab(leaf(a * .5 + west[k + 1] * .5 + .5, b * .5 + east[k + 1] * .5 - .7, d * .74), y + .3, y + .93, tint=(1.12, 1.13, 1.16))
    for s, (a, y) in zip((13.2, 15.2, 17.2, 19.2), ((9.3, 15.6), (9.9, 16.4), (10.5, 17.2), (11., 17.9))):
        for q in (-.5, .5): m.beam(F.p(a, q * .7, y), F.p(s, q * 1.3, 7.4), .1, .1, "steel_white")
    board = Frame(F.p(3., -2.75, 0), F.X[:2], -F.Y[:2]); bbox(m, board, (0, 9.6), (-.5, .12), (6.42, 7.34), "void", r=.02); write(m, board, "국립한국해양대학교", .5, 1.9, 6.64, y=.14, tint=(.35, .8, .6))      # 보의 바깥쪽 전광판
    # 가운데 섬: 갓돌과 노란 꽃, 앞뒤의 탄력봉. 길 양쪽의 차단기와 경비실
    isle = leaf(-1.5, 1.5, 9.); slab(isle, -.1, .22, "curb", tint=(1.2, 1.2, 1.2)); slab(isle.buffer(-.25), .22, .42, "paint_color", tint=(.42, .36, .05))
    for t in (*np.arange(-21, -10, 2.2), *np.arange(11, 20, 2.2)): G = Frame(F.p(0, t, 0), U); m.cyl(G, (0, 0), (0, .8), .045, "paint_color", n=7, caps="Z", tint=(.6, .06, .03)); [m.cyl(G, (0, 0), (y, y + .08), .048, "paint_white", n=7) for y in (.4, .6)]
    for s, t, r in ((.9, 21., 1), (-.9, 19., -1)): G = F.at(s, t); bbox(m, G, (-.18, .18), (-.15, .15), (0, 1.05), "paint_color", r=.03, tint=(.6, .62, .64)); m.beam(G.p(0, 0, .95), G.p(r * 5.6, 0, 1.0), .09, .06, "paint_white", tint=(1, .95, .9))
    G = F.at(-13.5, 6.5); bbox(m, G, (-1.5, 1.5), (-1.25, 1.25), (0, 2.5), "paint_white", r=.05, tint=(.9, .92, .94)); bbox(m, G, (-1.7, 1.7), (-1.45, 1.45), (2.5, 2.68), "metal_panel", r=.03); [m.rect(G, (-1.2, 1.2), (.95, 2.1), 1.26 * q, "window_far", q) for q in (-1, 1)]; m.side(G, (-1., 1.), (.95, 2.1), 1.51, "window_far", 1)
    block(at(GATE, 0), 3.2); [block(at(GATE, v), 1.6) for v in (25., 27.)]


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


def build(m, z, draw, block, disc, fence):
    """z(p) = 그려진 땅의 높이, draw(다각형, 재질, 색) = 땅에 얹기, block = 걷는 사람을 막는 원, fence(a, b) = 막는 선분."""
    tower(m, z(TOWER), block, disc); main_gate(m, z, block); parapet(m, START, 156., z, fence); markings(draw); plaza(draw, m, z)
    draw(strip(START, 156., EDGE - WALK, EDGE - .16), "paint_color", (.33, .09, .07))      # 붉은 보도
    w = dict(tint=(1.05, 1.05, 1.05)); rail(m, SPLIT + 24, 153., RAIL + .1, z, (.42, .82), .86, step=3., d=.06, **w); rail(m, SPLIT + 24, 158., SEA, z, (.2, .42, .64, .86, 1.08), 1.12, "alu_silver", d=.045, **SILVER)
    for a, b, v in ((SPLIT + 24, 153., RAIL + .1), (SPLIT + 24, 158., SEA), (WATER, -47., CANAL[0] - .35)): fence(at(a, v), at(b, v))
    for u in np.arange(WATER, -48, 9.):      # 물길 가의 가드레일: 낮은 콘크리트 턱 위의 물결 철판 두 줄
        e = min(u + 9., -47.); h = z(at((u + e) / 2, CANAL[0] - .6)); F = Frame((*at(u, CANAL[0] - .35), h), U); bbox(m, F, (0, e - u), (-.16, .16), (0, .32), "concrete_smooth", r=.02); [bbox(m, F, (0, e - u), (-.1, -.04), (y, y + .17), "steel_white", r=.02, tint=(.95, .97, 1.)) for y in (.5, .78)]; [m.beam(F.p(x, 0, .3), F.p(x, 0, .98), .1, .1, "steel_gray") for x in np.arange(.5, e - u, 3.)]
    rail(m, WATER + 6, -50., CANAL[1] + 5.2, z, (.5, 1.), 1.05, "wood_floor", step=2.5, d=.07, tint=(.55, .42, .35)); fence(at(WATER + 6, CANAL[1] + 5.2), at(-50., CANAL[1] + 5.2))
    for s, u in enumerate(np.arange(-415, 156, 1.)):      # 노란 겹줄 사이의 표지병
        if -46 < u < -20: continue
        if s % 2 == 0: p = at(u, 0); bbox(m, Frame((*p, z(p)), U), (-.06, .06), (-.05, .05), (0, .025), "alu_silver", r=.008)
