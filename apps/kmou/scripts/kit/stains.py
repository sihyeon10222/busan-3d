"""벽에 붙는 얼룩: 물이 떨어지는 자리(창턱의 두 귀, 갓돌, 실외기, 홈통의 이음) 밑의 자국. 벽의 색에 곱해지는 얇은 판이다(src/features/campus/lib/facade.ts).

그림의 칸은 scripts/bake_stains.py가 굽는다. 색은 곱하는 값이고 1.5배까지 밝힐 수 있다(벽돌의 백화).
"""
from parts import rnd

COLS, ROWS = 4, 2
CURTAIN, CURTAIN2, THIN, PIPE, ALGAE, RUN, EARS, BLOOM = range(8)
GAIN = 1.5
SOOT, RUST, MOSS, SALT = (.34, .32, .28), (.52, .28, .15), (.32, .4, .24), (1.42, 1.4, 1.36)


def stain(m, F, x, z, tile, tint=SOOT, a=1., y=.026, flip=False):
    """벽 자리표의 네모 x, z에 칸 하나를 붙인다. a = 짙기(0~1)."""
    if x[1] - x[0] < .03 or z[1] - z[0] < .08: return
    n = len(m); m.rect(F, x, z, y, "void", 1, group="stain", tint=tuple(c / GAIN for c in tint), wear=min(1., a)); m.more[n] = (tile, flip)


def under_sill(m, F, hole, room, age, brick=False):
    """창턱에서 넘친 물은 두 귀에서 가장 많이 흐른다. room = 바로 아래 창까지의 벽(m)."""
    x0, x1, z0, _ = hole; k = lambda i: rnd("sill", round(float(F.o[0]), 1), round(x0, 1), round(z0, 1), i); w = x1 - x0
    if room < .25: return
    for i, x in enumerate((x0 - .03, x1 + .03)):
        if k(i) > age * .7: continue
        h = min(room, .35 + 1.7 * k(i + 2) * age); b = .1 + .16 * k(i + 4); stain(m, F, (x - b, x + b), (z0 - .06 - h, z0 - .06), RUN if k(i + 6) < .5 else EARS, a=.55 + .45 * k(i + 8), flip=k(i + 10) < .5)
    if k(12) < age * .7: h = min(room, .3 + 1.1 * k(13)); stain(m, F, (x0, x1), (z0 - .06 - h, z0 - .06), (CURTAIN, CURTAIN2, THIN)[int(k(14) * 2.99)], a=.4 + .45 * k(15), flip=k(16) < .5)
    if brick and k(17) < .22: h = min(room, .5 + k(18)); stain(m, F, (x0 - .2, x1 + .2), (z0 - .1 - h, z0 - .1), BLOOM, SALT, .3 + .3 * k(19))


def under_coping(m, F, L, top, room, age, skip=()):
    """갓돌 밑으로 벽을 따라 흘러내린 물. 끊긴 데와 짙은 데가 섞인다."""
    x = .1; i = 0; k = lambda j: rnd("cope", round(float(F.o[0]), 1), round(float(F.o[1]), 1), i, j)
    while x < L - .4:
        w = min(L - x, 1.1 + 2.4 * k(0)); i += 1
        if k(1) < age and not any(a < x + w and b > x for a, b in skip): h = min(room, .4 + 2.2 * k(2) * age); stain(m, F, (x, x + w), (top - h, top), (CURTAIN, CURTAIN2, THIN)[int(k(3) * 2.99)], a=.45 + .5 * k(4), flip=k(5) < .5)
        x += w * (.8 + .5 * k(6))


def at_foot(m, F, L, z0, age, skip=()):
    """벽 밑의 이끼. 볕이 드는 벽에는 드물다. F.Y의 북쪽 몫이 클수록 자주 낀다."""
    x = .2; i = 0; k = lambda j: rnd("foot", round(float(F.o[0]), 1), round(float(F.o[1]), 1), i, j); often = age * (.25 + .7 * max(0., float(F.Y[1])))
    while x < L - .6:
        w = min(L - x, 1.6 + 2.6 * k(0)); i += 1
        if k(1) < often and not any(a < x + w and b > x for a, b in skip): stain(m, F, (x, x + w), (z0 - .1, z0 + .35 + 1.1 * k(2) * age), ALGAE, MOSS, .35 + .5 * k(3) * age, flip=k(4) < .5)
        x += w * (.9 + k(5))
