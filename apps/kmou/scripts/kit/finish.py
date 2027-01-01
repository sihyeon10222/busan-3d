"""방 종류와 건물의 나이마다의 마감: 바닥, 벽의 띠(굽도리 위의 징두리, 흡음판, 타일), 천장, 걸레받이의 색. 무엇을 바를지만 정하고, 면은 interior.shell이 깐다.

실제 마감의 자료는 없다. 우리나라 대학 건물에서 흔한 것을 건물 번호로 골라 섞는다(추정). 같은 건물은 늘 같은 마감이다.
벽의 띠는 벽면을 높이로 나눠 재질만 바꾼다. 판을 덧붙이면 빛 지도의 값이 두 겹이 된다."""
from parts import rnd

OLD, MID, NEW = 0, 1, 2
# 징두리(벽의 아래쪽)의 칠. 관공서와 학교 복도에서 흔한 옅은 옥색, 베이지, 회청색
DADO = [(.62, .7, .66), (.74, .67, .55), (.6, .66, .71), (.7, .7, .66)]
SEATS = [(.3, .045, .055), (.05, .065, .11), (.17, .18, .19)]      # 강당 의자
CHAIRS = [[(.10, .16, .34), (.11, .17, .35), (.09, .15, .32)], [(.32, .34, .35), (.3, .32, .33), (.33, .35, .36)], [(.12, .28, .24), (.11, .27, .23), (.13, .29, .25)], [(.42, .2, .08), (.4, .19, .075), (.44, .21, .085)]]
FLOOR = dict(corridor=("terrazzo", "terrazzo", "vinyl_gray"), lecture=("vinyl_beige",) * 3, seminar=("vinyl_beige", "vinyl_gray", "carpet"), meeting=("carpet",) * 3, office=("vinyl_beige", "vinyl_gray", "carpet"), lab=("vinyl_gray",) * 3, prep=("vinyl_gray",) * 3, wc_m=("tile_floor",) * 3, wc_f=("tile_floor",) * 3,
             stair=("terrazzo",) * 3, dorm=("wood_floor",) * 3, lounge=("vinyl_beige", "wood_floor", "wood_floor"), court=("wood_floor",) * 3, reading=("vinyl_beige", "carpet", "carpet"), stacks=("vinyl_beige", "carpet", "carpet"), auditorium=("carpet",) * 3, fitness=("rubber_base",) * 3, cafeteria=("terrazzo", "terrazzo", "tile_floor"),
             shop=("vinyl_beige",) * 3, laundry=("tile_floor",) * 3, locker=("tile_floor",) * 3, workshop=("concrete_smooth",) * 3, storage=("concrete_smooth",) * 3, archive=("vinyl_gray",) * 3, club=("vinyl_beige", "wood_floor", "vinyl_gray"))
CONTINUOUS = ("corridor",)      # 조각으로 나뉘어도 무늬가 이어져야 하는 방


def age(sp):
    """건물의 나이(마감의 세 갈래). 배는 매끈한 격벽이라 새것으로 친다."""
    return NEW if sp.get("ship") else min(2, int(rnd("age", sp["id"]) * 3))


class Finish:
    """방 하나의 마감. bands(벽의 차례, 벽의 길이, 문이나 창이 있는지) = [(아래, 위(방 바닥에서, None이면 끝까지), 재질, 색)]."""

    def __init__(self, R, sp):
        a = self.age = age(sp); k = R.kind; ship = bool(sp.get("ship")); self.ship = ship; self.floor = FLOOR.get(k, ("vinyl_gray",) * 3)[a]; self.kind = k; self.high = R.ch; self.tone = DADO[int(rnd("dado", sp["id"]) * 4)]; self.base = (.035, .033, .032) if a < NEW else (.2, .19, .18); self.base_h = .09 if a < NEW else .07; self.floor_tint = (1, 1, 1)
        self.ceiling = "paint_white" if R.r["tall"] or k == "stair" else "ceiling_board" if a == OLD or k in ("wc_m", "wc_f", "laundry", "locker") else "ceiling_tile"; self.wall = "tile_wall" if k in ("wc_m", "wc_f", "laundry") else "paint_white"
        if k in ("office", "archive", "prep") and a == NEW: self.floor = "vinyl_gray" if k != "office" else "carpet"
        if self.floor == "wood_floor" and k == "court": self.floor_tint = (.9, .78, .62)
        elif self.floor == "wood_floor": self.floor_tint = ((1, 1, 1), (.92, .86, .8), (1, .95, .88))[a]
        self.warm = (1, .985, .955) if k in ("dorm", "lounge", "cafeteria") else (1, 1, 1); self.accent = None; ring = R.ring; n = len(ring)
        if ship: return
        if k in ("lounge", "cafeteria", "meeting", "reading") and R.P.area > 25:      # 한 벽만 나무 살이나 색으로: 창도 문도 없는 가장 긴 벽
            L = [float(((ring[(i + 1) % n] - ring[i]) ** 2).sum() ** .5) for i in range(n)]; busy = getattr(R, "busy_walls", set()); free = [i for i in range(n) if i not in busy and L[i] > 3]; self.accent = max(free, key=lambda i: L[i]) if free else None

    def bands(self, i, L, holes):
        k, w, H = self.kind, self.wall, None; white = (w, self.warm)
        if self.ship: return [(0, H, *white)]
        if k in ("corridor", "stair") and self.age == OLD: return [(0, 1.15, w, self.tone), (1.15, H, *white)]
        if k == "corridor" and self.age == MID: return [(0, 1.05, "tile_wall", tuple(v * .95 for v in self.tone)), (1.05, H, *white)]
        if k == "corridor": return [(0, 1.05, w, tuple(.22 + .72 * v for v in self.tone)), (1.05, H, *white)]
        if k in ("wc_m", "wc_f"): c = (.72, .8, .84) if k == "wc_m" else (.88, .8, .76); return [(0, 1.2, w, (.95, .95, .95)), (1.2, 1.5, w, c), (1.5, H, w, (.95, .95, .95))]
        if k == "lecture" and self.age == OLD: return [(0, 1.0, w, tuple(.3 + .7 * v for v in self.tone)), (1.0, H, *white)]
        if k == "auditorium" and self.high > 4: return [(0, .5, "laminate_walnut", (1, 1, 1)), (.5, min(4.2, self.high - 1.2), "wood_slat", (1, 1, 1)), (min(4.2, self.high - 1.2), H, "perf_board", (.72, .69, .64))]
        if k == "auditorium": return [(0, 1.2, "wood_slat", (1, 1, 1)), (1.2, H, *white)]
        if k == "court": return [(0, 2., "plastic_seat", (.045, .12, .3)), (2., 5.2, "perf_board", (1, .98, .93)), (5.2, H, *white)]
        if k == "fitness": return [(0, 1.1, w, (.3, .32, .34)), (1.1, H, *white)]
        if k == "lab": return [(0, 1.1, w, (.86, .9, .9)), (1.1, H, *white)]
        if i == self.accent: return [(0, H, "wood_slat", (1, 1, 1))] if self.age != OLD else [(0, H, w, {"lounge": (.55, .62, .52), "cafeteria": (.78, .56, .33)}.get(k, (.5, .57, .63)))]
        return [(0, H, *white)]
