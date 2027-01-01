"""해안 길: 캠퍼스의 서쪽과 남쪽 물가를 도는 콘크리트 길과 그 바다 쪽의 방파벽, 벽 쪽의 주차 칸, 동쪽 끝의 마당.

2025년 11월의 로드뷰를 열 자리에서 보고 쟀다(campus/refs/ledger-street.md). 길의 줄은 OSM의 것 그대로이고 여기서는 그 줄에서의 거리만 정한다.
남쪽 길은 바다 쪽에 2단의 높은 벽이 서고 그 밑에 나란한 주차 칸이 있다. 서쪽 길은 낮은 벽 앞에 비스듬한 주차 칸이 있다.
자리표: south(u, v), west(u, v). u = 두 길이 만나는 남서쪽 모퉁이에서 잰 m, v = 길의 가운데 줄에서 바다 쪽으로 잰 m. 땅, 노면의 그림, 소품, 나무가 같은 것을 읽는다.
"""
import math
from functools import cache

import numpy as np
import shapely
from shapely.geometry import LineString, Polygon
from webfmt import E0, N0

IDS = ("w470919835", "w470920141")
CORNER, EAST_END, WEST_END = (-301.3, 475.6), (-28., 365.), (-349.3, 384.2)      # three의 x, z. WEST_END의 너머(x < -350)는 진입 방파제 쪽이라 여기서 다루지 않는다
KERB = -3.                                                # 뭍 쪽 갓돌. 길의 폭은 벽까지 남쪽 8.6m, 서쪽 11m
SOUTH, WEST = 5.6, 8.1                                    # 방파벽의 밑
BAY_S, BAY_W = (3.25, 5.45), 60.                          # 남쪽 칸의 두 가장자리. 서쪽 칸이 길과 이루는 각
LEDGE, CREST = 2.8, 5.1                                   # 높은 벽의 턱과 꼭대기(길에서 잰 m)
WALK = (8.55, 12.)                                        # 꼭대기 산책로의 두 가장자리
LOW = ((0., 2.5), (22., 2.3), (40., 1.45), (200., 1.5))      # 서쪽 벽의 높이: 모퉁이에서 잰 자리마다
STAIRS = (1.2, 122.)                                      # 벽을 오르는 계단의 자리
YARD = [(-62., 367.2), (-37.9, 353.2), (-37., 343.), (-41.5, 336.), (-37., 332.), (-31.5, 341.), (-29., 350.5), (-14.6, 356.2), (-8., 341.4), (-5.6, 342.6), (2.5, 333.), (8.5, 337.5), (1.2, 349.), (-3.5, 367.2), (-14., 367.8), (-27.5, 371.)]      # 훈련센터와 50주년 기념관 남쪽의 포장 마당

NOSE = [(-331.3, 405.7), (-322.2, 422.3), (-323.4, 424.4), (-325.6, 424.6), (-327.4, 423.2), (-335.6, 408.3), (-335.2, 406.6)]      # 종합연구관의 모서리 탑을 도는 보도가 길로 나온 자리(로드뷰 1202715480)
TAR = [(-42., 356.), (-38.5, 343.), (-42., 336.5), (-37., 331.5), (-31., 340.), (-24.2, 346.4), (-10.5, 352.6), (-12.5, 360.), (-30., 364.)]      # 마당 가운데 50주년 기념관의 남서쪽 앞은 아스팔트다(로드뷰 1202715624)

xy = lambda p: np.array([p[0] + E0, N0 - p[1]])
O, _E, _W = (xy(p) for p in (CORNER, EAST_END, WEST_END)); US, UW = ((b - O) / np.hypot(*(b - O)) for b in (_E, _W)); LS, LW = float(np.hypot(*(_E - O))), float(np.hypot(*(_W - O)))
VS, VW = np.array([US[1], -US[0]]), np.array([-UW[1], UW[0]])
south = lambda u, v: O + US * u + VS * v
west = lambda u, v: O + UW * u + VW * v
band = lambda at, u0, u1, v0, v1: Polygon([at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1)])


@cache
def corner(v, w):
    """모퉁이에서 두 줄(남쪽 길의 v, 서쪽 길의 w)이 만나는 점."""
    t = np.linalg.solve(np.column_stack([US, -UW]), (O + VW * w) - (O + VS * v)); return south(t[0], v)


@cache
def deck():
    """콘크리트 길바닥. 주차 칸과 동쪽 마당까지 한 장이다."""
    a, b = Polygon([corner(KERB, KERB), south(LS + 1, KERB), south(LS + 1, SOUTH), corner(SOUTH, WEST)]), Polygon([corner(KERB, KERB), corner(SOUTH, WEST), west(LW, WEST), west(LW, KERB)])
    return shapely.unary_union([a.buffer(.01), b.buffer(.01), Polygon([xy(p) for p in YARD]).buffer(.01)]).buffer(.3, join_style="mitre").buffer(-.3, join_style="mitre").difference(shapely.unary_union([Polygon([xy(p) for p in q]) for q in (NOSE, TAR)]))


@cache
def seaside():
    """방파벽이 선 자리와 그 바다 쪽. 잔디도 보도도 없는 콘크리트다."""
    return shapely.unary_union([Polygon([corner(SOUTH - .2, WEST - .2), south(LS + 32, SOUTH - .2), south(LS + 32, 34), corner(34, 30)]), Polygon([corner(SOUTH - .2, WEST - .2), corner(34, 30), west(LW, 30), west(LW, WEST - .2)])]).difference(deck())


@cache
def paved(): return deck().union(seaside())


def level(P, H):
    """길과 벽 밑의 높이를 길을 따라 완만하게 고른다. 30m 지형을 그대로 두면 벽과 난간이 물결친다. H(점들) = 원래 높이. 반환: 점마다 (새 높이, 섞는 몫)."""
    P = np.asarray(P, float); us, uw = np.arange(-20, LS + 30, 4.), np.arange(-20, LW + 16, 4.); ker = np.exp(-.5 * (np.arange(-8, 9) * 4 / 14.) ** 2); ker /= ker.sum(); soft = lambda z: np.convolve(np.pad(z, 8, mode="edge"), ker, "valid")
    zs, zw = soft(H(np.array([south(u, 1.) for u in us.clip(-3, LS - 4)]))), soft(H(np.array([west(u, 1.) for u in uw.clip(-3, LW)]))); zs, zw = (np.maximum(z, 3.3) for z in (zs, zw)); q = P - O; a, b = q @ US, q @ UW; va, vb = q @ VS, q @ VW; A, B = np.interp(a, us, zs), np.interp(b, uw, zw); t = np.clip((b - a + 12) / 24, 0, 1)
    g = shapely.unary_union([LineString([south(0, 0), south(LS - 8, 0)]), LineString([west(0, 0), west(LW, 0)])]); d = shapely.distance(shapely.points(P), g); out = np.maximum(va, vb); k = np.clip(1 - (d - 3.2) / 5, 0, 1); k = np.where((out > 0) & (out < 40) & (a < LS + 4) & (b < LW + 2), np.clip(1 - np.maximum(0, np.maximum(a - LS + 8, b - LW + 6)) / 12, 0, 1), k); return A * (1 - t) + B * t, k * k * (3 - 2 * k)


@cache
def stalls():
    """벽 쪽의 주차 칸 [(가운데, 차의 방향, 폭, 길이, 갈래, 네 귀)]. 계단 앞은 비운다."""
    out = []; v = sum(BAY_S) / 2
    for u in np.arange(12., LS - 62, 5.9):
        if not any(abs(u + 1 - s - 3) < 7.5 for s in STAIRS): out.append((south(u + 2.95, v), US, BAY_S[1] - BAY_S[0], 5.9, "wall", [south(u, BAY_S[0]), south(u + 5.9, BAY_S[0]), south(u + 5.9, BAY_S[1]), south(u, BAY_S[1])]))
    a = math.radians(BAY_W); d = UW * math.cos(a) + VW * math.sin(a)      # 차의 머리가 벽을 본다
    for u in np.arange(10., LW - 4, 2.5 / math.sin(a)): m = west(u, WEST - .32) - d * 2.45; out.append((m, d, 2.4, 4.9, "slant", [west(u - 1.44, WEST - .3), west(u - 1.44, WEST - .3) - d * 5., west(u + 1.44, WEST - .3) - d * 5., west(u + 1.44, WEST - .3)]))
    for x, z, h in [(-22.8 - 2.35 * i, 361.2 + .95 * i, 22.) for i in range(2)] + [(-45.5 - 2.3 * i, 361. + 1.3 * i, 60.) for i in range(4)] + [(-9. + 2.3 * i, 361. - .9 * i, 21.) for i in range(4)]:      # 동쪽 마당
        t = math.radians(h); out.append((xy((x, z)), np.array([math.sin(t), math.cos(t)]), 2.3, 4.8, "yard", None))
    return out
