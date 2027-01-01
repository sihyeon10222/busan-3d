"""가구의 원형. 방마다 같은 가구가 수십 개씩 놓이므로 모양은 한 번만 만들고 자리(x, y, z, 방향)만 여러 번 적는다(인스턴스).

원형은 원점에 놓인 자리표(x = 앞, y = 오른쪽, z = 위. mesh.Frame과 같다)에 짓는다. 사람이 쓰는 가구는 쓰는 사람이 -x를 본다(책상의 앞가림판이 -x 쪽).
치수는 우리나라 학교와 사무실에서 흔한 값이다. 원형은 쓰임마다 파일을 나눠 짓고(seating, desks, shelving, sanitary, fittings, clutter) 여기에는 만질 수 있는 것과 배의 것, 이름과 차례의 목록이 있다.
"""
import math

import numpy as np
from clutter import p_backpack, p_bag_hung, p_books_pile, p_cable, p_carton, p_cartons, p_jacket, p_laptop, p_mug, p_notebook, p_paper_cup, p_papers, p_tray, p_tumbler
from desks import far_desk2, far_lab_bench, far_office_desk, far_reading_table, p_desk2, p_lab_bench, p_office_desk, p_podium, p_reading_table, p_table_cafe, p_table_low, p_table_meeting, p_workbench
from room_fittings import (p_ac_stand, p_alarm, p_ball_cart, p_bin, p_bins, p_cassette, p_counter, p_curtain, p_cylinders, p_dryer, p_emergency_light, p_exit_sign, p_fume_hood, p_hatch, p_hooks, p_hydrant, p_menu_board, p_plant, p_plant_small, p_scoreboard, p_smoke, p_socket, p_speaker,
                      p_sprinkler, p_switch, p_thermostat, p_towel, p_tray_cart, p_umbrella_stand)
from mesh import Frame, Mesh, Z
from parts import bbox
from prints import cell
from sanitary import p_partition, p_partition_side, p_sink, p_toilet, p_urinal, p_washer
from seating import far_bed, far_chair, far_office_chair, far_seat, far_sofa, p_bed, p_bench, p_chair, p_chair_ply, p_chair_stack, p_office_chair, p_seat, p_sofa, p_stool
from shapes import lathe, pillow, tube, turned
from shelving import far_bookshelf, far_cabinet, far_rack, far_stack, p_bookshelf, p_cabinet, p_locker, p_rack, p_stack, p_wardrobe

O = Frame((0, 0, 0), (1, 0))


def front_box(m, x, y, z, mat, holes, depth, r=.012, back=None, **k):
    """앞면(-x)에 우묵한 자리를 낸 상자. holes: [(y0, y1, z0, z1)], depth = 우묵한 깊이, back = 우묵한 바닥의 재질(없으면 비워 둔다)."""
    at = len(m); bbox(m, O, x, y, z, mat, r=r, **k)
    front = next(i for i in range(at, len(m)) if (abs(m.P[i][:, 0] - x[0]) < 1e-9).all())
    for f in (m.P, m.N, m.UV, m.mat, m.tint, m.group, m.lm, m.wear, m.room, m.glow): del f[front]
    Q = Frame(O.p(x[0], 0, 0), O.Y[:2], -O.X[:2]); m.wall(Q, (y[0] + r, y[1] - r), (z[0] + r, z[1] - r), 0, holes, mat, 1, **k)
    for h in holes:
        m.reveal(Q, h, (-depth, 0), mat, **k)
        if back: m.rect(Q, h[:2], h[2:], -depth, back, 1)


# 자판기의 음료: (병인지, 몸통색, 띠색). 상표는 없다. 고르는 이름의 차례는 features/campus/lib/messages.ts의 drinks와 같다
DRINKS = [(1, (.35, .62, .85), (.9, .95, 1.)), (1, (.1, .38, .12), (.8, .85, .3)), (0, (.35, .16, .06), (.85, .7, .4)), (0, (.08, .25, .7), (.92, .92, .95)), (0, (.85, .32, .03), (.98, .85, .2)), (0, (.7, .72, .74), (.75, .05, .06))]


def drink(m, x, y, z, k, **kw):
    """캔(지름 6.6cm, 높이 12cm)이나 병(높이 20cm) 하나. 몸통, 띠, 목과 뚜껑."""
    bottle, c, band = DRINKS[k]; r = .033; g = kw.pop("glow", 1.); q = lambda t: dict(kw, tint=t, glow=g)
    if bottle:
        for z0, z1, rr, t in ((0, .05, r, c), (.05, .115, r + .0006, band), (.115, .14, r, c), (.158, .176, .014, c), (.176, .2, .0155, band)): m.cyl(O, (x, y), (z + z0, z + z1), rr, "paint_color", n=12, caps="Z" if z1 > .19 else "", **q(t))
        cone(m, x, y, z + .14, z + .158, r, .014, "paint_color", 12, **q(c)); return
    for z0, z1, rr, t in ((.008, .045, r, c), (.045, .078, r + .0006, band), (.078, .108, r, c)): m.cyl(O, (x, y), (z + z0, z + z1), rr, "paint_color", n=12, **q(t))
    silver = (.75, .76, .78); cone(m, x, y, z, z + .008, .026, r, "paint_color", 12, **q(silver)); cone(m, x, y, z + .108, z + .12, r, .027, "paint_color", 12, **q(silver)); m.cyl(O, (x, y), (z + .119, z + .12), .027, "paint_color", n=12, caps="Z", **q(silver))


def cone(m, x, y, z0, z1, r0, r1, mat, n=16, **k):
    """아래 반지름 r0, 위 반지름 r1인 옆면. 법선은 부드럽다."""
    A = [2 * math.pi * i / n for i in range(n + 1)]; s = (r0 - r1) / (z1 - z0); nr = lambda a: (O.X * math.cos(a) + O.Y * math.sin(a) + Z * s) / math.hypot(1, s); p = lambda a, r, z: O.p(x + math.cos(a) * r, y + math.sin(a) * r, z)
    for a, b in zip(A[:-1], A[1:]): m.quad([p(a, r0, z0), p(b, r0, z0), p(b, r1, z1), p(a, r1, z1)], mat, nr((a + b) / 2), normals=[nr(a), nr(b), nr(b), nr(a)], **k)


def p_vending(m):
    """음료 자판기 1.0 x 0.8 x 1.85(상표 없음): 안쪽에 불이 켜진 진열창과 견본 음료 세 줄, 줄마다 고르는 단추와 값표, 지폐와 동전 넣는 곳, 꺼내는 곳.
    빛나는 것(진열창의 안판, 음료, 단추, 표시창)은 e 묶음이다. 음료가 떨어지는 자리는 features/campus/lib/fixtures.ts가 안다."""
    white, navy = (1.05, 1.05, 1.03), (.035, .09, .22); win, slot = (-.44, .27, .8, 1.66), (-.36, .19, .2, .4)
    front_box(m, (-.4, .4), (-.5, .5), (.05, 1.85), "plastic_white", [win, slot], .15, r=.014, tint=white); bbox(m, O, (-.36, .38), (-.48, .48), (0, .06), "plastic_dark", r=.004)
    m.rect(Frame(O.p(-.25, 0, 0), O.Y[:2], -O.X[:2]), slot[:2], slot[2:], 0, "plastic_dark", 1); bbox(m, O, (-.404, -.396), (slot[0] - .015, slot[1] + .015), (slot[3], slot[3] + .018), "steel_chrome", r=.003); bbox(m, O, (-.404, -.396), (slot[0] - .015, slot[1] + .015), (slot[2] - .018, slot[2]), "steel_chrome", r=.003)
    e = dict(group="emit"); m.side(O, win[:2], win[2:], -.2505, "led", -1, tint=(.86, .93, 1.), glow=.42, **e); bbox(m, O, (-.402, -.38), (win[0] - .012, win[1] + .012), (win[3], win[3] + .022), "alu_silver", r=.004)
    m.side(O, (-.47, .47), (1.70, 1.82), -.4006, "paint_color", -1, tint=navy); m.side(O, (-.5 + .014, .5 - .014), (.45, .76), -.4005, "paint_color", -1, tint=navy)
    for j, z in enumerate((1.42, 1.145, .87)):      # 진열 줄: 선반, 값표, 음료, 단추
        bbox(m, O, (-.39, -.252), (win[0] + .002, win[1] - .002), (z - .012, z), "steel_chrome", r=.002); m.side(O, (win[0] + .004, win[1] - .004), (z - .036, z - .0125), -.392, "led", -1, tint=(1., 1., 1.), glow=.45, **e)
        for i in range(7):
            y = win[0] + .055 + i * .1; k = [0, 0, 1, 0, 1, 1, 0][i] if j == 0 else [2, 2, 3, 3, 4, 4, 5][i] if j == 1 else [5, 4, 2, 3, 5, 2, 4][i]; drink(m, -.32, y, z, k, glow=.5, **e)
            bbox(m, O, (-.402, -.388), (y - .024, y + .024), (z - .056, z - .041), "led", r=.003, tint=(.2, .5, 1.), glow=.5, **e)
    p = (.3, .47); bbox(m, O, (-.408, -.398), p, (.86, 1.62), "steel_gray", r=.005, tint=(1.4, 1.4, 1.45)); m.side(O, (.325, .445), (1.5, 1.57), -.4085, "screen_off", -1); m.side(O, (.335, .435), (1.515, 1.555), -.409, "led", -1, tint=(.1, 1., .35), glow=.35, **e)
    bbox(m, O, (-.425, -.405), (.33, .44), (1.28, 1.42), "plastic_dark", r=.008); m.side(O, (.345, .425), (1.335, 1.345), -.4255, "led", -1, tint=(.2, .9, .3), glow=.5, **e)      # 지폐
    bbox(m, O, (-.415, -.405), (.365, .405), (1.14, 1.22), "steel_chrome", r=.004); m.side(O, (.382, .388), (1.155, 1.205), -.4155, "plastic_dark", -1); m.cyl(Frame(O.p(0, 0, 0), (1, 0)), (-.41, .35), (1.05, 1.08), .012, "steel_chrome", n=8, caps="Z")      # 동전, 반환 손잡이
    front = (.335, .435, .9, 1.0); bbox(m, O, (-.413, -.405), front[:2], front[2:], "plastic_dark", r=.005); m.side(O, (.35, .42), (.915, .975), -.4135, "steel_gray", -1, tint=(.4, .4, .4))      # 거스름돈
    for y in (-.4, .4): m.cyl(O, (-.33, y), (0, .05), .02, "plastic_dark", n=8)


def p_treadmill(m):
    """러닝머신: 벨트와 발판, 기둥, 손잡이, 켜진 계기판."""
    pillow(m, (-.85, .85), (-.4, .4), (.06, .18), "plastic_dark", .03, 2, tint=(1, 1, 1)); m.flat(O, (-.72, .8), (-.26, .26), .1815, "rubber_base", 1, tint=(.5, .5, .5)); [bbox(m, O, (-.72, .8), (y - .05, y + .05), (.18, .195), "steel_kick", r=.004) for y in (-.32, .32)]; pillow(m, (-.86, -.6), (-.36, .36), (.16, .32), "plastic_dark", .05, 2)
    for y in (-.36, .36): tube(m, [O.p(-.7, y, .2), O.p(-.62, y, 1.2), O.p(-.3, y, 1.05), O.p(.1, y, 1.0)], .024, "steel_gray", 10, .12, 4)
    a, b = O.p(-.66, .3, 1.18), O.p(-.66, -.3, 1.18); up = O.X * -.12 + Z * .3; n = np.cross(b - a, up); n = n / np.linalg.norm(n) * (1 if n @ O.X > 0 else -1); u0, u1, v0, v1 = cell("screen2"); m.quad([a, b, b + up, a + up], "plastic_dark", n); m.quad([a - n * .05, b - n * .05, b + up - n * .05, a + up - n * .05], "plastic_dark", -n); m.quad([a + up * .3 - O.Y * .12 + n * .002, b + up * .3 + O.Y * .12 + n * .002, b + up * .92 + O.Y * .12 + n * .002, a + up * .92 - O.Y * .12 + n * .002], "print_screen", n, uv=[(u0, v0), (u1, v0), (u1, v1), (u0, v1)])


def p_weight_bench(m):
    """벤치 프레스: 부푼 좌판, 각관 틀, 받침대, 역기와 원판."""
    pillow(m, (-.6, .6), (-.14, .14), (.4, .47), "fabric", .025, 2, (0, 0, .008), tint=(.05, .05, .06)); m.beam(O.p(-.55, 0, .37), O.p(.55, 0, .37), .06, .05, "steel_gray"); [m.beam(O.p(x, -.25, .025), O.p(x, .25, .025), .06, .05, "steel_gray") or m.beam(O.p(x, 0, .03), O.p(x, 0, .37), .06, .05, "steel_gray") for x in (-.48, .48)]
    for y in (-.55, .55): m.beam(O.p(-.5, y, 0), O.p(-.5, y, 1.08), .06, .06, "steel_gray"); m.beam(O.p(-.75, y, .025), O.p(-.1, y, .025), .06, .05, "steel_gray"); tube(m, [O.p(-.5, y, 1.02), O.p(-.42, y, 1.02), O.p(-.42, y, 1.08)], .012, "steel_chrome", 6, .02)
    m.beam(O.p(-.5, -.55, .3), O.p(-.5, .55, .3), .05, .05, "steel_gray"); tube(m, [O.p(-.45, -.95, 1.06), O.p(-.45, .95, 1.06)], .014, "steel_chrome", 8); n = 22; A = np.linspace(0, 2 * math.pi, n + 1)
    for y0, r, t in ((-.72, .2, .04), (.68, .2, .04), (-.77, .15, .03), (.74, .15, .03)):
        d = lambda a: O.X * math.cos(a) + Z * math.sin(a); c = lambda y: O.p(-.45, y, 1.06)
        for a, b in zip(A[:-1], A[1:]): m.quad([c(y0) + d(a) * r, c(y0) + d(b) * r, c(y0 + t) + d(b) * r, c(y0 + t) + d(a) * r], "rubber_base", d((a + b) / 2), normals=[d(a), d(b), d(b), d(a)])
        for a, q, b in zip(A[:-1:2], A[1::2], A[2::2]): [m.quad([c(y), c(y) + d(a) * r, c(y) + d(q) * r, c(y) + d(b) * r], "rubber_base", O.Y * s, tint=(.8, .8, .8)) for y, s in ((y0, -1), (y0 + t, 1))]


def p_door(m):
    """문짝 하나(폭 0.9, 높이 2.05). 경첩이 원점이고 닫혔을 때 +x로 뻗는다: 결을 세운 무늬목, 모서리 띠, 테를 두른 세로 유리, 손잡이, 아래의 발판, 경첩."""
    w, h = .9, 2.05; g0, g1, z0, z1 = w - .27, w - .15, 1.0, 1.72; k = dict(mat="laminate_walnut")
    for a, b, c, d in ((0, g0, .008, h), (g1, w, .008, h), (g0, g1, .008, z0), (g0, g1, z1, h)):
        at = len(m)
        for s in (-1, 1): m.rect(O, (a, b), (c, d), s * .02, k["mat"], s)
        turned(m, at)
    for a, b, z, f in ((0, 0, (.008, h), "x"), (w, w, (.008, h), "X")): m.side(O, (-.02, .02), z, a, "paint_color", 1 if f == "X" else -1, tint=(.1, .06, .035))
    m.flat(O, (0, w), (-.02, .02), h, "paint_color", 1, tint=(.1, .06, .035))
    m.rect(O, (g0, g1), (z0, z1), 0, "glass", 1, group="glass", tint=(.7, .78, .78))
    for s in (-1, 1):
        f = lambda y0, y1: tuple(sorted((s * y0, s * y1)))
        for a, b, c, d in ((g0 - .014, g0 + .004, z0 - .014, z1 + .014), (g1 - .004, g1 + .014, z0 - .014, z1 + .014), (g0, g1, z0 - .014, z0 + .004), (g0, g1, z1 - .004, z1 + .014)): m.box(O, (a, b), f(.004, .026), (c, d), "steel_frame")
        m.rect(O, (.02, w - .02), (.012, .16), s * .0208, "steel_kick", s); y = s * .02
        bbox(m, O, (w - .085, w - .045), f(.02, .028), (.93, 1.13), "steel_kick", r=.004); tube(m, [O.p(w - .065, y, 1.04), O.p(w - .065, s * .062, 1.04), O.p(w - .19, s * .06, 1.04)], .0085, "steel_chrome", 8, .02, 3); lathe_side(m, w - .065, s * .028, .965, .011, s * .006)
    for z in (.2, 1.0, 1.8): m.cyl(O, (-.004, .02), (z, z + .1), .007, "steel_chrome", n=6)
    bbox(m, O, (.12, .36), (-.075, -.02), (1.93, 1.985), "alu_silver", r=.006); m.beam(O.p(.2, -.06, 1.992), O.p(.02, -.1, 1.998), .02, .006, "steel_kick")


def lathe_side(m, x, y, z, r, d, n=10):
    """y축으로 누운 짧은 원판(열쇠 구멍)."""
    A = [2 * math.pi * i / n for i in range(n + 1)]; p = lambda a: O.p(x + math.cos(a) * r, y + d, z + math.sin(a) * r)
    for a, c, b in zip(A[:-1:2], A[1::2], A[2::2]): m.quad([O.p(x, y + d, z), p(a), p(c), p(b)], "steel_chrome", O.Y * d)


def p_extinguisher(m):
    """분말 소화기: 붉은 통, 목과 손잡이, 노즐 호스, 이름표, 압력계. 받침 위에 세운다."""
    lathe(m, (0, 0, .012), [(.0, 0), (.074, 0), (.078, .008), (.078, .33), (.066, .375), (.034, .4), (.024, .405), (.024, .43)], "steel_white", 20, tint=(.62, .035, .025)); bbox(m, O, (-.1, .1), (-.1, .1), (0, .012), "plastic_dark", r=.003); u0, u1, v0, v1 = cell("label_ext"); n = 6
    for i in range(n): a, b = (math.pi + (t / n - .5) * 1.7 for t in (i, i + 1)); P = [O.p(math.cos(t) * .0786, math.sin(t) * .0786, z) for t, z in ((a, .12), (b, .12), (b, .28), (a, .28))]; m.quad(P, "print_paper", O.X * math.cos((a + b) / 2) + O.Y * math.sin((a + b) / 2), uv=[(u1 + (u0 - u1) * i / n, v0), (u1 + (u0 - u1) * (i + 1) / n, v0), (u1 + (u0 - u1) * (i + 1) / n, v1), (u1 + (u0 - u1) * i / n, v1)])
    m.beam(O.p(-.03, 0, .445), O.p(.09, 0, .475), .022, .008, "steel_chrome"); m.beam(O.p(-.02, 0, .465), O.p(.1, 0, .51), .022, .006, "paint_color", tint=(.6, .04, .03)); lathe(m, (0, 0, .44), [(.017, 0), (.017, .03), (0, .032)], "steel_chrome", 10); tube(m, [O.p(-.015, 0, .455), O.p(-.06, .05, .44), O.p(-.075, .06, .25), O.p(-.05, .08, .12)], .009, "rubber_base", 8, .05, 4); lathe(m, (-.045, .085, .06), [(.02, 0), (.01, .07)], "plastic_dark", 10)


def p_hoop(m):
    """농구대: 바닥에서 선 기둥과 팔, 유리섬유 백보드와 검은 네모, 기둥 보호대, 림과 그물."""
    m.beam(O.p(0, 0, 0), O.p(0, 0, 3.1), .16, .16, "steel_white", tint=(.1, .16, .3)); m.beam(O.p(0, 0, 2.95), O.p(-1.08, 0, 3.35), .12, .12, "steel_white", tint=(.1, .16, .3)); m.beam(O.p(0, 0, 2.3), O.p(-1.05, 0, 3.0), .07, .07, "steel_white", tint=(.1, .16, .3)); pillow(m, (-.14, .14), (-.14, .14), (.02, 2.0), "plastic_seat", .03, 2, tint=(.05, .12, .32)); bbox(m, O, (-.3, .5), (-.4, .4), (0, .06), "steel_gray", r=.01)
    bbox(m, O, (-1.15, -1.11), (-.9, .9), (2.9, 3.95), "laminate_white", r=.006); k = dict(mat="paint_color", out=0); Q = Frame(O.p(-1.1506, 0, 0), O.Y[:2], -O.X[:2])
    for a, b, c, d in ((-.88, .88, 2.92, 2.97), (-.88, .88, 3.88, 3.93), (-.88, -.83, 2.97, 3.88), (.83, .88, 2.97, 3.88), (-.295, .295, 3.05, 3.1), (-.295, .295, 3.45, 3.5), (-.295, -.245, 3.1, 3.45), (.245, .295, 3.1, 3.45)): m.rect(Q, (a, b), (c, d), .0004, "paint_color", 1, tint=(.02, .02, .025))
    c = (-1.4, 0, 3.05); A = np.linspace(0, 2 * math.pi, 25); tube(m, [O.p(c[0] + math.cos(a) * .2286, math.sin(a) * .2286, 3.05) for a in A], .009, "paint_color", 8, .02, 1, False, tint=(.75, .16, .02)); bbox(m, O, (-1.18, -1.15), (-.09, .09), (2.98, 3.07), "paint_color", r=.004, tint=(.75, .16, .02))
    for i in range(12):
        for s in (-1, 1):
            pts = [O.p(c[0] + math.cos(i * math.pi / 6 + s * t * .55) * (.22 - .09 * t), math.sin(i * math.pi / 6 + s * t * .55) * (.22 - .09 * t), 3.04 - .42 * t) for t in np.linspace(0, 1, 5)]; tube(m, pts, .0032, "paint_color", 4, .01, 1, False, tint=(.85, .85, .83))


def p_clock(m):
    """벽시계의 몸통(지름 0.32m). 벽에 거는 것은 모두 x = 0이 벽면이고 -x가 앞이다. 글자판과 바늘은 화면이 그린다(지금 시각)."""
    n = 32; A = [2 * math.pi * i / n for i in range(n + 1)]; p = lambda a, r, x: O.p(x, math.cos(a) * r, math.sin(a) * r); d = lambda a: O.Y * math.cos(a) + Z * math.sin(a); k = dict(tint=(.6, .6, .6))
    for a, b in zip(A[:-1], A[1:]):
        c = d((a + b) / 2); m.quad([p(a, .16, 0), p(b, .16, 0), p(b, .16, -.03), p(a, .16, -.03)], "plastic_dark", c, normals=[d(a), d(b), d(b), d(a)], **k)
        m.quad([p(a, .16, -.03), p(b, .16, -.03), p(b, .15, -.038), p(a, .15, -.038)], "plastic_dark", c - O.X, normals=[(d(t) - O.X) / 1.414 for t in (a, b, b, a)], **k); m.quad([p(a, .15, -.038), p(b, .15, -.038), p(b, .145, -.026), p(a, .145, -.026)], "plastic_dark", -c - O.X, **k)
    for a, c, b in zip(A[:-1:2], A[1::2], A[2::2]): m.quad([p(0, 0, -.024), p(a, .15, -.024), p(c, .15, -.024), p(b, .15, -.024)], "whiteboard", -O.X)


def p_notice_board(m):
    """벽에 거는 게시판 1.8 x 1.0: 알루미늄 테와 천을 씌운 판. 붙은 종이는 화면이 그린다."""
    w, h, t = .9, .5, .028; m.side(O, (-w + t, w - t), (-h + t, h - t), -.012, "fabric", -1, tint=(.13, .2, .2))
    for y in ((-w, -w + t), (w - t, w)): bbox(m, O, (-.024, 0), y, (-h, h), "alu_silver", r=.004)
    for z in ((-h, -h + t), (h - t, h)): bbox(m, O, (-.024, 0), (-w + t, w - t), z, "alu_silver", r=.004)


def p_directory(m):
    """층 안내판 0.84 x 1.02: 흰 아크릴 판과 네 귀의 금속 고정구. 글자는 화면이 그린다."""
    bbox(m, O, (-.026, -.014), (-.42, .42), (-.51, .51), "plastic_white", r=.003, tint=(1.1, 1.1, 1.1)); bbox(m, O, (-.014, 0), (-.36, .36), (-.45, .45), "steel_gray", r=.002)
    for y in (-.385, .385):
        for z in (-.482, .482): stud(m, y, z)


def stud(m, y, z, r=.011):
    """판을 벽에 붙이는 둥근 금속 고정구(앞은 -x)."""
    n = 10; A = [2 * math.pi * i / n for i in range(n + 1)]; p = lambda a, rr, x: O.p(x, y + math.cos(a) * rr, z + math.sin(a) * rr); d = lambda a: O.Y * math.cos(a) + Z * math.sin(a)
    for a, b in zip(A[:-1], A[1:]): m.quad([p(a, r, -.014), p(b, r, -.014), p(b, r, -.032), p(a, r, -.032)], "steel_chrome", d((a + b) / 2), normals=[d(a), d(b), d(b), d(a)])
    for a, c, b in zip(A[:-1:2], A[1::2], A[2::2]): m.quad([p(0, 0, -.034), p(a, r, -.032), p(c, r, -.032), p(b, r, -.032)], "steel_chrome", -O.X)


def p_dispenser(m):
    """세워 두는 정수기 0.32 x 0.36 x 1.18: 우묵한 물 받는 자리, 꼭지 둘(냉수, 온수), 물받이, 위의 표시등, 옆의 종이컵 통."""
    front_box(m, (-.36, -.01), (-.16, .16), (.03, 1.18), "plastic_white", [(-.115, .115, .74, 1.0)], .15, r=.016, back="plastic_dark"); bbox(m, O, (-.34, -.03), (-.14, .14), (0, .04), "plastic_dark", r=.004)
    m.side(O, (-.135, .135), (1.03, 1.15), -.3606, "screen_off", -1); bbox(m, O, (-.375, -.22), (-.11, .11), (.735, .75), "steel_gray", r=.004)      # 표시판, 물받이
    for i in range(6): m.flat(O, (-.366, -.232), (-.094 + i * .034, -.08 + i * .034), .7505, "plastic_dark", 1)
    for y, c in ((-.055, (.12, .45, 1.)), (.055, (1., .14, .05))):
        m.cyl(O, (-.29, y), (.945, 1.0), .013, "steel_chrome", n=12); m.cyl(O, (-.29, y), (.93, .945), .009, "plastic_dark", n=10, caps="z"); m.side(O, (y - .02, y + .02), (1.07, 1.11), -.3612, "led", -1, tint=c, group="emit", glow=.6)
    m.side(O, (-.006, .006), (1.085, 1.095), -.3612, "led", -1, tint=(.3, 1., .4), group="emit", glow=.5); m.side(O, (-.13, .13), (.1, .68), -.3604, "plastic_white", -1, tint=(.93, .93, .94))
    m.cyl(O, (-.12, .205), (.72, 1.12), .044, "plastic_white", n=16, caps="Z", tint=(.85, .88, .92)); cone(m, -.12, .205, .64, .72, .03, .036, "plastic_white", 16)      # 종이컵 통
    bbox(m, O, (-.15, -.09), (.155, .175), (.95, .99), "steel_gray", r=.003)


def p_lift_call(m):
    """승강기 부름 단추판: 철판과 위아래 단추."""
    bbox(m, O, (-.012, 0), (-.055, .055), (-.11, .11), "steel_kick", r=.004)
    for z in (-.04, .04): bbox(m, O, (-.018, -.012), (-.02, .02), (z - .02, z + .02), "steel_chrome", r=.005); m.side(O, (-.011, .011), (z - .011, z + .011), -.0184, "led", -1, tint=(1., .6, .2), group="emit", glow=.35)


def p_screen_case(m):
    """천장에 매단 영사막의 통(길이 2.8m). 막은 화면이 내리고 올린다. z = 0이 천장."""
    bbox(m, O, (-.06, .05), (-1.4, 1.4), (-.13, -.02), "plastic_white", r=.022)
    for y in (-1.1, 1.1): bbox(m, O, (-.035, .025), (y - .02, y + .02), (-.03, 0), "steel_gray", r=.003)
    for y in (-1.402, 1.402): bbox(m, O, (-.05, .04), (min(y, y * .99), max(y, y * .99)), (-.12, -.03), "plastic_dark", r=.006)


def p_mark(m):
    """자리만 알리는 표시. 그리지 않는다. 크기는 색에 실어 보낸다(블라인드는 가로 / 6, 세로 / 6, 내린 몫. 화이트보드는 가로 / 8, 세로 / 4). mark_lens는 프로젝터 렌즈의 자리다."""
    m.side(O, (-.005, .005), (-.005, .005), 0, "plastic_dark", -1)


# 아래의 부품은 자리를 놓지 않는다. 화면이 하나씩 움직인다. 폭과 높이가 1m인 것은 늘여서 쓴다
def p_blind_roll(m): bbox(m, O, (-.02, .025), (-.5, .5), (-.065, 0), "plastic_white", r=.006)
def p_blind_cloth(m): m.side(O, (-.5, .5), (-1, 0), -.002, "fabric_blind", -1); m.side(O, (-.5, .5), (-1, 0), .002, "fabric_blind", 1)
def p_blind_bar(m): bbox(m, O, (-.011, .011), (-.5, .5), (-.022, 0), "alu_silver", r=.004)


def p_screen_cloth(m):
    m.side(O, (-.5, .5), (-1, 0), 0, "whiteboard", -1, tint=(1.05, 1.05, 1.05)); m.side(O, (-.5, .5), (-1, 0), .001, "plastic_dark", 1)


def p_can(m):
    """떨어지는 캔. 몸통은 고른 음료의 색(인스턴스 색)."""
    for z0, z1, t in ((.008, .045, (1, 1, 1)), (.045, .078, (.9, .9, .9)), (.078, .108, (1, 1, 1))): m.cyl(O, (0, 0), (z0 - .06, z1 - .06), .033, "plastic_seat", n=18, tint=t)
    cone(m, 0, 0, -.06, -.052, .026, .033, "steel_chrome", 18); cone(m, 0, 0, .048, .06, .033, .027, "steel_chrome", 18); m.cyl(O, (0, 0), (.0585, .0592), .027, "steel_chrome", n=18, caps="Z"); m.cyl(O, (0, 0), (-.06, -.059), .026, "steel_chrome", n=18, caps="z"); bbox(m, O, (-.014, .012), (-.008, .008), (.0594, .0614), "steel_chrome", r=.0008)


def p_bottle(m):
    """떨어지는 병(높이 20cm). 몸통은 고른 음료의 색."""
    for z0, z1, r, t in ((-.1, -.05, .033, (1, 1, 1)), (-.05, .015, .0336, (.85, .85, .85)), (.015, .04, .033, (1, 1, 1)), (.058, .076, .014, (1, 1, 1)), (.076, .1, .0155, (.9, .9, .9))): m.cyl(O, (0, 0), (z0, z1), r, "plastic_seat", n=18, caps="Z" if z1 > .09 else "", tint=t)
    cone(m, 0, 0, .04, .058, .033, .014, "plastic_seat", 18); m.cyl(O, (0, 0), (-.1, -.099), .033, "plastic_seat", n=18, caps="z")


def p_cup(m):
    """종이컵(높이 8cm)."""
    cone(m, 0, 0, 0, .08, .025, .035, "plastic_white", 18); cone(m, 0, 0, .004, .079, .0335, .0235, "plastic_white", 18, tint=(.8, .8, .8)); m.cyl(O, (0, 0), (.05, .055), .031, "glass", n=18, caps="Z", tint=(1.2, 1.2, 1.2)); m.cyl(O, (0, 0), (.0785, .082), .0362, "plastic_white", n=18, caps="Z")


def p_stream(m): m.cyl(O, (0, 0), (-1, 0), .0045, "porcelain", n=8, tint=(.95, 1.05, 1.15))


# ---- 실습선의 선교. 조종하는 사람이 원형의 +x(이물)를 보고 서므로 앞면은 -x다. 화면의 그림은 features/campus가 얹는다
SHELL = (1.35, 1.5, 1.42)      # 조종대의 옅은 회록색(laminate_gray에 곱한다)


def torus(m, x, z, R, r, mat, n=28, k=8, **kw):
    """x축 둘레의 고리(타륜의 테)."""
    A = [2 * math.pi * i / n for i in range(n + 1)]; B = [2 * math.pi * j / k for j in range(k + 1)]; d = lambda a: O.Y * math.cos(a) + Z * math.sin(a); nr = lambda a, b: d(a) * math.cos(b) + O.X * math.sin(b); p = lambda a, b: O.p(x, 0, z) + d(a) * R + nr(a, b) * r
    for a0, a1 in zip(A[:-1], A[1:]):
        for b0, b1 in zip(B[:-1], B[1:]): m.quad([p(a0, b0), p(a1, b0), p(a1, b1), p(a0, b1)], mat, nr((a0 + a1) / 2, (b0 + b1) / 2), normals=[nr(a0, b0), nr(a1, b0), nr(a1, b1), nr(a0, b1)], **kw)


def slab(m, x, y, z, lift, mat, t=.03, **k):
    """앞(-x)이 낮고 뒤가 높은 비스듬한 판. z = 앞의 높이, lift = 뒤에서 더 높은 만큼."""
    (x0, x1), (y0, y1) = x, y; P = lambda u, v, d: O.p(u, v, z + lift * (u - x0) / (x1 - x0) - d); up = Z * (x1 - x0) - O.X * lift
    m.quad([P(x0, y0, 0), P(x1, y0, 0), P(x1, y1, 0), P(x0, y1, 0)], mat, up, **k); m.quad([P(x0, y0, 0), P(x0, y1, 0), P(x0, y1, t), P(x0, y0, t)], mat, -O.X, **k)
    for y, s in ((y0, -1), (y1, 1)): m.quad([P(x0, y, 0), P(x1, y, 0), P(x1, y, t), P(x0, y, t)], mat, O.Y * s, **k)


def console(m, monitor=True):
    """조종대 한 칸(폭 0.96m): 발밑이 들어간 몸통, 비스듬한 조작판, 뒤에 선 화면."""
    k = dict(tint=SHELL); bbox(m, O, (-.24, .34), (-.476, .476), (.08, .84), "laminate_gray", r=.006, **k); bbox(m, O, (-.18, .32), (-.47, .47), (0, .08), "steel_kick", r=.003)
    m.side(O, (-.455, -.008), (.12, .78), -.2405, "laminate_gray", -1, tint=(1.2, 1.34, 1.27)); m.side(O, (.008, .455), (.12, .78), -.2405, "laminate_gray", -1, tint=(1.2, 1.34, 1.27))
    for y in (-.04, .04): bbox(m, O, (-.258, -.24), (y - .006, y + .006), (.55, .68), "steel_chrome", r=.003)
    slab(m, (-.42, .12), (-.48, .48), .84, .09, "laminate_gray", .05, **k); m.quad([O.p(-.42, -.476, .79), O.p(-.42, .476, .79), O.p(-.24, .476, .7), O.p(-.24, -.476, .7)], "laminate_gray", -Z - O.X, **k); bbox(m, O, (-.445, -.415), (-.48, .48), (.805, .845), "rubber_base", r=.012)
    slab(m, (-.38, .08), (-.45, .45), .8505, .077, "plastic_dark", .004, tint=(1.4, 1.4, 1.45))
    if monitor:
        bbox(m, O, (.1, .32), (-.42, .42), (.92, 1.4), "plastic_dark", r=.014, tint=(1.6, 1.6, 1.6)); m.side(O, (-.37, .37), (.955, 1.371), .0995, "screen_off", -1)
    else: bbox(m, O, (.1, .34), (-.476, .476), (.92, 1.12), "laminate_gray", r=.01, **k)
    return lambda x, y, up=.002: O.p(x, y, .8505 + .077 * (x + .38) / .46 + up)      # 조작판 위의 점


def key(m, at, x, y, s=.016, c=(.5, .5, .5), glow=0., h=.009):
    """조작판의 단추 하나. glow가 있으면 불이 켜진 단추."""
    a = at(x, y, 0); F = Frame(a, (1, 0)); bbox(m, F, (-s, s), (-s, s), (0, h), "plastic_seat", r=.003, tint=c)
    if glow: m.flat(F, (-s * .7, s * .7), (-s * .7, s * .7), h + .0006, "led", 1, tint=c, group="emit", glow=glow)


def p_console_radar(m):
    """레이더: 자판과 트랙볼, 밝기 손잡이."""
    at = console(m)
    for i in range(4):
        for j in range(8): key(m, at, -.3 + i * .045, -.36 + j * .045, .017, (.75, .75, .72))
    a = at(-.23, .16, 0); F = Frame(a, (1, 0)); bbox(m, F, (-.06, .06), (-.06, .06), (0, .012), "plastic_dark", r=.004, tint=(2, 2, 2)); m.cyl(F, (0, 0), (.012, .03), .026, "paint_color", n=14, caps="Z", tint=(.6, .05, .04))
    for j in range(3): m.cyl(Frame(at(-.05, .1 + j * .1, 0), (1, 0)), (0, 0), (0, .022), .018, "plastic_dark", n=14, caps="Z", tint=(2, 2, 2))
    for j in range(5): key(m, at, -.02, -.36 + j * .07, .014, (.1, .9, .3) if j % 2 else (1., .6, .1), .3)


def p_console_chart(m):
    """전자 해도: 넓은 화면, 자판과 마우스판."""
    at = console(m); a = at(-.24, -.14, 0); F = Frame(a, (1, 0)); bbox(m, F, (-.07, .07), (-.22, .22), (0, .016), "plastic_dark", r=.004, tint=(1.8, 1.8, 1.8))
    for i in range(4):
        for j in range(12): bbox(m, F, (-.056 + i * .029, -.032 + i * .029), (-.2 + j * .034, -.17 + j * .034), (.016, .021), "plastic_dark", r=.002, tint=(3.4, 3.4, 3.4))
    b = Frame(at(-.24, .27, 0), (1, 0)); m.flat(b, (-.09, .09), (-.08, .08), .003, "rubber_base", 1, tint=(1.6, 1.6, 1.8)); bbox(m, b, (-.05, .04), (-.025, .025), (.003, .03), "plastic_dark", r=.01, tint=(2.4, 2.4, 2.4))


def p_console_info(m):
    """항해 정보 화면과 경보 단추의 줄."""
    at = console(m)
    for i in range(3):
        for j in range(9): key(m, at, -.29 + i * .075, -.32 + j * .08, .021, [(.9, .15, .1), (1., .65, .1), (.15, .8, .3), (.8, .85, .9)][(i * 5 + j * 3) % 4], .28 if (i + j) % 3 else 0.)


def p_console_engine(m):
    """기관 조종: 엔진 텔레그래프의 두 손잡이, 둥근 계기 넷(그림은 화면이 얹는다)."""
    at = console(m, False); F = Frame(at(-.2, 0, 0), (1, 0)); bbox(m, F, (-.14, .14), (-.16, .16), (0, .03), "steel_gray", r=.006, tint=(1.5, 1.5, 1.5))
    for y in (-.07, .07):
        m.flat(F, (-.11, .11), (y - .008, y + .008), .0305, "plastic_dark", 1); m.beam(F.p(.02, y, .02), F.p(.06, y, .16), .014, .022, "steel_chrome"); bbox(m, F, (.03, .09), (y - .024, y + .024), (.15, .19), "paint_color", r=.016, tint=(.65, .05, .04) if y > 0 else (.05, .3, .1))
    for y in (-.36, -.12, .12, .36): dial(m, .0995, y, 1.03, .062)
    for j in range(6): key(m, at, -.3, -.4 + j * .035 + (.55 if j > 2 else 0), .013, (.15, .85, .3), .3)
    key(m, at, -.18, .33, .03, (.9, .08, .05), .25, .02)


def dial(m, x, y, z, r):
    """둥근 계기의 테(앞은 -x). 눈금은 화면이 그린다."""
    n = 24; A = [2 * math.pi * i / n for i in range(n + 1)]; p = lambda a, rr, d: O.p(x - d, y + math.cos(a) * rr, z + math.sin(a) * rr); d = lambda a: O.Y * math.cos(a) + Z * math.sin(a)
    for a, b in zip(A[:-1], A[1:]):
        c = d((a + b) / 2); m.quad([p(a, r, 0), p(b, r, 0), p(b, r, .012), p(a, r, .012)], "steel_chrome", c, normals=[d(a), d(b), d(b), d(a)]); m.quad([p(a, r, .012), p(b, r, .012), p(b, r * .9, .006), p(a, r * .9, .006)], "steel_chrome", -O.X)
    for a, c, b in zip(A[:-1:2], A[1::2], A[2::2]): m.quad([p(0, 0, .003), p(a, r * .92, .003), p(c, r * .92, .003), p(b, r * .92, .003)], "plastic_dark", -O.X)


def p_console_comm(m):
    """통신: 수화기 둘, 채널 표시, 단추."""
    at = console(m, False)
    for y in (-.3, .02):
        F = Frame(at(-.17, y, 0), (1, 0)); bbox(m, F, (-.12, .1), (-.05, .05), (0, .02), "plastic_dark", r=.006, tint=(1.6, 1.6, 1.6))
        for u in (-.09, .07): bbox(m, F, (u - .028, u + .028), (-.026, .026), (.02, .058), "plastic_dark", r=.014, tint=(1.1, 1.1, 1.1))
        bbox(m, F, (-.09, .07), (-.014, .014), (.045, .068), "plastic_dark", r=.01, tint=(1.1, 1.1, 1.1))
    for y in (-.27, .05): bbox(m, O, (.092, .1), (y - .13, y + .13), (.96, 1.08), "plastic_dark", r=.004, tint=(1.8, 1.8, 1.8)); m.side(O, (y - .05, y + .06), (1.02, 1.06), .0915, "led", -1, tint=(1., .5, .08), group="emit", glow=.3)
    for i in range(3):
        for j in range(3): key(m, at, -.28 + i * .05, .24 + j * .055, .018, (.75, .75, .72), .0)
    key(m, at, -.08, .3, .024, (1., .08, .05), .3)


def p_helm(m):
    """조타대: 좁은 몸통, 나침반 창, 타각 지시기. 타륜은 따로 돈다(helm_wheel)."""
    k = dict(tint=SHELL); bbox(m, O, (-.14, .3), (-.3, .3), (.08, .94), "laminate_gray", r=.012, **k); bbox(m, O, (-.1, .28), (-.26, .26), (0, .08), "steel_kick", r=.003); slab(m, (-.2, .3), (-.32, .32), .94, .16, "laminate_gray", .06, **k); m.quad([O.p(-.2, -.32, .88), O.p(-.2, .32, .88), O.p(-.14, .3, .84), O.p(-.14, -.3, .84)], "laminate_gray", -Z - O.X, **k)
    bbox(m, O, (.12, .32), (-.3, .3), (1.04, 1.38), "laminate_gray", r=.012, **k); m.side(O, (-.27, .27), (1.09, 1.34), .1195, "plastic_dark", -1)
    m.beam(O.p(-.3, 0, .93), O.p(-.12, 0, .93), .07, .07, "steel_chrome")
    for y in (-.22, .22): bbox(m, O, (-.17, -.12), (y - .03, y + .03), (.955, .985), "plastic_dark", r=.008)


def p_helm_wheel(m):
    """타륜(지름 0.44m). 가운데가 원점이고 x축 둘레로 돈다."""
    torus(m, 0, 0, .2, .016, "rubber_base", tint=(1.2, 1.2, 1.2)); F = O
    for i in range(3): a = math.radians(90 + 120 * i); m.beam(O.p(0, 0, 0), O.p(0, math.cos(a) * .195, math.sin(a) * .195), .012, .03, "steel_chrome")
    bbox(m, F, (-.02, .03), (-.04, .04), (-.04, .04), "steel_chrome", r=.012); bbox(m, F, (-.024, -.02), (-.006, .006), (.17, .2), "paint_color", r=.002, tint=(.9, .5, .05))


def p_pilot_chair(m):
    """항해사의 의자: 바닥 레일, 굵은 기둥, 높은 등받이와 머리 받침, 팔걸이, 발판. 앉은 사람이 -x를 본다."""
    dark = dict(tint=(.05, .055, .065)); f = "fabric"
    for y in (-.2, .2): bbox(m, O, (-.45, .45), (y - .025, y + .025), (0, .03), "steel_kick", r=.004)
    bbox(m, O, (-.2, .2), (-.25, .25), (.03, .06), "steel_gray", r=.006); lathe(m, (0, 0, .06), [(.1, 0), (.1, .015), (.058, .03), (.058, .3), (.058, .3), (.045, .3), (.045, .5)], "steel_kick", 20); bbox(m, O, (-.18, .2), (-.2, .2), (.55, .585), "plastic_dark", r=.008)
    lean = lambda P: P + np.column_stack([.1 * (P[:, 2] - .66), 0 * P[:, 0], 0 * P[:, 0]]); pillow(m, (-.27, .24), (-.265, .265), (.58, .7), f, .05, 3, (0, 0, .015), **dark); pillow(m, (.17, .29), (-.25, .25), (.66, 1.32), f, .05, 3, (.018, 0, 0), warp=lean, **dark); pillow(m, (.17, .27), (-.16, .16), (1.35, 1.53), f, .045, 3, (.01, 0, 0), warp=lean, **dark)
    for y in (-.09, .09): tube(m, [O.p(.27, y, 1.28), O.p(.29, y, 1.4)], .009, "steel_chrome", 6)
    for y in (-.33, .33): pillow(m, (-.2, .22), (y - .045, y + .045), (.86, .92), f, .025, 2, **dark); tube(m, [O.p(.16, y * .8, .62), O.p(.16, y, .66), O.p(.14, y, .87)], .018, "steel_gray", 8, .05)
    pillow(m, (-.44, -.2), (-.2, .2), (.2, .225), "steel_kick", .01, 1); tube(m, [O.p(-.04, 0, .16), O.p(-.32, 0, .205)], .02, "steel_gray", 8)


def p_chart_table(m):
    """해도대 1.7 x 1.1: 얕은 서랍 여덟 줄, 테를 두른 상판, 굽은 전등, 평행자와 디바이더. 해도는 화면이 얹는다."""
    bbox(m, O, (-.5, .5), (-.85, .85), (.1, .92), "laminate_walnut", r=.006); bbox(m, O, (-.45, .48), (-.8, .8), (0, .1), "steel_kick", r=.003); bbox(m, O, (-.55, .52), (-.88, .88), (.92, .95), "laminate_walnut", r=.008, tint=(1.15, 1.15, 1.15))
    for y0, y1 in ((-.83, -.01), (.01, .83)):
        for k in range(6): z = .13 + k * .13; m.side(O, (y0 + .01, y1 - .01), (z, z + .12), -.5005, "laminate_walnut", -1, tint=(1.3, 1.25, 1.2)); bbox(m, O, (-.52, -.5), ((y0 + y1) / 2 - .06, (y0 + y1) / 2 + .06), (z + .05, z + .066), "steel_chrome", r=.004)
    for a, b, c, d in ((-.55, .52, -.88, -.862), (-.55, .52, .862, .88), (.502, .52, -.862, .862)): bbox(m, O, (a, b), (c, d), (.95, .968), "laminate_walnut", r=.003, tint=(1.15, 1.15, 1.15))
    m.cyl(O, (.42, .7), (.95, .97), .05, "plastic_dark", n=16, caps="Z"); m.beam(O.p(.42, .7, .97), O.p(.36, .66, 1.36), .014, .014, "steel_chrome"); m.beam(O.p(.36, .66, 1.36), O.p(.1, .45, 1.42), .014, .014, "steel_chrome"); cone(m, .08, .43, 1.33, 1.43, .075, .03, "plastic_dark", 18); m.cyl(O, (.08, .43), (1.332, 1.336), .06, "led", n=18, caps="z", group="emit", glow=.8, tint=(1., .85, .6))
    G = Frame(O.p(-.12, -.3, .9525), (.92, .38))
    for d in (0, .07): bbox(m, G, (-.22, .22), (d - .016, d + .016), (0, .005), "steel_chrome", r=.002, tint=(1.1, .95, .5))
    for u in (-.14, .14): m.beam(G.p(u, 0, .007), G.p(u + .03, .07, .007), .008, .003, "steel_chrome", tint=(1.1, .95, .5))
    m.beam(O.p(.12, -.12, .958), O.p(.02, .02, .958), .006, .006, "steel_chrome"); m.beam(O.p(.12, -.12, .958), O.p(.06, .05, .958), .006, .006, "steel_chrome"); bbox(m, O, (-.3, -.292), (.3, .47), (.953, .961), "paint_color", r=.003, tint=(.7, .5, .05))


def p_bridge_panel(m):
    """창 위의 계기판(폭 2.4m). z = 0이 천장이고 앞(-x)에 둥근 계기 넷."""
    k = dict(tint=SHELL); bbox(m, O, (-.02, .2), (-1.2, 1.2), (-.3, -.01), "laminate_gray", r=.012, **k)
    for y in (-.84, -.28, .28, .84): dial(m, -.021, y, -.155, .105)


def p_flag_locker(m):
    """신호기함: 칸마다 말아 둔 깃발."""
    h = 1.35; bbox(m, O, (.12, .16), (-.55, .55), (0, h), "laminate_maple", r=.003); C = [(.7, .04, .05), (.05, .15, .55), (.85, .7, .05), (.85, .85, .82), (.03, .03, .035)]
    for i in range(7): y = -.55 + i * 1.082 / 6; bbox(m, O, (-.18, .12), (y, y + .018), (0, h), "laminate_maple", r=.002)
    for j in range(7): z = .06 + j * (h - .08) / 6; bbox(m, O, (-.18, .12), (-.55, .55), (z - .009, z + .009), "laminate_maple", r=.002)
    for i in range(6):
        for j in range(6):
            Q = Frame(O.p(-.15, -.55 + (i + .5) * 1.082 / 6 + .009, .06 + (j + .5) * (h - .08) / 6), (1, 0)); c = C[(i * 3 + j * 2 + i * j) % 5]; c2 = C[(i + j * 3 + 1) % 5]
            for u0, u1, c_ in ((0, .1, c), (.1, .24, c2)): roll(m, Q, u0, u1, .055, c_)


def roll(m, F, x0, x1, r, tint):
    """앞뒤로 누운 두루마리."""
    n = 10; A = [2 * math.pi * i / n for i in range(n + 1)]; d = lambda a: F.Y * math.cos(a) + Z * math.sin(a); p = lambda a, x: F.p(x, 0, -.02) + d(a) * r
    for a, b in zip(A[:-1], A[1:]): m.quad([p(a, x0), p(b, x0), p(b, x1), p(a, x1)], "fabric", d((a + b) / 2), normals=[d(a), d(b), d(b), d(a)], tint=tint)
    for a, c, b in zip(A[:-1:2], A[1::2], A[2::2]): m.quad([F.p(x0, 0, -.02), p(a, x0), p(c, x0), p(b, x0)], "fabric", -F.X, tint=tint)


def p_bunk(m):
    """선실의 이층 침대 2.0 x 0.9 x 1.8. 벽은 +x 쪽이고 길이는 y를 따라간다: 서랍 두 칸, 매트리스와 이불, 떨어짐 막이, 사다리, 걷어 둔 커튼."""
    for z in (0., 1.02):
        bbox(m, O, (-.45, .45), (-1., 1.), (z + (.04 if z == 0 else 0), z + .3), "laminate_maple", r=.008); bbox(m, O, (-.42, .42), (-.95, .95), (z + .3, z + .43), "fabric", r=.03, tint=(.8, .8, .78)); bbox(m, O, (-.43, .43), (-.95, .45), (z + .4, z + .48), "fabric", r=.03, tint=(.1, .19, .33)); bbox(m, O, (-.28, .28), (.55, .9), (z + .43, z + .53), "fabric", r=.04, tint=(.84, .84, .82)); bbox(m, O, (-.46, -.44), (-.4, .98), (z + .36, z + .56), "laminate_maple", r=.006)
    for y in (-.98, .98): bbox(m, O, (-.45, .45), (y - .02, y + .02), (0, 1.8), "laminate_maple", r=.006)
    for y in (-.94, .02): m.side(O, (y, y + .92), (.08, .27), -.4505, "laminate_maple", -1, tint=(1.12, 1.12, 1.12)); bbox(m, O, (-.464, -.45), (y + .38, y + .54), (.18, .195), "steel_chrome", r=.004)
    for y in (-.9, -.6): m.beam(O.p(-.5, y, .02), O.p(-.47, y, 1.5), .028, .028, "steel_chrome")
    for z in (.3, .58, .86, 1.14): m.beam(O.p(-.49, -.9, z), O.p(-.49, -.6, z), .024, .024, "steel_chrome")
    for z in (.98, 1.98 - .2): m.beam(O.p(-.44, -.96, z), O.p(-.44, .96, z), .014, .014, "steel_chrome")
    for z in (.5, 1.5 - .02):      # 걷어 둔 커튼의 주름
        for i in range(7): y = .72 + i * .034; bbox(m, O, (-.455 - (i % 2) * .018, -.43 - (i % 2) * .018), (y, y + .036), (z, z + (.47 if z < 1 else .3)), "fabric", r=.01, tint=(.12, .24, .3))


PROTOS = dict(chair=p_chair, desk2=p_desk2, podium=p_podium, office_desk=p_office_desk, office_chair=p_office_chair, cabinet=p_cabinet, bookshelf=p_bookshelf, table_meeting=p_table_meeting, lab_bench=p_lab_bench, stool=p_stool, rack=p_rack, bed=p_bed, wardrobe=p_wardrobe,
              sofa=p_sofa, table_low=p_table_low, table_cafe=p_table_cafe, locker=p_locker, bench=p_bench, washer=p_washer, vending=p_vending, treadmill=p_treadmill, weight_bench=p_weight_bench, reading_table=p_reading_table, stack=p_stack, seat=p_seat, toilet=p_toilet,
              urinal=p_urinal, sink=p_sink, workbench=p_workbench, door=p_door, extinguisher=p_extinguisher, hoop=p_hoop,
              # 층 파일이 차례 번호를 적으므로 새 원형은 늘 끝에 붙인다
              clock=p_clock, notice_board=p_notice_board, directory=p_directory, dispenser=p_dispenser, lift_call=p_lift_call, screen_case=p_screen_case, mark_board=p_mark, mark_blind=p_mark,
              blind_roll=p_blind_roll, blind_cloth=p_blind_cloth, blind_bar=p_blind_bar, screen_cloth=p_screen_cloth, can=p_can, bottle=p_bottle, cup=p_cup, stream=p_stream,
              console_radar=p_console_radar, console_chart=p_console_chart, console_info=p_console_info, console_engine=p_console_engine, console_comm=p_console_comm, helm=p_helm, helm_wheel=p_helm_wheel, pilot_chair=p_pilot_chair, chart_table=p_chart_table, bridge_panel=p_bridge_panel,
              flag_locker=p_flag_locker, bunk=p_bunk, mark_lens=p_mark,
              # 변형: 같은 자리에 섞어 놓아 되풀이를 감춘다
              stack_b=lambda m: p_stack(m, 47, .72), stack_c=lambda m: p_stack(m, 58, .95), bookshelf_b=lambda m: p_bookshelf(m, 33), bed_b=lambda m: p_bed(m, 19), chair_ply=p_chair_ply, chair_stack=p_chair_stack,
              socket=p_socket, switch=p_switch, thermostat=p_thermostat, alarm=p_alarm, hydrant=p_hydrant, exit_sign=p_exit_sign, emergency_light=p_emergency_light, smoke=p_smoke, sprinkler=p_sprinkler, speaker=p_speaker, hatch=p_hatch, cassette=p_cassette, ac_stand=p_ac_stand,
              towel=p_towel, dryer=p_dryer, partition=p_partition, partition_side=p_partition_side, hooks=p_hooks, curtain=p_curtain, fume_hood=p_fume_hood, cylinders=p_cylinders, counter=p_counter, menu_board=p_menu_board, tray_cart=p_tray_cart, scoreboard=p_scoreboard, ball_cart=p_ball_cart,
              plant=p_plant, plant_small=p_plant_small, bins=p_bins, bin=p_bin, umbrella_stand=p_umbrella_stand, laptop=p_laptop, books_pile=p_books_pile, notebook=p_notebook, papers=p_papers, mug=p_mug, tumbler=p_tumbler, paper_cup=p_paper_cup, backpack=p_backpack, bag_hung=p_bag_hung,
              jacket=p_jacket, carton=p_carton, cartons=p_cartons, tray=p_tray, cable=p_cable)
# 멀리서 쓰는 가벼운 판
FAR = dict(chair=far_chair, chair_ply=far_chair, desk2=far_desk2, office_desk=far_office_desk, office_chair=far_office_chair, cabinet=far_cabinet, bookshelf=far_bookshelf, bookshelf_b=far_bookshelf, lab_bench=far_lab_bench, rack=far_rack, bed=far_bed, bed_b=far_bed, sofa=far_sofa, reading_table=far_reading_table,
           stack=far_stack, stack_b=lambda m: far_stack(m, 47), stack_c=lambda m: far_stack(m, 58), seat=far_seat)
# 원형마다 가벼운 판으로 바꾸는 거리(near)와 그리는 가장 먼 거리(until), m. 화질 배율이 곱해진다. 칸(8m) 단위로 고르므로 실제로는 몇 m 더 멀다. 없는 것은 앱의 기본값(46m)이다
SMALL = ("socket", "switch", "thermostat", "smoke", "sprinkler", "speaker", "hatch", "plant_small", "laptop", "books_pile", "notebook", "papers", "mug", "tumbler", "paper_cup", "tray", "cable", "bin")
LODS = {**{k: dict(near=5) for k in ("chair", "chair_ply", "office_chair", "desk2", "office_desk", "seat", "lab_bench")}, **{k: dict(near=6) for k in ("stack", "stack_b", "stack_c", "bookshelf", "bookshelf_b", "rack", "bed", "bed_b", "sofa", "reading_table", "cabinet")},
        **{k: dict(until=13) for k in SMALL}, **{k: dict(until=20) for k in ("backpack", "bag_hung", "jacket", "carton", "cartons", "partition_side", "emergency_light", "towel", "dryer", "chair_stack", "umbrella_stand", "hooks")}}
# 바닥에 그늘을 지우는 판: (x0, x1, y0, y1, 높이, 가리는 정도). radiosity.shade_floor가 읽는다
SLABS = dict(chair=[(-.2, .2, -.2, .2, .42, .75)], chair_ply=[(-.2, .2, -.2, .2, .42, .75)], desk2=[(-.225, .225, -.65, .65, .72, .9), (-.18, -.17, -.57, .57, .4, .6)], podium=[(-.45, .4, -.31, .31, .06, 1.)], office_desk=[(-.35, .35, -.7, .7, .72, .9), (-.26, .3, .27, .67, .06, 1.)], office_chair=[(-.24, .24, -.24, .24, .42, .8), (-.25, .25, -.25, .25, .1, .3)],
             cabinet=[(-.225, .225, -.45, .45, .03, 1.)], bookshelf=[(-.15, .15, -.45, .45, .05, 1.)], bookshelf_b=[(-.15, .15, -.45, .45, .05, 1.)], table_meeting=[(-.6, .6, -1.2, 1.2, .7, .9)], lab_bench=[(-.75, .75, -1.5, 1.5, .1, 1.)], stool=[(-.16, .16, -.16, .16, .58, .7)], rack=[(-.24, .24, -.59, .59, .12, .9)], bed=[(-1., 1., -.5, .5, .06, 1.)], bed_b=[(-1., 1., -.5, .5, .06, 1.)],
             wardrobe=[(-.3, .3, -.45, .45, .05, 1.)], sofa=[(-.42, .46, -.95, .95, .1, 1.)], table_low=[(-.3, .3, -.55, .55, .3, .85)], table_cafe=[(-.375, .375, -.6, .6, .7, .85)], locker=[(-.25, .25, -.45, .45, .05, 1.)], bench=[(-.2, .2, -.75, .75, .41, .7)], washer=[(-.3, .3, -.3, .3, .03, 1.)], vending=[(-.4, .4, -.5, .5, .05, 1.)], treadmill=[(-.85, .85, -.4, .4, .06, 1.)],
             weight_bench=[(-.6, .6, -.14, .14, .4, .8)], reading_table=[(-.6, .6, -.9, .9, .7, .9)], stack=[(-.3, .3, -1.2, 1.2, .05, 1.)], stack_b=[(-.3, .3, -1.2, 1.2, .05, 1.)], stack_c=[(-.3, .3, -1.2, 1.2, .05, 1.)], seat=[(-.24, .24, -.27, .27, .4, .8)], sink=[(0, .5, -.35, .35, .7, .7)], workbench=[(-.4, .4, -.9, .9, .22, .9)], ac_stand=[(-.35, 0, -.27, .27, .03, 1.)],
             plant=[(-.18, .18, -.18, .18, .05, 1.), (-.4, .4, -.4, .4, .9, .45)], counter=[(-.6, .42, -.75, .75, .08, 1.)], bins=[(-.36, 0, -.6, .6, .03, 1.)], fume_hood=[(-.43, .42, -.75, .75, .08, 1.)], cylinders=[(-.28, 0, -.26, .26, .02, .9)], bunk=[(-.45, .45, -1., 1., .05, 1.)], tray_cart=[(-.24, .24, -.34, .34, .2, .8)], ball_cart=[(-.28, .28, -.43, .43, .24, .8)],
             dispenser=[(-.36, 0, -.16, .16, .04, 1.)], cartons=[(-.18, .18, -.26, .68, .02, 1.)], carton=[(-.16, .16, -.22, .22, .02, 1.)], chair_stack=[(-.26, .2, -.2, .2, .42, .9)])


def build_all():
    """원형마다의 Mesh와 멀리서 쓰는 가벼운 판. {이름: (Mesh, Mesh 또는 None)}"""
    out = {}
    for k, f in PROTOS.items():
        m = Mesh(); f(m); far = None
        if k in FAR: far = Mesh(); FAR[k](far)
        out[k] = (m, far)
    return out
