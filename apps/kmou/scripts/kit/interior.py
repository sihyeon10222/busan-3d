"""평면(plan.py)을 방으로 세운다: 바닥, 천장, 벽(문과 창의 구멍), 창 안쪽, 걸레받이, 천장등, 계단, 그리고 방 종류마다의 가구 자리.

방 하나는 제 안쪽 면만 그린다. 벽 건너편은 이웃 방이 그린다(벽 두께는 두 방 다각형 사이의 틈이다).
가구는 형상을 넣지 않고 자리만 적는다(원형은 furniture.py). 문짝도 자리만 적는다. 열고 닫히기 때문이다.
방 번호(room)는 층 안에서 1부터다. 0은 방 밖이다.
"""
import math

import mapbox_earcut as earcut
import numpy as np
import ship_rooms
from dressing import bounds, ceiling, clutter, fittings, footprint, place
from finish import CHAIRS, CONTINUOUS, SEATS, Finish
from fixtures import corridor, hang, landing
from lamps import lights
from mesh import Frame, Z
from parts import blind, led_panel, projector, rnd, whiteboard
from plan import T
from shapely.geometry import Point, Polygon, box
from shapes import tube
from spec import GLASS, WALL_T

NAME = dict(corridor="복도", lecture="강의실", seminar="세미나실", meeting="회의실", office="사무실", lab="실험실", prep="준비실", wc_m="화장실(남)", wc_f="화장실(여)", stair="계단실", elev="승강기", dorm="생활관 방", lounge="휴게실", court="체육관",
            reading="열람실", stacks="서고", auditorium="강당", fitness="체력단련실", cafeteria="식당", shop="매점", laundry="세탁실", locker="탈의실", workshop="작업실", storage="창고", archive="자료실", club="동아리방")
BLINDS = ("lecture", "seminar", "office", "meeting", "lab", "dorm", "reading", "club")


def tri(m, a, b, c, mat, hint, **k): m.quad([a, b, c, c], mat, hint, **k)


# 1층의 바닥면은 터의 지면과 높이가 같다. 그대로 두면 두 면이 깊이를 겨뤄 방에 따라 지면이 바닥을 덮는다. 바닥면만 문턱 높이만큼 올린다
LIFT = .03


def flat_poly(m, ring, z, mat, up, a, o=(0., 0.), **k):
    """다각형을 수평면으로 깐다. 네모면 한 장, 아니면 a 방향의 띠로 잘라 네모들로 깐다. 무늬는 a 방향으로 가고 o에서 시작한다(타일의 줄눈이 벽에서 떨어지게).
    삼각형으로 나누지 않는 까닭: 길고 가는 방(복도)의 삼각형은 빛 지도에서 제 넓이의 수십 배 자리를 차지한다."""
    c, s = math.cos(a), math.sin(a); uv = lambda p: ((p[0] - o[0]) * c + (p[1] - o[1]) * s, -(p[0] - o[0]) * s + (p[1] - o[1]) * c); back = lambda q: (q[0] * c - q[1] * s + o[0], q[0] * s + q[1] * c + o[1])
    def quad(P): P = P + P[-1:] if len(P) == 3 else P; m.quad([(*p, z) for p in P], mat, Z * up, uv=[uv(p) for p in P], **k)
    if len(ring) == 4: quad([tuple(p) for p in ring]); return
    R = Polygon([uv(p) for p in ring]); best = None
    if not R.is_valid: R = R.buffer(0); R = max(R.geoms, key=lambda q: q.area) if hasattr(R, "geoms") else R      # 좌표를 반올림하다 꼬인 고리
    for ax in (0, 1):      # 가로띠와 세로띠 가운데 조각이 적은 쪽
        cuts = sorted({round(v, 2) for v in np.array(R.exterior.coords)[:, ax]}); x0, y0, x1, y1 = R.bounds; parts = []
        for lo, hi in zip(cuts[:-1], cuts[1:]):
            if hi - lo < .02: continue
            g = R.intersection(box(lo, y0 - 1, hi, y1 + 1) if ax == 0 else box(x0 - 1, lo, x1 + 1, hi)); parts += [q for q in (g.geoms if hasattr(g, "geoms") else [g]) if isinstance(q, Polygon) and q.area > 1e-3]
        if best is None or len(parts) < len(best): best = parts
    for q in best:
        P = [back(p) for p in np.array(q.simplify(.005).exterior.coords[:-1])]
        if len(P) in (3, 4): quad(P); continue
        for t in earcut.triangulate_float64(np.array(P), np.array([len(P)], dtype=np.uint32)).reshape(-1, 3): quad([P[i] for i in t])


def shift_uv(m, at, z):
    """벽의 무늬가 방의 바닥에서 시작하게 한다(타일의 첫 줄이 바닥에서 온전하게 놓인다)."""
    for i in range(at, len(m)): m.UV[i] = m.UV[i] - np.array([0., z])


def gaps(L, holes):
    """길이 L의 벽에서 구멍을 뺀 구간들."""
    x, out = 0., []
    for h in sorted(holes, key=lambda h: h[0]) + [(L, L)]:
        if h[0] - x > .02: out.append((x, h[0]))
        x = max(x, h[1])
    return out


def door_on(a, b, d):
    """문 d가 벽 a→b에 난 것인가(트인 자리는 빼고)."""
    v = b - a; Ln = float(np.hypot(*v)); X = v / Ln; Yo = np.array([X[1], -X[0]]); q = np.array(d["p"]) - a
    return not d.get("open") and Ln > .5 and abs(np.array(d["d"]) @ X) > .98 and -.12 < q @ Yo < WALL_T + .2 and 0 < q @ X < Ln


class Room:
    """방 하나를 짓는 동안의 값. G = 문이 난 벽을 따라 x, 방 안쪽으로 y인 자리표(바닥이 z = 0). F0 = 같은 방향이되 z가 절대 높이인 자리표.
    use = 가구를 놓을 수 있는 네모 (x0, x1, y0, y1)."""

    def __init__(self, r, zf, ch, doors, inst):
        self.r = r; self.kind = r["kind"]; self.id = r["id"] + 1; self.zf = zf; self.ch = ch; self.ring = np.array(r["poly"]); self.P = Polygon(self.ring); self.doors = doors; self.inst = inst; n = len(self.ring)
        E = [(self.ring[i], self.ring[(i + 1) % n]) for i in range(n)]; a, b = next(((a, b) for a, b in E if any(door_on(a, b, d) for d in doors)), max(E, key=lambda e: np.hypot(*(e[1] - e[0]))))
        self.G = Frame((b[0], b[1], zf), a - b); self.F0 = Frame((b[0], b[1], 0), a - b); X, Y = self.G.X[:2], self.G.Y[:2]; q = self.ring - b; xs, ys = q @ X, q @ Y; x0, x1, y0, y1 = xs.min(), xs.max(), max(0., ys.min()), ys.max(); cx, cy = (x0 + x1) / 2, (y0 + y1) / 2; s = 1.
        rect = lambda s: Polygon([b + X * (cx + sx * (x1 - x0) / 2 * s) + Y * (cy + sy * (y1 - y0) / 2 * s) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))])
        while s > .3 and not self.P.buffer(.02).contains(rect(s)): s -= .06
        self.use = (cx - (x1 - x0) / 2 * s, cx + (x1 - x0) / 2 * s, cy - (y1 - y0) / 2 * s, cy + (y1 - y0) / 2 * s)
        # 무늬와 등의 축: 방의 긴 쪽(U)과 짧은 쪽(V), 그 귀퉁이. 마루는 긴 쪽으로 깔리고 타일과 천장판은 벽에서 시작한다
        U, V = (X, Y) if x1 - x0 >= y1 - y0 else (Y, -X); q = self.ring; self.axis = (U, V); self.corner = U * (q @ U).min() + V * (q @ V).min(); self.lamps = []; self.occ = []; self.wins = []; self.keep = []; self.fin_chairs = CHAIRS[0]
        for d in doors:      # 문 앞 1.1m와 문이 열리는 자리는 비운다
            if d.get("open"): continue
            t = np.array(d["d"]) / np.hypot(*d["d"]); n_ = np.array([-t[1], t[0]]); c = np.array(d["p"]); w = d["w"] / 2 + .15; self.keep.append(Polygon([c + t * w + n_ * 1.25, c - t * w + n_ * 1.25, c - t * w - n_ * 1.25, c + t * w - n_ * 1.25]))

    def put(self, proto, x, y, phi=0., tint=(1, 1, 1), z=0.):
        """가구 하나. phi = 방 자리표의 x에서 y 쪽으로 돈 각(도). 방 밖으로 나가는 자리는 버린다."""
        p = self.G.p(x, y, z)
        if not self.P.contains(Point(p[:2])): return False
        f = math.radians(phi); d = self.G.X * math.cos(f) + self.G.Y * math.sin(f); a = math.atan2(d[1], d[0])
        if self.P.area < .985 * self.P.minimum_rotated_rectangle.area and footprint(proto, p, a).difference(self.P).area > .05: return False      # 비스듬히 잘린 방에서 벽 밖으로 비어져 나오는 가구
        self.inst.setdefault(proto, []).append((p[0], p[1], p[2], a, *tint, self.id)); self.occ.append((footprint(proto, p, a), bounds()[proto][4] + z)); return True


def holes_on(a, X, Yo, Ln, zf, ch, doors, wins):
    """벽 하나의 구멍: (x0, x1, z0, z1, 종류, 문). 문은 이 방에 딸린 것만, 창은 이 벽 바깥의 외벽에 난 것만."""
    out = []
    for d in doors:
        q = np.array(d["p"]) - a; off = q @ Yo
        if abs(np.array(d["d"]) @ X) < .98 or not -.12 < off < WALL_T + .2: continue
        op = bool(d.get("open")); xc = q @ X; lo, hi = max(0. if op else .04, xc - d["w"] / 2), min(Ln - (0. if op else .04), xc + d["w"] / 2)
        if hi - lo > .5: out.append((lo, hi, zf, zf + (ch if op else 2.5 if d["b"] < 0 else 2.1), "open" if op else "out" if d["b"] < 0 else "door", d))
    for q0, q1, z0, z1, Xe in wins:
        if abs(Xe @ X) < .98 or abs((q0 - a) @ Yo - WALL_T) > .2 or z0 > zf + ch - .4: continue
        lo, hi = sorted(((q0 - a) @ X, (q1 - a) @ X)); lo, hi = max(lo, .03), min(hi, Ln - .03)
        if hi - lo > .3 and not any(lo < h[1] and hi > h[0] for h in out): out.append((lo, hi, z0, min(z1, zf + ch - .03), "win", None))
    return out


def shell(m, R, sp, lv, wins, info, a, top_level):
    """방의 껍데기: 바닥, 천장, 벽과 그 구멍들, 창 안쪽, 문틀, 걸레받이. 충돌에 쓸 벽 선분과 걸을 바닥도 적는다."""
    # 아주 큰 방은 빛 지도를 성기게 한다(빛이 완만하게 변한다)
    k = dict(room=R.id); L = dict(room=R.id, lm=.5 if R.P.area > 500 else 1); zf, ch, kind = R.zf, R.ch, R.kind; fin = R.fin; stair = kind == "stair"; n = len(R.ring); hw = sp["levels"][lv]["h"] if stair else ch
    if not stair:
        run = kind in CONTINUOUS; ax, o = (a, (0., 0.)) if run else (math.atan2(R.axis[0][1], R.axis[0][0]), R.corner)
        flat_poly(m, R.ring, zf + (LIFT if lv == 0 else 0.), fin.floor, 1, ax, o, tint=fin.floor_tint, room=R.id, lm=.5 if R.P.area > 500 else 1.5 if R.P.area < 90 else 1.2); info["floors"].append(dict(poly=R.ring.round(3).tolist(), z=round(zf, 3)))
    if not stair or top_level: flat_poly(m, R.ring, zf + hw if stair else zf + ch, fin.ceiling, -1, *((ax, o) if not stair else (a,)), **L, tint=(.5, .52, .53) if kind == "court" else (.32, .3, .28) if kind == "auditorium" and ch > 4 else (1, 1, 1))
    for i in range(n):
        p, q = R.ring[i], R.ring[(i + 1) % n]; Ln = float(np.hypot(*(q - p)))
        if Ln < .05: continue
        F = Frame((p[0], p[1], 0), q - p); X, Yo = F.X[:2], F.Y[:2]; H = holes_on(p, X, Yo, Ln, zf, hw, R.doors, wins); wall = "paint_white"; sheet = m.spread(F, (0, Ln), (zf, zf + hw), 0, R.id, L["lm"])
        for b0, b1, mat, tint in fin.bands(i, Ln, H):      # 벽을 높이로 나눠 재질을 바꾼다
            z0, z1 = zf + b0, zf + (hw if b1 is None else min(b1, hw))
            if z1 - z0 > .02: at = len(m); m.wall(F, (0, Ln), (z0, z1), 0, [h[:4] for h in H if h[2] < z1 and h[3] > z0], mat, -1, tint=tint, sheet=sheet, **L); shift_uv(m, at, zf)
            if b1 is not None and b1 < hw and kind in ("corridor", "stair", "lecture", "lab", "fitness") and mat != "tile_wall": [m.rect(F, (max(u0, 0), u1), (zf + b1 - .012, zf + b1 + .012), -.002, "paint_color", -1, tint=tuple(v * .45 for v in tint), **k) for u0, u1 in gaps(Ln, [h for h in H if h[2] < zf + b1 < h[3]])]
        cuts = sorted((h[0], h[1]) for h in H if h[4] != "win"); x = 0.
        for lo, hi in cuts + [(Ln, Ln)]:      # 문 사이의 벽: 걸레받이와 충돌 선분
            if lo - x > .05:
                if not stair and kind not in ("wc_m", "wc_f"): m.rect(F, (x, lo), (zf, zf + fin.base_h), -.012, "paint_color", -1, tint=fin.base, **k); m.flat(F, (x, lo), (-.012, 0), zf + fin.base_h, "paint_color", 1, tint=fin.base, **k)
                info["walls"].append([*np.round(F.p(x, 0, 0)[:2], 3).tolist(), *np.round(F.p(lo, 0, 0)[:2], 3).tolist()])
            x = max(x, hi)
        for lo, hi, z0, z1, what, d in H:
            h4 = (lo, hi, z0, z1)
            if what in ("win", "out"): yw = WALL_T - GLASS if what == "win" else WALL_T; info["windows"].append((R.id, [F.p(lo, yw, z0).tolist(), F.p(hi, yw, z0).tolist(), F.p(hi, yw, z1).tolist(), F.p(lo, yw, z1).tolist()], F.Y.tolist()))
            if what == "win":      # 창 안쪽: 벽 두께의 옆면과 창턱, 안에서 보이는 창틀
                yg = WALL_T - GLASS; m.reveal(F, h4, (0, yg), "paint_white", sill="laminate_white", **L); t = .06
                for x0, x1, a0, a1 in ((lo, lo + t, z0, z1), (hi - t, hi, z0, z1), (lo + t, hi - t, z0, z0 + t), (lo + t, hi - t, z1 - t, z1), ((lo + hi) / 2 - t / 2, (lo + hi) / 2 + t / 2, z0 + t, z1 - t)): m.rect(F, (x0, x1), (a0, a1), yg - .03, sp["s"].get("frame", "alu_bronze"), -1, **k)
                R.wins.append((F, lo, hi, z0, z1))
                if kind in BLINDS: blind(m, F, (lo, hi), (z0, z1), yg - .06, round(rnd("blind", sp["id"], lv, R.id, round(lo, 1)) ** 2 * 4) / 4, room=R.id)
            elif what == "open" and d.get("gap") and d["a"] == R.r["id"]:      # 꺾인 건물의 조각 사이: 벽 두께만큼의 틈에 바닥과 천장, 옆면을 댄다
                m.flat(F, (lo, hi), (0, T), zf + (LIFT if lv == 0 else 0.), fin.floor, 1, **k); m.flat(F, (lo, hi), (0, T), zf + hw, fin.ceiling, -1, **k); m.side(F, (0, T), (zf, zf + hw), lo, wall, 1, **k); m.side(F, (0, T), (zf, zf + hw), hi, wall, -1, **k)
                info["floors"].append(dict(poly=[np.round(F.p(u, v, 0)[:2], 3).tolist() for u, v in ((lo, -.05), (hi, -.05), (hi, T + .05), (lo, T + .05))], z=round(zf, 3)))
            elif what == "out": m.reveal(F, h4, (0, WALL_T), "paint_white", sill="stone_sill", **k); info["floors"].append(dict(poly=[np.round(F.p(u, v, 0)[:2], 3).tolist() for u, v in ((lo, -.1), (hi, -.1), (hi, WALL_T + .6), (lo, WALL_T + .6))], z=round(zf, 3)))
            elif what == "door":
                t = .05      # 문틀의 테. 문짝과 문턱은 문마다 한 번만(번호가 작은 쪽 방이) 만든다
                for x0, x1, a0, a1 in ((lo - t, lo, z0, z1 + t), (hi, hi + t, z0, z1 + t), (lo, hi, z1, z1 + t)): m.rect(F, (max(x0, 0), min(x1, Ln)), (a0, a1), -.014, "steel_frame", -1, **k)
                for x, sd in ((lo - t, -1), (hi + t, 1)): 0 < x < Ln and m.side(F, (-.014, 0), (z0, z1 + t), x, "steel_frame", sd, **k)
                if d["a"] == R.r["id"] or d.get("ka") == "elev": door_set(m, F, h4, d, R, info)
    if stair: stairs(m, R, sp, lv, info, top_level)


def door_set(m, F, h, d, R, info):
    """문 구멍의 옆면과 문턱, 문짝의 자리. 승강기면 닫힌 철문."""
    lo, hi, z0, z1 = h; k = dict(room=R.id); m.reveal(F, h, (-.005, T + .005), "steel_frame", sill="steel_kick", **k); info["floors"].append(dict(poly=[np.round(F.p(u, v, 0)[:2], 3).tolist() for u, v in ((lo, -.05), (hi, -.05), (hi, T + .05), (lo, T + .05))], z=round(z0, 3)))
    if "elev" in (d.get("ka"), d.get("kb")):
        for x0, x1 in ((lo, (lo + hi) / 2 - .004), ((lo + hi) / 2 + .004, hi)): m.rect(F, (x0, x1), (z0, z1), T / 2, "steel_chrome", -1, tint=(.8, .8, .82)); m.rect(F, (x0, x1), (z0, z1), T / 2, "steel_chrome", 1, tint=(.8, .8, .82))
        info["walls"].append([*np.round(F.p(lo, T / 2, 0)[:2], 3).tolist(), *np.round(F.p(hi, T / 2, 0)[:2], 3).tolist()]); info["elevators"].append(dict(p=np.round(F.p((lo + hi) / 2, T / 2, z0), 3).tolist(), n=np.round(-F.Y[:2], 3).tolist())); return
    two = hi - lo > 1.5; ang = math.atan2(F.X[1], F.X[0])
    for flip, (hx, yaw) in enumerate(((lo + .045, ang),) + (((hi - .045, ang + math.pi),) if two else ())):
        info["doors"].append(dict(p=np.round(F.p(hx, T / 2, z0), 3).tolist(), yaw=round(yaw, 4), w=round((hi - lo - .09) / (2 if two else 1), 3), a=d["a"] + 1, b=d["b"] + 1, flip=flip))


def stairs(m, R, sp, lv, info, top_level):
    """되돌아 오르는 계단(두 줄). 이 층 바닥의 참, 가운데 참, 그 사이의 두 줄을 짓고, 걸을 비탈을 적는다. 맨 위층은 참과 난간뿐이다.
    높이는 모두 이 층 바닥에서 잰다(G의 z)."""
    G, (x0, x1, y0, y1) = R.G, R.use; zf = R.zf; h = sp["levels"][lv]["h"]; k = dict(room=R.id); L = dict(room=R.id, lm=1); xm = (x0 + x1) / 2; ya = y0 + 1.2; n = max(8, round(h / 2 / .165)); run = min(y1 - ya - 1.1, n * .29); yb = ya + run; rise = h / 2 / n; tread = run / n
    pts = lambda u0, u1, v0, v1: [np.round(G.p(u, v, 0)[:2], 3).tolist() for u, v in ((u0, v0), (u1, v0), (u1, v1), (u0, v1))]
    m.flat(G, (x0, x1), (y0, ya), LIFT if lv == 0 else 0, "terrazzo", 1, **L); info["floors"].append(dict(poly=pts(x0, x1, y0, ya), z=round(zf, 3)))
    if lv > 0: m.flat(G, (x0, x1), (y0, ya), -.25, "paint_white", -1, **k)
    led_panel(m, R.F0, ((x0 + x1) / 2, y0 + .7), zf + (R.ch if top_level else h - .26), room=R.id)
    if top_level or run < 1.5:      # 오를 계단이 없는 쪽은 허리 높이의 벽으로 막는다
        m.box(G, (x0, xm), (ya, ya + .1), (0, 1.0), "paint_white", **k); info["walls"].append(pts(x0, xm, ya, ya)[0] + pts(x0, xm, ya, ya)[1]); return
    m.flat(G, (x0, x1), (yb, y1), h / 2, "terrazzo", 1, **L); m.flat(G, (x0, x1), (yb, y1), h / 2 - .2, "paint_white", -1, **k); info["floors"].append(dict(poly=pts(x0, x1, yb, y1), z=round(zf + h / 2, 3)))
    m.box(G, (xm - .06, xm + .06), (ya, yb), (0, h + 1.0), "paint_white", faces="xXyY", **k); info["walls"].append(pts(xm, xm, ya, yb)[0] + pts(xm, xm, ya, yb)[2])
    if lv == 0: m.box(G, (xm, x1), (ya - .1, ya), (0, h / 2), "paint_white", faces="yY", **k); info["walls"].append(pts(xm, x1, ya, ya)[0] + pts(xm, x1, ya, ya)[1])
    for (u0, u1), up, zb in (((x0, xm - .06), 1, 0.), ((xm + .06, x1), -1, h / 2)):      # 올라가는 줄(문에서 멀어지는 쪽), 돌아오는 줄
        v0, v1 = (ya, yb) if up > 0 else (yb, ya)
        for i in range(n):
            v = v0 + up * tread * i; z = zb + rise * i; m.rect(Frame(G.p(u0, v, 0), G.X[:2], -G.Y[:2] * up), (0, u1 - u0), (z, z + rise), 0, "terrazzo", 1, **k); m.flat(G, (u0, u1), tuple(sorted((v, v + up * tread))), z + rise, "terrazzo", 1, **k)
        m.quad([G.p(u0, v0, zb - .12), G.p(u1, v0, zb - .12), G.p(u1, v1, zb + h / 2 - .12), G.p(u0, v1, zb + h / 2 - .12)], "paint_white", -Z, **k)
        info["ramps"].append(dict(poly=pts(u0, u1, ya, yb), a=pts(u0, u0, v0, v0)[0], b=pts(u0, u0, v1, v1)[0], z0=round(zf + zb, 3), z1=round(zf + zb + h / 2, 3)))
        for u, out in ((u0, 1), (u1, -1)):      # 벽에 붙은 둥근 손잡이와 받침쇠
            q = lambda t, d, z: G.p(u + out * d, v0 + (v1 - v0) * t, zb + h / 2 * t + z); tube(m, [q(-.02, .0, .9), q(-.02, .075, .9), q(1.02, .075, .9), q(1.02, .0, .9)], .02, "steel_chrome", 8, .05, 2, False, **k)
            for t in (.12, .5, .88): tube(m, [q(t, .0, .82), q(t, .06, .83), q(t, .075, .88)], .007, "steel_chrome", 5, .02, 2, False, **k)
        for i in range(n): m.flat(G, (u0, u1), tuple(sorted((v0 + up * (tread * i + .012), v0 + up * (tread * i + .05)))), zb + rise * (i + 1) + .0015, "rubber_base", 1, tint=(.6, .6, .6), **k)      # 미끄럼 막이


# 여럿이 쓰는 넓은 방은 층고가 허락하는 만큼 천장을 올린다(열람실과 식당의 천장이 연구실과 같은 2.7m면 답답해 보인다)
LOFTY = ("reading", "stacks", "cafeteria", "lobby", "fitness", "lounge"); HIGH = 3.5


def rows(lo, hi, step, margin=0.):
    """구간에 고르게 놓는 자리들(양 끝에 margin)."""
    n = int((hi - lo - 2 * margin) / step); return [lo + margin + (hi - lo - 2 * margin - step * n) / 2 + step * (i + .5) for i in range(max(0, n))]


def furnish(m, R, sp, lv):
    """방 종류마다의 가구. 치수와 간격은 흔한 값이고 배치는 추정이다. 사람이 쓰는 가구는 쓰는 사람이 원형의 -x를 본다(phi로 돌린다)."""
    x0, x1, y0, y1 = R.use; lx, ly = x1 - x0, y1 - y0; put, kind, zf, F0 = R.put, R.kind, R.zf, R.F0; k = dict(room=R.id); cx, cy = (x0 + x1) / 2, (y0 + y1) / 2; zc = zf + R.ch; ship = bool(sp.get("ship")); age = R.fin.age; dice = lambda *q: rnd("furnish", sp["id"], lv, R.id, *q)
    tone = R.fin_chairs = CHAIRS[0 if ship or sp["id"] == "B1" else int(rnd("chairs", sp["id"]) * 4)]; seat = "chair_ply" if age == 0 and not ship and sp["id"] != "B1" and kind in ("lecture", "seminar", "club") else "chair"; plain = seat == "chair"
    W = Frame(F0.p(x0, y0, 0), F0.Y[:2], F0.X[:2])      # x0 쪽 옆벽에 붙이는 자리표: x가 벽을 따라(문 쪽에서 창 쪽으로), y가 방 안쪽
    for b in m.marks: hang(R, "mark_blind", b["p"], b["out"], (b["w"] / 6, b["h"] / 6, b["drop"]))      # 창을 만들며 적어 둔 블라인드(parts.blind)
    blocked = lambda x: any(abs((np.asarray(b["p"][:2]) - R.G.p(x, 0, 0)[:2]) @ R.G.X[:2]) < .6 and abs(np.asarray(b["out"][:2]) @ R.G.X[:2]) > .9 for b in m.marks)
    if kind in ("meeting", "seminar") and blocked(x0) and not blocked(x1): W = Frame(F0.p(x1, y1, 0), -F0.Y[:2], -F0.X[:2])      # 이쪽 옆벽에 창이 있으면 화이트보드를 맞은편 벽에 건다
    m.marks.clear(); on_wall = lambda proto, x, z, tint=(1, 1, 1), y=0.: hang(R, proto, W.p(x, y, z), -W.Y, tint)      # x0 쪽 옆벽에 건다
    jig = lambda *q: (dice("j", *q) - .5)      # 의자는 줄이 맞지 않는다
    def around(tx, ty, d, ss, proto="chair", tint=(1, 1, 1)):      # 탁자 양쪽에 마주 앉는 의자
        for s in ss:
            for sg in (-1, 1): put(proto, tx + s + jig(tx, ty, s, sg) * .08, ty + sg * (d + jig(ty, tx, sg, s) * .14), 90 * sg + jig(s, sg, tx, 7) * (50 if proto in ("office_chair", "stool") else 16), tint)
    if ship and ship_rooms.furnish(m, R, sp, lv): return      # 배에만 있는 방(선교, 선실). 나머지는 건물과 같다
    if kind in ("lecture", "seminar"):
        whiteboard(m, W, (max(.6, ly / 2 - 2.4), min(ly - .6, ly / 2 + 2.4)), (zf + .85, zf + 2.05), 0, room=R.id); bw = min(ly - .6, ly / 2 + 2.4) - max(.6, ly / 2 - 2.4); on_wall("mark_board", ly / 2, zf + 1.45, (bw / 8, 1.2 / 4, 0)); on_wall("clock", min(ly - .4, ly / 2 + 2.9), zf + 2.25)
        if kind == "lecture":
            put("podium", x0 + 1.6, y0 + min(2.3, ly * .3), 180); ys = rows(y0 + .9, y1 - .5, 1.3)      # 교탁의 앞은 학생 쪽이다
            if len(ys) >= 4 and ly - 1.4 - 1.3 * len(ys) >= .6: ys = [y + (-.3 if i < len(ys) // 2 else .3) for i, y in enumerate(ys)]      # 가운데 통로
            for r, xr in enumerate(np.arange(x0 + 3.6, x1 - 1.3, 1.05)):
                for j, y in enumerate(ys):
                    put("desk2", xr + .225, y)
                    for s in (-.325, .325): out = dice("c", r, j, s); put(seat, xr + (.62 if out > .3 else .78) + jig(r, j, s) * .05, y + s + jig(j, r, s) * .05, jig(s, r, j) * (10 if out > .12 else 45), tone[(r * 5 + j) % 3] if plain else (1, 1, 1))
            px = min(x0 + 4.4, x1 - .5)      # 얕은 방에서는 프로젝터를 당겨 단다. 영사 거리가 1.8m도 안 되면 막과 함께 달지 않는다
            if px - x0 - .475 >= 1.8: projector(m, F0, (px, cy), zc, room=R.id); on_wall("screen_case", ly / 2, zc, y=.3); hang(R, "mark_lens", F0.p(px - .175, cy + .08, zc - .342), -W.Y); R.lamps.append(dict(p=F0.p(px, cy, zc)))
        else:
            n = max(1, min(3, int((lx - 3.) / 2.4)))
            for i in range(n): tx = cx + .6 + (i - (n - 1) / 2) * 2.4; put("table_meeting", tx, cy, 90); around(tx, cy, .95, (-.8, 0, .8), seat, tone[i % 3] if plain else (1, 1, 1))
    elif kind == "meeting":
        put("table_meeting", cx, cy, 90); around(cx, cy, 1., (-.8, 0, .8), "office_chair"); whiteboard(m, W, (max(.4, ly / 2 - 1.2), min(ly - .4, ly / 2 + 1.2)), (zf + .9, zf + 2.0), 0, room=R.id); on_wall("mark_board", ly / 2, zf + 1.45, ((min(ly - .4, ly / 2 + 1.2) - max(.4, ly / 2 - 1.2)) / 8, 1.1 / 4, 0)); R.ch > 2.5 and on_wall("clock", ly / 2, zf + 2.25)
    elif kind == "office":
        case = lambda i: "bookshelf_b" if dice("b", i) > .5 else "bookshelf"
        if lx < 5.2:      # 좁은 방: 창가의 책상 하나, 옆벽의 책장과 서류장, 손님 의자
            put("office_desk", cx, y1 - 1.45, 90); put("office_chair", cx + jig(1) * .2, y1 - .75, 90 + jig(2) * 60); put("cabinet", x1 - .24, y0 + 1.4, 0, (.92, .92, .9)); put("chair", cx - .3, y1 - 2.6, -90 + jig(3) * 30, tone[0])
            for i, y in enumerate(rows(y0 + .8, y1 - 2.2, .92)[:3]): put(case(i), x0 + .16, y, 180)
        else:      # 넓은 방: 마주 보는 책상의 줄, 벽의 서류장
            for x in rows(x0 + .4, x1 - .8, 1.6):
                for y in rows(y0 + 1.4, y1 - .3, 2.9):
                    for sg in (-1, 1): put("office_desk", x, y + sg * .36, 90 * sg); put("office_chair", x + jig(x, y, sg) * .25, y + sg * (1.02 + dice(x, y, sg) * .2), 90 * sg + jig(y, sg, x) * 70)
            for i, y in enumerate(rows(y0 + 1.2, y1 - .4, .95)[:4]): put("cabinet" if i % 3 != 2 else case(i), x1 - (.24 if i % 3 != 2 else .16), y, 0, (.9, .9, .88))
    elif kind == "lab":
        ys = rows(y0 + 1.3, y1 - .9, 3.2) or ([cy + .2] if ly > 3.6 else [])
        for y in ys:
            for x in rows(x0 + .9, x1 - .9, 3.4): put("lab_bench", x, y, 90); around(x, y, 1.05, (-1., 0, 1.), "stool")
        if lx > 6.5: place(R, "fume_hood", x1 - .43, y1 - 1.1, 0)
        for y in rows(y0 + 1., y1 - 1., .95)[:5]: place(R, "cabinet", x0 + .24, y, 180, (.86, .9, .9))
    elif kind in ("prep", "storage", "archive"):
        for y in rows(y0 + .3, y1 - .3, 1.25):
            put("rack", x0 + .28, y, 180)
            if lx > 2.6: put("rack", x1 - .28, y, 0)
        if kind == "archive":
            for x in rows(x0 + 1.4, x1 - 1.4, 1.5):
                for i, y in enumerate(rows(y0 + 1.2, y1 - .5, 1.0)): put("bookshelf_b" if i % 2 else "bookshelf", x, y, 180)
    elif kind == "dorm":
        for sg, xw in ((1, x0), (-1, x1)):      # 양쪽 벽을 따라 침대, 책상, 옷장
            f = 0 if sg > 0 else 180; put("bed" if dice("bed", sg) > .5 else "bed_b", xw + sg * .52, y1 - 1.05, 90, tuple(np.array([(1, 1, 1), (.75, .85, .8), (1, .9, .82), (.8, .82, 1)][int(dice("c", sg) * 4)]))); put("office_desk", xw + sg * .37, y1 - 2.85, f); put("office_chair", xw + sg * (1.0 + dice("o", sg) * .15), y1 - 2.85, f + jig("o", sg) * 60); put("wardrobe", xw + sg * .31, y0 + .55, 180 - f)
    elif kind in ("lounge", "club"):
        cloth = [((.16, .2, .26), (.3, .12, .1)), ((.2, .24, .2), (.34, .26, .16)), ((.12, .13, .15), (.36, .3, .24))][int(rnd("sofa", sp["id"]) * 3)]; edge = x0 + .5
        for y in rows(y0 + .6, y1 - .4, 3.2):
            put("sofa", x0 + .5, y, 180, cloth[0]); put("table_low", x0 + 1.5, y); edge = x0 + 2.
            if lx > 4: put("sofa", x0 + 2.5, y, 0, cloth[1]); edge = x0 + 3.2
        if kind == "club":
            for y in rows(y0 + .6, y1 - .4, .92)[:5]: put("locker", x1 - .27, y, 0)
            for x in rows(x0 + 3.4, x1 - 1., 2.2): put("table_cafe", x, cy + .5, 90); around(x, cy + .5, .65, (-.3, .3), seat, tone[1] if plain else (1, 1, 1))
        else:
            put("vending", x1 - .45, y0 + .8, 0); put("dispenser", x1 - .02, y0 + 1.7, 0)
            for x in rows(edge + .8, x1 - 1.4, 2.6):      # 넓은 휴게실의 나머지 바닥: 식탁과 의자
                for y in rows(y0 + 2.4, y1 - .8, 2.6): put("table_cafe", x, y, 90); around(x, y, .62, (-.3, .3), "chair", tone[int(dice(x, y) * 3) % 3])
    elif kind == "shop":
        for x in rows(x0 + 1., x1 - 1., 1.6):
            for y in rows(y0 + 1.5, y1 - .5, 1.3): put("rack", x, y, 90)
        put("office_desk", x0 + 1.2, y0 + 1., 90)
    elif kind == "cafeteria":
        back = 2.6 if ly > 7 and not ship else .5      # 배식대는 창 쪽 벽, 손님은 방 안쪽에서 온다
        for x in rows(x0 + .6, x1 - .6, 2.1):
            for y in rows(y0 + 1.2, y1 - back, 2.3): put("table_cafe", x, y, 90); around(x, y, .62, (-.3, .3), tint=(.5, .28, .1) if age != 1 else (.12, .28, .24))
        if back > 1:
            xs = rows(x0 + .8, x1 - 1.8, 1.5)[:6]
            for x in xs: put("counter", x, y1 - 1.35, 90)
            if xs: put("tray_cart", max(xs) + 1.25, y1 - 1.3, 90)
            hang(R, "menu_board", F0.p(cx, y1 - 1.1, zf + 2.35), F0.Y)
    elif kind == "reading":
        for x in rows(x0 + .8, x1 - .8, 2.6):
            for y in rows(y0 + 1.3, y1 - .6, 2.7): put("reading_table", x, y, 90); around(x, y, .85, (-.45, .45), tint=tone[2])
    elif kind == "stacks":
        for i, x in enumerate(rows(x0 + .8, x1 - .8, 1.7)):
            for j, y in enumerate(rows(y0 + 1.4, y1 - .6, 2.9)): put(("stack", "stack_b", "stack_c")[int(dice(i, j) * 3) % 3], x, y, 0)
    elif kind == "court": court(m, R, x0, x1, y0, y1)
    elif kind == "auditorium": auditorium(m, R, sp, x0, x1, y0, y1)
    elif kind == "fitness":
        for y in rows(y0 + 1., y1 - 1., 1.3): put("treadmill", x1 - 1.3, y, 0)
        for x in rows(x0 + 1., x1 - 3.5, 2.4):
            for y in rows(y0 + 1.8, y1 - 1.2, 3.): put("weight_bench", x, y, 90)
        m.rect(Frame(F0.p(x0, y0, 0), F0.Y[:2], F0.X[:2]), (.6, ly - .3), (zf + .35, zf + 2.0), .012, "mirror", 1, **k)      # 벽의 거울
    elif kind == "locker":
        for y in rows(y0 + .5, y1 - .3, .92): put("locker", x0 + .27, y, 180); put("locker", x1 - .27, y, 0)
        for y in rows(y0 + 1.2, y1 - .8, 2.2): put("bench", cx, y)
    elif kind == "laundry":
        for y in rows(y0 + .5, y1 - .3, .68): put("washer", x1 - .34, y, 0)
        put("bench", x0 + .4, cy)
    elif kind == "workshop":
        for y in rows(y0 + 1., y1 - .6, 2.4): put("workbench", x1 - .5, y, 0)
        for y in rows(y0 + .8, y1 - .4, 1.25)[:4]: put("rack", x0 + .28, y, 180)
    elif kind in ("wc_m", "wc_f"):
        n = max(1, int((lx - .2) / .95)); w = (lx - .1) / n; yb = y1 - 1.5; tint = (.42, .52, .58) if kind == "wc_m" else (.62, .5, .47)      # 안쪽 벽을 따라 칸, 문 쪽에 세면대
        for i in range(n):
            xa = x0 + .05 + w * i; put("toilet", xa + w / 2, y1 - .45, 90); put("partition", xa + w / 2, yb, 90, tint); spare = (w - .9) / 2
            if spare > .01: [m.box(F0, (a, a + spare), (yb - .012, yb + .012), (zf + .12, zf + 1.95), "plastic_seat", faces="yYzZ", tint=tint, **k) for a in (xa, xa + w - spare)]      # 남는 폭의 메움판
            if i: put("partition_side", xa, yb, 90, tint)
        for y in rows(y0 + .5, yb - .9, .75)[:3]: put("sink", x0 + .53, y, 180)
        if kind == "wc_m":
            us = rows(y0 + .5, yb - .9, .8)[:3]
            for i, y in enumerate(us):
                put("urinal", x1 - .32, y, 0)
                if i: m.box(F0, (x1 - .45, x1), ((us[i - 1] + y) / 2 - .008, (us[i - 1] + y) / 2 + .008), (zf + .55, zf + 1.35), "plastic_seat", faces="xyYzZ", tint=tint, **k)      # 소변기 가림판
    elif kind == "corridor":
        if R.P.area > 30 and ship: put("extinguisher", x0 + .12, y0 + .15)
        corridor(R, sp, lv)
    landing(R, sp, lv)


def court(m, R, x0, x1, y0, y1):
    """체육관: 농구 코트의 선(28 x 15m 비율), 배구 코트의 선, 벽 보호대의 이음, 전광판, 긴 의자, 공 수레."""
    F0, zf = R.F0, R.zf; k = dict(room=R.id); lx, ly = x1 - x0, y1 - y0; cx, cy = (x0 + x1) / 2, (y0 + y1) / 2; z = zf + .036; white, blue = dict(mat="paint_road_white", tint=(1, 1, 1)), dict(mat="paint_color", tint=(.05, .16, .42))
    R.put("hoop", x0 + .6, cy, 180); R.put("hoop", x1 - .6, cy, 0); w, h, e = min(28., lx - 2.4) / 2, min(15., ly - 3) / 2, .05
    def line(x, y, c, up=0.): m.flat(F0, x, y, z + up, c["mat"], 1, tint=c["tint"], **k)
    def arc(ox, oy, r, a0, a1, c, t=.05, n=28):
        A = np.radians(np.linspace(a0, a1, n + 1)); q = lambda a, s: F0.p(ox + math.cos(a) * s, oy + math.sin(a) * s, z)
        for a, b in zip(A[:-1], A[1:]): m.quad([q(a, r - t), q(b, r - t), q(b, r), q(a, r)], c["mat"], Z, tint=c["tint"], **k)
    for a, b, c, d in ((-w, w, -h, -h + e), (-w, w, h - e, h), (-w, -w + e, -h, h), (w - e, w, -h, h), (-e / 2, e / 2, -h, h)): line((cx + a, cx + b), (cy + c, cy + d), white)
    arc(cx, cy, 1.8, 0, 360, white)
    for s in (-1, 1):      # 자유투 구역(칠한 바닥), 반원, 석 점 선
        g = cx + s * w; X = lambda a, b: tuple(sorted((g - s * a, g - s * b))); m.flat(F0, X(.05, 5.8), (cy - 2.45, cy + 2.45), zf + .033, "paint_color", 1, tint=(.07, .19, .36), **k)
        for y in (-2.45, 2.4): line(X(0, 5.8), (cy + y, cy + y + e), white)
        line(X(5.75, 5.8), (cy - 2.45, cy + 2.45), white); arc(g - s * 5.8, cy, 1.8, 90 if s > 0 else -90, 270 if s > 0 else 90, white, n=16); r = min(6.75, h - .95); q = math.degrees(math.asin(min(1, (h - .9) / 6.75))) if h - .9 < 6.75 else 90; arc(g - s * 1.575, cy, 6.75, 180 - q if s > 0 else -q, 180 + q if s > 0 else q, white)
        for y in (-1, 1): line(X(0, 1.575 + 6.75 * math.cos(math.radians(q))), tuple(sorted((cy + y * (6.75 * math.sin(math.radians(q)) - e), cy + y * 6.75 * math.sin(math.radians(q))))), white)
    v = min(9., w - 1); u = min(4.5, h - 1)      # 배구 코트의 선은 다른 색으로 겹친다
    for a, b, c, d in ((-v, v, -u, -u + e), (-v, v, u - e, u), (-v, -v + e, -u, u), (v - e, v, -u, u), (-3 - e, -3, -u, u), (3, 3 + e, -u, u)): line((cx + a, cx + b), (cy + c, cy + d), blue, .0015)
    for i in range(len(R.ring)):      # 보호대의 이음과 윗단
        p, q = R.ring[i], R.ring[(i + 1) % len(R.ring)]; L = float(np.hypot(*(q - p))); F = Frame((p[0], p[1], 0), q - p); busy = [((np.array(d["p"]) - p) @ F.X[:2], d["w"] / 2 + .1) for d in R.doors if abs((np.array(d["p"]) - p) @ F.Y[:2]) < .5]
        for u_ in np.arange(1.2, L, 1.2): any(abs(u_ - c) < g for c, g in busy) or m.rect(F, (u_ - .006, u_ + .006), (zf + .1, zf + 1.98), -.003, "plastic_dark", -1, **k)
    hang(R, "scoreboard", F0.p(cx, y1, zf + 5.6), F0.Y)
    for x in rows(x0 + 4, x1 - 4, 1.6): R.put("bench", x, y1 - .5, 90)
    place(R, "ball_cart", x0 + 1.2, y0 + 1.6, 0)


def auditorium(m, R, sp, x0, x1, y0, y1):
    """강당: 무대와 계단, 겹친 막과 가로막, 무대 조명, 좌석의 줄과 세 통로, 창의 암막."""
    F0, zf, G = R.F0, R.zf, R.G; k = dict(room=R.id); lx, ly = x1 - x0, y1 - y0; cy = (y0 + y1) / 2; sx = x0 + min(7., lx * .22); L = dict(room=R.id, lm=1); tint = SEATS[int(rnd("seat", sp["id"]) * 3)]; tall = R.ch > 4; red = (.2, .022, .03) if tint[0] > .1 else (.035, .05, .095)
    at = len(m); m.flat(F0, (x0, sx), (y0, y1), zf + .9, "wood_floor", 1, tint=(.8, .66, .5), **L); m.side(F0, (y0, y1), (zf, zf + .86), sx, "wood_slat", 1, **L); m.side(F0, (y0, y1), (zf + .86, zf + .9), sx + .03, "laminate_walnut", 1, **k); m.flat(F0, (sx, sx + .03), (y0, y1), zf + .9, "laminate_walnut", 1, **k); m.flat(F0, (sx, sx + .03), (y0, y1), zf + .86, "laminate_walnut", -1, **k)
    for s in (-1, 1):      # 무대로 오르는 계단
        yc = cy + s * (ly / 2 - 1.3)
        for i in range(5): m.box(F0, (sx, sx + .3 * (5 - i)), (yc - .6, yc + .6), (zf + .15 * i, zf + .15 * (i + 1)), "laminate_walnut", faces="XyYZ", tint=(1, .95, .9), **k)
    top = min(R.ch - .15, 6.2)
    if R.ch > 3.4:
        drape(m, F0, x0 + .5, y0 + .3, y1 - .3, zf + .92, zf + top, red, R.id)      # 뒷막
        for a, b in ((y0 + .1, y0 + min(2.6, ly * .16)), (y1 - min(2.6, ly * .16), y1 - .1)): drape(m, F0, sx - .55, a, b, zf + .92, zf + top, red, R.id)      # 걷어 둔 앞막
        drape(m, F0, sx - .45, y0 + .1, y1 - .1, zf + top - .95, zf + top, red, R.id, 5.)      # 머리막
        m.box(F0, (sx - .3, sx - .2), (y0 + .1, y1 - .1), (zf + top - .06, zf + top), "plastic_dark", **k)
        for y in rows(y0 + 1.2, y1 - 1.2, 1.9):      # 무대를 비추는 등
            for x in (sx + 2.2,): p = F0.p(x, y, zf + R.ch - .5); m.beam(p + Z * .5, p, .03, .03, "steel_gray", **k); m.beam(p, p - F0.X * .22 - Z * .16, .15, .15, "plastic_dark", **k); q = p - F0.X * .2205 - Z * .1605; n = -F0.X * .81 - Z * .59; t = np.cross(n, F0.Y); m.quad([q + F0.Y * .06 + t * .06, q - F0.Y * .06 + t * .06, q - F0.Y * .06 - t * .06, q + F0.Y * .06 - t * .06], "led", n, group="emit", glow=1., **k)
            m.light(F0.p(sx - 2.2, y, zf + R.ch - 1.), power=14. if tall else 1.2, room=R.id, spill=0.)
    R.put("podium", sx - 1.3, cy + ly * .2, 180, z=.9)
    dk = [x for x in np.arange(sx + 2.5, x1 - 1.5, .95)]; mid = [ly * .25, ly * .75] if ly > 16 else []
    for x in dk:
        for y in rows(y0 + 1.2, y1 - 1.2, .56):
            if abs(y - cy) > .9 and all(abs(y - y0 - q) > .75 for q in mid): R.put("seat", x, y, 0, tint)


def drape(m, F, x, y0, y1, z0, z1, tint, room, per=4.2):
    """무대의 막: 1m에 주름 per개. x를 보는 쪽이 앞이다."""
    n = max(8, int((y1 - y0) * per * 6)); Y = np.linspace(y0, y1, n + 1); X = x + .07 * np.sin((Y - y0) * per * 2 * math.pi) + .025 * np.sin((Y - y0) * per * 2.3); dx = np.gradient(X, Y); N = [(F.X - F.Y * d) / math.hypot(1, d) for d in dx]
    for i in range(n): m.quad([F.p(X[i], Y[i], z0), F.p(X[i + 1], Y[i + 1], z0), F.p(X[i + 1], Y[i + 1], z1), F.p(X[i], Y[i], z1)], "fabric", F.X, uv=[(Y[i] * 1.6, z0), (Y[i + 1] * 1.6, z0), (Y[i + 1] * 1.6, z1), (Y[i] * 1.6, z1)], normals=[N[i], N[i + 1], N[i + 1], N[i]], tint=tint, room=room)


def walls_busy(R, i, wins, zf, ch):
    """벽 i에 문이나 창이 났는가(한 벽만 다르게 바르는 방에서 쓴다)."""
    p, q = R.ring[i], R.ring[(i + 1) % len(R.ring)]; L = float(np.hypot(*(q - p)))
    if L < .05: return True
    F = Frame((p[0], p[1], 0), q - p); return bool(holes_on(p, F.X[:2], F.Y[:2], L, zf, ch, R.doors, wins))


def build_level(sp, pl, lv, m):
    """한 층을 Mesh에 짓는다. 반환: info(rooms, doors, walls, floors, ramps, elevators, windows, inst). windows = 빛을 굽는 데 쓰는 창(방, 네 꼭짓점, 바깥 법선)."""
    L = sp["levels"][lv]; zf = L["z"]; plan = pl["levels"][lv]; n = len(sp["levels"]); a = pl["angle"]; inst = {}; info = dict(rooms=[], doors=[], walls=[], floors=[], ramps=[], elevators=[], windows=[], inst=inst)
    win = lambda l: [(e["F"].p(h[0], 0, 0)[:2], e["F"].p(h[1], 0, 0)[:2], h[2], h[3], e["F"].X[:2]) for e in sp["edges"] + sp["inner"] for h in e["holes"][l]]; kinds = {r["id"]: r["kind"] for r in plan["rooms"]}
    for d in plan["doors"]: d["ka"] = kinds.get(d["a"]); d["kb"] = kinds.get(d["b"])
    for r in plan["rooms"]:
        if r["kind"] == "elev": continue      # 승강기 통로는 닫힌 문 뒤라 보이지 않는다
        tall = r["tall"]; ch = sp["top"] - zf - .4 if tall else L["h"] - .3 if r["kind"] == "stair" else max(min(HIGH, L["h"] - .6), min(2.7, L["h"] - .5)) if r["kind"] in LOFTY else min(2.5 if r["kind"] == "corridor" else 2.7, L["h"] - .5)
        R = Room(r, zf, ch, [d for d in plan["doors"] if r["id"] in (d["a"], d["b"])], inst); wins = [w for l in (range(lv, n) if tall else [lv]) for w in win(l)]; R.busy_walls = {i for i in range(len(R.ring)) if walls_busy(R, i, wins, zf, ch)}; R.fin = Finish(R, sp)
        shell(m, R, sp, lv, wins, info, a, lv == n - 1 or any(k <= lv + 1 and g.contains(R.P.centroid) for k, g in sp.get("lows", []))); at = len(m.lights); lamps = lights(m, R, a, sp); R.lamps = m.lights[at:]; furnish(m, R, sp, lv)
        if r["kind"] not in ("bridge",): ceiling(R, sp, lv); fittings(m, R, sp, lv); clutter(R, sp, lv)
        info["rooms"].append(dict(id=R.id, kind=r["kind"], name=NAME.get(r["kind"], "방"), poly=R.ring.round(2).tolist(), z=round(zf, 3), h=round(ch, 2), floor=R.fin.floor, lamps=lamps))
    return info
