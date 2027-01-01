"""실습선 거주구의 평면과 배에만 있는 방(선교, 선실, 강의실)의 가구. 방을 세우고 빛을 굽는 길은 건물과 같다(interior.build_level, radiosity.bake).

배의 자리표(ship.py): x = 고물에서 이물로, y = Frame의 오른쪽, z = 물 위의 높이. 층은 주갑판부터 4개이고 그 위가 선교다. 배치는 모두 추정이다.
한 층의 틀: 가운데에 계단실, 그 앞에 가로 통로, 한쪽(+y)에 이물과 고물을 잇는 통로, 통로 바깥쪽에 선실, 안쪽에 넓은 방.
"""
import math

import numpy as np
from fixtures import hang, runs
from mesh import Frame, Z
from parts import whiteboard

T, WALL = .15, .3      # 방 사이 벽, 바깥벽의 두께(plan.T, spec.WALL_T와 같다)
PASS = (1.5, 2.95)     # 긴 통로가 차지하는 y
STAIR = (1.35, 4.9)    # 계단실의 반폭과 길이
NAMES = dict(cabin="선실", classroom="강의실", bridge="선교")
# 층마다 안쪽의 넓은 방(고물 쪽부터, 폭의 몫)과 계단 앞의 방, 통로 바깥쪽 방의 종류
DECKS = [dict(aft=[("cafeteria", .55), ("lounge", .45)], fore="classroom", side="office", core="wc_m"), dict(aft=[("classroom", .5), ("classroom", .5)], fore="lounge", side="cabin", core="wc_f"),
         dict(aft=[("classroom", .4), ("meeting", .3), ("laundry", .3)], fore="meeting", side="cabin", core="wc_m"), dict(aft=[("lounge", .4), ("office", .3), ("meeting", .3)], fore="office", side="cabin", core="wc_m")]
# 건물의 재질을 배의 재질로 바꾼다: 갈라진 회벽 대신 매끈한 격벽 판, 테라초 대신 비닐 바닥
SWAP = dict(paint_white=("laminate_white", (1., 1., .98)), ceiling_tile=("laminate_white", (1., 1., 1.)), terrazzo=("vinyl_gray", (.55, .72, .68)), vinyl_gray=("vinyl_gray", (.55, .72, .68)), vinyl_beige=("vinyl_gray", (.6, .74, .72)), carpet=("carpet", (.8, .95, 1.3)), wood_floor=("vinyl_gray", (.7, .72, .66)))


def ring(F, pts):
    """배의 자리표의 점들을 (동, 북)의 반시계 고리로."""
    P = [F.p(x, y, 0)[:2] for x, y in pts]; A = sum(p[0] * q[1] - q[0] * p[1] for p, q in zip(P, P[1:] + P[:1])); P = P if A > 0 else P[::-1]; return [[round(float(v), 3) for v in p] for p in P]


def rect(x0, x1, y0, y1): return [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]


def deck_plan(F, k, box_, s1):
    """거주구의 한 층. box_ = (x0, x1, 반폭) 바깥 벽, s1 = 계단실의 앞 끝. 반환: (방들, 문들, 창 자리들 [(변의 이름, 가운데, 폭)])."""
    a, b, w = box_; X0, X1, W = a + WALL, b - WALL, w - WALL; s0 = s1 - STAIR[1]; rooms, doors, wins = [], [], []; P0, P1 = PASS; D = DECKS[k]
    def room(kind, x0, x1, y0, y1): rooms.append(dict(id=len(rooms), kind=kind, core=kind == "stair", tall=False, poly=ring(F, rect(x0, x1, y0, y1)), box=(x0, x1, y0, y1))); return len(rooms) - 1
    def door(a_, b_, x, y, along, width=.9, **kw): doors.append(dict(a=a_, b=b_, p=[round(float(v), 3) for v in F.p(x, y, 0)[:2]], d=[round(float(v), 4) for v in (F.X if along == "x" else F.Y)[:2]], w=width, **kw))
    hall = room("corridor", X0, X1, P0, P1); lobby = room("corridor", s1 + T, s1 + 2.15, -STAIR[0], P0); door(lobby, hall, (s1 + T + s1 + 2.15) / 2, P0, "x", 2.0, open=True)
    st = room("stair", s0, s1, -STAIR[0], STAIR[0]); door(st, lobby, s1 + T / 2, .3, "y")
    n = max(1, int((X1 - X0) / 3.3)); step = (X1 - X0 + T) / n      # 통로 바깥쪽의 작은 방
    for i in range(n):
        x0 = X0 + step * i; r = room(D["side"], x0, x0 + step - T, P1 + T, W); door(r, hall, x0 + .85, P1 + T / 2, "x"); wins.append(("+y", x0 + (step - T) / 2, 1.0))
    c = room(D["core"], s0, s1 + 2.15, -W, -STAIR[0] - T); door(c, lobby, s1 + T + 1.1, -STAIR[0] - T / 2, "x"); wins += [("-y", x, .7) for x in (s0 + 1.6, s0 + 4.2)]
    x = X0
    for kind, part in D["aft"]:
        x1 = min(s0 - T, x + (s0 - T - X0) * part - (T if part < 1 else 0)) if kind is not D["aft"][-1][0] or part != D["aft"][-1][1] or x < X0 + .1 else s0 - T
        r = room(kind, x, x1, -W, P0 - T); door(r, hall, x + 1.0, P0 - T / 2, "x"); m = max(1, int((x1 - x) / 2.3)); wins += [("-y", x + (x1 - x) * (i + .5) / m, 1.2) for i in range(m)]
        if x1 - x > 9: door(r, hall, x1 - 1.0, P0 - T / 2, "x")
        x = x1 + T
    f = room(D["fore"], s1 + 2.15 + T, X1, -W, P0 - T); door(f, hall, X1 - 1.1, P0 - T / 2, "x"); m = max(1, int((X1 - s1 - 2.3) / 2.3)); wins += [("-y", s1 + 2.3 + (X1 - s1 - 2.3) * (i + .5) / m, 1.2) for i in range(m)] + [("+x", y, 1.2) for y in np.arange(-W + 1.3, P0 - 1.2, 2.3)]
    if k == 0: door(hall, -1, X1 + WALL / 2, (P0 + P1) / 2, "y", 1.0); door(hall, -1, X0 - WALL / 2, (P0 + P1) / 2, "y", 1.0)
    return rooms, doors, wins


def bridge_plan(F, box_, s1):
    """선교 한 층: 배의 폭보다 넓은 선교와 그 뒤의 계단실."""
    a, b, w = box_; s0 = s1 - STAIR[1]; rooms = [dict(id=0, kind="stair", core=True, tall=False, poly=ring(F, rect(s0, s1, -STAIR[0], STAIR[0])), box=(s0, s1, -STAIR[0], STAIR[0])), dict(id=1, kind="bridge", core=False, tall=False, poly=ring(F, rect(a + WALL, b - WALL, -w + WALL, w - WALL)), box=(a + WALL, b - WALL, -w + WALL, w - WALL))]
    door = dict(a=0, b=1, p=[round(float(v), 3) for v in F.p(s1 + T / 2, .3, 0)[:2]], d=[round(float(v), 4) for v in F.Y[:2]], w=.9); wins = []
    for side, lo, hi in (("+x", -w + .42, w - .42), ("-y", a + .42, b - .42), ("+y", a + .42, b - .42)):      # 창은 끊기지 않는 띠다. 창틀이 한가운데에 살 하나를 더 세운다
        n = max(1, round((hi - lo) / 2.7)); step = (hi - lo) / n; wins += [(side, lo + step * (i + .5), step - .16) for i in range(n)]
    wins += [("-x", y, 2.2) for y in (-w + 3., -w + 5.6, w - 5.6, w - 3.)]; return rooms, [door], wins


def edges(F, pts, wins, z0, z1):
    """바깥벽의 변들(spec.make_spec의 edges와 같은 꼴). pts = 배의 자리표의 고리. wins의 변 이름(+x, -x, +y, -y)은 바깥을 보는 쪽이다."""
    R = [np.array(p) for p in ring(F, pts)]; out = []; loc = lambda p: ((p - F.o[:2]) @ F.X[:2], (p - F.o[:2]) @ F.Y[:2]); xs, ys = [p[0] for p in pts], [p[1] for p in pts]
    for i, (p, q) in enumerate(zip(R, R[1:] + R[:1])):
        L = float(np.hypot(*(q - p))); E = Frame((p[0], p[1], 0), q - p); n = E.Y; side = ("+x" if n @ F.X > 0 else "-x") if abs(n @ F.X) > .7 else ("+y" if n @ F.Y > 0 else "-y"); holes = []; far = loc(p)[0 if side[1] == "x" else 1]
        if far in (max(xs), min(xs)) or abs(far - (max(xs) if side == "+x" else min(xs) if side == "-x" else max(ys) if side == "+y" else min(ys))) < .05 or side == "-x":
            for s, c, w in wins:
                if s != side: continue
                u = float((F.p(*((far, c) if side[1] == "x" else (c, far)), 0)[:2] - p) @ E.X[:2])
                if w / 2 + .1 < u < L - w / 2 - .1: holes.append((u - w / 2, u + w / 2, z0, z1))
        out.append(dict(i=i, a=p, c=q, L=L, F=E, bays=[], holes=holes, gaps={}))
    return out


# ---------------------------------------------------------------- 가구

def place(R, proto, F, x, y, z, ahead=True, tint=(1, 1, 1)):
    """배의 자리표에 하나 놓는다. ahead면 원형의 +x가 이물 쪽이다."""
    p = F.p(x, y, z); d = F.X if ahead is True else -F.X if ahead is False else ahead; R.inst.setdefault(proto, []).append((float(p[0]), float(p[1]), float(p[2]), math.atan2(d[1], d[0]), *tint, R.id))


def furnish(m, R, sp, lv):
    """배에만 있는 방. 나머지 종류는 interior.furnish가 건물과 같이 채운다. 채웠으면 True."""
    F = sp["ship"]; kind = R.kind; r = next(q for q in sp["boxes"] if q["id"] == R.id - 1); x0, x1, y0, y1 = r["box"]; zf = R.zf
    if kind == "corridor":      # 통로: 양쪽 벽의 손잡이, 소화전
        for run in runs(R, sp, lv)[0]:
            if run.b - run.a < .9: continue
            E = run.F; u0, u1 = run.a + .1, run.b - .1; m.beam(E.p(u0, -.075, zf + .95), E.p(u1, -.075, zf + .95), .036, .036, "steel_chrome", room=R.id)
            for u in np.linspace(u0 + .1, u1 - .1, max(2, int((u1 - u0) / 1.4))): m.beam(E.p(u, 0, zf + .93), E.p(u, -.075, zf + .95), .02, .02, "steel_chrome", room=R.id)
        return False
    if kind == "cabin":      # 이층 침대는 바깥벽을 따라, 책상과 옷장은 옆벽에
        long = x1 - x0; place(R, "bunk", F, x0 + 1.03, y1 - .5, zf, F.Y); w = y1 - y0
        if w > 2.3: place(R, "wardrobe", F, x1 - .31, y0 + .5, zf, True)
        place(R, "office_desk", F, x1 - .38, y1 - .85, zf, True); place(R, "office_chair", F, x1 - 1.05, y1 - .85, zf, True); return True
    if kind == "classroom":      # 칠판은 이물 쪽 벽, 학생은 이물을 본다
        W = Frame(F.p(x1, y0, 0), F.Y[:2], -F.X[:2]); ly = y1 - y0; bw = min(3.6, ly - 1.6); whiteboard(m, W, (ly / 2 - bw / 2, ly / 2 + bw / 2), (zf + .8, zf + 1.95), 0, room=R.id)
        hang(R, "mark_board", W.p(ly / 2, 0, zf + 1.4), -W.Y, (bw / 8, 1.15 / 4, 0)); hang(R, "clock", W.p(ly / 2 + bw / 2 + .5, 0, zf + 1.85), -W.Y); place(R, "podium", F, x1 - 1.5, y0 + 1.3, zf, False)
        ys = np.linspace(y0 + 1.1, y1 - 1.1, max(2, int((ly - 1.) / 1.45)))
        for x in np.arange(x1 - 3.2, x0 + 1.2, -1.15):
            for y in ys:
                if x < x0 + 2. and y > y1 - 1.6: continue      # 문 앞
                place(R, "desk2", F, x, y, zf, False)
                for s in (-.325, .325): place(R, "chair", F, x - .55, y + s, zf, False, (.08, .2, .3))
        return True
    if kind == "bridge": bridge(m, R, F, r["box"], sp); return True
    return False


def bridge(m, R, F, box_, sp):
    """선교: 창 앞의 조종대(레이더, 전자 해도, 타륜, 기관 조종), 뒤의 해도대와 신호기함, 천장의 계기판, 양 끝의 조종대. 걸어서 지나가지 못하게 조종대를 벽 선분으로도 적는다."""
    x0, x1, y0, y1 = box_; zf = R.zf; w = .96; row = ["console_comm", "console_chart", "console_radar", "console_engine", None, "console_info", "console_radar", "console_chart", "console_comm"]; xc = x1 - 1.35
    for i, name in enumerate(row):
        y = (i - (len(row) - 1) / 2) * w
        if name: place(R, name, F, xc, y, zf)
    place(R, "helm", F, xc - .1, 0, zf); place(R, "pilot_chair", F, xc - 1.35, -1.95, zf, False); place(R, "pilot_chair", F, xc - 1.35, 1.95, zf, False)
    for s in (-1, 1):
        e = y0 if s < 0 else y1; place(R, "console_comm", F, x1 - 1.6, e - s * .85, zf, F.Y * s); place(R, "bridge_panel", F, x1 - .3, s * 1.4, zf + R.ch)      # 양 끝의 조종대, 창 위의 계기판
    place(R, "chart_table", F, x0 + .62, y1 - 3.6, zf, False); place(R, "flag_locker", F, x0 + .22, y1 - 5.3, zf, False); place(R, "cabinet", F, x0 + .24, y0 + 2.2, zf, False, (.8, .85, .85)); place(R, "cabinet", F, x0 + .24, y0 + 3.15, zf, False, (.8, .85, .85)); place(R, "sofa", F, x0 + .5, y0 + 5.6, zf, False, (.1, .16, .24)); place(R, "table_low", F, x0 + 1.5, y0 + 5.6, zf, False); place(R, "extinguisher", F, x0 + .15, 2.1, zf)
    hang(R, "clock", F.p(x0, -2.1, zf + 1.95), -F.X)
    half = len(row) * w / 2; sp["solids"] = [[(xc - .42, -half), (xc + .36, -half), (xc + .36, half), (xc - .42, half)], [(x0, y1 - 4.5), (x0 + 1.15, y1 - 4.5), (x0 + 1.15, y1 - 2.7), (x0, y1 - 2.7)]]
    for s in (-1, 1): e = y0 if s < 0 else y1; sp["solids"].append([(x1 - 2.1, e - s * 1.25), (x1 - 1.1, e - s * 1.25), (x1 - 1.1, e - s * .5), (x1 - 2.1, e - s * .5)])
