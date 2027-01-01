"""교정 가운데와 남쪽의 마당 물건: 태양광 주차장의 활꼴 지붕, 쉼터, 도서관 앞의 자연석 화단과 돌계단, 로터리의 닻, 작은 코트, 조명탑, 전봇대와 전깃줄, 볼록거울.

본 것은 campus/refs/ledger-street.md. 자리는 three의 x, z로 적는다. 되풀이되는 울타리와 바위는 원형이라 build_props.py가 놓는다(runs, rocks가 자리를 준다).
"""
import math

import numpy as np
import precinct as P
import shapely
import shoreway as S
from mesh import Frame, Z
from parts import bbox, rnd
from shapely.geometry import LineString, Polygon

xy = P.xy
WHITE = dict(mat="metal_white", tint=(.95, .96, .97))
LIB = (xy((-289.3, 160.)), xy((-243.5, 136.)))      # 도서관 본관 남쪽 벽의 두 끝
BED, STEP = (.3, 15.), (9.5, 13.7)                    # 자연석 화단의 깊이와, 화단을 가르는 돌계단의 자리(벽을 따라 잰 m)
BED_L, BED_H = 26., 1.65


def carport(m, a, b, w, z, block):
    """태양광 주차장의 지붕 하나: 폭을 따라 활처럼 휜 판, 밑의 흰 살, 가운데 줄의 굵은 기둥과 벌린 팔."""
    F = Frame((*a, z), b - a); L = float(np.hypot(*(b - a))); n = 8; eave, rise = 4.1, 1.15; h = lambda t: eave + rise * (1 - (2 * t - 1) ** 2); T = np.linspace(0, 1, n + 1); k = max(2, round(L / 5.))
    for t0, t1 in zip(T, T[1:]):
        q = [F.p(0, -w / 2 + w * t0, h(t0)), F.p(L, -w / 2 + w * t0, h(t0)), F.p(L, -w / 2 + w * t1, h(t1)), F.p(0, -w / 2 + w * t1, h(t1))]; m.quad([v + Z * .12 for v in q], "solar_cell", Z); m.quad(q, "metal_white", -Z, tint=(.5, .52, .55)); m.quad([q[1], q[2], q[2] + Z * .12, q[1] + Z * .12], "alu_silver", F.X); m.quad([q[0], q[3], q[3] + Z * .12, q[0] + Z * .12], "alu_silver", -F.X)
    for y in (-w / 2, w / 2): m.box(F, (0, L), (y - .05, y + .05), (eave - .1, eave + .14), "alu_silver", faces="xXyYz")
    for i in range(k + 1):
        x = .5 + (L - 1) * i / k; R = [F.p(x, -w / 2 + w * t, h(t) - .1) for t in np.linspace(0, 1, 7)]; [m.beam(p, q, .1, .16, **WHITE) for p, q in zip(R, R[1:])]
        for s in (-1, 1): m.beam(F.p(x, s * w * .2, 0), F.p(x, s * w * .2, eave + .7), .24, .24, **WHITE); m.beam(F.p(x, s * w * .2, 2.9), F.p(x, s * w * .44, eave + .15), .1, .12, **WHITE); m.box(F.at(x, s * w * .2), (-.28, .28), (-.28, .28), (-.2, .35), "concrete_smooth", faces="xXyYZ"); block([F.p(x + u, s * w * .2 + v, 0)[:2] for u, v in ((-.3, -.3), (.3, -.3), (.3, .3), (-.3, .3))])
    for t in (.12, .31, .69, .88): m.beam(F.p(0, -w / 2 + w * t, h(t) - .06), F.p(L, -w / 2 + w * t, h(t) - .06), .07, .1, **WHITE)


def shelter(m, c, d, z, L=9., W=3.6):
    """마당의 쉼터: 짙은 기둥 여섯과 둥글게 덮은 잿빛 지붕, 둘레를 따라 놓인 나무 의자."""
    F = Frame((*(c - d * L / 2), z), d); wood = dict(mat="paint_color", tint=(.07, .03, .025)); T = np.linspace(-1, 1, 9); h = lambda t: 2.35 + .95 * math.sqrt(max(0., 1 - (t * .93) ** 2))
    for a, b in zip(T, T[1:]):
        q = [F.p(-.5, a * W / 2 * 1.12, h(a)), F.p(L + .5, a * W / 2 * 1.12, h(a)), F.p(L + .5, b * W / 2 * 1.12, h(b)), F.p(-.5, b * W / 2 * 1.12, h(b))]; nr = np.cross(q[1] - q[0], q[3] - q[0]); nr = nr * (1 if nr[2] > 0 else -1); m.quad(q, "roof_gray", nr, tint=(.22, .26, .27)); m.quad([v - Z * .09 for v in q], "laminate_walnut", -nr, tint=(.6, .55, .5))
        for x, o in ((-.5, -1), (L + .5, 1)): m.quad([F.p(x, a * W / 2 * 1.12, h(a) - .16), F.p(x, b * W / 2 * 1.12, h(b) - .16), F.p(x, b * W / 2 * 1.12, h(b) + .02), F.p(x, a * W / 2 * 1.12, h(a) + .02)], "laminate_walnut", F.X * o, tint=(.5, .4, .35))
    for x in (.5, L / 2, L - .5):
        for y in (-W / 2 + .2, W / 2 - .2): m.cyl(F, (x, y), (-.1, 2.75), .09, n=8, **wood)
        m.beam(F.p(x, -W / 2, 2.62), F.p(x, W / 2, 2.62), .1, .16, **wood)
    for x, y in ((1.7, -1.1), (4.5, -1.1), (7.3, -1.1), (1.7, 1.1), (4.5, 1.1), (7.3, 1.1)):
        m.box(F, (x - .8, x + .8), (y - .21, y + .21), (.4, .45), "laminate_maple", faces="xXyYzZ", tint=(.75, .6, .45)); m.box(F, (x - .8, x + .8), tuple(sorted((y * 1.19, y * 1.19 + .04))), (.55, .85), "laminate_maple", faces="xXyYZ", tint=(.75, .6, .45)); [m.box(F, (x + u - .03, x + u + .03), (y - .19, y + .19), (0, .4), "plastic_dark", faces="xXyY") for u in (-.65, .65)]


def bed(m, z, block):
    """도서관 앞의 높은 화단: 자연석이 받치는 흙과 잔디, 가운데를 오르는 검은 돌계단 열한 단."""
    a, b = LIB; F = Frame((*a, z), b - a); y0, y1 = BED; H = BED_H; k = 11
    for x0, x1 in ((-.6, STEP[0]), (STEP[1], BED_L)):
        m.flat(F, (x0, x1), (y0, y1 - 1.2), H, "lawn", 1, tint=(.95, .85, .7)); m.quad([F.p(x0, y1 - 1.2, H), F.p(x1, y1 - 1.2, H), F.p(x1, y1 + .2, -.3), F.p(x0, y1 + .2, -.3)], "soil", F.Y + Z, tint=(.8, .62, .45))
        for x, o in ((x0, -1), (x1, 1)): m.quad([F.p(x, y0, -.3), F.p(x, y1 + .2, -.3), F.p(x, y1 - 1.2, H), F.p(x, y0, H)], "soil", F.X * o, tint=(.8, .62, .45))
    for i in range(k): m.box(F, STEP, (y1 - 3.6 + .36 * (k - 1 - i) * .98, y1 - 3.6 + .36 * (k - i)), (-.3, H * (i + 1) / k), "stone_sill", faces="YZ", tint=(.42, .41, .42))
    m.flat(F, STEP, (y0, y1 - 3.55), H, "paver", 1, tint=(.8, .78, .76)); block([F.p(u, v, 0)[:2] for u, v in ((-.6, y0), (BED_L, y0), (BED_L, y1), (-.6, y1))])


def rocks(rng):
    """자연석의 자리 [(점, 땅에서 잰 높이, 바위의 모양 번호)]: 도서관 앞 화단의 앞과 옆, 체육관 북서쪽 모퉁이의 화단."""
    a, b = LIB; u = (b - a) / np.hypot(*(b - a)); n = np.array([u[1], -u[0]]); out = []; at = lambda s, o: a + u * s + n * o
    for s in np.arange(-.4, BED_L, 1.15):
        if STEP[0] - .8 < s < STEP[1] + .8: continue
        out += [(at(s + rng.uniform(-.2, .2), BED[1] + .1), .25, int(rng.choice((1, 1, 2)))), (at(s + .5 + rng.uniform(-.2, .2), BED[1] - .65), 1.05, int(rng.choice((1, 2, 2))))]
    for o in np.arange(1., BED[1], 1.2): out += [(at(-.9, o), .3, 1), (at(-.5, o + .5), 1.1, 2)]
    for p, q in (((-102.9, 277.), (-90., 267.5)),):
        p, q = xy(p), xy(q); L = np.hypot(*(q - p)); t = (q - p) / L; v = np.array([-t[1], t[0]]); c = xy((-66., 286.)); v = v * (1 if v @ (c - p) > 0 else -1)
        for s in np.arange(0, L, 1.1): out += [(p + t * s + rng.uniform(-.2, .2, 2), .25, int(rng.choice((1, 2)))), (p + t * (s + .5) + v * .8, .85, 2)]
    p, q = xy((-94.2, 292.6)), xy((-84.6, 309.4)); L = np.hypot(*(q - p))      # 체육관 서쪽 화단의 낮은 자연석(로드뷰 1202715761)
    for s in np.arange(0, L, 1.35): out.append((p + (q - p) * s / L + rng.uniform(-.12, .12, 2), -.12, 2))
    p, q = xy((-170.5, 295.5)), xy((-137., 277.)); L = np.hypot(*(q - p))      # 본부 남쪽 잔디의 가장자리를 두른 낮은 자연석
    for s in np.arange(0, L, 1.5): out.append((p + (q - p) * s / L + rng.uniform(-.25, .25, 2), .0, 2))
    return out


def anchors(m, ground, anchor, block):
    """로터리 섬: 비스듬히 세운 큰 닻 하나와 누운 닻, 풀 위에 고리를 그린 굵은 쇠사슬, 낮은 돌 둘."""
    c = P.ISLAND_; z = float(ground(c)); ink = dict(mat="paint_color", tint=(.018, .018, .022)); F = Frame((*(c + [-2., .6]), z + .05), (.62, .78)); anchor(F, 3.7, "paint_color", ink["tint"], .26); m.beam(F.p(-.1, -1.5, .25), F.p(.1, 1.5, 3.2), .17, .17, **ink); block([(c + [-2 + u, .6 + v]) for u, v in ((-.8, -.8), (.8, -.8), (.8, .8), (-.8, .8))])
    G = Frame((*(c + [2.6, 1.8]), z + .22), (.9, -.43)); m.beam(G.p(-1.1, 0, 0), G.p(1.2, 0, .12), .2, .2, **ink); [m.beam(G.p(1.1, s * .1, .1), G.p(.5, s * .85, .35), .2, .16, **ink) for s in (-1, 1)]; m.cyl(G, (-1.15, 0), (-.1, .16), .22, n=10, caps="Z", **ink)
    for r, a0, a1, o in ((3.1, 150, 330, (-.6, -.9)), (2.2, -20, 130, (1.6, .9))):
        A = np.radians(np.arange(a0, a1, 360 / (2 * math.pi * r / .24)))
        for i, a in enumerate(A): q = c + o + np.array([math.cos(a) * r, math.sin(a) * r * .8]); H = Frame((*q, z + .06), (-math.sin(a), math.cos(a))); m.box(H, (-.17, .17), (-.1, .1) if i % 2 else (-.04, .04), (-.04, .06 if i % 2 else .14), "paint_color", faces="xXyYZ", tint=ink["tint"])
    for s in (-1.3, 1.5):
        K = Frame((*(c + [s - .9, -4.6]), z), (1, .15)); b0, b1, h = .62, .4, .55
        for y, o in ((-.28, -1), (.28, 1)): m.quad([K.p(-b0, y, -.1), K.p(b0, y, -.1), K.p(b1, y * .8, h), K.p(-b1, y * .8, h)], "stone_sill", K.Y * o, tint=(1.1, 1.1, 1.1))
        for x, o in ((-1, -1), (1, 1)): m.quad([K.p(x * b0, -.28, -.1), K.p(x * b0, .28, -.1), K.p(x * b1, .224, h), K.p(x * b1, -.224, h)], "stone_sill", K.X * o, tint=(1., 1., 1.))
        m.quad([K.p(-b1, -.224, h), K.p(b1, -.224, h), K.p(b1, .224, h), K.p(-b1, .224, h)], "stone_sill", Z, tint=(1.2, 1.2, 1.2))


def floodlight(m, p, toward, z, block, h=15.):
    """운동장의 조명탑: 굵은 흰 강관, 사다리, 등판 여섯."""
    d = toward - p; F = Frame((*p, z), (d[1], -d[0])); m.cyl(F, (0, 0), (0, h * .5), .22, "steel_white", n=12); m.cyl(F, (0, 0), (h * .5, h), .16, "steel_white", n=12, caps="Z"); m.box(F, (-.45, .45), (-.45, .45), (-.2, .4), "concrete_smooth", faces="xXyYZ"); [m.beam(F.p(s, -.3, .6), F.p(s, -.3, h), .04, .04, "steel_white") for s in (-.2, .2)]; [m.beam(F.p(-.2, -.3, v), F.p(.2, -.3, v), .03, .03, "steel_white") for v in np.arange(.8, h, .5)]
    for v in (h - .2, h - 1.3): m.beam(F.p(-1.5, .25, v), F.p(1.5, .25, v), .12, .12, "steel_white"); [m.box(F, (x - .36, x + .36), (.3, .5), (v - .1, v + .75), "steel_gray", faces="xXyYzZ", tint=(1.6, 1.6, 1.6)) or m.rect(F, (x - .3, x + .3), (v - .04, v + .69), .51, "glass_panel", 1, tint=(1.6, 1.7, 1.8)) for x in (-1.05, 0., 1.05)]
    block([F.p(u, v, 0)[:2] for u, v in ((-.5, -.5), (.5, -.5), (.5, .5), (-.5, .5))])


def wires(m, ground, block):
    """해사대학관 앞의 콘크리트 전봇대 셋과, 길을 비스듬히 건너는 전깃줄 다섯 가닥."""
    Q = [xy(p) for p in ((-196.5, 73.), (-170.5, 117.), (-183.5, 143.5))]; top = []
    for p in Q:
        z = float(ground(p)); F = Frame((*p, z), (.87, .5)); m.cyl(F, (0, 0), (-.3, 5.), .17, "concrete_smooth", n=10, tint=(1.05, 1.05, 1.03)); m.cyl(F, (0, 0), (5., 10.2), .13, "concrete_smooth", n=10, caps="Z", tint=(1.05, 1.05, 1.03)); m.box(F, (-.172, .172), (-.172, .172), (.6, 1.9), "paint_color", faces="xXyY", tint=(.7, .5, .03)); [m.beam(F.p(-.8, 0, v), F.p(.8, 0, v), .08, .08, "steel_gray") for v in (9.7, 8.6)]; top.append([F.p(x, 0, v) for x, v in ((-.7, 9.8), (0, 10.25), (.7, 9.8), (-.5, 8.7), (.5, 8.7))]); block([F.p(u, v, 0)[:2] for u, v in ((-.2, -.2), (.2, -.2), (.2, .2), (-.2, .2))])
    for a, b in zip(top, top[1:]):
        for p, q in zip(a, b): R = [p + (q - p) * t - Z * 1.1 * 4 * t * (1 - t) for t in np.linspace(0, 1, 9)]; [m.beam(u, v, .028, .028, "plastic_dark") for u, v in zip(R, R[1:])]


def mirror(m, p, z, face):
    """모퉁이의 볼록거울과 둥글게 깎은 파란 안내판."""
    F = Frame((*p, z), (-face[1], face[0]), face); m.cyl(F, (0, 0), (0, 2.3), .05, "paint_color", n=8, tint=(.75, .12, .03)); G = lambda r, y, mat, t: [m.quad([F.p(0, y, 2.6), F.p(math.cos(a) * r, y - .06, 2.6 + math.sin(a) * r), F.p(math.cos(b) * r, y - .06, 2.6 + math.sin(b) * r), F.p(math.cos(b) * r, y - .06, 2.6 + math.sin(b) * r)], mat, F.Y, tint=t) for a, b in zip(np.linspace(0, 2 * math.pi, 21), np.linspace(0, 2 * math.pi, 21)[1:])]
    G(.46, .1, "paint_color", (.75, .12, .03)); G(.4, .17, "steel_chrome", (1, 1, 1)); m.cyl(F, (1.4, .2), (0, 1.9), .04, "steel_gray", n=8); bbox(m, F, (.95, 1.85), (.2, .26), (1.35, 1.95), "paint_color", r=.03, tint=(.02, .12, .42)); [m.rect(F, (1.05, 1.75), (v, v + .07), .265, "plastic_white", 1) for v in (1.5, 1.68)]


def court(m, drape, stripe, P4, tint, edge=None):
    """코트 바닥과 줄. P4 = 네 귀(긴 쪽 먼저). edge가 있으면 둘레를 그 색으로 두른다."""
    Q = Polygon(P4); drape(Q, "paint_color", tint=edge or tint, lift=.04)
    if edge: drape(Q.buffer(-1.3, join_style="mitre"), "paint_color", tint=tint, lift=.05)
    stripe(LineString(Q.buffer(-1.9, join_style="mitre").exterior.coords), .07, "paint_road_white", lift=.065)


def build(m, ground, block, drape, stripe, anchor):
    """전부. ground(점) = 그려진 땅의 높이, block(점들) = 걷는 사람을 막는 테두리, drape·stripe·anchor = build_sights의 도구."""
    for a, b, w in P.CARPORTS: a, b = xy(a), xy(b); carport(m, a, b, w, float(ground((a + b) / 2)), block)
    d = xy((-302., 189.)) - xy((-317., 162.)); d /= np.hypot(*d)
    for p in ((-303.2, 170.5), (-297.4, 180.6)): c = xy(p); shelter(m, c, d, float(ground(c)) + .02, block and 9.)
    bed(m, float(np.nanmin([ground(LIB[0] + (LIB[1] - LIB[0]) * t + np.array([.46, -.886]) * 12.5) for t in (0., .2, .45)])), block); anchors(m, ground, anchor, block); wires(m, ground, block); field = xy((-236., 385.))
    for p in ((-170.5, 415.3), (-180., 384.)): q = xy(p); floodlight(m, q, field, float(ground(q)), block)
    mirror(m, xy((-106.8, 275.6)), float(ground(xy((-106.8, 275.6)))), np.array([-.8, .6])); quad = [xy(p) for p in ((-233.6, 428.6), (-254.2, 440.4), (-250.5, 449.2), (-227.4, 439.6))]; court(m, drape, stripe, quad, (.13, .3, .18)); court(m, drape, stripe, [xy(p) for p in ((-201., 425.), (-208., 412.), (-232., 427.), (-225., 439.))], (.02, .25, .2), (.3, .06, .035))
    a, b = (quad[0] + quad[3]) / 2, (quad[1] + quad[2]) / 2; c = (a + b) / 2; n = np.array([(b - a)[1], -(b - a)[0]]) / np.hypot(*(b - a)); z = float(ground(c)); stripe(LineString([c - n * 4.2, c + n * 4.2]), .07, "paint_road_white", lift=.065)
    for s in (-1, 1): m.cyl(Frame((*(c + n * 4.4 * s), z), (1, 0)), (0, 0), (0, 1.7), .06, "steel_white", n=8, caps="Z")
    m.beam(np.array([*(c - n * 4.4), z + 1.05]), np.array([*(c + n * 4.4), z + 1.05]), .03, .06, "plastic_white"); [m.beam(np.array([*(c - n * 4.4), z + v]), np.array([*(c + n * 4.4), z + v]), .012, .012, "plastic_dark") for v in (.5, .68, .86)]


def runs():
    """되풀이되는 울타리의 줄 [(원형 이름, 한 칸의 길이, 점들)]."""
    at = S.south; u = lambda x: (x - S.CORNER[0]) / .927
    return [("cable_post", 3.6, [xy((-248.5, 74.5)), xy((-256.6, 72.1)), xy((-263.2, 70.3)), xy((-272.5, 68.4))]), ("iron_fence", 2.6, [at(u(-252.), -3.9), at(u(-205.5), -3.9)]), ("iron_fence", 2.6, [xy((-205.8, 411.3)), xy((-234., 426.5))]), ("mesh_fence", 4., [at(u(-204.), -3.9), at(u(-171.), -3.9)]), ("mesh_fence", 4., [xy((-202.5, 408.5)), xy((-176.5, 393.5))]), ("mesh_fence", 4., [xy((-176.5, 393.5)), xy((-168.6, 407.5))]), ("lawn_fence", 2., [xy((-214.5, 334.)), xy((-286.5, 372.6))])]
