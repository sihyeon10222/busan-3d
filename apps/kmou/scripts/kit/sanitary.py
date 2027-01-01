"""화장실과 세탁실의 원형. 변기, 소변기, 세면대, 칸막이, 세탁기."""
import math

import numpy as np
from mesh import Frame, Z
from parts import bbox
from shapes import O, V, grid_faces, lathe, normals, panel, pillow, printed, slabtop, tube

P = "porcelain"


def oval(m, c, rows, mat=P, n=20, inside=False, **k):
    """눌린 타원을 쌓은 그릇. rows = [(높이, 가운데 x, 앞뒤 반지름, 옆 반지름)]."""
    A = np.linspace(0, 2 * math.pi, n + 1); Q = np.array([[O.p(c[0] + x + math.cos(a) * a_, c[1] + math.sin(a) * b_, c[2] + z) for a in A] for z, x, a_, b_ in rows]); N = normals(Q); mid = np.array([O.p(c[0] + r[1], c[1], c[2] + r[0]) for r in rows])[:, None]; s = np.sign(((Q - mid) * N).sum()) or 1; grid_faces(m, Q, N * s * (-1 if inside else 1), mat, np.dstack(np.meshgrid(A * .2, np.arange(len(rows)) * .1)), **k)


def p_toilet(m):
    """양변기: 물이 고인 타원 그릇, 시트와 덮개, 물통과 단추, 휴지 걸이. 앉은 사람은 -x를 본다."""
    oval(m, (0, 0, 0), [(0, .02, .2, .11), (.05, .02, .19, .1), (.16, -.01, .2, .115), (.28, -.03, .245, .16), (.37, -.04, .265, .185), (.395, -.04, .268, .188), (.402, -.04, .26, .18), (.4, -.04, .215, .14)]); oval(m, (0, 0, 0), [(.4, -.04, .215, .14), (.36, -.03, .2, .13), (.27, .0, .13, .09), (.22, .02, .08, .06)], inside=True); oval(m, (0, 0, 0), [(.262, .0, .125, .086), (.262, .0, .01, .008)], "screen_off")
    h = .404; oval(m, (0, 0, 0), [(h, -.04, .27, .19), (h + .014, -.04, .27, .19), (h + .02, -.04, .255, .175), (h + .018, -.04, .2, .125), (h, -.04, .195, .12)], "plastic_white")      # 시트
    pillow(m, (.17, .2), (-.18, .18), (.42, .84), "plastic_white", .014, 2, warp=lambda q: q + np.column_stack([(q[:, 2] - .42) * .1, 0 * q[:, 0], 0 * q[:, 0]])); pillow(m, (.12, .38), (-.17, .17), (.2, .41), P, .05, 2); pillow(m, (.215, .4), (-.205, .205), (.4, .76), P, .035, 2); pillow(m, (.2, .405), (-.215, .215), (.755, .79), P, .014, 1); lathe(m, (.3, 0, .79), [(.026, 0), (.026, .005), (0, .007)], "steel_chrome", 14)
    tube(m, [O.p(.4, -.17, .16), O.p(.33, -.19, .16), O.p(.33, -.19, .4)], .006, "steel_chrome", 6)


def p_urinal(m):
    """벽걸이 소변기: 앞이 트인 깊은 그릇과 둥근 테, 배수구, 센서 판. 벽은 +x."""
    n = 16; T = np.linspace(0, math.pi, n + 1); W = [(.36, .1, .09, .0), (.4, -.03, .15, .0), (.47, -.085, .178, .0), (.53, -.095, .185, 0.), (.6, -.03, .185, 0.), (.75, .05, .182, 0.), (.95, .09, .178, 0.), (1.08, .12, .168, 0.), (1.13, .17, .14, 0.)]      # (높이, 앞 끝 x, 반폭)
    out = np.array([[O.p(.3 - (.3 - x) * math.sin(t) ** .6, -w * math.cos(t), z) for t in T] for z, x, w, _ in W]); N = normals(out); N = N if N[3, n // 2] @ O.X < 0 else -N; mid = 4      # 아래쪽은 닫힌 그릇, 위쪽은 옆만 남기고 앞이 트인다
    grid_faces(m, out[:mid], N[:mid], P, np.zeros((mid, n + 1, 2)))
    for a, b in ((0, 6), (n - 5, n + 1)): grid_faces(m, out[mid - 1:, a:b], N[mid - 1:, a:b], P, np.zeros((len(W) - mid + 1, b - a, 2)))
    inn = np.array([[O.p(.27 - (.27 - x - .03) * math.sin(t) ** .6 * k, -(w - .02) * math.cos(t), z) for t in T] for z, x, w, k in ((.531, -.095, .185, 1.), (.5, -.08, .17, .9), (.49, -.05, .13, .6))]); grid_faces(m, inn, normals(inn) * (1 if normals(inn)[0, n // 2] @ O.X > 0 else -1), P, np.zeros((3, n + 1, 2)), tint=(.9, .9, .91))
    back = np.array([[O.p(.25 - .05 * abs(math.cos(t)) ** 3 * 2, -(w - .02) * math.cos(t), z) for t in T] for z, w in ((.49, .15), (.6, .185), (.75, .182), (.95, .178), (1.1, .16))]); grid_faces(m, back, normals(back) * (1 if normals(back)[2, n // 2] @ O.X < 0 else -1), P, np.zeros((5, n + 1, 2)), tint=(.88, .885, .9))
    rim = [out[i, 5] for i in range(len(W) - 1, mid - 1, -1)] + [out[mid - 1, i] for i in range(5, n - 4)] + [out[i, n - 5] for i in range(mid, len(W))]; tube(m, rim, .011, P, 6, .02, 1); pillow(m, (.12, .3), (-.15, .15), (1.09, 1.14), P, .02, 2)
    lathe(m, (.12, 0, .4925), [(.03, 0), (.03, .003), (0, .004)], "steel_chrome", 12); bbox(m, O, (.285, .3), (-.055, .055), (1.24, 1.36), "steel_kick", r=.004); m.side(O, (-.014, .014), (1.285, 1.315), .2846, "plastic_dark", -1)


def p_sink(m):
    """세면대 한 칸(폭 0.7m): 인조석 상판에 묻은 타원 대야, 굽은 수전, 배수관, 물비누, 테 없는 거울, 손 말리는 휴지함은 벽의 것이 맡는다."""
    W = dict(mat="laminate_white", tint=(.82, .82, .82)); a, b, cx = .15, .21, .245; n = 24; A = np.linspace(0, 2 * math.pi, n + 1)
    for i in range(n):      # 대야 자리를 비운 상판
        p = [(cx + math.cos(t) * a, math.sin(t) * b) for t in A[i:i + 2]]; q = []
        for t in A[i:i + 2]: c, s = math.cos(t), math.sin(t); k = min((.255 if c > 0 else .265) / max(abs(c), 1e-6), .35 / max(abs(s), 1e-6)); q.append((cx + c * k, s * k))
        m.quad([O.p(*p[0], .84), O.p(*p[1], .84), O.p(*q[1], .84), O.p(*q[0], .84)], "laminate_white", Z, tint=(.82, .82, .82))
    m.box(O, (-.02, .5), (-.35, .35), (.7, .84), faces="xyYz", **W); oval(m, (cx, 0, .84), [(0, 0, a, b), (-.004, 0, a * .985, b * .985), (-.05, 0, a * .9, b * .92), (-.1, 0, a * .65, b * .7), (-.125, 0, a * .2, b * .2), (-.126, 0, .003, .003)], P, inside=True); lathe(m, (cx, 0, .7155), [(.022, 0), (.022, .003), (0, .003)], "steel_chrome", 12)
    tube(m, [O.p(.45, 0, .84), O.p(.45, 0, 1.0), O.p(.34, 0, 1.03), O.p(.31, 0, .97)], .012, "steel_chrome", 10, .05, 4); lathe(m, (.45, 0, .84), [(.026, 0), (.026, .008), (.014, .012)], "steel_chrome", 14); tube(m, [O.p(.45, 0, 1.0), O.p(.47, -.05, 1.03)], .007, "steel_chrome", 8)
    lathe(m, (.42, .27, .84), [(.03, 0), (.03, .1), (.012, .125), (.012, .145), (0, .146)], "plastic_white", 12, tint=(.75, .85, .8)); tube(m, [O.p(.42, .27, .98), O.p(.42, .27, 1.01), O.p(.37, .27, 1.0)], .005, "steel_chrome", 6, .01)
    m.side(O, (-.34, .34), (1.06, 1.95), .515, "mirror", -1); m.side(O, (-.345, .345), (1.055, 1.955), .517, "alu_silver", -1); tube(m, [O.p(cx, 0, .7), O.p(cx, 0, .52), O.p(.5, 0, .5)], .018, "steel_chrome", 8, .05)


def p_washer(m):
    """드럼 세탁기 0.6 x 0.6 x 0.85: 둥근 문과 유리, 조작 손잡이, 표시창, 세제함."""
    pillow(m, (-.3, .3), (-.298, .298), (.02, .85), "plastic_white", .014, 1); W = Frame(O.p(-.3, 0, .42), (1, 0))
    prof = [(.215, 0), (.215, .012), (.2, .03), (.165, .034), (.155, .02), (.15, .0)]; n = 28; A = np.linspace(0, 2 * math.pi, n + 1); Q = np.array([[O.p(-.3 - d, math.cos(a) * r, .42 + math.sin(a) * r) for a in A] for r, d in prof]); N = normals(Q); N = N if N[2, 0] @ O.X < 0 else -N; grid_faces(m, Q, N, "steel_kick", np.zeros((len(prof), n + 1, 2)))
    B = np.array([[O.p(-.3 - d, math.cos(a) * r, .42 + math.sin(a) * r) for a in A] for r, d in ((.152, .012), (.1, .03), (.05, .037), (.001, .038))]); N = normals(B); N = N if N[1, 0] @ O.X < 0 else -N; grid_faces(m, B, N, "screen_off", np.zeros((4, n + 1, 2)))
    m.side(O, (-.285, .285), (.72, .835), -.3006, "plastic_white", -1, tint=(.8, .81, .82)); bbox(m, O, (-.304, -.3), (-.275, -.1), (.735, .82), "plastic_white", r=.002); m.side(O, (.08, .25), (.755, .805), -.301, "screen_off", -1); m.side(O, (.1, .15), (.768, .792), -.3014, "led", -1, tint=(.3, .8, 1.), group="emit", glow=.3); bbox(m, O, (-.318, -.3), (-.02, .03), (.755, .805), "steel_kick", r=.012); m.box(O, (-.27, .27), (-.27, .27), (0, .03), "plastic_dark", faces="xXyY")


def p_partition(m):
    """화장실 칸 하나의 앞(폭 0.9m, 원점은 칸 앞의 가운데 바닥). -x가 밖이다: 문짝, 문설주, 위의 가로대, 받침, 걸쇠. 색은 인스턴스가 준다. 옆 칸막이는 partition_side."""
    f = "plastic_seat"
    for y in (-.45, .33): panel(m, (-.012, .012), (y, y + .12), (.12, 1.95), f)
    panel(m, (-.01, .01), (-.325, .325), (.14, 1.93), f, faces="xXyYzZ", tint=(.94, .94, .94)); bbox(m, O, (-.02, .02), (-.45, .45), (1.95, 1.985), "alu_silver", r=.004)
    for y in (-.39, .39): lathe(m, (0, y, 0), [(.026, 0), (.026, .008), (.012, .012), (.012, .12)], "steel_chrome", 10)
    for s in (-1, 1): bbox(m, O, (.01, .022) if s > 0 else (-.022, -.01), (.25, .3), (.98, 1.05), "steel_kick", r=.004); lathe_h(m, s * .022, .275, 1.015, .014, .012 * s)
    for z in (.4, 1.7): bbox(m, O, (-.016, .016), (-.335, -.32), (z, z + .08), "steel_chrome", r=.003)
    m.side(O, (.265, .285), (.99, .997), -.0226, "paint_color", -1, tint=(.05, .4, .14))


def lathe_h(m, x, y, z, r, d, mat="steel_chrome", n=12):
    """x축으로 누운 짧은 원판(손잡이, 단추). d = 튀어나온 길이(부호가 방향)."""
    A = np.linspace(0, 2 * math.pi, n + 1); p = lambda a, q, e: O.p(x + e, y + math.cos(a) * q, z + math.sin(a) * q); nr = lambda a: O.Y * math.cos(a) + Z * math.sin(a); s = math.copysign(1, d)
    for a, b in zip(A[:-1], A[1:]): m.quad([p(a, r, 0), p(b, r, 0), p(b, r, d), p(a, r, d)], mat, nr((a + b) / 2), normals=[nr(a), nr(b), nr(b), nr(a)])
    for a, c, b in zip(A[:-1:2], A[1::2], A[2::2]): m.quad([O.p(x + d, y, z), p(a, r, d), p(c, r, d), p(b, r, d)], mat, O.X * s)


def p_partition_side(m):
    """칸 사이의 판(깊이 1.5m, 원점은 앞쪽 바닥이고 +x로 뻗는다)과 휴지 걸이."""
    panel(m, (.0, 1.48), (-.011, .011), (.12, 1.95), "plastic_seat", tint=(.96, .96, .96)); bbox(m, O, (.0, 1.48), (-.016, .016), (1.95, 1.975), "alu_silver", r=.003)
    for s in (-1, 1): y = s * .012; bbox(m, O, (.66, .8), tuple(sorted((y, y + s * .02))), (.72, .86), "steel_kick", r=.006); F = Frame(O.p(.73, y + s * .06, .74), (1, 0)); pillow(m, (-.05, .05), (-.045, .045), (0, .1), "paint_color", .04, 2, F=F, tint=(.84, .84, .82))
