"""건물과 방을 이루는 부품. 모두 Frame(x = 벽을 따라, y = 바깥, z = 위)의 자리에 Mesh로 그려 넣는다.

치수는 우리나라 대학 건물에서 흔한 값이다. 실제 건물에서 읽은 값은 건물 명세(campus/buildings)가 인자로 준다.
"""
import math
import zlib

import numpy as np
from mesh import Frame, Z  # noqa: F401


def rnd(*key):
    """같은 열쇠면 늘 같은 0~1. 방마다 다른 블라인드 높이처럼 "제멋대로이되 다시 만들어도 같은" 값에 쓴다."""
    return (zlib.crc32(repr(key).encode()) & 0xffffff) / 0xffffff


def bbox(m, F, x, y, z, mat, r=.008, **k):
    """모서리를 깎은 상자. 날 선 모서리는 빛을 받지 못해 가짜로 보인다. 꼭짓점의 작은 세모는 비워 둔다(r이 작아 안 보인다)."""
    (x0, x1), (y0, y1), (z0, z1) = x, y, z; r = min(r, (x1 - x0) / 2.01, (y1 - y0) / 2.01, (z1 - z0) / 2.01)
    X, Y = (x0 + r, x1 - r), (y0 + r, y1 - r); ZZ = (z0 + r, z1 - r)
    m.rect(F, X, ZZ, y0, mat, -1, **k); m.rect(F, X, ZZ, y1, mat, 1, **k); m.side(F, Y, ZZ, x0, mat, -1, **k); m.side(F, Y, ZZ, x1, mat, 1, **k); m.flat(F, X, Y, z0, mat, -1, **k); m.flat(F, X, Y, z1, mat, 1, **k)
    q = lambda a, b, c, d, n: m.quad([F.p(*a), F.p(*b), F.p(*c), F.p(*d)], mat, F.X * n[0] + F.Y * n[1] + Z * n[2], **k)
    for xe, sx in ((x0, -1), (x1, 1)):
        xi = xe - sx * r
        for ye, sy in ((y0, -1), (y1, 1)):      # 세로 모서리
            yi = ye - sy * r; q((xe, yi, ZZ[0]), (xi, ye, ZZ[0]), (xi, ye, ZZ[1]), (xe, yi, ZZ[1]), (sx, sy, 0))
        for ze, sz in ((z0, -1), (z1, 1)):      # x면과 위아래가 만나는 모서리
            zi = ze - sz * r; q((xe, Y[0], zi), (xi, Y[0], ze), (xi, Y[1], ze), (xe, Y[1], zi), (sx, 0, sz))
    for ye, sy in ((y0, -1), (y1, 1)):
        yi = ye - sy * r
        for ze, sz in ((z0, -1), (z1, 1)):
            zi = ze - sz * r; q((X[0], ye, zi), (X[0], yi, ze), (X[1], yi, ze), (X[1], ye, zi), (0, sy, sz))


def window(m, F, x, z, y_glass, frame="alu_bronze", glass=(.55, .68, .72), sashes=2, room=0):
    """미닫이 창 하나: 바깥 틀, 가운데 겹치는 창짝, 유리. x, z = 구멍. y_glass = 유리가 서는 깊이."""
    (x0, x1), (z0, z1) = x, z; t, d = .045, .075
    for a, b in ((x0, x0 + t), (x1 - t, x1)): bbox(m, F, (a, b), (y_glass - d / 2, y_glass + d / 2), (z0, z1), frame, r=.004, room=room)
    for a, b in ((z0, z0 + t), (z1 - t, z1)): bbox(m, F, (x0 + t, x1 - t), (y_glass - d / 2, y_glass + d / 2), (a, b), frame, r=.004, room=room)
    w = (x1 - x0 - 2 * t) / sashes
    for i in range(sashes):
        a = x0 + t + w * i; b = a + w; yy = y_glass + (.018 if i % 2 else -.018)      # 미닫이는 창짝이 앞뒤로 어긋나 있다
        s = .032
        for u0, u1 in ((a, a + s), (b - s, b)): bbox(m, F, (u0, u1), (yy - .016, yy + .016), (z0 + t, z1 - t), frame, r=.003, room=room)
        for v0, v1 in ((z0 + t, z0 + t + s), (z1 - t - s, z1 - t)): bbox(m, F, (a + s, b - s), (yy - .016, yy + .016), (v0, v1), frame, r=.003, room=room)
        m.rect(F, (a + s, b - s), (z0 + t + s, z1 - t - s), yy, "glass", 1, group="glass", tint=glass, room=room)


def fixed_glass(m, F, x, z, y_glass, every=1.3, frame="alu_bronze", glass=(.3, .45, .6), rail=None, room=0):
    """붙박이 유리 띠(커튼월). every m마다 세로 살, rail 높이마다 가로 살."""
    (x0, x1), (z0, z1) = x, z; n = max(1, round((x1 - x0) / every)); t, d = .055, .12
    for i in range(n + 1):
        c = x0 + (x1 - x0) * i / n; bbox(m, F, (c - t / 2, c + t / 2), (y_glass - d + .02, y_glass + .04), (z0, z1), frame, r=.004, room=room)
    for c in [z0 + t / 2, z1 - t / 2, *(rail or [])]: bbox(m, F, (x0, x1), (y_glass - d + .03, y_glass + .03), (c - t / 2, c + t / 2), frame, r=.004, room=room)
    m.rect(F, (x0, x1), (z0, z1), y_glass, "glass", 1, group="glass", tint=glass, room=room)


def blind(m, F, x, z, y, drop, room=0):
    """롤 블라인드. drop = 0(다 걷음)~1(다 내림). 올리고 내리므로 형상을 굳히지 않고 자리만 적어 둔다. 놓는 것은 interior.furnish, 그리는 것은 화면이다."""
    (x0, x1), (z0, z1) = x, z; m.marks.append(dict(p=F.p((x0 + x1) / 2, y - .028, z1 - .005), out=F.Y, w=x1 - x0, h=z1 - z0, drop=drop, room=room))


def whiteboard(m, F, x, z, y, room=0):
    """벽에 붙은 화이트보드: 판, 알루미늄 테, 지우개 받침. y = 벽면. +y 쪽(방 안)을 본다."""
    (x0, x1), (z0, z1) = x, z; t = .022
    m.rect(F, (x0 + t, x1 - t), (z0 + t, z1 - t), y + .012, "whiteboard", 1, room=room)
    for a, b in ((x0, x0 + t), (x1 - t, x1)): bbox(m, F, (a, b), (y, y + .022), (z0, z1), "alu_silver", r=.003, room=room)
    for a, b in ((z0, z0 + t), (z1 - t, z1)): bbox(m, F, (x0 + t, x1 - t), (y, y + .022), (a, b), "alu_silver", r=.003, room=room)
    bbox(m, F, (x0 + .3, x1 - .3), (y, y + .075), (z0 - .018, z0), "alu_silver", r=.004, room=room)
    for i, c in enumerate(((.02, .02, .02), (.5, .02, .02), (.02, .08, .4))):      # 마커 셋
        bbox(m, F, (x0 + .5 + i * .16, x0 + .63 + i * .16), (y + .03, y + .046), (z0, z0 + .016), "plastic_seat", r=.005, tint=c, room=room)
    bbox(m, F, (x1 - .75, x1 - .62), (y + .02, y + .07), (z0, z0 + .03), "fabric_blind", r=.006, tint=(.25, .25, .28), room=room)


def led_panel(m, F, c, z, size=.595, room=0):
    """천장에 묻힌 LED 평판등. size = 한 변 또는 (x쪽, y쪽). 테와 빛나는 판. 실내등 하나를 그 아래에 단다."""
    cx, cy = c; hx, hy = (size / 2, size / 2) if np.isscalar(size) else (size[0] / 2, size[1] / 2); t = .012
    m.flat(F, (cx - hx + t, cx + hx - t), (cy - hy + t, cy + hy - t), z - .004, "led", -1, group="emit", room=room, glow=1.)
    for a, b, e, f in ((cx - hx, cx + hx, cy - hy, cy - hy + t), (cx - hx, cx + hx, cy + hy - t, cy + hy), (cx - hx, cx - hx + t, cy - hy + t, cy + hy - t), (cx + hx - t, cx + hx, cy - hy + t, cy + hy - t)): m.flat(F, (a, b), (e, f), z - .007, "plastic_white", -1, room=room)
    m.light(F.p(cx, cy, z - .25), room=room)


def projector(m, F, c, z, room=0):
    """천장에 매단 빔 프로젝터."""
    cx, cy = c; m.cyl(F, (cx, cy), (z - .28, z), .018, "steel_chrome", n=10, room=room); bbox(m, F, (cx - .16, cx + .16), (cy - .2, cy + .2), (z - .40, z - .28), "plastic_white", r=.02, room=room)
    bbox(m, F, (cx - .175, cx - .16), (cy + .03, cy + .13), (z - .385, z - .30), "plastic_dark", r=.01, room=room)
