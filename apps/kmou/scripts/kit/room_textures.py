"""실내 재질의 무늬를 셈으로 그린다: 도장 벽, 나뭇결 합판, 바닥 타일, 천장판, 카펫 타일, 흡음판. 이음매가 없다(잡음을 주파수에서 짓는다).

무늬 하나는 (색 (S,S,3) 평균 1쯤의 선형값, 높이 (S,S) mm, 거칠기 (S,S) 평균 1쯤, 가림 (S,S))이다. 행은 아래에서 위로 간다(첫 행이 v = 0).
법선은 높이와 그림이 덮는 길이(m)에서 낸다. 사진 재질을 쓰지 않는 까닭: 받아 둔 사진에는 책상의 합판이나 도장한 벽처럼 "거의 민무늬인 면"이 없다(마루 무늬를 책상에 입히면 책상이 마루로 보인다).
"""
import numpy as np


def grid(S): y, x = np.mgrid[0:S, 0:S]; return (x + .5) / S, (y + .5) / S


def noise(S, seed, lo, hi, ax=1., ay=1.):
    """lo~hi 주파수(그림 하나에 몇 번)의 이음매 없는 잡음. 평균 0, 표준편차 1. ax, ay = 축마다 주파수에 곱하는 값(1보다 크면 그쪽으로 길게 늘어진다)."""
    rng = np.random.default_rng(seed); f = np.fft.fftfreq(S) * S; r = np.hypot(f[None] * ax, f[:, None] * ay); band = np.exp(-(r / hi) ** 2) * (1 - np.exp(-(r / lo) ** 2)) / np.maximum(r, 1) ** .5; q = np.fft.ifft2(np.fft.fft2(rng.standard_normal((S, S))) * band).real; return (q - q.mean()) / q.std()


def step(x, a, b): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)


def joints(u, v, nu, nv, w, stagger=0.):
    """nu x nv칸의 줄눈까지의 거리(칸 폭을 1로 본 값이 아니라 그림의 몫)와 칸 번호. w는 쓰지 않는 자리를 남기지 않게 부르는 쪽이 정한다."""
    j = np.floor(v * nv); uu = (u + stagger * (j % 2) / nu) % 1; i = np.floor(uu * nu); du = np.abs(uu * nu - i - .5); dv = np.abs(v * nv - j - .5); d = np.minimum((.5 - du) / nu, (.5 - dv) / nv); return np.clip(1 - d / w, 0, 1), (i + j * nu).astype(int)


def tone(ids, spread, seed): rng = np.random.default_rng(seed); return rng.uniform(1 - spread, 1 + spread, ids.max() + 1)[ids]


def gray(x): return np.repeat(x[..., None], 3, 2)


def paint(S):
    """롤러로 칠한 벽: 오톨도톨한 결과 아주 옅은 얼룩."""
    h = noise(S, 1, 60, 170) * .05; return gray(1 + noise(S, 3, 1, 5) * .003 + noise(S, 4, 20, 90) * .006), h, 1 + noise(S, 5, 2, 20) * .03, np.ones((S, S))


def grain(S):
    """나뭇결 무늬목 한 장. 결은 u를 따라간다. 넓은 결의 흐름 위에 가는 물관을 얹는다."""
    u, v = grid(S); warp = noise(S, 11, 1, 3, 2.2, 1.) * .012 + noise(S, 12, 3, 9, 3., 1.) * .0025; w = v + warp
    ring = .5 + .5 * np.sin(2 * np.pi * (w * 11 + 1.3 * np.sin(2 * np.pi * (w * 2 + .2)))); fine = .5 + .5 * np.sin(2 * np.pi * (w * 47 + .7 * np.sin(2 * np.pi * w * 5))); pore = noise(S, 13, 40, 230, 12., 1.); streak = noise(S, 14, 5, 40, 14., 1.)
    c = 1 + (ring - .5) * .13 + (fine - .5) * .05 + streak * .045 - np.clip(pore - 1.1, 0, 2) * .055; warm = np.stack([c ** .8, c, c ** 1.35], -1); return warm, -np.clip(pore - 1.1, 0, 2) * .02, 1 + (ring - .5) * .12 + streak * .03, np.ones((S, S))


def vinyl(S, n=4):
    """P타일(450mm): 거의 보이지 않는 이음과 흩뿌린 점무늬."""
    u, v = grid(S); g, ids = joints(u, v, n, n, 1.1 / 1800); fleck = noise(S, 21, 60, 260); cloud = noise(S, 22, 3, 14); c = tone(ids, .03, 23) * (1 + np.where(fleck > 1.25, -.13, 0) + np.where(fleck < -1.35, .085, 0) + cloud * .006) * (1 - .5 * g); return gray(c) * np.array([1.006, 1., .99]), -g * .18 + noise(S, 24, 4, 12) * .012, 1 + noise(S, 25, 3, 30) * .03 + g * .3, 1 - .25 * g


def tiles(S, nu, nv, seed=31, bow=.12, spread=.035):
    """자기 타일과 흰 줄눈. 타일의 귀가 조금 둥글다."""
    u, v = grid(S); w = 2.2 / 2400; g, ids = joints(u, v, nu, nv, w); e, _ = joints(u, v, nu, nv, w * 3.2); g = step(g, .15, .6); c = tone(ids, spread, seed) * (1 + noise(S, seed + 1, 4, 30) * .004); m = g[..., None]; col = gray(c) * (1 - m) + np.array([.72, .71, .69]) * m; rng = np.random.default_rng(seed + 2); tilt = rng.normal(0, bow, (ids.max() + 1, 2)); i = np.floor(u * nu); j = np.floor(v * nv); h = tilt[ids, 0] * (u * nu - i - .5) + tilt[ids, 1] * (v * nv - j - .5) - .7 * e ** 2; return col, h, (1 - g) * (1 + noise(S, seed + 3, 3, 20) * .03) + g * 2.4, 1 - .3 * g


def board(S):
    """석고 천장판(텍스) 300 x 600: 벌레 먹은 듯한 홈과 가는 이음. 그림은 1.2m."""
    u, v = grid(S); g, ids = joints(u, v, 2, 4, 1.6 / 1200, 1.); worm = noise(S, 41, 50, 120, .7, 2.6); pit = noise(S, 42, 120, 300); hole = np.clip(step(worm, 1.35, 1.9) * step(noise(S, 43, 12, 60), -.6, .2) + step(pit, 2.1, 2.7) * .8, 0, 1); c = tone(ids, .012, 44) * (1 - .3 * hole) * (1 - .42 * g); return gray(c), -hole * .5 - g * .8, np.ones((S, S)), 1 - .3 * np.maximum(hole, g)


def carpet(S):
    """카펫 타일(500mm): 고리 모양 털, 칸마다 결이 90도로 돈다. 그림은 1m."""
    u, v = grid(S); g, ids = joints(u, v, 2, 2, 1.5 / 1000); a = noise(S, 51, 60, 300, .55, 1.8); b = noise(S, 52, 60, 300, 1.8, .55); loop = np.where((np.floor(u * 2) + np.floor(v * 2)) % 2 > 0, a, b); hue = noise(S, 53, 40, 160); c = (1 + loop * .17 + noise(S, 54, 4, 20) * .03) * (1 - .22 * g); col = gray(c) + np.stack([hue * .05, hue * .02, -hue * .04], -1); return col, loop * .45 - g * .8, np.ones((S, S)), np.clip(1 + loop * .13, .4, 1)


def slat(S, n=8):
    """세로 나무 살(75mm 간격)과 그 사이의 검은 흡음 천. 그림은 0.6m. 살은 v를 따라간다."""
    u, v = grid(S); f = np.abs(u * n % 1 - .5) * 2; s = 1 - step(f, .66, .74); c, _, _, _ = grain(S); c = np.transpose(c, (1, 0, 2)); t = tone(np.floor(u * n).astype(int), .1, 61); col = c * (t * (1 - .35 * step(f, .5, .7)))[..., None] * s[..., None] + .035 * (1 - s[..., None]); return col * 1.32, s * 7 - step(f, .52, .7) * 1.6, 1 + (1 - s) * 1., .22 + .78 * s


def perf(S, n=24):
    """구멍 뚫린 흡음 석고판(구멍 8mm, 간격 25mm). 그림은 0.6m이고 판의 이음이 가운데에 하나."""
    u, v = grid(S); d = np.hypot(u * n % 1 - .5, v * n % 1 - .5); h = 1 - step(d, .13, .19); g, _ = joints(u, v, 1, 1, .9 / 600); return gray(1.07 * (1 - .93 * h) * (1 - .4 * g)), -h * 2.5 - g, np.ones((S, S)), 1 - .8 * h


def terrazzo(c, n, r, a, S):
    """도끼다시: 사진의 돌 알갱이를 눌러 옅게 하고 두 번씩 되풀이해 잘게 한 뒤 놋쇠 줄눈(그림 하나, 0.9m)을 넣는다. 받은 것은 절반 크기(S/2)의 그림이다."""
    c, n, r, a = (np.concatenate([np.concatenate([q, q], 1)] * 2) for q in (c, n, r, a)); u, v = grid(S); g, _ = joints(u, v, 1, 1, 2.2 / 900); g = step(g, .1, .5)[..., None]; c = 1 + (c - 1) * .5; return c * (1 - g) + np.array([.95, .72, .36]) * g * .55, n, r * (1 - .3 * g[..., 0]), a


# 이름: (그리는 함수, 그림이 덮는 길이 m)
MADE = dict(paint=(paint, 1.2), grain=(grain, 1.6), vinyl=(vinyl, 1.8), tile=(lambda S: tiles(S, 8, 8), 2.4), walltile=(lambda S: tiles(S, 4, 8, 71, .22, .015), 2.4), board=(board, 1.2), carpet=(carpet, 1.), slat=(slat, .6), perf=(perf, .6))


def make(name, S):
    """(색, 법선 (S,S,2) 0~1, 거칠기, 가림). 법선의 둘째 값은 +v 쪽이 밝다."""
    f, L = MADE[name]; c, h, r, a = f(S); k = S / (L * 1000); dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) / 2 * k; dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) / 2 * k; q = 1 / np.sqrt(1 + dx ** 2 + dy ** 2); return np.clip(c, 0, 4), np.clip(np.dstack([-dx * q, -dy * q]) * .5 + .5, 0, 1), r, a
