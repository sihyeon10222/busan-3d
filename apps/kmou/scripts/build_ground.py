"""땅을 만든다: 해안선으로 자른 지형, 지면의 종류(도로, 보도, 잔디, 운동장, 모래, 숲 바닥, 바위), 건물 터, 안벽.

실행: ../.venv/bin/python -I scripts/build_ground.py   다음: node scripts/pack.mjs campus && node scripts/pack.mjs global
읽는 것: campus/osm/*.json(해안선, 도로, 토지, 건물), ../data/processed/terrain.npy(부산 3D의 10m 지형. 원자료는 30m)
쓰는 것: work/raw/campus/ground.raw   건물과 같은 형식의 불투명 면(s_). 재질마다 따로 묶어 경계가 또렷하다
         work/raw/global/shade.raw    지면 높이(2m 칸)와 육지 표시. 걷기와 그늘 계산이 읽는다
         work/ground.json             건물마다의 터 높이(build_campus.py가 읽는다)

만드는 법: 육지 다각형 안에 점을 뿌리고(세밀 구간 4m, 밖 8m) 해안선·도로·운동장의 가장자리에는 점을 촘촘히 둔 뒤 삼각망을 짠다.
높이는 30m 자료를 늘린 것이라 축대와 계단이 없다. 건물 터만 평평하게 깎았다. 손으로 적은 지면(campus/ground)이 생기면 그 자리를 대신한다.
"""
import json
import math
import sys
from pathlib import Path

sys.path[:0] = [str(Path(__file__).resolve().parent / "lib"), str(Path(__file__).resolve().parent / "kit")]
import numpy as np
import precinct
import shapely
import causeway
import shoreway
import street
from cover import BOULEVARD, CLUSTER, COVER, landuse
from mass import apron
from PIL import Image, ImageDraw
from scipy import ndimage as ni
from rotary import ISLAND
from scipy.spatial import Delaunay
from shapely.geometry import LineString, MultiPolygon, Point, Polygon, box
from webfmt import BUSAN, E0, EAST, N0, NORTH, RAW, ROOT, SIZE, SOUTH, WEST, Writer, qcol, snap

OSM = ROOT / "campus/osm"; J = lambda n: json.loads((OSM / n).read_text())
MATS = [m["name"] for m in json.loads((ROOT / "campus/materials.json").read_text())["materials"]]
DETAIL = box(-150, -5150, 2850, -3450)      # 세밀 구간(동, 북)
FINE, COARSE = 4., 8.
QUAY = 2.1                                   # 매립지의 가장 낮은 높이(m). 30m 자료에서는 부두가 0에 붙어 나온다
BANK = .5                                    # 모래사장 뒤 비탈의 기울기 한도
STEEP = .74                                  # 이보다 가파른 흙 비탈은 바위가 드러난다
PX = SIZE                                    # 1m 칸의 그림 한 변
# 지면의 종류 -> 재질. 번호가 클수록 위에 덮인다
CLASS = ["natural", "forest", "urban", "lawn", "sand", "turf", "paver", "asphalt", "quay", "pebble", "dirt"]
GREEN = ("lawn", "soil", "forest_floor")        # 경계석을 두르고, 포장으로 번지는 땅
MAT = dict(natural="soil", forest="forest_floor", urban="concrete_ground", lawn="lawn", sand="sand", turf="turf", paver="paver", asphalt="asphalt", quay="concrete_slab", rock="rock", pebble="pebble", dirt="sand")
ROAD = dict(footway="paver", path="paver", pedestrian="paver", steps="paver", cycleway="paver")


def poly(o, holes=()):
    p = Polygon(o, holes); return p if p.is_valid else p.buffer(0)


def to_px(P):
    """로컬 m -> 1m 그림의 화소(0행이 북쪽)."""
    P = np.asarray(P, float); return np.column_stack([P[:, 0] - WEST, NORTH - P[:, 1]])


def raster(shapes, value, img=None, dtype="u1"):
    """다각형들을 1m 그림에 칠한다."""
    im = Image.new("L" if dtype == "u1" else "I", (PX, PX), 0) if img is None else img; d = ImageDraw.Draw(im)
    for g in shapes:
        for q in (g.geoms if isinstance(g, MultiPolygon) else [g]):
            if q.is_empty or not isinstance(q, Polygon): continue
            if not len(q.interiors): d.polygon([tuple(v) for v in to_px(q.exterior.coords)], fill=value); continue
            # 구멍은 "칠하지 않는 곳"이다. 0으로 덮으면 길로 둘러싸인 안쪽의 주차장·숲·운동장이 지워진다
            mask = Image.new("1", (PX, PX), 0); dm = ImageDraw.Draw(mask); dm.polygon([tuple(v) for v in to_px(q.exterior.coords)], fill=1)
            for h in q.interiors: dm.polygon([tuple(v) for v in to_px(h.coords)], fill=0)
            im.paste(value, mask=mask)
    return im


def sample(G, P, order=1):
    """1m 그림에서 로컬 좌표의 값을 읽는다(화소 가운데 기준)."""
    q = to_px(P) - .5; return ni.map_coordinates(G, [q[:, 1], q[:, 0]], order=order, mode="nearest")


def dense(line, step):
    """선을 step m마다 나눈 점."""
    n = max(1, int(np.ceil(line.length / step))); return np.array([line.interpolate(i / n, normalized=True).coords[0] for i in range(n)])


def edge_points(g, step):
    out = []
    for q in (g.geoms if isinstance(g, MultiPolygon) else [g]):
        if isinstance(q, Polygon) and not q.is_empty:
            for r in [q.exterior, *q.interiors]: out.append(dense(LineString(r.coords), step))
    return np.concatenate(out) if out else np.zeros((0, 2))


def lower(H):
    """노면을 갓돌의 높이만큼 낮춘 1m 그림."""
    H = H.copy(); g = street.sunk(); x0, y0, x1, y1 = street.ZONE.bounds; c0, c1, r0, r1 = int(x0 - WEST), int(x1 - WEST), int(NORTH - y1), int(NORTH - y0); yy, xx = np.mgrid[r0:r1, c0:c1]; P = np.column_stack([xx.ravel() + WEST + .5, NORTH - yy.ravel() - .5])
    shapely.prepare(g); q = shapely.points(P); on = shapely.contains(g, q); near = ~on & shapely.dwithin(q, g, 1.6); z = np.zeros(len(P)); z[on] = street.offsets(P[on], True); z[near] = street.offsets(P[near], False); H[r0:r1, c0:c1] -= z.reshape(yy.shape).astype("f4"); return H


def seams(tri, names, P):
    """재질이 갈리는 삼각망의 변. 반환: 변의 두 점(번호), 그 양쪽의 재질."""
    e = np.concatenate([tri[:, [0, 1]], tri[:, [1, 2]], tri[:, [2, 0]]]); who = np.tile(np.arange(len(tri)), 3); k = e.min(1) * len(P) + e.max(1); o = np.argsort(k, kind="stable"); same = np.nonzero(k[o][1:] == k[o][:-1])[0]; a, b = who[o[same]], who[o[same + 1]]; m = names[a] != names[b]
    return e[o[same[m]]], names[a[m]], names[b[m]]


def ribbon(line, z, prof, side):
    """줄(점들)을 따라 단면 prof(밖으로 나간 거리, 높이)를 훑은 띠. z = 점마다의 기준 높이 둘(노면, 포장). 단면의 면마다 점을 따로 두어 모서리가 또렷하다. 반환: 점, 법선, uv, 면."""
    c = np.asarray(line, float); ring = len(c) > 3 and np.hypot(*(c[0] - c[-1])) < .01; d = np.diff(c, axis=0); d /= np.maximum(np.hypot(*d.T), 1e-9)[:, None]; before, after = np.vstack([d[-1:] if ring else d[:1], d]), np.vstack([d, d[:1] if ring else d[-1:]]); t = before + after; t /= np.maximum(np.hypot(*t.T), 1e-6)[:, None]
    n = np.column_stack([-t[:, 1], t[:, 0]]) * side; n = n / np.maximum((n * np.column_stack([-after[:, 1], after[:, 0]]) * side).sum(1), .6)[:, None]; s = np.r_[0, np.cumsum(np.hypot(*np.diff(c, axis=0).T))]; pos, nrm, uv, idx = [], [], [], []; v = 0.; base = 0; m = len(c)
    for (o0, k0, h0), (o1, k1, h1) in zip(prof, prof[1:]):
        a, b = (np.column_stack([c + n * o, z[k] + h]) for o, k, h in ((o0, k0, h0), (o1, k1, h1))); w = math.hypot(o1 - o0, float(np.median(z[k1] - z[k0])) + h1 - h0); u = n / np.maximum(np.hypot(*n.T), 1e-9)[:, None]; rise, run = float(np.median(z[k1] - z[k0])) + h1 - h0, o1 - o0; q = np.column_stack([-u * rise, np.full(m, run)]); q /= np.linalg.norm(q, axis=1)[:, None]
        pos += [a, b]; nrm += [q, q]; uv += [np.column_stack([s, np.full(m, v)]), np.column_stack([s, np.full(m, v + w)])]; v += w; i = np.arange(m - 1) + base; f = np.column_stack([i, i + 1, i + m + 1, i, i + m + 1, i + m]); idx.append(f.reshape(-1, 3)); base += 2 * m
    P, N, F = np.concatenate(pos), np.concatenate(nrm), np.concatenate(idx); f = np.cross(P[F[:, 1]] - P[F[:, 0]], P[F[:, 2]] - P[F[:, 0]]); back = (f * N[F].sum(1)).sum(1) < 0; F[back] = F[back][:, ::-1]      # 뒤집힌 면은 그려지지 않아 돌 자리로 바다가 비친다
    return P, N, np.concatenate(uv), F


def slab(P, along, origin):
    """콘크리트 판의 줄눈이 안벽에 나란하도록 uv를 돌린다."""
    d = P - np.asarray(origin); return np.column_stack([d @ along, d @ [along[1], -along[0]]])


def thin(c, keys, far=9., tol=.008):
    """꺾이지도, 높이(keys)가 휘지도 않는 점을 솎는다. 솎은 점이 이은 줄에서 tol(m) 넘게 벗어나지 않는다."""
    Q = np.column_stack([c, keys]); keep = [0]; i = 2
    while i < len(c):
        a, b, m = Q[keep[-1]], Q[i], Q[keep[-1] + 1:i]; L = math.hypot(*(b - a)[:2]); t = np.clip(((m - a)[:, :2] @ (b - a)[:2]) / max(L * L, 1e-9), 0, 1)
        if L > far or np.linalg.norm(m - (a + t[:, None] * (b - a)), axis=1).max() > tol: keep.append(i - 1)
        i += 1
    return keep + [len(c) - 1]


def kerbs(H, land):
    """갓돌: 노면의 가장자리를 두르는 폭 15cm의 돌. 앞 모서리를 깎았고(깎은 면이 포장의 끝보다 앞에 있어야 포장이 돌 위로 비어져 나오지 않는다), 낮춘 자리에서는 노면 위로 2cm만 나온다."""
    out = []; low = street.sunk(); shapely.prepare(land); foot = street.drive().difference(low)
    for g in shapely.get_parts(low):
        for R in (g.exterior, *g.interiors):
            c = np.array(shapely.segmentize(R, .5).coords); side = -1 if R.is_ccw == (R is g.exterior) else 1; d = np.gradient(c, axis=0); d /= np.maximum(np.hypot(*d.T), 1e-6)[:, None]; n = np.column_stack([-d[:, 1], d[:, 0]]) * side
            if low.contains(Point(*(c[1] + n[1] * .05))): n = -n; side = -side
            away = c + n * .4; ok = shapely.contains_xy(land, away[:, 0], away[:, 1]) & (street.fade(c) > .3) & ~shapely.contains_xy(foot, away[:, 0], away[:, 1]); lab, k = ni.label(ok)
            for j in range(1, k + 1):
                q = c[lab == j]
                if len(q) < 3: continue
                z0 = sample(H, q); down = street.fade(q) * street.SINK; back = street.offsets(q, False); keep = thin(q, np.column_stack([back, z0])); q, z0, down, back = q[keep], z0[keep], down[keep], back[keep]
                out.append(ribbon(q, (z0 - down, z0 - back), ((-.036, 0, -.05), (-.036, 1, -.014), (-.012, 1, .012), (street.KERB - .036, 1, -.006)), side))
    return out


def rocky(H, soil):
    """흙 비탈 가운데 STEEP보다 가파른 곳의 다각형. 화소의 줄을 네모로 바꿔 합친 뒤 모서리를 둥글린다."""
    G = ni.gaussian_filter(H, 2.); gy, gx = np.gradient(G); return rounded(ni.binary_opening((np.hypot(gx, gy) > STEEP) & soil, iterations=2), 3)


def rounded(m, r):
    """화소의 덩어리를 모서리가 둥근 다각형으로."""
    e = np.diff(np.pad(m, ((0, 0), (1, 1))).astype("i1"), axis=1); y, a = np.nonzero(e == 1); b = np.nonzero(e == -1)[1]
    g = shapely.unary_union(shapely.box(WEST + a, NORTH - y - 1, WEST + b, NORTH - y)); g = g.buffer(r).buffer(-2 * r).buffer(r).simplify(.6)
    return shapely.unary_union([p for p in shapely.get_parts(g) if p.area > 60])


if __name__ == "__main__":
    C = J("coast.json"); land = shapely.unary_union([poly(p["ext"], p["holes"]) for p in C["land"]] + [poly(q["ext"], q["holes"]) for s in C["structures"] for q in s["polys"]]).intersection(box(WEST, SOUTH, EAST, NORTH))
    built = shapely.unary_union([poly(q["ext"], q["holes"]) for s in C["structures"] for q in s["polys"]])
    B = [b for b in J("buildings.json")["buildings"]]; LU = landuse(); WILD = Polygon(COVER["wild"]["outline"]); RD = J("roads.json")["roads"]
    # 해안선 자료가 낡아 새 매립지(동삼동 하리지구)의 건물이 바다 위에 선다. 건물과 도로의 둘레는 땅으로 친다
    extra = shapely.unary_union([poly(b["outline"], b["holes"]).buffer(14) for b in B] + [LineString([p[:2] for p in pts]).buffer(8) for r in RD if not r["bridge"] for pts in r["pts"]]).buffer(-6)
    land = shapely.unary_union([land, extra]).intersection(box(WEST, SOUTH, EAST, NORTH))
    # ---------- 높이: 늘린 지형을 고르게 하고, 매립지는 바닥을 받치고, 세밀 구간의 건물 터는 평평하게
    T = ni.gaussian_filter(np.load(BUSAN / "data/processed/terrain.npy").astype("f4"), 1.2); c = (np.arange(PX) + .5)
    H = ni.map_coordinates(T, np.meshgrid((9000 - (NORTH - c)) / 10, (WEST + c + 9000) / 10, indexing="ij"), order=1, mode="nearest").astype("f4"); H = np.maximum(H, QUAY)
    FAC = json.loads((ROOT / "campus/inventory.json").read_text())["facilities"]; STYLE = {i: f.get("style") for f in FAC for i in (f["osm"] or [])}
    LIFTED = {i: f["raise"] for f in FAC if f.get("raise") for i in f["osm"]}      # 1층이 앞길보다 높은 건물(넓은 계단을 올라 들어간다). 30m 지형에는 이런 단이 없다
    pads = {}; ids = Image.new("I", (PX, PX), 0); zs = [0.]
    for b in B:
        g = poly(b["outline"], b["holes"]); x0, y0, x1, y1 = g.bounds; q = to_px([(x0, y1), (x1, y0)]); r0, r1, c0, c1 = max(0, int(q[0, 1]) - 1), min(PX, int(q[1, 1]) + 2), max(0, int(q[0, 0]) - 1), min(PX, int(q[1, 0]) + 2)
        if r1 <= r0 or c1 <= c0: continue
        yy, xx = np.mgrid[r0:r1, c0:c1]; m = shapely.contains_xy(g, WEST + xx + .5, NORTH - yy - .5)
        # 터의 높이는 외곽선 안의 지형 가운뎃값. 세밀 구간의 건물만 그 높이로 땅을 깎는다(밖의 집은 벽을 땅속까지 내려 비탈을 덮는다)
        z = float(np.median(H[r0:r1, c0:c1][m])) if m.any() else float(H[min(PX - 1, (r0 + r1) // 2), min(PX - 1, (c0 + c1) // 2)]); z += LIFTED.get(b["id"], 0.); pads[b["id"]] = round(z, 2)
        if DETAIL.contains(g.centroid): zs.append(z); front = apron(b["outline"], STYLE.get(b["id"])); raster([(g if front is None else g.union(front)).buffer(2.5)], len(zs) - 1, ids, "i4")
    ids = np.asarray(ids); dist, near = ni.distance_transform_edt(ids == 0, return_indices=True); zpad = np.asarray(zs, "f4")[ids[near[0], near[1]]]; w = np.clip(1 - dist / 9, 0, 1); w = w * w * (3 - 2 * w); H = H * (1 - w) + zpad * w
    # 계단이 놓이는 비탈은 조금 낮춘다. 삼각망이 성겨 비탈이 디딤판 위로 비어져 나온다
    for b in B:
        if b["id"] in LIFTED and (g := apron(b["outline"], STYLE.get(b["id"]), steps=True)) is not None: H = H - .35 * (np.asarray(raster([g], 1)) > 0)
    # 모래사장: 그린 범위가 물가까지 닿지 않는 곳이 많아 20m 안의 해안까지 잇고, 물속으로 완만하게 내린다(1m에 12cm). 30m 자료로는 물가에 2m 높이의 턱이 선다.
    # 모래 뒤의 비탈은 BANK보다 가파르지 않게 깎는다. 정한 너비 안에서 원래 높이로 되돌리면 비탈이 가팔라져 없던 바위가 드러난다
    beaches = [poly(a["outline"], a["holes"]) for a in LU if a["kind"] in ("beach", "pebble")]; shoreline = land.boundary; sand = shapely.unary_union([g.union(g.buffer(20).intersection(shoreline.intersection(g.buffer(20)).buffer(22)).intersection(g.buffer(20).buffer(-6).buffer(6))) for g in beaches]).intersection(land).difference(built) if beaches else Polygon()
    if not sand.is_empty:
        on = np.asarray(raster([sand], 1)) > 0; low = np.minimum(H, .12 * ni.distance_transform_edt(np.asarray(raster([land], 1)) > 0) - .5); away, at = ni.distance_transform_edt(~on, return_indices=True); H = np.where(ids == 0, np.minimum(H, np.where(on, low, low[at[0], at[1]] + BANK * away)), H)
    # 실습선이 닿는 안벽을 따라 바닥을 현문 사다리의 아래 끝(build_ships.py의 QUAY_Y) 높이로 고른다. 30m 지형으로는 사다리가 반 뼘에서 반 m까지 뜬다. 길과 건물 터로 가며 원래 높이로 잇는다
    apron_ = np.asarray(raster([street.quay()], 1)) > 0; line = np.asarray(raster([LineString([(E0 - 431.4, N0 - 251.3), (E0 - 263.9, N0 + 36.5)]).buffer(.8)], 1)) > 0; k = street.smooth(1 - (ni.distance_transform_edt(~line) - 7) / 5) * street.smooth(ni.distance_transform_edt(apron_ | line) / 4) * street.smooth(ni.distance_transform_edt(ids == 0) / 6); H = (H * (1 - k) + 2.6 * k).astype("f4")
    # 해안 길은 길을 따라 완만하게 고른다(lib/shoreway.py). 건물 터는 건드리지 않는다
    c0, c1, r0, r1 = (int(v) for v in (E0 - 400 - WEST, E0 + 30 - WEST, NORTH - N0 + 300, NORTH - N0 + 520)); yy, xx = np.mgrid[r0:r1, c0:c1]; q = np.column_stack([xx.ravel() + WEST + .5, NORTH - yy.ravel() - .5]); z, k = shoreway.level(q, lambda p: sample(H, p)); k = k.reshape(yy.shape) * street.smooth(ni.distance_transform_edt(ids == 0)[r0:r1, c0:c1] / 4); H[r0:r1, c0:c1] = H[r0:r1, c0:c1] * (1 - k) + z.reshape(yy.shape) * k
    # 물가를 따라 평평한 길: 30m 지형으로는 산비탈이 바다까지 기울어 길이 옆으로 쏠린다. 줄의 점마다 높이를 적어 두고(cover.json의 levels) 그 폭만큼 고른 뒤 둘레와 잇는다
    for q in COVER["levels"]:
        g = LineString(q["line"]); w, b = q["width"] / 2, q["blend"]; x0, y0, x1, y1 = g.buffer(w + b).bounds; yy, xx = np.mgrid[int(NORTH - y1):int(NORTH - y0) + 1, int(x0 - WEST):int(x1 - WEST) + 1]; p = shapely.points(WEST + xx + .5, NORTH - yy - .5); s = np.r_[0, np.cumsum(np.hypot(*np.diff(np.array(q["line"]), axis=0).T))]; k = street.smooth(1 - (shapely.distance(p, g) - w) / b); H[yy, xx] = H[yy, xx] * (1 - k) + np.interp(shapely.line_locate_point(g, p), s, q["z"]) * k
    # 찻길과 주차장은 둘레의 포장보다 갓돌의 높이만큼 낮다(lib/street.py). H는 낮추기 전의 땅, HL은 낮춘 뒤의 땅이다
    HL = lower(H); np.save(ROOT / "work/height.npy", HL.astype("f4"))      # build_sights.py가 길의 표시를 땅에 얹을 때 읽는다
    gy, gx = np.gradient(H); slope = np.hypot(gx, gy)
    # ---------- 종류: 토지 이용 -> 도로 차례로 덮어 칠한다
    K = Image.new("L", (PX, PX), 0); order = dict(forest="forest", residential="urban", commercial="urban", industrial="urban", harbour="urban", park="lawn", grass="lawn", beach="sand", pitch="turf", plaza="paver", parking="asphalt", quay="quay", grove="lawn", field="lawn", bank="lawn", concrete="urban", dirt="dirt", footway="paver", yard="asphalt", court="asphalt")
    for kind in ("forest", "residential", "commercial", "industrial", "harbour", "park", "grass", "grove", "field", "bank", "beach", "pitch", "plaza", "quay", "yard", "parking", "court", "concrete", "dirt", "footway"):
        raster([poly(a["outline"], a["holes"]) for a in LU if a["kind"] == kind], CLASS.index(order[kind]), K)
    raster([sand], CLASS.index("sand"), K); raster([sand.intersection(shapely.unary_union([poly(a["outline"], a["holes"]) for a in LU if a["kind"] == "pebble"]).buffer(22))], CLASS.index("pebble"), K); raster([poly(a["outline"], a["holes"]) for a in LU if a["kind"] == "footway"], CLASS.index("paver"), K); raster([built.difference(WILD).difference(shapely.unary_union([poly(a["outline"]) for a in COVER["areas"] if a["kind"] == "grove"]))], CLASS.index("quay"), K); lines = {}
    for r in RD:
        for pts in r["pts"]: lines.setdefault((ROAD.get(r["kind"], "asphalt"), max(1.6, r["width"])), []).append(LineString([p[:2] for p in pts]))
    roads = {}
    for (m, wdt), L in sorted(lines.items(), key=lambda kv: kv[0][0], reverse=True):      # 보도 먼저, 차도가 그 위에
        g = shapely.unary_union([l.buffer(wdt / 2, cap_style="flat", join_style="round") for l in L]).intersection(land); roads[m] = g if m not in roads else roads[m].union(g); raster([g], CLASS.index(m), K)
    K = np.asarray(K).copy(); landmask = np.asarray(raster([land], 1)) > 0
    # 아무 표시가 없는 평평하고 낮은 땅은 포장된 마당이다(매립지와 건물 둘레). 가파르면 바위
    # 캠퍼스(해양대 시설의 둘레 60m)는 건물 둘레와 길가가 보도블록이고 나머지 마당은 잔디다. 통째로 콘크리트면 주차장처럼 보인다. 실제의 화단과 포장 경계는 아니다(추정)
    inv = json.loads((ROOT / "campus/inventory.json").read_text())["facilities"]; ids = {i for f in inv if f["zone"] in ("campus", "innovation") for i in (f["osm"] or [])}
    foot = shapely.unary_union([poly(b["outline"], b["holes"]) for b in B if b["id"] in ids]); campus = foot.buffer(60).intersection(land); drive = roads.get("asphalt", Polygon()); low = street.sunk().intersection(land); drive = drive.union(low).difference(precinct.isles()); roads["asphalt"] = drive
    paving = street.paving(foot, campus).difference(drive).difference(street.quay()).difference(shapely.unary_union([poly(a["outline"], a["holes"]) for a in LU if a["kind"] in ("yard", "concrete", "dirt", "grove")]))
    path = shapely.unary_union([poly(a["outline"], a["holes"]) for a in LU if a["kind"] == "footway"]).intersection(land)      # 해변 뒤의 옹벽 길. 보도처럼 다각형으로 가린다
    gate = causeway.strip(-12, 156, causeway.PLAZA, causeway.SEA + .4).union(causeway.strip(causeway.START, 156, causeway.EDGE - 3, causeway.EDGE)).intersection(land).difference(drive)      # 방파제길의 돌 포장 광장과 보도
    paving = shapely.unary_union([g for g in shapely.get_parts(shapely.union(paving, gate)) if g.geom_type == "Polygon"])      # 선 조각이 섞이면 도형 모음이 되어 경계(boundary)가 통째로 사라지고, 보도의 가장자리가 톱니가 된다
    on_paving = np.asarray(raster([paving], 1)) > 0; in_campus = np.asarray(raster([campus], 1)) > 0
    red = shapely.unary_union([poly(a["outline"]) for a in [*CLUSTER["areas"], *(a for a in COVER["areas"] if a.get("tone") == "red")] if a["kind"] == "plaza"])
    K[(K == 0) & on_paving] = CLASS.index("paver"); K[np.asarray(raster([low], 1)) > 0] = CLASS.index("asphalt")
    yard = (K == 0) & (slope < .12) & (H < 14) & landmask & ~(np.asarray(raster([WILD], 1)) > 0); K[yard] = CLASS.index("urban"); K[yard & in_campus] = CLASS.index("lawn")
    # 해안선 위의 점은 반 화소 차이로 바다 칸(0 = 흙)을 읽는다. 바다 칸에 가장 가까운 뭍의 종류를 채워 둔다. 안 그러면 안벽 군데군데가 자연 해안으로 읽혀 이가 빠진다
    KS = K[tuple(ni.distance_transform_edt(~landmask, return_distances=False, return_indices=True))]
    # ---------- 점과 삼각망
    inner = land.buffer(-1.2); pts = [edge_points(land, 2.)]
    for step, region in ((FINE, DETAIL), (COARSE, box(WEST, SOUTH, EAST, NORTH).difference(DETAIL))):
        xs = np.arange(WEST + step / 2, EAST, step); ys = np.arange(SOUTH + step / 2, NORTH, step); X, Y = np.meshgrid(xs, ys); P = np.column_stack([X.ravel(), Y.ravel()])
        pts.append(P[shapely.contains_xy(inner.intersection(region), P[:, 0], P[:, 1])])
    # 재질이 바뀌는 경계(찻길, 보도, 잔디밭, 운동장)는 점을 촘촘히 놓고, 그 곁의 격자점은 뺀다.
    # 그래야 경계의 선분이 삼각형의 변이 되어, 삼각형이 경계를 걸치지 않는다(걸치면 포장이 톱니처럼 보인다)
    # 맞닿은 두 면(찻길과 보도)의 경계는 한 선으로 합친 뒤에 점을 놓는다. 저마다 놓으면 몇 cm 어긋난 두 줄의 점이 서로 엇갈려 이어져 지그재그가 된다
    near = DETAIL.buffer(60); shore_, deck_ = shoreway.seaside().intersection(inner), shoreway.deck(); borders = [drive.intersection(near), shore_, street.quay().intersection(inner), roads.get("paver", Polygon()).difference(drive).intersection(near), paving]
    for a in LU:
        if a["kind"] in ("pitch", "parking", "court", "park", "grass", "plaza", "field", "bank", "concrete", "quay", "yard", "dirt", "footway"):
            g = poly(a["outline"], a["holes"]).intersection(inner)
            if not g.is_empty and DETAIL.intersects(g): borders.append(g)
    borders.append(sand.intersection(inner))
    # 바위가 드러난 비탈도 삼각형마다 기울기로 가리면 가장자리가 톱니가 된다. 기울기 그림에서 덩어리를 떠 둥글린 다각형을 경계로 쓴다. 작은 조각은 흙으로 둔다.
    # 안벽도 모래도 아닌 흙 물가는 물속까지 급히 떨어지는 갯바위다. 해안에서 3m쯤의 띠를 바위로 두른다
    SOIL = [CLASS.index(c) for c in ("natural", "forest", "lawn")]; shore = pts[0]; ks = sample(KS, shore, 0); shore = shore[((sample(slope, shore) > .22) | np.isin(ks, [CLASS.index("forest"), CLASS.index("natural")])) & np.isin(ks, SOIL)]; skirt = shapely.unary_union(shapely.buffer(shapely.points(shore), 3.2)).buffer(2).buffer(-2)
    crag = rocky(H, np.isin(K, SOIL) & landmask).difference(shapely.unary_union([poly(a["outline"], a["holes"]) for a in LU if a["kind"] == "forest"]).buffer(-7).intersection(WILD.buffer(200))).union(skirt).intersection(land).intersection(near).difference(shapely.unary_union([sand, drive, roads.get("paver", Polygon()), paving]).buffer(1.5)); borders.append(crag.intersection(inner))
    # 아무 표시가 없어 높이와 기울기로 가린 포장 마당도 화소의 계단을 둥글려 경계로 쓴다
    slabs = rounded(K == CLASS.index("urban"), 2.5).intersection(near); borders.append(slabs.intersection(inner)); lines = shapely.unary_union([shapely.unary_union([q for q in shapely.get_parts(g) if q.geom_type == "Polygon"]).boundary for g in borders if not g.is_empty]); shapely.prepare(lines)
    pts[1:] = [q[~shapely.dwithin(shapely.points(q), lines, 1.1)] for q in pts[1:]]
    pts.append(shapely.get_coordinates(shapely.segmentize(shapely.line_merge(lines), 1.5)))
    # 찻길의 가운데 줄. 노면이 가운데로 솟고, 갓돌까지의 거리가 가운데에서 꺾인다
    mid = shapely.unary_union([l for _, l in street.lines()]).intersection(low.buffer(-1.1)); pts.append(shapely.get_coordinates(shapely.segmentize(mid, 3.)))
    # 좁은 보도의 가운데 줄. 양 가장자리에만 점이 있으면 경계까지의 거리(uv1)가 폭 전체에서 0이 되어, 흙이 보도를 다 덮는다
    strip = shapely.unary_union([path, roads.get("paver", Polygon())]).buffer(-.8).boundary.union(low.buffer(1.2).boundary).intersection(shapely.unary_union([paving, path, roads.get("paver", Polygon())]).buffer(-.45)).intersection(street.ZONE); pts.append(shapely.get_coordinates(shapely.segmentize(strip, 1.6)))
    P = np.concatenate([p for p in pts if len(p)]); P = P[np.unique(np.round(P / .4).astype("i8"), axis=0, return_index=True)[1]]
    tri = Delaunay(P).simplices; cen = P[tri].mean(1); tri = tri[shapely.contains_xy(land, cen[:, 0], cen[:, 1])]
    e1, e2 = P[tri[:, 1]] - P[tri[:, 0]], P[tri[:, 2]] - P[tri[:, 0]]; a2 = e1[:, 0] * e2[:, 1] - e1[:, 1] * e2[:, 0]; tri = tri[np.abs(a2) > .02]; a2 = a2[np.abs(a2) > .02]; tri[a2 < 0] = tri[a2 < 0][:, ::-1]; cen = P[tri].mean(1)
    z = sample(H, P); V = np.column_stack([P, z])
    # 해안의 점: 안벽이면 그대로(벽을 따로 세운다), 자연 해안이면 물속까지 내린다
    on_edge = shapely.dwithin(shapely.points(P), land.boundary, .05); natural = on_edge & ((sample(slope, P) > .22) | np.isin(sample(KS, P, 0), [CLASS.index("forest"), CLASS.index("sand"), CLASS.index("pebble"), CLASS.index("natural")]))
    V[natural, 2] = -.7
    # ---------- 재질과 법선
    # 종류의 그림은 1m 화소라 경계에 걸친 삼각형이 옆 종류로 읽혀 가시처럼 튀어나온다. 경계 곁의 삼각형은 경계에서 1.4m 물러선 자리의 종류를 읽는다
    at = cen.copy(); part = shapely.get_parts(shapely.line_merge(lines)); i, d = shapely.STRtree(part).query_nearest(shapely.points(cen), max_distance=1.4, return_distance=True, all_matches=False); on = d > .02; i, d = i[:, on], d[on]
    foot_at = shapely.get_coordinates(shapely.line_interpolate_point(part[i[1]], shapely.line_locate_point(part[i[1]], shapely.points(cen[i[0]])))); at[i[0]] = foot_at + (cen[i[0]] - foot_at) / d[:, None] * 1.4
    # 길은 아래에서 다각형으로 정하므로 그림의 길 칸은 곁의 종류로 채워 읽는다. 안 그러면 갈림길 옆 잔디에 포장 조각이 흩어진다
    way = np.asarray(raster([*roads.values(), paving, path], 1)) > 0; KW = K[tuple(ni.distance_transform_edt(way | ~landmask, return_distances=False, return_indices=True))]
    k = sample(KW, at, 0).astype(int); names = np.array([MAT[CLASS[i]] for i in k]); n = np.cross(V[tri[:, 1]] - V[tri[:, 0]], V[tri[:, 2]] - V[tri[:, 0]]); n /= np.linalg.norm(n, axis=1)[:, None]
    # 터와 길의 높이가 다른 북쪽 비탈에서 건물 둘레의 보도가 벼랑에 깔리지 않게, 가파른 자리는 풀로 둔다.
    # 길과 보도는 그림(1m 화소)이 아니라 다각형으로 가린다. 폭 2m의 보도는 화소로는 군데군데 빠져, 삼각형마다 재질이 엇갈려 톱니가 된다
    walk = shapely.unary_union([roads.get("paver", Polygon()), paving, path]); names[shapely.contains_xy(walk, cen[:, 0], cen[:, 1])] = "paver"; names[(names == "paver") & (sample(slope, cen) > .25) & shapely.contains_xy(poly(COVER["gray"]["outline"]), cen[:, 0], cen[:, 1]) & ~shapely.contains_xy(drive.buffer(2.6), cen[:, 0], cen[:, 1])] = "lawn"; names[shapely.contains_xy(drive, cen[:, 0], cen[:, 1])] = "asphalt"
    loose = np.isin(names, ["concrete_ground", "lawn", "soil"]) & shapely.contains_xy(near, cen[:, 0], cen[:, 1]); on = shapely.contains_xy(slabs, cen[:, 0], cen[:, 1]); green = np.where(shapely.contains_xy(campus, cen[:, 0], cen[:, 1]), "lawn", "soil"); names = np.where(loose & on & (sample(slope, cen) < .2), "concrete_ground", np.where(loose & ~on & (names == "concrete_ground"), green, names))
    names[shapely.contains_xy(shapely.unary_union([q for _, q in street.pits()]), cen[:, 0], cen[:, 1])] = "forest_floor"      # 풀이 돋지 않는 흙
    names[shapely.contains_xy(shore_, cen[:, 0], cen[:, 1])] = "concrete_ground"; names[shapely.contains_xy(deck_, cen[:, 0], cen[:, 1])] = "concrete_slab"
    names[shapely.contains_xy(precinct.isles(), cen[:, 0], cen[:, 1])] = "lawn"
    bare = np.isin(names, ["soil", "forest_floor", "lawn"]); inside = shapely.contains_xy(near, cen[:, 0], cen[:, 1]); names[bare & np.where(inside, shapely.contains_xy(crag, cen[:, 0], cen[:, 1]), n[:, 2] < .78)] = "rock"
    names[(names == "concrete_ground") & shapely.dwithin(shapely.points(cen), next(l for r, l in street.lines() if r["id"] == "w761589240"), 60) & (cen[:, 0] < 925) & shapely.contains_xy(street.ZONE, cen[:, 0], cen[:, 1])] = "concrete_slab"      # 진입 방파제의 바닥도 줄눈이 있는 판이다
    # 노면은 둘레와 점을 나누지 않는다. 같은 자리에 높이가 다른 점을 하나씩 둔다. 그 사이의 턱은 갓돌이 덮는다
    seam, na, nb_ = seams(tri, names, P); inlow = shapely.contains_xy(low, cen[:, 0], cen[:, 1]); near_low = shapely.dwithin(shapely.points(P), low, 1.6) & ~on_edge; up = V.copy(); up[near_low, 2] -= street.offsets(P[near_low], False); down = V.copy(); use = np.unique(tri[inlow]); use = use[~on_edge[use]]; down[use, 2] -= street.offsets(P[use], True)
    V = np.vstack([up, down]); tri = np.where(inlow[:, None], tri + len(P), tri); n = np.cross(V[tri[:, 1]] - V[tri[:, 0]], V[tri[:, 2]] - V[tri[:, 0]]); n /= np.linalg.norm(n, axis=1)[:, None]
    # 경계를 섞을 짝: 부드러운 땅끼리는 서로 번지고, 포장에는 흙이 기어오른다. 찻길은 갓돌이 가른다
    SOFT = ("lawn", "soil", "forest_floor", "sand", "pebble", "rock"); HARD = ("paver", "concrete_ground", "concrete_slab"); local = shapely.dwithin(shapely.points(P[seam].mean(1)), street.ZONE, 5) & np.isin(nb_, SOFT + HARD) & np.isin(na, SOFT + HARD) & ~(np.isin(na, HARD) & np.isin(nb_, HARD)); seam, na, nb_ = seam[local], na[local], nb_[local]
    S = shapely.linestrings(P[seam]); T = shapely.STRtree(S); second = np.full(len(tri), "void", "U20"); i, _ = T.query_nearest(shapely.points(cen), max_distance=4., return_distance=True, all_matches=False); other = np.where(na[i[1]] == names[i[0]], nb_[i[1]], np.where(nb_[i[1]] == names[i[0]], na[i[1]], "void")); other[np.isin(names[i[0]], SOFT) & np.isin(other, HARD)] = "void"; second[i[0]] = other
    edge = np.full(len(V), 2.); q2 = np.vstack([P, P]); i, dd = T.query_nearest(shapely.points(q2), max_distance=2., return_distance=True, all_matches=False); edge[i[0]] = dd      # 재질의 경계까지의 거리(m)
    kerb = np.full(len(V), 4.); m = shapely.dwithin(shapely.points(q2), low, 4.); kerb[m] = np.minimum(4, shapely.distance(shapely.points(q2[m]), low.boundary))      # 갓돌까지의 거리(m)
    kind = np.zeros(len(tri), int)      # 잔디의 갈래: 0 깎은 잔디, 1 누런 풀밭, 2 소나무 밑. 보도의 갈래: 1 중앙로의 네모 블록, 2 로터리 둘레의 마름모 블록, 3 해사대학관과 북쪽 길의 잿빛 네모 블록, 4 해양과학기술관 앞의 밝은 화강석 판
    for j, w in ((1, "field"), (2, "grove")): kind[(names == "lawn") & shapely.contains_xy(shapely.unary_union([poly(a["outline"], a["holes"]) for a in LU if a["kind"] == w]), cen[:, 0], cen[:, 1])] = j
    walkway = shapely.contains_xy(drive.buffer(2.6).union(paving.difference(foot.buffer(3.5))), cen[:, 0], cen[:, 1]) & (names == "paver"); kind[walkway & (np.hypot(*(cen - ISLAND).T) < 75) & ~shapely.contains_xy(precinct.grey(), cen[:, 0], cen[:, 1])] = 2; kind[walkway & shapely.dwithin(shapely.points(cen), next(l for r, l in street.lines() if r["id"] == BOULEVARD and l.length > 100), 12)] = 1
    gray = shapely.contains_xy(shapely.unary_union([poly(q) for q in (COVER["gray"]["outline"], *COVER["gray"].get("more", []))]), cen[:, 0], cen[:, 1]) & (names == "paver"); kind[gray] = 3; kind[(names == "paver") & shapely.contains_xy(shapely.unary_union([poly(a["outline"]) for a in COVER["areas"] if a["kind"] == "plaza"]), cen[:, 0], cen[:, 1])] = 4
    vn = np.zeros_like(V); [np.add.at(vn, tri[:, i], n) for i in range(3)]; vn /= np.maximum(np.linalg.norm(vn, axis=1)[:, None], 1e-9)
    W = Writer(kind="campus", id="GROUND", name="지면", origin=[0, 0, 0], materials=MATS, lights=[], lightmap=None); pos, nrm, uv, col, mat, idx = [], [], [], [], [], []; base = 0      # mat의 넷째 값이 1이면 uv를 적지 않는다. 셰이더가 자리(동, 북)에서 읽는다(파일이 0.6MB 준다)
    uv1 = []; berth = np.array([[-431.4, -251.3], [-263.9, 36.5]]); berth = berth[1] - berth[0]; berth /= np.hypot(*berth); way = street.lines(); cause = next(l for r, l in way if r["id"] == "w761589240"); cause = np.subtract(cause.coords[-1], cause.coords[0]); cause /= np.hypot(*cause)
    for name, more, sort in sorted(set(zip(names.tolist(), second.tolist(), kind.tolist()))):
        t = tri[(names == name) & (second == more) & (kind == sort)]; used, inv = np.unique(t, return_inverse=True); v = V[used]
        pos.append(np.column_stack([v[:, 0] - E0, v[:, 2], -(v[:, 1] - N0)])); nrm.append(np.column_stack([vn[used, 0], vn[used, 2], -vn[used, 1]])); uv.append(np.zeros((len(v), 2)) if name != "concrete_slab" else np.where(shapely.dwithin(shapely.points(v[:, :2]), deck_, .1)[:, None], np.where(((v[:, :2] - shoreway.O) @ (shoreway.UW - shoreway.US) > 0)[:, None], slab(v[:, :2], shoreway.UW, shoreway.O), slab(v[:, :2], shoreway.US, shoreway.O)), np.where(shapely.dwithin(shapely.points(v[:, :2]), street.quay(), .1)[:, None], slab(v[:, :2], berth, (920.6, -4551.3)), slab(v[:, :2], cause, (915., -4650.))))); idx.append(inv.reshape(-1, 3) + base); base += len(used)
        shade = np.ones((len(used), 3))
        if name == "paver" and not sort: shade[shapely.contains_xy(drive.buffer(2.6).intersection(campus).difference(precinct.grey()), v[:, 0], v[:, 1])] *= (1.35, .68, .5)      # 캠퍼스의 길가 보도는 붉은 벽돌 블록이다(campus/refs/facades.md)
        if name == "paver": shade[shapely.contains_xy(red, v[:, 0], v[:, 1])] *= (1.3, .72, .55)      # 터미널과 연수원의 살구색, 붉은 포장
        if name == "asphalt": shade[~shapely.contains_xy(causeway.strip(causeway.START - 90, 176, -12, 14), v[:, 0], v[:, 1])] *= .63      # 재질의 색은 오래 닳아 밝은 방파제길의 것이다. 정점의 색은 1을 넘지 못해 다른 길을 어둡게 한다
        if name == "rock": shade[shapely.contains_xy(near, v[:, 0], v[:, 1])] *= (.86, .74, .62)      # 섬의 갯바위와 절벽은 밝은 회색이 아니라 갈색이 돈다
        if name == "lawn":      # 늦가을이라 잔디 자체가 누렇다(재질의 색). 안마당은 더 마른 풀밭이고 소나무 밑은 솔잎이 덮여 갈색이다
            for lu, c in (("bank", (.46, 1., .5)), ("field", (1., .92, .78)), ("grove", (.84, .76, .7))): shade[shapely.contains_xy(shapely.unary_union([poly(a["outline"], a["holes"]) for a in LU if a["kind"] == lu]).buffer(.3), v[:, 0], v[:, 1])] *= c
        col.append(np.column_stack([qcol(shade), np.zeros(len(used))])); mat.append(np.tile([MATS.index(name), MATS.index(more), sort, int(name != "concrete_slab")], (len(used), 1)))
        uv1.append(np.column_stack([np.round((edge[used] if more != "void" else np.full(len(used), 2.)) * 64) * 256, np.round(kerb[used] * 32) * 256]))      # 1/64m과 1/32m로 자르고 256을 곱해 아래 바이트를 0으로 둔다(파일이 준다)
    # ---------- 갓돌과 경계석. 땅의 재질이 그린다(돌의 이음매를 uv의 u에서 긋는다)
    stones = [(r, 1) for r in kerbs(H, land)]; grass = (na == "paver") & np.isin(nb_, GREEN) | (nb_ == "paver") & np.isin(na, GREEN); built_ = shapely.unary_union([poly(b["outline"]) for b in B])
    zz = np.full(len(P), 0.); zz[:] = up[:, 2]; at = {tuple(np.round(p, 3)): z_ for p, z_ in zip(P[np.unique(seam[grass])], zz[np.unique(seam[grass])])}; walk_ = shapely.unary_union(shapely.polygons(P[(tri % len(P))[(names == "paver") & shapely.dwithin(shapely.points(cen), street.ZONE, 2)]])); shapely.prepare(walk_)
    for l in shapely.get_parts(shapely.line_merge(shapely.multilinestrings(S[grass]))):
        c = np.array(l.coords)
        if l.length < 2: continue
        zl = np.array([at[tuple(np.round(p, 3))] for p in c]); keep = thin(c, zl, tol=.015); a_, b_ = c[0], c[1]; t_ = (b_ - a_) / np.hypot(*(b_ - a_)); side = 1 if not shapely.contains_xy(walk_, *((a_ + b_) / 2 + np.array([-t_[1], t_[0]]) * .15)) else -1; stones.append((ribbon(c[keep], (zl[keep], zl[keep]), ((0, 0, -.02), (.006, 0, .03), (street.EDGING, 0, .028), (street.EDGING + .01, 0, -.04)), side), 2))
    for (p_, n_, u_, f_), sort in stones:
        pos.append(np.column_stack([p_[:, 0] - E0, p_[:, 2], -(p_[:, 1] - N0)])); nrm.append(np.column_stack([n_[:, 0], n_[:, 2], -n_[:, 1]])); uv.append(u_); idx.append(f_ + base); base += len(p_); col.append(np.column_stack([np.full((len(p_), 3), 255), np.zeros(len(p_))])); mat.append(np.tile([MATS.index("curb"), 0, sort, 0], (len(p_), 1))); uv1.append(np.tile([2. * 64 * 256, 4 * 32 * 256], (len(p_), 1)))
    print("갓돌과 경계석", len(stones), "줄, 삼각형", sum(len(r[3]) for r, _ in stones))
    # ---------- 안벽: 평평하고 낮은 해안의 가장자리를 물속까지 세운다
    wp, wn, wu, wi = [], [], [], []; nb = 0
    for q in (land.geoms if isinstance(land, MultiPolygon) else [land]):
        for ring in [q.exterior, *q.interiors]:
            c2 = np.asarray(ring.coords); zz = sample(H, c2); steep = (sample(slope, c2) > .22) | np.isin(sample(KS, c2, 0), [CLASS.index("forest"), CLASS.index("sand"), CLASS.index("pebble"), CLASS.index("natural")]); s = 0.
            for i in range(len(c2) - 1):
                a, b = c2[i], c2[i + 1]; L = float(np.hypot(*(b - a)))
                if L < .05 or steep[i] or steep[i + 1] or min(a[0], b[0]) < WEST + 1 or max(a[0], b[0]) > EAST - 1 or min(a[1], b[1]) < SOUTH + 1 or max(a[1], b[1]) > NORTH - 1: s += L; continue
                d = (b - a) / L; out = np.array([d[1], -d[0], 0.]) * (1 if ring.is_ccw else -1)
                wp += [(a[0], a[1], -4.), (b[0], b[1], -4.), (b[0], b[1], zz[i + 1]), (a[0], a[1], zz[i])]; wn += [out] * 4; wu += [(s, -4.), (s + L, -4.), (s + L, zz[i + 1]), (s, zz[i])]; wi += [(nb, nb + 1, nb + 2), (nb, nb + 2, nb + 3)]; nb += 4; s += L
    if wp:
        wp, wn = np.array(wp), np.array(wn); f = np.cross(wp[1::4] - wp[0::4], wp[3::4] - wp[0::4]); flip = (f * wn[0::4]).sum(1) < 0; wi = np.array(wi).reshape(-1, 2, 3); wi[flip] = wi[flip][:, :, ::-1]
        pos.append(np.column_stack([wp[:, 0] - E0, wp[:, 2], -(wp[:, 1] - N0)])); nrm.append(np.column_stack([wn[:, 0], wn[:, 2], -wn[:, 1]])); uv.append(np.array(wu)); idx.append(wi.reshape(-1, 3) + base)
        col.append(np.column_stack([qcol(np.full((len(wp), 3), .82)), np.full(len(wp), 150)])); mat.append(np.tile([MATS.index("concrete_smooth"), 0, 0, 0], (len(wp), 1)))
    # ---------- 테트라포드가 앉는 비탈: 물가의 벽에서 바다로 내려간다. 자리와 폭은 위성 사진에서 읽었다(campus/cover.json). 놓는 것은 build_props.py가 한다
    crest = []; nb = 0; wp, wn, wu, wi = [], [], [], []
    for q in COVER["armour"]:
        band = LineString(q["guide"]).buffer(26, cap_style="flat"); edge = shapely.line_merge(shapely.unary_union([g for g in shapely.get_parts(land.boundary.intersection(band)) if g.geom_type == "LineString"]))
        # 안내선과 40도 넘게 틀어진 구간(물양장의 모서리)은 잘라 낸다. 모서리를 돌면 줄이 벽에서 떨어진다
        way = LineString(q["guide"]); lines2 = []
        for l in shapely.get_parts(edge):
            if l.length < 25: continue
            n = max(3, int(l.length / 2)); c2 = np.array([l.interpolate(i / n, normalized=True).coords[0] for i in range(n + 1)]); d = np.gradient(ni.gaussian_filter1d(c2, 2, axis=0, mode="nearest"), axis=0); s = [way.project(Point(p)) for p in c2]; g = np.array([np.subtract(way.interpolate(min(way.length, v + 2)).coords[0], way.interpolate(max(0, v - 2)).coords[0]) for v in s]); ok = np.abs((d * g).sum(1)) / (np.hypot(*d.T) * np.hypot(*g.T) + 1e-9) > .77
            lab, k = ni.label(ok); lines2 += [LineString(c2[lab == i + 1]) for i in range(k) if (lab == i + 1).sum() > 10]
        for l in lines2:
            n = max(3, int(l.length / 2)); C2 = np.array([l.interpolate(i / n, normalized=True).coords[0] for i in range(n + 1)]); d = np.gradient(ni.gaussian_filter1d(C2, 3, axis=0, mode="nearest"), axis=0); d /= np.hypot(*d.T)[:, None]; out = np.column_stack([d[:, 1], -d[:, 0]])
            if land.contains(Point(C2[n // 2] + out[n // 2] * 2.5)): out = -out
            top = np.clip(ni.gaussian_filter1d(sample(H, C2 - out * 1.5), 3, mode="nearest"), 1.8, 4.5); crest.append(np.column_stack([C2, top, out, np.full(n + 1, q["width"])])); low = C2 + out * q["width"]; s = np.linspace(0, l.length, n + 1)
            for i in range(n):
                f = [(*C2[i], top[i] - .35), (*C2[i + 1], top[i + 1] - .35), (*low[i + 1], -2.2), (*low[i], -2.2)]; m = np.cross(np.subtract(f[1], f[0]), np.subtract(f[3], f[0])); m = m / np.linalg.norm(m); up = m[2] > 0
                wp += f; wn += [m if up else -m] * 4; wu += [(s[i], 0), (s[i + 1], 0), (s[i + 1], q["width"]), (s[i], q["width"])]; wi += [(nb, nb + 1, nb + 2), (nb, nb + 2, nb + 3)] if up else [(nb, nb + 2, nb + 1), (nb, nb + 3, nb + 2)]; nb += 4
    np.savez(ROOT / "work/armour.npz", *crest); np.save(ROOT / "work/crags.npy", shore[shapely.contains_xy(box(900, -4830, 2000, -3850).intersection(land.boundary.buffer(.5)), shore[:, 0], shore[:, 1])]); base = int(sum(len(p) for p in pos)); wp, wn = np.array(wp), np.array(wn); print("테트라포드의 비탈", [round(2 * len(c)) for c in crest], "m")
    pos.append(np.column_stack([wp[:, 0] - E0, wp[:, 2], -(wp[:, 1] - N0)])); nrm.append(np.column_stack([wn[:, 0], wn[:, 2], -wn[:, 1]])); uv.append(np.array(wu)); idx.append(np.array(wi) + base); col.append(np.column_stack([qcol(np.full((len(wp), 3), .55)), np.zeros(len(wp))])); mat.append(np.tile([MATS.index("rock"), 0, 0, 0], (len(wp), 1)))
    pos, nrm = np.concatenate(pos), np.concatenate(nrm)
    pos = np.column_stack([snap(pos[:, 0], 1 / 64), snap(pos[:, 1], 1 / 128), snap(pos[:, 2], 1 / 64)])      # 1.6cm. 이어진 면은 같은 점을 나눠 써 틈이 나지 않는다
    W.add("s_pos", pos.astype("<f4")).add("s_nrm", np.column_stack([np.clip(np.round(nrm * 127), -127, 127), np.zeros(len(nrm))]).astype("i1")).add("s_uv", snap(np.concatenate(uv), 1 / 64).astype("<f4")).add("s_uv1", np.concatenate([*uv1, np.zeros((len(pos) - sum(map(len, uv1)), 2))]).astype("<u2"))
    W.add("s_col", np.concatenate(col).astype("u1")).add("s_mat", np.concatenate(mat).astype("u1")).add("s_idx", np.concatenate(idx).reshape(-1).astype("<u4"), "index"); W.meta["counts"] = dict(solid=int(sum(len(i) for i in idx))); W.save(RAW / "campus/ground.raw")
    # ---------- 걷기와 그늘이 읽는 높이 그림(2m 칸)과 육지 표시
    N2 = PX // 2; h2 = HL.reshape(N2, 2, N2, 2).mean((1, 3)); l2 = landmask.reshape(N2, 2, N2, 2).mean((1, 3)) > .5; g = np.diff(np.round(np.where(l2, h2, 0) * 20).astype("i4"), axis=1, prepend=0).astype("<i2").reshape(-1).view("u1")
    S = Writer(kind="shade", size=N2, cell=2, ground=dict(size=N2, cell=2, scale=20, delta="x"), source="build_ground.py: 30m 지형을 늘려 건물 터를 평평하게 한 것"); S.add("ground", np.concatenate([g[::2], g[1::2]]), "raw").add("land", l2.astype("u1").reshape(-1), "raw").save(RAW / "global/shade.raw")
    (ROOT / "work/ground.json").write_text(json.dumps(dict(pads=pads)))
    from collections import Counter
    print("점", len(P), "삼각형", len(tri), "안벽 면", nb // 4, "터", len(pads), "재질", dict(Counter(names.tolist())))
