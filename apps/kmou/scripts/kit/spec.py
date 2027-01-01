"""건물 하나의 명세: 층의 높이, 벽마다의 창 구멍, 출입구. 외부(generic.py)와 실내(plan.py, interior.py)가 같은 값을 읽는다.

창 구멍을 한 곳에서만 정해야 밖에서 본 창과 방 안에서 본 창이 어긋나지 않는다.
로드뷰에서 읽은 값(층수, 층고, 벽 재질, 창의 크기와 간격)은 대조표(campus/inventory.json)의 style로 받아 유형(kind)의 기본값을 덮는다.
벽의 일부만 다르면 style의 zones에 그 자리의 다각형과 값을 적는다. 기둥만 선 트인 층(필로티)은 open에, 층수가 적은 동은 low에, 층을 잇는 세로 유리는 strips에 적는다. 덧붙는 덩어리(extra)는 mass.py가 짓는다.
벽 하나에서 구간마다 창이 다르면 spans에 적는다(span()의 머리말). 벽의 모서리를 둥글리는 것은 round_at이다(generic.corner).
OSM의 외곽선이 사진과 다른 건물은 ring에 three의 (x, z)로 다시 적는다(campus/refs/roadview.md의 혁신지구). 터와 나무의 자리는 원래 외곽선을 따른다.
아무 값도 없는 건물은 유형의 기본값과, 건물 id로 정한 색으로 짓는다. 그 값들은 추정이다.
"""
import math

import numpy as np
import shapely
import shapely.affinity
import shapely.ops
from mesh import Frame
from parts import rnd
from shapely.geometry import LineString, Point, Polygon, box

# 유형마다의 기본값: 층고, 1층 층고, 창 칸의 폭, 창(폭, 높이, 창턱), 벽 재질 후보, 난간벽 높이
KIND = dict(
    lecture=dict(fh=3.9, f0=4.2, bay=4.0, win=(2.2, 1.5, .95), walls=("stone_panel", "brick_red", "tile_beige"), parapet=1.1),
    lab=dict(fh=4.0, f0=4.4, bay=4.2, win=(2.0, 1.4, 1.0), walls=("tile_beige", "stone_panel", "metal_panel"), parapet=1.1),
    admin=dict(fh=3.8, f0=4.4, bay=3.8, win=(2.2, 1.6, .9), walls=("stone_panel", "tile_beige"), parapet=1.2),
    library=dict(fh=4.2, f0=4.8, bay=4.2, win=(3.0, 2.0, .8), walls=("stone_panel", "metal_panel"), parapet=1.2),
    student=dict(fh=4.0, f0=4.5, bay=4.0, win=(2.6, 1.7, .9), walls=("tile_beige", "stone_panel"), parapet=1.1),
    dorm=dict(fh=3.0, f0=3.6, bay=3.3, win=(1.6, 1.4, .95), walls=("brick_red", "tile_beige", "stucco"), parapet=1.0),
    gym=dict(fh=5.5, f0=5.5, bay=6.0, win=(3.2, 1.4, 3.2), walls=("metal_panel", "tile_beige"), parapet=.8),
    hall=dict(fh=5.0, f0=5.0, bay=5.0, win=(2.4, 2.4, 1.0), walls=("stone_panel", "tile_beige"), parapet=1.0),
    annex=dict(fh=3.6, f0=3.8, bay=4.0, win=(1.8, 1.2, 1.1), walls=("stucco", "metal_panel"), parapet=.5),
    institute=dict(fh=4.0, f0=4.6, bay=3.9, win=(2.6, 2.0, .7), walls=("metal_panel", "stone_panel", "tile_beige"), parapet=1.2),
    plain=dict(fh=3.4, f0=3.6, bay=3.8, win=(1.8, 1.3, 1.0), walls=("stucco", "tile_beige"), parapet=.8),
    house=dict(fh=2.9, f0=3.0, bay=3.4, win=(1.6, 1.2, 1.0), walls=("brick_red", "stucco", "tile_beige"), parapet=.9),
    villa=dict(fh=2.9, f0=3.0, bay=3.5, win=(1.8, 1.3, 1.0), walls=("brick_red", "stucco", "tile_beige"), parapet=.9),
    apartment=dict(fh=2.8, f0=3.2, bay=3.6, win=(2.4, 1.5, .9), walls=("paint_apartment", "stucco"), parapet=1.2),
    commercial=dict(fh=3.5, f0=4.0, bay=4.0, win=(2.6, 1.6, .9), walls=("tile_beige", "metal_panel", "stucco"), parapet=.9),
)
ALIAS = dict(university="lecture", office="commercial", large="commercial", public="institute", school="lecture", transport="institute", kiosk="annex", roof="annex", student="student", admin="admin")
# 벽 재질마다 건물색의 폭(선형 반사율에 곱한다). 같은 재질의 집이 줄지어도 색이 조금씩 다르다
TINT = dict(brick_red=((.85, 1.1), (.8, 1.05), (.75, 1.0)), stucco=((.8, 1.1), (.78, 1.08), (.7, 1.05)), tile_beige=((.85, 1.1), (.82, 1.08), (.75, 1.05)), paint_apartment=((.9, 1.1), (.9, 1.1), (.9, 1.1)))
MARGIN = .7      # 벽 끝에서 첫 창 칸까지
WALL_T = .30     # 외벽의 두께. 방 안쪽 벽면은 바깥 면에서 이만큼 들어가 있다
GLASS = .16      # 바깥 벽면에서 유리까지


def style_of(b):
    """건물 하나의 값: 유형의 기본값에 대조표의 값을 덮는다. 벽 재질과 색은 id로 고른다(같은 건물은 늘 같다)."""
    kind = b.get("kind") or ALIAS.get(b.get("use"), b.get("use")) or "plain"; s = dict(KIND.get(kind, KIND["plain"])); s["kind"] = kind
    s["wall"] = s["walls"][int(rnd("wall", b["id"]) * len(s["walls"])) % len(s["walls"])]; s.update(b.get("style") or {}); s["floors"] = max(1, int(b.get("floors") or 1)); s["tint"] = tuple(s["tint"]) if "tint" in s else None
    r = TINT.get(s["wall"]); s["tint"] = s["tint"] or (tuple(lo + (hi - lo) * rnd("tint", b["id"], i) for i, (lo, hi) in enumerate(r)) if r else (1, 1, 1))
    if kind == "apartment" and not b.get("style"): apartment(s, b)
    if kind == "apartment" and s["floors"] >= 40: skyscraper(s)
    return s


# 아파트의 도장: 몸통의 색과, 아래 몇 층과 맨 위에 두르는 색(선형 반사율에 곱한다)
SCHEMES = (((1.08, 1.02, .9), (.52, .4, .3)), ((1.1, 1.1, 1.08), (.4, .48, .6)), ((1.02, .92, .78), (.62, .36, .24)), ((.95, .97, 1.0), (.42, .45, .44)), ((1.1, 1.06, .98), (.7, .55, .34)))


def apartment(s, b):
    """판상형 아파트: 앞뒤 벽은 거실과 방의 넓은 창이 줄지어 나고 좁은 옆벽은 막혔다. 아래 두세 층과 꼭대기를 다른 색으로 칠한다. 단지마다가 아니라 동마다 고르므로 추정이다."""
    k = lambda i: rnd("apt", round(b["outline"][0][0] / 160), round(b["outline"][0][1] / 160), i); body, band = SCHEMES[int(k(0) * 4.99)]; n = s["floors"]; low = 0 if n < 6 else 2 if k(1) < .6 else 3; high = 0 if n < 9 else 1 + int(k(2) * 2.5)      # 160m 안의 동은 같은 단지로 보고 같은 색을 쓴다
    s.update(gable=True, tint=body, bay=(3.7, 4.3, 5.0)[int(k(3) * 2.99)], win=((2.9, 1.65, .55), (3.4, 1.7, .5), (3.9, 1.6, .6))[int(k(3) * 2.99)], levels=[dict(h=s["f0"] if i == 0 else s["fh"], **({"tint": band} if i < low or i >= n - high else {})) for i in range(n)], band=band)


def skyscraper(s):
    """하리항의 45~49층 주상복합(진입 방파제에서 바다 건너로 보인다): 사방에 창이 촘촘하고 회색 몸통에 짙은 세로 띠, 몇 층과 꼭대기가 어둡다. 로드뷰에서 잰 높이는 160m 남짓이다."""
    n = s["floors"]; dark = (.3, .32, .36); s.update(gable=False, fh=3.25, f0=6., wall="stucco", tint=(.78, .82, .88), bay=3.1, win=(2.1, 1.9, .55), glass=(.2, .26, .34), fins=dict(w=.7, d=.22, tint=dark), levels=[dict(h=6. if i == 0 else 3.25, **(dict(tint=dark) if i in (11, 12, 27) or i >= n - 2 else {})) for i in range(n)], band=dark)


def bays_on(L, s):
    """벽 하나를 칸으로 나눈 경계 [x0, x1, ...]. 창을 낼 수 없이 짧은 벽은 빈 목록이다."""
    w = s["win"][0] * s.get("per_bay", 1) + s.get("gap", .5) * (s.get("per_bay", 1) - 1)
    if L < w + 2 * MARGIN: return []
    n = max(1, int((L - 2 * MARGIN) / s["bay"])); step = (L - 2 * MARGIN) / n
    return [MARGIN + step * j for j in range(n + 1)]


def windows_on(L, s, level):
    """벽 하나, 층 하나의 창 구멍 [(x0, x1, z0, z1)]. 칸 가운데에 창을 둔다(per_bay면 여러 개를 gap 간격으로 나란히)."""
    k = level["kind"]; bays = bays_on(L, s); z = level["z"]
    if k in ("open", "blank") or not bays: return []
    if k == "slit":      # 좁은 창 층: 칸마다 세로로 좁은 창 둘
        return [(c - .2, c + .2, z + .9, z + min(2.7, level["h"] - .6)) for a, b in zip(bays[:-1], bays[1:]) for c in (a + (b - a) * .3, a + (b - a) * .7)]
    w, h, sill = level.get("win", s["win"]); n = s.get("per_bay", 1); gap = s.get("gap", .5); h = min(h, level["h"] - sill - .5); out = []
    for a, b in zip(bays[:-1], bays[1:]):
        c0 = (a + b) / 2 - (n * w + (n - 1) * gap) / 2
        for i in range(n): out.append((c0 + i * (w + gap), c0 + i * (w + gap) + w, z + sill, z + sill + h))
    return out


def span(q, e, levels, s):
    """벽의 한 구간의 창을 다시 정한다. q: edge, x0·x1(m. 1 이하면 비율), from·to(층 번호), n(고르게 나눈 칸의 수. 0이면 창이 없다), win(폭, 높이, 창턱), per·gap(칸마다 나란한 창), at(칸 안에서 창의 가운데, 0~1)."""
    f = lambda v: v * e["L"] if abs(v) <= 1 else v; x0, x1 = f(q["x0"]), f(q["x1"]); n = q.get("n", 0); w, h, sill = q.get("win", s["win"]); per, gap = q.get("per", 1), q.get("gap", .3)
    for k in range(q.get("from", 0), min(q.get("to", 99), len(levels) - 1) + 1):
        lv = levels[k]; z = lv["z"] + sill; c = [x0 + (x1 - x0) * (i + q.get("at", .5)) / n - (per * w + (per - 1) * gap) / 2 + j * (w + gap) for i in range(n) for j in range(per)]
        e["holes"][k] = [g for g in e["holes"][k] if g[1] < x0 + .01 or g[0] > x1 - .01] + [(u, u + w, z, min(z + h, lv["z"] + lv["h"] - q.get("head", .35))) for u in c]


def opening(o, P, longest, edges, levels, s, got):
    """한 층의 일부가 비어 있는 자리. 필로티(기둥만 선 1층)이거나, 층수가 적은 동의 지붕 위다. o: level, edge와 x0, x1, y0, y1(벽 자리표의 네모) 또는 poly(어림한 네모. 건물 방향에 맞춰 바로잡는다), rows·across(둥근 기둥의 줄 수), r, v(끝에 세우는 V자 기둥 수), end(V자 기둥이 서는 끝의 자리), posts(기둥을 하나씩 적은 자리), exact(긴 벽과 나란하지 않은 동이라 바로잡지 않는다).
    바깥 벽마다 트인 구간(edges[].gaps)을 적고 거기의 창을 뺀다. 트인 자리와 방 사이에 서는 벽은 inner에 바깥 벽과 같은 꼴로 더한다."""
    lv = o.get("level", 0); inner, columns = got["inner"], got["columns"]
    if "edge" in o: e = next(e for e in edges if e["i"] == o["edge"]); F = e["F"]; f = lambda v: v * e["L"] if abs(v) <= 1 else v; o = dict(o, poly=[F.p(f(x), y, 0)[:2].tolist() for x, y in ((o.get("x0", 0), o["y0"]), (o.get("x1", 1), o["y0"]), (o.get("x1", 1), o.get("y1", 1.)), (o.get("x0", 0), o.get("y1", 1.)))])
    a = math.degrees(math.atan2(longest["F"].X[1], longest["F"].X[0])); g = Polygon(o["poly"]).intersection(P) if o.get("exact") else shapely.affinity.rotate(box(*shapely.affinity.rotate(Polygon(o["poly"]), -a, origin=(0, 0)).bounds), a, origin=(0, 0)).intersection(P); L = levels[lv]; got["open"][lv] = g.union(got["open"][lv]) if lv in got["open"] else g
    if o["piloti"]: got["pilotis"].append((lv, g))
    elif lv == o["floors"]: got["lows"].append((lv, g))
    for e in edges:
        F = e["F"]; cut = LineString([F.p(.05, -.15, 0)[:2], F.p(e["L"] - .05, -.15, 0)[:2]]).intersection(g.buffer(.02))
        if cut.is_empty or cut.length < 1: continue
        xs = sorted(float((np.array(c) - e["a"]) @ F.X[:2]) for c in cut.coords); x0, x1 = (0. if xs[0] < .6 else xs[0]), (e["L"] if xs[1] > e["L"] - .6 else xs[1]); e["gaps"].setdefault(lv, []).append((x0, x1)); e["holes"][lv] = [h for h in e["holes"][lv] if h[1] < x0 or h[0] > x1]
        if not o["piloti"] and lv == o["floors"]: e["low"].append((x0, x1, lv))
    if not o["piloti"]: return
    fence(g, P, lv, True, levels, s, inner)
    if "posts" in o:      # 자리를 재서 적은 기둥 [(동, 북, 반지름)]. 모양은 구역 파일의 덩어리(west.w_stilts)가 짓고 여기서는 걷는 사람을 막기만 한다
        columns += [dict(p=np.array(q[:2], float), r=q[2], z=(L["z"] - .3, L["z"] + L["h"] - .35), own=True) for q in o["posts"]]; return
    # 기둥: 긴 쪽으로 rows줄, 폭 쪽으로 across개. end 쪽 맨 끝 줄은 V자 기둥이 대신한다
    c = np.array(g.minimum_rotated_rectangle.exterior.coords[:4]); e0, e1 = c[1] - c[0], c[2] - c[1]; o0 = c[0]
    if np.hypot(*e0) < np.hypot(*e1): e0, e1, o0 = e1, -e0, c[1]
    if o.get("end") and np.hypot(*(o0 + e1 / 2 - o["end"])) < np.hypot(*(o0 + e0 + e1 / 2 - o["end"])): o0, e0, e1 = o0 + e0 + e1, -e0, -e1
    U, V = e0 / np.hypot(*e0), e1 / np.hypot(*e1); lu, lv_ = np.hypot(*e0), np.hypot(*e1); rows, across, nv = o.get("rows", max(2, round(lu / 8))), o.get("across", 2), o.get("v", 0); m = 1.3; zt = L["z"] + L["h"] - .35
    for i in range(rows):
        u = m + (lu - 2 * m) * (i + (.5 if not nv else .35)) / rows
        for j in range(across): p = o0 + U * u + V * (m + (lv_ - 2 * m) * j / max(1, across - 1)); columns.append(dict(p=p, r=o.get("r", .35), z=(L["z"] - .3, zt)))
    for j in range(nv):
        p = o0 + U * (lu - 2.2) + V * (m + (lv_ - 2 * m) * j / max(1, nv - 1)); columns.append(dict(p=p, r=.3, z=(L["z"] - .3, zt), v=U * 1.7))


def fence(g, P, lv, piloti, levels, s, inner):
    """트인 자리 g와 방 사이에 서는 벽."""
    rest = g.boundary.difference(P.boundary.buffer(.4)); rest = shapely.ops.linemerge(rest) if rest.geom_type == "MultiLineString" else rest
    for ln in (rest.geoms if hasattr(rest, "geoms") else [rest]):
        c = np.array(ln.simplify(.1).coords)
        for p, q in zip(c[:-1], c[1:]):
            d = (q - p) / np.hypot(*(q - p)); p, q = p - d * .4, q + d * .4
            if not g.contains(Point((p + q) / 2 + np.array([d[1], -d[0]]) * .3)): p, q = q, p
            w = float(np.hypot(*(q - p))); inner.append(dict(i=f"n{len(inner)}", a=p, c=q, L=w, s=s, level=lv, piloti=piloti, F=Frame((p[0], p[1], 0), q - p), bays=bays_on(w, s), gaps={}, low=[], strips=[], holes=[windows_on(w, s, x) if k == lv and not s.get("inner_blank") else [] for k, x in enumerate(levels)]))


def steps(low):
    """겹친 낮은 구간 [(x0, x1, 층수)]을 겹치지 않게 나눈다. 겹친 자리는 낮은 쪽을 따른다."""
    xs = sorted({v for q in low for v in q[:2]}); out = []
    for a, b in zip(xs[:-1], xs[1:]):
        n = min((q[2] for q in low if q[0] < (a + b) / 2 < q[1]), default=None)
        if n is None or b - a < .05: continue
        if out and out[-1][2] == n and abs(out[-1][1] - a) < .05: out[-1] = (out[-1][0], b, n)
        else: out.append((a, b, n))
    return out


def make_spec(b, z0):
    """b: id, outline(동, 북의 고리), floors, kind 또는 use, style, interior. z0 = 터의 높이.
    반환: ring(반시계), levels[{z, h, kind}], edges[{i, a, c, L, F, bays, holes[층]}], door(변 번호, 벽을 따른 자리), top(난간벽 아래), s(값)."""
    s = style_of(b); ring = np.array([(x + 1352., -z - 4300.) for x, z in s["ring"]]) if s.get("ring") else np.asarray(b["outline"], float); P = Polygon(ring)
    if not P.is_valid or P.area < 6: return None
    if not P.exterior.is_ccw: ring = ring[::-1]
    hs = s.get("levels") or [s["f0"]] + [s["fh"]] * (s["floors"] - 1); levels = []; z = z0
    for h in hs:
        lv = dict(h) if isinstance(h, dict) else dict(h=float(h)); lv.setdefault("kind", "normal"); lv["z"] = z; z += lv["h"]; levels.append(lv)
    n = len(ring); edges = []; wide = max(float(np.hypot(*(ring[(i + 1) % n] - ring[i]))) for i in range(n))
    for i in range(n):
        a, c = ring[i], ring[(i + 1) % n]; L = float(np.hypot(*(c - a)))
        if L < .05: continue
        zone = next((q for q in s.get("zones") or [] if (i in q["edges"] if "edges" in q else Polygon(q["poly"]).contains(Point((a + c) / 2)))), None); se = dict(s, **{k: v for k, v in zone.items() if k not in ("poly", "edges")}) if zone else s
        if s.get("gable") and L < min(20., .6 * wide): se = dict(se, level=dict(kind="blank"))      # 창 없는 옆벽
        edges.append(dict(i=i, a=a, c=c, L=L, s=se, F=Frame((a[0], a[1], 0), c - a), bays=bays_on(L, se), gaps={}, low=[], strips=[], holes=[windows_on(L, se, dict(lv, **(se.get("level") or {}))) for lv in levels]))
    longest = max(edges, key=lambda e: e["L"]); own = next((e for e in edges if e["i"] == s.get("door") and s.get("door_at") is not None), None); door = None if s["kind"] == "house" else (own["i"], own["L"] * s["door_at"]) if own else (longest["i"], longest["L"] / 2)
    got = dict(open={}, inner=[], columns=[], pilotis=[], lows=[]); at = {e["i"]: e for e in edges}
    for q in s.get("spans") or []: span(q, at[q["edge"]], levels, at[q["edge"]]["s"])
    for q in s.get("strips") or []:      # 층을 잇는 세로 유리: 층마다 큰 창 하나로 뚫는다(방 안에서도 보인다). 이어 보이게 하는 것은 generic.tower다
        e = at[q["edge"]]; x0, x1 = (v * e["L"] if abs(v) <= 1 else v for v in (q["x0"], q["x1"])); e["strips"].append((x0, x1, q))
        for k, lv in enumerate(levels):
            if k >= q.get("from", 0): e["holes"][k] = [h for h in e["holes"][k] if h[1] < x0 - .1 or h[0] > x1 + .1] + [(x0, x1, lv["z"] + (1. if k == 0 else .25), lv["z"] + lv["h"] - .5)]
    for o in s.get("open") or []: opening(dict(o, piloti=True), Polygon(ring), longest, edges, levels, s, got)
    for o in s.get("low") or []:
        for lv in range(o["floors"], len(levels)): opening(dict(o, level=lv, piloti=False), Polygon(ring), longest, edges, levels, s, got)
    got["open"] = {k: shapely.unary_union([q for q in shapely.get_parts(g) if q.geom_type == "Polygon" and q.area > .05]) for k, g in got["open"].items()}      # 맞닿은 낮은 동끼리 겹치면 넓이 없는 조각이 남는다
    all_ = lambda ok: shapely.unary_union([g for n, g in lows if ok(n)]); lows = got["lows"]; got["lows"] = [(n, p) for n in sorted({n for n, _ in lows}) for g in [all_(lambda m: m == n).difference(all_(lambda m: m < n).buffer(.01))] for p in getattr(g, "geoms", [g]) if p.geom_type == "Polygon" and p.area > 1]
    for lv in range(min([o["floors"] for o in s.get("low") or []], default=len(levels)), len(levels)):
        u = got["open"][lv].buffer(.03, join_style=2).buffer(-.03, join_style=2)
        for g in getattr(u, "geoms", [u]): fence(g, Polygon(ring), lv, False, levels, s, got["inner"])
    for e in edges: e["low"] = steps(e["low"])
    return dict(id=b["id"], **got, code=b.get("code"), s=s, kind=s["kind"], ring=ring, poly=Polygon(ring), z0=z0, levels=levels, top=z, edges=edges, door=door, interior=bool(b.get("interior")))
