"""건물에 붙는 설비. 자리와 수는 모두 추정이다(실제 건물에서 하나씩 센 것이 아니다. 태양광판이 있는 건물만 위성 사진에서 봤다).

두 갈래로 짓는다.
  되풀이되는 것(실외기, 물탱크, 환풍기, 태양광판, 벽등...)은 원형 PROTOS의 자리만 적는다(put). 화면이 인스턴스로 그린다.
  이어지는 것(홈통, 갓돌, 난간, 방범창, 전선, 사다리)은 형상으로 짓는다. 가까이에서만 받는 파일(kit_*)에 들어간다.
원형의 +x가 벽에서 나가는 쪽이다.
"""
import math

import numpy as np
from letters import glyphs, plate as letters_plate
from mesh import Frame, Z
from parts import bbox, rnd
from shapely.affinity import translate
from shapely.geometry import Polygon
from stains import EARS, MOSS, PIPE, RUN, RUST, SOOT, THIN, stain

O = Frame((0, 0, 0), (0, 1), (1, 0))      # 원형의 자리표: p(오른쪽, 앞, 위). 앞이 +x다


def ring(m, F, c, y, r0, r1, mat, n=16, **k):
    """벽에 나란한 고리(안 반지름이 0이면 원판). c = (x, z)."""
    A = np.linspace(0, 2 * math.pi, n + 1); p = lambda a, r: F.p(c[0] + math.cos(a) * r, y, c[1] + math.sin(a) * r)
    for a, b in zip(A[:-1], A[1:]): m.quad([p(a, r0), p(a, r1), p(b, r1), p(b, r0)] if r0 else [F.p(c[0], y, c[1]), p(a, r1), p((a + b) / 2, r1), p(b, r1)], mat, F.Y, **k)


# ---------------------------------------------------------------- 원형. lo면 멀리서 보는 성긴 모양

def ac_body(m, w, h, d, z, lo, y0=.0):
    """실외기 한 대: 옆으로 긴 상자, 앞의 둥근 바람 구멍과 살, 옆의 방열판 그늘."""
    if lo: m.box(O, (-w / 2, w / 2), (y0, y0 + d), (z, z + h), "plastic_white", faces="xXYZz"); ring(m, O, (-w * .13, z + h / 2), y0 + d + .006, 0, h * .4, "plastic_dark", n=8); return
    bbox(m, O, (-w / 2, w / 2), (y0, y0 + d), (z, z + h), "plastic_white", r=.018); c = (-w * .13, z + h / 2); r = h * .41
    ring(m, O, c, y0 + d + .004, 0, r, "plastic_dark", n=20); ring(m, O, c, y0 + d + .02, r - .01, r + .02, "plastic_white", n=20); ring(m, O, c, y0 + d + .02, 0, r * .2, "plastic_white", n=10)
    for q in (.42, .62, .82): ring(m, O, c, y0 + d + .014, r * q - .004, r * q + .004, "steel_gray", n=20)
    for i in range(12): a = 2 * math.pi * i / 12; m.beam(O.p(c[0] + math.cos(a) * r * .18, y0 + d + .012, c[1] + math.sin(a) * r * .18), O.p(c[0] + math.cos(a + .35) * r, y0 + d + .012, c[1] + math.sin(a + .35) * r), .006, .006, "steel_gray")
    for i in range(6): m.rect(O, (w * .34, w * .46), (z + h * (.2 + .1 * i), z + h * (.2 + .1 * i) + .012), y0 + d + .002, "plastic_dark", 1)
    m.side(O, (y0 + .05, y0 + d - .05), (z + .06, z + h - .06), -w / 2 - .003, "grille", -1)


def p_ac_wall(m, lo=False):
    """벽 받침에 얹은 실외기. 원점은 벽의 면, 받침의 높이."""
    ac_body(m, .84, .58, .3, .04, lo, .12)
    for x in (-.3, .3):
        m.beam(O.p(x, 0, .015), O.p(x, .46, .015), .035, .035, "steel_gray")
        if not lo: m.beam(O.p(x, .02, -.3), O.p(x, .42, .0), .028, .028, "steel_gray"); m.beam(O.p(x, .015, -.34), O.p(x, .015, .12), .035, .02, "steel_gray")
    if not lo: m.beam(O.p(.46, .2, .2), O.p(.5, .05, .22), .05, .05, "plastic_white"); m.beam(O.p(.5, .05, .2), O.p(.5, .05, 1.15), .07, .05, "plastic_white"); m.beam(O.p(.34, .25, .02), O.p(.36, .04, -.9), .016, .016, "plastic_white")


def p_ac_roof(m, lo=False):
    """옥상의 작은 실외기: 콘크리트 받침 위에."""
    m.box(O, (-.5, .5), (-.22, .26), (0, .1), "concrete_smooth", faces="xXyYZ"); ac_body(m, .86, .66, .32, .12, lo, -.15); m.box(O, (-.43, .43), (-.156, -.15), (.12, .78), "grille", faces="y")


def p_vrf(m, lo=False):
    """멀티 실외기(여러 방을 한 대가 맡는 큰 것): 위로 바람을 뿜는다."""
    w, d, h = .98, .76, 1.66; m.box(O, (-w / 2 - .05, w / 2 + .05), (-d / 2 - .05, d / 2 + .05), (0, .12), "steel_gray", faces="xXyYZ")
    if lo: m.box(O, (-w / 2, w / 2), (-d / 2, d / 2), (.12, .12 + h), "plastic_white", faces="xXyYZ")
    else: bbox(m, O, (-w / 2, w / 2), (-d / 2, d / 2), (.12, .12 + h), "plastic_white", r=.02)
    m.rect(O, (-w / 2 + .06, w / 2 - .06), (.75, 1.6), d / 2 + .004, "grille", 1); m.rect(O, (-w / 2 + .06, w / 2 - .06), (.3, 1.6), -d / 2 - .004, "grille", -1); n = 8 if lo else 18
    for x in (-.23, .23):
        m.cyl(O, (x, .02), (.12 + h, .2 + h), .2, "plastic_white", n=n); A = np.linspace(0, 2 * math.pi, n + 1)
        for a, b in zip(A[:-1:2], A[2::2]): q = lambda t, r=.2: O.p(x + math.cos(t) * r, .02 + math.sin(t) * r, .13 + h); m.quad([O.p(x, .02, .13 + h), q(a), q((a + b) / 2), q(b)], "plastic_dark", Z)
    if not lo:
        for z in np.arange(.82, 1.56, .07): m.rect(O, (-w / 2 + .06, w / 2 - .06), (z, z + .014), d / 2 + .009, "plastic_white", 1)
        m.rect(O, (-.3, -.12), (.4, .5), d / 2 + .004, "paint_color", 1, tint=(.08, .2, .5))


def p_mushroom(m, lo=False):
    """버섯 모양 환기구."""
    n = 8 if lo else 14; m.cyl(O, (0, 0), (0, .5), .13, "alu_silver", n=n); m.cyl(O, (0, 0), (.5, .58), .24, "alu_silver", n=n, caps="z"); A = np.linspace(0, 2 * math.pi, n + 1); p = lambda a: O.p(math.cos(a) * .24, math.sin(a) * .24, .58)
    for a, b in zip(A[:-1], A[1:]): m.quad([p(a), p(b), O.p(0, 0, .7), O.p(0, 0, .7)], "alu_silver", O.p(math.cos((a + b) / 2), math.sin((a + b) / 2), 1.2))


def p_turbine(m, lo=False):
    """바람에 도는 둥근 환풍기."""
    n = 10 if lo else 18; m.cyl(O, (0, 0), (0, .35), .2, "alu_silver", n=n); Hs = [(.35, .2), (.45, .28), (.58, .3), (.7, .24), (.76, .1)]; A = np.linspace(0, 2 * math.pi, n + 1)
    for (z0, r0), (z1, r1) in zip(Hs[:-1], Hs[1:]):
        for i, (a, b) in enumerate(zip(A[:-1], A[1:])): p = lambda t, r, z: O.p(math.cos(t) * r, math.sin(t) * r, z); m.quad([p(a, r0, z0), p(b, r0, z0), p(b, r1, z1), p(a, r1, z1)], "alu_silver" if i % 2 else "steel_gray", O.X * math.cos((a + b) / 2) + O.Y * math.sin((a + b) / 2) + Z * .2)


def p_tank(m, lo=False):
    """조립식 물탱크 3 x 2 x 2m: 누른 판의 이음매와 X자 골, 위의 뚜껑과 옆의 사다리, 낮은 받침."""
    for x in (-1.2, 0, 1.2): m.box(O, (x - .1, x + .1), (-1., 1.), (0, .45), "concrete_smooth", faces="xXyY")
    T = dict(tint=(1.16, 1.1, .92)); m.box(O, (-1.5, 1.5), (-1., 1.), (.45, 2.45), "plastic_white", faces="xXyYzZ", **T)
    if lo: return
    for F, w in ((O, 1.5), (Frame((0, 0, 0), (1, 0), (0, 1)), 1.), (Frame((0, 0, 0), (0, 1), (-1, 0)), 1.5), (Frame((0, 0, 0), (-1, 0), (0, -1)), 1.)):
        d = 1. if w > 1.2 else 1.5
        for x in np.arange(-w, w + .1, 1.): m.box(F, (max(-w, x - .025), min(w, x + .025)), (d, d + .035), (.45, 2.45), "plastic_white", faces="xXY", **T)
        for z in (.45, 1.43, 2.41): m.box(F, (-w, w), (d, d + .035), (z, z + .05), "plastic_white", faces="YzZ", **T)
        for x in np.arange(-w, w - .5, 1.):
            for z in (.45, 1.45):
                q = lambda u, v, y=d + .003: F.p(x + u, y, z + v); mid = q(.5, .5, d + .05)
                for a, b in (((.1, .12), (.9, .12)), ((.9, .12), (.9, .92)), ((.9, .92), (.1, .92)), ((.1, .92), (.1, .12))): m.quad([q(*a), q(*b), mid, mid], "plastic_white", F.Y, **T)
    m.cyl(O, (.8, .3), (2.45, 2.6), .3, "plastic_white", n=14, caps="Z")
    for x in (-1.2, -.85): m.beam(O.p(x, 1.1, .1), O.p(x, 1.1, 2.9), .03, .03, "steel_chrome")
    for z in np.arange(.3, 2.6, .3): m.beam(O.p(-1.2, 1.1, z), O.p(-.85, 1.1, z), .022, .022, "steel_chrome")


def p_drum(m, lo=False):
    """둥근 물탱크(노랑이나 파랑. 색은 인스턴스가 정한다)."""
    n = 10 if lo else 20; m.cyl(O, (0, 0), (.5, 2.), .78, "paint_color", n=n); H = [(2., .78), (2.14, .6), (2.2, .2)]; A = np.linspace(0, 2 * math.pi, n + 1)
    for (z0, r0), (z1, r1) in zip(H[:-1], H[1:]):
        for a, b in zip(A[:-1], A[1:]): p = lambda t, r, z: O.p(math.cos(t) * r, math.sin(t) * r, z); m.quad([p(a, r0, z0), p(b, r0, z0), p(b, r1, z1), p(a, r1, z1)], "paint_color", Z + O.X * math.cos(a) * .5 + O.Y * math.sin(a) * .5)
    for z in (.85, 1.25, 1.65) if not lo else (): m.cyl(O, (0, 0), (z, z + .05), .8, "paint_color", n=n)
    for x in (-.5, .5):
        for y in (-.5, .5): m.box(O, (x - .04, x + .04), (y - .04, y + .04), (0, .5), "steel_gray", faces="xXyY")


def p_solar(m, lo=False):
    """태양광판 한 대: 1.1 x 2m 판 셋을 23도로 세운 틀. 앞(+x)이 낮다."""
    a = math.radians(23); h0 = .42; W = 3.36; D = 2.02; G = lambda x, s, up=0.: O.p(x, D * .5 * math.cos(a) - s * math.cos(a) + up * math.sin(a), h0 + s * math.sin(a) + up * math.cos(a)); n = O.Y * math.sin(a) + Z * math.cos(a)
    m.quad([G(-W / 2, 0), G(W / 2, 0), G(W / 2, D), G(-W / 2, D)], "alu_silver", n); m.quad([G(-W / 2, 0, -.03), G(W / 2, 0, -.03), G(W / 2, D, -.03), G(-W / 2, D, -.03)], "plastic_white", -n)
    for i in range(3): x0 = -W / 2 + .03 + i * 1.12; m.quad([G(x0, .03, .004), G(x0 + 1.06, .03, .004), G(x0 + 1.06, D - .03, .004), G(x0, D - .03, .004)], "solar_cell", n, uv=[(0, 0), (1.06, 0), (1.06, 1.96), (0, 1.96)])
    for x in (-W / 2 + .4, W / 2 - .4):
        m.box(O, (x - .03, x + .03), (.5 * D * math.cos(a) - .15, .5 * D * math.cos(a) - .09), (0, h0 + .02), "alu_silver", faces="xXyY"); m.box(O, (x - .03, x + .03), (-.5 * D * math.cos(a) + .1, -.5 * D * math.cos(a) + .16), (0, h0 + D * math.sin(a) - .08), "alu_silver", faces="xXyY")
        if not lo: m.box(O, (x - .16, x + .16), (.5 * D * math.cos(a) - .3, .5 * D * math.cos(a) + .06), (0, .12), "concrete_smooth", faces="xXyYZ"); m.box(O, (x - .16, x + .16), (-.5 * D * math.cos(a) - .05, -.5 * D * math.cos(a) + .31), (0, .12), "concrete_smooth", faces="xXyYZ")


def p_rod(m, lo=False):
    """피뢰침: 4m 대와 뾰족한 끝, 받침."""
    m.cyl(O, (0, 0), (0, 3.4), .03, "steel_chrome", n=6); m.cyl(O, (0, 0), (3.4, 4.2), .012, "steel_chrome", n=5); m.box(O, (-.15, .15), (-.15, .15), (0, .12), "concrete_smooth", faces="xXyYZ")


def p_antenna(m, lo=False):
    """안테나 기둥과 접시."""
    m.cyl(O, (0, 0), (0, 2.6), .035, "steel_gray", n=6); [m.beam(O.p(-.5, 0, z), O.p(.5, 0, z), .02, .02, "alu_silver") for z in (2.2, 2.4)]; [m.beam(O.p(x, -.25, 2.4), O.p(x, .25, 2.4), .014, .014, "alu_silver") for x in (-.45, -.2, .05, .3)]
    ring(m, O, (0, 1.3), .22, 0, .38, "plastic_white", n=8 if lo else 16); m.beam(O.p(0, .05, 1.3), O.p(0, .55, 1.25), .02, .02, "steel_gray")


def p_wall_lamp(m, lo=False):
    """벽등: 반구 갓. 빛나는 면은 화면이 밤에 켠다."""
    bbox(m, O, (-.09, .09), (0, .05), (-.11, .11), "steel_gray", r=.01); bbox(m, O, (-.08, .08), (.05, .13), (-.02, .09), "steel_gray", r=.02); m.rect(O, (-.07, .07), (-.09, -.02), .12, "led", 1, group="emit"); m.flat(O, (-.07, .07), (.05, .12), -.09, "led", -1, group="emit")
    for x, r in ((-.07, -1), (.07, 1)): m.side(O, (.05, .12), (-.09, -.02), x, "led", r, group="emit")


def p_vent(m, lo=False):
    """벽의 둥근 배기구(스테인리스 갓)."""
    n = 6 if lo else 12; A = np.linspace(0, math.pi, n // 2 + 1); ring(m, O, (0, 0), .008, 0, .085, "plastic_dark", n=n)
    for a, b in zip(A[:-1], A[1:]): p = lambda t, r, y: O.p(math.cos(t) * r, y, math.sin(t) * r); m.quad([p(a, .09, 0), p(b, .09, 0), p(b, .075, .1), p(a, .075, .1)], "steel_chrome", O.X * math.cos(a) + Z); m.quad([p(a, .075, .1), p(b, .075, .1), O.p(0, .1, -.02), O.p(0, .1, -.02)], "steel_chrome", O.Y)


def p_camera(m, lo=False):
    """감시 카메라."""
    m.beam(O.p(0, 0, 0), O.p(0, .22, .02), .03, .03, "plastic_white"); bbox(m, O, (-.04, .04), (.12, .4), (-.09, -.01), "plastic_white", r=.01); m.rect(O, (-.03, .03), (-.08, -.02), .402, "plastic_dark", 1)


def p_meter(m, lo=False):
    """벽에 붙은 철제 함(전기, 통신)."""
    bbox(m, O, (-.3, .3), (0, .2), (0, .8), "laminate_gray", r=.01); bbox(m, O, (-.27, .27), (.2, .212), (.03, .77), "laminate_gray", r=.004); m.rect(O, (.19, .22), (.36, .46), .218, "steel_chrome", 1); m.rect(O, (-.1, .1), (.58, .66), .215, "paint_color", 1, tint=(.8, .6, .05))


# 이름, 짓는 함수, 가까운 모양과 성긴 모양이 보이는 거리(m)
PROTOS = [("ac_wall", p_ac_wall, (34, 260)), ("ac_roof", p_ac_roof, (28, 420)), ("vrf", p_vrf, (36, 520)), ("mushroom", p_mushroom, (30, 220)), ("turbine", p_turbine, (30, 220)), ("tank", p_tank, (48, 700)), ("drum", p_drum, (30, 420)), ("solar", p_solar, (36, 900)),
          ("rod", p_rod, (260, 0)), ("antenna", p_antenna, (70, 320)), ("wall_lamp", p_wall_lamp, (110, 0)), ("vent", p_vent, (35, 90)), ("camera", p_camera, (70, 0)), ("meter", p_meter, (90, 0))]
DRUMS = ((.75, .5, .06), (.08, .3, .55), (.72, .72, .7))


def put(inst, name, F, x, y, z, ahead=None, scale=(1, 1, 1), tint=(1, 1, 1)):
    d = F.Y if ahead is None else ahead; p = F.p(x, y, z); inst.setdefault(name, []).append((*map(float, p), math.atan2(d[1], d[0]), *scale, *tint))


# ---------------------------------------------------------------- 지붕

class Roof:
    """지붕에 물건을 놓는다. 겹치지 않는 빈자리만 준다. 자리표는 건물의 가장 긴 변을 따른다."""

    def __init__(self, sp, ring_, z):
        e = max(sp["edges"], key=lambda e: e["L"]); self.P = Polygon(ring_); self.inner = self.P.buffer(-1.1); self.F = Frame((*e["a"], z), e["c"] - e["a"]); self.used = []; self.key = sp["id"]; q = np.array([self.at(c) for c in np.array(self.P.exterior.coords)]); self.lo, self.hi = q.min(0), q.max(0)

        for q in sp["s"].get("extra") or []:      # 이미 지붕에 얹힌 덩어리(mass.py)의 자리는 비운다
            if q["kind"] not in ("block", "vault", "tube") or q.get("ground"): continue
            g = next(e for e in sp["edges"] if e["i"] == q["edge"]); f = lambda v: v * g["L"] if abs(v) <= 1 else v
            if q["kind"] == "tube": self.used.append(Polygon([g["F"].p(f(q["at"]) + math.cos(t) * q["r"], q["y"] + math.sin(t) * q["r"], 0)[:2] for t in np.linspace(0, 6.2, 16)])); continue
            x0, x1, y0, y1 = f(q.get("x0", 0.)), f(q.get("x1", 1.)), q["y0"], q["y1"]; self.used.append(Polygon([g["F"].p(*c, 0)[:2] for c in ((x0, y0), (x1, y0), (x1, y1), (x0, y1))]))

    def at(self, c): d = np.asarray(c)[:2] - self.F.o[:2]; return (float(d @ self.F.X[:2]), float(d @ self.F.Y[:2]))
    def quad(self, x, y, w, d): return Polygon([self.F.p(*q, 0)[:2] for q in ((x, y), (x + w, y), (x + w, y + d), (x, y + d))])

    def take(self, x, y, w, d, gap=.35):
        q = self.quad(x, y, w, d)
        if not self.inner.contains(q) or any(q.buffer(gap).intersects(u) for u in self.used): return False
        self.used.append(q); return True

    def find(self, name, w, d, tries=26):
        for i in range(tries):
            x = self.lo[0] + (self.hi[0] - self.lo[0] - w) * rnd("roof", self.key, name, i, 0); y = self.lo[1] + (self.hi[1] - self.lo[1] - d) * rnd("roof", self.key, name, i, 1)
            if self.take(x, y, w, d): return x, y
        return None


def stair_house(m, F, x, y, s, k):
    """계단 옥탑: 벽, 내민 지붕, 철문, 옆의 사다리와 물 떨어지는 관."""
    a, b, c, d = x, x + 3.4, y, y + 4.6; h = 2.75; bbox(m, F, (a, b), (c, d), (0, h), s["wall"], r=.02, tint=s["tint"]); bbox(m, F, (a - .18, b + .18), (c - .18, d + .18), (h, h + .16), "concrete_smooth", r=.025)
    G = Frame(F.p(a, c, 0), F.Y[:2], -F.X[:2]) if k < .5 else Frame(F.p(b, c, 0), F.Y[:2], F.X[:2]); bbox(m, G, (1.6, 2.6), (0, .05), (.12, 2.2), "laminate_gray", r=.01); m.rect(G, (2.42, 2.5), (1.05, 1.2), .058, "steel_chrome", 1); bbox(m, G, (1.4, 2.8), (0, .7), (2.32, 2.4), "steel_gray", r=.01); bbox(m, G, (1.5, 2.7), (0, .8), (0, .12), "concrete_smooth", r=.01)
    for q in (.5, .9): m.beam(G.p(q, .16, .3), G.p(q, .16, h + .7), .03, .03, "steel_chrome")
    for z in np.arange(.5, h + .4, .32): m.beam(G.p(.5, .16, z), G.p(.9, .16, z), .02, .02, "steel_chrome")
    stain(m, G, (0, 4.6), (h - 1.3, h), THIN, a=.6); m.cyl(G, (4.3, .07), (.1, h), .045, "plastic_white", n=6)


def rooftop(m, sp, ring_, z, inst, near=True):
    """옥상 하나를 채운다. 태양광은 대조표의 style.solar(덮는 몫)가 있는 건물에만 깐다."""
    s = sp["s"]; P = Polygon(ring_); k = lambda i: rnd("top", sp["id"], i); key = s["kind"]
    if P.area < 45: return
    R = Roof(sp, ring_, z); F = R.F; big = P.area > 260 and key not in ("house", "annex")
    if P.area > 130:
        for i in range(1 if key != "apartment" else max(1, int(P.area / 220))):
            q = R.find(f"stair{i or ''}", 3.4, 4.6, 60)
            if q: stair_house(m, F, *q, s, k(0))
    if big and k(1) < .75 or key in ("dorm", "lab"):
        q = R.find("tank", 3.4, 2.6)
        if q: put(inst, "tank", F, q[0] + 1.7, q[1] + 1.3, 0)
    if not big and key in ("house", "villa", "apartment", "plain", "commercial") and k(2) < .6:
        q = R.find("drum", 1.8, 1.8)
        if q: put(inst, "drum", F, q[0] + .9, q[1] + .9, 0, tint=DRUMS[int(k(3) * 2.99)])
    if big and key != "apartment":
        for g in range(1 + int(P.area / 900)):      # 실외기의 줄: 한 받침 위에 셋에서 여덟 대
            n = 3 + int(5 * k(10 + g)); two = k(20 + g) < .4; q = R.find(f"vrf{g}", n * 1.12 + .3, 2.6 if two else 1.3)
            if not q: continue
            m.box(F, (q[0], q[0] + n * 1.12 + .3), (q[1], q[1] + (2.6 if two else 1.3)), (0, .14), "concrete_smooth", faces="xXyYZ")
            for i in range(n):
                for j in range(2 if two else 1): put(inst, "vrf", F, q[0] + .7 + i * 1.12, q[1] + .65 + j * 1.3, .14, F.Y if j else -F.Y, tint=(1, 1, .97) if k(30 + g) < .6 else (.86, .86, .82))
            if near: m.cyl(Frame(F.p(q[0], q[1] - .12, 0), F.X[:2]), (0, 0), (0, .3), .06, "alu_silver", n=6); m.beam(F.p(q[0], q[1] - .12, .28), F.p(q[0] + n * 1.12, q[1] - .12, .28), .12, .1, "alu_silver")
    for i in range(0 if key == "apartment" else min(9, int(P.area / (110 if big else 60)))):
        q = R.find(f"ac{i}", 1.05, .8, 6)
        if q and k(40 + i) < .8: put(inst, "ac_roof", F, q[0] + .52, q[1] + .4, 0, F.Y * (1 if k(50 + i) < .5 else -1), tint=(1, .98, .92) if k(60 + i) < .5 else (.85, .84, .78))
    share = s.get("solar", 0)
    if share:      # 태양광: 남쪽을 보게 줄지어 놓는다. 건물의 축에서 남쪽에 가장 가까운 쪽
        ax = max((F.X, -F.X, F.Y, -F.Y), key=lambda v: -v[1]); along = np.array([-ax[1], ax[0]]); G = Frame((*F.o[:2], z), along, ax[:2]); C = np.array([((np.array(c) - F.o[:2]) @ G.X[:2], (np.array(c) - F.o[:2]) @ G.Y[:2]) for c in P.exterior.coords]); lo, hi = C.min(0), C.max(0); room = P.area * share / 9.6; n = 0; free = P.buffer(-1.5)
        for y in np.arange(hi[1] - 1.8, lo[1] + 1, -3.):
            for x in np.arange(lo[0] + 1.9, hi[0] - 1.7, 3.42):
                q = Polygon([G.p(x + u, y + v, 0)[:2] for u, v in ((-1.7, -1.), (1.7, -1.), (1.7, 1.), (-1.7, 1.))])
                if n < room and free.contains(q) and not any(q.buffer(.3).intersects(u) for u in R.used): R.used.append(q); put(inst, "solar", G, x, y, 0); n += 1
    for i in range(int(P.area / 170) + 1):
        q = R.find(f"mush{i}", .6, .6, 5)
        if q: put(inst, "turbine" if k(70 + i) < .3 else "mushroom", F, q[0] + .3, q[1] + .3, 0)
    if P.area > 200:
        g = P.buffer(-.7); g = max(getattr(g, "geoms", [g]), key=lambda q: q.area); c = min(np.array(g.exterior.coords), key=lambda c: rnd("rod", sp["id"], round(float(c[0]), 1))); q = R.at(c); put(inst, "rod", F, *q, 0)
        q = R.find("ant", 1.2, 1.2)
        if q and k(5) < .7: put(inst, "antenna", F, q[0] + .6, q[1] + .6, 0, F.X)
        if near:      # 옥상 바닥을 지나는 배관과 그 받침
            q = R.find("pipe", min(14., (R.hi[0] - R.lo[0]) * .5), .5)
            if q:
                w = min(14., (R.hi[0] - R.lo[0]) * .5)
                for d, r in ((.1, .05), (.3, .035)): m.beam(F.p(q[0], q[1] + d, .22), F.p(q[0] + w, q[1] + d, .22), r * 2, r * 2, "alu_silver")
                for u in np.arange(.3, w, 2.): m.box(F, (q[0] + u, q[0] + u + .12), (q[1], q[1] + .45), (0, .17), "concrete_smooth", faces="xXyYZ")


# ---------------------------------------------------------------- 벽

def tube(m, F, x, z, r, mat, y=.09, **k): m.cyl(F, (x, y), z, r, mat, n=8, **k)


def clear(holes, x, w, z0, z1): return not any(h[0] < x + w and h[1] > x - w and h[2] < z1 and h[3] > z0 for h in holes)


def downpipe(m, F, x, z0, top, s, k):
    """홈통: 갓돌 밑의 물받이, 벽을 타고 내려온 관과 띠쇠, 밑의 굽은 끝, 이음매의 물 자국."""
    mat, tint = ("plastic_white", (.9, .9, .86)) if k < .5 else ("laminate_gray", (.62, .62, .6)) if k < .75 else ("paint_color", tuple(.62 * v for v in s["tint"])); r = .055; m.box(F, (x - .13, x + .13), (0, .2), (top - .55, top - .28), mat, faces="xXYzZ", tint=tint); tube(m, F, x, (z0 + .22, top - .5), r, mat, tint=tint); m.beam(F.p(x, .09, z0 + .26), F.p(x, .3, z0 + .1), .1, .1, mat, tint=tint)
    for z in np.arange(z0 + 1.2, top - .8, 2.6): m.box(F, (x - .09, x + .09), (0, .155), (z, z + .035), "steel_gray", faces="xXYzZ")
    z = z0 + (top - z0) * (.3 + .4 * rnd("joint", round(x, 1), k)); m.cyl(F, (x, .09), (z, z + .09), r + .012, mat, n=8, tint=tint); stain(m, F, (x - .3, x + .3), (max(z0, z - 1.6), z), RUN, RUST if k > .6 else SOOT, .5); stain(m, F, (x - .45, x + .45), (z0 - .05, z0 + .8), EARS, MOSS, .5)


def coping(m, F, x0, x1, top, mat="stone_sill", tint=(1, 1, 1)):
    """난간벽의 갓돌: 앞뒤로 조금 내밀고 모서리를 깎는다. 밑에 가는 그늘이 진다."""
    y0, y1, t, r = -.3, .055, .075, .014
    m.rect(F, (x0, x1), (top, top + t - r), y1, mat, 1, tint=tint); m.quad([F.p(x0, y1, top + t - r), F.p(x1, y1, top + t - r), F.p(x1, y1 - r, top + t), F.p(x0, y1 - r, top + t)], mat, F.Y + Z, tint=tint); m.flat(F, (x0, x1), (y0 + r, y1 - r), top + t, mat, 1, tint=tint); m.flat(F, (x0, x1), (0, y1), top, mat, -1, tint=tint); m.rect(F, (x0, x1), (top, top + t), y0, mat, -1, tint=tint)


def roof_rail(m, F, x0, x1, z):
    """옥상 난간벽 위의 쇠 난간."""
    for zz in (.35, .65): m.beam(F.p(x0, -.13, z + zz), F.p(x1, -.13, z + zz), .035, .035, "steel_chrome")
    n = max(1, round((x1 - x0) / 1.8))
    for i in range(n + 1): x = x0 + (x1 - x0) * i / n; m.beam(F.p(x, -.13, z), F.p(x, -.13, z + .66), .03, .03, "steel_chrome")


def grille(m, F, h):
    """1층 창의 방범창: 얇은 쇠살."""
    x0, x1, z0, z1 = h[0] - .04, h[1] + .04, h[2] - .04, h[3] + .04; y = .07
    for z in (z0, (z0 + z1) / 2, z1): m.box(F, (x0, x1), (y - .012, y + .012), (z - .012, z + .012), "alu_silver", faces="YzZ")
    for x in np.linspace(x0, x1, max(3, round((x1 - x0) / .13))): m.box(F, (x - .007, x + .007), (y - .007, y + .007), (z0, z1), "alu_silver", faces="xXY")
    for x in (x0, x1):
        for z in (z0 + .1, z1 - .1): m.beam(F.p(x, 0, z), F.p(x, y, z), .02, .02, "alu_silver")


def louvre(m, F, x, z, w, h):
    """기계실의 갤러리(비늘살 환기창)."""
    bbox(m, F, (x, x + w), (0, .04), (z, z + h), "alu_silver", r=.006); m.rect(F, (x + .05, x + w - .05), (z + .05, z + h - .05), .042, "plastic_dark", 1)
    for v in np.arange(z + .06, z + h - .08, .075): m.quad([F.p(x + .05, .075, v), F.p(x + w - .05, .075, v), F.p(x + w - .05, .044, v + .055), F.p(x + .05, .044, v + .055)], "alu_silver", F.Y + Z * .5)
    stain(m, F, (x, x + w), (z - 1.1, z), THIN, a=.6)


def fire_stair(m, F, x, z0, top, floors, fh):
    """철제 바깥 계단: 층마다 갈지자로 두 번 꺾는다. 벽에서 1.2m 폭."""
    w, L = 1.05, 3.4; c = dict(mat="steel_gray", tint=(1.5, 1.5, 1.45))
    for k in range(floors):
        a = z0 + k * fh
        for j, (y0, up) in enumerate(((.12, 1), (.12 + w, -1))):
            za, zb = a + fh / 2 * j, a + fh / 2 * (j + 1); xa, xb = (x, x + L) if up > 0 else (x + L, x)
            for y in (y0 + .02, y0 + w - .04): m.beam(F.p(xa, y, za), F.p(xb, y, zb), .2, .02, **c); m.beam(F.p(xa, y, za + 1.), F.p(xb, y, zb + 1.), .035, .035, **c)
            n = round(fh / 2 / .18)
            for i in range(n): t = (i + .5) / n; u = xa + (xb - xa) * t; m.box(F, (u - .13, u + .13), (y0 + .03, y0 + w - .05), (za + (zb - za) * (i + 1) / n - .03, za + (zb - za) * (i + 1) / n), "steel_gray", faces="xXZz", tint=c["tint"])
            for i in range(0, n + 1, 3): t = i / n; u = xa + (xb - xa) * t; m.beam(F.p(u, y0 + w - .04, za + (zb - za) * t), F.p(u, y0 + w - .04, za + (zb - za) * t + 1.), .025, .025, **c)
            m.box(F, (xb, xb + 1.1) if up > 0 else (xb - 1.1, xb), (.1, .1 + 2 * w), (zb - .06, zb), "steel_gray", tint=c["tint"]); e = xb + 1.08 if up > 0 else xb - 1.08; m.beam(F.p(e, .15, zb + 1.), F.p(e, .1 + 2 * w, zb + 1.), .035, .035, **c); [m.beam(F.p(e, y, zb), F.p(e, y, zb + 1.), .03, .03, **c) for y in (.15, 1.1, 2 * w + .08)]
    for u in (x - 1., x + L + 1.):
        for y in (.15, .05 + 2 * w): m.beam(F.p(u, y, z0 - .3), F.p(u, y, z0 + floors * fh + .2), .1, .1, **c)
    stain(m, F, (x - .5, x + L + .5), (z0, z0 + 2.4), THIN, RUST, .5)


def name_plate(m, F, x, z, code, name):
    """현관 옆의 건물 이름판: 번호와 이름. 시설의 이름은 공식 캠퍼스맵의 것이다."""
    P, w = glyphs(name, .1); W = max(.8, w + .2); bbox(m, F, (x, x + W), (0, .025), (z, z + .46), "alu_silver", r=.006); m.rect(F, (x + .015, x + W - .015), (z + .2, z + .445), .027, "paint_color", 1, tint=(.03, .1, .26)); Q, v = glyphs(code, .15); letters_plate(m, F, translate(Q, x + W / 2 - v / 2, z + .25), .03, "paint_color", tint=(.95, .95, .95)); letters_plate(m, F, translate(P, x + W / 2 - w / 2, z + .06), .03, "paint_color", tint=(.03, .04, .06))


def doorway(m, sp, inst):
    """정문 둘레: 양쪽 벽등, 계단 손잡이, 비탈길, 이름판, 감시 카메라, 처마 밑의 등."""
    i, at = sp["door"]; e = next(e for e in sp["edges"] if e["i"] == i); F, L, z0 = e["F"], e["L"], sp["z0"]; holes = [h for lv in e["holes"][:1] for h in lv]
    porch = next((q for q in sp["s"].get("extra") or [] if q["kind"] == "porch" and q.get("edge", i) == i), None)
    for d in (-1.75, 1.75):
        if 0 < at + d < L: put(inst, "wall_lamp", F, at + d, .0, z0 + 2.35)
    if sp.get("name"):
        W = max(.8, glyphs(sp["name"], .1)[1] + .2)
        for x in (at + 2., at + 1.5, at - 2. - W, at - 1.5 - W):
            if 0 < x < L - W and clear(holes, x + W / 2, W / 2, z0 + 1.25, z0 + 1.8): name_plate(m, F, x, z0 + 1.3, sp["code"], sp["name"]); break
    put(inst, "camera", F, at + 1.4, 0, z0 + 2.95)
    if sp["s"].get("shell"): return
    for d in (-1.9, 1.9):      # 낮은 단의 손잡이
        for y in (.5, 1.5): m.beam(F.p(at + d, y, z0), F.p(at + d, y, z0 + .95), .045, .045, "steel_chrome")
        for z in (.55, .93): m.beam(F.p(at + d, .35, z0 + z), F.p(at + d, 1.65, z0 + z), .042, .042, "steel_chrome")
    if porch:      # 처마 밑의 동그란 등
        h, w, d = porch.get("h", 3.6), porch.get("w", 8.), porch.get("d", 5.); at = L * porch["at"] if "at" in porch else at
        for x in np.arange(at - w / 2 + 1.4, at + w / 2 - .8, 2.2):
            for y in np.arange(1.2, d - .5, 2.): m.flat(F, (x - .12, x + .12), (y - .12, y + .12), z0 + h - .012, "led", -1, group="emit")


def dress_wall(m, sp, e, holes, inst, age, blocked=()):
    """벽 하나에 설비를 단다. blocked = 비워 둘 구간(정문, 유리 탑, 필로티)."""
    F, L, s = e["F"], e["L"], e["s"]; z0 = sp["z0"]; top = sp["top"] + s["parapet"]; B = e["bays"]; k = lambda *i: rnd("dress", sp["id"], e["i"], *i); kind = s["kind"]; free = lambda x, w: w < x < L - w and not any(a - w < x < b + w for a, b in blocked)
    if not e["low"] and L > 6 and not e["gaps"]:
        want = 1 + int(L / 26); spots = [x for x in [.32, L - .32, *B[1:-1]] if free(x, .16) and clear(holes, x, .15, z0, top)]
        for x in sorted(spots, key=lambda x: k("dp", round(x, 1)))[:want]: downpipe(m, F, x, z0, top, s, k("dpm") if L > 0 else 0)
    for x in B[len(B) // 2:len(B) // 2 + 1] if L > 46 and not e["gaps"] and not e["low"] else []:      # 신축 줄눈
        if free(x, .1) and clear(holes, x, .06, z0, top): m.rect(F, (x - .022, x + .022), (z0, top - .02), .008, "rubber_base", 1)
    per = dict(dorm=.42, lecture=.1, lab=.2, student=.14, admin=.06, villa=.5, house=.3, apartment=.0, commercial=.35, annex=.2, plain=.3).get(kind, .08) * s.get("ac", 1.)
    for lv, hs in enumerate(e["holes"]):
        for j, h in enumerate(hs):
            if h not in holes or h[1] - h[0] < .9: continue
            z = sp["levels"][lv]["z"]; x = (h[0] + h[1]) / 2
            if k("ac", lv, j) < per and h[2] - z > .75 and (lv or kind != "lecture") and free(x, .5):
                below = max([q[3] for q in holes if q[0] < h[1] and q[1] > h[0] and q[3] <= h[2] + .01], default=z0); zz = h[2] - .98
                if zz - .4 > below: t = (.97, .95, .88) if k("aca", lv, j) < .5 else (.86, .85, .8); put(inst, "ac_wall", F, h[0] + .5 + (h[1] - h[0] - 1.) * k("acx", lv, j) if h[1] - h[0] > 1. else x, 0, zz, tint=t); stain(m, F, (x - .5, x + .4), (max(below + .02, zz - 1.5), zz), PIPE if k("acs", lv, j) < .35 else EARS, RUST, .3 + .5 * k("acr", lv, j) * age)
            if kind in ("dorm", "lab", "apartment", "villa") and k("v", lv, j) < .55 and h[1] + .3 < L and clear(holes, h[1] + .28, .1, h[3] - .3, h[3]): put(inst, "vent", F, h[1] + .28, 0, h[3] - .12); stain(m, F, (h[1] + .14, h[1] + .42), (h[3] - 1., h[3] - .2), EARS, SOOT, .55)
            if lv == 0 and sp["interior"] and (kind == "dorm" or s.get("bars")) and free(x, .5): grille(m, F, h)
    if L > 12 and k("lamp") < .8:
        for x in np.arange(5., L - 3, 17.):
            if free(x, .3) and clear(holes, x, .2, z0 + 2.9, z0 + 3.4): put(inst, "wall_lamp", F, x, 0, z0 + 3.1)
    if L > 9 and k("meter") < .45:
        x = next((x for x in np.arange(1.2, L - 1.2, 1.1) if free(x, .5) and clear(holes, x, .42, z0, z0 + 1.7)), None)
        if x: put(inst, "meter", F, x, 0, z0 + .75); m.beam(F.p(x, .06, z0 + 1.55), F.p(x, .06, min(top - .5, z0 + 6.)), .035, .035, "steel_gray") if clear(holes, x, .05, z0 + 1.5, min(top - .5, z0 + 6.)) else None
    if kind in ("lab", "student", "gym", "library", "lecture") and L > 14 and k("louvre") < .5:
        x = next((x for x in np.arange(2., L - 3, 1.3) if free(x + .6, .8) and clear(holes, x + .6, .75, z0 + .2, z0 + 1.7)), None)
        if x: louvre(m, F, x, z0 + .45, 1.2, .9)
    if L > 10 and k("cable") < .5:      # 창 위의 벽을 지나는 통신선
        z = sp["levels"][min(1, len(sp["levels"]) - 1)]["z"] - .22
        if clear(holes, L / 2, L / 2 - .3, z - .05, z + .05) and not blocked: m.beam(F.p(.3, .02, z), F.p(L - .3, .02, z), .022, .022, "plastic_dark")
    if L > 8 and k("cam") < .4: put(inst, "camera", F, .5 if k("cams") < .5 else L - .5, 0, z0 + 3.6)
    if s.get("fire") is not None and e["i"] == s["fire"]:
        fh = s["fh"]; n = len(sp["levels"]) - 1; x = next((x for x in np.arange(1.4, L - 5., .5) if clear(holes, x + 1.7, 2.8, z0, sp["top"])), 1.4); fire_stair(m, F, x, z0, top, n, fh)
