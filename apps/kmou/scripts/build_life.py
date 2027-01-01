"""살아 있는 캠퍼스의 자료: 달리는 차의 차로, 사람이 걷는 길과 앉는 자리, 배의 물길과 배·갈매기·등대의 원형, 깃대, 실습선의 등.

실행: ../.venv/bin/python -I scripts/build_life.py [traffic people sea]   (build_ground, build_trees, build_props, build_ships 다음)   다음: node scripts/pack.mjs campus traffic && node scripts/pack.mjs life
읽는 것: campus/osm/{roads,buildings,coast,landuse,tags}.json, campus/inventory.json, work/raw/campus/props.raw(가로등, 벤치, 주차된 차), work/raw/vegetation/plants.raw(가로수)
쓰는 것: work/raw/campus/traffic.raw   lane_pos i16x4(three 좌표 x, z, 높이에 scale을 곱한 값. 높이는 그려진 땅의 면에서 읽는다). 머리말 lanes[{n, speed, next}], zones[[차로, 시작, 끝(m), 상대 차로, 시작, 끝]]
         work/raw/life/sea.raw   배의 원형 k_(pos, nrm, col: 넷째 값 40 = 선체색을 받는 자리, 80 = 등, 120 = 선실의 창), 물길 route_xz. 머리말 groups, routes, anchored, lights(등대), poles(깃대), lamps(갑판등), ports(둥근 창), riding(정박등)
         work/raw/life/ways.raw   걷는 길 way i16x4(차로와 같은 꼴). 머리말 routes[{n, closed}], stand[무리마다 [x, z, 높이, 방위]들], sit[벤치마다 x, z, 높이, 방위]
         work/raw/life/people.raw(중간, 먼 단계), people_near.raw(가까운 단계)   사람 i의 단계 l이 m<i>l<l>_(pos i16x4 = 자리 x 32767/span, nrm의 넷째 값 = 종류 + 무늬 x 16, col = 색의 제곱근과 가림, bone, wt = 붙은 뼈 넷과 무게). 머리말 bones, joints, people
좌표를 따로 적지 않은 것은 three 좌표(x = 동, z = 남)다. 차의 길은 OSM의 찻길이고 속도와 차의 수는 연출값이다.
"""
import json
import math
import sys
from pathlib import Path

sys.path[:0] = [str(Path(__file__).resolve().parent / "lib"), str(Path(__file__).resolve().parent / "kit"), str(Path(__file__).resolve().parent)]
import numpy as np
import shapely
from rotary import ISLAND, ONEWAY, TOWER
from shapely.geometry import LineString, Point, Polygon, box
from webfmt import E0, N0, RAW, ROOT, TYPES, Writer

J = lambda n: json.loads((ROOT / f"campus/osm/{n}.json").read_text()); poly = lambda o, h=(): Polygon(o, h).buffer(0)
xz = lambda P: np.column_stack([np.asarray(P)[:, 0] - E0, -(np.asarray(P)[:, 1] - N0)])      # 로컬(동, 북) -> three의 x, z
SCALE, HIGH = 16, 128                        # 길의 점을 담는 눈금: 자리 1/16m, 높이 1/128m


def read_raw(path):
    """webfmt.Writer가 쓴 .raw를 읽는다. 반환: 머리말, {이름: 배열}"""
    b = Path(path).read_bytes(); n = int.from_bytes(b[4:8], "little"); head = json.loads(b[8:8 + n]); out = {}
    for s in head["sections"]: a = np.frombuffer(b, TYPES[s["type"]], s["count"] * s["comps"], 8 + n + s["off"]); out[s["name"]] = a.reshape(-1, s["comps"]) if s["comps"] > 1 else a
    return head, out


class Ground:
    """그려진 땅(work/raw/campus/ground.raw)의 높이. 걷기에 쓰는 2m 격자는 비탈에서 그려진 면과 한 뼘까지 어긋나 바퀴와 발이 묻힌다."""

    def __init__(self):
        _, d = read_raw(RAW / "campus/ground.raw"); V = d["s_pos"]; T = d["s_idx"].reshape(-1, 3); A = V[T]; n = np.cross(A[:, 1] - A[:, 0], A[:, 2] - A[:, 0]); self.A = A[np.abs(n[:, 1]) > .3 * np.linalg.norm(n, axis=1)].astype("f8"); self.tree = shapely.STRtree(shapely.polygons(self.A[:, :, [0, 2]]))

    def __call__(self, P):
        """P = three의 x, z. 반환: 높이. 면이 없는 자리는 NaN"""
        P = np.asarray(P, "f8"); q, t = self.tree.query(shapely.points(P), predicate="intersects"); a, b, c = (self.A[t, k] for k in range(3)); d = lambda u, v: u[:, 0] * v[:, 1] - u[:, 1] * v[:, 0]; e0, e1, w_ = (b - a)[:, [0, 2]], (c - a)[:, [0, 2]], P[q] - a[:, [0, 2]]; D = d(e0, e1); u, v = d(w_, e1) / D, d(e0, w_) / D
        y = a[:, 1] + u * (b - a)[:, 1] + v * (c - a)[:, 1]; out = np.full(len(P), -np.inf); np.maximum.at(out, q, y); out[np.isinf(out)] = np.nan; return out


def world():
    """길, 건물, 캠퍼스(해양대 시설의 둘레)를 한 번에 읽는다."""
    B = J("buildings")["buildings"]; inv = json.loads((ROOT / "campus/inventory.json").read_text())["facilities"]; ids = {i for f in inv if f["zone"] == "campus" for i in (f["osm"] or [])}; C = J("coast")
    # 기둥만 선 1층(자리를 재서 적은 것)은 차가 지날 수 있다. 기둥은 막는다
    opens = [o for f in inv for st in [f.get("style") or {}, *(f.get("styles") or {}).values()] for o in st.get("open") or [] if o["level"] == 0 and "posts" in o]; under = shapely.unary_union([poly(o["poly"]).buffer(.05) for o in opens]).difference(shapely.unary_union([Point(q[:2]).buffer(q[2]) for o in opens for q in o["posts"]]))
    return dict(roads=J("roads")["roads"], tags=dict(J("tags"), oneway={**J("tags")["oneway"], **ONEWAY}), built=shapely.unary_union([poly(b["outline"]) for b in B] + [Point(TOWER).buffer(4.9), Point(ISLAND).buffer(8.5)]).difference(under),      # 앵커탑의 단과 로터리 섬도 비켜 간다
                campus=shapely.unary_union([poly(b["outline"]) for b in B if b["id"] in ids]).buffer(60), inv=inv, by={b["id"]: b for b in B},
                land=shapely.unary_union([poly(q["ext"], q["holes"]) for q in C["land"]] + [poly(q["ext"], q["holes"]) for s in C["structures"] for q in s["polys"]]))


def parked(props):
    """주차된 차의 자리를 네모로(로컬 동, 북)."""
    head, data = props; out = []
    for k, p in enumerate(head["protos"]):
        for x, _, z, a in data.get(f"inst{k}_xf", []) if p.get("car") else []: c, s = np.cos(a), np.sin(a); out.append(Polygon([(x + E0 + c * u - s * v, -z + N0 + s * u + c * v) for u, v in ((-2.35, -.93), (2.35, -.93), (2.35, .93), (-2.35, .93))]))
    return out


def traffic(w, props):
    from roadnet import bus_loop, network
    lots = shapely.unary_union(parked(props)); region = box(E0 - 1500, N0 - 1100, E0 + 700, N0 + 1000); shut = w["built"]
    while True:
        lanes, zones, drop = network(w["roads"], w["tags"]["oneway"], region, w["campus"], shut); tight = [z for z in zones if lanes[z[0]]["node"] < 0 and lanes[z[3]]["node"] < 0 and z[2] - z[1] > 20]
        if not tight: break
        # 마주 오는 두 차로가 길게 겹치는 좁은 길(자료의 길 두 줄이 붙어 있다)은 서로 비켜 갈 수 없어 막힌다. 그 길은 쓰지 않는다
        z = tight[0]; shut = shut.union(LineString(lanes[z[3]]["pts"]).interpolate((z[4] + z[5]) / 2).buffer(.3))
    # 차 폭의 반을 뺀 틈이 0보다 작으면 건물이나 주차된 차를 스친다
    gap = lambda g: min(LineString(q["pts"]).distance(g) for q in lanes) - .93; near = gap(w["built"]), gap(lots)
    if min(near) < 0: raise SystemExit(f"차로가 건물이나 주차된 차를 스친다: {near}")
    G = Ground(); P = []
    for q in lanes:
        p = xz(q["pts"]); y = G(p); ok = ~np.isnan(y)
        if not ok.any(): raise SystemExit("땅이 없는 자리를 지나는 차로가 있다")
        i = np.arange(len(p)); P.append(np.array(LineString(np.column_stack([p, np.interp(i, i[ok], y[ok])])).coords)); keep = [0]      # 평면에서 2cm, 높이로 1cm 안에서 점을 줄인다
        for k in range(1, len(p) - 1):
            a, b, c = P[-1][keep[-1]], P[-1][keep[-1] + 1:k + 1], P[-1][k + 1]; t = np.hypot(*(b - a)[:, :2].T) / max(1e-9, np.hypot(*(c - a)[:2])); e = b - (a + (c - a) * t[:, None])
            if np.hypot(e[:, 0], e[:, 1]).max() > .02 or np.abs(e[:, 2]).max() > .01: keep.append(k)
        P[-1] = P[-1][keep + [len(p) - 1]]
    # 안의 차 수를 묶어 두는 차로들(앵커탑의 고리). 꽉 차면 서로 물려 영영 선다
    rings = [[i for i, q in enumerate(lanes) if LineString(q["pts"]).hausdorff_distance(Point(TOWER)) < 17]]
    hq = next(f for f in w["inv"] if f["id"] == "A3"); loop, halts, tour = bus_loop(lanes, poly(w["by"][hq["osm"][0]]["outline"]).centroid.coords[0], [(q["x"], q["y"]) for q in J("points")["bus_stops"]], w["campus"])
    W = Writer(kind="traffic", scale=[SCALE, HIGH], lanes=[dict(n=len(p), speed=q["speed"], next=q["next"]) for p, q in zip(P, lanes)], zones=zones, rings=rings, bus=dict(lanes=loop, stops=halts)); a = np.concatenate(P); print("버스 노선", round(tour), "m, 정류장", halts)
    W.add("lane_pos", np.round(np.column_stack([a[:, :2] * SCALE, a[:, 2] * HIGH, np.zeros(len(a))])).astype("<i2")).save(RAW / "campus/traffic.raw"); print("차로", len(lanes), "(버린 이음", drop, ") 스치는 구간", len(zones), "점", len(a), "길이 km", round(sum(LineString(p[:, :2]).length for p in P) / 1000, 1), "건물까지", round(near[0], 2), "주차된 차까지", round(near[1], 2))


def ships_raw():
    """부산 3D가 직접 만든 배의 원형(항만 부품) 가운데 쓸 것만: 컨테이너선, 어선, 예인선. 단계 둘씩. 반환: 정점들과 [{name, base(길이, 폭), start, count, lod}]"""
    b = (ROOT.parent / "data/work/web/raw/traffic/ships.raw"); head, d = read_raw(b); out, V, I, n = [], [], [], 0
    for g in head["k_groups"]:
        if g["name"] not in ("container_ship", "fishing_boat", "tug"): continue
        idx = d["k_idx"].ravel()[g["start"]:g["start"] + g["count"]]; v, inv = np.unique(idx, return_inverse=True); out.append(dict(name=g["name"], lod=g["lod"], base=g["base"], start=sum(map(len, I)), count=len(idx))); V.append(v); I.append(inv.ravel() + n); n += len(v)
    v = np.concatenate(V); C = d["k_col"][v].copy(); C[np.abs((C[:, :3] / 255.) ** 2 - (.03, .045, .05)).max(1) < .003, 3] = 120      # 선실의 창
    return d["k_pos"][v], d["k_nrm"][v], C, np.concatenate(I), out


# 물길(three 좌표의 x, z). 항로표지 사이를 표지의 규칙대로 지난다: 들어올 때 붉은 등은 오른쪽, 초록 등은 왼쪽. 배의 종류, 크기, 빠르기, 시각은 연출값이다
# 들고 나는 큰 배는 서로 왼쪽을 보며(저마다 물길의 오른쪽으로) 비켜 간다. 배는 서로를 모르고 저마다의 때로 돌므로 물길끼리 만나면 언젠가 겹친다. sea()가 틈을 검사한다
# 이름, 길이, 폭, 빠르기(m/s), 닫힌 고리인지, 점들
ROUTES = [
    ("container_ship", 190., 29., 5.2, False, [(9800, 3900), (5200, 2200), (2650, 300), (1400, -610), (840, -1045), (330, -1360), (-150, -1650), (-500, -1960), (-820, -2650), (-1000, -4300), (-1150, -7600)]),
    ("container_ship", 152., 24., 5.0, False, [(-1500, -7200), (-1350, -4300), (-1130, -2700), (-780, -2050), (-330, -1660), (420, -1190), (890, -855), (1360, -440), (2230, 440), (4300, 2900), (7400, 7000)]),
    ("tug", 28., 9., 4.4, True, [(-420, -560), (-160, -860), (200, -960), (420, -860), (360, -600), (60, -500), (-180, -480)]),
    ("fishing_boat", 14., 4., 5.6, True, [(-430, 640), (120, 760), (900, 800), (1900, 1250), (2700, 2000), (2300, 2500), (1300, 1700), (500, 1150), (-150, 900), (-470, 780)]),
    ("fishing_boat", 12., 3.4, 4.8, True, [(760, 180), (1180, 110), (1560, 260), (1860, 580), (1900, 900), (1500, 850), (1050, 640), (770, 420)]),
    ("fishing_boat", 16., 4.4, 5.2, True, [(590, -480), (1040, -400), (1170, -480), (1010, -600), (770, -710), (560, -660)]),
]
# 외항 묘박지에 닻을 내린 배: 이름, 길이, 폭, x, z, 방위(라디안). 자리는 연출값이다
ANCHORED = [("container_ship", 210., 31., 3300, 3700, .5), ("container_ship", 175., 27., 4900, 2700, .62), ("container_ship", 160., 25., 1500, 4600, .42), ("container_ship", 230., 33., 6200, 4400, .55), ("tug", 30., 9., 2500, 2900, .48)]


def spline(P, closed, step=24.):
    """모난 물길을 부드러운 곡선으로."""
    from scipy.interpolate import CubicSpline
    P = np.array(P + P[:1] if closed else P, float); t = np.r_[0, np.cumsum(np.sqrt(np.hypot(*np.diff(P, axis=0).T)))]; f = CubicSpline(t, P, bc_type="periodic" if closed else "natural"); q = f(np.linspace(0, t[-1], 4000)); s = np.r_[0, np.cumsum(np.hypot(*np.diff(q, axis=0).T))]; u = np.linspace(0, s[-1], int(s[-1] / step) + 1); return np.column_stack([np.interp(u, s, q[:, k]) for k in (0, 1)])


def poles(w):
    """깃대: 대학본부 앞 셋(자리는 추정)과 실습선 고물 하나씩(실제 배의 관행). 반환: [{x, z, y(깃대 밑의 높이. 없으면 땅), h, flag, size(가로 m), face(깃발이 날리는 방위는 화면의 바람이 정한다)}]"""
    import build_ships as S
    from ship_specs import SPECS, rim
    hq = next(f for f in w["inv"] if f["id"] == "A3"); P = poly(w["by"][hq["osm"][0]]["outline"]); roads = [LineString([p[:2] for p in pts]) for r in w["roads"] if r["kind"] in ("residential", "unclassified", "tertiary") for pts in r["pts"] if len(pts) > 1]
    # 본부에서 가장 가까운 찻길 쪽 마당에 나란히 세운다. 건물에서 7m, 길에서 5m 넘게 떨어진 자리만 찾는다
    c = P.centroid; best = None
    for a in np.linspace(0, 2 * np.pi, 72, endpoint=False):
        d = np.array([np.cos(a), np.sin(a)]); edge = LineString([c, (c.x + d[0] * 80, c.y + d[1] * 80)]).intersection(P.boundary)
        if edge.is_empty: continue
        r = max(Point(q).distance(c) for g in (edge.geoms if hasattr(edge, "geoms") else [edge]) for q in g.coords); q = np.array([c.x, c.y]) + d * (r + 8); n = np.array([-d[1], d[0]]); line = LineString([q - n * 2.6, q + n * 2.6]); road = min(L.distance(line) for L in roads)
        if w["built"].distance(line) < 7 or road < 6: continue
        if best is None or road < best[0]: best = (road, q, n)
    _, q, n = best; out = [dict(x=q[0] + n[0] * k * 2.4 - E0, z=-(q[1] + n[1] * k * 2.4 - N0), h=h, flag=f, size=s) for k, h, f, s in ((0, 10.5, "korea", 2.7), (1, 9.6, "school", 2.4))]
    for s, F, quay in S.berths():
        o = F.p(-.3, 0, 0); out.append(dict(x=o[0] - E0, z=-(o[1] - N0), y=round(rim(SPECS[s["name"]], s["L"], 0.), 2), h=4.2, flag="korea", size=2.4, lean=[float(-F.X[0]), float(F.X[1])]))      # 고물의 깃대는 뒤로 조금 눕는다
    return [{k: (round(float(v), 2) if isinstance(v, (int, float, np.floating)) else v) for k, v in p.items()} for p in out]


def moored(land, count=6):
    """작은 물양장의 뜬 다리 가지 옆에 묶은 배. 위성 사진에서 작은 배들이 매여 있는 것을 봤고, 자리와 모양은 추정이다. 다리, 뭍, 서로와 겹치지 않는 자리만 쓴다. 불을 켜지 않고 제자리에서 흔들리기만 한다."""
    from cover import COVER
    dock = shapely.unary_union([LineString(s).buffer(1.1, cap_style="flat") for s in COVER["pontoon"]["strips"]]); taken, out = [], []
    for t in (.3, .72):
        for a, b in COVER["pontoon"]["strips"][1:]:
            for side in (1, -1):
                L = round(6.8 + (len(taken) * 1.7) % 2.4, 1); wide = 4.38 * L / 14; a_, b_ = np.array(a, float), np.array(b, float); d = (b_ - a_) / np.hypot(*(b_ - a_)); n = np.array([-d[1], d[0]]) * side; c = a_ + (b_ - a_) * t + n * (1.1 + wide / 2 + .35)
                hull = Polygon([c + d * u * L / 2 + n * v * wide / 2 for u, v in ((-1, -1), (1, -1), (1, 1), (-1, 1))])
                if len(out) >= count or hull.intersects(dock) or hull.distance(land) < .8 or any(hull.distance(q) < .6 for q in taken): continue
                taken.append(hull); out.append(dict(kind="fishing_boat", length=L, beam=round(wide, 1), x=round(float(c[0] - E0), 1), z=round(float(N0 - c[1]), 1), yaw=round(math.atan2(d[1], d[0]), 2), moored=True))
    return out


def deck_lamps():
    """실습선의 밤: 갑판등과 돛대의 등(배의 형상이 정한 자리), 현측의 둥근 창. 반환: 등 [x, y, z, 세기], 둥근 창 [x, y, z, 바깥 x, 바깥 z], 정박등 [x, y, z]"""
    import build_ships as S
    from mesh import Mesh
    from ship import ship
    lamps, ports, riding = [], [], []
    for s, F, quay in S.berths():
        L, B = s["L"], s["B"]; g = ship(Mesh(), F, L, B, s["name"], quay=quay); out = lambda p, *more: [round(float(p[0] - E0), 2), round(float(p[2]), 2), round(float(N0 - p[1]), 2), *more]
        lamps += [out(p, p[3]) for p in g["shine"]]; riding += [out(p) for p in g["masts"]]
        ports += [[*out(p), round(float(n[0]), 3), round(float(-n[1]), 3)] for p, n in g["ports"]]
    return lamps, ports, riding


def sea(w, props):
    P, N, C, I, G = ships_raw(); land = shapely.unary_union([Polygon(xz(q["ext"])).buffer(0) for q in J("coast")["land"]] + [Polygon(xz(q["ext"])).buffer(0) for s in J("coast")["structures"] for q in s["polys"]]); routes, pts = [], []
    for name, L, B, v, closed, q in ROUTES:
        p = spline(q, closed); d = min(LineString(p).distance(land), 1e9) - B / 2
        if d < 25: raise SystemExit(f"{name} 물길이 뭍에 너무 가깝다: {d:.0f}m")
        routes.append(dict(kind=name, length=L, beam=B, speed=v, closed=closed, n=len(p))); pts.append(p); print("물길", name, "길이 km", round(LineString(p).length / 1000, 1), "뭍까지 m", round(d))
    way = [LineString(np.vstack([p, p[:1]]) if r["closed"] else p) for r, p in zip(routes, pts)]
    for i, a in enumerate(way):
        for j, b in enumerate(way[:i]):
            d = a.distance(b) - (routes[i]["beam"] + routes[j]["beam"]) / 2
            if d < 45: raise SystemExit(f"{i}번과 {j}번 물길이 너무 가깝다: {d:.0f}m")
        for k in ANCHORED:
            d = a.distance(Point(k[3], k[4])) - (k[1] + routes[i]["beam"]) / 2
            if d < 45: raise SystemExit(f"{i}번 물길이 닻을 내린 배에 너무 가깝다: {d:.0f}m")
    lights = []; ground, gd = read_raw(RAW / "global/shade.raw"); n = ground["size"]; H = np.cumsum((gd["ground"][:n * n].astype(int) | gd["ground"][n * n:].astype(int) << 8).reshape(n, n), axis=1) % 65536 / ground["ground"]["scale"]
    for q in w["tags"]["lights"]:
        x, z = q["x"] - E0, -(q["y"] - N0); i, j = int((z + 2048) / 2), int((x + 2048) / 2); y = float(H[i, j]) if 0 <= i < n and 0 <= j < n else 0.; lights.append(dict(id=q["id"], x=round(x, 1), z=round(z, 1), y=round(y, 1), h=q["height"], type=q["type"], color=q["color"], character=q["character"], group=q["group"], period=q["period"]))
    lamps, ports, riding = deck_lamps(); W = Writer(kind="sea", groups=G, routes=routes, anchored=[dict(kind=a[0], length=a[1], beam=a[2], x=a[3], z=a[4], yaw=a[5]) for a in ANCHORED] + moored(w["land"]), lights=lights, poles=poles(w), lamps=lamps, ports=ports, riding=riding)
    W.add("k_pos", P.astype("<f4")).add("k_nrm", N.astype("i1")).add("k_col", C.astype("u1")).add("k_idx", I.astype("<u4"), "index").add("route_xz", np.round(np.concatenate(pts)).astype("<i2"), "raw").save(RAW / "life/sea.raw"); print("배의 삼각형", len(I) // 3, "등대와 표지", len(lights), "깃대", len(W.meta["poles"]), "갑판등", len(lamps), "둥근 창", len(ports))


def push(P, tree, R, body, closed):
    """길의 점들을 가까운 장애물(나무, 등, 벤치) 밖으로 밀고 고르게 편다. 끝까지 닿는 점은 그대로 남아 뒤에서 잘린다."""
    from scipy.ndimage import gaussian_filter1d
    for k in range(60):
        d, i = tree.query(P); need = R[i] + body - d; m = need > 0
        if not m.any(): break
        v = P[m] - tree.data[i[m]]; P[m] += v / np.maximum(np.hypot(*v.T)[:, None], 1e-6) * (need[m] + .03)[:, None]
        if k % 3 == 2: P = gaussian_filter1d(P, 1.6, axis=0, mode="wrap" if closed else "nearest")
    return P


def people(w, props):
    """사람이 걷는 길과 서고 앉는 자리, 사람의 원형.
    걷는 길: 찻길의 가장자리에서 2.1m 나간 보도(찻길을 부풀린 테두리라 길을 건너지 않고 한 구획을 돈다)와 보행로의 둘레. 나무, 가로등, 벤치, 건물, 물을 비켜 간다. 자리는 모두 추정이다."""
    import person as H
    from scipy.spatial import cKDTree
    zone = w["campus"].buffer(20); head, data = props; plants = read_raw(RAW / "vegetation/plants.raw")[1]; spots, bench = [], []
    for k, p in enumerate(head["protos"]):
        xf = data.get(f"inst{k}_xf")
        if xf is None or p.get("car"): continue
        r = dict(lamp_tall=.16, lamp_globe=.12, bench=.0, shelter=0.).get(p["name"], .1)
        for x, _, z, a in xf:
            if p["name"] == "bench": bench.append((x, z, a)); spots += [(x + np.sin(a) * t, z + np.cos(a) * t, .30) for t in (-.6, -.2, .2, .6)]
            elif p["name"] == "shelter": spots += [(x + np.cos(a) * u + np.sin(a) * v, z - np.sin(a) * u + np.cos(a) * v, .35) for u in (-.7, .0, .7) for v in (-1.9, -1, 0, 1, 1.9)]
            else: spots.append((x, z, r))
    spots += [(x, z, .30) for x, _, z, _ in plants["s_pos"]] + [(p["x"], p["z"], .35) for p in poles(w)]; O = np.array(spots); tree = cKDTree(O[:, :2])
    drive = [(r, LineString([p[:2] for p in pts])) for r in w["roads"] for pts in r["pts"] if len(pts) > 1 and not r["bridge"] and zone.intersects(LineString([p[:2] for p in pts]))]; car = [(r["width"] / 2, L) for r, L in drive if r["kind"] not in ("footway", "path", "steps", "pedestrian", "track")]; foot = [L for r, L in drive if r["kind"] in ("footway", "path", "pedestrian")]
    asphalt = shapely.unary_union([L.buffer(h + .25) for h, L in car]); block = shapely.unary_union([w["built"].buffer(.55)] + [q.buffer(.4) for q in parked(props)]); dry = w["land"].buffer(-1.6)
    rings = [r for g in ([shapely.unary_union([L.buffer(h + 2.1, join_style="round") for h, L in car])] + [shapely.unary_union([L.buffer(.55) for L in foot])]) for q in getattr(g, "geoms", [g]) for r in (q.exterior, *q.interiors)]; G = Ground(); routes, out = [], []
    for ring in rings:
        n = int(ring.length / .5)
        if n < 40: continue
        P = xz([ring.interpolate(i / n, normalized=True).coords[0] for i in range(n)]); P = push(P.copy(), tree, O[:, 2], .32, True); E = np.column_stack([P[:, 0] + E0, N0 - P[:, 1]]); q = shapely.points(E); d, i = tree.query(P); y = G(P)
        ok = shapely.contains(dry, q) & ~shapely.contains(block, q) & ~shapely.contains(asphalt, q) & (d > O[i, 2] + .24) & shapely.contains(zone, q) & ~np.isnan(y); ok &= np.abs(np.gradient(np.nan_to_num(y))) < .16
        runs = [np.arange(n)] if ok.all() else [np.array([(k + s_) % n for k in range(m_)]) for s_, m_ in (lambda b: [(int(a), int((np.concatenate([ok, ok])[a:a + n] == 0).argmax())) for a in np.nonzero(b & ~np.roll(b, 1))[0]])(ok)]
        for r in runs:
            if len(r) < 60: continue      # 30m보다 짧은 토막은 왔다 갔다 하는 것이 눈에 띈다
            a = np.column_stack([P[r], y[r]]); keep = [0]
            for k in range(1, len(a) - 1):
                b = a[keep[-1] + 1:k + 1]; c0, c1 = a[keep[-1]], a[k + 1]; t = np.hypot(*(b - c0)[:, :2].T) / max(1e-9, np.hypot(*(c1 - c0)[:2])); e = b - (c0 + (c1 - c0) * t[:, None])
                if np.hypot(e[:, 0], e[:, 1]).max() > .03 or np.abs(e[:, 2]).max() > .012: keep.append(k)
            a = a[keep + [len(a) - 1]]
            if len(r) == n: a = np.vstack([a, a[:1]])
            routes.append(dict(n=len(a), closed=len(r) == n)); out.append(a)
    # 서서 이야기하는 무리와 혼자 선 사람: 걷는 길에서 1.3m 넘게 비켜 건물 둘레의 포장과 잔디 가장자리에
    lines = shapely.unary_union([LineString(np.column_stack([a[:, 0] + E0, N0 - a[:, 1]])) for a in out]); rng = np.random.default_rng(23); doors = shapely.unary_union([poly(b["outline"]) for i, b in w["by"].items() if i in {k for f in w["inv"] if f["zone"] == "campus" and f["interior"] for k in f["osm"] or []}]); stand = []
    x0, y0, x1, y1 = w["campus"].bounds; taken = []
    for _ in range(60000):
        if len(stand) >= 40: break
        p = Point(rng.uniform(x0, x1), rng.uniform(y0, y1)); d = doors.distance(p)
        if not 1.8 < d < 14 or lines.distance(p) < 1.7 or lines.distance(p) > 9 or asphalt.distance(p) < 1.3 or block.distance(p) < .9 or not dry.contains(p) or any(p.distance(q) < 28 for q in taken): continue
        c = np.array([p.x - E0, N0 - p.y]); n = int(rng.choice([1, 2, 3, 4], p=[.3, .36, .22, .12])); r = 0. if n == 1 else .42 + .13 * n; a0 = rng.uniform(0, 6.28); S = []
        for k in range(n): a = a0 + 2 * np.pi * k / max(n, 1) + rng.normal(0, .12); S.append((c[0] + np.cos(a) * r, c[1] + np.sin(a) * r, np.arctan2(np.sin(a), -np.cos(a)) + rng.normal(0, .12)))      # 가운데를 본다
        S = np.array(S); d, i = tree.query(S[:, :2]); y = G(S[:, :2])
        if (d < O[i, 2] + .4).any() or np.isnan(y).any() or np.ptp(y) > .12: continue
        taken.append(p); stand.append([[round(float(v), 2) for v in (*q[:2], h, q[2])] for q, h in zip(S, y)])
    campus = [(x, z, a) for x, z, a in bench if w["campus"].contains(Point(x + E0, N0 - z))]; y = G([(x, z) for x, z, _ in campus]); sit = [[round(float(v), 2) for v in (x, z, h, a)] for (x, z, a), h in zip(campus, y) if not np.isnan(h)]
    W = Writer(kind="people", scale=[SCALE, HIGH], routes=routes, stand=stand, sit=sit); a = np.concatenate(out); W.add("way", np.round(np.column_stack([a[:, :2] * SCALE, a[:, 2] * HIGH, np.zeros(len(a))])).astype("<i2")).save(RAW / "life/ways.raw")
    print("걷는 길", len(routes), "길이 m", round(sum(np.hypot(*np.diff(q[:, :2], axis=0).T).sum() for q in out)), "고리", sum(r["closed"] for r in routes), "점", len(a), "| 선 무리", len(stand), "사람", sum(map(len, stand)), "| 벤치", len(sit))
    # 원형: 가까운 단계는 따로 담는다. 작은 그림을 쓰는 화질(낮음, 중간)은 받지 않는다
    from concurrent.futures import ProcessPoolExecutor
    with ProcessPoolExecutor(4) as ex: made = list(ex.map(bodies, range(len(H.PEOPLE))))
    for name, levels in (("people", (1, 2)), ("people_near", (0,))):
        W = Writer(kind="people", bones=H.BONES, joints=[[round(float(v), 4) for v in H.JOINTS[b]] for b in H.BONES], span=BODY, people=[dict(name=q["name"], fem=q["fem"], style=q["style"], bag=bool(q["bag"]), coat=q["wear"] == "coat", uniform=q["style"] == 4) for q, _ in made], levels=len(levels))
        for i, (_, L) in enumerate(made):
            for l, k in enumerate(levels):
                P, N, C, K, B, w_, T = L[k]; u = np.round(w_ * 255).astype(int); u[:, 0] += 255 - u.sum(1); pre = f"m{i}l{l}"
                W.add(f"{pre}_pos", np.round(np.column_stack([P / BODY * 32767, np.zeros(len(P))])).astype("<i2")).add(f"{pre}_nrm", np.column_stack([np.round(N * 127), K[:, 0] + K[:, 1] * 16]).astype("i1")).add(f"{pre}_col", np.round(np.column_stack([np.sqrt(C[:, :3]), C[:, 3]]) * 255).astype("u1")).add(f"{pre}_bone", B).add(f"{pre}_wt", u.astype("u1")).add(f"{pre}_idx", T.ravel().astype("<u4"), "index")
        W.save(RAW / f"life/{name}.raw")
    print("사람", [(q["name"], [len(l[6]) for l in L]) for q, L in made])


BODY = 2.                                    # 사람의 자리를 담는 범위(m): i16의 끝이 2m
LEVELS = (3600, 1050, 260)                   # 단계마다의 삼각형 수


def bodies(i):
    import person as H
    return H.build(i, LEVELS, ROOT)


if __name__ == "__main__":
    todo = sys.argv[1:] or ["traffic", "people", "sea"]; w = world(); props = read_raw(RAW / "campus/props.raw")
    for name in todo: globals()[name](w, props)
