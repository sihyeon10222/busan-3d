"""벽과 천장의 설비, 방 종류마다의 큰 물건. 벽에 거는 것은 x = 0이 벽면이고 -x가 앞, 천장에 다는 것은 z = 0이 천장이다.
스스로 빛나는 면(e 묶음)은 방의 스위치와 상관없이 켜져 있다(비상구 표지, 표시등). 방의 등은 여기 두지 않고 방의 형상에 넣는다(interior.lights)."""
import math

import numpy as np
from mesh import Frame, Mesh, Z
from parts import bbox
from prints import cell
from sanitary import lathe_h
from shapes import O, grid_faces, lathe, normals, panel, pillow, printed, slabtop, tube

EMIT = dict(group="emit")


def at(m, proto, x=0., y=0., z=0.):
    """다른 원형을 (x, y, z)만큼 옮겨 m에 얹는다."""
    q = Mesh(); proto(q); d = O.X * x + O.Y * y + Z * z
    for f in ("P", "N", "UV", "mat", "tint", "group", "lm", "wear", "room", "glow", "sheet"): getattr(m, f).extend([p + d for p in q.P] if f == "P" else getattr(q, f))


def p_socket(m):
    """두 구 콘센트: 둥근 자리 둘과 핀 구멍."""
    bbox(m, O, (-.009, 0), (-.06, .06), (-.036, .036), "plastic_white", r=.003)
    for y in (-.028, .028): lathe_h(m, -.0088, y, 0, .019, -.0006, "plastic_white", 14); lathe_h(m, -.0092, y, 0, .0165, -.0004, "steel_frame", 14); [m.side(O, (y + d - .003, y + d + .003), (-.003, .003), -.0101, "plastic_dark", -1) for d in (-.0095, .0095)]


def p_switch(m):
    """세 구 스위치."""
    bbox(m, O, (-.008, 0), (-.06, .06), (-.06, .06), "plastic_white", r=.004)
    for i in range(3): y = -.036 + i * .036; bbox(m, O, (-.0125, -.008), (y - .0165, y + .0165), (-.042, .042), "plastic_white", r=.002, tint=(.95, .95, .95)); m.side(O, (y - .002, y + .002), (.03, .036), -.0128, "paint_color", -1, tint=(.6, .15, .1) if i else (.1, .5, .2))


def p_thermostat(m):
    bbox(m, O, (-.02, 0), (-.045, .045), (-.06, .06), "plastic_white", r=.006); m.side(O, (-.034, .034), (-.005, .045), -.0203, "screen_off", -1); m.side(O, (-.02, .012), (.01, .032), -.0206, "led", -1, tint=(.5, .9, 1.), glow=.25, **EMIT); [bbox(m, O, (-.023, -.02), (y - .009, y + .009), (-.042, -.025), "plastic_white", r=.003, tint=(.8, .8, .8)) for y in (-.022, 0, .022)]


def p_alarm(m):
    """소화전 위의 발신기: 붉은 누름 단추와 표시등, 경종."""
    bbox(m, O, (-.03, 0), (-.16, .16), (-.09, .09), "steel_white", r=.006, tint=(.62, .05, .04)); lathe_h(m, -.03, -.08, 0, .05, -.006, "steel_white", 18); lathe_h(m, -.036, -.08, 0, .026, -.004, "paint_color", 14); lathe_h(m, -.03, .06, 0, .06, -.02, "steel_white", 18); bbox(m, O, (-.055, -.03), (-.02, .0), (.045, .07), "led", r=.006, tint=(1., .05, .03), glow=.7, **EMIT)


def p_hydrant(m):
    """옥내 소화전함 0.72 x 1.2(바닥에서 0.1m): 붉은 테의 철판 문, 손잡이, 글자 대신 흰 띠. 위에 발신기가 붙는다."""
    r = dict(tint=(.66, .06, .045)); bbox(m, O, (-.09, 0), (-.36, .36), (.1, 1.3), "steel_white", r=.004, tint=(.85, .85, .84)); bbox(m, O, (-.1, -.088), (-.345, .345), (.115, 1.285), "steel_white", r=.004, **r); m.side(O, (-.3, .3), (.62, .8), -.1006, "steel_white", -1); [m.side(O, (-.2 + i * .1, -.15 + i * .1), (.67, .75), -.101, "steel_white", -1, **r) for i in range(4)]; bbox(m, O, (-.115, -.1), (.27, .3), (.5, .62), "steel_chrome", r=.004)
    at(m, p_alarm, z=1.45)


def p_exit_sign(m):
    """피난구 유도등(폭 0.42m): 초록 판과 뛰는 사람, 문. 늘 켜져 있다. z = 0이 위끝이고 천장에서 매단다."""
    bbox(m, O, (-.02, .02), (-.215, .215), (-.24, -.06), "plastic_white", r=.005); [m.cyl(O, (0, y), (-.06, 0), .006, "steel_chrome", n=6) for y in (-.14, .14)]
    for s in (-1, 1):
        x = s * .0206; S = lambda q, y0, y1, z0, z1, c, g: m.side(O, tuple(sorted((s * y0, s * y1))), (z0, z1), x + s * q, "led", s, tint=c, glow=g, **EMIT); S(0, -.205, .205, -.23, -.07, (.0, .5, .12), .5); w = (.9, 1., .92)
        S(.0004, .05, .17, -.225, -.085, w, .8); S(.0008, .062, .158, -.225, -.097, (.0, .42, .1), .4)
        man = [((-.03, -.112), (-.03, -.112), .013), ((-.045, -.13), (-.06, -.168), .02), ((-.06, -.168), (-.03, -.19), .012), ((-.03, -.19), (-.035, -.218), .011), ((-.06, -.168), (-.092, -.186), .012), ((-.092, -.186), (-.118, -.18), .011), ((-.045, -.135), (-.012, -.15), .01), ((-.047, -.135), (-.082, -.142), .01), ((-.082, -.142), (-.09, -.16), .009)]
        for a, b, r in man:
            a, b = np.array(a), np.array(b); d = b - a; L = np.hypot(*d); d = d / L if L > 1e-6 else np.array([1., 0]); n = np.array([-d[1], d[0]]) * r / 1.4; a, b = a - d * r * .5, b + d * r * .5; q = [a - n, b - n, b + n, a + n]; m.quad([O.p(x + s * .0009, s * u, v) for u, v in q], "led", O.X * s, tint=w, glow=.8, **EMIT)


def p_emergency_light(m):
    bbox(m, O, (-.06, 0), (-.13, .13), (-.06, .06), "plastic_white", r=.01); [lathe_h(m, -.06, y, .01, .032, -.02, "steel_kick", 14) for y in (-.07, .07)]; m.side(O, (-.006, .006), (-.045, -.035), -.0605, "led", -1, tint=(.2, 1., .3), glow=.4, **EMIT)


def p_smoke(m): lathe(m, (0, 0, -.045), [(.0, 0), (.026, .0), (.03, .012), (.046, .02), (.052, .033), (.055, .045)], "plastic_white", 16)


def p_sprinkler(m): lathe(m, (0, 0, -.006), [(.0, 0), (.03, .0), (.034, .006)], "steel_chrome", 12); lathe(m, (0, 0, -.045), [(0, 0), (.014, 0), (.014, .003), (.005, .004), (.005, .04)], "steel_chrome", 8)


def p_speaker(m):
    lathe(m, (0, 0, -.008), [(.0, 0), (.085, .0), (.095, .008)], "plastic_white", 20)
    for r in (.02, .038, .056, .072): lathe(m, (0, 0, -.0085), [(r, 0), (r + .008, 0)], "steel_frame", 14)


def p_hatch(m):
    """천장 점검구 0.45m."""
    for a, b, c, d in ((-.225, .225, -.225, -.21), (-.225, .225, .21, .225), (-.225, -.21, -.21, .21), (.21, .225, -.21, .21)): m.box(O, (a, b), (c, d), (-.006, 0), "alu_silver", faces="xXyYz")
    m.flat(O, (-.208, .208), (-.208, .208), -.003, "plastic_white", -1); lathe(m, (.15, 0, -.007), [(0, 0), (.012, 0), (.012, .004)], "steel_kick", 8)


def p_cassette(m):
    """천장형 4방향 냉난방기 0.95m: 둥근 귀의 판, 안으로 기운 바람 날개 넷, 흡입 그릴, 표시등."""
    pillow(m, (-.475, .475), (-.475, .475), (-.035, .02), "plastic_white", .02, 2)
    for i in range(4):
        a = i * math.pi / 2; F = Frame((0, 0, 0), (math.cos(a), math.sin(a))); m.quad([F.p(.33, -.31, -.036), F.p(.33, .31, -.036), F.p(.415, .31, -.036), F.p(.415, -.31, -.036)], "plastic_dark", -Z); m.quad([F.p(.328, -.3, -.037), F.p(.328, .3, -.037), F.p(.398, .3, -.05), F.p(.398, -.3, -.05)], "plastic_white", -Z + F.X * -.2)
    m.flat(O, (-.27, .27), (-.27, .27), -.0365, "grille", -1); [m.box(O, (x - .004, x + .004), (-.268, .268), (-.044, -.036), "plastic_white", faces="xXz") for x in np.linspace(-.255, .255, 18)]; [m.box(O, (-.268, .268), (y - .006, y + .006), (-.0445, -.036), "plastic_white", faces="yYz") for y in (-.268, -.09, .09, .268)]; m.flat(O, (.43, .436), (.3, .306), -.0362, "led", -1, tint=(.2, 1., .3), glow=.3, **EMIT)


def p_ac_stand(m):
    """스탠드형 냉난방기 0.55 x 0.35 x 1.85: 세로 바람 날개, 표시창, 아래의 흡입 살."""
    pillow(m, (-.35, 0), (-.275, .275), (.03, 1.85), "plastic_white", .03, 2); m.box(O, (-.32, -.02), (-.25, .25), (0, .04), "plastic_dark", faces="xXyY"); m.side(O, (-.2, .2), (1.2, 1.7), -.3505, "plastic_dark", -1)
    for i in range(9): y = -.18 + i * .045; m.quad([O.p(-.352, y - .014, 1.21), O.p(-.352, y - .014, 1.69), O.p(-.362, y + .012, 1.69), O.p(-.362, y + .012, 1.21)], "plastic_white", -O.X, tint=(.9, .9, .9))
    m.side(O, (-.09, .09), (1.03, 1.12), -.3506, "screen_off", -1); m.side(O, (-.04, .03), (1.055, 1.095), -.351, "led", -1, tint=(.6, .9, 1.), glow=.4, **EMIT); [m.side(O, (-.21, .21), (.18 + i * .03, .192 + i * .03), -.3505, "plastic_dark", -1) for i in range(18)]


def p_towel(m):
    """종이 수건 함과 그 밑의 휴지통."""
    pillow(m, (-.13, 0), (-.14, .14), (1.05, 1.42), "steel_kick", .012, 1); m.side(O, (-.1, .1), (1.055, 1.08), -.1305, "plastic_dark", -1); m.quad([O.p(-.13, -.09, 1.06), O.p(-.13, .09, 1.06), O.p(-.145, .085, .97), O.p(-.145, -.085, .97)], "paint_color", -O.X, tint=(.85, .85, .83)); pillow(m, (-.24, -.01), (-.16, .16), (0, .6), "steel_kick", .015, 1); m.side(O, (-.1, .1), (.46, .55), -.2405, "plastic_dark", -1)


def p_dryer(m): pillow(m, (-.16, 0), (-.14, .14), (1.0, 1.3), "plastic_white", .05, 3); m.flat(O, (-.12, -.05), (-.06, .06), .9995, "plastic_dark", -1); m.side(O, (-.02, .02), (1.2, 1.21), -.1605, "led", -1, tint=(.2, .5, 1.), glow=.4, **EMIT)


def p_hooks(m):
    """옷걸이 판(폭 1m)과 걸린 겉옷 한 벌."""
    bbox(m, O, (-.02, 0), (-.5, .5), (1.62, 1.7), "laminate_walnut", r=.004)
    for i in range(6): y = -.42 + i * .168; tube(m, [O.p(-.02, y, 1.66), O.p(-.07, y, 1.64), O.p(-.085, y, 1.68)], .006, "steel_chrome", 6, .02)
    coat(m, .0, .0, 1.62, (.06, .07, .09)); coat(m, .0, -.32, 1.62, (.32, .28, .2), .8)


def coat(m, x, y, z, tint, k=1.):
    """고리에 걸려 늘어진 겉옷."""
    n = 13; T = np.linspace(0, 1, 9); Q = np.zeros((9, n, 3))
    for i, t in enumerate(T):
        w = (.07 + .16 * min(1, t * 3) + .05 * t) * k; d = .05 + .07 * min(1, t * 2.4)
        for j, a in enumerate(np.linspace(0, math.pi, n)): f = 1 + .1 * math.sin(a * 7 + t * 2) * t; Q[i, j] = O.p(x - .015 - d * math.sin(a) * f, y - w * math.cos(a) * (1 + .04 * math.sin(t * 9)), z - .92 * k * t)
    N = normals(Q); N = N if N[4, n // 2] @ O.X < 0 else -N; grid_faces(m, Q, N, "fabric", np.dstack(np.meshgrid(np.linspace(0, .6, n), T * .9)), tint=tint)


def p_curtain(m):
    """양옆으로 묶지 않은 커튼 한 폭(폭 0.5m, 길이 2.4m). z = 0이 위끝. 색은 인스턴스가 준다."""
    n = 41; Y = np.linspace(-.25, .25, n); T = np.linspace(0, 1, 5); Q = np.array([[O.p(-.07 - .03 * math.sin(y * 88 + .5 * math.sin(t * 3 + y * 20)) * (.75 + .3 * t) - .006 * math.sin(y * 31), y * (1 + .05 * t), -2.4 * t) for y in Y] for t in T]); N = normals(Q); N = N if (N @ O.X).sum() < 0 else -N; uv = np.dstack(np.meshgrid(Y * 2, -T * 2.4)); grid_faces(m, Q, N, "fabric", uv); grid_faces(m, Q + O.X * .002, -N, "fabric", uv)


def p_fume_hood(m):
    """흄후드 1.5 x 0.85 x 2.35: 아래 수납장, 검은 상판, 반쯤 올린 유리 문, 조작판. 벽은 +x."""
    W = dict(mat="steel_white", tint=(.88, .89, .88)); m.box(O, (-.4, .42), (-.75, .75), (.08, .86), faces="xXyY", **W); m.box(O, (-.34, .4), (-.72, .72), (0, .08), "steel_kick", faces="xyY"); slabtop(m, (-.43, .42), (-.75, .75), (.86, .9), "plastic_dark", (.035, .035, .038)); [bbox(m, O, (-.415, -.4), (y0, y0 + .73), (.1, .85), "steel_white", r=.003) for y0 in (-.735, .005)]; [bbox(m, O, (-.43, -.415), (y - .006, y + .006), (.55, .7), "steel_kick", r=.003) for y in (-.05, .05)]
    for y in (-.75, .69): m.box(O, (-.4, .42), (y, y + .06), (.9, 2.3), **W)
    m.box(O, (-.4, .42), (-.69, .69), (1.95, 2.35), **W); m.side(O, (-.69, .69), (.9, 1.95), .3, "steel_white", -1, tint=(.7, .72, .72)); m.side(O, (-.66, .66), (1.3, 1.95), -.36, "glass", -1, group="glass", tint=(.7, .8, .8)); bbox(m, O, (-.385, -.345), (-.68, .68), (1.27, 1.31), "alu_silver", r=.004); m.side(O, (.3, .6), (2.02, 2.2), -.4006, "steel_white", -1, tint=(.4, .42, .45)); printed(m, -.401, (.33, .57), (2.04, 2.18), cell("meter1"))
    from desks import bottle
    for i, (y, h) in enumerate(((-.5, .22), (-.38, .16), (.3, .25), (.45, .18))): bottle(m, .12, y, .9, .042, h, [(.2, .09, .02), (.7, .72, .7)][i % 2])


def p_cylinders(m):
    """사슬로 묶은 가스통 둘."""
    for y, c in ((-.14, (.45, .47, .48)), (.14, (.08, .2, .12))): lathe(m, (-.16, y, 0), [(.0, 0), (.112, 0), (.115, .01), (.115, 1.18), (.095, 1.28), (.045, 1.36), (.03, 1.38), (.03, 1.44)], "steel_white", 20, tint=c); lathe(m, (-.16, y, 1.44), [(.02, 0), (.02, .05), (.034, .055), (.034, .085), (0, .09)], "steel_kick", 10); lathe_h(m, -.2, y, 1.47, .028, -.03, "steel_white")
    bbox(m, O, (-.03, 0), (-.32, .32), (.95, 1.0), "steel_gray", r=.004); tube(m, [O.p(-.02, -.3, .97), O.p(-.285, -.2, .96), O.p(-.285, .2, .96), O.p(-.02, .3, .97)], .006, "steel_chrome", 6, .08, 3, False)


def p_counter(m):
    """배식대 한 칸 1.5 x 0.8: 스테인리스 몸통, 식판 레일 셋, 음식 담긴 우묵한 통 셋, 유리 가림과 위의 등. 손님은 -x 쪽에 선다."""
    k = "steel_kick"; m.box(O, (-.32, .4), (-.75, .75), (.08, .86), k, faces="xXyY"); m.box(O, (-.28, .36), (-.75, .75), (0, .08), "plastic_dark", faces="xXyY"); [m.box(O, (x0, x1), y, (.86, .9), k) for x0, x1, y in ((-.36, -.2, (-.75, .75)), (.24, .42, (-.75, .75)), (-.2, .24, (-.75, -.7)), (-.2, .24, (-.24, -.22)), (-.2, .24, (.22, .24)), (-.2, .24, (.7, .75)))]
    for j, c in enumerate(((.42, .16, .04), (.5, .42, .16), (.16, .3, .06))):
        y0 = -.7 + j * .46 + (.02 if j else 0); y1 = y0 + .44; m.flat(O, (-.2, .24), (y0, y1), .835, "paint_color", 1, tint=c); [m.box(O, x, y, (.8, .9), k) for x, y in (((-.2, -.196), (y0, y1)), ((.236, .24), (y0, y1)))]; r = np.random.default_rng(j)
        for _ in range(26): a, b, s = r.uniform(-.17, .2), r.uniform(y0 + .03, y1 - .03), r.uniform(.018, .035); pillow(m, (a - s, a + s), (b - s, b + s), (.82, .835 + s * .9), "paint_color", s * .8, 1, tint=tuple(np.clip(np.array(c) * r.uniform(.7, 1.6), 0, 1)))
        tube(m, [O.p(.16, y0 + .1, .85), O.p(.34, y0 + .06, 1.0)], .006, "steel_chrome", 6)
    for i in range(3): tube(m, [O.p(-.42 - i * .09, -.75, .84), O.p(-.42 - i * .09, .75, .84)], .012, "steel_chrome", 8, cap=False)
    for y in (-.7, .7): m.box(O, (-.62, -.32), (y - .01, y + .01), (.78, .83), k); tube(m, [O.p(.02, y, .9), O.p(.02, y, 1.36), O.p(-.14, y, 1.42)], .012, "steel_chrome", 8, .05); tube(m, [O.p(.02, y, 1.3), O.p(.02, y, 1.62)], .012, "steel_chrome", 8)
    m.quad([O.p(-.24, -.74, 1.18), O.p(-.24, .74, 1.18), O.p(-.06, .74, 1.42), O.p(-.06, -.74, 1.42)], "glass", -O.X + Z, group="glass", tint=(.85, .92, .92)); m.box(O, (-.1, .14), (-.75, .75), (1.6, 1.66), k); m.flat(O, (-.04, .08), (-.68, .68), 1.599, "led", -1, tint=(1., .86, .66), glow=.9, **EMIT)


def p_menu_board(m): bbox(m, O, (-.04, 0), (-.76, .76), (-.33, .33), "plastic_dark", r=.006); printed(m, -.0405, (-.74, .74), (-.31, .31), cell("menu"), (-1, 0, 0), "print_screen")


def p_tray_cart(m):
    """식판을 쌓은 수레."""
    for x in (-.22, .22):
        for y in (-.32, .32): tube(m, [O.p(x, y, .06), O.p(x, y, .9)], .012, "steel_chrome", 8); lathe(m, (x, y, 0), [(.012, 0), (.03, .012), (.03, .045), (.012, .06)], "rubber_base", 8)
    for z in (.2, .72): m.box(O, (-.24, .24), (-.34, .34), (z, z + .02), "steel_kick")
    for y, n in ((-.17, 14), (.17, 9)):
        for i in range(n): z = .74 + i * .018; bbox(m, O, (-.19, .19), (y - .14, y + .14), (z, z + .012), "steel_kick", r=.004)


def p_scoreboard(m):
    """체육관 전광판 2.4 x 1.2: 검은 판과 켜진 숫자(붉은 점수, 초록 시간)."""
    bbox(m, O, (-.1, 0), (-1.2, 1.2), (-.6, .6), "plastic_dark", r=.012); S = {"0": "abcdef", "1": "bc", "2": "abged", "3": "abgcd", "4": "fgbc", "5": "afgcd", "6": "afgedc", "7": "abc", "8": "abcdefg", "9": "abcdfg"}
    def digit(ch, y, z, h, c):
        w, t = h * .5, h * .11; seg = dict(a=((y - w / 2, y + w / 2), (z + h / 2 - t, z + h / 2)), g=((y - w / 2, y + w / 2), (z - t / 2, z + t / 2)), d=((y - w / 2, y + w / 2), (z - h / 2, z - h / 2 + t)), f=((y - w / 2 - t * .1, y - w / 2 + t), (z + t * .6, z + h / 2 - t * .1)), b=((y + w / 2 - t, y + w / 2 + t * .1), (z + t * .6, z + h / 2 - t * .1)), e=((y - w / 2 - t * .1, y - w / 2 + t), (z - h / 2 + t * .1, z - t * .6)), c=((y + w / 2 - t, y + w / 2 + t * .1), (z - h / 2 + t * .1, z - t * .6)))
        for s, (a, b) in seg.items(): on = s in S[ch]; m.side(O, a, b, -.1006, "led" if on else "plastic_dark", -1, **(dict(tint=c, glow=.9, **EMIT) if on else dict(tint=(1, 1, 1))))
    for t, y, z, h, c in (("42", -.72, -.12, .5, (1., .1, .04)), ("38", .72, -.12, .5, (1., .1, .04)), ("07", -.17, .33, .28, (.2, 1., .3)), ("15", .17, .33, .28, (.2, 1., .3))): [digit(ch, y + (i - .5) * h * .68, z, h, c) for i, ch in enumerate(t)]
    for z in (.29, .37): m.side(O, (-.012, .012), (z - .012, z + .012), -.1006, "led", -1, tint=(.2, 1., .3), glow=.9, **EMIT)


def p_ball_cart(m):
    """농구공을 담은 철망 수레 0.9 x 0.6."""
    for x in (-.28, .28):
        for y in (-.43, .43): tube(m, [O.p(x, y, .06), O.p(x, y, .85)], .012, "steel_gray", 6); lathe(m, (x, y, 0), [(.012, 0), (.03, .012), (.03, .045), (.012, .06)], "rubber_base", 8)
    for z in (.25, .55, .85): tube(m, [O.p(-.28, -.43, z), O.p(.28, -.43, z), O.p(.28, .43, z), O.p(-.28, .43, z), O.p(-.28, -.43, z)], .008, "steel_gray", 5, .01, 1, False)
    m.box(O, (-.28, .28), (-.43, .43), (.24, .25), "steel_gray"); s = [(-.13, -.28, .37), (.13, -.27, .37), (-.13, -.02, .37), (.13, 0, .37), (-.12, .26, .37), (.14, .27, .37), (0, -.15, .58), (.02, .13, .57), (-.1, .0, .78)]
    for i, (x, y, z) in enumerate(s): a = np.linspace(-math.pi / 2, math.pi / 2, 9); lathe(m, (x, y, z), [(max(.12 * math.cos(t), 1e-4), .12 * math.sin(t)) for t in a], "paint_color", 14, tint=(.5, .17, .04) if i % 3 else (.55, .42, .1)); lathe(m, (x, y, z - .003), [(.1206, 0), (.1206, .006)], "rubber_base", 14)


def p_plant(m):
    """바닥에 둔 큰 화분(높이 1.5m쯤)."""
    r = np.random.default_rng(4); from shelving import tuft
    lathe(m, (0, 0, 0), [(.0, 0), (.13, 0), (.175, .34), (.185, .36), (.17, .36), (.165, .32), (0, .32)], "porcelain", 20); m.flat(O, (-.1, .1), (-.1, .1), .322, "paint_color", 1, tint=(.05, .035, .022))
    for i in range(4): a = i * 1.7; tip = (math.cos(a) * .12, math.sin(a) * .12, .75 + i * .16); tube(m, [O.p(math.cos(a) * .03, math.sin(a) * .03, .32), O.p(tip[0] * .5, tip[1] * .5, .55), O.p(*tip)], .011, "paint_color", 6, .1, 2, tint=(.16, .12, .07)); tuft(m, tip, .42, r, 15, .036)


def p_plant_small(m):
    r = np.random.default_rng(8); from shelving import tuft
    lathe(m, (0, 0, 0), [(.0, 0), (.045, 0), (.06, .1), (.055, .1), (.05, .085), (0, .085)], "porcelain", 14); tuft(m, (0, 0, .085), .17, r, 16, .014)


def p_bins(m):
    """분리수거함 셋(폭 1.2m)."""
    for i, c in enumerate(((.05, .2, .42), (.5, .36, .04), (.08, .3, .14))): y = -.4 + i * .4; pillow(m, (-.36, -.02), (y - .19, y + .19), (.03, .92), "plastic_seat", .02, 1, tint=(.5, .51, .52)); pillow(m, (-.37, -.01), (y - .195, y + .195), (.78, .95), "plastic_seat", .025, 2, tint=c); lathe_h(m, -.3705, y, .865, .062, -.001, "plastic_dark", 18); m.side(O, (y - .1, y + .1), (.55, .68), -.3606, "paint_color", -1, tint=(.82, .82, .8)); m.side(O, (y - .1, y + .1), (.655, .68), -.361, "paint_color", -1, tint=c)


def p_bin(m):
    lathe(m, (0, 0, 0), [(.0, 0), (.1, 0), (.105, .01), (.135, .29), (.139, .3), (.13, .3), (.1, .02), (0, .02)], "plastic_seat", 16, tint=(.32, .34, .36)); r = np.random.default_rng(3); [pillow(m, (x - .03, x + .03), (y - .03, y + .03), (.1, .17), "paint_color", .022, 1, tint=(.8, .8, .77)) for x, y in ((-.03, .02), (.05, -.03), (.01, .06))]


def p_umbrella_stand(m):
    """우산꽂이와 우산 넷."""
    for z in (.02, .46): tube(m, [O.p(-.13, -.25, z), O.p(.13, -.25, z), O.p(.13, .25, z), O.p(-.13, .25, z), O.p(-.13, -.25, z)], .009, "steel_chrome", 6, .02, 2, False)
    [tube(m, [O.p(x, y, 0), O.p(x, y, .46)], .009, "steel_chrome", 6) for x in (-.13, .13) for y in (-.25, .25)]; m.box(O, (-.13, .13), (-.25, .25), (.012, .02), "steel_kick")
    for x, y, a, c in ((-.05, -.16, .08, (.03, .035, .05)), (.05, -.05, -.06, (.05, .12, .28)), (-.04, .08, .05, (.3, .05, .05)), (.05, .18, -.09, (.5, .52, .5))): t = np.array([a, a * .6, 1.]); lathe_line(m, O.p(x, y, .05), O.p(x + t[0] * .62, y + t[1] * .62, .67), [(.006, 0), (.022, .1), (.034, .55), (.022, .82), (.012, .84)], "fabric", c); q = O.p(x + t[0] * .56, y + t[1] * .56, .6); tube(m, [q, q + Z * .16 + O.X * t[0] * .16, q + Z * .2 + O.Y * .025, q + Z * .15 + O.Y * .05], .009, "plastic_dark", 6, .03, 3)


def lathe_line(m, a, b, prof, mat, tint, n=9):
    """두 점을 잇는 축을 따라 돌린 것(접은 우산). prof의 둘째 값은 0~1의 자리."""
    a, b = np.asarray(a, float), np.asarray(b, float); t = (b - a) / np.linalg.norm(b - a); s = np.cross(t, O.X); s /= np.linalg.norm(s); u = np.cross(t, s); A = np.linspace(0, 2 * math.pi, n + 1); Q = np.array([[a + (b - a) * k + (s * math.cos(q) + u * math.sin(q)) * r * (1 + .12 * math.cos(q * 4)) for q in A] for r, k in prof]); N = normals(Q); N = N if ((Q[1] - (a + (b - a) * prof[1][1])) * N[1]).sum() > 0 else -N; grid_faces(m, Q, N, mat, np.dstack(np.meshgrid(A * .03, [p[1] for p in prof])), tint=tint)
