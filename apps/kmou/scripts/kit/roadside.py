"""길가에 되풀이되는 것의 원형: 방파벽 위의 강관 난간, 초록 철망 울타리, 연두색 낮은 울타리, 갈색 쇠 울타리, 은빛 외팔 가로등, 짙은 기역자 가로등, 갈색 마당등.

모양과 치수는 2025년 11월의 로드뷰에서 봤다(campus/refs/ledger-street.md). build_props.py가 원형으로 담고 자리마다 되풀이해 그린다.
함수의 꼴: f(m, far). far면 멀리서 보는 성긴 판이다. +x가 줄을 따라가는 방향(등은 찻길 쪽)이고 가운데가 원점이다.
"""
import math

import numpy as np
from mesh import Frame, Z
from parts import bbox

O = Frame((0, 0, 0), (1, 0))
GREEN, SHADE, IRON, TUBE = (.05, .42, .26), (.02, .2, .12), (.075, .05, .04), (.62, .64, .66)


def rail(m, far):
    """방파벽 꼭대기의 난간 한 칸(3.25m): 둘씩 붙어 선 굵은 기둥과 가는 기둥, 가로 강관 다섯."""
    c = dict(mat="paint_color", tint=TUBE)
    for x in (-1.5, -1.16): m.beam(O.p(x, 0, 0), O.p(x, 0, 1.18), .06, .06, **c)
    for z in (.3, .52, .74, .96, 1.12) if not far else (.52, 1.12): m.beam(O.p(-1.62, 0, z), O.p(1.63, 0, z), .035 if not far else .05, .035 if not far else .05, **c)
    if not far: [m.beam(O.p(x, 0, 0), O.p(x, 0, 1.0), .03, .03, **c) for x in (-.3, .55)]


def mesh(m, far):
    """코트와 운동장의 초록 철망 울타리 한 칸(4m x 5m). 아래 2.4m에는 가림막을 쳤다."""
    c = dict(mat="paint_color", tint=GREEN); m.beam(O.p(-2, 0, 0), O.p(-2, 0, 5.05), .09, .09, **c)
    for z in (.12, 2.45, 5.) if not far else (5.,): m.beam(O.p(-2, 0, z), O.p(2, 0, z), .05, .05, **c)
    for s in (-1, 1): m.rect(O, (-1.96, 1.96), (.15, 2.42), .012 * s, "paint_color", s, tint=SHADE)
    if far: return
    for z in np.arange(2.8, 4.9, .36): [m.rect(O, (-2, 2), (z, z + .016), 0, "paint_color", s, tint=GREEN) for s in (-1, 1)]
    for x in np.arange(-1.7, 1.9, .36): [m.rect(O, (x, x + .016), (2.45, 5.), 0, "paint_color", s, tint=GREEN) for s in (-1, 1)]


def lawn(m, far):
    """운동장 북쪽의 연두색 철망 울타리 한 칸(2m x 1.8m)."""
    c = dict(mat="paint_color", tint=(.2, .5, .05)); m.beam(O.p(-1, 0, 0), O.p(-1, 0, 1.9), .07, .07, **c); [m.beam(O.p(-1, 0, z), O.p(1, 0, z), .035, .035, **c) for z in ((.15, 1., 1.8) if not far else (1.8,))]
    if far: return
    for x in np.arange(-.9, 1, .1): [m.rect(O, (x, x + .01), (.15, 1.8), 0, "paint_color", s, tint=c["tint"]) for s in (-1, 1)]


def iron(m, far):
    """족구장과 농구장의 갈색 쇠 울타리 한 칸(2.6m): 머리가 둥근 살 1.45m, 그 위로 그물을 친 높은 기둥."""
    c = dict(mat="paint_color", tint=IRON); m.beam(O.p(-1.3, 0, 0), O.p(-1.3, 0, 3.1), .08, .08, **c)
    for z in (.18, 1.22, 1.55, 3.05) if not far else (1.22, 3.05): m.beam(O.p(-1.3, 0, z), O.p(1.3, 0, z), .045, .045, **c)
    if far: return
    X = np.linspace(-1.17, 1.17, 15)
    for i, x in enumerate(X):
        m.beam(O.p(x, 0, .1), O.p(x, 0, 1.38), .02, .02, **c)
        if i % 2 == 0 and i < 14: r = (X[1] - X[0]) / 2; P = [O.p(x + r - math.cos(a) * r, 0, 1.38 + math.sin(a) * r) for a in np.linspace(0, math.pi, 5)]; [m.beam(a, b, .02, .02, **c) for a, b in zip(P, P[1:])]
    for z in np.arange(1.75, 3., .2): [m.rect(O, (-1.3, 1.3), (z, z + .012), 0, "paint_color", s, tint=IRON) for s in (-1, 1)]
    for x in np.arange(-1.1, 1.3, .2): [m.rect(O, (x, x + .012), (1.55, 3.05), 0, "paint_color", s, tint=IRON) for s in (-1, 1)]


def cable_post(m, far):
    """도서관 신관 앞길의 갓돌 쪽: 노란 띠를 두른 검은 말뚝 둘과 그 사이를 잇는 철선 셋. 한 칸이 3.6m다."""
    c = dict(mat="plastic_dark", tint=(.5, .5, .5))
    for x in (-.17, .17):
        m.cyl(O, (x, 0), (0, .95), .055, n=10 if not far else 5, caps="Z", **c)
        if not far: m.cyl(O, (x, 0), (0, .05), .11, n=10, caps="Z", **c); [m.cyl(O, (x, 0), (z, z + .07), .058, "paint_color", n=10, tint=(.75, .5, .02)) for z in (.62, .8)]
    for z in (.3, .52, .76) if not far else (.52,): [m.beam(O.p(s * .2, 0, z), O.p(s * 1.8, 0, z), .034, .034, "paint_color", tint=(.1, .075, .025)) for s in (-1, 1)]


def lamp_arm(m, far=False):
    """해안 길과 안쪽 길의 은빛 외팔 가로등: 위로 가늘어지는 8m 기둥, 뾰족한 머리, 활처럼 뻗은 팔과 달걀꼴 등."""
    c = dict(mat="steel_white", tint=(.86, .88, .9)); m.cyl(O, (0, 0), (0, 3.2), .1, n=10, **c); m.cyl(O, (0, 0), (3.2, 8.2), .07, n=10, **c); m.cyl(O, (0, 0), (8.2, 9.), .025, n=6, caps="Z", **c); m.cyl(O, (0, 0), (0, .35), .17, n=10, caps="Z", **c); P = [O.p(1.5 * t, 0, 7.3 + .55 * math.sin(t * 1.5)) for t in np.linspace(0, 1, 5)]
    for a, b in zip(P, P[1:]): m.beam(a, b, .06, .06, **c)
    bbox(m, O, (1.4, 2.15), (-.15, .15), (7.78, 7.96), "steel_gray", r=.07, tint=(2., 2.05, 2.1)); m.flat(O, (1.5, 2.05), (-.1, .1), 7.778, "led", -1, group="emit", glow=1.)


def lamp_hook(m, far=False):
    """도서관 신관 둘레의 짙은 기역자 가로등: 9m 기둥, 거의 수평인 긴 팔, 기둥 중간의 낮은 등."""
    c = dict(mat="paint_color", tint=(.045, .05, .055)); m.cyl(O, (0, 0), (0, 8.9), .085, n=10, caps="Z", **c); m.cyl(O, (0, 0), (0, .08), .24, n=12, caps="Z", **c); m.beam(O.p(0, 0, 8.75), O.p(1.7, 0, 8.95), .07, .09, **c); m.beam(O.p(0, 0, 4.9), O.p(-.5, 0, 4.95), .05, .06, **c)
    for x0, x1, z in ((1.5, 2.2, 8.9), (-.75, -.4, 4.9)): bbox(m, O, (x0, x1), (-.12, .12), (z, z + .1), "plastic_dark", r=.02); m.flat(O, (x0 + .06, x1 - .06), (-.09, .09), z - .002, "led", -1, group="emit", glow=1.)


def lamp_yard(m, far=False):
    """건물 마당의 갈색 기둥등: 5m 기둥, 비스듬히 얹은 네모 등."""
    c = dict(mat="paint_color", tint=(.16, .09, .06)); m.cyl(O, (0, 0), (0, 1.1), .075, n=10, caps="Z", **c); m.cyl(O, (0, 0), (1.1, 4.9), .05, n=10, **c); m.cyl(O, (0, 0), (0, .12), .14, n=10, caps="Z", **c); m.beam(O.p(0, 0, 4.8), O.p(.5, 0, 5.05), .06, .06, **c); bbox(m, O, (.35, .85), (-.14, .14), (5., 5.1), "plastic_dark", r=.02); m.flat(O, (.42, .78), (-.1, .1), 4.998, "led", -1, group="emit", glow=1.)


# (이름, 만드는 함수, 등의 자리, 제 높이를 쓰는지)
ROADSIDE = [("cable_post", cable_post, None, True), ("pipe_rail", rail, None, True), ("mesh_fence", mesh, None, True), ("iron_fence", iron, None, True), ("lawn_fence", lawn, None, True), ("lamp_arm", lamp_arm, dict(y=7.75, x=1.75, power=1.25), False), ("lamp_hook", lamp_hook, dict(y=8.88, x=1.85, power=1.4), False), ("lamp_yard", lamp_yard, dict(y=4.95, x=.6, power=.45), False)]
