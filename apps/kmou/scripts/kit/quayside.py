"""부두의 물건: 안벽 모서리의 강재와 차막이, 고무 방충재, 계선주, 배를 묶은 줄, 사다리, 짐(컨테이너, 받침대, 드럼통, 이동식 방호벽).

자리와 크기는 우리나라 소형 부두의 흔한 꼴로 어림했다(추정). 안벽의 모서리는 그려진 땅(lib/drape.py)에서 읽는다.
"""
import math

import numpy as np
import shapely
import street
from mesh import Frame, Z
from parts import bbox, rnd
from shapely.geometry import LineString, Point

RUST, YELLOW, BLACK, RUBBER = (.42, .27, .18), (.72, .47, .04), (.03, .03, .032), (.028, .028, .03)


def edges(G, names=("concrete_slab",)):
    """바다에 면한 콘크리트 바닥의 모서리 [(점들(n,3))]. 뭍이 왼쪽에 온다."""
    T = np.round(G.V, 3); low = street.sunk().boundary; e = np.concatenate([T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]]); who = np.tile(np.arange(len(T)), 3); key = lambda p: np.round(p[:, 0] * 64).astype("i8") * 10 ** 8 + np.round(p[:, 1] * 64).astype("i8"); a, b = key(e[:, 0]), key(e[:, 1]); _, inv, cnt = np.unique(np.column_stack([np.minimum(a, b), np.maximum(a, b)]), axis=0, return_inverse=True, return_counts=True); m = (cnt[inv.ravel()] == 1) & np.isin(G.name[who], names); m[m] = ~shapely.dwithin(shapely.points(e[m][:, :, :2].mean(1)), low, .2)      # 낮은 노면과 만나는 턱은 바다가 아니다
    
    z = {tuple(p[:2]): p[2] for p in e[m].reshape(-1, 3)}; out = []
    for l in shapely.get_parts(shapely.line_merge(shapely.multilinestrings(e[m][:, :, :2]), directed=True)):
        if l.length > 6: out.append(thin(np.array([[*p, z[tuple(np.round(p, 3))]] for p in l.coords])))
    return out


def thin(c, tol=.03):
    """이은 줄에서 tol(m) 넘게 벗어나지 않는 점을 솎는다. 평면만 보고 솎으면 모서리의 높이가 땅에 묻힌다."""
    keep = [0]
    for i in range(2, len(c)):
        a, b, m = c[keep[-1]], c[i], c[keep[-1] + 1:i]; t = np.clip(((m - a)[:, :2] @ (b - a)[:2]) / max((b - a)[:2] @ (b - a)[:2], 1e-9), 0, 1)
        if np.abs(m - (a + t[:, None] * (b - a))).max() > tol: keep.append(i - 1)
    return c[keep + [len(c) - 1]]


def spots(line, first, step):
    """줄을 따라 step m마다의 (점, 방향, 높이). 꺾인 자리 곁은 비운다."""
    l = LineString(line[:, :2]); s = np.r_[0, np.cumsum(np.hypot(*np.diff(line[:, :2], axis=0).T))]
    for t in np.arange(first, l.length - first * .5, step):
        k = int(np.searchsorted(s, t)) - 1; d = line[k + 1, :2] - line[k, :2]; d = d / np.hypot(*d)
        if min(t - s[k], s[k + 1] - t) > min(1.6, step * .4): yield np.array(l.interpolate(t).coords[0]), d, float(np.interp(t, s, line[:, 2]))


def coping(m, line, stops=True, step=4.):
    """모서리의 ㄱ자 강재와 그 안쪽의 차막이(노랑과 검정)."""
    for a, b in zip(line[:-1], line[1:]):
        L = float(np.hypot(*(b - a)[:2]))
        if L < .1: continue
        d = (b - a)[:2] / L; n = np.array([-d[1], d[0]]); inn = lambda p, k, h: (*(p[:2] + n * k), p[2] + h); m.quad([inn(a, -.012, .008), inn(b, -.012, .008), inn(b, .11, .008), inn(a, .11, .008)], "steel_gray", Z, tint=(.62, .5, .42)); m.quad([inn(a, -.012, -.16), inn(b, -.012, -.16), inn(b, -.012, .008), inn(a, -.012, .008)], "steel_gray", np.array([*-n, 0]), tint=(.5, .36, .28))
    for p, d, z in spots(line, step * .5, step) if stops else ():
        F = Frame((*p, z), d); w = step - .9; bbox(m, F, (-w / 2, w / 2), (-.56, -.34), (0, .2), "paint_color", r=.02, tint=YELLOW)
        for k in (-1, 1): m.box(F, (k * w * .28 - .3, k * w * .28 + .3), (-.563, -.337), (-.02, .203), "paint_color", faces="yYZ", tint=BLACK)


def fender(m, p, d, z):
    """안벽에 세로로 붙은 고무 방충재. 가운데가 눌려 반들거린다."""
    F = Frame((*p, z), d); h = (-1.75, -.12); m.box(F, (-.3, .3), (0, .1), h, "steel_gray", faces="xXYZ", tint=(.5, .33, .25))
    P = [(-.24, .1), (-.13, .4), (.13, .4), (.24, .1)]
    for (x0, y0), (x1, y1) in zip(P, P[1:]): m.quad([F.p(x0, y0, h[0]), F.p(x1, y1, h[0]), F.p(x1, y1, h[1]), F.p(x0, y0, h[1])], "plastic_dark", F.X * (y0 - y1) + F.Y * abs(x1 - x0), tint=(.9, .9, .9))
    m.quad([F.p(x, y, h[1]) for x, y in P], "plastic_dark", Z)


def bollard(m, p, z):
    """계선주: 바닥판, 잘록한 기둥, 버섯 모양의 머리."""
    F = Frame((*p, z), (1, 0))
    for r, a, b, c in ((.34, 0, .05, RUST), (.17, .05, .4, YELLOW), (.24, .38, .46, BLACK), (.19, .46, .52, BLACK)): m.cyl(F, (0, 0), (a, b), r, "paint_color", n=12, caps="Z", tint=c)


def rope(m, a, b, sag, r=.038, tint=(.38, .42, .45), n=12):
    """늘어진 줄. 처짐은 포물선으로 본다(현수선과 눈으로 갈리지 않는다)."""
    a, b = np.asarray(a, float), np.asarray(b, float); P = [a + (b - a) * t - Z * sag * 4 * t * (1 - t) for t in np.linspace(0, 1, n + 1)]; s = np.cross(b - a, Z); s /= np.linalg.norm(s); ring = []
    for i, p in enumerate(P): t = P[min(i + 1, n)] - P[max(i - 1, 0)]; t /= np.linalg.norm(t); u = np.cross(s, t); ring.append([(p + (s * math.cos(q) + u * math.sin(q)) * r, s * math.cos(q) + u * math.sin(q)) for q in np.arange(5) * 2 * math.pi / 5])
    for i in range(n):
        for k in range(5): j = (k + 1) % 5; m.quad([ring[i][k][0], ring[i][j][0], ring[i + 1][j][0], ring[i + 1][k][0]], "paint_color", ring[i][k][1] + ring[i][j][1], tint=tint, normals=None)


def mooring(m, posts, ships, half_beam):
    """배마다 뱃머리줄, 옆줄, 앞뒤로 엇거는 줄. 배의 줄 구멍에서 가장 알맞은 계선주로 건다. posts = [(점, 높이)]."""
    Q = np.array([p for p, _ in posts]); n = 0
    for s, F, quay in ships:
        L, B = s["L"], s["B"]
        for x, go, up in ((.015, -11, 6.35), (.05, -3, 6.35), (.13, 16, 6.4), (.72, -15, 6.45), (.86, 3, 8.7), (.95, 13, 9.)):
            hole = F.p(x * L, quay * (half_beam(x, B) + .02), up); want = F.p(x * L + go, quay * (B / 2 + 2.6), 0)[:2]; k = int(np.argmin(np.hypot(*(Q - want).T))); p, z = posts[k]; d = math.hypot(*(p - hole[:2]))
            if d > 34: continue
            for e in (-.09, .09): rope(m, hole + F.X * e * 3, (*(p + F.X[:2] * e), z + .3), .035 * d + abs(e) * 2); n += 1
            m.cyl(Frame((*p, z), (1, 0)), (0, 0), (.24, .36), .205, "paint_color", n=10, caps="Z", tint=(.38, .42, .45))
    return n


def container(m, F, tint, L=6.06, W=2.44, H=2.59):
    """20피트 컨테이너: 골진 옆판과 문, 모서리 기둥."""
    c = dict(tint=tint); m.flat(F, (0, L), (0, W), H, "paint_color", 1, **c)
    for y, o in ((0, -1), (W, 1)):
        n = 22; X = np.linspace(.12, L - .12, n * 2 + 1)
        for i in range(n * 2):
            a, b = (.045 * o * (j // 2 % 2) for j in (i * 2 // 2, (i + 1) * 2 // 2)); m.quad([F.p(X[i], y - .05 * o + a, .16), F.p(X[i + 1], y - .05 * o + b, .16), F.p(X[i + 1], y - .05 * o + b, H - .12), F.p(X[i], y - .05 * o + a, H - .12)], "paint_color", F.Y * o, **c)
        for z in ((0, .16), (H - .12, H)): m.box(F, (0, L), (min(y, y - .1 * o), max(y, y - .1 * o)), z, "paint_color", faces="yYZz", **c)
    for x, o in ((0, -1), (L, 1)): m.side(F, (0, W), (0, H), x, "paint_color", o, **c)
    for x in (0, L - .12):
        for y in (0, W - .12): m.box(F, (x, x + .12), (y, y + .12), (0, H), "paint_color", faces="xXyY", **c)
    for y in (.35, .85, 1.55, 2.05): m.beam(F.p(L + .03, y, .15), F.p(L + .03, y, H - .15), .035, .035, "steel_chrome", tint=(.6, .6, .6))
    m.box(F, (L, L + .012), (W / 2 - .01, W / 2 + .01), (.05, H - .05), "plastic_dark", faces="XyY")


def hut(m, F, L=6.4, W=2.3, H=2.7):
    """배에 전기를 대는 연두색 전기실: 문짝들, 환기창, 노란 경고판, 콘크리트 받침."""
    c = dict(tint=(.42, .6, .27)); m.box(F, (-.15, L + .15), (-.15, W + .15), (-.1, .15), "concrete_smooth", faces="xXyYZ"); bbox(m, F, (0, L), (0, W), (.15, H), "paint_color", r=.03, **c); bbox(m, F, (-.12, L + .12), (-.12, W + .12), (H, H + .1), "paint_color", r=.02, tint=(.34, .5, .22))
    for y, o in ((0, -1), (W, 1)):
        for k in range(4):
            x = .2 + k * 1.52; m.box(F, (x, x + 1.44), tuple(sorted((y, y + o * .03))), (.3, H - .2), "paint_color", faces="xXyYZz", tint=(.47, .66, .31)); m.box(F, (x + .3, x + 1.14), tuple(sorted((y + o * .03, y + o * .045))), (.5, .95), "grille", faces="yY"); m.box(F, (x + 1.28, x + 1.33), tuple(sorted((y + o * .03, y + o * .08))), (1.2, 1.5), "steel_gray", faces="xXyYZz")
            if k % 2: m.box(F, (x + .5, x + .94), tuple(sorted((y + o * .03, y + o * .04))), (1.5, 1.9), "paint_color", faces="yY", tint=YELLOW)


def pallet(m, F, n=1):
    for k in range(n):
        z = k * .145; [m.box(F, (0, 1.1), (y, y + .1), (z, z + .1), "laminate_maple", faces="xXyY", tint=(.75, .68, .58)) for y in (0, .5, 1.)]
        for x in np.linspace(0, 1., 7): m.box(F, (x, x + .1), (0, 1.1), (z + .1, z + .122), "laminate_maple", tint=(.8 - .1 * rnd("pallet", k, x), .72, .6))


def drum(m, F, x, y, tint): m.cyl(F, (x, y), (0, .88), .29, "paint_color", n=14, caps="Z", tint=tint); [m.cyl(F, (x, y), (z, z + .025), .3, "paint_color", n=14, caps="Z", tint=tint) for z in (.28, .58)]


def barrier(m, F, tint):
    """물을 채우는 이동식 방호벽 1.2m."""
    P = [(-.21, 0), (-.21, .16), (-.09, .34), (-.06, .78), (.06, .78), (.09, .34), (.21, .16), (.21, 0)]
    for (y0, z0), (y1, z1) in zip(P, P[1:]): m.quad([F.p(0, y0, z0), F.p(1.18, y0, z0), F.p(1.18, y1, z1), F.p(0, y1, z1)], "plastic_white", F.Y * (z0 - z1 if y0 > 0 else z1 - z0) * (1 if y0 > 0 else -1) + Z * .2, tint=tint)
    for x, o in ((0, -1), (1.18, 1)): m.quad([F.p(x, -.15, 0), F.p(x, .15, 0), F.p(x, .06, .78), F.p(x, -.06, .78)], "plastic_white", F.X * o, tint=tint)


def ladder(m, p, d, z):
    F = Frame((*p, z), d); [m.beam(F.p(x, .1, -3.2), F.p(x, .1, .02), .04, .04, "steel_gray", tint=RUST) for x in (-.2, .2)]; [m.beam(F.p(-.2, .1, h), F.p(.2, .1, h), .03, .03, "steel_gray", tint=RUST) for h in np.arange(-3., 0, .33)]


def quayside(m, G, quay, ships, half_beam, block):
    """부두 전체. quay = 부두와 물양장 바닥의 다각형. block(다각형 점들) = 걷는 사람을 막는 테두리."""
    near = quay.buffer(1.); posts = []; count = {}; add = lambda k, n=1: count.update({k: count.get(k, 0) + n})
    for line in edges(G):
        l = LineString(line[:, :2]); mine = l.intersection(near).length > .6 * l.length; coping(m, line, mine or l.length > 60)
        if not mine: continue
        for p, d, z in spots(line, 5., 17.): n = np.array([-d[1], d[0]]); q = p + n * .85; bollard(m, q, z); posts.append((q, z)); add("계선주")
        for p, d, z in spots(line, 2.5, 8.5): fender(m, p, d, z); add("방충재")
        for p, d, z in spots(line, 13., 46.): ladder(m, p, d, z); add("사다리")
    add("줄", mooring(m, posts, ships, half_beam)); at = lambda x, y, turn=0.: (lambda p, z: Frame((*p, z), (math.cos(turn), math.sin(turn))))(np.array([x, y], float), (lambda z: z if z == z else print('땅이 없는 자리', x, y) or 2.6)(float(G.height([(x, y)])[0])))
    way = math.atan2(287.8, 167.5)      # 안벽의 방향(동, 북)
    for x, y, tint in ((1083., -4297., (.05, .13, .3)), (1086.2, -4291.4, (.32, .09, .05)), (1080.4, -4303.4, (.55, .54, .5))): F = at(x, y, way); container(m, F, tint); block([F.p(a, b, 0)[:2] for a, b in ((0, 0), (6.1, 0), (6.1, 2.44), (0, 2.44))]); add("컨테이너")
    for k, (x, y) in enumerate(((1076.5, -4301.), (1077.6, -4303.))): F = at(x, y, way + .2 * k); pallet(m, F, 3 + k % 3); add("받침대")
    for x, y in ((1080., -4285.),): F = at(x, y, way); [drum(m, F, i % 3 * .64, i // 3 * .64, ((.06, .16, .4), (.45, .06, .04), (.06, .16, .4))[i % 3]) for i in range(5)]; add("드럼통", 5)
    d = np.array([math.cos(way), math.sin(way)]); n = np.array([d[1], -d[0]])
    for a, b in street.HUTS: F = at(*(np.array(street.WALL[0]) + d * (a + 1.3) + n * (street.APRON + 3.3)), way); hut(m, F); block([F.p(x, y, 0)[:2] for x, y in ((0, 0), (6.4, 0), (6.4, 2.3), (0, 2.3))]); add("전기실")
    for k in range(7): F = at(1047.5 + k * 1.02, -4378.2 + k * .72, math.atan2(.72, 1.02)); barrier(m, F, (.95, .28, .05) if k % 2 else (.95, .95, .93)); add("방호벽")
    return count
