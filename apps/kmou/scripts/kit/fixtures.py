"""복도 벽에 거는 것의 자리를 찾는다: 승강기와 계단 옆의 층 안내판, 게시판, 정수기, 1층의 자판기.

문과 창을 피한 벽의 빈 구간만 쓴다. 문 옆 0.45m는 방 번호판의 자리라 남긴다(번호판은 화면이 문마다 붙인다).
벽에 거는 원형(furniture.py)은 x = 0이 벽면이고 -x가 앞이다. 자리는 모두 추정이다.
"""
import math

import numpy as np
from mesh import Frame
from shapely.geometry import Polygon
from spec import WALL_T

PLATE = .45      # 문 옆에 비워 두는 폭(번호판)
FRONT = 1.3      # 마주 서서 읽는 것(게시판, 안내판) 앞에 비어 있어야 하는 깊이(m)


def hang(R, proto, p, out, tint=(1, 1, 1)):
    """벽에 하나 건다. p = 벽면의 자리(동, 북, 높이), out = 벽 속을 보는 방향."""
    R.inst.setdefault(proto, []).append((float(p[0]), float(p[1]), float(p[2]), math.atan2(out[1], out[0]), *tint, R.id))


class Run:
    """벽의 빈 구간 하나. F = 벽의 자리표(x = 벽을 따라, y = 방 바깥쪽), (a, b) = 구간."""

    def __init__(self, F, a, b): self.F, self.a, self.b = F, a, b


def runs(R, sp, lv):
    """이 방의 벽에서 문과 창을 뺀 빈 구간들. 반환: (구간들, [(특별한 문의 종류, 벽의 차례, 자리, 문 가운데의 점)])."""
    n = len(R.ring); out, gates = [], []
    for i in range(n):
        p, q = R.ring[i], R.ring[(i + 1) % n]; Ln = float(np.hypot(*(q - p)))
        if Ln < .6: continue
        F = Frame((p[0], p[1], 0), q - p); X, Y = F.X[:2], F.Y[:2]; cut = []
        for d in R.doors:
            v = np.array(d["p"]) - p
            if abs(np.array(d["d"]) @ X) < .98 or not -.12 < v @ Y < WALL_T + .2: continue
            u = float(v @ X); w = d["w"] / 2; kinds = (d.get("ka"), d.get("kb")); gate = next((k for k in ("elev", "stair") if k in kinds), "out" if d["b"] < 0 else None); m = 0. if d.get("open") else .3 if gate == "elev" else PLATE; cut.append((u - w - m, u + w + m))
            if gate and -.5 < u < Ln + .5: gates.append((gate, len(out), u, F, F.p(u, 0, 0)[:2]))
        for e in sp["edges"]:
            if abs(e["F"].X[:2] @ X) < .98 or abs((e["a"] - p) @ Y - WALL_T) > .25: continue
            for h in e["holes"][lv]:
                if h[2] < R.zf + 2.1: a, b = sorted(((e["F"].p(h[0], 0, 0)[:2] - p) @ X, (e["F"].p(h[1], 0, 0)[:2] - p) @ X)); cut.append((a - .1, b + .1))
        x = .12
        for a, b in sorted(cut) + [(Ln - .12, Ln)]:      # 창은 같은 줄의 다른 방 것까지 들어 있다. 이 벽 안의 몫만 쓴다
            a = min(a, Ln - .12)
            if a - x > .3: out.append(Run(F, x, a))
            x = max(x, b)
    return out, gates


def open_front(R, F, u):
    """벽의 자리 u 앞에 사람이 마주 설 만큼 방이 트여 있는지. 복도 끝의 틈이나 꺾인 모서리는 게시판이 걸려도 앞에 설 수 없다."""
    return R.P.contains(Polygon([F.p(x, y, 0)[:2] for x, y in ((u - .3, -.04), (u + .3, -.04), (u + .3, -FRONT), (u - .3, -FRONT))]))


def take(free, w, near=None, keep=(), far=1e9, ok=None):
    """너비 w가 드는 가장 가까운 빈 자리를 떼어 낸다. near = 가까워야 할 점, keep = [(점, 거리)] 떨어져야 할 점, ok(자리표, 자리) = 더 볼 조건. 반환: (자리표, 벽을 따른 자리) 또는 None."""
    best = None
    for r in free:
        if r.b - r.a < w: continue
        lo, hi = r.a + w / 2, r.b - w / 2; c = (lo + hi) / 2 if near is None else min(max(float((np.asarray(near) - r.F.o[:2]) @ r.F.X[:2]), lo), hi)
        for u in ([c] if near is not None else [c, lo, hi]):
            p = r.F.p(u, 0, 0)[:2]; d = 0. if near is None else float(np.hypot(*(p - near)))
            if d < far and all(np.hypot(*(p - q)) > s for q, s in keep) and (ok is None or ok(r.F, u)) and (best is None or d < best[0] or near is None and r.b - r.a > best[1].b - best[1].a): best = (d, r, u)
    if not best: return None
    _, r, u = best; free.remove(r); free += [Run(r.F, a, b) for a, b in ((r.a, u - w / 2 - .08), (u + w / 2 + .08, r.b)) if b - a > .3]; return r.F, u


def guide(R, free, gates):
    """승강기와 계단 문 옆의 층 안내판. 둘이 나란하면 하나로 충분하다."""
    told = []
    for g in gates:
        if any(np.hypot(*(g[4] - q)) < 8 for q in told): continue
        at = take(free, .96, g[4], far=4.5, ok=lambda F, u: open_front(R, F, u))
        if at: hang(R, "directory", at[0].p(at[1], 0, R.zf + 1.5), at[0].Y); told.append(g[4])


HALL = ("reading", "stacks", "court", "auditorium", "cafeteria", "lounge", "lab", "workshop")      # 복도 없이 계단이 바로 나는 건물에서 복도 노릇을 하는 방


def landing(R, sp, lv):
    """복도가 없는 건물(도서관 본동, 조파수조실험동)은 계단이 큰 방으로 바로 난다. 안내판을 그 방의 계단 문 옆에 건다."""
    if R.kind in HALL and any("stair" in (d.get("ka"), d.get("kb")) or "elev" in (d.get("ka"), d.get("kb")) for d in R.doors):
        free, gates = runs(R, sp, lv); guide(R, free, [g for g in gates if g[0] in ("elev", "stair")])


def corridor(R, sp, lv):
    """복도 조각 하나에 거는 것들."""
    free, gates = runs(R, sp, lv); zf = R.zf; lifts = [g for g in gates if g[0] == "elev"]; stairs = [g for g in gates if g[0] == "stair"]; put = lambda proto, at, z, tint=(1, 1, 1): hang(R, proto, at[0].p(at[1], 0, zf + z), at[0].Y, tint)
    clear = [(g[4], 2.2) for g in lifts]      # 승강기 맞은편에 무엇을 걸면 문을 나선 사람의 앞을 가로챈다
    for g in lifts:      # 부름 단추는 문 바로 옆
        for s in (1, -1):
            u = g[2] + s * .72; p = g[3].p(u, 0, 0)[:2]
            if any(r.F is g[3] and r.a - .32 < u - .06 and u + .06 < r.b for r in free): hang(R, "lift_call", g[3].p(u, 0, zf + 1.1), g[3].Y); break
    guide(R, free, lifts + stairs)
    long = max(np.ptp(R.ring @ R.G.X[:2]), np.ptp(R.ring @ R.G.Y[:2])); wide = min(np.ptp(R.ring @ R.G.X[:2]), np.ptp(R.ring @ R.G.Y[:2])) if len(R.ring) == 4 else 2.4
    if R.P.area < 12: return
    home = (lifts or stairs or [None])[0]
    if home and lv % 2 == 0 and wide > 1.9:
        at = take(free, .62, home[4], clear, far=16)
        if at: put("dispenser", at, 0)
    if home and lv == 0 and wide > 2.3:
        at = take(free, 2.1, home[4], clear, far=26)
        if at:
            for s in (-.52, .52): p = at[0].p(at[1] + s, -.42, zf); hang(R, "vending", p, at[0].Y)
    for _ in range(max(1, int(long / 26)) if long > 7 else 0):
        at = take(free, 1.9, None, clear, ok=lambda F, u: open_front(R, F, u))
        if at: put("notice_board", at, 1.52); clear.append((at[0].p(at[1], 0, 0)[:2], 12.))
