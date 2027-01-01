"""방파벽: 남쪽 길의 2단 높은 벽과 꼭대기 산책로, 서쪽 길의 낮은 벽, 벽을 오르는 계단과 초록 그물문, 동쪽 끝의 낮은 벽, 벽 밑의 컨테이너와 설비.

자리와 치수는 lib/shoreway.py. 본 것은 campus/refs/ledger-street.md. 난간은 되풀이되는 원형이라 build_props.py가 놓는다(rails가 자리를 준다).
"""
import math

import numpy as np
import shoreway as S
from letters import write
from mesh import Frame, Z
from parts import bbox, rnd
from quayside import container

PANEL = 6.5
HIGH = ((S.SOUTH - .18, -.3), (S.SOUTH + 1.35, S.LEDGE), (S.SOUTH + 1.65, S.LEDGE), (S.WALK[0], S.CREST), (S.WALK[1], S.CREST), (S.WALK[1] + .9, S.CREST - 1.5), (S.WALK[1] + 1.8, S.CREST - 1.6), (S.WALK[1] + 3.6, .2))      # 높은 벽의 단면 (v, 길에서 잰 높이)
ROUGH, SMOOTH, PALE, SEA = (.36, .335, .29), (.215, .22, .23), (.9, .84, .7), (.8, .76, .68)
STEEL = dict(mat="paint_color", tint=(.62, .64, .66))
SPAN = (S.corner(7., 8.1), S.LS - .6)


def u_of(p): return float((np.asarray(p) - S.O) @ S.US)


U0, U1 = u_of(SPAN[0]), SPAN[1]


def smears(m, at, n, z0, z1, L, key, dark, light):
    """벽을 타고 흐른 검댕과 벗겨진 자리. at(s, t) = 벽면의 점(s는 벽을 따라 m, t는 위에서 아래로 0~1)."""
    for k in range(int(L / .95)):
        r = lambda i: rnd("smear", key, k, i); s = r(0) * (L - .5); w = .05 + .3 * r(1) ** 2; h = .25 + .75 * r(2); a = 0. if r(3) < .7 else r(4) * (1 - h); c = dark if r(5) < .72 else light; w1 = w * (.15 + .5 * r(6)); m.quad([at(s, a), at(s + w, a), at(s + w / 2 + w1 / 2, a + h), at(s + w / 2 - w1 / 2, a + h)], "concrete_smooth", n, tint=c)


def high(m, ground, far=False):
    """남쪽의 높은 벽. 6.5m마다 줄눈이 있는 판으로 잇는다."""
    n = round((U1 - U0) / PANEL); us = np.linspace(U0, U1, n + 1); z = [float(ground(S.south(np.clip(u, 0, S.LS - 2), 3.))) for u in us]; p = lambda u, zz, k: np.array([*S.south(u, HIGH[k][0]), zz + HIGH[k][1]]); V = np.array([*S.VS, 0.])
    for i in range(n):
        u, w, a, b = us[i], us[i + 1], z[i], z[i + 1]; j = .88 + .24 * rnd("panel", i); o = len(m)
        for k, (mat, tint) in enumerate((("concrete_smooth", ROUGH), ("concrete_smooth", (.42, .41, .38)), ("concrete_smooth", SMOOTH), ("concrete_smooth", (.95, .93, .87)), ("concrete_smooth", SEA), ("concrete_smooth", SEA), ("concrete_smooth", SEA))):
            A, B, C, D = p(u, a, k), p(w, b, k), p(w, b, k + 1), p(u, a, k + 1); d = C - B; nr = np.cross(B - A, D - A); nr = nr * (1 if (nr @ -V if k < 3 else nr[2] + nr @ V * .1) > 0 else -1); m.quad([A, B, C, D], mat, nr, tint=tuple(c * j for c in tint), uv=[(u, HIGH[k][1]), (w, HIGH[k][1]), (w, HIGH[k][1] + np.linalg.norm(d)), (u, HIGH[k][1] + np.linalg.norm(d))])
        for k, e, dark, light in ((0, .012, (.27, .25, .22), (.47, .44, .38)), (2, .012, (.17, .175, .185), (.265, .27, .275))):
            lo, hi = (p(u, a, k), p(w, b, k)), (p(u, a, k + 1), p(w, b, k + 1)); nr = np.cross(lo[1] - lo[0], hi[0] - lo[0]); nr /= np.linalg.norm(nr); nr = nr * (1 if nr @ V < 0 else -1); at = lambda s, t, lo=lo, hi=hi, nr=nr, e=e: (lambda f: (hi[0] * (1 - f) + hi[1] * f) * (1 - t) + (lo[0] * (1 - f) + lo[1] * f) * t + nr * e)(s / (w - u)); smears(m, at, nr, 0, 1, w - u, (i, k), dark, light)
            s = .04 if k else .02; m.quad([at(0, 0), at(s * 1.6, 0), at(s * 1.6, 1), at(0, 1)], "concrete_smooth", nr, tint=(.95, .94, .9) if k else (.08, .08, .08))      # 윗단의 줄눈은 희게 메웠다
            if k: [m.quad([at(x - .035, t - .015), at(x + .035, t - .015), at(x + .035, t + .015), at(x - .035, t + .015)], "void", nr) for x in np.arange(.8, w - u, 1.6) for t in (.3, .72)]      # 거푸집을 죈 구멍
    for u, zz, s in ((U0, z[0], -1), (U1, z[-1], 1)):      # 끝면
        q = [p(u, zz, k) for k in range(len(HIGH))]; base = np.array([*S.south(u, HIGH[-1][0]), zz - .3]); N = np.array([*S.US, 0.]) * s
        for a, b in zip(q, q[1:]): m.quad([np.array([a[0], a[1], zz - .3]), np.array([b[0], b[1], zz - .3]), b, a], "concrete_smooth", N, tint=(.62, .6, .54))
    return us, z


def low(m, ground):
    """서쪽의 낮은 벽: 밑이 길 쪽으로 퍼진 누런 콘크리트."""
    h = lambda u: np.interp(u, [q[0] for q in S.LOW], [q[1] for q in S.LOW]); n = round(S.LW / PANEL); us = np.linspace(-6.2, S.LW, n + 1); z = [float(ground(S.west(np.clip(u, 2, S.LW - 2), 3.))) for u in us]; V = np.array([*S.VW, 0.]); out = []
    for i in range(n):
        u, w = us[i], us[i + 1]; a, b = z[i], z[i + 1]; ha, hb = h(u), h(w); j = .9 + .2 * rnd("low", i); prof = lambda hh: ((S.WEST - .15 * hh, -.3), (S.WEST + .05, hh * .36), (S.WEST + .16 * hh + .1, hh), (S.WEST + .16 * hh + .62, hh), (S.WEST + 1.5, -.3)); A, B = ([np.array([*S.west(x, v), zz + t]) for v, t in prof(hh)] for x, zz, hh in ((u, a, ha), (w, b, hb)))
        for k in range(4):
            nr = np.cross(B[k] - A[k], A[k + 1] - A[k]); want = -V + Z * .3 if k < 2 else Z if k == 2 else V; m.quad([A[k], B[k], B[k + 1], A[k + 1]], "concrete_smooth", nr * (1 if nr @ want > 0 else -1), tint=tuple(c * j * (.85 if k == 0 else 1) for c in PALE))
        nr = np.cross(B[1] - A[1], A[2] - A[1]); nr /= np.linalg.norm(nr); nr = nr * (1 if nr @ V < 0 else -1); at = lambda s, t: (lambda f: (A[2] * (1 - f) + B[2] * f) * (1 - t) + (A[1] * (1 - f) + B[1] * f) * t + nr * .01)(s / (w - u)); smears(m, at, nr, 0, 1, (w - u) * .5, ("low", i), (.74, .69, .57), (.98, .92, .78)); m.quad([at(0, 0), at(.03, 0), at(.03, 1), at(0, 1)], "concrete_smooth", nr, tint=(.25, .23, .2))
        if i % 4 == 2:      # 벽에 붙인 주차 금지 판
            F = Frame(at(2., .9), (S.VW[1], -S.VW[0]), -S.VW); H = min(1.05, (ha + hb) / 2 * .55); m.rect(F, (-.34, .34), (0, H), .05, "paint_color", 1, tint=(.03, .08, .36)); m.rect(F, (-.34, .34), (H * .8, H), .055, "paint_color", 1, tint=(.8, .6, .05)); write(m, F, "주차금지", H * .15, -.29, H * .83, y=.06, tint=(.02, .05, .25))
            for r, c, y in ((.24, (.75, .05, .04), .056), (.19, (.03, .08, .36), .058)): P = [F.p(math.cos(t) * r * H, y, H * .42 + math.sin(t) * r * H) for t in np.linspace(0, 2 * math.pi, 17)]; [m.quad([F.p(0, y, H * .42), P[t], P[t + 1], P[t + 2]], "paint_color", F.Y, tint=c) for t in range(0, 16, 2)]
    return us


def stairs(m, u, zz, block):
    """벽을 오르는 콘크리트 계단 두 단: 길에서 턱까지, 턱에서 꼭대기까지. 강관 난간과 초록 그물문."""
    F = Frame((*S.south(u, 0), zz), S.US, S.VS); c = dict(tint=(.66, .63, .55)); n0, n1 = 14, 11; run = .3
    for i in range(n0): x = (i * run, (i + 1) * run); top = S.LEDGE * (i + 1) / n0; m.box(F, x, (S.SOUTH - 1.5, S.SOUTH + 1.3), (-.3, top), "concrete_smooth", faces="xyZ", **c)
    e = n0 * run; m.box(F, (e, e + 1.5), (S.SOUTH - 1.5, S.SOUTH + 1.4), (-.3, S.LEDGE), "concrete_smooth", faces="XyZ", **c); rise = S.CREST - S.LEDGE; s = e - 1.2
    for i in range(n1): x = (s + i * run, s + (i + 1) * run); m.box(F, x, (S.SOUTH + .3, S.WALK[0] + .3), (S.LEDGE, S.LEDGE + rise * (i + 1) / n1), "concrete_smooth", faces="xXyZ", **c)
    def pipe(a, b, y): [m.beam(F.p(a[0], y, a[1] + h), F.p(b[0], y, b[1] + h), .045, .045, **STEEL) for h in (.55, 1.05)]; k = max(1, round(abs(b[0] - a[0]) / 1.1)); [m.beam(F.p(a[0] + (b[0] - a[0]) * i / k, y, a[1] + (b[1] - a[1]) * i / k), F.p(a[0] + (b[0] - a[0]) * i / k, y, a[1] + (b[1] - a[1]) * i / k + 1.05), .045, .045, **STEEL) for i in range(k + 1)]
    pipe((.2, .2), (e, S.LEDGE), S.SOUTH - 1.42); pipe((e, S.LEDGE), (e + 1.45, S.LEDGE), S.SOUTH - 1.42); pipe((s, S.LEDGE), (s + n1 * run, S.CREST), S.SOUTH + .36); pipe((-1.2, S.LEDGE), (s, S.LEDGE), S.SOUTH + 1.6)
    g = dict(mat="paint_color", tint=(.05, .36, .22))      # 그물문
    for x in (-1.9, -.1): m.beam(F.p(x, S.SOUTH - 1.5, -.1), F.p(x, S.SOUTH - 1.5, 2.1), .07, .07, **g)
    for z in (.12, 1.05, 2.05): m.beam(F.p(-1.9, S.SOUTH - 1.5, z), F.p(-.1, S.SOUTH - 1.5, z), .05, .05, **g)
    for x in np.arange(-1.8, -.1, .12): [m.rect(F, (x, x + .022), (.12, 2.05), S.SOUTH - 1.5, "paint_color", o, tint=(.05, .36, .22)) for o in (-1, 1)]
    block([S.south(u + a, b) for a, b in ((-1.9, S.SOUTH - 1.5), (e + 1.5, S.SOUTH - 1.5), (e + 1.5, S.SOUTH), (-1.9, S.SOUTH))])


def east(m, ground, block):
    """동쪽 마당의 물가: 밑에 턱을 둔 3m 벽, 그 다음은 허리 높이의 벽과 난간."""
    P = [S.south(S.LS - .6, S.SOUTH + .4), S.xy((-14., 368.6)), S.xy((-3., 368.)), S.xy((2., 349.5)), S.xy((9.3, 338.))]
    for k, (a, b) in enumerate(zip(P, P[1:])):
        d = b - a; L = float(np.hypot(*d)); z = float(ground((a + b) / 2 - np.array([d[1], -d[0]]) / L * 1.5)); F = Frame((*a, z), d); H = 3. if k == 0 else 1.0; t = .6; side = -1; c = dict(tint=(.62, .59, .52))
        m.box(F, (-.05, L + .25), (0, t), (-.4, H), "concrete_smooth", faces="xXyYZ", **c)
        if k == 0: m.box(F, (0, L), (-.55, 0), (-.3, .9), "concrete_smooth", faces="xXyZ", tint=(.5, .47, .4))
        for i in range(1, int(L / PANEL) + 1): x = i * PANEL; m.rect(F, (x, x + .03), (-.2, H), -.012, "void", -1) if x < L else None
        smears(m, lambda s, q: F.p(s, -.014, H * (1 - q)), -F.Y, 0, 1, L, ("east", k), (.44, .42, .37), (.72, .68, .6)); block([F.p(x, y, 0)[:2] for x, y in ((0, -.55 if k == 0 else 0), (L, -.55 if k == 0 else 0), (L, t), (0, t))])
        if k:
            for h in (.35, .7): m.beam(F.p(0, .3, H + h), F.p(L, .3, H + h), .05, .05, **STEEL)
            [m.beam(F.p(x, .3, H), F.p(x, .3, H + .7), .05, .05, **STEEL) for x in np.arange(0, L, 1.6)]


def stores(m, ground, block):
    """벽 밑에 놓인 것: 잿빛 컨테이너 하나(그 옆의 흰 둘은 건물 A10이다), 푸른 상자꼴 설비의 줄, 주황 고깔."""
    way = math.atan2(S.US[1], S.US[0])
    def at(u, v): q = S.south(u, v); return Frame((*q, float(ground(q))), (math.cos(way), math.sin(way)))
    for u, tint in ((S.LS - 47.5, (.34, .36, .38)),): F = at(u, S.SOUTH - .25); container(m, F, tint); block([F.p(a, b, 0)[:2] for a, b in ((0, 0), (6.1, 0), (6.1, 2.44), (0, 2.44))])
    for k in range(5): F = at(S.LS - 60.5 + k * 2.5, S.SOUTH - .35); bbox(m, F, (0, 2.2), (0, 1.1), (.08, 1.3 if k % 2 else 1.5), "paint_color", r=.05, tint=(.02, .14, .5)); m.rect(F, (1.25, 1.95), (.35, 1.), -.012, "grille", -1); m.rect(F, (.2, .75), (.7, 1.1), -.012, "plastic_dark", -1)
    block([S.south(S.LS - 60.5 + a, b) for a, b in ((0, S.SOUTH - 1.5), (12.3, S.SOUTH - 1.5), (12.3, S.SOUTH), (0, S.SOUTH))])
    for u, v in ((-2.5, -1.2), (-1., -2.2), (3., -2.5), (10., 2.6), (-3., 3.4)): cone(m, at(u, v).o)


def cone(m, p):
    F = Frame(p, (1, 0)); m.box(F, (-.19, .19), (-.19, .19), (.0, .04), "plastic_dark", faces="xXyYZ"); z = [(.04, .15), (.28, .11), (.42, .085), (.56, .06), (.7, .03)]; A = np.linspace(0, 2 * math.pi, 9)
    for k, ((a, r), (b, s)) in enumerate(zip(z, z[1:])):
        for t, w in zip(A, A[1:]): m.quad([F.p(math.cos(t) * r, math.sin(t) * r, a), F.p(math.cos(w) * r, math.sin(w) * r, a), F.p(math.cos(w) * s, math.sin(w) * s, b), F.p(math.cos(t) * s, math.sin(t) * s, b)], "plastic_white", np.array([math.cos((t + w) / 2), math.sin((t + w) / 2), .3]), tint=(1.1, 1.1, 1.08) if k in (1,) else (.95, .14, .03))


def build(m, ground, block):
    """전부. ground(점) = 그려진 땅의 높이, block(점들) = 걷는 사람을 막는 테두리."""
    us, z = high(m, ground); low(m, ground); [stairs(m, u, float(np.interp(u, us, z)), block) for u in S.STAIRS]; east(m, ground, block); stores(m, ground, block)
    block([S.south(U0, S.SOUTH), S.south(U1, S.SOUTH), S.south(U1, 16), S.south(U0, 16)]); block([S.west(-7, S.WEST - .1), S.west(S.LW, S.WEST - .1), S.west(S.LW, S.WEST + 1.2), S.west(-7, S.WEST + 1.2)])


def rails(ground):
    """꼭대기 난간의 자리 [(점, 높이, 방향)]: 길 쪽과 바다 쪽 두 줄."""
    n = round((U1 - U0) / 3.25); out = []
    for i in range(n):
        u = U0 + (i + .5) * (U1 - U0) / n; z = float(ground(S.south(np.clip(u, 0, S.LS - 2), 3.))) + S.CREST; out += [(S.south(u, v), z, S.US) for v in (S.WALK[0] + .15, S.WALK[1] - .15) if v > 10 or not any(s + 2.8 < u < s + 6.4 for s in S.STAIRS)]
    return out


def armour(rng):
    """벽과 물가 사이를 메우는 테트라포드 [(점, 길에서 잰 높이)]. 로드뷰에서 서쪽 벽의 북쪽 절반은 벽 위로 머리가 보이고, 모퉁이 쪽은 벽보다 낮다."""
    out = []
    for v in np.arange(S.WALK[1] + 1.7, 22., 1.5):
        for u in np.arange(-8 + (v % 3), S.LS + 24, 1.8): out.append((S.south(u, v) + rng.uniform(-.25, .25, 2), np.interp(v, (13.7, 16, 22), (2.9, 1.7, .5)) + rng.uniform(-.2, .25)))
    for v in np.arange(S.WEST + 1.5, 19., 1.5):
        for u in np.arange(-6 + (v % 3), S.LW, 1.8): h = np.interp(u, (0, 25, 45, 70), (2.1, 1., .7, 1.75)); out.append((S.west(u, v) + rng.uniform(-.25, .25, 2), np.interp(v, (9, 12, 19), (h, h, .4)) + rng.uniform(-.2, .25)))
    return out
