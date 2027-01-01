"""캠퍼스의 눈에 띄는 소품과 바닥의 표시: 앵커탑, 로터리 섬과 닻, 운동장의 줄과 트랙과 골대, 농구장, 흙 테니스장, 부두의 물건(kit/quayside.py), 북쪽 물가와 해변 길 끝의 물건(kit/northside.py). 노면의 줄은 build_decals.py가 긋는다.

실행: ../.venv/bin/python -I scripts/build_sights.py   (build_ground.py 다음)   다음: node scripts/pack.mjs campus
읽는 것: campus/osm/{roads,landuse}.json, work/height.npy(1m 높이)
쓰는 것: work/raw/campus/sights.raw   건물 칸과 같은 형식의 불투명한 면(s_). w_seg = 걷는 사람을 막는 선분(three 좌표)
있는 것과 모양은 공식 캠퍼스맵의 사진에서 본 것이고(campus/refs/facades.md), 자리는 길과 운동장의 외곽선에 맞췄다. 치수는 어림이다.
"""
import json
import math
import sys
from pathlib import Path

sys.path[:0] = [str(Path(__file__).resolve().parent / "lib"), str(Path(__file__).resolve().parent / "kit"), str(Path(__file__).resolve().parent)]
import commons
import numpy as np
import seawall
import shapely
import street
from build_buildings import MATS, settle, streams
from build_ships import berths
from courtyard import courtyards
from cover import BOULEVARD, COVER, median
from drape import Ground
import gateway
from letters import plate, triangles
from mesh import Frame, Mesh, Z
from northside import northside
from parts import bbox
from quayside import quayside
from scipy import ndimage as ni
from ship import half_beam
from shapely.geometry import LineString, Point, Polygon, box
from webfmt import E0, N0, NORTH, RAW, ROOT, WEST, Writer, to3

H = np.load(ROOT / "work/height.npy", mmap_mode="r"); J = lambda n: json.loads((ROOT / f"campus/osm/{n}.json").read_text())
CAMPUS = box(900, -4800, 1720, -3990); m = Mesh(); solid = []
WHITE = "paint_road_white"


def ground(P):
    P = np.atleast_2d(np.asarray(P, float)); return ni.map_coordinates(H, [NORTH - P[:, 1] - .5, P[:, 0] - WEST - .5], order=1, mode="nearest")


def drape(P, mat, lift=.04, step=3., tint=(1, 1, 1), level=None):
    """평면 도형을 땅의 높이에 얹는다. 땅이 굽으므로 step m 격자로 잘라 조각마다 높이를 읽는다. level(그려진 땅)을 주면 그 삼각형에 맞춰 잘라 갓돌 옆에서도 뜨거나 묻히지 않는다."""
    if level is not None:
        for g in getattr(P, "geoms", [P]):
            for t in shapely.get_parts(shapely.constrained_delaunay_triangles(g)) if g.geom_type == "Polygon" and not g.is_empty else []:
                for p, n in level.lay(t, None, lift):
                    if n[:, 2].min() < .5: continue
                    for k in range(1, len(p) - 1): a, b, c = p[0], p[k], p[k + 1]; m.quad([a, b, c, c], mat, Z, uv=[tuple(v[:2]) for v in (a, b, c, c)], tint=tint)
        return
    for g in getattr(P, "geoms", [P]):
        if g.is_empty or g.geom_type != "Polygon": continue
        x0, y0, x1, y1 = g.bounds
        for x in np.arange(x0, x1, step):
            for y in np.arange(y0, y1, step):
                for t in triangles(g.intersection(box(x, y, min(x + step, x1), min(y + step, y1)))): z = ground(t) + lift; q = [(*p, h) for p, h in zip(t, z)]; m.quad([*q, q[2]], mat, Z, uv=[*t, t[2]], tint=tint)


def stripe(line, w, mat, **k): drape(line.buffer(w / 2, cap_style="flat", join_style="mitre"), mat, **k)


def anchor(F, h, mat, tint, thick):
    """세운 닻. F의 (x, z) 면에 놓인다. h = 자루의 길이."""
    r = h * .36; c = (0, r + h * .02); ring = Point(c).buffer(r, quad_segs=16).difference(Point(0, c[1] + r * .32).buffer(r * .92, quad_segs=16)).intersection(box(-9e3, -9e3, 9e3, c[1] + r * .12)); arms = [Polygon([(s * r * .62, c[1] + r * .02), (s * r * 1.12, c[1] + r * .5), (s * r * 1.14, c[1] - r * .25)]) for s in (-1, 1)]
    P = shapely.unary_union([ring, *arms, Polygon([(-h * .045, h * .03), (h * .045, h * .03), (h * .032, h), (-h * .032, h)]), box(-h * .17, h * .84, h * .17, h * .885), Point(0, h * 1.02).buffer(h * .05).difference(Point(0, h * 1.02).buffer(h * .028))])
    for y, o in ((thick / 2, 1), (-thick / 2, -1)): plate(m, F, P, y, mat, o, tint=tint)
    for g in getattr(P, "geoms", [P]):
        for R in (g.exterior, *g.interiors):
            c2 = np.array(R.coords); ccw = R.is_ccw == (R is g.exterior)
            for a, b in zip(c2[:-1], c2[1:]):
                d = b - a; n = (F.X * d[1] - Z * d[0]) * (1 if R.is_ccw else -1) * (1 if R is g.exterior else -1); m.quad([F.p(a[0], -thick / 2, a[1]), F.p(b[0], -thick / 2, b[1]), F.p(b[0], thick / 2, b[1]), F.p(a[0], thick / 2, a[1])], mat, n, tint=tint)


def disc(c, r, z0, z1, mat, n=40, **k): m.cyl(Frame((*c, 0), (1, 0)), (0, 0), (z0, z1), r, mat, n=n, caps="Z", **k)


def block(c, r, n=10):
    P = [(c[0] - E0 + math.cos(2 * math.pi * i / n) * r, -(c[1] - N0) + math.sin(2 * math.pi * i / n) * r) for i in range(n)]; solid.extend([*P[i], *P[(i + 1) % n]] for i in range(n))


def gate():
    """진입 방파제길과 앵커탑(kit/gateway.py)."""
    near = Ground(street.ZONE)
    def level(p): h = near.height([p])[0]; return float(h if np.isfinite(h) else ground([p])[0])
    gateway.build(m, level, lambda g, mat, tint=(1, 1, 1): drape(g, mat, lift=.012, tint=tint, level=near), block, disc, lambda a, b: solid.append([a[0] - E0, N0 - a[1], b[0] - E0, N0 - b[1]]))


def frame_of(o):
    """네모 외곽선의 자리표: (원점, 긴 쪽, 짧은 쪽, 길이, 폭)."""
    c = np.array(Polygon(o).minimum_rotated_rectangle.exterior.coords[:4]); e0, e1 = c[1] - c[0], c[2] - c[1]; o0 = c[0]
    if np.hypot(*e0) < np.hypot(*e1): e0, e1, o0 = e1, -e0, c[1]
    return o0, e0 / np.hypot(*e0), e1 / np.hypot(*e1), float(np.hypot(*e0)), float(np.hypot(*e1))


def on(fr, *pts): o, U, V, _, _ = fr; return [tuple(o + U * u + V * v) for u, v in pts]


def loop(fr, u0, u1, v0, v1, w=.1, **k): stripe(LineString(on(fr, (u0, v0), (u1, v0), (u1, v1), (u0, v1), (u0, v0))), w, WHITE, **k)


def ring(fr, u, v, r, w=.1, a0=0., a1=360., **k): stripe(LineString(on(fr, *[(u + math.cos(math.radians(a)) * r, v + math.sin(math.radians(a)) * r) for a in np.linspace(a0, a1, 33)])), w, WHITE, **k)


def soccer(o):
    """인조잔디 축구장의 줄과 골대, 바다 쪽의 붉은 네 줄 트랙."""
    fr = frame_of(o); _, U, V, L, W = fr; a, b, c, d = 3., L - 3., 8., W - 3.; mid = (c + d) / 2; k = dict(lift=.05); drape(Polygon(on(fr, (0, .3), (L, .3), (L, 5.6), (0, 5.6))), "paint_color", tint=(.42, .07, .05), lift=.04)
    for i in range(5): stripe(LineString(on(fr, (0, .5 + 1.22 * i), (L, .5 + 1.22 * i))), .06, WHITE, lift=.06)
    loop(fr, a, b, c, d, **k); stripe(LineString(on(fr, (L / 2, c), (L / 2, d))), .1, WHITE, **k); ring(fr, L / 2, mid, min(9.15, (d - c) * .2), **k)
    for g, s in ((a, 1), (b, -1)):
        for dep, wid in ((5.5, 9.2), (14., 17.)): u0, u1 = sorted((g, g + s * dep)); loop(fr, u0, u1, max(c, mid - wid), min(d, mid + wid), **k)
        p = [np.array(q) for q in on(fr, (g, mid - 3.66), (g, mid + 3.66), (g - s * 1.6, mid - 3.66), (g - s * 1.6, mid + 3.66))]; z = float(ground([p[0]])[0]); P = [np.array([*q, z]) for q in p]; t = np.array([0, 0, 2.44])
        for x, y in ((P[0], P[0] + t), (P[1], P[1] + t), (P[0] + t, P[1] + t), (P[0] + t, P[2]), (P[1] + t, P[3]), (P[2], P[3])): m.beam(x, y, .1, .1, "paint_white")


def futsal(o):
    """인조잔디의 작은 축구장: 흰 줄과 골대."""
    fr = frame_of(o); _, U, V, L, W = fr; drape(Polygon(o), "turf", lift=.03); k = dict(lift=.06, w=.08); loop(fr, 1.2, L - 1.2, 1.2, W - 1.2, **k); stripe(LineString(on(fr, (L / 2, 1.2), (L / 2, W - 1.2))), .08, WHITE, lift=.06); ring(fr, L / 2, W / 2, 2.6, **k)
    for g, s in ((1.2, 1), (L - 1.2, -1)):
        ring(fr, g, W / 2, 5., a0=-90 if s > 0 else 90, a1=90 if s > 0 else 270, **k); p, q, r, t = (np.array([*v, float(ground([v])[0])]) for v in on(fr, (g, W / 2 - 1.5), (g, W / 2 + 1.5), (g - s * .9, W / 2 - 1.5), (g - s * .9, W / 2 + 1.5))); [m.beam(a, b, .08, .08, "paint_white") for a, b in ((p, p + Z * 2), (q, q + Z * 2), (p + Z * 2, q + Z * 2), (p + Z * 2, r), (q + Z * 2, t), (r, t))]


def hoops(o):
    """농구장의 안쪽 줄과 흰 골대(굵은 받침이 뒤로 물러서고 판이 앞으로 나온다)."""
    fr = frame_of(o); _, U, V, L, W = fr; mid = W / 2; k = dict(lift=.07, w=.07); ring(fr, L / 2, mid, 1.8, **k); stripe(LineString(on(fr, (L / 2, 1.9), (L / 2, W - 1.9))), .07, WHITE, lift=.07)
    for g, s in ((1.9, 1), (L - 1.9, -1)):
        u0, u1 = sorted((g, g + s * 5.8)); loop(fr, u0, u1, mid - 2.45, mid + 2.45, **k); ring(fr, g + s * 1.575, mid, min(6.4, W / 2 - 2.2), a0=-90 if s > 0 else 90, a1=90 if s > 0 else 270, **k)
        p, q = (np.array(v) for v in on(fr, (g - s * 1.1, mid), (g + s * .9, mid))); z = float(ground([p])[0]); F = Frame((*q, z), V * s); G = Frame((*p, z), U * s); m.box(G, (-.7, .7), (-.45, .45), (0, .35), "steel_white", faces="xXyYZ"); m.beam(G.p(0, 0, .3), G.p(.35, 0, 2.9), .3, .36, "steel_white"); m.beam((*(p + U * s * .3), z + 2.85), (*q, z + 3.35), .16, .2, "steel_white"); bbox(m, F, (-.9, .9), (-.03, .03), (2.9, 3.95), "plastic_white", r=.01)
        m.cyl(F.at(0, -.42 if (F.Y[:2] @ U) * s < 0 else .42), (0, 0), (3.04, 3.06), .23, "paint_color", n=16, tint=(.8, .15, .02)); block(p, .7, 6)


def clay(o):
    """흙 테니스장: 붉은 흙, 줄, 그물, 초록 울타리."""
    P = Polygon(o).buffer(-3); drape(P, "sand", tint=(1.25, .72, .5), lift=.05); fr = frame_of(P.exterior.coords[:-1]); _, U, V, L, W = fr; n = max(1, int((L - 6) / 18))
    for i in range(n):
        u = L / 2 + (i - (n - 1) / 2) * 18; v0, v1 = W / 2 - 11.9, W / 2 + 11.9
        if not P.buffer(1).contains(Polygon(on(fr, (u - 5.5, v0), (u + 5.5, v0), (u + 5.5, v1), (u - 5.5, v1)))): continue
        for a, b, c, d in ((u - 5.49, u + 5.49, v0, v1), (u - 4.12, u + 4.12, v0, v1), (u - 4.12, u + 4.12, W / 2 - 6.4, W / 2 + 6.4)): loop(fr, a, b, c, d, w=.06, lift=.07)
        stripe(LineString(on(fr, (u, W / 2 - 6.4), (u, W / 2 + 6.4))), .06, WHITE, lift=.07); a, b = (np.array(q) for q in on(fr, (u - 6.2, W / 2), (u + 6.2, W / 2))); z = float(ground([a])[0]); F = Frame((*a, z), b - a); [m.rect(F, (0, 12.4), (.05, .98), 0, "plastic_dark", s) for s in (-1, 1)]; [m.rect(F, (0, 12.4), (.98, 1.05), s * .01, "plastic_white", s) for s in (-1, 1)]
    R = LineString(Polygon(o).buffer(-1.5).exterior.coords); k = int(R.length / 3.); Q = np.array([R.interpolate(i / k, normalized=True).coords[0] for i in range(k + 1)]); z = ground(Q)
    for i in range(k):
        a, b = np.array([*Q[i], z[i]]), np.array([*Q[i + 1], z[i + 1]]); m.beam(a, a + Z * 2.6, .06, .06, "paint_color", tint=(.02, .25, .12)); [m.beam(a + Z * h, b + Z * h, .04, .04, "paint_color", tint=(.02, .25, .12)) for h in (.1, .95, 1.8, 2.55)]
        if i % 9: solid.append([Q[i][0] - E0, -(Q[i][1] - N0), Q[i + 1][0] - E0, -(Q[i + 1][1] - N0)])      # 아홉 칸마다 드나드는 자리


def flowerbed():
    """중앙로 가운데의 화단: 갓돌과 흙. 산울타리는 build_trees.py가 심는다."""
    bed, _ = median(J("roads")["roads"])
    for g in shapely.get_parts(bed):
        c = np.array(shapely.segmentize(g.exterior, 2.).coords[:-1]); z = ground(c); c = c if g.exterior.is_ccw else c[::-1]; z = z if g.exterior.is_ccw else z[::-1]
        for i in range(len(c)):
            a, b, za, zb = c[i], c[(i + 1) % len(c)], z[i], z[(i + 1) % len(c)]; d = (b - a) / (np.hypot(*(b - a)) or 1); m.quad([(*a, za - .1), (*b, zb - .1), (*b, zb + .16), (*a, za + .16)], "curb", np.array([d[1], -d[0], 0.]), tint=(1.2, 1.2, 1.2))
        drape(g.difference(g.buffer(-.18)), "curb", lift=.16, tint=(1.2, 1.2, 1.2)); drape(g.buffer(-.18), "soil", lift=.15, tint=(1.1, .8, .55))


def helipad():
    """섬 비탈의 마당에 그린 헬기장 표시: 둥근 테와 H."""
    c = Point(COVER["helipad"]); drape(c.buffer(5.4).difference(c.buffer(4.9)), WHITE, lift=.05); x, y = c.x, c.y; drape(shapely.unary_union([box(x - 1.7, y - 2.4, x - 1.1, y + 2.4), box(x + 1.1, y - 2.4, x + 1.7, y + 2.4), box(x - 1.1, y - .3, x + 1.1, y + .3)]), WHITE, lift=.05)


def pontoon():
    """작은 물양장의 뜬 다리: 푸른 부력통을 이은 판. 배는 build_life.py가 띄운다."""
    for l in COVER["pontoon"]["strips"]:
        for a, b in zip(l, l[1:]):
            a, b = np.array(a, float), np.array(b, float); L = float(np.hypot(*(b - a))); F = Frame((*a, 0), b - a); n = max(1, round(L / 3.))
            for i in range(n): bbox(m, F, (L * i / n + .04, L * (i + 1) / n - .04), (-1.1, 1.1), (-.25, .42), "paint_color", r=.05, tint=(.05, .16, .42) if i % 4 else (.55, .56, .55))


if __name__ == "__main__":
    gate(); flowerbed(); helipad(); pontoon(); courtyards(m, drape, ground, lambda P: solid.extend([P[i][0] - E0, N0 - P[i][1], P[(i + 1) % len(P)][0] - E0, N0 - P[(i + 1) % len(P)][1]] for i in range(len(P)))); pitches = sorted((a for a in J("landuse")["areas"] if a["kind"] == "pitch" and CAMPUS.contains(Polygon(a["outline"]).centroid)), key=lambda a: -Polygon(a["outline"]).area)
    for a in pitches:
        c = Polygon(a["outline"]).centroid; s = Polygon(a["outline"]).area
        if abs(c.x - 1265) < 20 and abs(c.y + 4443) < 20: continue      # 아치잔디공원은 줄 없는 잔디밭이다
        if s > 2500: soccer(a["outline"])      # 그 남쪽의 작은 코트 셋은 kit/commons.py가 그린다
        elif c.x - E0 > -192: futsal(a["outline"])
        elif c.y < -4600: hoops(a["outline"])
    court = next((a for a in J("landuse")["areas"] if a["kind"] == "park" and Polygon(a["outline"]).contains(Point(1345, -4565))), None)
    if court: clay(court["outline"])
    drawn = Ground(street.ZONE); fence = lambda P: solid.extend([P[i][0] - E0, N0 - P[i][1], P[(i + 1) % len(P)][0] - E0, N0 - P[(i + 1) % len(P)][1]] for i in range(len(P))); seawall.build(m, lambda q: drawn.height([q])[0], fence); commons.build(m, lambda q: drawn.height([q])[0], fence, drape, stripe, anchor)
    got = northside(m, ground, drape, solid, (E0, N0), COVER["north"]); print("북쪽", got)
    got = quayside(m, drawn, street.quay(), list(berths()), half_beam, lambda P: solid.extend([*(lambda a, b: (a[0] - E0, N0 - a[1], b[0] - E0, N0 - b[1]))(P[i], P[(i + 1) % len(P)])] for i in range(len(P)))); A = settle(m.arrays()); k = A["n"]; O = np.array([-140., 0., 200.]); W = Writer(kind="campus", id="sights", origin=O.tolist(), materials=MATS, lights=[], lightmap=None); bad = sorted(set(A["mat"]) - set(MATS)); assert not bad, bad
    streams(W, "s", A, np.arange(k), (to3(A["P"]) - O).astype("f4").reshape(k, 4, 3), np.column_stack([A["N"][:, 0], A["N"][:, 2], -A["N"][:, 1]]).reshape(k, 4, 3), np.array([MATS.index(x) for x in A["mat"]])); W.add("w_seg", np.array(solid, "<f4")); W.save(RAW / "campus/sights.raw"); print("면", k, "부두", got, "운동장", len(pitches), "막는 선분", len(solid))
