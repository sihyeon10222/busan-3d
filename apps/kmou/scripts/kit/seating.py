"""앉고 눕는 가구의 원형. 자리와 치수(앉는 높이, 앞쪽, 바닥의 자리)는 층 파일과 앱의 앉기가 기대므로 바꾸지 않는다. far_로 시작하는 것은 멀리서 쓰는 가벼운 판이다."""
import math

import numpy as np
from mesh import Z
from parts import bbox
from shapes import O, V, grid_faces, lathe, normals, panel, pillow, shell, slabtop, spline, tube

FOOT = dict(mat="rubber_base")


def glide(m, x, y, r=.013): lathe(m, (x, y, 0), [(r * .9, 0), (r, .004), (r, .016), (r * .8, .02)], "rubber_base", 8)


def seat_shell(m, mat, side, width, cup, t=.005, n=13, w=7, z=0., **k):
    """옆에서 본 곡선(side: (x, z))을 폭 방향으로 늘여 만든 앉는 껍데기. width(s) = 반폭, cup(s) = 가장자리가 앞(위)으로 말린 정도."""
    c = spline(side, n); s = np.linspace(0, 1, n); T = np.gradient(c, axis=0); T /= np.linalg.norm(T, axis=1, keepdims=True); up = np.column_stack([-T[:, 1], T[:, 0]]); P = np.zeros((n, w, 3))
    for i in range(n):
        for j, e in enumerate(np.linspace(-1, 1, w)): b = cup(s[i]) * e * e; hw = width(s[i]); P[i, j] = O.p(c[i, 0] + up[i, 0] * b, hw * math.copysign(1 - (1 - abs(e)) ** 1.25, e), c[i, 1] + up[i, 1] * b + z)
    shell(m, P if normals(P)[2, w // 2, 2] > 0 else P[:, ::-1], mat, t, **k)


CHAIR = [(-.205, .418), (-.17, .437), (-.06, .432), (.06, .428), (.135, .437), (.172, .5), (.187, .6), (.2, .72), (.214, .83), (.222, .85)]


def p_chair(m):
    """쌓을 수 있는 강의실 의자: 폴리프로필렌 껍데기 한 장과 구부린 강관 다리. 색은 껍데기에만 든다."""
    seat_shell(m, "plastic_seat", CHAIR, lambda s: .208 - .035 * math.exp(-((s - .58) / .12) ** 2) - .012 * s, lambda s: .012 + .022 * math.exp(-((s - .75) / .22) ** 2))
    for y in (-1, 1):
        tube(m, [O.p(-.185, y * .205, .012), O.p(-.15, y * .172, .415), O.p(.11, y * .165, .412), O.p(.195, y * .2, .012)], .0105, "steel_chrome", 8, .05); [glide(m, x, y * .204) for x in (-.186, .196)]
    for x in (-.1, .07): tube(m, [O.p(x, -.168, .414), O.p(x, .168, .414)], .009, "steel_chrome", 6, cap=False)


def far_chair(m):
    k = dict(mat="plastic_seat", r=.01, seg=1); pillow(m, (-.2, .16), (-.2, .2), (.42, .444), **k); pillow(m, (.17, .2), (-.18, .18), (.5, .85), **k)
    for x in (-.17, .17):
        for y in (-.19, .19): m.beam(O.p(x, y, 0), O.p(x * .8, y * .9, .42), .018, .018, "steel_chrome")


def p_chair_ply(m):
    """성형 합판 의자: 자작 무늬의 좌판과 등받이 두 장, 검은 강관. 오래된 강의실에 둔다."""
    seat_shell(m, "laminate_maple", CHAIR[:5], lambda s: .2 - .015 * s, lambda s: .008, .011, 7, 5, tint=(1, .9, .74)); seat_shell(m, "laminate_maple", [(.178, .6), (.186, .68), (.2, .78), (.21, .82)], lambda s: .195, lambda s: .03, .011, 5, 7, tint=(1, .9, .74))
    for y in (-1, 1):
        tube(m, [O.p(-.18, y * .195, .012), O.p(-.15, y * .16, .41), O.p(.1, y * .16, .41), O.p(.19, y * .19, .012)], .0115, "steel_gray", 8, .04); tube(m, [O.p(.05, y * .16, .412), O.p(.155, y * .16, .43), O.p(.2, y * .15, .78)], .0105, "steel_gray", 8, .05); [glide(m, x, y * .194) for x in (-.18, .19)]
    tube(m, [O.p(.0, -.16, .41), O.p(.0, .16, .41)], .009, "steel_gray", 6, cap=False)


def p_chair_stack(m):
    """벽 쪽에 쌓아 둔 의자 다섯."""
    for i in range(5): z = i * .075; x = i * -.012; c = lambda s: .012 + .022 * math.exp(-((s - .75) / .22) ** 2); seat_shell(m, "plastic_seat", [(a + x, b + z) for a, b in CHAIR], lambda s: .208 - .035 * math.exp(-((s - .58) / .12) ** 2) - .012 * s, c, n=9, w=5)
    for i in range(5):
        for y in (-1, 1): tube(m, [O.p(-.185 - i * .012, y * .205, .012 + i * .075), O.p(-.15 - i * .012, y * .172, .415 + i * .075), O.p(.11 - i * .012, y * .165, .412 + i * .075), O.p(.195 - i * .012, y * .2, .012 + i * .075)], .0105, "steel_chrome", 5, .04, 1)


def p_office_chair(m):
    """메시 등받이의 회전의자: 다섯 발과 바퀴, 가스 기둥, 부푼 좌판, 테를 두른 그물 등판, 허리 받침, 팔걸이."""
    dk = "plastic_dark"
    for i in range(5):
        a = 2 * math.pi * i / 5 + .3; d = V(math.cos(a), math.sin(a)); tube(m, [O.p(0, 0, .105), O.p(*(d * .13), .1), O.p(*(d * .29), .072)], .017, dk, 6, .05, 2); c = d * .29
        for s in (-1, 1): q = c + V(-d[1], d[0]) * .017 * s; wheel(m, q, d)
    lathe(m, (0, 0, .07), [(.045, 0), (.045, .06), (.028, .07), (.028, .2), (.028, .2), (.02, .2), (.02, .34)], "steel_kick", 12); bbox(m, O, (-.11, .12), (-.08, .08), (.4, .425), dk, r=.008)
    pillow(m, (-.24, .22), (-.245, .245), (.425, .5), "fabric", .034, 2, (0, 0, .008), tint=(.045, .05, .06))
    c = spline([(.2, .56), (.222, .66), (.218, .78), (.235, .9), (.262, 1.0)], 9); w = lambda s: .185 + .035 * math.sin(math.pi * min(1, s * .9 + .1)); P = np.array([[O.p(c[i, 0] - .035 * e * e, w(i / 8) * e, c[i, 1]) for e in np.linspace(-1, 1, 7)] for i in range(9)]); P = P if normals(P)[4, 3] @ O.X < 0 else P[:, ::-1]
    shell(m, P, "foam_dark", .006); rim = [*P[0], *P[1:, -1], *P[-1][::-1][1:], *P[1:-1, 0][::-1], P[0][0]]; tube(m, rim, .011, dk, 6, .02, 1, False)
    tube(m, [O.p(.08, 0, .41), O.p(.24, 0, .43), O.p(.268, 0, .62), O.p(.24, 0, .8)], .018, dk, 6, .06); pillow(m, (.196, .214), (-.12, .12), (.62, .7), dk, .008, 1)
    for y in (-1, 1): tube(m, [O.p(.05, y * .2, .415), O.p(.05, y * .285, .43), O.p(.04, y * .285, .64)], .013, dk, 6, .04); pillow(m, (-.1, .13), (y * .285 - .035, y * .285 + .035), (.64, .668), "rubber_base", .012, 1)


def wheel(m, c, d):
    n = 8; s = V(-d[1], d[0]); A = [2 * math.pi * i / n for i in range(n + 1)]; p = lambda a, w: O.p(*(c + d * math.cos(a) * .026 + s * w), .026 + math.sin(a) * .026); nr = lambda a: O.X * d[0] * math.cos(a) + O.Y * d[1] * math.cos(a) + Z * math.sin(a)
    for a, b in zip(A[:-1], A[1:]): m.quad([p(a, -.009), p(b, -.009), p(b, .009), p(a, .009)], "plastic_dark", nr((a + b) / 2), normals=[nr(a), nr(b), nr(b), nr(a)])
    for w in (-.009, .009):
        for a, e, b in zip(A[:-1:2], A[1::2], A[2::2]): m.quad([O.p(*(c + s * w), .026), p(a, w), p(e, w), p(b, w)], "plastic_dark", (O.X * s[0] + O.Y * s[1]) * w)


def far_office_chair(m):
    for i in range(5): a = 2 * math.pi * i / 5 + .3; m.beam(O.p(0, 0, .1), O.p(math.cos(a) * .3, math.sin(a) * .3, .05), .035, .03, "plastic_dark")
    m.cyl(O, (0, 0), (.08, .42), .025, "steel_kick", n=6); pillow(m, (-.24, .22), (-.24, .24), (.425, .5), "fabric", .03, 1, tint=(.045, .05, .06)); pillow(m, (.2, .23), (-.21, .21), (.56, 1.0), "foam_dark", .012, 1)
    for y in (-.285, .285): m.beam(O.p(.05, y, .42), O.p(.05, y, .64), .025, .025, "plastic_dark"); m.box(O, (-.1, .13), (y - .035, y + .035), (.64, .665), "plastic_dark")


def p_stool(m):
    """실험실의 둥근 의자: 다리 넷, 발걸이 고리, 우레탄 좌판."""
    lathe(m, (0, 0, .575), [(.15, 0), (.165, .008), (.168, .03), (.155, .042), (.0, .046)], "plastic_dark", 18, tint=(1.6, 1.6, 1.6)); lathe(m, (0, 0, .55), [(.0, 0), (.12, 0), (.12, .025)], "steel_gray", 12)
    for a in (45, 135, 225, 315): c, s = math.cos(math.radians(a)), math.sin(math.radians(a)); tube(m, [O.p(c * .19, s * .19, .01), O.p(c * .105, s * .105, .56)], .0105, "steel_chrome", 8); glide(m, c * .19, s * .19)
    tube(m, [O.p(math.cos(a) * .158, math.sin(a) * .158, .21) for a in np.linspace(0, 2 * math.pi, 17)], .0075, "steel_chrome", 6, .02, 1, False)


def p_sofa(m):
    """세 사람 소파 1.8m: 낱장 방석과 등받이, 둥근 팔걸이, 짧은 나무 다리. 색은 인스턴스가 준다."""
    f = "fabric"; pillow(m, (-.36, .42), (-.88, .88), (.1, .3), f, .03, 1)
    for i in range(3): y = -.78 + i * .52; pillow(m, (-.42, .22), (y + .004, y + .516), (.29, .43), f, .04, 2, (0, 0, .014)); pillow(m, (.16, .33), (y + .006, y + .514), (.4, .8), f, .06, 2, (.02, 0, 0), warp=lambda P: P + np.column_stack([(P[:, 2] - .4) * .18, 0 * P[:, 0], 0 * P[:, 0]]))
    pillow(m, (.28, .46), (-.88, .88), (.12, .76), f, .05, 1)
    for y in (-.95, .79): pillow(m, (-.4, .44), (y, y + .16), (.1, .58), f, .055, 2)
    for x in (-.34, .38):
        for y in (-.84, .84): lathe(m, (x, y, 0), [(.014, 0), (.022, .1)], "laminate_walnut", 8)


def far_sofa(m):
    f = "fabric"; pillow(m, (-.42, .3), (-.8, .8), (.1, .43), f, .03, 1); pillow(m, (.2, .46), (-.88, .88), (.1, .8), f, .05, 1)
    for y in (-.95, .79): pillow(m, (-.4, .44), (y, y + .16), (.1, .58), f, .05, 1)


def p_bench(m):
    """나무 살 다섯의 긴 의자 1.5m(탈의실, 체육관)."""
    for i in range(5): x = -.19 + i * .078; pillow(m, (x, x + .066), (-.75, .75), (.412, .44), "laminate_maple", .006, 1)
    for y in (-.6, .6):
        tube(m, [O.p(-.17, y, .012), O.p(-.15, y, .4), O.p(.15, y, .4), O.p(.17, y, .012)], .016, "steel_gray", 8, .05); [glide(m, x, y, .018) for x in (-.17, .17)]
    tube(m, [O.p(0, -.6, .39), O.p(0, .6, .39)], .012, "steel_gray", 6, cap=False)


def seat_back(P): return P + np.column_stack([.045 * (P[:, 2] - .5) + .02 * (P[:, 1] / .24) ** 2 * -1, 0 * P[:, 0], 0 * P[:, 0]])


def p_seat(m):
    """강당의 접이 의자 한 자리(폭 0.55m): 부푼 좌판과 등받이, 성형 합판의 뒤판, 팔걸이, 바닥에 박은 다리. 색은 인스턴스가 준다."""
    f = "fabric"; pillow(m, (-.24, .19), (-.235, .235), (.395, .485), f, .035, 2, (0, 0, .012)); pillow(m, (-.22, .17), (-.225, .225), (.375, .4), "plastic_dark", .01, 1)
    pillow(m, (.165, .235), (-.24, .24), (.47, 1.0), f, .035, 2, (.012, 0, 0), warp=seat_back); pillow(m, (.238, .252), (-.245, .245), (.42, 1.01), "laminate_walnut", .006, 1, warp=seat_back)
    y = -.275      # 팔걸이는 자리마다 하나씩(오른쪽 것은 다음 자리가 갖는다)
    pillow(m, (-.17, .2), (y - .026, y + .026), (.615, .645), "laminate_walnut", .01, 1); m.box(O, (-.05, .17), (y - .018, y + .018), (.06, .615), "plastic_dark", faces="xXyY"); bbox(m, O, (-.14, .2), (y - .03, y + .03), (0, .018), "steel_gray", r=.004)
    for x in (-.1, .16): lathe(m, (x, y, .018), [(.008, 0), (.008, .005), (0, .006)], "steel_chrome", 6)


def far_seat(m):
    pillow(m, (-.24, .19), (-.24, .24), (.38, .485), "fabric", .03, 1); pillow(m, (.17, .25), (-.24, .24), (.42, 1.), "fabric", .03, 1, warp=seat_back); m.box(O, (-.17, .2), (-.3, -.25), (0, .64), "plastic_dark", faces="xXyYZ")


def fold(P, seed, amp):
    """이불의 주름: 서로 다른 방향의 물결 몇을 겹친다."""
    r = np.random.default_rng(seed); h = np.zeros(len(P))
    for _ in range(5): a = r.uniform(0, math.pi); f = r.uniform(7, 19); h += np.sin((P[:, 0] * math.cos(a) + P[:, 1] * math.sin(a)) * f + r.uniform(0, 6)) * r.uniform(.2, .6)
    return np.sign(h) * np.abs(h) ** 1.2 * amp


def p_bed(m, seed=3, open_=.0):
    """생활관 침대 2.0 x 1.0: 무늬목 틀과 머리판, 서랍 두 칸, 매트리스, 주름진 이불, 눌린 베개."""
    slabtop(m, (-1., 1.), (-.5, .5), (.1, .125), "laminate_maple", (.36, .28, .19), "x"); W = dict(mat="laminate_maple")
    for y in (-.5, .482): panel(m, (-.98, .98), (y, y + .018), (.06, .33), upright=False, **W)
    for x0, x1, h in ((-1.02, -.99, .82), (.99, 1.02, .42)): m.box(O, (x0, x1), (-.5, .5), (0, h), "laminate_maple"); m.box(O, (x0 - .001, x1 + .001), (-.501, .501), (h - .004, h + .001), "paint_color", tint=(.36, .28, .19))
    for x in (-.93, .03): m.box(O, (x, x + .9), (-.512, -.5), (.075, .31), "laminate_maple", faces="xXyzZ", tint=(1.06, 1.06, 1.06)); m.box(O, (x + .38, x + .52), (-.519, -.511), (.272, .282), "steel_gray")
    pillow(m, (-.97, .97), (-.47, .47), (.3, .47), "fabric", .045, 2, tint=(.78, .78, .75))
    X = np.linspace(-.42, .985, 26); Y = np.linspace(-1, 1, 21); P = np.zeros((26, 21, 3))      # 이불: 매트리스를 덮고 옆으로 늘어진다
    for i, x in enumerate(X):
        for j, e in enumerate(Y):
            s = e * .66; over = max(0, abs(s) - .455); y = math.copysign(min(abs(s), .455 + .055 * (1 - math.exp(-over * 30))), s); P[i, j] = (x, y, .505 - over * .93 + .02 * (1 - e * e))
    F_ = P.reshape(-1, 3); d = fold(np.column_stack([F_[:, 0], np.tile(Y, 26) * .66]), seed, .0075).reshape(26, 21); P[..., 2] += d; P[..., 1] += np.where(np.abs(Y) > .7, d * 1.4, 0) * np.sign(Y); P[0, :, 2] -= .022; P[1, :, 2] += .012
    Q = np.array([[O.p(*p) for p in r] for r in P]); Q = Q if normals(Q)[8, 10, 2] > 0 else Q[:, ::-1]; shell(m, Q, "fabric", .02, tint=(.33, .4, .5)); lap = Q[:5].copy(); lap[:, :, 2] += .012; lap[0, :, 2] -= .008; shell(m, lap, "fabric", .008, tint=(.76, .77, .76))
    pillow(m, (-.92, -.56), (-.31, .31), (.47, .59), "fabric", .055, 3, (0, 0, .016), warp=lambda q: q + np.column_stack([0 * q[:, 0], 0 * q[:, 0], fold(q, seed + 1, .004) - .02 * np.exp(-((q[:, 0] + .74) / .12) ** 2 - (q[:, 1] / .16) ** 2) * (q[:, 2] > .53)]), tint=(.8, .8, .79))


def far_bed(m):
    m.box(O, (-1., 1.), (-.5, .5), (.06, .33), "laminate_maple", faces="xXyYZ"); pillow(m, (-1.02, -.99), (-.5, .5), (0, .82), "laminate_maple", .004, 1); pillow(m, (.99, 1.02), (-.5, .5), (0, .42), "laminate_maple", .004, 1); pillow(m, (-.97, .97), (-.47, .47), (.3, .47), "fabric", .04, 1, tint=(.78, .78, .75)); pillow(m, (-.42, .985), (-.51, .51), (.34, .515), "fabric", .04, 1, tint=(.33, .4, .5)); pillow(m, (-.92, -.56), (-.31, .31), (.47, .59), "fabric", .05, 1, tint=(.8, .8, .79))
