"""숲과 가로수, 산울타리의 자리를 정한다. 나무의 모양(원형)은 make_trees.py가 만든다.

실행: ../.venv/bin/python -I scripts/build_trees.py   (make_trees.py, build_props.py, build_sights.py 다음)   다음: node scripts/pack.mjs vegetation
읽는 것: campus/osm/{landuse,roads,buildings,points,coast}.json, work/raw/vegetation/protos.npz(수관의 폭을 높이마다 잰다), work/raw/campus/props.raw(가로등의 자리)와 sights.raw(비켜 심을 것)
쓰는 것: work/raw/vegetation/plants.raw   묶음 둘: f_ 숲과 공원의 나무, s_ 가로수와 산울타리(build_life.py가 줄기를 비켜 간다)
           pos f32x4 = x, 0, z(three 좌표. 높이는 화면이 땅에서 읽는다), 세로축 회전   scale f32x4 = 배율 셋, 기울기(shared/scene/instance-field의 packTilt)
           color u8x4 = 물든 정도, 색조(누런 쪽 ~ 푸른 쪽), 밝기, 종류 번호 + 숲이면 128   kind u16 = 종류 번호 + 둘레에 덤불을 세우지 않으면 256   far u16 = 먼 단계의 갈래(features/vegetation/lib/tree-block.ts의 차례)
숲 속의 덤불은 여기 담지 않는다. 화면이 숲 나무 둘레에 만들어 세운다(파일이 절반이 된다). 숲 가장자리의 떨기나무만 담는다: 밖에서 볼 때 맨 줄기와 어두운 바닥을 가린다.
길과 건물을 비우는 규칙(아래 clear): 줄기는 찻길, 보도, 포장에 서지 않는다. 찻길 위 3.2m(버스의 높이)와 보도 위 2.2m 아래에는 잎이 없다. 가로수와 중앙로의 산울타리 띠에 선 벚나무만 조금 내민다(clear의 lean). 수관은 건물 벽에 닿기만 한다.
길가의 나무는 어린 벚나무를 쓴다. 숲의 나무가 길에 걸리면 지하고가 높은 느티나무로 바꾸고, 그래도 걸리면 작게 하거나 뺀다.
모두 추정이다. OSM의 숲 범위 안에 고르게 심고, 캠퍼스 안의 길가에 일정한 간격으로 심는다. 실제 나무의 자리와 수종이 아니다.
"""
import json
import struct
import sys
from pathlib import Path

sys.path[:0] = [str(Path(__file__).resolve().parent / d) for d in ("lib", "kit")]
import numpy as np
import precinct
import shapely
import shoreway
import street
from cover import BOULEVARD, COVER, landuse, median, rows as lined
from rotary import ISLAND, TOWER
from shapely.geometry import LineString, Polygon, box
from webfmt import E0, EAST, N0, NORTH, RAW, ROOT, SOUTH, WEST, Writer, snap

PROTO = np.load(RAW / "vegetation/protos.npz")
NAMES = [str(n) for n in PROTO["names"]]
FAR = ["street", "lone", "shrub", "none"]
K = {n: i for i, n in enumerate(NAMES)}
# 섬의 숲: 11월의 로드뷰(1202715124, 1202715777)에서 온통 짙은 초록이다. 곰솔이 많고 상록 활엽수(후박나무, 동백나무)가 섞이며, 누렇게 드는 참나무류는 드물다
FOREST = [("pine_a", 23), ("pine_b", 21), ("pine_c", 20), ("oak_a", 4), ("oak_b", 4), ("oak_c", 4), ("evergreen_a", 9), ("evergreen_b", 8), ("evergreen_c", 7)]
PARK = [("zelkova_a", 2), ("zelkova_b", 2), ("cherry_a", 4), ("cherry_b", 3), ("pine_a", 2), ("evergreen_a", 2), ("ginkgo_a", 1)]
PINES = [("pine_a", 5), ("pine_b", 5), ("pine_c", 3)]
STREET = [k for k, n in enumerate(NAMES) if n.startswith("cherry")]      # 캠퍼스의 가로수는 벚나무다(campus/refs/roadview.md). 그루마다 원형을 바꿔 세운다
RAISED = [K[n] for n in ("zelkova_a", "zelkova_b", "zelkova_c")]      # 숲 나무가 길에 걸릴 때 바꿔 세우는, 지하고가 높은 원형
# 물든 정도(십일월 중순의 부산. 로드뷰를 찍은 철): 가운데 값, 흩어짐. 수종의 색은 features/vegetation/lib/species.ts
TURN = dict(pine=(.03, .05), cherry=(.74, .2), zelkova=(.72, .2), ginkgo=(.85, .12), evergreen=(.05, .07), oak=(.5, .22), shrub=(.28, .2), hedge=(0, 0))


ROAD_CLEAR, WALK_CLEAR = 3.2, 2.2
MIN_SCALE = .62    # 자리가 좁으면 이만큼까지 작게 심고, 그래도 걸리면 뺀다
WOODS, NOSHRUB = 128, 256


def raw(path):
    """묶기 전의 형상 파일(webfmt)을 읽는다."""
    b = Path(path).read_bytes(); n = struct.unpack_from("<I", b, 4)[0]; h = json.loads(b[8:8 + n]); T = dict(u8="u1", i8="i1", u16="<u2", i16="<i2", u32="<u4", f32="<f4")
    return h, {s["name"]: np.frombuffer(b, T[s["type"]], s["count"] * s["comps"], 8 + n + s["off"]).reshape(-1, s["comps"]) for s in h["sections"]}


def low(n):
    """원형의 잎 카드와 가지를 (줄기에서 뻗은 거리, 아래 끝, 위 끝)의 점들로."""
    c, b = PROTO[f"{n}_cards"] / 1000., PROTO[f"{n}_bones"].astype("f8"); e = c[:, 3] * .5; p, r = b[:, :3] / 1000., b[:, 3] / 1e4
    return np.r_[np.hypot(c[:, 0], c[:, 2]) + e * .8, np.hypot(p[:, 0], p[:, 2]) + r], np.r_[c[:, 1] - e * .8, p[:, 1] - r], np.r_[c[:, 1] + e * .8, p[:, 1] + r]


def profiles():
    """원형마다 땅에서 높이 y(0.1m 칸)까지의 잎과 가지가 줄기에서 뻗은 가장 먼 거리. 반환: 표, 가장 넓은 폭."""
    R = np.zeros((len(NAMES), 130))
    for k, n in enumerate(NAMES):
        r, y0, y1 = low(n)
        for i in range(130): R[k, i] = r[(y0 < (i + 1) * .1) & (y1 >= i * .1)].max(initial=0)
    return np.maximum.accumulate(R, 1), R.max(1)


def pick(table, r): names, w = zip(*table); n = names[int(np.searchsorted(np.cumsum(w) / sum(w), r))]; return K.get(n, n)


def grid(poly, step, rng, drop=0.):
    """다각형 안에 벌집 꼴로 놓고 조금씩 흔든 점들. 줄 맞춰 선 숲은 가짜로 보인다."""
    x0, y0, x1, y1 = poly.bounds; xs = np.arange(x0, x1 + step, step); ys = np.arange(y0, y1 + step, step * .866); P = np.array([(x + (j % 2) * step / 2, y) for j, y in enumerate(ys) for x in xs]) if len(xs) and len(ys) else np.zeros((0, 2))
    if not len(P): return P
    P = P + rng.uniform(-.38, .38, P.shape) * step; P = P[rng.random(len(P)) >= drop]
    return P[shapely.contains_xy(poly, P[:, 0], P[:, 1])]


class Trees:
    """심을 나무의 후보를 모은다. 크기와 자리는 clear가 다듬는다."""
    def __init__(self): self.rows = []

    def add(self, p, kind, far, rng, size=(.85, 1.3), forest=False, street=False, others=()):
        """others = 첫 자리가 막혔을 때 차례로 넘볼 자리들. 한 그루의 후보는 같은 번호(slot)를 나눠 가진다."""
        s = rng.uniform(*size); slot = self.rows[-1][-1] + 1 if self.rows else 0; rest = (kind, FAR.index(far), s, s * rng.uniform(.9, 1.12), rng.uniform(0, 2 * np.pi), (int(rng.integers(-2, 3)) + 128) * 256 + int(rng.integers(-2, 3)) + 128, 0, 0, 0, forest, street, slot)
        self.rows += [(q[0], q[1], *rest) for q in (p, *others)]


def distance(P, g):
    """점마다 다각형까지의 거리(m). 안이면 0."""
    if g.is_empty: return np.full(len(P), 1e6)
    parts = shapely.get_parts(shapely.segmentize(g, 60)); t = shapely.STRtree(parts); i, d = t.query_nearest(shapely.points(P), return_distance=True, all_matches=False); out = np.zeros(len(P)); out[i[0]] = d; return out


def clear(T, drive, walk, built, lamps):
    """길과 건물에 걸리는 나무를 다듬는다: 지하고가 높은 원형으로 바꾸고, 그래도 걸리면 좁히거나 작게 하고, 그래도 걸리면 뺀다.
    어린 벚나무는 실제로도 보도 위로 가지를 내민다. 가로수는 사람이 걷는 줄(보도의 가운데)만 비운다.
    반환: 남은 후보, 원형, 다듬은 뒤의 (높이, 폭) 배율."""
    R, wide = profiles(); P, k0 = T[:, :2], T[:, 2].astype(int); s0, w0 = T[:, 4], T[:, 5]; dd, dw, db = distance(P, drive), distance(P, walk), distance(P, built); lean = T[:, 12]; street = lean > 0; k1 = np.where(street, k0, np.array(RAISED)[np.arange(len(T)) % len(RAISED)])
    done = np.zeros(len(T), bool); K_, S, W = k0.copy(), s0.copy(), w0.copy(); stand = (dd > .5) & (dw > .3) & (db > .8)
    if len(lamps): stand &= ~street | (shapely.STRtree(shapely.points(lamps)).query_nearest(shapely.points(P), return_distance=True, all_matches=False)[1] > 2.8)
    for f in (1., .92, .84, .76, .68, MIN_SCALE):
        for k in (k0, k1):
            at = lambda y, s: R[k, np.clip(np.ceil(y / s * 10).astype(int) - 1, 0, 129)]; s = np.maximum(s0 * f, MIN_SCALE); w = np.minimum(w0 * f, np.maximum((db + .15) / wide[k], .66 * s))
            ok = stand & ~done & (wide[k] * w <= db + .2) & (at(ROAD_CLEAR, s) * w <= dd + lean * .6) & (at(WALK_CLEAR - street * .4, s) * w <= dw + street * 1.); S[ok], W[ok], K_[ok] = s[ok], w[ok], k[ok]; done |= ok
    return done, K_, S, W


def shrubs(x, z, a):
    """화면(features/vegetation/index.ts의 undergrowth)이 나무 a 곁에 덤불을 세우는 자리."""
    r = 1.6 + (a * 7.3 % 1) * 1.6; return np.column_stack([x + np.cos(a * 3.1) * r, z + np.sin(a * 3.1) * r])


def specimens(rng):
    """로드뷰에서 자리를 읽은 나무와 떨기나무(cover.json의 specimens). 본 자리라서 길과 건물을 비우는 규칙으로 다듬지 않는다. 반환: pos, scale, color, kind, far."""
    size = dict(evergreen=(.62, .8), shrub_a=(1., 1.5), pine_d=(1.05, 1.2), pine=(.8, 1.1)); P, C, G = [], [], []
    for q in COVER["specimens"]:
        own = [K[n] for n in NAMES if n == q["sort"]] or [K[n] for n in NAMES if n.startswith(q["sort"]) and n != "pine_d"]
        for x, y in q["at"]: k = own[int(rng.integers(len(own)))]; s = rng.uniform(*size.get(q["sort"], (.82, 1.1))); P.append((x - E0, 0, N0 - y, rng.uniform(0, 6.283))); C.append((s, s * rng.uniform(.92, 1.1), s, 32896.)); G.append((*np.round(np.clip([rng.normal(*TURN[NAMES[k].split("_")[0]]), rng.random(), rng.random()], 0, 1) * 255), k))
    G = np.array(G); k = G[:, 3].astype(int); return np.array(P), np.array(C), G, k + NOSHRUB, np.where(k == K["shrub_a"], FAR.index("shrub"), FAR.index("street"))


def structures():
    """나무가 서면 안 되는 것: 앵커탑, 로터리 섬, 운동장의 줄과 골대(sights.raw), 건물의 기둥 정면과 그 앞의 계단."""
    from mass import apron
    h, D = raw(RAW / "campus/sights.raw"); o = h["origin"]; q = np.unique(np.round((D["s_pos"][:, [0, 2]] + [o[0], o[2]]) * [1, -1] + [E0, N0]), axis=0); inv = json.loads((ROOT / "campus/inventory.json").read_text())["facilities"]; out = [shapely.unary_union(shapely.buffer(shapely.points(q), 1.6, quad_segs=2))]; B = {b["id"]: b for b in json.loads((ROOT / "campus/osm/buildings.json").read_text())["buildings"]}
    for f in inv:
        for i in f["osm"] or []:
            for steps in (False, True):
                if (g := apron(B[i]["outline"], (f.get("styles") or {}).get(i) or f.get("style"), steps)) is not None: out.append(g.buffer(1.5))
    return shapely.unary_union(out)


def rows(line, step):
    """선을 따라 step마다: 자리, 진행 방향."""
    n = max(1, int(round(line.length / step))); d = (np.arange(n) + .5) * line.length / n; m = shapely.get_coordinates(line.interpolate(d)); a, b = (shapely.get_coordinates(line.interpolate(np.clip(d + q, 0, line.length))) for q in (-.5, .5)); u = b - a; return m, u / np.maximum(np.hypot(*u.T), 1e-6)[:, None], line.length / n


def hedges(RD, ok, rng, main=("residential", "unclassified")):
    """캠퍼스의 큰길가, 보도블록 바로 너머의 깎은 산울타리(짙은 초록이 많고 더러 붉다. 물든 정도 0 = 연두, .4 = 짙은 초록, 1 = 붉은 것). 1m 토막을 줄지어 잇는다. 반환: x, y, 방향, 길이 배율, 폭 배율, 높이 배율, 물든 정도."""
    out = []; shapely.prepare(ok)
    def put(m, u, long, wide, high, red, side=0.): out.append(np.column_stack([m[:, 0] - u[:, 1] * side, m[:, 1] + u[:, 0] * side, np.arctan2(u[:, 1], u[:, 0]) + np.pi * rng.integers(0, 2, len(m)), np.full((len(m), 4), [long * 1.04, wide, high, red])]))
    for r in RD:
        if r["bridge"] or r["kind"] not in main: continue
        for pts in r["pts"]:
            L = LineString([p[:2] for p in pts]); red = .97 if rng.random() < .25 and r["id"] != BOULEVARD else .42; high = rng.uniform(.92, 1.08)
            if L.length < 20: continue
            m, u, long = rows(L, 1.); [put(m, u, long, 1., high, red, s * (r["width"] / 2 + (.72 if r["id"] == BOULEVARD else 2.95))) for s in (-1, 1)]
    out = np.concatenate(out); out = out[shapely.contains_xy(ok, out[:, 0], out[:, 1])]; g = shapely.get_parts(shapely.unary_union(shapely.buffer(shapely.points(out[:, :2]), .75, quad_segs=2))); long = shapely.area(g)[shapely.STRtree(g).query_nearest(shapely.points(out[:, :2]), all_matches=False)[1]] > 12; keep = [out[long]]; out = []      # 네댓 토막도 안 되는 외톨이는 뺀다
    for l in shapely.get_parts(median(RD)[1]):      # 중앙로의 가운데 화단에는 넓은 한 줄
        if l.length > 1.5: m, u, long = rows(l, 1.); put(m, u, long, 2.1, .75, .0)
    runs, mid, width = precinct.fore()      # 중앙로 들머리: 산울타리가 보도 안쪽에 선다. 오솔길 어귀(x -296)에서 끊긴다
    for side, a_, b_ in runs:
        g = shapely.ops.substring(mid, a_ + 14, b_ - 11).offset_curve(side * (width / 2 + street.WALK + .55)).difference(shapely.Point(precinct.xy((-291., 264.))).buffer(3.4))
        for l in shapely.get_parts(g):
            if l.length > 3: m, u, long = rows(l, 1.); put(m, u, long, 1.15, .9, .42)
    a = np.arange(26) / 26 * 2 * np.pi; r = np.column_stack([np.cos(a), np.sin(a)]); put(np.array(TOWER) + r * 4.25, np.column_stack([-r[:, 1], r[:, 0]]), 1.03, .95, 1.15, 0.)      # 앵커탑의 단을 두른 연두 산울타리
    for step, sort, line in precinct.PLANTING:      # 층진 향나무와 둥글게 다듬은 나무: 굵기가 다른 잎 토막을 겹쳐 세운다
        if sort not in ("juniper", "round"): continue
        L = LineString([precinct.xy(p) for p in line])
        for d in np.arange(step / 2, L.length, step):
            p = np.array([L.interpolate(d).coords[0]]); s = rng.uniform(.82, 1.15); a = rng.uniform(0, 1.5); u = np.array([[np.cos(a), np.sin(a)]])
            for w, h in ((2., 1.3), (1.75, 2.4), (1.25, 3.7), (.7, 4.9)) if sort == "juniper" else ((1.1, 1.9), (1.5, 1.5)): put(p, u, w * s * .9, w * s * 1.5, h * s / .8, .36)
    a = np.arange(84) / 84 * 2 * np.pi; r = np.column_stack([np.cos(a), np.sin(a)]); q = np.array(ISLAND) + r * (precinct.RING + 1.); low = ~shapely.dwithin(shapely.points(q), street.sunk(), .55); put(q[low], np.column_stack([-r[:, 1], r[:, 0]])[low], 1., 1.3, .95, .45)      # 로터리를 두른 허리 높이의 산울타리
    for q in COVER["hedges"]["rows"]: m, u, long = rows(LineString(q["line"]), 1.); put(m, u, long, q["wide"], q["high"], .42)      # 길가가 아닌 마당의 것
    return np.concatenate(keep + out)


def edge(forest, blocked, rng, step=1.9):
    """숲 가장자리의 떨기나무. 반환: x, y."""
    out = []
    for g in shapely.get_parts(forest):
        for ring in (g.exterior, *g.interiors):
            if ring.length < 30: continue
            m, u, _ = rows(ring, step); n = np.column_stack([-u[:, 1], u[:, 0]]) * (1 if ring.is_ccw else -1); out.append(m + n * rng.uniform(.2, 2.4, (len(m), 1)) + rng.normal(0, .35, m.shape))
    q = np.concatenate(out); q = q[rng.random(len(q)) < .82]; return q[shapely.contains_xy(forest, q[:, 0], q[:, 1]) & (distance(q, blocked) > 1.7)]


def intruding(X, drive, walk):
    """심은 결과를 원형의 잎과 가지로 다시 세어 본다: 찻길 위 3.2m, 보도 위 2.2m 아래에 든 잎이나 가지가 있는 나무의 수."""
    P = {}
    for k, n in enumerate(NAMES): c, b = PROTO[f"{n}_cards"] / 1000., PROTO[f"{n}_bones"].astype("f8"); P[k] = np.r_[np.column_stack([c[:, :3], c[:, 1] - c[:, 3] * .4]), np.column_stack([b[:, :3] / 1000., b[:, 1] / 1000. - b[:, 3] / 1e4])]
    out = []
    for g, clearance in ((drive, ROAD_CLEAR), (walk, WALK_CLEAR)):
        close = np.nonzero(distance(X["P"], g) < 6)[0]; bad = 0; shapely.prepare(g)
        for i in close: q = P[int(X["k"][i])]; a, w, s = X["a"][i], X["W"][i], X["S"][i]; m = (q[:, 3] * s < clearance) & (q[:, 1] * s > .3); gx, gz = q[m, 0] * w, q[m, 2] * w; c, n = np.cos(a), np.sin(a); bad += bool(shapely.contains_xy(g, X["P"][i, 0] + gx * c + gz * n, X["P"][i, 1] - (gz * c - gx * n)).any())
        out.append(bad)
    return out


def measured():
    """사진으로 다시 잰 윤곽(campus/inventory.json의 ring, three의 x와 z). OSM의 외곽선 밖으로 나온 낮은 동에 나무를 심지 않는다."""
    F = json.loads((ROOT / "campus/inventory.json").read_text())["facilities"]; S = [s for f in F for s in (f.get("style"), *(f.get("styles") or {}).values()) if s and s.get("ring")]
    return [Polygon([(x + 1352., -z - 4300.) for x, z in s["ring"]]).buffer(0) for s in S]


if __name__ == "__main__":
    props = RAW / "campus/props.raw"
    if not props.exists(): sys.exit("props.raw가 없다. build_props.py를 먼저 돌린다(가로등을 비켜 심는다)")
    J = lambda n: json.loads((ROOT / f"campus/osm/{n}").read_text()); rng = np.random.default_rng(7); area = box(WEST, SOUTH, EAST, NORTH)
    poly = lambda o, h=(): Polygon(o, h).buffer(0); LU = landuse(); RD = J("roads.json")["roads"]; B = J("buildings.json")["buildings"]; C = J("coast.json"); union = shapely.unary_union
    land = union([poly(q["ext"], q["holes"]) for q in C["land"]]); built = union([poly(b["outline"]) for b in B] + measured()); FOOT = ("footway", "path", "pedestrian", "steps", "cycleway")
    lane = lambda feet: union([LineString([p[:2] for p in pts]).buffer(max(1.6, r["width"]) / 2) for r in RD for pts in r["pts"] if len(pts) > 1 and (r["kind"] in FOOT) == feet])
    drive = lane(False).union(street.sunk()); zone = lambda *kinds: [poly(a["outline"], a["holes"]) for a in LU if a["kind"] in kinds]
    inv = json.loads((ROOT / "campus/inventory.json").read_text())["facilities"]; ids = {i for f in inv if f["zone"] in ("campus", "innovation") for i in (f["osm"] or [])}; foot = union([poly(b["outline"]) for b in B if b["id"] in ids]); campus = foot.buffer(70)
    # 캠퍼스의 길가와 건물 둘레의 보도블록(lib/street.py의 paving)
    paving = street.paving(foot, foot.buffer(60)); walk = union([lane(True), paving, *zone("plaza", "parking", "pitch", "field", "concrete", "quay", "dirt", "footway")]).difference(drive).difference(built).difference(union([L.buffer(2.5) for _, _, L in lined()] + [shapely.Point(p).buffer(1.2) for q in COVER["specimens"] for p in q["at"]]))
    keep = land.difference(built.buffer(1.)).difference(drive.buffer(.5)).difference(structures()).difference(union([shapely.Point(c).buffer(r) for c, r in COVER["north"]["roundels"]])); forest = union(zone("forest")).intersection(area).intersection(keep).intersection(land.buffer(-5)).difference(union(zone("beach", "pebble")).buffer(1)); thin = union(zone("clearing")); shapely.prepare(thin); park = union(zone("park", "grass")).intersection(area).intersection(keep).difference(forest).difference(union(zone("grove")).buffer(2))
    F, S = Trees(), Trees(); shore_way = street.beachway(26.)
    for p in grid(forest, 4.6, rng, .12):
        if thin.contains(shapely.Point(p)) and rng.random() < .72: continue      # 성긴 자리에는 넷에 하나쯤만
        if shore_way.contains(shapely.Point(p)): F.add(p, pick(PINES, rng.random()), "lone", rng, (.7, 1.05), True); continue      # 아치해변 길가는 모두 소나무다(로드뷰 1202715808)
        F.add(p, pick(FOREST, rng.random()), "lone", rng, (.80, 1.58), True)
    for p in grid(park, 12., rng, .35): F.add(p, pick(PARK, rng.random()), "lone", rng)
    # 잔디의 소나무: 로드뷰에서는 키 6~8m가 띄엄띄엄이고 건물의 아래층이 훤히 보인다. 사이사이에 낮은 붉은 나무, 대학본부와 로터리 둘레에는 가꾼 구름꼴. 줄기의 자리는 추정이다
    wood = precinct.ring(precinct.WOOD).intersection(keep).difference(walk.buffer(.8))      # 가운데 마당의 솔숲은 수관이 맞닿는다(로드뷰와 스카이뷰)
    for p in grid(wood, 5.6, rng, .16): F.add(p, pick(PINES, rng.random()), "lone", rng, (.72, 1.02))
    grove = union(zone("grove")).difference(union([wood.buffer(3), *[poly(a["outline"]) for a in COVER["areas"] if a["kind"] == "grove" and "솔밭" in a.get("note", "")], precinct.isles(), precinct.plaza()])).intersection(area).intersection(keep).difference(walk.buffer(2.4))
    dense = union([poly(a["outline"]) for a in COVER["areas"] if a.get("dense")]).intersection(grove); grove = grove.difference(dense)
    for p in grid(dense, 5.2, rng, .1): F.add(p, pick(PINES, rng.random()), "lone", rng, (.72, 1.05))      # 북쪽의 작은 솔숲은 줄기 뒤가 보이지 않게 빽빽하다
    for p in grid(grove, 10.5, rng, .3):
        tended = min(np.hypot(p[0] - E0 - x, p[1] - N0 + z) for x, z in ((-188, 272), (-165, 190))) < 48; q = rng.random()
        if q < (.5 if tended else .1): F.add(p, K["pine_d"], "lone", rng, (.8, 1.15))
        elif q > .8: F.add(p, STREET[int(rng.integers(3))], "lone", rng, (.62, .82))
        else: F.add(p, pick(PINES, rng.random()), "lone", rng, (.68, .9))
    for t in (t for t in J("points.json").get("trees", []) if keep.contains(shapely.Point(t["x"], t["y"]))): S.add((t["x"], t["y"]), pick(PARK, rng.random()), "street", rng, (1., 1.4))
    # 가로수: 캠퍼스(조도와 혁신지구)의 길 양쪽에 12m쯤마다, 보도블록 너머의 잔디에. 다른 길, 숲에 걸리는 자리, 나무가 없는 부두길은 뺀다. 중앙로는 보도의 네모난 나무 자리(lib/street.py의 pits)에
    ok = keep.difference(forest.buffer(2)); shapely.prepare(ok); shapely.prepare(campus); line = 0; bare_quay = street.strip(-5, 215, 0, 31); shapely.prepare(bare_quay)
    for r in RD:
        if r["bridge"] or r["id"] == BOULEVARD or r["id"] in (*shoreway.IDS, *precinct.SKIP) or r["kind"] in ("footway", "path", "steps", "cycleway"): continue      # 해안 길에는 가로수가 없고, 교정의 가운데와 남쪽은 아래에서 따로 심는다
        for pts in r["pts"]:
            L = LineString([p[:2] for p in pts])
            if L.length < 20 or not campus.intersects(L): continue
            line += 1
            for side in (-1, 1):
                for d in np.arange(4.5 + rng.uniform(0, 5), L.length - 4, 12.):
                    # 보도블록 바로 너머가 첫 자리다. 막히면(가로등, 갈림길, 건물) 길을 따라 비키거나 더 안쪽으로 들어간다
                    Q = []
                    for along, off in ((0, 3.5), (1.5, 3.5), (-1.5, 3.5), (0, 4.4), (3, 3.5), (-3, 3.5), (0, 5.4), (2, 5.4), (-2, 5.4)):
                        t = float(np.clip(d + along, 1, L.length - 1)); c, e = L.interpolate(t - .5), L.interpolate(t + .5); u = np.array([e.x - c.x, e.y - c.y]); u /= np.hypot(*u) or 1; m = L.interpolate(t); q = (m.x - u[1] * side * (r["width"] / 2 + off), m.y + u[0] * side * (r["width"] / 2 + off))
                        if shapely.contains_xy(campus, *q) and shapely.contains_xy(ok, *q) and not shapely.contains_xy(bare_quay, *q): Q.append(q)
                    if Q: S.add(Q[0], STREET[int(rng.integers(3))], "street", rng, (.8, 1.12), street=True, others=Q[1:])
    planted = union([poly(a["outline"]) for a in COVER["areas"] if a["kind"] == "grove" and "솔밭" in a.get("note", "")]); outside = ~shapely.contains_xy(precinct.plaza().buffer(2).union(planted).union(shapely.Point(ISLAND).buffer(precinct.RING)), [q[0] for q in S.rows], [q[1] for q in S.rows]); S.rows = [q for q, on in zip(S.rows, outside) if on]
    first = len(S.rows)
    for c, q in street.pits(): e = np.diff(np.array(q.exterior.coords[:2]), axis=0)[0]; e /= np.hypot(*e); S.add(c, STREET[int(rng.integers(3))], "street", rng, (1.0, 1.25), street=2.2, others=[c + e * v for v in (1.6, -1.6, 3.2, -3.2)])
    S.rows[first:] = [(*q[:5], q[4] * .74, *q[6:]) for q in S.rows[first:]]      # 길가의 어린 벚나무는 폭이 좁은 화병 꼴이다. 버스의 지붕에 닿는 가지가 준다
    for step, sort, row in precinct.PLANTING:
        if sort in ("juniper", "round"): continue      # 깎은 나무는 hedges가 세운다
        L = LineString([precinct.xy(p) for p in row]); sp = [K[n] for n in NAMES if n.startswith(sort)]
        for d in np.arange(step * .4, L.length, step): p = L.interpolate(d + rng.uniform(-.7, .7)); S.add((p.x + rng.uniform(-.5, .5), p.y + rng.uniform(-.5, .5)), sp[int(rng.integers(len(sp)))], "street", rng, (1., 1.35) if sort == "pine" else (.82, 1.15), street=True, others=[(p.x + a, p.y + b) for a, b in ((1.5, 0), (-1.5, 0), (0, 1.5), (0, -1.5), (2.5, 2.5), (-2.5, -2.5))])
    for x, z, r in precinct.ISLES: S.add(precinct.xy((x, z)), pick(PINES, rng.random()), "street", rng, (.85, 1.1), street=True)
    dry = land.buffer(-3.5); shapely.prepare(dry)
    for step, sort, L in lined():
        sp = [K[n] for n in NAMES if n.startswith(sort)]
        for d in np.arange(step / 2, L.length, step):
            p = L.interpolate(d + rng.uniform(-.6, .6))
            if shapely.contains_xy(dry, p.x, p.y): S.add((p.x + rng.uniform(-.5, .5), p.y + rng.uniform(-.5, .5)), sp[int(rng.integers(len(sp)))], "street", rng, (.9, 1.35), street=True)
    h, D = raw(props); lamps = np.concatenate([D[f"inst{i}_xf"][:, [0, 2]] for i, p in enumerate(h["protos"]) if p["lamp"] and f"inst{i}_xf" in D]) * [1, -1] + [E0, N0]
    W = Writer(kind="plants", names=NAMES); blocked = union([drive, walk, built.buffer(.6)]); u8 = lambda v: np.round(np.clip(v, 0, 1) * 255); mean = np.array([TURN[n.split("_")[0]] for n in NAMES])
    for pre, block in (("f", F), ("s", S)):
        T = np.array(block.rows, float); done, k, sy, sw = clear(T, drive, walk, built, lamps); done &= np.isin(np.arange(len(T)), [i for _, i in sorted({int(v): i for i, v in reversed(list(enumerate(T[:, 13]))) if done[i]}.items())]); wanted = len(np.unique(T[:, 13])); swapped = int((k != T[:, 2])[done].sum()); T, k, sy, sw = T[done], k[done], sy[done], sw[done]; x, z, a = (T[:, 0] - E0).astype("f4"), (-(T[:, 1] - N0)).astype("f4"), T[:, 6].astype("f4"); n = len(T)
        q = shrubs(x.astype("f8"), z.astype("f8"), a.astype("f8")) * [1, -1] + [E0, N0]; bare = distance(q, blocked) < 1.9
        color = np.column_stack([u8(rng.normal(mean[k, 0], mean[k, 1])), u8(rng.random(n)), u8(rng.random(n)), k + np.where(T[:, 11] > 0, WOODS, 0)]); pos = np.column_stack([x, np.zeros(n), z, a]); scale = np.column_stack([sw, sy, sw, T[:, 7]]); kind, far = k + np.where(bare, NOSHRUB, 0), T[:, 3]
        if pre == "f": q = edge(forest, blocked, rng); m = len(q); e = rng.integers(0, 2, m) + K["shrub_a"]; size = rng.uniform(.8, 1.55, m); more = (np.column_stack([q[:, 0] - E0, np.zeros(m), N0 - q[:, 1], rng.uniform(0, 6.283, m)]), np.column_stack([size, size * rng.uniform(.8, 1.15, m), size, np.full(m, 32896.)]), np.column_stack([u8(rng.normal(*TURN["shrub"], m)), u8(rng.random(m)), u8(rng.random(m)), e + WOODS]), e + NOSHRUB, np.full(m, FAR.index("shrub"))); print("숲 가장자리의 떨기나무", m)
        else: h = hedges(RD, ok.intersection(campus).difference(walk.buffer(.3)).difference(union([lane(True).buffer(1.2), drive.buffer(2.6)])).union(precinct.hedgerow(walk, drive)), rng); m = len(h); e = rng.integers(0, 3, m) + K["hedge_a"]; more = (np.column_stack([h[:, 0] - E0, np.zeros(m), N0 - h[:, 1], h[:, 2]]), np.column_stack([h[:, 3], h[:, 5], h[:, 4], np.full(m, 32896.)]), np.column_stack([u8(h[:, 6]), np.full(m, 110), np.full(m, 128), e]), e, np.full(m, FAR.index("none"))); print("산울타리 토막", m); more = tuple(np.concatenate(v) for v in zip(more, specimens(rng)))
        pos, scale, color, kind, far = (np.concatenate(q) for q in zip((pos, scale, color, kind, far), more))
        W.add(f"{pre}_pos", snap(pos, 1 / 32 if pre == "f" else 1 / 128).astype("<f4")).add(f"{pre}_scale", snap(scale, 1 / 256).astype("<f4")).add(f"{pre}_color", color.astype("u1")).add(f"{pre}_kind", kind.astype("<u2")).add(f"{pre}_far", far.astype("<u2"))
        X = dict(P=T[:, :2], k=k, a=T[:, 6], S=sy, W=sw); bad = intruding(X, drive, walk)
        print({"f": "숲과 공원", "s": "가로수"}[pre], "후보", wanted, "심음", n, "지하고가 높은 것으로 바꾼 것", swapped, "작게 한 것", int((sy < T[:, 4] - .01).sum()), "덤불 없는 것", int(bare.sum()), "| 찻길 3.2m, 보도 2.2m 아래에 걸리는 나무", bad)
    W.save(RAW / "vegetation/plants.raw"); print("숲 넓이", round(forest.area / 1e4, 1), "ha, 공원", round(park.area / 1e4, 1), "ha, 가로수를 심은 길", line)
