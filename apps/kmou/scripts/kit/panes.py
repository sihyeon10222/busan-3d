"""창 한 장에 실어 보내는 값. 창 너머의 방은 형상이 아니라 화면의 셈(src/features/campus/lib/room-box.ts)이 그린다.

묶음(group): pane = 유리까지 한 장(방을 짓지 않은 건물, 멀리서 보는 판), room = 방을 받지 않은 층의 창 너머. 앞에 유리가 따로 있다.
more: (갈래, 방의 씨앗, 층). 이웃한 창 몇이 같은 씨앗을 받아 한 방이 된다.
"""
import numpy as np
from parts import rnd

PLAIN, HOME, BARE, ROLL = 0, 1, 9, 10      # room-box.ts의 PANE과 같은 값. ROLL + 0~4 = 네 칸으로 센 만큼 내려온 롤 블라인드
HOMES = ("house", "villa", "dorm", "apartment")
ROOM = 7.4      # 창이 이 길이 안에 있으면 한 방으로 친다(m)


def kind_of(s): return HOME if s["kind"] in HOMES else PLAIN


def lit_key(F, hole):
    """방 하나의 임의 값(0~1). 가까운 판과 먼 판이 같은 값을 받아야 다가갈 때 켜진 창이 바뀌지 않는다."""
    return .004 + .99 * rnd("lit", round(float(F.o[0]), 1), round(float(F.o[1]), 1), int(hole[0] // ROOM), round(hole[2], 1))


def seed_of(F, hole): return rnd("room", round(float(F.o[0]), 1), round(float(F.o[1]), 1), int(hole[0] // ROOM), round(hole[2], 1))


def pane(m, F, hole, y, tint, kind=PLAIN, group="pane", level=0, of=None, own=None, room=None):
    """of = 임의 값을 정하는 창 구멍. 테를 뺀 유리의 자리로 정하면 먼 판과 값이 어긋난다. own = 방이 정한 (갈래, 씨앗). inside()가 준다.
    room = (켜짐의 임의 값, 씨앗). 굽은 벽처럼 먼 판과 가까운 판이 창을 다른 폭으로 나눌 때, 같은 방이 같은 값을 받게 한다."""
    of = of or hole; x0, x1, z0, z1 = hole; n = len(m); m.rect(F, (x0, x1), (z0, z1), y, "void", 1, group=group, tint=tint, wear=room[0] if room else lit_key(F, of))
    if len(m) > n: m.more[n] = (*(own or (BARE if group == "room" else kind, room[1] if room else seed_of(F, of))), level)


def inside(sp, pl):
    """방을 짓는 건물의 창마다 (갈래, 씨앗). 방 안의 블라인드(interior.shell)와 등의 밝기(materials.ts의 roomLamp)가 정하는 값을 똑같이 셈한다.
    다가가 진짜 방을 받는 순간 블라인드가 다른 높이로 튀지 않게 하려는 것이다."""
    from interior import BLINDS
    from spec import WALL_T
    out = {}
    for lv, plan in enumerate(pl["levels"]):
        W = [(e, h, e["F"].p(h[0], 0, 0)[:2], e["F"].p(h[1], 0, 0)[:2]) for e in sp["edges"] + sp["inner"] for h in e["holes"][lv]]
        for r in plan["rooms"]:
            ring = np.array(r["poly"]); n = len(ring)
            for i in range(n):
                p, q = ring[i], ring[(i + 1) % n]; Ln = float(np.hypot(*(q - p)))
                if Ln < .05: continue
                X = (q - p) / Ln; Y = np.array([X[1], -X[0]])
                for e, h, q0, q1 in W:
                    if abs(e["F"].X[:2] @ X) < .98 or abs((q0 - p) @ Y - WALL_T) > .2: continue
                    lo, hi = sorted(((q0 - p) @ X, (q1 - p) @ X)); lo, hi = max(lo, .03), min(hi, Ln - .03)
                    if hi - lo > .3: drop = round(rnd("blind", sp["id"], lv, r["id"] + 1, round(lo, 1)) ** 2 * 4) if r["kind"] in BLINDS else -1; out[(e["i"], h)] = (ROLL + drop if drop >= 0 else BARE, (r["id"] + 1) * .618034 % 1)
    return out
