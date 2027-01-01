"""방에 설비와 살림을 단다: 문 옆의 스위치, 콘센트, 감지기, 유도등, 벽의 인쇄물, 책상 위의 물건, 구석의 상자와 화분.

자리는 모두 추정이다. 고르는 값은 방마다 정해진 난수라 다시 지어도 같다.
놓을 자리는 이미 놓인 가구의 바닥 자리(Room.occ)와 문 앞 1.1m를 피한다. 책상 위의 것은 놓인 책상의 자리표에서 정하므로 책상 밖으로 나가지 않는다.
"""
import math
import zlib
from functools import cache

import numpy as np
from fixtures import Run, hang, runs, take
from mesh import Frame, Z
from prints import cell
from shapely import affinity
from shapely.geometry import Point, Polygon, box


@cache
def bounds():
    """원형마다의 바닥 자리와 높이 {이름: (x0, x1, y0, y1, 높이)}. x, y는 원형의 자리표(y = 오른쪽)다."""
    from furniture import build_all
    out = {}
    for k, (m, _) in build_all().items(): P = np.concatenate(m.P) if len(m) else np.zeros((1, 3)); out[k] = (float(P[:, 0].min()), float(P[:, 0].max()), float(-P[:, 1].max()), float(-P[:, 1].min()), float(P[:, 2].max()))
    return out


def rng(R, sp, lv, what): return np.random.default_rng(zlib.crc32(repr((what, sp["id"], lv, R.id)).encode()))


def footprint(proto, p, ang, grow=0.):
    """놓인 가구의 바닥 자리(동, 북의 다각형)."""
    x0, x1, y0, y1, _ = bounds()[proto]; return affinity.translate(affinity.rotate(box(x0 - grow, -y1 - grow, x1 + grow, -y0 + grow), math.degrees(ang), origin=(0, 0)), p[0], p[1])


def place(R, proto, x, y, phi=0., tint=(1, 1, 1), grow=.02, z=0.):
    """비어 있으면 놓는다. 자리는 방 자리표(Room.put과 같다). 가구, 벽, 문 앞을 침범하면 놓지 않고 False."""
    p = R.G.p(x, y, 0); f = math.radians(phi); d = R.G.X * math.cos(f) + R.G.Y * math.sin(f); g = footprint(proto, p, math.atan2(d[1], d[0]), grow)
    if not R.P.buffer(.03).contains(g) or any(g.intersects(q) for q in R.keep) or any(g.intersects(q) for q, _ in R.occ): return False
    return R.put(proto, x, y, phi, tint, z)


def on(R, i, proto, x, y, z, turn=0., tint=(1, 1, 1)):
    """놓인 가구 i(Room.inst의 한 줄)의 자리표에서 (x, y, z)에 얹는다. turn = 그 위에서 더 돌린 각(도)."""
    a = i[3]; c, s = math.cos(a), math.sin(a); y = -y; p = (i[0] + x * c - y * s, i[1] + x * s + y * c)
    if R.P.contains(Point(p)): R.inst.setdefault(proto, []).append((*p, i[2] + z, a + math.radians(turn), *tint, R.id))


def mine(R, proto): return [i for i in R.inst.get(proto, []) if i[7] == R.id]


# ---------------------------------------------------------------- 벽과 천장

def wall_print(m, R, F, u, z, name, w, frame=None):
    """벽에 붙인 인쇄물 한 장. F = 벽의 자리표(y = 방 바깥), u = 가운데, w = 폭(m). frame = 액자의 재질."""
    u0, u1, v0, v1 = cell(name); h = w * (v1 - v0) / (u1 - u0); a, b, k = u - w / 2, u + w / 2, dict(room=R.id); y = -.006
    if frame:
        t = .018; y = -.014
        for x, q in (((a - t, a), (z - h / 2 - t, z + h / 2 + t)), ((b, b + t), (z - h / 2 - t, z + h / 2 + t)), ((a, b), (z - h / 2 - t, z - h / 2)), ((a, b), (z + h / 2, z + h / 2 + t))): m.box(F, x, (-.022, 0), q, frame, faces="xXyzZ", **k)
    # 벽의 자리표는 밖에서 보아 x가 오른쪽이다. 방 안에서 마주 보면 x가 큰 쪽이 왼쪽이다
    m.quad([F.p(b, y, z - h / 2), F.p(a, y, z - h / 2), F.p(a, y, z + h / 2), F.p(b, y, z + h / 2)], "print_paper", -F.Y, uv=[(u0, v0), (u1, v0), (u1, v1), (u0, v1)], **k)


def clear_wall(R, F, u, w, z0, deep=.12):
    """벽의 이 구간 앞에 z0보다 높은 가구가 서 있지 않은가."""
    g = Polygon([F.p(x, y, 0)[:2] for x, y in ((u - w / 2, 0), (u + w / 2, 0), (u + w / 2, -deep), (u - w / 2, -deep))]); return not any(h > z0 and g.intersects(q) for q, h in R.occ)


def ceiling(R, sp, lv):
    """감지기, 스프링클러, 스피커, 점검구, 냉난방기. 등과 겹치지 않게 등 사이의 칸에 단다."""
    q = R.ring; U, V = R.axis; o = R.corner; us, vs = (q - o) @ U, (q - o) @ V; lu, lv_ = us.max() - us.min(), vs.max() - vs.min(); inner = R.P.buffer(-.35); z = R.zf + R.ch; ang = math.atan2(U[1], U[0]); lamps = [np.array(l["p"][:2]) for l in R.lamps]; done = []
    def hang_on(proto, u, v, r=.42):
        p = o + U * (us.min() + u) + V * (vs.min() + v)
        if not inner.contains(Point(p)) or any(np.hypot(*(p - q)) < r for q in lamps) or any(np.hypot(*(p - q)) < r + .1 for q in done): return False
        R.inst.setdefault(proto, []).append((float(p[0]), float(p[1]), z, ang, 1, 1, 1, R.id)); done.append(p); return True
    if R.r["tall"] or R.kind == "stair": return
    k = R.kind; A = R.P.area; big = k in ("lecture", "seminar", "meeting", "reading", "stacks", "cafeteria", "lounge", "lab", "fitness", "club", "shop") and A > 24 or k == "office" and A > 30
    if big:
        nu, nv = max(1, round(lu / 6.5)), max(1, round(lv_ / 7.5))
        for i in range(nu):
            for j in range(nv):
                for du, dv in ((0, 0), (1.3, 0), (0, 1.3), (-1.3, 0), (0, -1.3), (1.3, 1.3)):      # 등이 있으면 옆 칸으로 옮긴다
                    if hang_on("cassette", lu * (i + .5) / nu + du, lv_ * (j + .5) / nv + dv, .82): break
    for i in range(max(1, round(lu / 7))):
        for j in range(max(1, round(lv_ / 7))): hang_on("smoke", lu * (i + .5) / max(1, round(lu / 7)) + .65, lv_ * (j + .5) / max(1, round(lv_ / 7)) + .35)
    if R.fin.age > 0 and k not in ("wc_m", "wc_f"):
        for i in range(max(1, round(lu / 3.2))):
            for j in range(max(1, round(lv_ / 3.2))): hang_on("sprinkler", lu * (i + .5) / max(1, round(lu / 3.2)), lv_ * (j + .5) / max(1, round(lv_ / 3.2)), .4)
    if k in ("corridor", "lecture", "reading", "cafeteria", "lounge") and A > 20:
        for i in range(max(1, round(lu / 9))): hang_on("speaker", lu * (i + .5) / max(1, round(lu / 9)) - .7, lv_ * .5 - .3)
    if k in ("corridor", "wc_m", "wc_f") and A > 8: hang_on("hatch", lu * .5 + .9, lv_ * .5 + .3, .55)


# 벽에 먼저 걸린 것이 차지하는 폭(m). 화이트보드는 자리에 폭이 적혀 있다
HUNG = dict(notice_board=1.95, directory=1., dispenser=.8, vending=1.3, lift_call=.3, clock=.5, screen_case=3.)


def spare(R, free):
    """벽의 빈 구간에서 이미 걸린 것(게시판, 안내판, 자판기, 화이트보드)의 자리를 뺀다."""
    for proto, w in [*HUNG.items(), ("mark_board", None)]:
        for i in mine(R, proto):
            half = (i[4] * 8 if w is None else w) / 2 + .1; left = []
            for q in free:
                d = np.array(i[:2]) - q.F.o[:2]; u = float(d @ q.F.X[:2])
                if abs(d @ q.F.Y[:2]) > .6: left.append(q)
                else: left += [Run(q.F, a, b) for a, b in ((q.a, min(q.b, u - half)), (max(q.a, u + half), q.b)) if b - a > .3]
            free = left
    return free


def fittings(m, R, sp, lv):
    """문과 벽에 딸린 설비."""
    zf, k = R.zf, R.kind; r = rng(R, sp, lv, "fit"); free, gates = runs(R, sp, lv); free = spare(R, free); n = len(R.ring); w = lambda F, u, z, proto, tint=(1, 1, 1): hang(R, proto, F.p(u, 0, z), F.Y, tint); doors = []
    for i in range(n):
        p, q = R.ring[i], R.ring[(i + 1) % n]; L = float(np.hypot(*(q - p)))
        if L < .6: continue
        F = Frame((p[0], p[1], 0), q - p); X, Y = F.X[:2], F.Y[:2]
        for d in R.doors:
            v = np.array(d["p"]) - p
            if d.get("open") or abs(np.array(d["d"]) @ X) < .98 or not -.12 < v @ Y < .5 or not 0 < (u := float(v @ X)) < L: continue
            doors.append((F, u, d["w"], d, L))
    lit = False
    for F, u, dw, d, L in doors:
        kinds = (d.get("ka"), d.get("kb"))
        if k != "corridor" and not lit:
            for s in (1, -1):
                x = u + s * (dw / 2 + .2)
                if .1 < x < L - .1 and clear_wall(R, F, x, .14, 1.1):
                    w(F, x, zf + 1.2, "switch"); lit = True
                    if k in ("lecture", "seminar", "office", "meeting", "reading", "lab", "lounge", "dorm", "cafeteria", "auditorium"): y = x + s * .17; .08 < y < L - .08 and w(F, y, zf + 1.22, "thermostat")
                    break
        if k == "corridor" and ("stair" in kinds or d["b"] < 0):      # 계단과 밖으로 난 문 위의 유도등
            q = F.p(u, -.32, zf + R.ch); hang(R, "exit_sign", q, F.Y)
    if k in ("auditorium", "court", "cafeteria", "reading"):
        for F, u, dw, d, L in doors: hang(R, "exit_sign", F.p(u, -.12, zf + 2.62), F.Y)
    if k in ("auditorium", "lounge", "cafeteria") and not R.fin.ship:      # 창 양옆으로 걷어 둔 커튼과 그 봉
        c = [(.12, .11, .12), (.3, .34, .32), (.42, .36, .28)][R.fin.age] if k != "auditorium" else (.05, .055, .07)
        for F, lo, hi, z0, z1 in R.wins:
            top = min(max(z1 + .12, zf + 2.45), zf + R.ch - .05); hang(R, "curtain", F.p(lo - .02, 0, top), F.Y, c); hang(R, "curtain", F.p(hi + .02, 0, top), F.Y, c); m.box(F, (lo - .3, hi + .3), (-.085, -.06), (top - .015, top + .01), "alu_silver", faces="xXyYz", room=R.id)
    if k in ("stair", "court"): return
    if k == "corridor":
        # 소화전은 25m마다 하나(소방법의 간격). 바로 옆에 소화기를 세운다
        long = max(np.ptp(R.ring @ R.G.X[:2]), np.ptp(R.ring @ R.G.Y[:2])); gate = [g[4] for g in gates]; keep = [(g, 1.4) for g in gate]
        for j in range(max(1, int(long / 25)) if R.P.area > 25 else 0):
            at = take(free, 1.25, None, keep)
            if not at: break
            F, u = at; w(F, u - .2, zf, "hydrant"); q = F.p(u + .4, -.16, zf); R.inst.setdefault("extinguisher", []).append((q[0], q[1], q[2], math.atan2(F.Y[1], F.Y[0]), 1, 1, 1, R.id)); keep.append((F.p(u, 0, 0)[:2], 18.))
        for j in range(int(long / 14)):
            at = take(free, .3, None, keep)
            if at: w(at[0], at[1], zf + 2.12, "emergency_light"); keep.append((at[0].p(at[1], 0, 0)[:2], 6.))
        if not R.fin.ship:
            for j in range(int(long / 9)):
                at = take(free, .8, None, keep)
                if not at: break
                wall_print(m, R, at[0], at[1], zf + 1.55, ["poster0", "poster1", "poster2", "poster3", "evac", "chart"][int(r.integers(6))], [.46, .5, .5, .46, .42, .62][int(r.integers(6))], "alu_silver" if r.random() < .6 else None); keep.append((at[0].p(at[1], 0, 0)[:2], 3.))
        return
    # 콘센트: 벽의 빈 구간마다 3.5m에 하나
    for q in free:
        for j in range(max(1, int((q.b - q.a) / 3.5)) if q.b - q.a > .9 and k not in ("wc_m", "wc_f", "auditorium") else 0):
            u = q.a + (q.b - q.a) * (j + .5) / max(1, int((q.b - q.a) / 3.5)); clear_wall(R, q.F, u, .14, .2) and w(q.F, u, zf + (.3 if k != "lab" else 1.05), "socket")
    if k == "lab":      # 벽을 두르는 배선 몰드
        for q in free:
            if q.b - q.a > 1.5: m.box(q.F, (q.a, q.b), (-.045, 0), (zf + .95, zf + 1.0), "plastic_white", faces="xXyzZ", room=R.id)
    if R.fin.ship: return
    want = dict(lecture=[("timetable", .3, 1.6, 0), ("evac", .36, 1.6, 0), ("poster2", .46, 1.6, 1)], seminar=[("evac", .36, 1.6, 0), ("poster3", .46, 1.6, 1)], office=[("calendar", .36, 1.6, 0), ("evac", .3, 1.6, 0), ("poster0", .42, 1.65, 1)], lab=[("safety", .42, 1.6, 0), ("evac", .36, 1.6, 0), ("chart", .8, 1.75, 0)], meeting=[("chart", .9, 1.6, 1)],
                club=[("poster0", .5, 1.65, 0), ("poster1", .5, 1.6, 0), ("poster3", .5, 1.7, 0), ("calendar", .32, 1.55, 0)], lounge=[("poster0", .55, 1.6, 1), ("poster3", .55, 1.6, 1)], reading=[("evac", .36, 1.6, 0), ("poster1", .5, 1.65, 1)], stacks=[("evac", .36, 1.6, 0)], cafeteria=[("poster1", .5, 1.7, 1), ("poster0", .5, 1.7, 1)],
                dorm=[("calendar", .28, 1.55, 0), ("poster3", .36, 1.55, 0)], workshop=[("safety", .5, 1.65, 0)], prep=[("safety", .36, 1.6, 0)], laundry=[("safety", .3, 1.6, 0)], archive=[("evac", .3, 1.6, 0)], fitness=[("poster2", .5, 1.7, 1)], shop=[("poster1", .5, 1.7, 0)], locker=[("evac", .3, 1.6, 0)]).get(k, [])
    for name, width, z, framed in want:
        if r.random() < .22: continue
        at = take(free, width + .3, None, ok=lambda F, u: clear_wall(R, F, u, width, 1.15))
        if at: wall_print(m, R, at[0], at[1], zf + z + float(r.uniform(-.04, .04)), name, width, ("alu_silver" if r.random() < .5 else "laminate_walnut") if framed else None)
    if k in ("wc_m", "wc_f"):
        for proto in ("towel", "dryer"):
            at = take(free, .5, None, ok=lambda F, u: clear_wall(R, F, u, .45, .1, .4))
            if at: w(*at, zf, proto)
    if k in ("office", "club", "seminar", "dorm"):
        at = take(free, 1.15, None, ok=lambda F, u: clear_wall(R, F, u, 1.1, .5, .4))
        if at and r.random() < (.75 if k != "seminar" else .4): w(*at, zf, "hooks")


# ---------------------------------------------------------------- 살림

BAGS = [(.03, .035, .045), (.05, .08, .16), (.2, .2, .2), (.3, .22, .12), (.12, .16, .1), (.35, .06, .06)]
COATS = [(.05, .055, .07), (.3, .29, .27), (.24, .17, .1), (.1, .13, .2), (.45, .43, .4)]


def clutter(R, sp, lv):
    """책상 위와 의자, 구석. 드물게 놓는다."""
    r = rng(R, sp, lv, "life"); k = R.kind; pick = lambda a: a[int(r.integers(len(a)))]; j = lambda v: float(r.uniform(-v, v))
    if R.fin.ship and k not in ("office", "classroom", "cafeteria", "meeting", "lounge"): return
    busy = .3 + .7 * float(r.random())      # 방마다 붐비는 정도가 다르다
    def desk_set(i, x, y, p):
        """앉은 자리 하나 앞의 물건. (x, y) = 자리의 가운데."""
        if r.random() > p: return
        q = r.random(); z = .7402
        if q < .3: on(R, i, "laptop", x + j(.02), y + j(.04), z, j(7))
        elif q < .62: on(R, i, "notebook", x + j(.02), y + j(.04), z, j(9))
        elif q < .82: on(R, i, "books_pile", x + j(.03), y + j(.06), z, j(12))
        else: on(R, i, "papers", x + j(.02), y + j(.05), z, j(10))
        if r.random() < .5: on(R, i, pick(["tumbler", "paper_cup", "paper_cup"]), x + j(.06), y + .23 * (1 if r.random() < .5 else -1), z, j(90), pick(BAGS))
    for i in mine(R, "desk2"): [desk_set(i, -.02, s * .325, .2 * busy) for s in (-1, 1)]
    for i in mine(R, "reading_table"): [turned_set(R, i, sx, sy, r, .5 * busy) for sx in (-1, 1) for sy in (-1, 1)]
    for i in mine(R, "table_meeting"):
        for sx in (-1, 1):
            for y in (-.8, 0, .8):
                if r.random() < .3 * busy: on(R, i, pick(["papers", "notebook", "laptop", "paper_cup"]), sx * .38, y + j(.05), .7402, (0 if sx > 0 else 180) + j(8))
    for i in mine(R, "office_desk"):
        if r.random() < .7: on(R, i, "mug", .14 + j(.05), .3 + j(.05), .7402, j(90))
        if r.random() < .4: on(R, i, "cable", -.05, -.35, .002, j(30))
        if r.random() < .45: on(R, i, pick(["plant_small", "books_pile", "papers"]), -.2 + j(.02), -.5 + j(.05), .7402, j(20))
    for i in mine(R, "table_low"):
        for _ in range(int(r.integers(0, 3))): on(R, i, "paper_cup", j(.2), .25 + j(.2), .4, j(90))
    for i in mine(R, "table_cafe"):
        for sx in (-1, 1):
            for sy in (-1, 1):
                if r.random() < .16 * busy: on(R, i, "tray", sx * .2, sy * .3, .7302, 0 if sx > 0 else 180)
    for i in mine(R, "lab_bench"):
        for sx in (-1, 1):
            if r.random() < .5: on(R, i, pick(["notebook", "papers", "laptop"]), sx * .5, -.1 + j(.15) if sx > 0 else .95 + j(.1), .8802, (0 if sx > 0 else 180) + j(10))
    for i in mine(R, "workbench"): r.random() < .5 and on(R, i, "papers", .1, -.05, .8802, j(20))
    for name in ("chair", "chair_ply"):
        for i in mine(R, name):
            q = r.random()
            if q < .035 * busy: on(R, i, "bag_hung", 0, 0, 0, 0, pick(BAGS))
            elif q < .075 * busy: on(R, i, "jacket", 0, 0, 0, 0, pick(COATS))
            elif q < .1 * busy and k in ("lecture", "seminar", "reading", "club"): on(R, i, "backpack", -.05, .33, 0, j(25), pick(BAGS))
    # 구석: 네 귀 가운데 빈 곳에
    x0, x1, y0, y1 = R.use; room = {"office": ["plant", "bin", "carton"], "lecture": ["bin", "ac_stand" if R.fin.age == 0 else "plant"], "seminar": ["bin", "plant"], "meeting": ["plant", "bin"], "lab": ["cylinders", "bin", "cartons"], "lounge": ["plant", "bins", "umbrella_stand"], "club": ["cartons", "bin", "chair_stack", "plant"], "reading": ["plant", "bin", "bins"], "stacks": ["bin", "cartons"], "cafeteria": ["plant", "bins"],
                                  "archive": ["cartons"], "prep": ["cartons", "bin", "cylinders"], "storage": ["cartons", "chair_stack", "carton"], "workshop": ["cartons", "bin"], "dorm": ["bin"], "laundry": ["bin"], "locker": ["bin"], "shop": ["cartons", "bins"], "fitness": ["ac_stand", "bin"], "auditorium": ["plant", "plant"], "wc_f": ["bin"], "wc_m": ["bin"]}.get(k, [])
    corners = [(x0, y1, 1, -1), (x1, y1, -1, -1), (x1, y0, -1, 1), (x0, y0, 1, 1)]; turn = int(r.integers(4)); corners = corners[turn:] + corners[:turn]
    for proto in room:
        if r.random() < .25: continue
        b = bounds()[proto]; wall = b[1] < .02      # 벽에 등을 대는 것(원점이 벽면)
        for cx, cy, sx, sy in corners:
            if wall: d = max(-b[2], b[3]) + .06; ok = place(R, proto, cx - sx * -.02, cy + sy * d, 180 if sx > 0 else 0) or place(R, proto, cx + sx * d, cy + sy * .02, -90 if sy > 0 else 90)
            else: e = max(-b[0], b[1], -b[2], b[3]) + .05; e = min(e, .34) if proto == "plant" else e; ok = place(R, proto, cx + sx * e, cy + sy * e, float(r.integers(4)) * 90, pick(R.fin_chairs) if proto == "chair_stack" else (1, 1, 1))
            if ok: break
    if k == "office" and R.fin.age == 0 or k == "seminar" and R.fin.age == 0:
        for cx, cy, sx, sy in corners:
            if place(R, "ac_stand", cx, cy + sy * .36, 180 if sx > 0 else 0): break


def turned_set(R, i, sx, sy, r, p):
    """마주 앉는 열람 탁자의 한 자리. 반대쪽 사람의 물건은 180도 돈다."""
    if r.random() > p: return
    proto = ["laptop", "notebook", "books_pile", "notebook"][int(r.integers(4))]; on(R, i, proto, sx * .36, sy * .45 + float(r.uniform(-.04, .04)), .7402, (0 if sx > 0 else 180) + float(r.uniform(-8, 8)))
    if r.random() < .55: on(R, i, "tumbler" if r.random() < .6 else "paper_cup", sx * .2, sy * .45 + .24 * (1 if r.random() < .5 else -1), .7402, 0, BAGS[int(r.integers(len(BAGS)))])
