"""길가의 소품을 놓는다: 가로등(큰 길의 높은 등, 캠퍼스의 공 모양 등), 벤치, 버스 쉘터. 모양(원형)도 여기서 만든다.

실행: ../.venv/bin/python -I scripts/build_props.py   (build_ground.py 다음)   다음: node scripts/pack.mjs campus
읽는 것: campus/osm/{roads,buildings,points,coast}.json, campus/inventory.json
쓰는 것: work/raw/campus/props.raw   원형 k의 묶음은 p<k>i_(불투명한 면), p<k>e_(빛나는 면). 자리는 inst<k>_xf f32x4 = x, 0, z(three 좌표), y축 둘레의 각
                                      머리말: protos[{name, count, lamp(등의 높이와 앞으로 나온 거리, 세기. 등이 아니면 없음)}]
자리의 둘째 값이 높이다. 0이면 화면이 땅에서 읽는다. own이면 0이어도 그 값을 쓴다(테트라포드와 갯바위). 차는 색의 넷째 값이 앞뒤 기울기(128 = 평평, 1.5도 단위)다
자리는 추정이다. 큰 길은 34m마다 한쪽에, 캠퍼스의 길은 22m마다 양쪽에 번갈아 세운다. 실제 가로등의 자리가 아니다.
공 모양 등은 로드뷰에서 본 것이다(공학1관 앞 보도, 높이 3.5m쯤. campus/refs/B1.md).
"""
import json
import math
import sys
from pathlib import Path

sys.path[:0] = [str(Path(__file__).resolve().parent / "lib"), str(Path(__file__).resolve().parent / "kit"), str(Path(__file__).resolve().parent)]
import numpy as np
import seawall
import commons
import precinct
import shapely
import causeway
import shoreway
import street
from build_interiors import MATS, groups
from cover import BOULEVARD, COVER
from drape import Ground
from furniture import O, p_bench
from mesh import Mesh, Z
from parts import bbox
from roadside import ROADSIDE
from shapely.geometry import LineString, Point, Polygon
from webfmt import E0, N0, NORTH, RAW, ROOT, WEST, Writer


def p_lamp_tall(m):
    """큰 길의 가로등: 7.5m 기둥, 길 쪽(+x)으로 뻗은 팔, 납작한 LED 등."""
    m.cyl(O, (0, 0), (0, 7.4), .085, "steel_gray", n=10); m.cyl(O, (0, 0), (0, .5), .13, "steel_gray", n=10, caps="Z"); m.beam(O.p(0, 0, 7.3), O.p(1.5, 0, 7.55), .07, .07, "steel_gray")
    bbox(m, O, (1.2, 1.95), (-.14, .14), (7.5, 7.6), "steel_gray", r=.02); m.flat(O, (1.28, 1.88), (-.1, .1), 7.498, "led", -1, group="emit", glow=1.)


def p_lamp_globe(m):
    """캠퍼스 보도의 공 모양 등: 3.3m 기둥 위에 흰 공."""
    m.cyl(O, (0, 0), (0, 3.25), .055, "steel_gray", n=8); m.cyl(O, (0, 0), (0, .35), .09, "steel_gray", n=8, caps="Z"); r, c = .24, 3.48; n, k = 16, 9
    for j in range(k):      # 공: 위도 띠
        a0, a1 = -math.pi / 2 + math.pi * j / k, -math.pi / 2 + math.pi * (j + 1) / k
        for i in range(n):
            b0, b1 = 2 * math.pi * i / n, 2 * math.pi * (i + 1) / n; P = lambda a, b: np.array([math.cos(a) * math.cos(b) * r, math.cos(a) * math.sin(b) * r, c + math.sin(a) * r])
            m.quad([P(a0, b0), P(a0, b1), P(a1, b1), P(a1, b0)], "led", P((a0 + a1) / 2, (b0 + b1) / 2) - [0, 0, c], group="emit", glow=.55)


def p_lamp_road(m):
    """중앙로의 가로등: 9m 외기둥, 찻길(+x) 쪽의 긴 팔과 보도 쪽의 낮고 짧은 팔, 납작한 등."""
    m.cyl(O, (0, 0), (0, 8.9), .08, "steel_gray", n=10); m.cyl(O, (0, 0), (0, .7), .13, "steel_gray", n=10, caps="Z")
    for s, L, z in ((1, 1.9, 8.7), (-1, .9, 5.4)):
        m.beam(O.p(0, 0, z), O.p(s * L, 0, z + .22), .06, .06, "steel_gray"); x = tuple(sorted((s * (L - .25), s * (L + .5)))); bbox(m, O, x, (-.15, .15), (z + .18, z + .27), "steel_gray", r=.02); m.flat(O, (x[0] + .08, x[1] - .08), (-.11, .11), z + .178, "led", -1, group="emit", glow=1.)


def p_lamp_mast(m):
    """북쪽 길과 해변 길의 가로등: 밤색 네모 기둥 5.6m와 길 쪽으로 뻗은 팔 하나."""
    c = dict(tint=(.16, .085, .055)); bbox(m, O, (-.09, .09), (-.09, .09), (0, 5.6), "paint_color", r=.01, **c); bbox(m, O, (-.15, .15), (-.15, .15), (0, .35), "paint_color", r=.01, **c); m.beam(O.p(0, 0, 5.3), O.p(1.5, 0, 5.62), .07, .09, "paint_color", **c); bbox(m, O, (1.05, 1.9), (-.13, .13), (5.6, 5.68), "paint_color", r=.01, **c); m.flat(O, (1.15, 1.82), (-.1, .1), 5.598, "led", -1, group="emit", glow=1.)


def p_lamp_twin(m):
    """부두의 가로등: 흰 9m 기둥, 양쪽으로 뻗은 팔."""
    m.cyl(O, (0, 0), (0, 9.), .09, "steel_white", n=10); bbox(m, O, (-.22, .22), (-.22, .22), (0, .5), "concrete_smooth", r=.03)
    for s in (-1, 1):
        m.beam(O.p(0, 0, 8.7), O.p(s * 1.5, 0, 9.05), .06, .06, "steel_white"); x = tuple(sorted((s * 1.3, s * 2.05))); bbox(m, O, x, (-.15, .15), (9.02, 9.12), "steel_white", r=.02); m.flat(O, (x[0] + .08, x[1] - .08), (-.11, .11), 9.018, "led", -1, group="emit", glow=1.)


def p_lamp_cone(m):
    """방파제 광장의 보행등: 가는 짙은 기둥 위에 깔때기꼴 갓."""
    c = dict(tint=(.12, .12, .14)); m.cyl(O, (0, 0), (0, 4.5), .05, "paint_color", n=8, **c); m.cyl(O, (0, 0), (0, .5), .09, "paint_color", n=8, caps="Z", **c)
    for i in range(10): a, b = (2 * math.pi * k / 10 for k in (i, i + 1)); P = lambda t, r, z: O.p(math.cos(t) * r, math.sin(t) * r, z); m.quad([P(a, .06, 4.4), P(b, .06, 4.4), P(b, .34, 4.85), P(a, .34, 4.85)], "paint_color", P((a + b) / 2, 1, 0), **c)
    m.cyl(O, (0, 0), (4.85, 4.9), .34, "paint_color", n=10, caps="Z", **c); m.cyl(O, (0, 0), (4.55, 4.72), .13, "led", n=8, caps="zZ", group="emit", glow=.7)


def p_lamp_jade(m):
    """보도 안쪽의 장식등: 옅은 옥색 기둥, 머리에 고리, 그 안의 등."""
    c = dict(tint=(.36, .56, .5)); m.cyl(O, (0, 0), (0, 3.5), .05, "paint_color", n=8, **c); m.cyl(O, (0, 0), (0, .6), .1, "paint_color", n=8, caps="Z", **c); R = [O.p(.3 * math.sin(a), 0, 3.8 - .3 * math.cos(a)) for a in np.linspace(0, 2 * math.pi, 15)]
    for a, b in zip(R, R[1:]): m.beam(a, b, .045, .045, "paint_color", **c)
    for z, r in ((3.66, .1), (3.82, .13)): m.cyl(O, (0, 0), (z, z + .15), r, "led", n=8, caps="Zz", group="emit", glow=.6)


def p_fence(m, far=False):
    """안벽의 흰 주철 난간 한 칸(2m): 기둥, 위아래 가로대, 부채꼴로 벌어진 살."""
    w = "steel_white"; m.beam(O.p(-1, 0, 0), O.p(-1, 0, 1.15), .09, .09, w); [m.beam(O.p(-1, 0, z), O.p(1, 0, z), .05, .05, w) for z in ((.14, 1.02) if not far else (1.02,))]
    if far: return
    arc = [(math.cos(a) * .78, .17 + math.sin(a) * .78) for a in np.linspace(0, math.pi, 9)]
    for (x0, z0), (x1, z1) in zip(arc, arc[1:]): m.beam(O.p(x0, 0, z0), O.p(x1, 0, z1), .03, .03, w)
    for x, z in arc[1:-1]: m.beam(O.p(0, 0, .16), O.p(x, 0, z), .025, .025, w)


def p_shelter(m):
    """버스 쉘터 4 x 1.6: 기둥 넷, 지붕, 뒤의 유리 대신 반투명 판(불투명한 밝은 판으로), 긴 의자. 길(+x)을 본다."""
    for y in (-1.9, 1.9):
        for x in (-.7, .7): m.cyl(O, (x, y), (0, 2.5), .04, "steel_gray", n=8)
    bbox(m, O, (-.9, .95), (-2.1, 2.1), (2.5, 2.58), "steel_gray", r=.01); bbox(m, O, (-.74, -.7), (-1.9, 1.9), (.5, 2.2), "plastic_white", r=.005, tint=(.75, .82, .85)); bbox(m, O, (-.6, -.2), (-1.5, 1.5), (.42, .46), "laminate_maple", r=.008)
    for y in (-1.4, 1.4): bbox(m, O, (-.55, -.25), (y - .03, y + .03), (0, .42), "steel_gray", r=.005)


def tetrapod(seed, sides, leg=1.12, r0=.42, r1=.27):
    """테트라포드 하나: 네 방향으로 뻗은 끝이 좁은 원기둥. 모양마다 놓인 방향이 다르다. sides = 다리의 모서리 수."""
    def make(m):
        q = np.random.default_rng(seed).normal(size=4); w, x, y, z = q / np.linalg.norm(q); R = np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)], [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])
        for a in np.array([(1, 1, 1), (1, -1, -1), (-1, 1, -1), (-1, -1, 1)]) / 3 ** .5 @ R.T:
            u = np.cross(a, [0, 0, 1] if abs(a[2]) < .9 else [1, 0, 0]); u /= np.linalg.norm(u); v = np.cross(a, u); ring = lambda t, r: [a * t + (u * math.cos(2 * math.pi * i / sides) + v * math.sin(2 * math.pi * i / sides)) * r for i in range(sides)]
            A, B, C = ring(.08, r0), ring(leg - .07, r1), ring(leg, r1 - .07)
            for i in range(sides):
                j = (i + 1) % sides; n0, n1 = (A[i] - a * .08) / r0, (A[j] - a * .08) / r0; m.quad([A[i], A[j], B[j], B[i]], "stone_panel", n0 + n1, normals=[n0, n1, n1, n0], tint=(.62, .61, .57)); m.quad([B[i], B[j], C[j], C[i]], "stone_panel", n0 + n1 + a * 2, tint=(.62, .61, .57))
            for i in range(1, sides - 1, 2): m.quad([C[0], C[i], C[i + 1], C[(i + 2) % sides] if i + 2 < sides else C[i + 1]], "stone_panel", a, tint=(.62, .61, .57))
    return make


def boulder(seed, n, k, size):
    """갯바위 하나: 울퉁불퉁한 덩어리. size = 가로, 세로, 높이의 반(m). 층진 바위처럼 위가 납작하다. n x k = 둘레와 높이의 칸."""
    def make(m):
        q = np.random.default_rng(seed); wave = [(q.normal(size=3) * f, q.uniform(0, 6.28), a) for f, a in ((1.6, .16), (3.1, .1), (5.7, .05)) for _ in range(3)]
        def at(i, j):
            t, f = 2 * math.pi * i / n, math.pi * (j / k - .5); p = np.array([math.cos(f) * math.cos(t), math.cos(f) * math.sin(t), math.sin(f)]); r = 1 + sum(a * math.sin(w @ p + b) for w, b, a in wave); v = p * r; v[2] = math.copysign(min(abs(v[2]), .62 + .12 * math.sin(3 * t + seed)), v[2]); return v * size
        P = [[at(i % n, j) for i in range(n + 1)] for j in range(k + 1)]
        for j in range(k):
            for i in range(n): q4 = [P[j][i], P[j][i + 1], P[j + 1][i + 1], P[j + 1][i]]; c = sum(q4) / 4; m.quad(q4, "rock", c / np.array(size) ** 2, uv=[((p[0] + p[2]) * 1.2, (p[1] - p[2]) * 1.2) for p in q4], tint=(1.05, .9, .75))
    return make


# 세기: 등 바로 아래의 땅이 받는 빛(세기 / 높이의 제곱)이 0.02쯤 되게 잡았다. 실내등을 켠 방의 바닥과 같은 자릿수다
# 차의 원형은 부산 3D가 직접 만든 것(scripts/web/traffic_models.py)을 가져온다. 단계 1(삼각형 2,500), 2(480), 3(140)을 가까이, 중간, 멀리에 쓴다
CARS = ("sedan2", "suv2", "hatch2", "van2", "sedan3", "bus2")
PAINT = [(.9, .9, .9), (.9, .9, .9), (.75, .76, .78), (.72, .73, .75), (.05, .05, .06), (.05, .05, .06), (.3, .31, .33), (.12, .2, .42), (.5, .06, .06), (.42, .4, .34)]      # 우리나라 도로의 차 색: 흰색과 은색, 검정이 대부분


def vehicles(W, k0):
    """부산 3D의 차 원형을 옮겨 적는다. 반환: [(이름, 길이)]
    차체는 매끈한 면 하나이고 창, 문틈, 등, 띠는 가림 그림으로 가른다(부산 3D의 scripts/hero/hg_cars.py가 그린 것. 특정 차종이 아닌 일반형).
    정점: uv = 가림 그림의 자리, col = 제 색(제곱근)과 차체색을 받는 정도, mat = (거칠기, 그림 번호, 종류, 금속성). 종류는 0 그대로, 1 차체, 2 유리, 3 앞등, 4 뒷등, 5 바퀴, 7 LED, 8 번호판, 9 먼 상자의 차체
    가림 그림은 쓰는 차의 것만 절반 크기로 담는다(masks: 장 수, 가로, 세로. RGBA = 유리, 검정, 앞등/크롬, 뒷등/띠)."""
    import struct
    from PIL import Image
    raw = (ROOT.parent / "data/work/web/raw/traffic/models.raw").read_bytes(); n = struct.unpack_from("<I", raw, 4)[0]; h = json.loads(raw[8:8 + n]); sec = {x["name"]: x for x in h["sections"]}; T = dict(u8="u1", i8="i1", u16="<u2", u32="<u4", f32="<f4")
    arr = lambda k: np.frombuffer(raw, T[sec[k]["type"]], sec[k]["count"] * sec[k]["comps"], 8 + n + sec[k]["off"]).reshape(-1, sec[k]["comps"]); pos, nrm, col, par, uv, idx = arr("m_pos"), arr("m_nrm"), arr("m_col"), arr("m_par"), arr("m_uv"), arr("m_idx").ravel(); out = []
    count, mw, mh = h["layers"]; masks = arr("masks").reshape(count, mh, mw, 4); small = []
    for j, name in enumerate(CARS):
        car = next(c for c in h["cars"] if c["name"] == name)
        for lod, tag in ((1, "i"), (2, "j"), (3, "k")):
            g = next(g for g in h["m_groups"] if g["name"] == name and g["lod"] == lod); I = idx[g["start"]:g["start"] + g["count"]]; v, inv = np.unique(I, return_inverse=True); kind = nrm[v, 3].astype(int); pre = f"p{k0 + j}{tag}"
            if lod == 1: small.append(masks[int(par[v, 3][kind == 1].max())].reshape(mh // 2, 2, mw // 2, 2, 4).mean((1, 3)).round().astype("u1"))      # 채널마다 따로 평균한다. RGBA 그림으로 줄이면 넷째 값을 투명도로 보고 나머지를 지운다
            W.add(f"{pre}_pos", pos[v].astype("<f4")).add(f"{pre}_nrm", np.column_stack([nrm[v, :3], np.zeros(len(v))]).astype("i1")).add(f"{pre}_uv", (uv[v] / 65535).astype("<f4")).add(f"{pre}_uv1", np.zeros((len(v), 2), "<u2"))
            W.add(f"{pre}_col", col[v].astype("u1")).add(f"{pre}_mat", np.column_stack([par[v, 0], np.full(len(v), j), kind, par[v, 1]]).astype("u1")).add(f"{pre}_idx", inv.astype("<u4"), "index")
        out.append((name, car["size"][0]))
    W.add("masks", np.stack(small).reshape(-1).astype("u1"), "raw"); W.meta["masks"] = [len(small), mw // 2, mh // 2]; W.meta["plates"] = h.get("plates", 1)      # 그림 한 장에 나란히 적힌 번호판의 벌 수
    return out



BOULDERS = [(2.3, 1.7, 1.3), (1.5, 1.2, .9), (.95, .8, .55), (3.2, 2., 1.1)]
SUNNY = (212, 203, 182.)      # 캠퍼스 남쪽과 서쪽의 테트라포드는 볕에 바랜 밝은 베이지다(로드뷰). 진입 방파제의 것은 그대로 둔다
TETRA = 3      # 테트라포드의 모양 수(놓인 방향이 다르다)
PROTOS = [("lamp_tall", p_lamp_tall, dict(y=7.45, x=1.6, power=1.2)), ("lamp_globe", p_lamp_globe, dict(y=3.5, x=0., power=.3)), ("bench", p_bench, None), ("shelter", p_shelter, None), *[(f"tetra{i}", tetrapod(i + 1, 8), None) for i in range(TETRA)], *[(f"crag{i}", boulder(i + 5, 12, 7, v), None) for i, v in enumerate(BOULDERS)],
          ("lamp_road", p_lamp_road, dict(y=8.9, x=1.9, power=1.15)), ("lamp_twin", p_lamp_twin, dict(y=9., x=0., power=1.45)), ("lamp_jade", p_lamp_jade, dict(y=3.75, x=0., power=.22)), ("fence", p_fence, None), ("lamp_mast", p_lamp_mast, dict(y=5.6, x=1.5, power=.8)), ("lamp_cone", p_lamp_cone, dict(y=4.6, x=0., power=.35)), *[(k, f, lamp) for k, f, lamp, _ in ROADSIDE]]
FENCED = {"fence": p_fence, **{k: f for k, f, _, own in ROADSIDE if own}}      # 부두의 난간. 물가의 것들처럼 먼 단계가 따로 있고 제 높이를 쓴다


def boulevard(put, rng):
    """중앙로: 찻길 곁의 높은 가로등(27m마다 양쪽에 번갈아)과 보도 안쪽의 옥색 장식등."""
    for r, L in street.lines():
        if r["id"] != BOULEVARD or L.length < 60: continue
        for k, s in enumerate(np.arange(10., L.length - 8, 13.5)):
            a, b = (np.array(L.interpolate(float(s + e)).coords[0]) for e in (-.5, .5)); d = (b - a) / np.hypot(*(b - a)); c = (a + b) / 2
            for side in (-1, 1):
                n = np.array([-d[1], d[0]]) * side; tall = (k + (side > 0) * 2) % 4 == 0
                if tall: put("lamp_road", Point(c + n * (r["width"] / 2 + .6)), Point(c))
                elif k % 2 and precinct.paved_kerb().distance(Point(c + n * (r["width"] / 2 + 1))) > 1: put("lamp_jade", Point(c + n * (r["width"] / 2 + street.WALK + .25) + d * 2), Point(c))


def gate(put):
    """진입 방파제길: 광장 쪽 경계의 높은 쌍등과 광장의 보행등. 바깥 구간은 가드레일 곁의 쌍등(로드뷰)."""
    C = causeway; q = lambda u, v: Point(C.at(u, v))
    for u in np.arange(4., 150, 30.): put("lamp_twin", q(u, C.RAIL + .75), q(u, 0))
    for u in np.arange(-10., 150, 20.): put("lamp_cone", q(u, C.RAIL + 1.5), q(u, 30))
    for u in np.arange(-415., -52, 32.): put("lamp_twin", q(u, 8.05), q(u, 0))


def coast(put, inst, level, near):
    """해안 길: 방파벽 꼭대기의 난간, 뭍 쪽의 은빛 외팔 가로등, 마당의 갈색 등."""
    S = shoreway; drawn = lambda q: float(near.height([q])[0])
    for q, z, d in seawall.rails(drawn): inst["pipe_rail"].append((q[0] - E0, z, N0 - q[1], math.atan2(d[1], d[0])))
    for at, L in ((S.south, S.LS - 40), (S.west, S.LW)):
        for u in np.arange(14., L, 27.): put("lamp_arm", Point(at(u, S.KERB - .6)), Point(at(u, 0)))
    for a, b, side in (((-205., 96.), (-190., 122.), 1), ((-181., 139.), (-169., 160.), 1), ((-146., 205.), (-113., 262.), 1)):      # 도서관 앞과 본부 동쪽의 가로등
        A, L = precinct.along(precinct.EAST, b, a)
        for t in np.arange(2., L, 19.): c, d, n = A(t); off = 4.7 if a[1] < 200 else 10.3; put("lamp_hook" if a[1] < 150 else "lamp_arm", Point(c + n * off * side), Point(c))
    for name, step, P in commons.runs():
        for a, b in zip(P, P[1:]):
            d = b - a; n = max(1, round(np.hypot(*d) / step)); d = d / np.hypot(*d)
            for i in range(n): q = a + (b - a) * (i + .5) / n; z = drawn(q); inst[name].append((q[0] - E0, 3.4 if math.isnan(z) else z, N0 - q[1], math.atan2(d[1], d[0])))
    for x, z in ((-34., 345.), (-21., 352.5), (-88., 314.), (-101., 325.)): q = S.xy((x, z)); put("lamp_yard", Point(q), Point(S.south(S.LS, 0)))


def quay(inst, level, land):
    """부두: 안벽의 난간(현문 사다리 앞은 비운다)과 팔이 양쪽인 가로등."""
    d = np.subtract(*street.WALL[::-1]); d = d / np.hypot(*d); n = np.array([d[1], -d[0]]); at = lambda s, u: np.array(street.WALL[0]) + d * s + n * u
    def stand(name, q, v): inst[name].append((q[0] - E0, level(Point(q)), N0 - q[1], math.atan2(v[1], v[0])))
    for s in np.arange(11., 286, 2.):
        if not any(a < s < b for a, b in street.GANGS): stand("fence", at(s, 1.35), d)
    for s in np.arange(24., 280, 31.):
        if not any(a - 2 < s < b + 2 for a, b in street.GANGS): stand("lamp_twin", at(s, 2.45), n)


if __name__ == "__main__":
    J = lambda n: json.loads((ROOT / f"campus/osm/{n}").read_text()); poly = lambda o, h=(): Polygon(o, h).buffer(0); rng = np.random.default_rng(11)
    RD = J("roads.json")["roads"]; B = J("buildings.json")["buildings"]; C = J("coast.json"); inv = json.loads((ROOT / "campus/inventory.json").read_text())["facilities"]
    land = shapely.unary_union([poly(q["ext"], q["holes"]) for q in C["land"]] + [poly(q["ext"], q["holes"]) for s in C["structures"] for q in s["polys"]]); built = shapely.unary_union([poly(b["outline"]).buffer(.8) for b in B])
    ids = {i for f in inv if f["zone"] in ("campus", "innovation") for i in (f["osm"] or [])}; campus = shapely.unary_union([poly(b["outline"]) for b in B if b["id"] in ids]).buffer(60)
    drive = [(r, LineString([p[:2] for p in pts])) for r in RD if r["kind"] not in ("footway", "path", "steps", "cycleway", "track", "pedestrian") and not r["bridge"] for pts in r["pts"] if len(pts) > 1]
    lanes = shapely.unary_union([*[L.buffer(r["width"] / 2) for r, L in drive], street.sunk()]); apron = street.quay(); bays = shapely.unary_union([b for b, _ in street.bays()]); near = Ground(street.ZONE); inst = {k: [] for k, _, _ in PROTOS}
    def put(name, q, toward):
        """q에 세우고 toward(길 가운데의 점)를 보게 돌린다."""
        if not land.contains(q) or built.contains(q) or lanes.contains(q): return False
        if name == "lamp_tall" and q.distance(Point(causeway.at(causeway.GATE - 15, 0))) < 42: return False      # 정문 둘레의 등은 gate가 세운다
        if apron.contains(q) and any(q.distance(Point(c)) < 3.2 for c, *_ in street.stalls() if abs(c[0] - q.x) < 4): return False      # 부두에 칠한 주차 칸
        inst[name].append((q.x - E0, level(q), -(q.y - N0), math.atan2(toward.y - q.y, toward.x - q.x))); return True
    def level(q):
        """그려진 땅의 높이. 갓돌로 높이가 갈린 곳은 2m 격자로는 한 뼘 어긋난다. 그 밖은 0을 적어 화면이 격자에서 읽는다."""
        z = float(near.height([(q.x, q.y)])[0]) if street.ZONE.contains(q) else 0.; return 0. if math.isnan(z) else z
    boulevard(put, rng); gate(put); quay(inst, level, land); coast(put, inst, level, near); north = poly(COVER["gray"]["outline"])
    for r, L in drive:
        if r["id"] in (BOULEVARD, causeway.INNER, causeway.OUTER, street.ID) or r["id"] in shoreway.IDS: continue
        inside = campus.contains(L.interpolate(.5, normalized=True)); small = r["kind"] == "service"
        if L.length < (30 if inside else 70 if small else 40): continue
        step = 22. if inside else 34.; name = "lamp_globe" if inside else "lamp_tall"; side0 = 1 if rng.random() < .5 else -1
        for k, d in enumerate(np.arange(step * rng.uniform(.3, .7), L.length - 3, step)):
            side = side0 * (1 if k % 2 == 0 or not inside else -1); c = L.interpolate(float(d)); e = L.interpolate(float(min(d + 1, L.length))); t = np.array([e.x - c.x, e.y - c.y]); t = t / (np.hypot(*t) or 1); nrm = np.array([-t[1], t[0]]) * side
            out = max(r["width"] / 2 + .9, 3.4); q = Point(c.x + nrm[0] * out, c.y + nrm[1] * out); out += street.BAY if bays.distance(q) < .7 else 0; q = Point(c.x + nrm[0] * out, c.y + nrm[1] * out); ok = put("lamp_mast" if inside and north.contains(q) else name, q, c)      # 좁은 길에서도 버스가 지날 폭(가운데에서 3.2m)은 비운다
            if ok and inside and k % 3 == 1: put("bench", Point(q.x + nrm[0] * 1.3 + t[0] * 2.5, q.y + nrm[1] * 1.3 + t[1] * 2.5), c)
    for s in J("points.json").get("bus_stops", []):
        q = Point(s["x"], s["y"]); L = min((L for _, L in drive), key=lambda L: L.distance(q)); c = L.interpolate(L.project(q)); d = np.array([q.x - c.x, q.y - c.y]); n = np.hypot(*d)
        r = next(r for r, l in drive if l is L); d = d / n if n > .3 else np.array([1., 0.]); put("shelter", Point(c.x + d[0] * (r["width"] / 2 + 1.3), c.y + d[1] * (r["width"] / 2 + 1.3)), c)
    # 테트라포드: build_ground.py가 적어 둔 물가의 비탈(work/armour.npz: 물가의 점, 꼭대기 높이, 바깥 방향, 폭)에 줄지어 쌓는다. 물에 잠겨 보이지 않는 것은 놓지 않는다
    shade = {k: [] for k, *_ in PROTOS if k.startswith(("tetra", "crag"))}
    # 갯바위: 섬의 자연 해안(work/crags.npy)을 따라 흩어 놓는다. 자리와 크기는 추정이다
    height = np.load(ROOT / "work/height.npy", mmap_mode="r")
    for x, y in np.load(ROOT / "work/crags.npy"):
        for _ in range(int(rng.integers(1, 4))):
            k = int(rng.choice(4, p=[.25, .35, .28, .12])); q = np.array([x, y]) + rng.normal(0, 2.6, 2); h = -.35 + abs(rng.normal(0, .45))
            if land.contains(Point(q)): h = max(h, float(height[int(NORTH - q[1]), int(q[0] - WEST)]) - .15 * BOULDERS[k][2])      # 뭍에 놓인 것은 땅에 앉힌다. 안 그러면 셋에 하나가 땅속에 묻힌다
            if h > 5: continue
            inst[f"crag{k}"].append((q[0] - E0, h, -(q[1] - N0), rng.uniform(0, 6.283))); shade[f"crag{k}"].append((*np.round(rng.uniform(.84, 1.08) * np.array([180, 180, 180.]) * (.86 if h < .1 else 1)).clip(0, 255), 0))
    for C in np.load(ROOT / "work/armour.npz").values():
        s = np.r_[0, np.cumsum(np.hypot(*np.diff(C[:, :2], axis=0).T))]; w = C[0, 5]
        for j, d in enumerate(np.arange(.7, w, 1.5)):
            for t in np.arange((j % 2) * .9, s[-1], 1.8):
                x, y, top, ox, oy = (np.interp(t + rng.uniform(-.25, .25), s, C[:, k]) for k in range(5)); e = d + rng.uniform(-.25, .25); h = top - .35 + (-2.2 - top + .35) * e / w + .62 + rng.uniform(-.12, .2)
                if h < -.4: continue
                k = f"tetra{int(rng.integers(TETRA))}"; inst[k].append((x + ox * e - E0, h, -(y + oy * e - N0), rng.uniform(0, 2 * math.pi))); wet = float(np.clip((h - .1) / .9, 0, 1)); shade[k].append((*np.round(np.sqrt(np.array([.55, .6, .5]) + (np.array([1., 1., 1.]) - [.55, .6, .5]) * wet) * rng.uniform(.94, 1.03) * (np.array(SUNNY) if x - E0 > -350 and y < N0 - 300 else 180)), 0))      # 물에 닿는 것은 이끼가 껴 어둡다
    for q, h, k in commons.rocks(rng): z = float(near.height([q])[0]); inst[f"crag{k}"].append((q[0] - E0, z + h * .8, N0 - q[1], rng.uniform(0, 6.283))); shade[f"crag{k}"].append((*np.round(rng.uniform(.95, 1.25) * np.array([176, 190, 212.])).clip(0, 255), 0))      # 자연석은 갯바위보다 푸르스름한 잿빛이다
    for q, h in seawall.armour(rng):      # 해안 길의 벽과 물가 사이
        k = f"tetra{int(rng.integers(TETRA))}"; z = float(height[int(NORTH - q[1]), int(q[0] - WEST)]); inst[k].append((q[0] - E0, z + h, -(q[1] - N0), rng.uniform(0, 2 * math.pi))); shade[k].append((*np.round(rng.uniform(.94, 1.03) * np.array(SUNNY)), 0))
    # 주차된 차: 주차장, 길가의 나란한 칸, 부두에 칠한 칸(lib/street.py). 주차장은 열에 여섯, 길가는 거의 다 찼다. 실제로 서 있는 차가 아니다
    parked = {name: [] for name in CARS[:-1]}; tints = {name: [] for name in CARS[:-1]}; full = dict(lot=.6, bay=.88, quay=.9, wall=.92, slant=.95, yard=.8, perp=.93, row=.86)
    for q, d, w, L, kind in street.stalls():
        if rng.random() > full[kind]: continue
        name = CARS[int(rng.choice(len(CARS) - 1, p=[.36, .28, .14, .08, .14]))]; back = rng.random() < (.5 if kind == "lot" else .12); h = math.atan2(d[1], d[0]) + (math.pi if back else 0) + rng.normal(0, .02); q = q + d * rng.normal(0, .12) + np.array([-d[1], d[0]]) * rng.normal(0, .05); u = np.array([math.cos(h), math.sin(h)]); y, tilt = level(Point(q)), 0
        if y:      # 비탈의 길가에서는 앞뒤 바퀴가 디딘 두 점으로 기울인다. 1.5도 단위
            f, r = (level(Point(q + u * e)) for e in (1.35, -1.35))
            if f and r and (abs((f + r) / 2 - y) > .06 or abs(f - r) > .5): continue      # 땅이 꺾인 자리에는 바퀴가 뜬다
            y = (f + r) / 2 if f and r else y; tilt = int(np.clip(round(math.degrees(math.atan2(f - r, 2.7)) / 1.5), -12, 12)) if f and r else 0
        parked[name].append((q[0] - E0, y, -(q[1] - N0), h)); t = PAINT[int(rng.integers(len(PAINT)))]; tints[name].append((*np.round(np.sqrt(np.array(t) / 2) * 255), 128 + tilt))
    W = Writer(kind="props", materials=MATS, bus=dict(proto=len(PROTOS) + len(CARS) - 1), protos=[dict(name=k, count=len(inst[k]), lamp=lamp, own=k in shade or k in FENCED) for k, _, lamp in PROTOS] + [dict(name=name, count=len(parked.get(name, [])), lamp=None, car=True) for name in CARS])
    for k, (name, make, _) in enumerate(PROTOS):
        m = Mesh(); make(m, False) if name in FENCED and name != "fence" else make(m); A = m.arrays(); bad = sorted(set(A["mat"]) - set(MATS))
        if bad: raise SystemExit(f"{name}: 재질 표에 없는 이름 {bad}")
        groups(W, A, None, None, f"p{k}")
        if name in shade: low = Mesh(); (tetrapod(int(name[5:]) + 1, 4) if name.startswith("tetra") else boulder(int(name[4:]) + 5, 6, 4, BOULDERS[int(name[4:])]))(low); groups(W, low.arrays(), None, None, f"p{k}_"); [s.update(name=s["name"].replace("_i_", "j_")) for s in W.sec if s["name"].startswith(f"p{k}_i_")]      # 먼 단계
        if name in FENCED: low = Mesh(); FENCED[name](low, True); groups(W, low.arrays(), None, None, f"p{k}_"); [s.update(name=s["name"].replace("_i_", "j_")) for s in W.sec if s["name"].startswith(f"p{k}_i_")]
        if inst[name]: W.add(f"inst{k}_xf", np.array(inst[name], "<f4"))
        if shade.get(name): W.add(f"inst{k}_ct", np.array(shade[name], "u1"))
    for j, (name, _) in enumerate(vehicles(W, len(PROTOS))):
        if parked.get(name): W.add(f"inst{len(PROTOS) + j}_xf", np.array(parked[name], "<f4")); W.add(f"inst{len(PROTOS) + j}_ct", np.array(tints[name], "u1"))
    W.save(RAW / "campus/props.raw"); print({k: len(v) for k, v in inst.items()}, "주차된 차", {k: len(v) for k, v in parked.items()})
