"""앵커탑과 로터리 섬의 자리(로컬 동, 북), 앵커탑을 도는 길과 중앙로.

OSM에는 중앙로가 앵커탑을 뚫고 지나가므로 그 둘레의 길을 끊고 고리로 잇는다.
"""
import math

TOWER, ISLAND = (991.9, -4598.7), (1186.8, -4489.8)      # 앵커탑: 중앙로 들머리의 둥근 섬(반지름 11m. 로드뷰와 스카이뷰에서 잼). 방파제와 부두 길이 만나는 네거리는 그 28m 앞이다. 로터리 섬: 해사대학관 앞의 고리 길 안
R, WIDTH, ID = 14., 6.2, "rotary-tower"
ONEWAY = {ID: 1}      # 회전 교차로는 반시계 방향 일방통행이다(ring이 점을 그 차례로 놓는다). OSM의 일방통행 표시(campus/osm/tags.json)에 더해 쓴다


def ring(roads, centre=TOWER, r=R, width=WIDTH):
    """centre에서 r 안의 길을 잘라 내고, 잘린 자리들을 잇는 고리 길을 더한다. roads = campus/osm/roads.json의 roads."""
    if any(q["id"] == ID for q in roads): return roads
    cx, cy = centre; far = lambda p: math.hypot(p[0] - cx, p[1] - cy); ends, out = [], []
    for q in roads:
        keep = []
        for pts in q["pts"]:
            run = []
            for a, b in zip(pts, pts[1:] + [None]):
                if far(a) > r: run.append(a)
                if b is None: break
                # 선분과 원이 만나는 자리(0~2곳)
                d = [v - u for u, v in zip(a, b)]; A = d[0] ** 2 + d[1] ** 2; B = 2 * ((a[0] - cx) * d[0] + (a[1] - cy) * d[1]); C = far(a) ** 2 - r * r; D = B * B - 4 * A * C
                for t in sorted((-B + s * math.sqrt(D)) / (2 * A) for s in (-1, 1)) if D > 0 and A > 0 else []:
                    if 0 < t < 1:
                        p = [round(u + v * t, 2) for u, v in zip(a, d)]; run.append(p); ends.append(p)
                        if B + 2 * A * t < 0: keep.append(run); run = []      # 원 안으로 들어간다
            if len(run) > 1: keep.append(run)
        if q["bridge"] or q["pts"] == keep: out.append(q)
        elif keep: out.append(dict(q, pts=keep))
    if not ends: return roads
    turn = lambda p: math.atan2(p[1] - cy, p[0] - cx); z = [p[2] for p in ends if len(p) > 2]; ends = sorted({tuple(p[:2]): p for p in ends}.values(), key=turn); loop = []
    for a, b in zip(ends, ends[1:] + ends[:1]):
        t0 = turn(a); t1 = turn(b); t1 += 2 * math.pi if t1 <= t0 else 0; n = max(1, round((t1 - t0) / .26)); arc = [[round(cx + r * math.cos(t0 + (t1 - t0) * i / n), 2), round(cy + r * math.sin(t0 + (t1 - t0) * i / n), 2)] for i in range(1, n)]
        loop.append([a] + [p + ([round(sum(z) / len(z), 2)] if z else []) for p in arc] + [b])
    return out + [dict(id=ID, kind="unclassified", width=width, bridge=False, pts=loop)]


def boulevard(roads, way="w761589240", width=12.):
    """앵커탑에서 로터리까지의 중앙로를 가운데에 화단이 있는 분리 도로로 갈라낸다(로드뷰에서 본 것: 화단 2m와 방향마다 차로 하나). OSM에는 폭 6.5m의 길 한 줄이다."""
    if any(q["id"] == "boulevard" for q in roads): return roads
    q = next(q for q in roads if q["id"] == way); mine = [p for p in q["pts"] if all(TOWER[0] < v[0] < ISLAND[0] for v in p)]
    return [dict(r, pts=[p for p in r["pts"] if p not in mine]) if r is q else r for r in roads] + [dict(q, id="boulevard", width=width, pts=mine)]
