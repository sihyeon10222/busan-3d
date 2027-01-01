"""찻길의 그물에서 차가 따라갈 차로를 만든다: 길마다 진행 방향의 오른쪽 차로, 갈림길마다 차로 끝과 다음 차로를 잇는 굽은 길.

좌표는 로컬 m(동, 북). 우측통행이다. 막다른 길은 뺀다(차를 제자리에서 돌리지 않으려고). 남은 것 가운데 어디서든 어디로든 갈 수 있는 가장 큰 덩어리만 쓴다.
"""
import math
from collections import defaultdict

import networkx as nx
import numpy as np
from scipy.ndimage import gaussian_filter1d
from scipy.spatial import cKDTree
from shapely.geometry import LineString, Point

STEP = 1.5                 # 차로의 점 간격(m)
CLOSE = 2.3                # 두 차로의 가운데 줄이 이보다 가까우면 서로 스친다(차 폭 1.85m, 버스 2.5m)
SPEED = dict(service=4., residential=5.6, living_street=5., unclassified=7.5, tertiary=8., secondary=11., tertiary_link=6., secondary_link=7., motorway_link=8., trunk_link=8., primary_link=8.)


def resample(P, step=STEP):
    s = np.r_[0, np.cumsum(np.hypot(*np.diff(P, axis=0).T))]; n = max(2, int(round(s[-1] / step)) + 1); t = np.linspace(0, s[-1], n); return np.column_stack([np.interp(t, s, P[:, k]) for k in (0, 1)])


def smooth(P, sigma=2.2):
    """꺾인 자리를 둥글린다. 양 끝은 그대로 둔다."""
    if len(P) < 5: return P
    a = np.concatenate([2 * P[0] - P[8:0:-1], P, 2 * P[-1] - P[-2:-10:-1]]) if len(P) > 9 else np.pad(P, ((8, 8), (0, 0)), "edge"); q = gaussian_filter1d(a, sigma, axis=0)[8:8 + len(P)]; w = np.clip(np.minimum(np.arange(len(P)), np.arange(len(P))[::-1]) / 4, 0, 1)[:, None]; return P * (1 - w) + q * w


def right(P):
    """점마다 진행 방향의 오른쪽 단위 벡터(동, 북)."""
    d = np.gradient(P, axis=0); d /= np.maximum(np.hypot(*d.T)[:, None], 1e-9); return np.column_stack([d[:, 1], -d[:, 0]])


def lane_offset(width, one):
    """길 가운데에서 차로 가운데까지(m). 넓은 길은 바깥 차로를 쓴다."""
    if one: return 0. if width < 9 else width / 4
    return float(np.clip(width / 4, 1.35, 1.9)) if width < 10 else width * 3 / 8


def bus_loop(lanes, inside, stops, campus, reach=(500, 1900)):
    """버스가 도는 고리: 캠퍼스 안의 종점(inside에 가장 가까운 차로)에서 캠퍼스 밖의 가장 먼 정류장까지 갔다가 돌아오는 가장 짧은 길. 좁은 길은 될 수 있으면 피한다. 실제 노선이 아니다.
    반환: 차로의 차례와 정류장 둘(차례에서의 자리, 앞 범퍼가 설 곳)."""
    L = [LineString(q["pts"]) for q in lanes]; G = nx.DiGraph()
    for i, q in enumerate(lanes):
        for j in q["next"]: G.add_edge(i, j, w=L[j].length * (5 if lanes[j].get("width", 9) < 5 else 1))
    long = [i for i, q in enumerate(lanes) if q["node"] < 0 and L[i].length > 20 and q["width"] >= 5]; at = lambda p: min(long, key=lambda i: L[i].distance(Point(p))); a = at(inside); far = nx.single_source_dijkstra_path_length(G, a, weight="w")
    ends = [(p, at(p)) for p in stops if not campus.buffer(190).contains(Point(p))]; ends = [(far[i], p, i) for p, i in ends if i in far and L[i].distance(Point(p)) < 12 and reach[0] < far[i] < reach[1]]
    if not ends: raise SystemExit("버스가 갈 정류장이 없다")
    _, p, e = max(ends); go, back = nx.dijkstra_path(G, a, e, weight="w"), nx.dijkstra_path(G, e, a, weight="w"); loop = go + back[1:-1]; front = lambda i, q: round(float(min(max(L[i].project(Point(q)) + 5, 14), L[i].length - 3)), 1)
    return loop, [dict(i=0, s=front(a, inside)), dict(i=len(go) - 1, s=front(e, p))], sum(L[i].length for i in loop)


def network(roads, oneway, region, campus, blocked):
    """roads = campus/osm/roads.json의 길들, region 안의 것만(주차장 통로 같은 service는 campus 안의 것만), blocked = 차로가 닿으면 안 되는 것(건물). 반환: 차로 [{pts, speed, next, node(갈림길이면 번호, 길이면 -1)}], 스치는 구간 [[차로, 시작, 끝(m), 상대 차로, 시작, 끝]], 버린 이음의 수"""
    key = lambda p: (round(p[0] * 5), round(p[1] * 5)); G = nx.MultiGraph(); at = {}
    for r in roads:
        if r["kind"] not in SPEED or r["bridge"]: continue
        for pts in r["pts"]:
            q = [p[:2] for p in pts]
            if len(q) < 2 or not region.intersects(LineString(q)) or (r["kind"] == "service" and not campus.intersects(LineString(q))): continue
            for a, b in zip(q[:-1], q[1:]):
                ka, kb = key(a), key(b)
                if ka == kb: continue
                at[ka], at[kb] = a, b; G.add_edge(ka, kb, one=(oneway.get(r["id"], 0), ka), width=r["width"], kind=r["kind"], pts=[ka, kb])
    # 가운데 점을 지워 갈림길에서 갈림길까지를 길 하나로 만든다. 일방통행의 방향은 (부호, 첫 점)으로 들고 다닌다
    same = lambda a, b: a["width"] == b["width"] and a["kind"] == b["kind"] and bool(a["one"][0]) == bool(b["one"][0])
    head = lambda e: None if not e["one"][0] else (e["pts"][0] if (e["one"][1] == e["pts"][0]) == (e["one"][0] > 0) else e["pts"][-1])
    for n in list(G.nodes):
        if G.degree(n) != 2: continue
        es = list(G.edges(n, keys=True, data=True))
        if len(es) != 2 or es[0][1] == n or es[1][1] == n or es[0][1] == es[1][1]: continue
        (_, a, ka, da), (_, b, kb, db) = es
        if not same(da, db): continue
        pa = da["pts"] if da["pts"][-1] == n else da["pts"][::-1]; pb = db["pts"] if db["pts"][0] == n else db["pts"][::-1]; one = (0, a)
        if da["one"][0]:
            ha, hb = head(da), head(db)
            if (ha == a) != (hb == n): continue      # 두 일방통행이 마주 보면 잇지 않는다
            one = (1, a) if ha == a else (1, b)
        G.remove_node(n); G.add_edge(a, b, one=one, width=da["width"], kind=da["kind"], pts=pa + pb[1:])
    D = nx.MultiDiGraph()
    for a, b, k, d in G.edges(keys=True, data=True):
        P = np.array([at[q] for q in d["pts"]], float); a_, b_ = d["pts"][0], d["pts"][-1]; h = head(d)
        if a_ == b_: continue
        for u, v, Q in ((a_, b_, P), (b_, a_, P[::-1])):
            if h is not None and h != u: continue
            D.add_edge(u, v, pts=Q, width=d["width"], kind=d["kind"], one=h is not None, back=(v, u, k))
    # 되돌아가지 않고 갈 수 있는 길만: 길을 점으로 본 그물의 가장 큰 강한 연결 덩어리
    E = {(u, v, k): d for u, v, k, d in D.edges(keys=True, data=True)}; L = nx.DiGraph(); L.add_nodes_from(E)
    for e in E:
        for f in D.out_edges(e[1], keys=True):
            if not (f[1] == e[0] and E[f]["pts"].shape == E[e]["pts"].shape and np.allclose(E[f]["pts"], E[e]["pts"][::-1])): L.add_edge(e, f)
    wide = defaultdict(float)
    for e, d in E.items(): wide[e[0]] = max(wide[e[0]], d["width"]); wide[e[1]] = max(wide[e[1]], d["width"])
    def lane(e):
        d = E[e]; P = resample(d["pts"]); P = smooth(P); P = P + right(P) * lane_offset(d["width"], d["one"]); n = len(P); cut = [min(n * .36, (wide[q] / 2 + 3.2) / STEP if D.degree(q) > 2 else 0) for q in (e[0], e[1])]; return resample(P[int(cut[0]):n - int(cut[1])] if n > 4 else P)
    lanes = {e: lane(e) for e in E}; bad = {e for e in E if LineString(lanes[e]).buffer(.95).intersects(blocked)}; L.remove_nodes_from(bad)
    core = max(nx.strongly_connected_components(L), key=lambda c: sum(LineString(lanes[e]).length for e in c)); L = L.subgraph(core).copy()
    out, idx = [], {}
    for e in L.nodes: idx[e] = len(out); out.append(dict(pts=lanes[e], speed=SPEED[E[e]["kind"]], next=[], node=-1, width=E[e]["width"]))
    nodes = {}; drop = 0
    for e, f in L.edges:
        a, b = lanes[e], lanes[f]; p, q = a[-1], b[0]; ta = a[-1] - a[-2]; tb = b[1] - b[0]; ta /= np.hypot(*ta); tb /= np.hypot(*tb); g = np.hypot(*(q - p)); t = np.linspace(0, 1, max(3, int(g / STEP) + 2))[:, None]; k = g * .42
        C = (1 - t) ** 3 * p + 3 * (1 - t) ** 2 * t * (p + ta * k) + 3 * (1 - t) * t ** 2 * (q - tb * k) + t ** 3 * q; turn = math.degrees(math.atan2(ta[0] * tb[1] - ta[1] * tb[0], ta @ tb))
        if g < .3: C = np.array([p, q]) if g > .02 else np.array([p - ta * .05, q])
        if abs(turn) > 140 or LineString(C).buffer(.95).intersects(blocked): drop += 1; continue
        n = nodes.setdefault(e[1], len(nodes)); out[idx[e]]["next"].append(len(out)); out.append(dict(pts=resample(C) if g > 3 else C, speed=min(SPEED[E[e]["kind"]], SPEED[E[f]["kind"]]), next=[idx[f]], node=n, turn=round(turn)))
    # 갈 곳을 잃은 차로를 거듭 뺀다
    alive = set(range(len(out)))
    while True:
        gone = {i for i in alive if not any(j in alive for j in out[i]["next"])} | {i for i in alive if out[i]["node"] >= 0 and not any(i in out[j]["next"] for j in alive)}
        if not gone: break
        alive -= gone
    M = nx.DiGraph([(i, j) for i in alive for j in out[i]["next"] if j in alive]); alive = max(nx.strongly_connected_components(M), key=len); new = {i: k for k, i in enumerate(sorted(alive))}
    out = [dict(out[i], next=[new[j] for j in out[i]["next"] if j in alive]) for i in sorted(alive)]
    # 서로 스치는 구간: 갈림길의 굽은 길끼리, 굽은 길과 남의 차로. 이어진 차로끼리도 갈라지고 모이는 자리는 스치므로 형제(같은 데서 오거나 같은 데로 가는 길)를 함께 본다
    fine = [resample(q["pts"], .6) for q in out]; length = [float(np.hypot(*np.diff(p, axis=0).T).sum()) for p in fine]; own = np.concatenate([np.full(len(p), i) for i, p in enumerate(fine)]); where = np.concatenate([np.arange(len(p)) for p in fine]); T = cKDTree(np.concatenate(fine)); hit = defaultdict(lambda: ([], []))
    for i, p in enumerate(fine):
        link = set(out[i]["next"])
        for a, js in enumerate(T.query_ball_point(p, CLOSE)):
            for j in js:
                o = int(own[j])
                if o > i and o not in link and i not in out[o]["next"]: hit[(i, o)][0].append(a); hit[(i, o)][1].append(int(where[j]))
    meter = lambda i, k: round(k / max(1, len(fine[i]) - 1) * length[i], 1); zones = [[i, meter(i, min(a)), meter(i, max(a)), j, meter(j, min(b)), meter(j, max(b))] for (i, j), (a, b) in sorted(hit.items())]
    return out, zones, drop
