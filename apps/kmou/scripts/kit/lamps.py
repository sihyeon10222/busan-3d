"""천장등. 등마다 빛나는 면(방의 스위치를 따르는 e 묶음)과 틀을 짓고, 빛 굽기에 쓸 등(m.lights)을 단다. 천장판의 격자(0.6m)에 맞춰 박는다."""
import math

import numpy as np
from mesh import Frame, Z
from parts import led_panel, rnd
from shapely.geometry import Point


def disc(m, p, r, mat, room, n=12, up=-1, **k):
    A = [2 * math.pi * i / n for i in range(n + 1)]; q = lambda a: np.array([p[0] + math.cos(a) * r, p[1] + math.sin(a) * r, p[2]])
    for a, c, b in zip(A[:-1:2], A[1::2], A[2::2]): m.quad([p, q(a), q(c), q(b)], mat, Z * up, room=room, **k)


def cone(m, p, r0, r1, h, mat, room, n=14, inside=False, **k):
    """p = 아래 끝의 가운데. r0 아래 반지름, r1 위 반지름."""
    A = [2 * math.pi * i / n for i in range(n + 1)]; d = lambda a: np.array([math.cos(a), math.sin(a), 0.]); s = -1 if inside else 1; nr = lambda a: (d(a) * h + Z * (r0 - r1)) * s / math.hypot(h, r0 - r1)
    for a, b in zip(A[:-1], A[1:]): m.quad([p + d(a) * r0, p + d(b) * r0, p + d(b) * r1 + Z * h, p + d(a) * r1 + Z * h], mat, nr((a + b) / 2), normals=[nr(a), nr(b), nr(b), nr(a)], room=room, **k)


def downlight(m, p, room, r=.075, power=.45):
    """천장에 묻힌 둥근 등."""
    p = np.array(p, float); disc(m, p - Z * .003, r, "led", room, 10, group="emit", glow=1.); A = p - Z * .005; n = 10
    for i in range(n): a, b = 2 * math.pi * i / n, 2 * math.pi * (i + 1) / n; q = lambda t, s: A + np.array([math.cos(t) * s, math.sin(t) * s, 0]); m.quad([q(a, r), q(b, r), q(b, r + .015), q(a, r + .015)], "plastic_white", -Z, room=room)
    m.light(p - Z * .2, power=power, room=room, spill=.06)


def pendant(m, p, drop, room, tint=(.03, .035, .04), power=.9):
    """줄에 매단 갓등. p = 천장의 자리."""
    p = np.array(p, float); b = p - Z * drop; cone(m, b, .2, .05, .16, "steel_white", room, tint=tint); cone(m, b + Z * .002, .197, .05, .155, "plastic_white", room, inside=True); disc(m, b + Z * .05, .085, "led", room, 10, group="emit", glow=1.); m.beam(b + Z * .16, p, .006, .006, "plastic_dark", room=room); cone(m, p - Z * .03, .05, .05, .03, "plastic_white", room, 10); m.light(b - Z * .05, power=power, room=room, spill=0.)


def highbay(m, p, drop, room, power=45.):
    """체육관의 고천장등: 방열판과 둥근 빛판, 매단 줄, 철망."""
    p = np.array(p, float); b = p - Z * drop; cone(m, b, .24, .2, .07, "steel_white", room, 16, tint=(.2, .21, .22)); cone(m, b + Z * .07, .12, .09, .14, "steel_gray", room, 12); disc(m, b + Z * .004, .215, "led", room, 16, group="emit", glow=1.); m.beam(b + Z * .2, p, .012, .012, "steel_gray", room=room); m.light(b - Z * .2, power=power, room=room)


def truss(m, a, b, z, depth, room, tint=(.62, .63, .63)):
    """지붕을 받치는 트러스 하나. a, b = 양 끝(동, 북), z = 위 현재의 높이."""
    a, b = np.append(a, z), np.append(b, z); L = np.linalg.norm(b - a); n = max(4, int(round(L / (depth * 1.5) / 2)) * 2); k = dict(room=room, tint=tint); low = -Z * depth; m.beam(a, b, .14, .14, "steel_white", **k); m.beam(a + low, b + low, .12, .12, "steel_white", **k); at = lambda i: a + (b - a) * i / n
    for i in range(n): m.beam(at(i) + (low if i % 2 else 0), at(i + 1) + (0 if i % 2 else low), .06, .06, "steel_white", **k)


def lights(m, R, a, sp):
    """방의 등을 고르게 단다. 방 종류와 나이로 등의 꼴을 고른다. 반환: 단 수."""
    q = R.ring; tall = R.r["tall"]; kind = R.kind; zc = R.zf + R.ch; inner = R.P.buffer(-.45); n0 = len(m.lights); F = R.fin
    if kind in ("stair", "elev") or inner.is_empty: return 0
    U, V = R.axis; o = R.corner; us, vs = (q - o) @ U, (q - o) @ V; lu, lv = us.max() - us.min(), vs.max() - vs.min(); put = lambda f, u, v, *k, **kw: inner.contains(Point(p := o + U * u + V * v)) and (f(m, (p[0], p[1], zc), *k, **kw) or True)
    spread = lambda L, s: [L * (i + .5) / (n := max(1, round(L / s))) for i in range(max(1, round(L / s)))]; cell = lambda v: (math.floor(v / .6) + .5) * .6      # 천장판의 칸 가운데
    if kind == "court":
        d = 1.0; c = lambda u, v: o + U * u + V * v; n = max(2, round(lu / 6.5))
        for i in range(1, n): u = lu * i / n; truss(m, c(u, .05), c(u, lv - .05), zc - .12, d, R.id)
        for u in [lu * (i + .5) / n for i in range(n)]:
            for v in spread(lv, 5.5): put(highbay, us.min() + u, vs.min() + v, 1.35, R.id)
        for v in (lv * .33, lv * .67): m.beam(np.append(c(0, v), zc - .06), np.append(c(lu, v), zc - .06), .1, .1, "steel_white", room=R.id, tint=(.62, .63, .63))
        return len(m.lights) - n0
    if kind == "auditorium":
        for u in spread(lu, 3.2 if tall else 2.4):
            for v in spread(lv, 3.2 if tall else 2.4): put(downlight, us.min() + u, vs.min() + v, R.id, .13 if tall else .09, 16. if tall else 1.)
        return len(m.lights) - n0
    if kind in ("cafeteria", "lounge") and R.ch > 2.6 and not F.ship:
        for i, u in enumerate(spread(lu, 2.1)):
            for v in spread(lv, 2.3): (i % 3 == 1 or kind == "lounge" and i % 2) and put(pendant, us.min() + u, vs.min() + v, min(1.1, R.ch - 2.15), R.id) or put(downlight, us.min() + u, vs.min() + v, R.id, .09, .85)
        if len(m.lights) > n0: return len(m.lights) - n0
    if kind in ("wc_m", "wc_f"):
        for u in spread(lu, 1.7):
            for v in spread(lv, 1.7): put(downlight, us.min() + u, vs.min() + v, R.id, .08, .55)
        if len(m.lights) > n0: return len(m.lights) - n0
    long = F.age == 0 and not F.ship and not tall; power = 45. if tall else (1. + .4 * max(0., R.ch - 2.7)) * (1.05 if long else 1.); along = U if lu >= lv else V; size = 1.19 if tall else .595
    for u in spread(lu, 5. if tall else 2.6):
        for v in spread(lv, 5. if tall else 2.6):
            uu, vv = (us.min() + u, vs.min() + v) if tall or long else (cell(us.min() + u), cell(vs.min() + v)); p = o + U * uu + V * vv
            if inner.contains(Point(p)): led_panel(m, Frame((p[0], p[1], 0), along), (0, 0), zc, size=(1.2, .3) if long else size, room=R.id); m.lights[-1]["power"] = power
    if len(m.lights) == n0: p = inner.representative_point(); led_panel(m, Frame((p.x, p.y, 0), U), (0, 0), zc, room=R.id)
    return len(m.lights) - n0
