"""걷고 서고 앉는 사람의 원형. 몸과 옷을 거리 함수(SDF)로 빚어 면으로 바꾸고, 줄이고, 뼈마다의 무게를 매긴다.

자리표는 three와 같다: x = 앞, y = 위, z = 오른쪽. 발밑 가운데가 원점이고 키는 1.74m다(키는 화면이 배율로 바꾼다).
모든 사람이 같은 뼈대(JOINTS)를 쓴다. 몸짓은 화면(src/features/life/lib/gait.ts)이 셈으로 만들므로 두 곳의 뼈 자리가 같아야 한다.
특정한 사람을 본뜨지 않았다. 제복은 해사대 학생의 흰 셔츠와 짙은 바지를 흉내 낸 것이고 교표와 계급장은 없다.
"""
import subprocess
import tempfile
from pathlib import Path

import numpy as np
from skimage.measure import marching_cubes

# 뼈: 이름, 부모, 시작 관절의 자리. 끝은 TIPS 또는 첫 자식의 시작
BONES = ["hips", "spine", "chest", "neck", "head", "thighR", "shinR", "footR", "toeR", "thighL", "shinL", "footL", "toeL", "armR", "foreR", "handR", "armL", "foreL", "handL"]
R = dict(hips=(0, .95, 0), spine=(-.005, 1.06, 0), chest=(-.012, 1.22, 0), neck=(-.016, 1.46, 0), head=(-.004, 1.555, 0), thighR=(0, .91, .088), shinR=(.008, .50, .092), footR=(-.022, .085, .095), toeR=(.118, .028, .1), armR=(-.012, 1.415, .178), foreR=(-.018, 1.15, .268), handR=(.008, .915, .335))
JOINTS = {**{k: np.array(v, float) for k, v in R.items()}, **{k[:-1] + "L": np.array(v, float) * [1, 1, -1] for k, v in R.items() if k[-1] == "R"}}
TIPS = dict(hips=(0, 1.0, 0), spine=(-.01, 1.16, 0), chest=(-.012, 1.40, 0), neck=(-.006, 1.55, 0), head=(0, 1.70, 0), toeR=(.19, .02, .105), handR=(.03, .77, .372), thighR=R["shinR"], shinR=R["footR"], footR=R["toeR"], armR=R["foreR"], foreR=R["handR"])
TIPS = {**{k: np.array(v, float) for k, v in TIPS.items()}, **{k[:-1] + "L": np.array(v, float) * [1, 1, -1] for k, v in TIPS.items() if k[-1] == "R"}}
# 뼈마다 살의 두께(m). 이만큼 안쪽은 거리 0으로 본다
FLESH = dict(hips=.13, spine=.12, chest=.15, neck=.045, head=.09, thigh=.07, shin=.05, foot=.05, toe=.03, arm=.05, fore=.04, hand=.03)
KIND = dict(plain=0, skin=1, hair=2, top=3, bottom=4, bag=5, shoe=6, inner=7)

V = lambda *a: np.array(a, float)
M = lambda p: np.array(p, float) * [1, 1, -1]


def rcone(P, a, b, ra, rb):
    """두 점을 잇는 끝이 둥근 원뿔."""
    a, b = np.asarray(a, float), np.asarray(b, float); d = b - a; t = np.clip(((P - a) @ d) / (d @ d), 0, 1); return np.linalg.norm(P - a - t[:, None] * d, axis=1) - (ra + (rb - ra) * t)


def ell(P, c, r):
    q = (P - np.asarray(c)) / np.asarray(r); k = np.linalg.norm(q, axis=1); g = np.linalg.norm(q / np.asarray(r), axis=1); return k * (k - 1) / np.maximum(g, 1e-6)


def rbox(P, c, h, r):
    q = np.abs(P - np.asarray(c)) - (np.asarray(h) - r); return np.linalg.norm(np.maximum(q, 0), axis=1) + np.minimum(q.max(1), 0) - r


def smin(a, b, k): h = np.clip(.5 + .5 * (b - a) / k, 0, 1); return b + (a - b) * h - k * h * (1 - h)
def smax(a, b, k): return -smin(-a, -b, k)


def column(P, rows, p=2.35):
    """높이마다 앞뒤 a, 좌우 b인 둥근 네모 단면을 이은 몸통. rows = [(y, a, b, cx)]"""
    y, a, b, c = np.array(rows, float).T; Y = P[:, 1]; A, B, C = (np.interp(Y, y, v) for v in (a, b, c)); q = (np.abs((P[:, 0] - C) / A) ** p + np.abs(P[:, 2] / B) ** p) ** (1 / p); return (q - 1) * np.minimum(A, B)


def folds(P, seed, amp, stretch=(1, .35, 1)):
    """옷 주름: 여러 방향의 물결을 겹친 얕은 굴곡(m)."""
    r = np.random.default_rng(seed); out = np.zeros(len(P))
    for k in range(7):
        d = r.normal(size=3) * stretch; d /= np.linalg.norm(d); f = r.uniform(14, 40); w = P @ d * f + r.uniform(0, 6.3) + 1.6 * np.sin(P @ r.normal(size=3) * 7 + r.uniform(0, 6.3)); out += (1 - np.abs(np.sin(w))) ** 2 * (18 / f)
    return amp * (out / 3.2 - .5)


def mirror(f): return lambda P: np.minimum(f(P), f(P * [1, 1, -1]))


# ---------- 몸
def head(fem):
    def f(P):
        d = ell(P, (-.014, 1.642, 0), (.098, .097, .076)); d = smin(d, ell(P, (.026, 1.578, 0), (.064, .078, .056 if fem else .060)), .035); d = smin(d, ell(P, (.062, 1.524, 0), (.026, .021, .026 if fem else .031)), .03)
        d = smin(d, rcone(P, (.080, 1.652, -.026), (.080, 1.652, .026), .008 if fem else .012, .008 if fem else .012), .02)      # 눈썹뼈
        for s in (-1, 1): d = smax(d, -ell(P, (.099, 1.618, s * .031), (.017, .013, .019)), .014); d = smin(d, ell(P, (.0755, 1.6175, s * .031), (.0125, .0115, .0135)), .004); d = smin(d, ell(P, (.056, 1.585, s * .036), (.03, .024, .02)), .02); d = smin(d, ell(P, (-.006, 1.602, s * .077), (.017, .030, .0075)), .006)      # 눈구멍, 눈, 광대, 귀
        d = smin(d, rcone(P, (.088, 1.626, 0), (.1045 if fem else .107, 1.587, 0), .0055, .0098 if fem else .0122), .012); d = smin(d, ell(P, (.098, 1.581, 0), (.012, .008, .016)), .008)      # 코
        d = smin(d, ell(P, (.0865, 1.5535, 0), (.011, .0058, .021)), .006); d = smin(d, ell(P, (.0855, 1.5435, 0), (.011, .0062, .018)), .006)      # 입술
        return smin(d, rcone(P, (-.018, 1.44, 0), (-.012, 1.565, 0), .049 if fem else .056, .046 if fem else .053), .025)
    return f


def hand(P):
    """몸쪽을 보는 손: 손바닥, 살짝 굽은 네 손가락, 엄지."""
    a, b = JOINTS["handR"], TIPS["handR"]; u = (b - a) / np.linalg.norm(b - a); f = V(1, 0, 0) - u * u[0]; f /= np.linalg.norm(f); n = np.cross(f, u)      # u = 손끝 쪽, f = 앞(엄지 쪽), n = 손등이나 손바닥 쪽
    if n[2] > 0: n = -n      # n은 몸 쪽(손바닥)
    q = P - (a + u * .052); c = np.column_stack([q @ u, q @ f, q @ n]); d = rbox(c, (0, 0, 0), (.046, .040, .0145), .013); d = smin(d, rcone(P, a - u * .03, a + u * .02, .026, .027), .02)
    for k, (o, L) in enumerate(((.028, .068), (.0095, .077), (-.0095, .073), (-.027, .058))): p0 = a + u * .09 + f * o; p1 = p0 + u * L * .55 + n * .006; p2 = p1 + u * L * .4 + n * .017; d = smin(d, np.minimum(rcone(P, p0, p1, .0088, .008), rcone(P, p1, p2, .008, .0066)), .006)
    t0 = a + u * .028 + f * .03 + n * .004; t1 = t0 + u * .036 + f * .017 + n * .007; return smin(d, np.minimum(rcone(P, t0, t1, .0125, .0098), rcone(P, t1, t1 + u * .032 + f * .003 + n * .006, .0095, .0075)), .012)


def shoe(kind):
    def f(P):
        c = V(.045, .0, .099); q = P - c; x = q[:, 0]; w = .044 - .010 * np.clip(-x / .1, 0, 1) - .05 * np.clip((x - .07) / .075, 0, 1) ** 2 * .5; sole = np.maximum(np.maximum(np.abs(q[:, 2]) - w, np.abs(x) - .142), np.maximum(-P[:, 1], P[:, 1] - .024)); sole = smax(np.hypot(np.maximum(np.abs(x) - .10, 0), np.abs(q[:, 2]) * 1.0) - .046, sole, .008)
        up = smin(rcone(P, (.115, .034, .101), (.0, .055, .097), .034, .042), rcone(P, (-.045, .05, .096), (-.022, .10, .095), .040, .035), .04); up = smax(up, .012 - P[:, 1], .006)
        if kind == "leather": up = smin(up, ell(P, (.10, .036, .1), (.07, .026, .038)), .015)
        return smin(sole, up, .006)
    return f


# ---------- 옷
LEG = dict(slim=(.087, .066, .056, .008), straight=(.088, .076, .069, .011), wide=(.092, .088, .094, .013))
BODY = {0: [(.78, .116, .172, -.012), (.92, .112, .172, -.012), (1.02, .100, .154, -.004), (1.12, .101, .152, .002), (1.25, .114, .168, .004), (1.35, .108, .172, -.004), (1.41, .092, .150, -.010), (1.45, .072, .100, -.014), (1.48, .058, .070, -.016)],
        1: [(.78, .116, .176, -.014), (.92, .112, .176, -.014), (1.02, .090, .140, -.004), (1.12, .088, .134, .002), (1.25, .112, .148, .014), (1.35, .098, .152, .002), (1.41, .082, .132, -.010), (1.45, .064, .090, -.014), (1.48, .052, .062, -.016)]}


def trousers(cut, fem, seed):
    r0, r1, r2, amp = LEG[cut]
    def f(P):
        d = smax(smax(column(P, [(y, a + .010, b + .006, c) for y, a, b, c in BODY[fem]]), P[:, 1] - 1.03, .01), .86 - P[:, 1], .05); leg = np.minimum(rcone(P, (0, .88, .088), (.010, .50, .093), r0, r1), rcone(P, (.010, .50, .093), (-.020, .085, .095), r1, r2)); leg = smax(leg, np.where(P[:, 1] < .80, .007 - P[:, 2], -9.), .006); d = smin(d, leg, .05)      # 두 바짓가랑이가 붙으면 걸을 때 막처럼 늘어난다
        low = np.clip((.30 - P[:, 1]) / .2, 0, 1) + .6 * np.clip(1 - np.abs(P[:, 1] - .50) / .12, 0, 1) + .8 * np.clip(1 - np.abs(P[:, 1] - .86) / .1, 0, 1); d = d - folds(P, seed, amp * (.35 + low), (.6, 1.3, .6)); return smax(d, (.048 if cut != "slim" else .082) - P[:, 1], .006)
    return mirror(f)


def top(wear, fem, seed):
    thick, hem, amp, sleeve = dict(shirt=(.010, .985, .006, (.058, .049, .036)), tee=(.010, .89, .006, (.062, .054, .050)), hoodie=(.024, .86, .011, (.076, .066, .047)), jacket=(.026, .87, .010, (.077, .064, .049)), coat=(.030, .50, .009, (.080, .066, .052)), knit=(.020, .87, .008, (.069, .060, .044)))[wear]; k = .94 if fem else 1.
    def f(P):
        rows = [(y, a + thick, b + thick, c) for y, a, b, c in BODY[fem]]
        if wear == "coat": rows = [(.45, .150, .205, -.01), (.78, .140, .195, -.01)] + rows[1:]
        if wear in ("hoodie", "knit"): rows[0] = (.78, .128, .186, -.012); rows[1] = (.92, .138, .198, -.012)      # 밑단의 시보리가 조인다
        if wear == "shirt": rows[2] = (1.02, BODY[fem][2][1] + .001, BODY[fem][2][2] - .002, BODY[fem][2][3]); rows.insert(3, (1.07, BODY[fem][3][1] + .012, BODY[fem][3][2] + .010, 0.))      # 바지 속에 넣고 허리에서 조금 부푼다
        y = P[:, 1]; d = smax(column(P, rows), hem - y, .008); arm = rcone(P, JOINTS["armR"] + V(0, -.028 - thick * .4, -.022), JOINTS["foreR"], sleeve[0] * k, sleeve[1] * k)
        if wear == "tee": arm = np.maximum(arm, (P - (JOINTS["armR"] * .28 + JOINTS["foreR"] * .72)) @ ((JOINTS["foreR"] - JOINTS["armR"]) / np.linalg.norm(JOINTS["foreR"] - JOINTS["armR"])))
        else: w = JOINTS["handR"]; g = (w - JOINTS["foreR"]) / np.linalg.norm(w - JOINTS["foreR"]); arm = smin(arm, np.maximum(rcone(P, JOINTS["foreR"], w, sleeve[1] * k, sleeve[2] * k), (P - w) @ g - .012), .03)
        d = smin(d, arm, .045); bend = np.exp(-(np.linalg.norm(P - JOINTS["foreR"], axis=1) / .085) ** 2) + .8 * np.exp(-((y - 1.03) / .07) ** 2) + .6 * np.exp(-(np.linalg.norm(P - V(.03, 1.33, .15), axis=1) / .08) ** 2); d = d - folds(P, seed, amp * (.4 + bend))
        d = smax(d, y - 1.485, .012)
        if wear == "hoodie": q = P - V(-.040, 1.462, 0); t = q[:, 1] - .25 * -q[:, 0]; ring = np.hypot(np.hypot(q[:, 0] * .95, q[:, 2] * .92) - .083, t) - (.027 + .017 * np.clip(-q[:, 0] / .08, 0, 1)); d = smin(d, ring, .018); d = smin(d, ell(P, (-.125, 1.40, 0), (.042, .075, .085)), .03)      # 목 뒤로 넘긴 모자
        if wear in ("shirt", "jacket", "coat"): q = P - V(-.012, 1.475, 0); t = q[:, 1] + .35 * q[:, 0]; r = np.hypot(q[:, 0], q[:, 2] * .95); d = smin(d, np.maximum(np.abs(r - (.074 if wear == "shirt" else .088) - .25 * -t) - .008, np.abs(t) - (.020 if wear == "shirt" else .030)), .008)      # 깃
        if wear == "knit": q = P - V(-.012, 1.468, 0); d = smin(d, np.hypot(np.hypot(q[:, 0], q[:, 2] * .95) - .072, q[:, 1] + .3 * q[:, 0]) - .012, .01)
        return d
    return mirror(f)


def hair(style, seed):
    def f(P):
        x, y, z = P.T; s = .0035 * np.sin(np.arctan2(z, x + .02) * 23 + y * 60 + seed) + .0025 * np.sin(np.arctan2(z, x + .02) * 41 + seed * 2); full = ell(P, (-.022, 1.656, 0), (.108, .102, .088 if style != "crop" else .083)) + s; front = (x - .046) * .80 - (y - 1.668) * .60; d = smax(full, front, .012); d = smax(d, 1.556 + np.clip(x + .05, 0, 1) * .85 - y, .01)
        for u in (-1, 1): d = smax(d, -ell(P, (.012, 1.602, u * .083), (.026, .035, .022)), .008) if style in ("crop", "short", "cap") else d
        if style in ("short", "long", "bob"): bang = smin(rcone(P, (.02, 1.735, -.02), (.090, 1.690, -.045), .030, .012), rcone(P, (.02, 1.735, .01), (.093, 1.688, .038), .032, .012), .02) + s * .8; d = smin(d, bang, .018)
        if style in ("long", "bob"):
            low = 1.33 if style == "long" else 1.485; back = smax(column(P, [(1.30, .030, .088, -.098), (1.42, .034, .092, -.090), (1.52, .046, .094, -.066), (1.62, .070, .092, -.045)], 2.2) + s * 1.3, np.maximum(low - y, y - 1.665), .02); side = np.minimum(*[rcone(P, (.028, 1.67, u * .074), (.030 if style == "long" else .02, low + .05, u * .080), .021, .014) for u in (-1, 1)]) + s; d = smin(d, smin(back, side, .02), .02); d = smax(d, y - 1.765, .01)
        if style == "pony": d = smin(d, ell(P, (-.128, 1.690, 0), (.022, .022, .022)), .01); d = smin(d, np.minimum(rcone(P, (-.135, 1.69, 0), (-.165, 1.60, 0), .022, .030), rcone(P, (-.165, 1.60, 0), (-.150, 1.42, 0), .030, .010)) + s, .012)
        if style == "bun": d = smin(d, ell(P, (-.148, 1.655, 0), (.038, .042, .044)) + s, .008)
        return d
    return f


def cap(P):
    """흰 정모: 머리띠, 넓은 윗면. 챙은 따로(짙은 색) 만든다. 표지는 없다."""
    q = P - V(-.018, 1.70, 0); y = q[:, 1] + .10 * -q[:, 0]; r = np.hypot(q[:, 0] * .93, q[:, 2] * 1.05); return smin(np.maximum(r - .102, np.abs(y - .008) - .020), ell(np.column_stack([q[:, 0] * .93, y - .046, q[:, 2] * 1.05]), (0, 0, 0), (.134, .028, .134)), .014)


def visor(P): q = P - V(-.018, 1.70, 0); y = q[:, 1] + .42 * (q[:, 0] - .09); r = np.hypot((q[:, 0] - .035) * .95, q[:, 2] * 1.02); return np.maximum(np.maximum(r - .108, .075 - q[:, 0]), np.abs(y + .010) - .004)


def backpack(P):
    d = rbox(P, (-.215, 1.245, 0), (.075, .205, .140), .045); d = smin(d, rbox(P, (-.292, 1.18, 0), (.022, .105, .105), .02), .012); s = np.full(len(P), 9.); pts = [(-.165, 1.415, .080), (-.045, 1.500, .090), (.080, 1.452, .096), (.152, 1.31, .104), (.140, 1.16, .125), (.03, 1.08, .195), (-.13, 1.075, .17)]
    for a, b in zip(pts[:-1], pts[1:]): s = np.minimum(s, rcone(np.column_stack([P[:, 0], P[:, 1], np.abs(P[:, 2])]), a, b, .017, .017))
    return np.minimum(d, s)


def crossbag(P):
    s = np.full(len(P), 9.); pts = [(-.02, 1.488, -.095), (.122, 1.38, -.06), (.170, 1.22, .03), (.152, 1.05, .12), (.06, .96, .205), (-.08, .97, .19), (-.140, 1.08, .10), (-.150, 1.25, -.01), (-.11, 1.42, -.08), (-.02, 1.488, -.095)]
    for a, b in zip(pts[:-1], pts[1:]): s = np.minimum(s, rcone(P, a, b, .010, .010))
    return np.minimum(s, rbox(P, (-.02, .90, .232), (.115, .080, .038), .022))


def phone(P):
    """오른손에 쥔 휴대폰. 손바닥 쪽."""
    a, b = JOINTS["handR"], TIPS["handR"]; u = (b - a) / np.linalg.norm(b - a); f = V(1, 0, 0) - u * u[0]; f /= np.linalg.norm(f); n = np.cross(f, u); n = n if n[2] < 0 else -n; q = P - (a + u * .105 + n * .024); return rbox(np.column_stack([q @ u, q @ f, q @ n]), (0, 0, 0), (.074, .036, .0042), .004)


def epaulets(P): return rbox(np.column_stack([P[:, 0] + .012, P[:, 1] - 1.4475 + (np.abs(P[:, 2]) - .13) * .30, np.abs(P[:, 2]) - .130]), (0, 0, 0), (.028, .0075, .052), .006)


# 사람마다: 이름, 성별, 윗옷, 바지, 머리, 가방, 신, 앉는 원형인지. 무늬(style)는 셰이더가 윗옷에 그린다: 0 민무늬, 1 지퍼, 2 열린 앞섶, 3 단추, 4 제복
PEOPLE = [
    dict(name="hoodie_m", fem=0, wear="hoodie", cut="straight", hair="short", bag="back", shoe="sneaker", style=0),
    dict(name="jacket_m", fem=0, wear="jacket", cut="slim", hair="short", bag=None, shoe="sneaker", style=2),
    dict(name="uniform_m", fem=0, wear="shirt", cut="straight", hair="cap", bag=None, shoe="leather", style=4),
    dict(name="shirt_m", fem=0, wear="shirt", cut="straight", hair="crop", bag=None, shoe="leather", style=3),
    dict(name="coat_f", fem=1, wear="coat", cut="slim", hair="long", bag="cross", shoe="sneaker", style=2),
    dict(name="hoodie_f", fem=1, wear="hoodie", cut="wide", hair="pony", bag="back", shoe="sneaker", style=1),
    dict(name="uniform_f", fem=1, wear="shirt", cut="straight", hair="bun", bag=None, shoe="leather", style=4),
    dict(name="knit_f", fem=1, wear="knit", cut="straight", hair="bob", bag="cross", shoe="sneaker", style=0),
]
TORSO = ["hips", "spine", "chest"]; ARMS = ["armR", "foreR", "armL", "foreL"]; LEGS = ["thighR", "shinR", "thighL", "shinL"]


def parts(q, seed):
    """[(종류, 거리 함수, 상자, 눈금, 붙는 뼈, 삼각형 몫, 고정색)]"""
    fem = q["fem"]; out = [("skin", head(fem), ((-.13, 1.42, -.10), (.14, 1.76, .10)), .0065, ["head", "neck", "chest"], .24, None), ("hair", hair("cap" if q["hair"] == "cap" else q["hair"], seed), ((-.22, 1.28, -.125), (.13, 1.79, .125)), .0075, ["head"] if q["hair"] not in ("long", "pony") else ["head", "neck", "chest"], .15, None)]
    hands = mirror(hand)
    if q["wear"] == "tee": g = hands; hands = lambda P: np.minimum(g(P), mirror(lambda Q: np.minimum(rcone(Q, JOINTS["armR"], JOINTS["foreR"], .045, .040), rcone(Q, JOINTS["foreR"], JOINTS["handR"], .040, .027)))(P))
    out += [("skin", hands, ((-.09, .70, -.46), (.12, .96 if q["wear"] != "tee" else 1.4, .46)), .0055, ["foreR", "handR", "foreL", "handL"] + (["armR", "armL"] if q["wear"] == "tee" else []), .14, None), ("shoe", mirror(shoe(q["shoe"])), ((-.12, -.01, -.16), (.21, .15, .16)), .007, ["footR", "toeR", "footL", "toeL"], .08, None)]
    out += [("bottom", trousers(q["cut"], fem, seed), ((-.20, .02, -.30), (.20, 1.05, .30)), .0105, ["hips", "spine", *LEGS], .17, None), ("top", top(q["wear"], fem, seed + 5), ((-.24, .46, -.46), (.24, 1.56, .46)), .0105, TORSO + ARMS + ["thighR", "thighL"], .30, None)]
    if q["bag"] == "back": out.append(("bag", backpack, ((-.34, 1.0, -.26), (.19, 1.53, .26)), .0105, ["chest", "spine"], .10, None))
    if q["bag"] == "cross": out.append(("bag", crossbag, ((-.19, .79, -.16), (.19, 1.52, .30)), .0085, ["hips", "spine", "chest"], .10, None))
    if q["hair"] == "cap": out += [("plain", cap, ((-.18, 1.64, -.16), (.15, 1.80, .16)), .0075, ["head"], .06, (.80, .81, .80)), ("plain", visor, ((.03, 1.62, -.13), (.16, 1.75, .13)), .005, ["head"], .02, (.012, .012, .014))]
    if q["style"] == 4: out.append(("plain", epaulets, ((-.06, 1.42, -.21), (.05, 1.53, .21)), .006, ["chest"], .02, (.012, .015, .03)))
    return out


def weights(P, bones):
    """정점마다 가까운 뼈 넷의 번호와 무게. 뼈의 살 두께 안쪽은 거리 0으로 보고, 두 뼈에서 같은 거리인 관절 둘레에서 부드럽게 섞인다."""
    D = np.stack([np.maximum(0, rcone(P * [1, 1, .62 if b in TORSO else 1], JOINTS[b] * [1, 1, .62 if b in TORSO else 1], TIPS[b] * [1, 1, .62 if b in TORSO else 1], 0, 0) - FLESH[b.rstrip("RL") if b not in FLESH else b] * (.35 if b not in TORSO else 1)) for b in bones], 1); W = np.exp(-(D - D.min(1, keepdims=True)) / .016)
    # 허벅지 아래에서는 제 쪽 다리만 따른다. 윗옷의 밑단도 허벅지를 따라야 바지가 뚫고 나오지 않는다
    for i, b in enumerate(bones):
        if b[-1] in "RL" and b[:-1] in ("thigh", "shin", "foot", "toe"): W[(P[:, 1] < .80) & (P[:, 2] * (1 if b[-1] == "R" else -1) < 0) & (P[:, 1] < (.80 if "shinR" in bones or "footR" in bones else 0)), i] = 0
    # 몸통끼리는 높이로 섞는다. 옆구리의 점은 세 뼈에서 비슷하게 멀어 거리로는 갈리지 않는다
    t = [i for i, b in enumerate(bones) if b in TORSO]
    if len(t) > 1: y = np.array([(JOINTS[bones[i]][1] + TIPS[bones[i]][1]) / 2 for i in t]); s = W[:, t].sum(1); g = np.exp(-np.abs(P[:, 1:2] - y) / .035); W[:, t] = g / g.sum(1, keepdims=True) * s[:, None]
    o = np.argsort(-W, 1)[:, :4]; w = np.take_along_axis(W, o, 1); w = np.where(w < .03, 0, w); w /= w.sum(1, keepdims=True); I = np.array([BONES.index(b) for b in bones])[o]
    if w.shape[1] < 4: k = 4 - w.shape[1]; w = np.pad(w, ((0, 0), (0, k))); I = np.pad(I, ((0, 0), (0, k)))
    return I.astype("u1"), w


def surface(f, box, step):
    lo, hi = np.array(box, float); ax = [np.arange(a, b + step, step) for a, b in zip(lo, hi)]; G = np.stack(np.meshgrid(*ax, indexing="ij"), -1).reshape(-1, 3); d = f(G).reshape([len(a) for a in ax]); v, t, _, _ = marching_cubes(d, 0.); return lo + v * step, t


def normals(f, P, e=.004): g = np.stack([f(P + d) - f(P - d) for d in np.eye(3) * e], 1); return g / np.maximum(np.linalg.norm(g, axis=1, keepdims=True), 1e-9)


def simplify(jobs, root):
    """[(정점, 법선, 삼각형, 목표 삼각형 수)] -> 줄인 삼각형들"""
    with tempfile.TemporaryDirectory() as t:
        a, b = Path(t) / "in", Path(t) / "out"; a.write_bytes(b"".join(np.array([len(P), len(T) * 3, n * 3], "<u4").tobytes() + P.astype("<f4").tobytes() + N.astype("<f4").tobytes() + T.astype("<u4").tobytes() for P, N, T, n in jobs)); subprocess.run(["node", str(root / "scripts/simplify.mjs"), str(a), str(b)], check=True, cwd=root); u = np.frombuffer(b.read_bytes(), "<u4"); out, i = [], 0
    for _ in jobs: n = u[i]; out.append(u[i + 1:i + 1 + n].reshape(-1, 3)); i += 1 + n
    return out


def build(i, budgets, root, extra=()):
    """사람 하나. budgets = 단계마다의 삼각형 수. 반환: 단계마다 (자리, 법선, 색과 가림, 종류, 뼈, 무게, 삼각형)"""
    q = PEOPLE[i]; L = parts(q, 40 + i * 3) + list(extra); S = [(k, f, *surface(f, box, step), bones, share, color) for k, f, box, step, bones, share, color in L]; every = [f for _, f, *_ in L]; total = sum(s[5] for s in S); jobs = []; N = [normals(f, P) for _, f, P, *_ in S]
    for n in budgets: jobs += [(P, Nv, T, max(8, int(n * share / total))) for (_, _, P, T, _, share, _), Nv in zip(S, N)]
    small = simplify(jobs, root); out = []
    for l in range(len(budgets)):
        A = [[] for _ in range(7)]; base = 0
        for (kind, f, P, _, bones, _, color), Nv, T in zip(S, N, small[l * len(S):(l + 1) * len(S)]):
            if not len(T): continue
            v, inv = np.unique(T, return_inverse=True); p, nv = P[v], Nv[v]; ao = np.ones(len(p))
            for h, w in ((.02, .30), (.05, .30), (.10, .28)): ao -= w * np.clip(1 - np.min([g(p + nv * h) for g in every], 0) / h, 0, 1)      # 옷과 몸이 서로 가리는 정도(겨드랑이, 턱 밑, 가랑이)
            I, w = weights(p, bones); c = np.tile(color or (1., 1., 1.), (len(p), 1)); style = q["style"] if kind == "top" else 0
            for a, b in zip(A, (p, nv, np.column_stack([c, np.clip(ao, .25, 1)]), np.tile([KIND[kind], style], (len(p), 1)), I, w, inv.reshape(-1, 3) + base)): a.append(b)
            base += len(p)
        out.append([np.concatenate(a) for a in A])
    return q, out
