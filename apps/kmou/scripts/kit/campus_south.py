"""2025년 11월의 로드뷰로 다시 본 남쪽 건물의 길가 면: 길 위를 건너는 인문사회대의 남쪽 동(A2), 어울림관의 둥근 유리 탑(B2), 학생회관의 뜬 2층(A11), 50주년 기념관의 계단탑과 현관(A9), 종합연구관의 설비탑과 옥상 테(A4), 조파수조실험동의 문틀(A12), 컨테이너 설비동(A10).

mass.extras가 south.KINDS를 거쳐 부른다. 함수의 꼴은 south.py와 같다. 본 것은 campus/refs/ledger-street.md에 적는다.
"""
import numpy as np
from letters import plate, write
from mass import edge_of, look
from mesh import Frame, Z
from panes import pane
from parts import bbox
from shapely.geometry import Polygon

NAVY, TEAL = (.45, .75, 1.35), (1., 2.1, 2.)


def mullions(m, F, xs, z, y, mat="alu_bronze", w=.06):
    for x in xs: m.box(F, (x - w / 2, x + w / 2), (y, y + .06), z, mat, faces="xXY")


def deckhouse(m, sp, q, far):
    """학생회관의 남쪽: 네모 기둥에 올라앉아 길 쪽으로 나온 흰 2층. 푸른 띠창의 왼쪽 끝은 비스듬히 깎였고 옥상은 유리 난간을 두른 마당이다. 서쪽 1층은 유리 가게."""
    e = edge_of(sp, q["edge"]); F, L = e["F"], e["L"]; k = look(sp, q); d, z0 = q["d"], sp["z0"]; lo, hi = z0 + q["lift"], z0 + q["top"]; W = dict(tint=k["tint"]); g = q["shop"]
    m.box(F, (-.3, L + .3), (0, d), (lo, hi), k["mat"], faces="xXYz", **W); m.flat(F, (-.3, L + .3), (0, d), hi, "paver", 1, tint=(1.1, 1.1, 1.1)); a, b = q["band"]; z1, z2 = lo + 1.15, hi - 1.25
    plate(m, F, Polygon([(a, z2), (a + 3.4, z1), (b, z1), (b, z2)]), d + .03, "window_far", tint=NAVY); m.rect(F, (.6, a + 1.), (hi - 1.3, hi - 1.22), d + .012, "void", 1)
    m.rect(F, (-.3, g), (z0 - .5, lo), d - .35, "window_far", 1, tint=(1.1, 1.7, 1.7)); m.side(F, (0, d - .35), (z0 - .5, lo), g, "window_far", 1, tint=(1., 1.5, 1.5)); m.side(F, (0, d - .35), (z0 - .5, lo), -.3, k["mat"], -1, **W)
    for x in np.linspace(g + .4, L - .2, q["cols"]): m.box(F, (x - .5, x + .5), (d - 1.3, d - .3), (z0 - .5, lo), k["mat"], faces="xXyY", **W)
    m.flat(F, (-.3, L + .3), (0, d + 3.5), z0 + .02, "paver", 1, tint=(1.25, 1.23, 1.2))
    for v in q["levels"]:      # 위층의 띠창
        e_ = sp["levels"][v]["z"]
        for a_, b_ in q["runs"]:
            m.rect(F, (a_, b_), (e_ + .9, e_ + 2.9), .05, "window_far", 1, tint=NAVY)
            if not far: mullions(m, F, np.arange(a_ + .03, b_ + .1, 1.35), (e_ + .9, e_ + 2.9), .05)
    if q.get("kiosk"):      # 기둥 밑의 매점(로드뷰 1202715584): 흰 조립식 상자에 긴 창과 판매대. 곁에 자판기 둘
        k0, k1 = q["kiosk"]; y1 = 3.1; w = dict(tint=(1.3, 1.3, 1.28)); m.box(F, (k0, k1), (.25, y1), (z0, z0 + 2.65), "metal_white", faces="xXYZ", **w); m.box(F, (k0 - .12, k1 + .12), (.2, y1 + .35), (z0 + 2.65, z0 + 2.8), "plastic_white", faces="xXyYzZ")
        mullions(m, F, np.arange(k0 + 1.6, k1 - .3, .95), (z0 + 1.05, z0 + 2.1), y1 + .01) if not far else None; m.rect(F, (k0 + 1.6, k1 - .35), (z0 + 1.05, z0 + 2.1), y1 + .01, "window_far", 1, tint=(1.3, 1.5, 1.45)); m.rect(F, (k0 + .35, k0 + 1.25), (z0 + .05, z0 + 2.1), y1 + .01, "window_far", 1, tint=(.9, 1.1, 1.1)); m.box(F, (k0 + 1.5, k1 - .25), (y1, y1 + .35), (z0 + .95, z0 + 1.02), "alu_silver", faces="xXyYzZ")
        m.side(F, (.9, 2.6), (z0 + 1.05, z0 + 2.1), k1 + .01, "window_far", 1, tint=(1.3, 1.5, 1.45)); m.box(F, (k0 + 1.5, k1 - .25), (y1 + .01, y1 + .07), (z0 + 2.2, z0 + 2.58), "plastic_white", faces="xXYzZ", tint=(.05, .36, .16)); write(m, F, "매점", .26, (k0 + k1) / 2 + .1, z0 + 2.26, y=y1 + .09, tint=(1.3, 1.3, 1.3))
        for i, t in enumerate(((.62, .05, .05), (.06, .16, .5))): x = k0 - 1.15 - i * 1.1; m.box(F, (x, x + 1.), (.3, 1.05), (z0, z0 + 1.85), "plastic_white", faces="xXYZ", tint=t); m.rect(F, (x + .1, x + .72), (z0 + .75, z0 + 1.7), 1.06, "window_far", 1, tint=(1.5, 1.6, 1.6))
    if far: return
    mullions(m, F, np.arange(a + 3.4, b + .1, 1.5), (z1, z2), d + .03); m.box(F, (a + 3.4, b), (d + .03, d + .09), (z1, z1 + .07), "alu_bronze", faces="YzZ"); mullions(m, F, np.arange(-.2, g + .1, 1.5), (z0 - .5, lo), d - .35); m.box(F, (-.3, g), (d - .35, d - .28), (z0 + 1.1, z0 + 1.18), "alu_bronze", faces="YzZ"); m.box(F, (-.3, g), (d - .36, d - .3), (z0 - .5, z0 + .35), k["mat"], faces="YZ", **W)
    for x in np.arange(0, L, 1.6): m.box(F, (x - .02, x + .02), (d - .12, d - .08), (hi, hi + 1.05), "alu_silver", faces="xXyY")
    m.box(F, (-.2, L + .2), (d - .13, d - .07), (hi + 1.05, hi + 1.1), "alu_silver", faces="yYzZ"); [m.rect(F, (-.2, L + .2), (hi + .1, hi + 1.), d - .1, "glass_panel", s, tint=(2.2, 2.5, 2.6)) for s in (-1, 1)]
    for z in np.arange(lo + .6, hi, .62): m.rect(F, (-.3, L + .3), (z, z + .02), d + .008, k["mat"], 1, tint=tuple(.45 * v for v in k["tint"])) if not (z1 - .1 < z < z2 + .1) else None


def tower9(m, sp, q, far):
    """50주년 기념관의 남쪽: 한 층 높은 흰 계단탑(작은 검은 창 넷), 유리 바람막이 현관과 내민 처마, 계단과 경사로의 은빛 난간, 층마다 지나는 짙은 돌띠."""
    from south import rail
    e = edge_of(sp, q["edge"]); F, L = e["F"], e["L"]; k = look(sp, q); z0 = sp["z0"]; a, b, d, h = q["x0"], q["x1"], q["d"], q["h"]; m.box(F, (a, b), (-3., d), (z0 - .5, z0 + h), k["mat"], faces="xXYZ", tint=k["tint"]); T = lambda x, z: pane(m, F, (x - .85, x + .85, z, z + 1.15), d + .03, (.16, .22, .26))
    for z in (4.9, 8.5, 12.): T(a + 1.5, z0 + z)
    m.side(F, (d - 2., d - .6), (z0 + 1.4, z0 + h - 1.), b + .02, "window_far", 1, tint=NAVY)
    for z in np.arange(3.1, h, 3.4): m.rect(F, (a, b), (z0 + z, z0 + z + .32), d + .012, k["mat"], 1, tint=tuple(.72 * v for v in k["tint"])); m.side(F, (0, d), (z0 + z, z0 + z + .32), a - .012, k["mat"], -1, tint=tuple(.72 * v for v in k["tint"]))
    f = z0 + .75; p0, p1, w = a - 4.2, a - .05, d + 1.; m.box(F, (p0 - .2, b - .4), (0, w + 1.6), (f + 2.75, f + 3.3), k["mat"], faces="xXYzZ", tint=k["tint"]); m.rect(F, (p0, p1 + 1.2), (f, f + 2.75), w, "glass_panel", 1, tint=(1.9, 2.2, 2.2)); m.side(F, (0, w), (f, f + 2.75), p0, "glass_panel", -1, tint=(1.9, 2.2, 2.2)); m.box(F, (p0 - .2, b + 3.), (0, w + 1.9), (z0 - .5, f), "stone_sill", faces="xXYZ", tint=(1.5, 1.5, 1.48))
    for i in range(4): m.box(F, (p0 + 1., b + .5), (w + 1.9 + .32 * i, w + 1.9 + .32 * (i + 1)), (z0 - .5, f - .15 * (i + 1)), "stone_sill", faces="xXYZ", tint=(1.5, 1.5, 1.48))
    if far: return
    mullions(m, F, np.linspace(p0 + .03, p1 + 1.17, 6), (f, f + 2.75), w, "alu_silver"); m.box(F, (p0, p1 + 1.2), (w, w + .06), (f + 2.1, f + 2.18), "alu_silver", faces="YzZ"); s = dict(tint=(.85, .87, .9)); rail(m, F.p(b + .6, w + 1.8, f), F.p(b + 3., w + 1.8, f), far, **s); rail(m, F.p(b + 3., w + 1.8, f), F.p(b + 3.2, w + 6.4, z0), far, **s); rail(m, F.p(b + .6, w + 1.9, f), F.p(b + .6, w + 3.3, z0 + .1), far, **s); rail(m, F.p(p0 + .9, w + 1.9, f), F.p(p0 + .9, w + 3.3, z0 + .1), far, **s)


def plantroom(m, sp, q, far):
    """종합연구관의 동남쪽 모서리에 붙은 설비: 푸르스름한 골판 탑과 벽을 나와 땅으로 굽어 내리는 굵은 배기관 둘."""
    e = edge_of(sp, q["edge"]); F = e["F"]; a, z0 = q["x"], sp["z0"]; b = dict(mat="metal_panel", tint=(.42, .58, .8)); m.box(F, (a, a + 3.4), (0, 3.), (z0 - .5, z0 + 12.5), b["mat"], faces="xXYZ", tint=b["tint"]); g = dict(mat="metal_white", tint=(.9, .9, .88))
    if not far: [m.box(F, (a - .04, a + 3.44), (-.01, 3.05), (z, z + .05), b["mat"], faces="xXYzZ", tint=(.3, .42, .6)) for z in np.arange(z0 + .5, z0 + 12.5, .5)]
    for x in (a + 5., a + 7.2):
        m.cyl(F, (x, 2.), (z0 - .5, z0 + 3.2), .62, n=10 if far else 20, **g); P = [F.p(x, 2. - 1.1 * (1 - np.cos(t)) * .9, z0 + 3.2 + 1.1 * np.sin(t)) for t in np.linspace(0, 1.57, 5)]; [m.beam(u, v, 1.15, 1.15, g["mat"], tint=g["tint"]) for u, v in zip(P, P[1:])]; m.beam(P[-1], F.p(x, 0, z0 + 4.3), 1.15, 1.15, g["mat"], tint=g["tint"])


def rim(m, sp, q, far):
    """지붕 둘레에 비스듬히 벌어진 옥색 테(종합연구관). 모서리마다 통틀이 내려와 벽에 닿는다."""
    z = sp["top"] + sp["s"]["parapet"]; P = sp["poly"]; c = dict(mat="paint_color", tint=(.2, .47, .5))
    for o, h, w in ((.35, -.1, .3), (1.1, .8, .34)):
        R = np.array(P.buffer(o, join_style="mitre").exterior.coords); [m.beam((*a, z + h), (*b, z + h), w, w * 1.3, **c) for a, b in zip(R, R[1:]) if np.hypot(*(b - a)) > .5]
    if far: return
    for a, b in zip(np.array(P.buffer(.35, join_style="mitre").exterior.coords), np.array(P.buffer(.35, join_style="mitre").exterior.coords)[1:]):
        L = np.hypot(*(b - a)); n = max(1, round(L / 5.7)); t = (b - a) / max(L, 1e-6); v = np.array([t[1], -t[0]]) * (1 if P.exterior.is_ccw else -1); v = v if not P.contains(__import__("shapely").Point((a + b) / 2 + v * .8)) else -v
        for i in range(n + 1): p = a + (b - a) * i / n; m.beam((*p, z - .1), (*(p + v * .75), z + .8), .12, .12, **c)


def wavefront(m, sp, q, far):
    """조파수조실험동의 길 쪽: 검은 화강석 문틀과 하늘색 셔터, 창이 든 붉은 돌의 세로 띠, 홈통, 위의 흰 난간."""
    from south import rail
    e = edge_of(sp, q["edge"]); F, L = e["F"], e["L"]; z0, h = sp["z0"], q["h"]; red = dict(tint=(.62, .27, .2))
    for x, top in q["red"]:
        m.rect(F, (x - .6, x + .6), (z0 - .3, z0 + top), .03, "stone_panel", 1, **red)
        for z in (1.5, 5.2): (pane(m, F, (x - .5, x + .5, z0 + z, z0 + z + 1.7), .06, (.2, .26, .3)) if z + 2 < top else None)
    a, b = q["gate"]; G = dict(tint=(.09, .095, .1)); m.box(F, (a - .7, b + .7), (0, .28), (z0 - .3, z0 + h), "stone_panel", faces="xXYZ", **G); m.rect(F, (a, b), (z0 - .2, z0 + h - 1.5), .3, "metal_panel", 1, tint=(.32, .62, .88)); m.quad([F.p(a, .28, z0 + .02), F.p(b, .28, z0 + .02), F.p(b, 1.7, z0 - .18), F.p(a, 1.7, z0 - .18)], "concrete_smooth", Z, tint=(.75, .88, .95))
    if far: return
    for z in np.arange(z0 + .1, z0 + h - 1.5, .11): m.box(F, (a, b), (.3, .325), (z, z + .05), "metal_panel", faces="YzZ", tint=(.28, .56, .8))
    write(m, F, "조파수조실험동", .5, a - .1, z0 + h - .78, y=.3, tint=(.85, .85, .83)); rail(m, F.p(0, -.15, z0 + h), F.p(q["rail"], -.15, z0 + h), far, every=.8, tint=(1.1, 1.1, 1.1)); [m.cyl(F, (x, .1), (z0 - .2, z0 + h - .2), .05, "alu_silver", n=6) for x in q["pipes"]]


def crates(m, sp, q, far):
    """컨테이너 둘로 된 설비동(선박평형수처리장치장비실): 골진 옆판, 모서리 기둥, 옅은 푸른 문."""
    n = q["n"]; top = sp["top"] + sp["s"]["parapet"]; z0 = sp["z0"]
    for e in sp["edges"]:
        F, L = e["F"], e["L"]; u = L / n if L > 6 else L
        if not far:
            for x in np.arange(.2, L - .2, .28):
                if not any(h[0] - .1 < x < h[1] + .1 for h in e["holes"][0]): m.box(F, (x, x + .13), (0, .035), (z0 + .12, top - .12), "metal_white", faces="xXY", tint=(.86, .88, .9))
        for i in range(round(L / u) + 1): m.box(F, (max(0, i * u - .09), min(L, i * u + .09)), (-.01, .05), (z0 - .2, top + .04), "metal_white", faces="xXYZ", tint=(.7, .73, .76))
        for z in (z0, top - .1): m.box(F, (0, L), (0, .05), (z, z + .13), "metal_white", faces="YzZ", tint=(.7, .73, .76))


def overpass(m, sp, q, far):
    """인문사회대 남쪽 동이 길을 건너간 자리: 2~4층이 네모 기둥에 올라앉아 길 위를 지나고, 차는 그 밑으로 다닌다(2025년 11월의 로드뷰와 스카이뷰)."""
    e = edge_of(sp, q["edge"]); F, L, d = e["F"], e["L"], q["d"]; k = look(sp, q); W = dict(tint=k["tint"]); lo, hi = sp["z0"] + q["lift"], sp["levels"][q["to"]]["z"] + sp["s"]["parapet"]; m.box(F, (0, L), (0, d), (lo, hi), k["mat"], faces="xXYz", **W); m.flat(F, (0, L), (0, d), hi - .5, "roof_gray", 1)
    for y in q["cols"]:
        for x in (.55, L / 2, L - .55): m.box(F, (x - .45, x + .45), (y - .45, y + .45), (sp["z0"] - 1., lo), k["mat"], faces="xXyY", **W)
    for v in range(1, q["to"]):
        z = sp["levels"][v]["z"] + .95; n = 3; w = d / n
        for i in range(n):
            y0, y1 = w * i + .5, w * (i + 1) - .5
            for x, o in ((-.03, -1), (L + .03, 1)):
                m.side(F, (y0, y1), (z, z + 1.75), x, "window_far", o, tint=(1.1, 1.6, 2.1))
                if not far: [m.side(F, (y - .035, y + .035), (z, z + 1.75), x + .03 * o, "alu_bronze", o) for y in np.linspace(y0, y1, 5)]; m.side(F, (y0, y1), (z + .55, z + .62), x + .03 * o, "alu_bronze", o)


def glassdrum(m, sp, q, far):
    """어울림관 북서쪽 모서리의 둥근 유리 탑: 옥색 유리벽, 층마다 가로살, 희고 넓은 둥근 지붕판, 1층의 흰 기둥."""
    c = (q["x"] + 1352., -q["z"] - 4300.); r, z0 = q["r"], sp["z0"]; top = z0 + q["h"]; F = Frame((*c, 0), (1, 0)); n = 20 if far else 44; m.cyl(F, (0, 0), (z0 - .4, top), r, "window_far", n=n, tint=(1.5, 2.9, 2.9)); m.cyl(F, (0, 0), (top, top + .55), r + 1.3, "stone_light", n=n, caps="zZ", tint=(1.2, 1.2, 1.22))
    for z in np.arange(z0 + 4.2, top, 3.6): m.cyl(F, (0, 0), (z - .32, z + .18), r + .05, "metal_panel", n=n, caps="zZ", tint=(.55, .8, .8))
    if far: return
    for z in np.arange(z0 + 1.4, top, 1.2): m.cyl(F, (0, 0), (z, z + .05), r + .05, "alu_silver", n=n)
    for a in np.linspace(0, 2 * np.pi, 27)[:-1]: p = np.array([*c, 0.]) + np.array([np.cos(a), np.sin(a), 0.]) * (r + .04); m.beam(p + Z * (z0 - .3), p + Z * top, .07, .07, "alu_silver")
    for a in np.radians(q["piers"]): m.box(Frame((c[0] + np.cos(a) * (r + .9), c[1] + np.sin(a) * (r + .9), 0), (-np.sin(a), np.cos(a))), (-.4, .4), (-.4, .4), (z0 - .5, z0 + 5.2), "stone_light", faces="xXyYZ", tint=(1.2, 1.2, 1.22))
    m.cyl(F, (0, 0), (z0 + 5.2, z0 + 5.9), r + 1.4, "stone_light", n=n, caps="zZ", tint=(1.2, 1.2, 1.22))


def cornertower(m, sp, q, far):
    """종합연구관의 모서리 탑(로드뷰 1202715480): 몸통보다 앞으로 나온 흰 돌판. 층고 3.2m. 밑에 비늘살 창이 든 낮은 턱, 층마다 크기가 다른 창 셋, 한쪽 끝에 막힌 난간의 흰 발코니."""
    e = edge_of(sp, q["edge"]); F = e["F"]; k = look(sp, q); W = dict(tint=k["tint"]); z0, d = sp["z0"], q["d"]; a, b = q["x0"], q["x1"]; top = sp["top"] + sp["s"]["parapet"] + q.get("over", .5); m.box(F, (a, b), (0, d), (z0 - .5, top), k["mat"], faces="xXYZ", **W)
    n = int((top - z0 - 1.5) // 3.2); T = lambda u, v, lo, hi: pane(m, F, (u, v, lo, hi), d + .03, (.3, .5, .54))
    m.box(F, (a + 5., b), (d, d + .8), (z0 - .5, z0 + 1.3), "stucco", faces="xXYZ", tint=(1.3, 1.3, 1.28))
    for i in range(n):
        z = z0 + 1.75 + 3.2 * i; T(b - 2.35, b - .3, z, z + 1.3); T(a + 4., a + 5.9, z - (.3 if i == 0 else 0), z + 1.3); T(a + 8., a + 8.9, z, z + 1.3)
        if i: m.box(F, (b - 3., b), (d, d + 1.25), (z - 1.65, z), "plastic_white", tint=(1.05, 1.05, 1.04)); m.cyl(F, (b - 2.9, d + 1.15), (z, z + .22), .025, "alu_silver", n=6); m.cyl(F, (b - .1, d + 1.15), (z, z + .22), .025, "alu_silver", n=6); m.box(F, (b - 2.95, b - .05), (d + 1.12, d + 1.18), (z + .2, z + .25), "alu_silver")
    if far: return
    for i in range(n):
        z = z0 + 1.75 + 3.2 * i
        for u, v, c in ((b - 2.35, b - .3, 3), (a + 4., a + 5.9, 2), (a + 8., a + 8.9, 2)): mullions(m, F, np.linspace(u, v, c + 1), (z, z + 1.3), d + .03); [m.box(F, (u - .04, v + .04), (d + .03, d + .09), (h - .03, h + .03), "alu_bronze", faces="YzZ") for h in (z, z + 1.3)]
    for x in np.arange(a + 8.1, a + 8.9, .11): m.cyl(F, (x, d + .12), (z0 + 1.75, z0 + 3.05), .008, "alu_bronze", n=5)      # 1층 작은 창의 쇠창살
    for i in range(4):      # 낮은 턱의 비늘살
        u = a + 7.2 + (b - a - 7.6) / 4 * i; v = u + (b - a - 7.6) / 4 - .08; m.rect(F, (u, v), (z0 + .25, z0 + 1.), d + .82, "void", 1); [m.box(F, (u, v), (d + .82, d + .87), (h, h + .05), "alu_silver", faces="YzZ") for h in np.arange(z0 + .27, z0 + .97, .09)]
    for z in np.arange(z0 + .85, top, .64): m.rect(F, (a, b), (z, z + .014), d + .006, k["mat"], 1, tint=tuple(.5 * v for v in k["tint"]))      # 돌판의 줄눈


KINDS = dict(cornertower=cornertower, glassdrum=glassdrum, overpass=overpass, deckhouse=deckhouse, tower9=tower9, plantroom=plantroom, rim=rim, wavefront=wavefront, crates=crates)
