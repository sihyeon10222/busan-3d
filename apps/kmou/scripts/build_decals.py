"""노면에 얹는 그림: 닳은 차선과 횡단보도, 주차 칸, 점자 블록, 맨홀, 빗물받이, 갈라진 금과 메운 자국, 땜질, 기름 얼룩.

실행: ../.venv/bin/python -I scripts/build_decals.py [--atlas]   (build_ground.py 다음)   다음: node scripts/pack.mjs campus decals
읽는 것: work/raw/campus/ground.raw(그려진 땅), campus/osm/roads.json, ../assets/textures(CC0)
쓰는 것: work/raw/campus/decals.raw   d_ = 땅의 삼각형에 맞춰 자른 얇은 면. col = 곱하는 색과 진하기, mat = (갈래 0 그림 / 1 칠, 거칠기, 0, 0)
         public/data/campus/decal_a_<크기>.webp  색. decal_n_<크기>.webp  R, G = 법선(OpenGL 방향), B = 덮는 정도. 값이 비치는 곳을 WebP의 알파에 담지 않는다(docs/decisions.md D8)
그림을 땅의 재질에 섞지 않고 따로 얹는 것은 땅의 화소 셰이더에 표본기가 남지 않아서다. 자리는 모두 추정이다.
"""
import sys
from pathlib import Path

sys.path[:0] = [str(Path(__file__).resolve().parent / "lib"), str(Path(__file__).resolve().parent / "kit")]
import json

import numpy as np
import precinct
import shapely
import shoreway
import street
from cover import BOULEVARD, median
from drape import Ground
from PIL import Image, ImageFilter
import causeway
from rotary import ISLAND
from scipy import ndimage as ni
from shapely.geometry import LineString, Point, Polygon
from shapely.ops import substring
from webfmt import BUSAN, E0, N0, OUT, RAW, Writer, qcol, qnrm, snap

A = 2048
# 그림의 자리(왼쪽, 위, 폭, 높이. 2048 기준)
CELL = dict(lid_a=(0, 0, 512, 512), lid_b=(512, 0, 512, 512), lid_c=(1024, 0, 512, 512), grate=(1536, 0, 512, 320), dots=(0, 512, 512, 512), bars=(512, 512, 512, 512), broken=(1024, 512, 512, 512), patch=(1536, 512, 512, 512), scab0=(0, 1024, 1024, 224), scab1=(0, 1248, 1024, 300), scab2=(0, 1548, 1024, 220), scab3=(0, 1768, 1024, 280),
            seal0=(1024, 1024, 1024, 128), seal1=(1024, 1152, 1024, 128), seal2=(1024, 1280, 1024, 128), crack0=(1024, 1408, 1024, 128), crack1=(1024, 1536, 1024, 128), skid=(1024, 1664, 1024, 128), oil0=(1024, 1792, 256, 256), oil1=(1280, 1792, 256, 256), oil2=(1536, 1792, 256, 256), oil3=(1792, 1792, 256, 256))


def noise(shape, scale, rng, octaves=4):
    out = np.zeros(shape)
    for k in range(octaves): n = rng.normal(size=[max(2, int(s / scale * 2 ** k) + 3) for s in shape]); out += ni.zoom(n, [s / (m - 2) for s, m in zip(shape, n.shape)], order=3)[:shape[0], :shape[1]] * .5 ** k
    return (out - out.mean()) / out.std()


def slope(h, k): gy, gx = np.gradient(ni.gaussian_filter(h, 1.)); return np.dstack([.5 - gx * k, .5 + gy * k])


def line(w, h, rng, wander=.22, breaks=0.):
    """왼쪽에서 오른쪽으로 비틀비틀 가는 줄까지의 거리(화소)."""
    y = np.cumsum(ni.gaussian_filter1d(rng.normal(size=w), 9)); y -= np.linspace(y[0], y[-1], w); y = h / 2 + y / (np.abs(y).max() + 1e-9) * h * wander + ni.gaussian_filter1d(rng.normal(size=w), 2.) * 3; d = np.abs(np.arange(h)[:, None] - y[None]); return d


def atlas():
    rng = np.random.default_rng(3); C, N = np.zeros((A, A, 3), "f4"), np.dstack([np.full((A, A), .5), np.full((A, A), .5), np.zeros((A, A))]).astype("f4"); T = BUSAN / "assets/textures"
    def put(name, c, n, a): x, y, w, h = CELL[name]; C[y:y + h, x:x + w] = c; N[y:y + h, x:x + w, :2] = n; N[y:y + h, x:x + w, 2] = a
    def photo(name, tex, crop=None, opacity=True):
        d = T / tex / "2k"; f = lambda e: next(p for p in d.iterdir() if p.name.endswith(e)); x, y, w, h = CELL[name]; g = lambda e, m: np.asarray((lambda im: (im.crop([int(v * im.width) for v in crop]) if crop else im).resize((w, h), Image.LANCZOS))(Image.open(f(e)).convert(m)), "f4") / 255; a = g("_Opacity.jpg", "L") if opacity else np.ones((h, w), "f4"); put(name, g("_Color.jpg", "RGB"), g("_NormalGL.jpg", "RGB")[..., :2], a)
    photo("lid_a", "ambientcg_ManholeCover003"); photo("lid_b", "ambientcg_ManholeCover006"); photo("lid_c", "ambientcg_ManholeCover011"); photo("grate", "ambientcg_Grate002", (.02, .17, .96, .82)); photo("dots", "ambientcg_TactilePaving003", opacity=False); photo("bars", "ambientcg_TactilePaving005", opacity=False); photo("broken", "ambientcg_AsphaltDamage001")
    for k, (a, b) in enumerate(((0, .24), (.29, .5), (.52, .73), (.74, 1.))): photo(f"scab{k}", "ambientcg_AsphaltDamageSet001", (0, a, 1, b))
    # 새 아스팔트로 네모나게 메운 자리: 골재가 덜 드러나 검고, 둘레에 역청 줄이 있다
    x, y, w, h = CELL["patch"]; g = np.clip(.115 + noise((h, w), 90, rng) * .008 + rng.normal(0, .012, (h, w)), .05, .3); e = np.minimum.reduce([*np.mgrid[0:h, 0:w], h - 1 - np.mgrid[0:h, 0:w][0], w - 1 - np.mgrid[0:h, 0:w][1]]) + noise((h, w), 40, rng) * 2.2; rim = np.exp(-((e - 17) / 6) ** 2); g = g ** .5 * (1 - .55 * rim); put("patch", np.dstack([g, g, g * 1.01]), slope(ni.gaussian_filter(rng.normal(size=(h, w)), .8) + rim * .8, .5), np.clip((e - 6) / 4, 0, 1))
    for k in range(3):      # 금을 역청으로 메운 검은 줄
        x, y, w, h = CELL[f"seal{k}"]; d = line(w, h, rng); wide = 8 + 2.5 * ni.gaussian_filter1d(rng.normal(size=w), 14)[None] * 4; a = np.clip((wide - d) / 3, 0, 1); g = np.full((h, w), .135) + rng.normal(0, .012, (h, w)); put(f"seal{k}", np.dstack([g, g, g * 1.02]), slope(np.clip(1 - d / 12, 0, 1), 1.1), a * .95)
    for k in range(2):      # 메우지 않은 가는 금과 곁가지
        x, y, w, h = CELL[f"crack{k}"]; a = np.zeros((h, w)); d = line(w, h, rng, .3); a = np.maximum(a, np.clip((2.2 + ni.gaussian_filter1d(rng.normal(size=w), 20)[None] * 5 - d) / 1.6, 0, 1))
        for _ in range(4): i = int(rng.integers(0, w - 260)); s = line(260, h, rng, .42); a[:, i:i + 260] = np.maximum(a[:, i:i + 260], np.clip((1.5 - s) / 1.4, 0, 1) * np.hanning(260)[None] ** .4)
        put(f"crack{k}", np.full((h, w, 3), .1), slope(-ni.gaussian_filter(a, 1.4), 1.6), a * .9)
    x, y, w, h = CELL["skid"]; t = sum(np.exp(-((np.arange(h)[:, None] - c) / 15.) ** 4) for c in (34, 94)) * (np.hanning(w)[None] ** .35); put("skid", np.full((h, w, 3), .13), .5, np.clip(t * (.42 + .13 * noise((h, w), 26, rng)), 0, 1) * .8)
    for k in range(4):      # 떨어진 기름: 겹친 얼룩과 방울
        x, y, w, h = CELL[f"oil{k}"]; yy, xx = np.mgrid[0:h, 0:w]; a = np.zeros((h, w))
        for _ in range(9): c = rng.normal(128, 26, 2); r = rng.uniform(8, 44); a += np.clip(1.25 - np.hypot(yy - c[0], xx - c[1]) / r, 0, 1) * rng.uniform(.2, .6)
        for _ in range(26): c = rng.normal(128, 46, 2); r = rng.uniform(1.5, 5); a += np.clip(1.6 - np.hypot(yy - c[0], xx - c[1]) / r, 0, 1) * .5
        put(f"oil{k}", np.full((h, w, 3), .12), .5, np.clip(a * (1 + .25 * noise((h, w), 30, rng)), 0, 1) * np.clip((118 - np.hypot(yy - 128, xx - 128)) / 20, 0, 1) * .8)
    # 비친 곳의 색을 둘레의 색으로 채운다. 검은 채로 두면 줄인 그림에서 가장자리가 검게 번진다
    solid = N[..., 2] > .5; at = ni.distance_transform_edt(~solid, return_distances=False, return_indices=True); far = ni.distance_transform_edt(~solid); C = np.where((far < 40)[..., None], C[tuple(at)], C)
    for size, qa, qn in ((2048, 82, 84), (1024, 66, 62)):
        for k, X, q in (("a", C, qa), ("n", N, qn)): p = OUT / f"campus/decal_{k}_{size}.webp"; Image.fromarray(np.round(np.clip(X, 0, 1) * 255).astype("u1")).resize((size, size), Image.LANCZOS).save(p, quality=q, method=6); print(p.name, f"{p.stat().st_size / 1e6:.2f}MB")


class Sheet:
    """땅에 맞춰 자른 조각들을 모은다."""
    def __init__(self, G): self.G = G; self.only = ("asphalt",); self.P, self.N, self.U, self.C, self.M, self.I, self.n = [], [], [], [], [], [], 0

    def add(self, shape, frame=None, cell=None, tint=(1, 1, 1), strong=1., rough=.8, only=None, lift=.004):
        """frame = (가운데, 가로 방향, 폭, 높이). cell이 있으면 그 네모에 그림을 펴고, 없으면 칠이다."""
        for p, n in self.G.lay(shape, only or self.only, lift):
            k = len(p)
            if cell:
                c, d, w, h = frame; q = p[:, :2] - c; u, v = q @ d, q @ [-d[1], d[0]]; x, y, cw, ch = CELL[cell]; u, v = u / w + .5, .5 - v / h; uv = np.column_stack([(x + 2 + np.clip(u, 0, 1) * (cw - 4)) / A, (y + 2 + np.clip(v, 0, 1) * (ch - 4)) / A])
            else: uv = np.zeros((k, 2))
            self.P.append(p); self.N.append(n); self.U.append(uv); self.C.append(np.tile([*qcol(np.array(tint)), round(strong * 255)], (k, 1))); self.M.append(np.tile([0 if cell else 1, round(rough * 255), 0, 0], (k, 1))); self.I.append(np.array([(0, i, i + 1) for i in range(1, k - 1)]) + self.n); self.n += k

    def stamp(self, cell, c, d, w, h, **k):
        c, d = np.asarray(c, float), np.asarray(d, float); n = np.array([-d[1], d[0]]); self.add(Polygon([c + d * u * w / 2 + n * v * h / 2 for u, v in ((-1, -1), (1, -1), (1, 1), (-1, 1))]), (c, d, w, h), cell, **k)

    def band(self, l, w, **k):
        for g in shapely.get_parts(l):
            if g.geom_type == "LineString" and g.length > .3: self.add(shapely.unary_union([LineString(p).buffer(w / 2, cap_style="flat") for p in [g.coords]]), **k)


WHITE, YELLOW = dict(tint=(.62, .62, .6), rough=.62), dict(tint=(.62, .4, .035), rough=.62)


def arrow(S, c, d, left):
    """노면의 직진 화살표. left면 왼쪽으로 꺾는 가지가 붙는다."""
    n = np.array([-d[1], d[0]]); P = lambda *v: S.add(Polygon([c + d * a + n * b for a, b in v]), **WHITE); P((-2.3, -.08), (.9, -.08), (.9, .08), (-2.3, .08)); P((.9, -.34), (2.3, 0), (.9, .34))
    if left: P((-.9, .08), (-.55, .08), (-.1, .62), (-.3, .74)); P((-.55, .55), (.45, 1.2), (-.62, 1.15))


TRIANGLE, INNER = ((-156.5, 195.9), (-153.6, 199.2), (-159.8, 199.7)), ((-156.4, 197.), (-155.3, 198.4), (-157.6, 198.6))      # three의 x, z


def outline(S, P, w, **k):
    """속이 빈 도형: 마름모, 세모."""
    # add는 볼록한 조각만 받으므로 변마다 사다리꼴로 나눈다. 모서리는 이웃한 두 변의 법선을 이등분한다
    P = np.array(P, float); d = np.roll(P, -1, 0) - P; d /= np.hypot(*d.T)[:, None]; n = np.column_stack([-d[:, 1], d[:, 0]]); m = n + np.roll(n, 1, 0); m /= (m * n).sum(1)[:, None]
    A, B = P + m * w / 2, P - m * w / 2
    for i in range(len(P)): j = (i + 1) % len(P); S.add(Polygon([A[i], A[j], B[j], B[i]]), **k)


def lozenges(S):
    """중앙로 차로의 흰 마름모(횡단보도 예고)와, 로터리에서 갈라지는 자리의 노란 세모(로드뷰 1202714996, 1202715068. 자리는 스카이뷰)."""
    xy = precinct.xy; d = np.array([.871, .492]); n = np.array([-d[1], d[0]])
    for x, z in ((-338.5, 289.4), (-303.9, 269.8), (-297.3, 262.), (-288.7, 259.6), (-282.1, 253.4)): c = xy((x, z)); outline(S, [c + d * 2.4, c + n * .75, c - d * 2.4, c - n * .75], .16, **WHITE)
    for P, w in ((TRIANGLE, .34), (INNER, .2)): outline(S, [xy(p) for p in P], w, **YELLOW)


def hump(S, c, d, n, u0, u1):
    """과속방지턱: 노란색과 흰색의 빗금이 번갈아 간다. u0~u1 = 길 가운데에서 잰 폭."""
    face = Polygon([c + d * a + n * b for a, b in ((-1.5, u0), (1.5, u0), (1.5, u1), (-1.5, u1))])
    for k, u in enumerate(np.arange(u0 - 3, u1 + .5, .55)): S.add(Polygon([c + d * a + n * b for a, b in ((-1.5, u), (1.5, u + 2.4), (1.5, u + 2.95), (-1.5, u + .55))]).intersection(face), **(YELLOW if k % 2 else WHITE))


def hatch(S, c, d, n, L, u0, u1):
    """횡단보도 앞뒤의 노란 빗금 구역."""
    face = Polygon([c + d * a + n * b for a, b in ((-L / 2, u0), (L / 2, u0), (L / 2, u1), (-L / 2, u1))]); S.band(face.exterior.intersection(face.buffer(1)), .15, **YELLOW)
    for u in np.arange(u0 - L, u1, .9): S.band(LineString([c - d * L / 2 + n * u, c + d * L / 2 + n * (u + L)]).intersection(face), .14, **YELLOW)


def quay(S):
    """부두: 배 쪽 칸 앞의 노란 실선과 점선, 칸 머리의 주철 배수 격자."""
    d = np.subtract(*street.WALL[::-1]); d = d / np.hypot(*d); n = np.array([d[1], -d[0]]); at = lambda s, u: np.array(street.WALL[0]) + d * s + n * u; u = street.APRON + 6.5; S.band(LineString([at(12, u), at(283, u)]).intersection(street.berth()), .15, **YELLOW)
    for s in np.arange(12., 281, 5.): S.band(LineString([at(s, u + .4), at(s + 2.6, u + .4)]).intersection(street.berth()), .15, **YELLOW)
    for s in np.arange(16., 280, 10.): S.stamp("grate", at(s, street.APRON + .42), d, .95, .5, rough=.6, tint=(.6, .56, .52))


def gate(S):
    """진입 방파제길의 줄(lib/causeway.py의 u, v): 노란 겹줄, 차로의 흰 점선, 경계석 곁의 노란 실선, 화살표, 노란색과 흰색의 과속방지턱, 혁신지구로 갈리는 자리의 횡단보도."""
    C = causeway; seg = lambda a, b, v: LineString([C.at(a, v), C.at(b, v)]); far, mid = (-412., -48.), (-18., 156.)
    for a, b in (far, mid):
        for v in (-.17, .17): S.band(seg(a, b, v), .13, **YELLOW)
        for v in ((-3.65, 3.65) if b < 0 else (-3.65, 3.65, 7.25)):
            for u in np.arange(a, b - 3, 8.): S.band(seg(u, u + 3.2, v), .14, **WHITE)
        for v in ((C.EDGE + .35, 6.95) if b < 0 else (C.EDGE + .35, C.PLAZA - .4)): S.band(seg(a, b, v), .13, **YELLOW)
    for u, lo, hi in ((132.5, C.EDGE + .5, -.5), (-3., .5, C.PLAZA - .6), (-62., C.EDGE + .5, 6.8), (-165., C.EDGE + .5, 6.8), (-262., C.EDGE + .5, 6.8), (-372.4, C.EDGE + .5, 6.8), (-410.6, .5, 6.8), (-422.7, .5, 6.8), (-416., C.EDGE + .5, -.5)): hump(S, C.at(u, 0), C.U, C.N, lo, hi)
    for u in (20., 49.): [arrow(S, C.at(u, v), -C.U, False) for v in (1.9, 5.5, 9.1)]
    arrow(S, C.at(127., -2.), C.U, True); arrow(S, C.at(-25., -5.4), C.U, False)
    for u in (-108., -258.): [arrow(S, C.at(u, v), -C.U, False) for v in (1.9, 5.4)]
    # 정문 안쪽의 나가는 차로: 마름모 둘과, 안쪽 차로 가운데의 연분홍 유도선(로드뷰 1202714726)
    for v in (1.9, 5.4): c = C.at(-382., v); outline(S, [c + C.U * 2.4, c + C.N * .75, c - C.U * 2.4, c - C.N * .75], .16, **WHITE)
    for a, b in ((-409., -385.5), (-378.5, -374.6)): S.band(seg(a, b, 1.9), .3, tint=(.66, .44, .44), rough=.62)
    S.band(seg(-500, -412, C.EDGE + .35), .13, **YELLOW)
    for a, b, n in (((-463., 6.1), (-447.5, 2.5), 5), ((-474., 3.), (-463.5, 3.), 2), ((-459.5, 13.4), (-449., 8.2), 4)):      # 정문 바깥: 섬으로 모이는 흰 점선(로드뷰 1202716242)
        a, b = np.array(a), np.array(b)
        for i in range(n): S.band(LineString([C.at(*(a + (b - a) * (i + t) / n)) for t in (.1, .6)]), .14, **WHITE)
    for u, v in ((-454., 1.), (-454., -3.4)): c = C.at(u, v); outline(S, [c + C.U * 2.4, c + C.N * .75, c - C.U * 2.4, c - C.N * .75], .16, **WHITE)
    for u in (-431., -45., -19.5):      # 정문 안쪽과 길목 양쪽의 횡단보도
        for v in np.arange(C.EDGE + .6, 7. if u < -40 else C.PLAZA - .6, .95): S.add(Polygon([C.at(u + a, v + b) for a, b in ((-2, 0), (2, 0), (2, .5), (-2, .5))]), **WHITE)
    for u in np.arange(-41., -23, 1.6): S.band(seg(u, u + .8, .0), .12, **WHITE)


def shoreline(S):
    """해안 길의 주차 칸: 남쪽은 벽과 나란한 흰 줄, 서쪽은 비스듬한 줄."""
    k = dict(WHITE, only=("concrete_slab",))
    for *_, kind, P in shoreway.stalls():
        if kind == "wall": S.band(LineString(P[:2]), .15, **k); [S.band(LineString([P[i], P[3 - i]]), .12, **k) for i in (0, 1)]
        elif kind == "slant": S.band(LineString(P[:2]), .12, **dict(k, strong=.55))


def paint(S):
    """칠한 줄: 가운데 줄, 가장자리 줄, 횡단보도와 정지선, 주차 칸, 부두의 안전선."""
    X = street.crossings(); clear = shapely.unary_union([Point(p).buffer(8.5) for p in street.junctions()] + [LineString([c - np.array([-d[1], d[0]]) * w, c + np.array([-d[1], d[0]]) * w]).buffer(3.6, cap_style="flat") for c, d, w in X] + [Polygon(causeway.FORE).buffer(3)]); shapely.prepare(clear)
    court = shapely.unary_union([street.poly(a["outline"], a["holes"]).buffer(1.5) for a in street.landuse() if a["kind"] == "court"] + [street.beachway()])      # 너른 마당을 지나는 길에는 줄이 없다
    for r, l in street.lines():
        w = r["width"]
        if not l.intersects(street.ZONE) or w < 5 or r["id"] in (street.ID, causeway.INNER, causeway.OUTER) or l in street.quay_road(): continue      # 방파제길의 줄은 아래 gate가 긋는다
        free = l.intersection(street.ZONE.buffer(-14)).difference(clear).difference(shoreway.deck().buffer(1)).difference(court)
        if r["id"] in precinct.DASHED: [S.band(shapely.ops.substring(g, t, min(t + 2.2, g.length)), .13, **YELLOW) for g in shapely.get_parts(free) if g.geom_type == "LineString" for t in np.arange(0, g.length, 5.5)]
        elif r["id"] != BOULEVARD and w >= 5.5: S.band(free, .13, **YELLOW)
        for s in (-1, 1) if r["id"] not in precinct.PLAIN else ():
            for g in shapely.get_parts(free):
                if g.geom_type == "LineString" and g.length > 6: S.band(g.offset_curve(s * (w / 2 - .55)), .12, **YELLOW)      # 캠퍼스의 길은 경계석을 따라 노란 실선이다
        # 과속방지턱: 횡단보도와 갈림길에서 떨어진 자리에 70m쯤마다
        for s in np.arange(32., l.length - 20, 70.):
            a, b = (np.array(l.interpolate(s + e).coords[0]) for e in (-.5, .5)); c, d = (a + b) / 2, (b - a) / np.hypot(*(b - a)); n = np.array([-d[1], d[0]])
            if clear.distance(Point(c)) > 5 and not shoreway.deck().contains(Point(c)) and not street.beachway().contains(Point(c)) and street.ZONE.contains(Point(c)): [hump(S, c, d, n, *q) for q in (((1.25, w / 2 - .4), (.4 - w / 2, -1.25)) if r["id"] == BOULEVARD else ((.4 - w / 2, w / 2 - .4),))]
    quay(S); gate(S); lozenges(S); S.band(Point(ISLAND).buffer(precinct.ISLE + .42, quad_segs=16).exterior, .28, **YELLOW)
    for c, d, w in X:
        n = np.array([-d[1], d[0]]); big = w > 10; long = 2.6 if big else 1.8
        for s in (-1, 1):
            if big: arrow(S, c + d * s * 9.5 + n * s * 3.5, -d * s, s > 0)
            if np.hypot(*(c - ISLAND)) < 42: hatch(S, c + d * s * (long + 1.7), d, n, 2.4, .6 - w / 2, w / 2 - .6)
        for u in np.arange(-w / 2 + .5, w / 2 - .45, .95): S.add(Polygon([c + n * u - d * long, c + n * (u + .5) - d * long, c + n * (u + .5) + d * long, c + n * u + d * long]), **WHITE)
        for s in (-1, 1):      # 정지선은 오른쪽 차로에만
            o = c + d * s * (long + 1.6 if np.hypot(*(c - ISLAND)) >= 42 else long + 3.6); a, b = (o + n * s * .15, o + n * s * (w / 2 - .5)); S.band(LineString([a, b]), .3, **WHITE)
    lots = shapely.unary_union([street.lots(), *[b[0] for b in street.bays()], street.quay()]).buffer(.05)
    for c, d, w, L, kind in street.stalls():
        if not street.ZONE.contains(Point(c)) or kind in ("wall", "slant"): continue
        n = np.array([-d[1], d[0]]); q = lambda u, v: c + d * u * L / 2 + n * v * w / 2; k = dict(WHITE, only=("asphalt", "concrete_slab")); [S.band(LineString([q(-1, s), q(1, s)]), .1, **k) for s in ((-1, 1) if kind != "bay" else ())]; S.band(LineString([q(-1, -1), q(-1, 1)]), .1, **k) if kind != "lot" else None
    shoreline(S)
    edge = LineString([(1352 - 431.4, -4300 - 251.3), (1352 - 263.9, -4300 + 36.5)]); inner = min((edge.offset_curve(s * 1.3) for s in (-1, 1)), key=lambda g: -g.intersection(street.quay()).length); S.band(inner, .15, **dict(YELLOW, only=("concrete_slab",)))


def wear(S, rng):
    """맨홀, 빗물받이, 금, 땜질, 얼룩."""
    X = shapely.unary_union([Point(c).buffer(max(3., w / 2 + 1)) for c, _, w in street.crossings()] + [median(street.J("roads")["roads"])[0].buffer(.5)]); shapely.prepare(X); low = street.sunk(); count = {}
    def ok(p, r): return low.contains(Point(p).buffer(r)) and X.distance(Point(p)) > r
    S.only = ("asphalt", "concrete_slab")      # 해안 길의 콘크리트도 갈라지고 메워졌다
    def tally(k): count[k] = count.get(k, 0) + 1
    for r, l in street.lines():
        if not l.intersects(street.ZONE): continue
        w = r["width"]; at = lambda s, off: (lambda a, b: (lambda d: ((a + b) / 2 + np.array([-d[1], d[0]]) * off, d))((b - a) / np.hypot(*(b - a))))(*(np.array(l.interpolate(np.clip(s + e, 0, l.length)).coords[0]) for e in (-.4, .4)))
        for s in np.arange(rng.uniform(6, 20), l.length - 4, 31):      # 맨홀
            c, d = at(s + rng.uniform(-6, 6), rng.choice([-1, 1]) * rng.uniform(.5, w / 2 - 1.1))
            if ok(c, .5): a = rng.uniform(0, 6.28); S.stamp(("lid_a", "lid_b")[int(rng.random() < .6)], c, (np.cos(a), np.sin(a)), .78, .78, rough=.55, tint=(.8, .8, .8)); tally("맨홀")
        for s in np.arange(rng.uniform(4, 12), l.length - 3, 21):      # 빗물받이는 측구에
            for side in (-1, 1):
                c, d = at(s, side * (w / 2 - .19))
                if low.contains(Point(c).buffer(.15)) and low.boundary.distance(Point(c)) < .24 and X.distance(Point(c)) > 1.5: S.stamp("grate", c, d, .56, .35, rough=.6, tint=(.6, .56, .52)); tally("빗물받이")
        for s in np.arange(rng.uniform(2, 12), l.length - 2, 17):      # 길을 가로지르는 금. 메운 것과 벌어진 것
            c, d = at(s, 0); n = np.array([-d[1], d[0]]); a = rng.normal(0, .16); n = n * np.cos(a) + d * np.sin(a); k = rng.random()
            if X.distance(Point(c)) < 4: continue
            if k < .42: S.stamp(f"seal{int(rng.integers(3))}", c, n, w - .8, .62, rough=.42); tally("메운 금")
            elif k < .75: S.stamp(f"crack{int(rng.integers(2))}", c, n, w - .75, .7, rough=.9); tally("금")
        for s in np.arange(rng.uniform(4, 30), l.length - 5, 38):      # 바퀴 자리를 따라 난 금과 벗겨진 자리
            c, d = at(s, rng.choice([-1, 1]) * rng.uniform(.4, w / 2 - 1.)); k = rng.random()
            if not ok(c, 1.2): continue
            if k < .4: S.stamp(f"seal{int(rng.integers(3))}", c, d, rng.uniform(5, 8), .6, rough=.42); tally("메운 금")
            elif k < .62: S.stamp(f"scab{int(rng.integers(4))}", c, d, rng.uniform(2.6, 3.6), rng.uniform(.6, .85), rough=.92, tint=(.42, .41, .38), strong=.85); tally("벗겨짐")
            else: S.stamp("patch", c, d, rng.uniform(1.2, 3.4), rng.uniform(.8, min(2.1, w / 2 - .5)), rough=.78); tally("땜질")
    for c, d, w, L, kind in street.stalls():      # 엔진 밑의 기름
        if street.ZONE.contains(Point(c)) and rng.random() < .55: q = c + d * rng.choice([-1, 1]) * L * .24 + rng.normal(0, .2, 2); s = rng.uniform(.6, 1.3); a = rng.uniform(0, 6.28); S.stamp(f"oil{int(rng.integers(4))}", q, (np.cos(a), np.sin(a)), s, s, rough=.45, only=("asphalt", "concrete_slab"), strong=rng.uniform(.5, .95)); tally("기름")
    for c, d, w in street.crossings():      # 점자 블록: 횡단보도 양 끝의 보도에 점형 두 줄
        n = np.array([-d[1], d[0]])
        for s in (-1, 1):
            edge = [p for p in shapely.get_parts(LineString([c, c + n * s * (w / 2 + 4)]).intersection(low.boundary)) if p.geom_type == "Point"]
            if not edge: continue
            o = np.array(max(edge, key=lambda p: p.distance(Point(c))).coords[0]) + n * s * .55; tally("점자 블록")
            for e in (-.9, .9): S.add(Polygon([o + d * (e + u * .9) + n * v * .3 for u, v in ((-1, -1), (1, -1), (1, 1), (-1, 1))]), (o + d * e + n * .6, d, 1.8, 1.8), "dots", tint=(1., .74, .9), only=("paver",), rough=.7)      # 그림 한 장이 여섯 장(1.8m)이다
    q = street.quay(); shapely.prepare(q); x0, y0, x1, y1 = q.bounds
    for p in rng.uniform((x0, y0), (x1, y1), (260, 2)):
        if q.contains(Point(p).buffer(1.5)):
            a = rng.uniform(0, 6.28); k = rng.random(); d = (np.cos(a), np.sin(a))
            if k < .5: S.stamp(f"oil{int(rng.integers(4))}", p, d, *[rng.uniform(1, 2.6)] * 2, rough=.6, strong=.6, only=("concrete_slab",))
            elif k < .8: S.stamp(f"crack{int(rng.integers(2))}", p, d, rng.uniform(2.5, 4.5), .5, rough=.9, only=("concrete_slab",))
            else: S.stamp("lid_c", p, (.502, .865), .7, .7, rough=.6, tint=(.6, .6, .6), only=("concrete_slab",))
    return count


if __name__ == "__main__":
    if "--atlas" in sys.argv or not (OUT / "campus/decal_a_2048.webp").exists(): atlas()
    S = Sheet(Ground(street.ZONE)); paint(S); n = S.n; got = wear(S, np.random.default_rng(5)); P, N = np.concatenate(S.P), np.concatenate(S.N); W = Writer(kind="decals", origin=[0, 0, 0])
    W.add("d_pos", snap(np.column_stack([P[:, 0] - E0, P[:, 2], N0 - P[:, 1]]), 1 / 256).astype("<f4")).add("d_nrm", qnrm(np.column_stack([N[:, 0], N[:, 2], -N[:, 1]]))).add("d_uv", np.round(np.concatenate(S.U) * 65535).astype("<u2")).add("d_col", np.concatenate(S.C).astype("u1")).add("d_mat", np.concatenate(S.M).astype("u1")).add("d_idx", np.concatenate(S.I).reshape(-1).astype("<u4"), "index").save(RAW / "campus/decals.raw"); print("점", len(P), "(칠", n, ") 삼각형", sum(map(len, S.I)), got)
