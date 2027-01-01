"""책상과 탁자, 실험대의 원형. 사람은 +x 쪽에 앉아 -x를 본다. 상판은 무늬목 한 장에 모서리 띠를 두른다(마루 무늬를 입히지 않는다)."""
import math

import numpy as np
from mesh import Frame, Z
from parts import bbox
from prints import cell
from seating import glide
from shapes import O, lathe, panel, pillow, printed, slabtop, tube

DARK_EDGE = (.075, .06, .045)
PALE_EDGE = (.42, .33, .22)


def p_desk2(m):
    """두 사람 강의실 책상 1.3 x 0.45: 각진 무릎 다리, 구멍 뚫린 앞가림판, 철망 책받이, 가방 고리."""
    slabtop(m, (-.225, .225), (-.65, .65), (.713, .74), edge=DARK_EDGE); st = "steel_gray"
    for y in (-.585, .585):
        bbox(m, O, (-.21, .2), (y - .016, y + .016), (.02, .045), st, r=.005); bbox(m, O, (-.17, -.125), (y - .014, y + .014), (.04, .7), st, r=.005); bbox(m, O, (-.2, .18), (y - .014, y + .014), (.69, .713), st, r=.004); m.beam(O.p(-.14, y, .52), O.p(.1, y, .7), .02, .02, st); [glide(m, x, y, .016) for x in (-.19, .18)]
        tube(m, [O.p(.12, y + math.copysign(.016, y), .66), O.p(.12, y + math.copysign(.05, y), .65), O.p(.12, y + math.copysign(.05, y), .675)], .004, "steel_chrome", 5, .01, 1)
    m.rect(Frame(O.p(-.176, 0, 0), O.Y[:2], -O.X[:2]), (-.57, .57), (.4, .68), 0, "steel_white", 1, tint=(.42, .43, .45)); m.side(O, (-.57, .57), (.4, .68), -.174, "steel_white", 1, tint=(.42, .43, .45))
    for i in range(3): m.side(O, (-.5, .5), (.47 + i * .06, .478 + i * .06), -.1766, "plastic_dark", -1)
    for x in np.linspace(-.12, .12, 6): tube(m, [O.p(x, -.57, .585), O.p(x, .57, .585)], .003, "steel_chrome", 4, cap=False)
    for y in (-.3, 0, .3): tube(m, [O.p(-.17, y, .582), O.p(.13, y, .582), O.p(.145, y, .605)], .003, "steel_chrome", 4, .01, 1)


def far_desk2(m):
    slabtop(m, (-.225, .225), (-.65, .65), (.713, .74), edge=DARK_EDGE); m.side(O, (-.57, .57), (.4, .68), -.176, "steel_white", -1, tint=(.42, .43, .45)); m.side(O, (-.57, .57), (.4, .68), -.175, "steel_white", 1, tint=(.42, .43, .45)); m.flat(O, (-.17, .13), (-.57, .57), .585, "steel_gray", 1)
    for y in (-.585, .585): m.box(O, (-.21, .2), (y - .016, y + .016), (0, .045), "steel_gray"); m.box(O, (-.17, -.125), (y - .014, y + .014), (.045, .713), "steel_gray", faces="xXyY")


def monitor(m, x, y=0., z=.74, w=.54, screen="screen0", yaw=0., on=True):
    """화면이 +x를 보는 모니터(앉은 사람 쪽): 얇은 테, 목, 받침."""
    F = Frame(O.p(x, y, z), (math.cos(yaw), -math.sin(yaw))); h = w * .58; dk = "plastic_dark"; pillow(m, (-.022, 0), (-w / 2, w / 2), (.12, .12 + h), dk, .006, 1, F=F); pillow(m, (-.05, -.02), (-w * .3, w * .3), (.17, .06 + h), dk, .012, 1, F=F); printed(m, .0008, (w / 2 - .008, -w / 2 + .008), (.12 + .022, .12 + h - .008), cell(screen), (1, 0, 0), "print_screen" if on else "screen_off", F=F)
    pillow(m, (-.062, -.04), (-.03, .03), (.01, .26), dk, .006, 1, F=F); lathe(m, (-.04, 0, 0), [(.12, 0), (.12, .006), (.11, .011), (0, .012)], dk, 18, F=F, sx=.75)


def keyboard(m, x, y, z=.74, yaw=0.):
    F = Frame(O.p(x, y, z), (math.cos(yaw), -math.sin(yaw))); bbox(m, F, (-.066, .066), (-.21, .21), (0, .013), "plastic_dark", r=.004); printed(m, (.062, -.062), (.205, -.205), .0134, cell("keyboard"), (0, 0, 1), F=F)


def mouse(m, x, y, z=.74): pillow(m, (x - .052, x + .052), (y - .03, y + .03), (z + .001, z + .034), "plastic_dark", .015, 2, (0, 0, .004)); m.flat(O, (x - .12, x + .12), (y - .1, y + .1), z + .0012, "rubber_base", 1)


def tower(m, x, y, z=0.):
    """책상 밑의 본체. 앞은 +x."""
    bbox(m, O, (x - .19, x + .19), (y - .08, y + .08), (z + .012, z + .38), "plastic_dark", r=.006, tint=(1.3, 1.3, 1.35)); m.side(O, (y - .06, y + .06), (z + .3, z + .33), x + .1906, "plastic_dark", 1); m.side(O, (y - .01, y + .01), (z + .345, z + .355), x + .1907, "steel_chrome", 1)
    for i in range(9): m.side(O, (y - .055, y + .055), (z + .06 + i * .022, z + .068 + i * .022), x + .1905, "rubber_base", 1)


def p_podium(m):
    """전자 교탁 0.9 x 0.62: 앞(학생 쪽, -x)이 둥글게 나온 몸통, 비스듬한 조작판의 모니터, 굽은 마이크, 옆 문."""
    P = [(-.45, -.18), (-.43, -.27), (-.36, -.31), (.4, -.31), (.4, .31), (-.36, .31), (-.43, .27), (-.45, .18)]; body = dict(mat="steel_white", tint=(.62, .63, .64))
    for a, b in zip(P, P[1:] + P[:1]): m.quad([O.p(*a, .06), O.p(*b, .06), O.p(*b, .98), O.p(*a, .98)], body["mat"], O.X * (a[0] + b[0]) + O.Y * (a[1] + b[1]) * 1.4, tint=body["tint"]); q = [(u * .96, v * .94) for u, v in (a, b)]; m.quad([O.p(*q[0], 0), O.p(*q[1], 0), O.p(*q[1], .06), O.p(*q[0], .06)], "steel_kick", O.X * (a[0] + b[0]) + O.Y * (a[1] + b[1]))
    slabtop(m, (-.48, .43), (-.34, .34), (.98, 1.008), "laminate_walnut", (.09, .055, .035)); panel(m, (-.4515, -.449), (-.17, .17), (.14, .9), "laminate_walnut", faces="xyYzZ")
    m.side(O, (-.29, .29), (.1, .92), .4006, "steel_white", 1, tint=(.7, .71, .72)); m.side(O, (-.003, .003), (.1, .92), .4012, "plastic_dark", 1); [bbox(m, O, (.4, .415), (y - .006, y + .006), (.5, .62), "steel_chrome", r=.003) for y in (-.03, .03)]
    F = Frame(O.p(-.05, -.06, 1.008), (1, 0)); up = O.X * -.17 + Z * .27; a, b = F.p(.0, .24, .03), F.p(.0, -.24, .03); n = np.cross(b - a, up); n = n / np.linalg.norm(n) * (1 if n @ O.X > 0 else -1)      # 뒤로 누운 모니터
    u0, u1, v0, v1 = cell("screen0"); m.quad([a, b, b + up, a + up], "print_screen", n, uv=[(u0, v0), (u1, v0), (u1, v1), (u0, v1)]); e = .018; A, B = a - up * .06 + O.Y * e, b - up * .06 - O.Y * e; U = up * 1.12; m.quad([A - n * .002, B - n * .002, B + U - n * .002, A + U - n * .002], "plastic_dark", n); m.quad([A - n * .03, B - n * .03, B + U - n * .03, A + U - n * .03], "plastic_dark", -n)
    for p, q in ((A, A + U), (B, B + U), (A, B), (A + U, B + U)): m.quad([p - n * .002, q - n * .002, q - n * .03, p - n * .03], "plastic_dark", p + q - (A + B + U))
    keyboard(m, .22, -.06, 1.008); mouse(m, .22, .23, 1.008); tube(m, [O.p(-.2, .27, 1.008), O.p(-.2, .27, 1.2), O.p(-.08, .2, 1.36)], .005, "plastic_dark", 6, .1, 5); lathe(m, (-.08, .2, 1.352), [(.008, 0), (.012, .012), (.012, .04), (0, .046)], "foam_dark", 8); lathe(m, (-.2, .27, 1.008), [(.03, 0), (.028, .01), (0, .012)], "plastic_dark", 10)


def desk_frame(m):
    """사무 책상 1.4 x 0.7의 몸: 상판, 옆판, 앞가림판, 서랍장."""
    slabtop(m, (-.35, .35), (-.7, .7), (.712, .74), edge=PALE_EDGE); W = dict(mat="steel_white", tint=(.92, .92, .9))
    for y in (-.69, .672): bbox(m, O, (-.33, .33), (y, y + .018), (.02, .712), r=.002, **W); [glide(m, x, y + .009, .014) for x in (-.29, .29)]
    bbox(m, O, (-.3, -.284), (-.67, .67), (.3, .712), r=.002, **W); bbox(m, O, (-.26, .3), (.27, .67), (.06, .7), r=.004, **W)
    for z0, z1 in ((.07, .33), (.336, .515), (.521, .69)): bbox(m, O, (.299, .318), (.274, .666), (z0, z1), "steel_white", r=.003, tint=(.98, .98, .96)); bbox(m, O, (.317, .327), (.4, .54), (z1 - .03, z1 - .018), "steel_kick", r=.003)
    lathe(m, (.0, -.58, .741), [(.032, 0), (.032, .002), (.02, .002)], "plastic_dark", 12)      # 선 구멍


def p_office_desk(m):
    """사무 책상: 켜진 모니터, 자판, 마우스, 본체, 서류."""
    desk_frame(m); monitor(m, -.14, -.05, screen="screen1", yaw=.08); keyboard(m, .13, -.05); mouse(m, .13, -.34); tower(m, .05, -.56)
    printed(m, (.22, -.08), (.62, .44), .7412, cell("a4_0"), (0, 0, 1)); bbox(m, O, (-.27, .0), (.4, .62), (.74, .765), "paint_color", r=.002, tint=(.72, .73, .74)); bbox(m, O, (-.26, .01), (.41, .61), (.766, .79), "paint_color", r=.002, tint=(.2, .3, .42))


def far_office_desk(m):
    slabtop(m, (-.35, .35), (-.7, .7), (.712, .74), edge=PALE_EDGE); W = dict(mat="steel_white", tint=(.92, .92, .9))
    for y in (-.69, .672): m.box(O, (-.33, .33), (y, y + .018), (0, .712), faces="xXyY", **W)
    m.box(O, (-.3, -.284), (-.67, .67), (.3, .712), faces="xXz", **W); m.box(O, (-.26, .318), (.27, .67), (.06, .7), faces="xXyz", **W); m.box(O, (-.17, -.14), (-.32, .22), (.86, 1.17), "plastic_dark"); printed(m, -.139, (.21, -.31), (.87, 1.16), cell("screen1"), (1, 0, 0), "print_screen"); m.box(O, (-.19, -.17), (-.08, -.02), (.74, .95), "plastic_dark", faces="xXyY"); m.box(O, (.07, .19), (-.26, .16), (.74, .752), "plastic_dark", faces="xXyYZ"); m.box(O, (-.14, .24), (-.64, -.48), (.01, .38), "plastic_dark", faces="xXyYZ")


def p_table_meeting(m):
    """회의 탁자 2.4 x 1.2: 두꺼운 상판, 가운데 배선 덮개, 널빤지 다리."""
    slabtop(m, (-.6, .6), (-1.2, 1.2), (.705, .74), edge=PALE_EDGE); bbox(m, O, (-.06, .06), (-.3, .3), (.739, .744), "alu_silver", r=.002); [m.flat(O, (-.045, .045), (y - .06, y + .06), .7445, "plastic_dark", 1) for y in (-.18, 0, .18)]
    for y in (-.9, .9): bbox(m, O, (-.42, .42), (y - .025, y + .025), (.02, .705), "steel_white", r=.004, tint=(.5, .51, .53)); bbox(m, O, (-.46, .46), (y - .035, y + .035), (0, .03), "steel_gray", r=.006)
    bbox(m, O, (-.012, .012), (-.875, .875), (.36, .68), "steel_white", r=.003, tint=(.5, .51, .53)); bbox(m, O, (-.5, .5), (-1.05, 1.05), (.675, .705), "steel_gray", r=.004)


def p_table_low(m):
    """소파 앞의 낮은 탁자 1.1 x 0.6: 상판, 아래 선반, 둥근 다리."""
    slabtop(m, (-.3, .3), (-.55, .55), (.378, .4), "laminate_walnut", (.09, .055, .035)); slabtop(m, (-.25, .25), (-.48, .48), (.14, .155), "laminate_walnut", (.09, .055, .035))
    for x in (-.25, .25):
        for y in (-.49, .49): lathe(m, (x, y, 0), [(.013, 0), (.018, .378)], "steel_gray", 8)
    for i, (x, y, a, k) in enumerate(((.03, -.18, .2, "a4_1"), (-.02, -.12, -.15, "poster1"))): F = Frame(O.p(x, y, .4), (math.cos(a), math.sin(a))); bbox(m, F, (-.13, .13), (-.09, .09), (.0005 + i * .006, .0062 + i * .006), "paint_color", r=.001, tint=(.75, .74, .7)); printed(m, (.128, -.128), (.088, -.088), .0066 + i * .006, cell(k), (0, 0, 1), F=F)


def p_table_cafe(m):
    """네 사람 식탁 1.2 x 0.75: 흰 멜라민 상판, 둥근 다리, 양념통과 휴지."""
    slabtop(m, (-.375, .375), (-.6, .6), (.704, .73), "laminate_white", (.3, .3, .3)); bbox(m, O, (-.3, .3), (-.52, .52), (.67, .704), "steel_gray", r=.004)
    for x in (-.31, .31):
        for y in (-.53, .53): tube(m, [O.p(x * 1.02, y * 1.01, .012), O.p(x, y, .7)], .017, "steel_chrome", 8); glide(m, x * 1.02, y * 1.01, .02)
    pillow(m, (-.06, .06), (-.1, .1), (.73, .8), "steel_chrome", .01, 1); m.flat(O, (-.02, .02), (-.07, .07), .8005, "plastic_dark", 1); pillow(m, (-.012, .012), (-.05, .05), (.795, .83), "paint_color", .004, 1, tint=(.85, .85, .83))
    for y, c in ((.16, (.5, .06, .03)), (.21, (.1, .05, .03))): lathe(m, (0, y, .73), [(.022, 0), (.022, .075), (.012, .095), (.012, .11), (0, .112)], "paint_color", 10, tint=c)


def p_reading_table(m):
    """열람 탁자 1.8 x 1.2(넷이 마주 앉는다): 두꺼운 상판, 가운데 낮은 가림판, 갓을 씌운 긴 등과 콘센트. 등의 빛나는 면은 e 묶음이다."""
    slabtop(m, (-.6, .6), (-.9, .9), (.705, .74), edge=(.3, .22, .14), tint=(.95, .82, .66)); W = dict(mat="laminate_maple", tint=(.95, .82, .66))
    for y in (-.84, .81): panel(m, (-.52, .52), (y, y + .03), (.0, .705), **W); bbox(m, O, (-.54, .54), (y - .008, y + .038), (0, .06), "steel_kick", r=.003)
    panel(m, (-.012, .012), (-.81, .81), (.3, .705), upright=False, **W); panel(m, (-.011, .011), (-.88, .88), (.74, .98), upright=False, **W); bbox(m, O, (-.014, .014), (-.885, .885), (.98, .992), "alu_silver", r=.003)
    for y in (-.74, .74): tube(m, [O.p(0, y, .99), O.p(0, y, 1.2)], .008, "alu_silver", 6)
    for s in (-1, 1): m.quad([O.p(0, -.8, 1.235), O.p(0, .8, 1.235), O.p(s * .085, .8, 1.185), O.p(s * .085, -.8, 1.185)], "alu_silver", O.X * s * .5 + Z); m.quad([O.p(0, -.8, 1.232), O.p(0, .8, 1.232), O.p(s * .085, .8, 1.182), O.p(s * .085, -.8, 1.182)], "plastic_white", -(O.X * s * .5 + Z))
    for y in (-.8, .8): m.quad([O.p(-.085, y, 1.183), O.p(.085, y, 1.183), O.p(0, y, 1.235), O.p(0, y, 1.235)], "alu_silver", O.Y * y)
    m.flat(O, (-.03, .03), (-.76, .76), 1.2, "led", -1, group="emit", glow=.75, tint=(1., .93, .82))
    for y in (-.45, .45):
        for s in (-1, 1): bbox(m, O, (.011, .017) if s > 0 else (-.017, -.011), (y - .05, y + .05), (.79, .85), "plastic_white", r=.002); [m.side(O, (y + d - .013, y + d + .013), (.807, .833), s * .0175, "plastic_dark", s) for d in (-.022, .022)]


def far_reading_table(m):
    slabtop(m, (-.6, .6), (-.9, .9), (.705, .74), edge=(.3, .22, .14), tint=(.95, .82, .66)); W = dict(mat="laminate_maple", tint=(.95, .82, .66))
    for y in (-.84, .81): m.box(O, (-.52, .52), (y, y + .03), (0, .705), faces="xXyY", **W)
    m.box(O, (-.012, .012), (-.88, .88), (.3, .99), faces="xXyYZ", **W); m.box(O, (-.08, .08), (-.8, .8), (1.19, 1.22), "alu_silver")


def p_workbench(m):
    """작업대 1.8 x 0.8: 두꺼운 나무 상판, 각관 다리와 선반, 바이스, 공구 상자, 매단 공구판은 벽의 것이 맡는다."""
    slabtop(m, (-.4, .4), (-.9, .9), (.82, .88), edge=(.4, .3, .18), tint=(.9, .85, .75)); st = "steel_white"; k = dict(tint=(.12, .28, .36))
    for x in (-.35, .35):
        for y in (-.85, .85): bbox(m, O, (x - .025, x + .025), (y - .025, y + .025), (0, .82), st, r=.004, **k)
        bbox(m, O, (x - .018, x + .018), (-.83, .83), (.74, .8), st, r=.003, **k)
    bbox(m, O, (-.36, .36), (-.84, .84), (.2, .225), "steel_gray", r=.003)
    bbox(m, O, (.2, .34), (-.72, -.54), (.88, .92), st, r=.01, tint=(.1, .2, .4)); bbox(m, O, (.22, .3), (-.71, -.55), (.92, 1.02), st, r=.012, tint=(.1, .2, .4)); bbox(m, O, (.32, .38), (-.71, -.55), (.93, 1.02), st, r=.012, tint=(.1, .2, .4)); tube(m, [O.p(.38, -.63, .955), O.p(.47, -.63, .955)], .012, "steel_chrome", 8); tube(m, [O.p(.46, -.74, .955), O.p(.46, -.52, .955)], .006, "steel_chrome", 6)
    bbox(m, O, (-.24, .0), (.2, .66), (.88, 1.06), "paint_color", r=.012, tint=(.55, .07, .04)); tube(m, [O.p(-.12, .3, 1.06), O.p(-.12, .3, 1.1), O.p(-.12, .56, 1.1), O.p(-.12, .56, 1.06)], .008, "plastic_dark", 6, .02)
    for i, (y, c) in enumerate(((-.2, (.7, .5, .03)), (-.13, (.55, .06, .03)), (-.06, (.05, .15, .4)))): tube(m, [O.p(.18, y, .897), O.p(.07, y, .897)], .013, "paint_color", 8, tint=c); tube(m, [O.p(.07, y, .897), O.p(-.06, y, .895)], .004, "steel_chrome", 6)
    for y in (-.6, -.1, .45): bbox(m, O, (-.3, .25), (y - .2, y + .2), (.226, .4 + (y > 0) * .08), "paint_color", r=.006, tint=(.42, .3, .18) if y else (.3, .33, .36))


def bottle(m, x, y, z, r, h, tint, cap=(.8, .8, .78), mat="paint_color"):
    """시약병: 몸통, 어깨, 마개, 흰 딱지."""
    lathe(m, (x, y, z), [(r * .92, 0), (r, .006), (r, h * .66), (r * .42, h * .82), (r * .42, h * .9)], mat, 10, tint=tint); lathe(m, (x, y, z + h * .88), [(r * .52, 0), (r * .52, h * .12), (0, h * .125)], "paint_color", 8, tint=cap); lathe(m, (x, y, z + h * .16), [(r + .0008, 0), (r + .0008, h * .34)], "paint_color", 6, a0=math.pi * .6, a1=math.pi * 1.4, tint=(.85, .85, .82))


def p_lab_bench(m):
    """실험대 3.0 x 1.5: 검은 내산 상판, 문과 서랍이 섞인 수납장, 가운데 시약 선반, 끝의 개수대, 계측기와 비커."""
    slabtop(m, (-.75, .75), (-1.5, 1.5), (.85, .88), "plastic_dark", (.035, .035, .038), tint=(1.2, 1.2, 1.25)); W = dict(mat="steel_white", tint=(.86, .87, .87)); m.box(O, (-.68, .68), (-1.45, 1.45), (.1, .85), faces="xXyY", **W); m.box(O, (-.62, .62), (-1.4, 1.4), (0, .1), "steel_kick", faces="xXyY")
    for s in (-1, 1):
        for j in range(5):
            y0 = -1.44 + j * .578; y1 = y0 + .568; X = (lambda a, b: (a, b)) if s > 0 else (lambda a, b: (-b, -a)); parts = [(.115, .66), (.67, .84)] if j % 2 == 0 else [(.115, .35), (.36, .595), (.605, .84)]
            for k, (z0, z1) in enumerate(parts): bbox(m, O, X(.68, .698), (y0, y1), (z0, z1), "steel_white", r=.003, tint=(.95, .95, .94)); c = (y0 + y1) / 2; bbox(m, O, X(.697, .712), (c - .07, c + .07), (z1 - .045, z1 - .033), "steel_kick", r=.003)
    for y in (-1.3, -.2, .88): bbox(m, O, (-.02, .02), (y, y + .03), (.88, 1.56), "alu_silver", r=.003)
    for z in (1.17, 1.48): bbox(m, O, (-.14, .14), (-1.32, .93), (z, z + .018), "steel_white", r=.002, tint=(.9, .92, .92)); [tube(m, [O.p(x, -1.3, z + .05), O.p(x, .9, z + .05)], .004, "steel_chrome", 4, cap=False) for x in (-.135, .135)]
    r = np.random.default_rng(5); C = [(.2, .09, .02), (.72, .74, .72), (.2, .09, .02), (.78, .78, .74), (.1, .2, .38), (.55, .56, .5)]
    for z in (1.188, 1.498):
        for y in np.arange(-1.22, .84, .098):
            if r.random() < .8 and all(abs(y - q) > .05 for q in (-.185,)): bottle(m, r.uniform(-.05, .05), y, z, r.uniform(.026, .038), r.uniform(.13, .2), C[r.integers(6)], [(.75, .1, .06), (.05, .05, .06), (.1, .25, .55)][r.integers(3)])
    m.box(O, (-.26, .26), (1.0, 1.44), (.878, .8835), "steel_kick", faces="xXyYZ"); m.flat(O, (-.22, .22), (1.04, 1.4), .884, "steel_gray", 1, tint=(.6, .6, .6)); tube(m, [O.p(0, 1.45, .88), O.p(0, 1.45, 1.18), O.p(0, 1.24, 1.2), O.p(0, 1.24, 1.12)], .011, "steel_chrome", 8, .07, 4); [lathe(m, (x, 1.45, .88), [(.016, 0), (.016, .05), (.024, .055), (.024, .07), (0, .072)], "steel_chrome", 8) for x in (-.08, .08)]
    for x, y, k, w, s in ((.42, -.95, "scope", .34, 1), (-.42, .35, "meter1", .26, -1), (.45, .3, "meter0", .26, 1)):      # 계측기: 앞면은 앉은 사람 쪽
        d = .15; X = (x - d, x + d * .6); bbox(m, O, X, (y - w / 2, y + w / 2), (.885, .885 + w * .62), "steel_white", r=.006, tint=(.55, .57, .6)); printed(m, X[1] + .001 if s > 0 else X[0] - .001, (y + s * (w / 2 - .01), y - s * (w / 2 - .01)), (.893, .877 + w * .62), cell(k), (s, 0, 0))
    for x, y, q, h in ((-.45, -.6, .035, .09), (-.38, -.5, .045, .12), (.4, -.42, .03, .08)): lathe(m, (x, y, .881), [(q, 0), (q, h), (q * 1.06, h + .004), (q * .95, h), (q * .95, .004), (0, .004)], "paint_color", 14, tint=(.62, .7, .7)); lathe(m, (x, y, .885), [(q * .93, 0), (q * .93, h * .45), (0, h * .45)], "paint_color", 12, tint=(.12, .32, .42))
    for y in (-1.1, .1, .7): bbox(m, O, (-.64, -.5), (y, y + .16), (.88, .915), "plastic_white", r=.005); [m.flat(O, (-.61 + i * .05, -.585 + i * .05), (y + .03, y + .13), .9155, "plastic_dark", 1) for i in range(2)]


def far_lab_bench(m):
    slabtop(m, (-.75, .75), (-1.5, 1.5), (.85, .88), "plastic_dark", (.035, .035, .038), tint=(1.2, 1.2, 1.25)); m.box(O, (-.698, .698), (-1.45, 1.45), (.1, .85), "steel_white", faces="xXyY", tint=(.92, .92, .91)); m.box(O, (-.62, .62), (-1.4, 1.4), (0, .1), "steel_kick", faces="xXyY")
    for s in (-1, 1): [m.side(O, (-1.45 + j * .578, -1.44 + j * .578), (.11, .85), s * .6985, "plastic_dark", s) for j in range(6)]
    for z in (1.17, 1.48): m.box(O, (-.14, .14), (-1.32, .93), (z, z + .018), "steel_white"); m.box(O, (-.03, .03), (-1.2, -.25), (z + .02, z + .16), "paint_color", tint=(.45, .4, .32)); m.box(O, (-.03, .03), (-.1, .8), (z + .02, z + .15), "paint_color", tint=(.6, .6, .56))
    m.box(O, (.27, .51), (-1.12, -.78), (.885, 1.09), "steel_white", tint=(.4, .42, .45)); [m.box(O, (-.02, .02), (y, y + .03), (.88, 1.56), "alu_silver", faces="xXyY") for y in (-1.3, -.2, .88)]
