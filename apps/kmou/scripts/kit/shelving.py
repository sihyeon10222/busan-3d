"""책장, 서가, 수납장의 원형. 책은 책등의 인쇄 그림(prints.books)을 입힌 얇은 상자다. 재질이 놓인 자리마다 그림의 칸을 밀어 같은 서가라도 책이 다르다."""
import math

import numpy as np
from mesh import Z
from parts import bbox
from prints import SPINES, cell, cover, spine
from seating import glide
from shapes import O, lathe, panel, pillow, printed, slabtop, tube

PAGES = (.72, .68, .58)
IVORY = dict(mat="steel_white", tint=(.93, .9, .82))


def book(m, F, k, x, y, w, h, d, lean=0., left=True, right=True):
    """책 한 권. F의 x = 책등이 보는 쪽의 반대(깊이), y = 옆, z = 위. (x, y) = 책등의 왼쪽 아래. lean = 위가 -y 쪽으로 기운 각."""
    c, s = math.cos(lean), math.sin(lean); q = lambda a, b, z: F(x + a, y + b * c - z * s, z * c + b * s); u0, u1, v0, v1 = spine(k); a0, a1, b0, b1 = cover(k); face = lambda P, n, mat, uv, t=(1, 1, 1): m.quad(P, mat, n, uv=uv, tint=t); X = F(1, 0, 0) - F(0, 0, 0); Y = F(0, 1, 0) - F(0, 0, 0)
    face([q(0, 0, 0), q(0, w, 0), q(0, w, h), q(0, 0, h)], -X, "print_books", [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]); C = [(a0, b0), (a1, b0), (a1, b1), (a0, b1)]
    if left: face([q(0, 0, 0), q(d, 0, 0), q(d, 0, h), q(0, 0, h)], -Y, "print_books", C)
    if right: face([q(0, w, 0), q(d, w, 0), q(d, w, h), q(0, w, h)], Y, "print_books", C)
    face([q(.002, .002, h - .002), q(.002, w - .002, h - .002), q(d, w - .002, h - .002), q(d, .002, h - .002)], Z, "paint_color", None, PAGES)


def row(m, F, y0, y1, tall, rng, full=.86, deep=.17):
    """한 칸의 책 줄. F(깊이, 옆, 위) -> 점. 몇 묶음으로 나눠 채우고, 묶음 끝의 책은 기대거나 북엔드가 받친다."""
    y = y0 + rng.uniform(0, .015); base = rng.uniform(.2, .235); k = int(rng.integers(SPINES))
    while y < y1 - .02:
        run = rng.uniform(.28, .75); end = min(y1 - .006, y + run); prev = 0.; first = True
        while y < end - .012:
            w = float(np.clip(rng.gamma(4.2, .0062), .011, .058)); h = min(tall, base + rng.normal(0, .018) + (.03 if rng.random() < .12 else 0)); d = deep + rng.uniform(-.015, .015)
            if y + w > end: break
            k = (k * 7 + 13 + int(rng.integers(5))) % SPINES; book(m, F, k, rng.uniform(.004, .014), y, w, h, d, left=first or prev < h - .004, right=True); prev = h; y += w + .0008; first = False
        if rng.random() < .5 and y + .12 < y1: w = .022; h = min(tall, base); a = rng.uniform(.1, .22); y += h * math.sin(a); book(m, F, int(rng.integers(SPINES)), .008, y, w, h, deep, a); y += w + .012      # 앞의 책에 기댄 책
        elif y + .1 < y1 and rng.random() < .75: B = [F(.03, y + .002, 0), F(.14, y + .002, 0), F(.14, y + .002, .13), F(.03, y + .002, .13)]; m.quad(B, "steel_gray", F(0, 1, 0) - F(0, 0, 0)); m.quad([b - (F(0, .002, 0) - F(0, 0, 0)) for b in B], "steel_gray", F(0, 0, 0) - F(0, 1, 0))
        if rng.random() > full: y += rng.uniform(.06, .22)
        else: y += rng.uniform(.002, .02)
        if rng.random() < .1 and y + .2 < y1:      # 눕혀 쌓은 책
            z = 0.
            for _ in range(int(rng.integers(2, 5))): t = rng.uniform(.018, .034); q = int(rng.integers(SPINES)); u0, u1, v0, v1 = spine(q); G = lambda a, b, c, z=z: F(a, y + b, z + c); m.quad([G(.01, 0, 0), G(.01, .2, 0), G(.01, .2, t), G(.01, 0, t)], "print_books", F(0, 0, 0) - F(1, 0, 0), uv=[(u0, v1), (u0, v0), (u1, v0), (u1, v1)]); a0, a1, b0, b1 = cover(q); m.quad([G(.01, 0, t), G(.01, .2, t), G(.15, .2, t), G(.15, 0, t)], "print_books", Z, uv=[(a0, b0), (a1, b0), (a1, b1), (a0, b1)]); [m.quad([G(.01, b, 0), G(.15, b, 0), G(.15, b, t), G(.01, b, t)], "paint_color", (F(0, 1, 0) - F(0, 0, 0)) * s, tint=PAGES) for b, s in ((0, -1), (.2, 1))]; z += t
            y += .23


def far_row(m, F, y0, y1, h, k):
    """멀리서 본 한 칸: 책등 그림을 이어 붙인 띠 하나와 윗면."""
    n = (y1 - y0) / .031 / 32; r = k % 4; v0, v1 = 1 - (r * 256 + 250) / 1024, 1 - (r * 256 + 4) / 1024; u = (k * 5 % 32) / 32; m.quad([F(.01, y0, 0), F(.01, y1, 0), F(.01, y1, h), F(.01, y0, h)], "print_books", F(0, 0, 0) - F(1, 0, 0), uv=[(u, v0), (u + n, v0), (u + n, v1), (u, v1)]); m.quad([F(.01, y0, h), F(.01, y1, h), F(.17, y1, h), F(.17, y0, h)], "paint_color", Z, tint=(.4, .37, .32))


def case(m, w, d, h, shelves, mat, tint, back=True, t=.018, F=O):
    """열린 책장의 몸: 옆판, 등판, 선반, 위판."""
    k = dict(mat=mat, tint=tint)
    for y in (-w / 2, w / 2 - t): panel(m, (-d / 2, d / 2), (y, y + t), (0, h), faces="xXyYZ", F=F, **k)
    if back: panel(m, (d / 2 - .006, d / 2), (-w / 2 + t, w / 2 - t), (.05, h), faces="xX", F=F, **k)
    for z in shelves: panel(m, (-d / 2 + .003, d / 2 - .006), (-w / 2 + t, w / 2 - t), (z - t, z), upright=False, faces="xzZ", F=F, **k)
    m.box(F, (-d / 2 + .02, -d / 2 + .03), (-w / 2 + t, w / 2 - t), (0, shelves[0] - t), "paint_color", faces="x", tint=(.05, .04, .035))


SHELF = [.07, .43, .79, 1.15, 1.5]
WOOD = ("laminate_maple", (.98, .9, .8))


def p_bookshelf(m, seed=21):
    """연구실 책장 0.9 x 0.3 x 1.9: 책과 문서철, 빈자리, 액자 대신 화분 하나."""
    r = np.random.default_rng(seed); case(m, .9, .3, 1.9, [*SHELF, 1.9], *WOOD)
    for i, z in enumerate(SHELF):
        F = lambda a, b, c, z=z: O.p(-.14 + a, b, z + c)
        if i == 0: binders(m, F, -.42, .2, r); [bbox(m, O, (-.12, .1), (.22, .41), (z + j * .055, z + j * .055 + .05), "paint_color", r=.002, tint=((.35, .4, .45), (.62, .6, .55), (.2, .24, .3))[j]) for j in range(3)]
        elif i == 3: row(m, F, -.428, .12, .3, r); lathe(m, (.0, .28, z), [(.045, 0), (.06, .09), (.055, .09), (.05, .08), (0, .08)], "porcelain", 12); tuft(m, (0, .28, z + .08), .16, r, 14)
        else: row(m, F, -.428, .428, .31, r)


def binders(m, F, y0, y1, r, h=.31):
    """문서철 줄."""
    y = y0; X = F(1, 0, 0) - F(0, 0, 0); Y = F(0, 1, 0) - F(0, 0, 0); C = [(.05, .12, .24), (.03, .035, .045), (.05, .12, .24), (.3, .05, .045), (.7, .69, .65), (.06, .18, .11), (.03, .035, .045), (.35, .36, .37)]
    while y + .07 < y1:
        k = int(r.integers(8)); w = [.045, .07, .07][int(r.integers(3))]; u0, u1, v0, v1 = cell(f"binder{k}"); m.quad([F(.0, y, 0), F(.0, y + w, 0), F(.0, y + w, h), F(.0, y, h)], "print_paper", -X, uv=[(u0, v0), (u1, v0), (u1, v1), (u0, v1)])
        for b, s in ((y, -1), (y + w, 1)): m.quad([F(0, b, 0), F(.27, b, 0), F(.27, b, h), F(0, b, h)], "paint_color", Y * s, tint=C[k])
        m.quad([F(0, y, h), F(0, y + w, h), F(.27, y + w, h), F(.27, y, h)], "paint_color", Z, tint=(.5, .49, .46)); y += w + .002
        if r.random() < .1: y += .08


def tuft(m, c, size, r, n=16, width=.02):
    """화분의 잎 한 무더기. 잎 하나는 휜 띠 셋이고 앞뒤를 다 그린다."""
    for i in range(n):
        a = i * 2.399 + r.uniform(-.3, .3); up = r.uniform(.5, 1.); d = np.array([math.cos(a), math.sin(a)]); s = np.array([-d[1], d[0]]); L = size * r.uniform(.7, 1.15); pts = [(0, 0, .25), (.35 * L * (1.3 - up), .55 * L * up, 1.), (.75 * L * (1.35 - up), .85 * L * up, .8), (1.05 * L * (1.4 - up), .8 * L * up, .06)]; g = r.uniform(.6, 1.)
        for p, q in zip(pts[:-1], pts[1:]):
            e = lambda t, k: O.p(c[0] + d[0] * t[0] + s[0] * width * t[2] * k, c[1] + d[1] * t[0] + s[1] * width * t[2] * k, c[2] + t[1]); P = [e(p, -1), e(p, 1), e(q, 1), e(q, -1)]
            for h in (Z, -Z): m.quad(P, "leaf_indoor", h + 1e-3 * O.X, tint=(g, g, g * .9))


def far_bookshelf(m):
    case(m, .9, .3, 1.9, [*SHELF, 1.9], *WOOD)
    for i, z in enumerate(SHELF): far_row(m, lambda a, b, c, z=z: O.p(-.14 + a, b, z + c), -.42, .42 - (i % 3) * .1, .225, i * 3)


LEVELS = [.1, .46, .82, 1.18, 1.54]


def stack_body(m):
    """도서관 양면 서가의 몸: 아이보리 철판 기둥과 선반, 나무 마구리와 분류 표지."""
    for y in (-1.2, 1.176): panel(m, (-.29, .29), (y, y + .024), (0, 2.02), "laminate_maple", tint=(.9, .72, .52)); s = -1 if y < 0 else 1; e = y if y < 0 else y + .024; bbox(m, O, (-.11, .11), tuple(sorted((e, e + s * .006))), (1.52, 1.66), "alu_silver", r=.002); m.rect(O, (-.1, .1), (1.53, 1.65), e + s * .0065, "paint_color", s, tint=(.82, .82, .79)); m.rect(O, (-.1, .1), (1.62, 1.65), e + s * .0068, "paint_color", s, tint=(.05, .14, .28))
    m.box(O, (-.29, .29), (-1.176, 1.176), (1.985, 2.005), **IVORY)
    for y in (-.4, .4): m.box(O, (-.02, .02), (y - .02, y + .02), (.06, 1.985), faces="xXyY", **IVORY)
    m.box(O, (-.27, .27), (-1.176, 1.176), (.0, .08), faces="xX", mat="steel_white", tint=(.6, .57, .5))
    for z in LEVELS: m.box(O, (-.285, .285), (-1.176, 1.176), (z - .02, z), **IVORY); [m.side(O, (-1.17, 1.17), (z - .017, z - .003), s * .2856, "paint_color", s, tint=(.66, .65, .6)) for s in (-1, 1)]
    for s in (-1, 1): m.side(O, (-1.176, 1.176), (.08, 1.98), s * .004, "steel_white", s, tint=(.7, .67, .6))


def p_stack(m, seed=31, full=.9):
    """양면 서가 2.4 x 0.6 x 2.0: 칸마다 책 예순 권 남짓, 빈자리와 북엔드."""
    r = np.random.default_rng(seed); stack_body(m)
    for z in LEVELS:
        for s in (-1, 1): row(m, lambda a, b, c, z=z, s=s: O.p(s * (.275 - a), b * s * -1 if s > 0 else b, z + c), -1.165, 1.165, .3, r, full)


def far_stack(m, seed=31):
    stack_body(m)
    for i, z in enumerate(LEVELS):
        for s in (-1, 1): far_row(m, lambda a, b, c, z=z, s=s: O.p(s * (.275 - a), b * s * -1 if s > 0 else b, z + c), -1.16, 1.16 - ((i * 7 + seed + s) % 5) * .13, .225, i * 3 + s + seed)


def p_cabinet(m):
    """철제 서류장 0.9 x 0.45 x 1.8: 위는 유리 미닫이 너머 문서철, 아래는 서랍 셋. 색은 인스턴스가 준다."""
    W = dict(mat="steel_white"); r = np.random.default_rng(9); x0 = -.225
    for y in (-.45, .43): m.box(O, (x0, .225), (y, y + .02), (.02, 1.8), faces="xXyY", **W)
    m.box(O, (x0, .225), (-.45, .45), (1.78, 1.8), **W); m.side(O, (-.43, .43), (.02, 1.78), .215, "steel_white", -1); m.side(O, (-.45, .45), (.02, 1.8), .225, "steel_white", 1); m.box(O, (x0, .22), (-.43, .43), (.86, .885), faces="xzZ", **W); m.box(O, (x0 + .02, .22), (-.43, .43), (1.31, 1.33), faces="xzZ", **W); m.box(O, (-.2, .2), (-.42, .42), (0, .03), "plastic_dark", faces="xXyY")
    for z in (.885, 1.33): binders(m, lambda a, b, c, z=z: O.p(x0 + .06 + a * .5, b, z + c), -.42, .42, r)
    for k in range(3): z = .035 + k * .275; bbox(m, O, (x0 - .012, x0 + .004), (-.445, .445), (z, z + .268), r=.004, **W); bbox(m, O, (x0 - .024, x0 - .01), (-.06, .06), (z + .2, z + .212), "steel_kick", r=.003); m.side(O, (-.035, .035), (z + .222, z + .248), x0 - .0125, "paint_color", -1, tint=(.75, .75, .7))
    for y0, y1, x in ((-.43, .02, -.212), (-.02, .43, -.2)):      # 유리 미닫이
        for a, b, c, d in ((y0, y0 + .025, .89, 1.775), (y1 - .025, y1, .89, 1.775), (y0, y1, .89, .915), (y0, y1, 1.75, 1.775)): m.box(O, (x - .006, x + .006), (a, b), (c, d), "alu_silver")
        m.side(O, (y0 + .025, y1 - .025), (.915, 1.75), x, "glass", -1, group="glass", tint=(.75, .82, .82))


def far_cabinet(m):
    m.box(O, (-.225, .225), (-.45, .45), (.02, 1.8), "steel_white"); m.side(O, (-.42, .42), (.89, 1.77), -.2256, "plastic_dark", -1); [printed(m, -.227, (-.4, .4), (z, z + .3), (a := cell("binder0"))[:1] + (cell("binder7")[1],) + a[2:]) for z in (.9, 1.34)]
    for k in range(3): m.side(O, (-.445, .445), (.03 + k * .275, .036 + k * .275), -.2258, "plastic_dark", -1)


def p_wardrobe(m):
    """붙박이 옷장 0.6 x 0.9 x 1.95: 무늬목 두 문짝, 위의 짐칸, 긴 손잡이, 받침."""
    k = dict(mat="laminate_maple", tint=(.98, .92, .84)); m.box(O, (-.26, .28), (-.43, .43), (0, .07), "paint_color", faces="xXyY", tint=(.07, .06, .055)); panel(m, (-.28, .3), (-.45, .45), (.07, 1.95), **k)
    for y0, y1 in ((-.447, -.0015), (.0015, .447)): [panel(m, (-.3, -.281), (y0, y1), z, faces="xyYzZ", **k) for z in ((.075, 1.5), (1.504, 1.945))]
    for y in (-.03, .018): bbox(m, O, (-.318, -.3), (y, y + .012), (.82, 1.14), "steel_kick", r=.003); bbox(m, O, (-.318, -.3), (y, y + .012), (1.52, 1.66), "steel_kick", r=.003)


def p_locker(m):
    """사물함 한 벌(폭 0.9m): 위아래 여섯 칸, 통풍 살, 이름표 틀, 자물쇠."""
    b = dict(mat="steel_white", tint=(.8, .81, .8)); m.box(O, (-.24, .25), (-.45, .45), (.06, 1.85), **b); m.box(O, (-.22, .24), (-.44, .44), (0, .06), "plastic_dark", faces="xXyY")
    for i in range(3):
        for k in range(2):
            y = -.447 + i * .2985; z = .065 + k * .893; bbox(m, O, (-.253, -.24), (y, y + .295), (z, z + .888), "steel_white", r=.003, tint=(.5, .62, .68) if (i + k) % 2 else (.72, .76, .76)); [m.side(O, (y + .07, y + .225), (z + .78 + j * .018, z + .788 + j * .018), -.2534, "plastic_dark", -1) for j in range(4)]
            m.side(O, (y + .1, y + .195), (z + .7, z + .735), -.2535, "paint_color", -1, tint=(.8, .8, .76)); bbox(m, O, (-.266, -.253), (y + .243, y + .263), (z + .4, z + .5), "steel_kick", r=.003); lathe(m, (-.262, y + .253, z + .36), [(.012, 0), (.012, .022), (0, .022)], "steel_chrome", 8) if (i * 2 + k) % 3 else None


def p_rack(m):
    """철제 앵글 선반 1.2 x 0.5 x 1.9: 구멍 뚫린 기둥, 접힌 테의 선반, 골판지 상자와 비품 상자, 두루마리."""
    r = np.random.default_rng(14); st = dict(mat="steel_white", tint=(.55, .57, .58))
    for x in (-.24, .24):
        for y in (-.59, .59): sx, sy = math.copysign(1, x), math.copysign(1, y); m.box(O, tuple(sorted((x, x - sx * .036))), tuple(sorted((y, y - sy * .003))), (0, 1.9), **st); m.box(O, tuple(sorted((x, x - sx * .003))), tuple(sorted((y, y - sy * .036))), (0, 1.9), **st); [m.rect(O, tuple(sorted((x - sx * .012, x - sx * .024))), (z, z + .012), y + sy * .0005, "plastic_dark", sy) for z in np.arange(.1, 1.85, .3)]
    for k in range(5):
        z = .12 + k * .43; m.box(O, (-.235, .235), (-.585, .585), (z - .004, z), **st); [m.box(O, (x, x + .003), (-.585, .585), (z - .035, z), **st) for x in (-.238, .235)]
        y = -.57
        while y < .3:
            w = float(r.uniform(.24, .4)); h = float(r.uniform(.17, .33)); kind = r.random()
            if y + w > .58: break
            if kind < .58: carton(m, (-.2, .17), (y, y + w), (z, z + h), r)
            elif kind < .78: pillow(m, (-.19, .15), (y, y + w), (z, z + h * .8), "plastic_seat", .015, 1, tint=((.09, .2, .36), (.5, .52, .52), (.16, .3, .18))[int(r.integers(3))]); m.box(O, (-.205, -.19), (y + .02, y + w - .02), (z + h * .68, z + h * .76), "plastic_seat", tint=(.6, .6, .58))
            y += w + float(r.uniform(.01, .12))


CARD = (.36, .24, .13)


def carton(m, x, y, z, r=None, label=True):
    """골판지 상자: 테이프를 붙인 윗면, 이름표."""
    t = 1. if r is None else float(r.uniform(.82, 1.08)); c = tuple(min(1, v * t) for v in CARD); bbox(m, O, x, y, z, "paint_color", r=.003, tint=c); my = (y[0] + y[1]) / 2; tape = dict(tint=(.45, .33, .2)); m.flat(O, x, (my - .025, my + .025), z[1] + .0006, "paint_color", 1, **tape); m.side(O, (my - .025, my + .025), (z[1] - .06, z[1]), x[0] - .0006, "paint_color", -1, **tape)
    if label and y[1] - y[0] > .2 and z[1] - z[0] > .14: u0, u1, v0, v1 = cell("label_box"); printed(m, x[0] - .0008, (y[0] + .03, y[0] + .15), (z[0] + .03, z[0] + .11), (u0 + .014, u1 - .045, v0 + .027, v1 - .016))


def far_rack(m):
    st = dict(mat="steel_white", tint=(.55, .57, .58)); r = np.random.default_rng(14)
    for x in (-.24, .21):
        for y in (-.59, .56): m.box(O, (x, x + .03), (y, y + .03), (0, 1.9), faces="xXyY", **st)
    for k in range(5): z = .12 + k * .43; m.box(O, (-.238, .238), (-.585, .585), (z - .03, z), **st); [m.box(O, (-.2, .17), (y, y + .33), (z, z + float(r.uniform(.18, .32))), "paint_color", faces="xyYZ", tint=CARD) for y in (-.56, -.18, .2) if r.random() < .75]
