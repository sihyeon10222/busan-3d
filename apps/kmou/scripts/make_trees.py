"""이 앱의 나무 원형을 만든다: 잎 그림, 나무껍질 그림, 가지와 잎 뭉치의 형상. 처음에는 부산 3D의 원형을 가져다 썼는데, 막대기 같은 줄기와 큰 잎 카드가 눈높이에서 드러나 새로 만들었다.

실행: ../.venv/bin/python -I scripts/make_trees.py [leaf|bark|mesh ...]   (아무것도 안 쓰면 차례로 전부. 1분 안쪽)   다음: node scripts/pack.mjs vegetation trees, build_trees.py
쓰는 것: public/data/vegetation/{leaf,leaf_s,leaf_id,leaf_id_s,bark,bark_s}.webp, work/raw/vegetation/{trees,trees_near}.raw, work/raw/vegetation/protos.npz(build_trees.py가 수관의 폭을 잰다)
그림 형식: 채널을 세로로 쌓은 회색 그림. 색 압축이 채널을 섞지 않고, 브라우저가 알파를 곱하며 색을 잃지도 않는다.
  leaf    밝기(평균 0.5), 법선 x, 법선 y, 불투명도      leaf_id  잎마다 다른 값, 단풍이 먼저 드는 정도(절반 크기)
  bark    밝기, 법선 x, 법선 y, 골의 어두움. 네 층(곰솔, 벚, 매끈한 것, 골진 것)이 그 안에서 가로로 나란하다. 한 층이 0.8 x 1.6m
형상은 삼각형이 아니라 앱(features/vegetation/lib/tree-shape.ts)이 펼칠 재료로 담는다. 파일이 십분의 일로 준다.
  c_a i16x4 = 잎 카드의 가운데(mm), 카드 한 변(mm)   c_b i8x4 = 가지가 뻗은 쪽(x, z를 접은 팔면체 둘), 카드의 앞(둘)   c_c u8x4 = 그림 칸 + 뒤집기 32, 하늘 보임, 임의 값, 가지마다의 박자
  b_a i16x4 = 가지 마디의 자리(mm), 반지름(0.1mm)   b_b u8x4 = 가지의 첫 마디면 1, 하늘 보임, 가지마다의 박자, 0
원형마다 세 단계다: 눈앞(near, trees_near.raw, 높음과 최고만 받는다), 가까이(mid), 멀리(far). 그보다 먼 나무는 앱이 이 형상을 여러 방향에서 찍어 그림으로 쓴다.
가지 폭(m)과 그림 한가운데의 높이는 머리말의 views에 적는다(bake_shade.py와 앱이 읽는다).
"""
import json
import sys
import time
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

sys.path[:0] = [str(Path(__file__).resolve().parent / d) for d in ("lib", "kit")]
import numpy as np
from PIL import Image
from scipy import ndimage as ni
import growth as g
import leaves as lv
from webfmt import OUT, RAW, Writer

unit = g.unit; VEG = OUT / "vegetation"; CELL, BARK = 512, 512
# 벚은 로드뷰에서 본 어린 가로수다(키 5m쯤, 허리께에서 갈라지고 잎이 반쯤 졌다). pine_d는 뜰에서 가꾼 구름꼴 소나무
# 원형: 이름, 자라는 법, 잎 칸(눈앞, 가까이), 껍질 층, 눈앞의 카드 수, 가까이의 카드 수, 멀리의 카드 수, 잎이 눕는 정도(1 = 하늘을 본다)
P = lambda f, *a, **k: (f, a, k)
PROTOS = [
    ("pine_a", P(g.pine, 9.0, 2.7, 4.2, .13, girth=.155, pads=16), ((7, 15), (13,)), 0, 2100, 440, 230, .75), ("pine_b", P(g.pine, 8.2, 2.9, 3.4, .24, girth=.150, pads=15, crook=.075), ((7, 15), (13,)), 0, 2100, 440, 230, .75),
    ("pine_c", P(g.pine, 9.6, 2.3, 5.2, .07, girth=.145, pads=14), ((7, 15), (13,)), 0, 1900, 400, 215, .75), ("pine_d", P(g.pine, 4.7, 1.9, 1.25, .20, girth=.120, pads=8, crook=.11), ((7, 15), (13,)), 0, 2100, 440, 230, .75),
    ("cherry_a", P(g.vase, 5.2, 2.5, .95, 3, .90, 1.95, n=1500, droop=.04, girth=.112), ((0, 1), (1, 0)), 1, 1050, 620, 300, .45), ("cherry_b", P(g.vase, 4.7, 2.2, .80, 2, 1.0, 1.90, n=1200, droop=.04, girth=.104), ((0, 1), (1, 0)), 1, 790, 480, 240, .45),
    ("cherry_c", P(g.vase, 5.6, 2.6, 1.05, 4, .80, 2.0, n=1600, droop=.03, girth=.118), ((0, 1), (1, 0)), 1, 930, 560, 270, .45),
    ("zelkova_a", P(g.vase, 7.6, 3.4, 2.15, 6, .62, 2.80, low=.55, n=4000, girth=.155), ((2,), (9,)), 2, 1900, 520, 250, .55), ("zelkova_b", P(g.vase, 7.2, 3.6, 2.0, 5, .72, 2.75, low=.55, n=4000, girth=.150), ((2,), (9,)), 2, 1900, 520, 250, .55),
    ("zelkova_c", P(g.vase, 8.0, 3.1, 2.3, 7, .52, 2.85, low=.58, n=3800, girth=.150), ((2,), (9,)), 2, 1800, 500, 245, .55),
    ("ginkgo_a", P(g.spire, 8.4, 2.1, 2.7), ((3,), (10,)), 3, 1300, 400, 200, .35), ("ginkgo_b", P(g.spire, 7.9, 2.3, 2.6, whorl=.46), ((3,), (10,)), 3, 1300, 400, 200, .35),
    ("evergreen_a", P(g.dome, 7.0, 3.0, 1.5), ((4,), (11,)), 2, 1700, 500, 245, .5), ("evergreen_b", P(g.dome, 6.2, 2.7, 1.2), ((4,), (11,)), 2, 1500, 460, 230, .5), ("evergreen_c", P(g.dome, 7.8, 2.8, 2.0, lump=.33), ((4,), (11,)), 2, 1600, 470, 235, .5),
    ("oak_a", P(g.vase, 7.6, 2.7, 3.0, 3, .62, 3.0, low=.40, n=3000, girth=.130), ((6,), (12,)), 3, 1500, 460, 230, .5), ("oak_b", P(g.vase, 7.0, 3.0, 2.4, 4, .75, 2.5, low=.42, n=3000, girth=.130), ((6,), (12,)), 3, 1500, 460, 230, .5), ("oak_c", P(g.vase, 8.4, 2.5, 3.5, 3, .50, 3.6, low=.42, n=3000, girth=.125), ((6,), (12,)), 3, 1400, 430, 215, .5),
    ("shrub_a", P(g.dome, 2.1, 1.35, .15, n=900, girth=.030, stems=6, lump=.2), ((5, 4), (11,)), 2, 420, 90, 34, .5), ("shrub_b", P(g.dome, 1.6, 1.15, .1, n=700, girth=.024, stems=7, lump=.3), ((6, 5), (12,)), 3, 340, 76, 30, .5),
    ("hedge_a", None, ((5,), (14,)), 2, 330, 64, 0, 0), ("hedge_b", None, ((5,), (14,)), 2, 330, 64, 0, 0), ("hedge_c", None, ((5,), (14,)), 2, 330, 64, 0, 0),
]
NAMES = [p[0] for p in PROTOS]
HEDGE = (1.0, .82, .72)      # 산울타리 한 토막의 길이(x), 높이, 폭(m). build_trees.py가 줄지어 잇는다


def stack(A, name, q):
    k = np.concatenate([A[..., i] for i in range(A.shape[-1])], 0); VEG.mkdir(parents=True, exist_ok=True); p = VEG / f"{name}.webp"; Image.fromarray(np.clip(np.round(k * 255), 0, 255).astype("u1")).convert("RGB").save(p, quality=q, method=6); return p.stat().st_size // 1024


half = lambda A: A.reshape(A.shape[0] // 2, 2, A.shape[1] // 2, 2, -1).mean((1, 3))
def halve(A):
    """잎 그림을 절반으로. 빈 화소의 값이 섞이지 않게 불투명도로 무게를 준다."""
    a = half(A[..., 3:4]); o = half(A * A[..., 3:4]) / np.maximum(a, 1e-6); o = np.where(a > .004, o, half(A)); o[..., 3:4] = a; return o


def leaf():
    with ProcessPoolExecutor(4) as ex: C = list(ex.map(lv.plate, range(16), [CELL] * 16))
    A = np.zeros((CELL * 4, CELL * 4, 6), "f4")
    for i, (c, *_) in enumerate(C): y, x = i // 4, i % 4; A[y * CELL:(y + 1) * CELL, x * CELL:(x + 1) * CELL] = c
    B = halve(A); D = halve(B); print("잎", stack(A[..., :4], "leaf", 86), stack(B[..., :4], "leaf_s", 80), stack(B[..., 4:], "leaf_id", 60), stack(D[..., 4:], "leaf_id_s", 55), "KB"); (RAW / "vegetation").mkdir(parents=True, exist_ok=True); (RAW / "vegetation/cells.json").write_text(json.dumps([dict(size=s, root=b, fill=float(c[..., 3].mean())) for c, s, b in C]))


def bark():
    with ProcessPoolExecutor(4) as ex: B = list(ex.map(lv.bark, range(4), [BARK] * 4))
    A = np.concatenate(B, 1); print("껍질", stack(A, "bark", 80), stack(half(A), "bark_s", 76), "KB")


# ---------- 형상
def oct8(v):
    """방향을 팔면체에 펴서 바이트 둘로."""
    v = unit(v); v = v / np.abs(v).sum(1, keepdims=True); p = v[:, [0, 2]]; f = v[:, 1] < 0; s = np.where(p >= 0, 1., -1.); p = np.where(f[:, None], (1 - np.abs(p[:, ::-1])) * s, p); return np.round(p * 127).clip(-127, 127).astype("i1")


def seen(at, X, area, q=.4):
    """수관 속의 한 점에서 하늘이 보이는 정도(0~1). 잎 넓이를 칸에 모아 두고 위쪽 반구로 광선을 쏘아 막히는 양을 더한다."""
    lo = at.min(0) - 1.2; n = np.ceil((at.max(0) + 1.2 - lo) / q).astype(int); D = np.zeros(n); np.add.at(D, tuple(((at - lo) / q).astype(int).T), .5 * area / q ** 3); D = ni.gaussian_filter(D, .7); m = 48; i = np.arange(m) + .5; y = i / m; a = i * 2.399963; h = np.sqrt(1 - y * y); W = np.column_stack([h * np.cos(a), y, h * np.sin(a)]); w = y + .35; tau = np.zeros((len(X), m))
    for t in np.arange(.2, 6., q * .75): G = ((X[:, None] + W[None] * t - lo) / q).astype(int); ok = ((G >= 0) & (G < n)).all(-1); G = G.clip(0, n - 1); tau += np.where(ok, D[G[..., 0], G[..., 1], G[..., 2]], 0) * q * .75
    return (np.exp(-tau) * w).sum(1) / w.sum()


def spread(X, n, r):
    """서로 떨어진 점 n개를 고른다. 뭉치의 윤곽이 적은 수로도 남는다."""
    i = [int(r.integers(len(X)))]; D = ((X - X[i[0]]) ** 2).sum(1)
    while len(i) < min(n, len(X)): j = int((D * r.uniform(.5, 1, len(X))).argmax()); i.append(j); D = np.minimum(D, ((X - X[j]) ** 2).sum(1))
    return np.array(i)


def facing(U, out, flat, r):
    """가지 방향 U에 수직이면서 하늘(flat)과 수관 바깥(out)을 보는 카드의 앞."""
    N = flat * np.array([0, 1., 0]) + (1 - flat) * out + r.normal(0, .42, U.shape); N -= (N * U).sum(1)[:, None] * U; return unit(N)


def twigs(T, n, kind, flat, clear, r):
    """잔가지마다 잎 뭉치를 단다. 반환: 뿌리 자리, 뻗은 쪽, 앞."""
    P, up = T.P, T.up; reach = .26 if kind == "pine" else .62; m = (T.far < reach) & (up >= 0) & (T.R < .02); i = np.flatnonzero(m); D = unit(P[i] - P[up[i]]); w = np.where(T.kids[i] == 0, 2.2, 1.); j = np.r_[np.flatnonzero(T.kids[i] == 0), r.choice(len(i), n * 3, p=w / w.sum())]; j = np.r_[j[:n] if (T.kids[i] == 0).sum() >= n else j[: (T.kids[i] == 0).sum()], j[(T.kids[i] == 0).sum():]][:n] if (T.kids[i] == 0).sum() < n else r.permutation(np.flatnonzero(T.kids[i] == 0))[:n]
    at, d, tip = P[i][j], D[j], T.kids[i][j] == 0; c = np.array([P[i][:, 0].mean(), np.quantile(P[i][:, 1], .3), P[i][:, 2].mean()]); out = unit(at - c); s = unit(r.normal(size=d.shape)); s = unit(s - (s * d).sum(1)[:, None] * d); a = np.where(tip, r.uniform(0, .5, len(d)), r.uniform(.6, 1.15, len(d)))[:, None]; U = unit(d * np.cos(a) + s * np.sin(a) + out * .25 + [0, .22 if kind != "pine" else .55, 0]); at = at + d * r.uniform(-.06, .02, (len(d), 1)); return at, U, facing(U, out, flat, r), out


def cards(at, U, N, out, cells, scale, C, r):
    """뿌리 자리와 방향에서 카드로: 그림 속 가지의 밑동이 뿌리 자리에 오게 가운데를 옮긴다."""
    cell = np.array(cells)[r.integers(0, len(cells), len(at))]; s = np.array([C[c]["size"] for c in cell]) * scale * r.uniform(.82, 1.16, len(at)); flip = r.integers(0, 2, len(at)); B = np.cross(U, N); root = np.array([C[c]["root"] for c in cell]); x = np.where(flip, 1 - root[:, 0], root[:, 0]) - .5; mid = at - U * ((root[:, 1] - .5) * s)[:, None] - B * (x * s)[:, None]; return mid, s, cell + 32 * flip


def low_ok(mid, s, U, clear):
    """길가의 나무: 카드가 비워 둘 높이 아래로 내려오지 않는다."""
    return mid[:, 1] - s * .5 * (np.abs(U[:, 1]) * .8 + .35) > clear


def tree(i):
    name, (f, a, k), (c0, c1), layer, n0, n1, n2, flat = PROTOS[i]; r = np.random.default_rng(4100 + i * 17); T = f(r, *a, **k); kind = name.split("_")[0]; C = json.loads((RAW / "vegetation/cells.json").read_text()); clear = {"cherry": 1.95, "zelkova": 2.62, "ginkgo": 2.5}.get(kind, .05)
    at, U, N, out = twigs(T, n0, kind, flat, clear, r); lods = []
    # 가까이와 멀리: 잔가지 뭉치를 묶어 큰 가지 그림 한 장으로 바꾼다. 같은 자리에서 골라야 단계가 바뀔 때 윤곽이 튀지 않는다
    big = C[c1[0]]["size"]
    def bough(n, scale):
        q = spread(at, n, r); d2 = ((at[q][:, None] - at[None]) ** 2).sum(-1); own = d2.argmin(0); u = np.zeros((len(q), 3)); np.add.at(u, own, U); m = np.zeros((len(q), 3)); np.add.at(m, own, at); m /= np.bincount(own, minlength=len(q))[:, None]; u = unit(unit(u) + out[q] * .35 + r.normal(0, .25, u.shape)); s = big * scale; base = m - u * s * .44; return base, u, facing(u, out[q], flat, r), out[q]
    for (p, u, n, o), cells, scale in (((at, U, N, out), c0, .86 if kind == "pine" else .52 if kind == "cherry" else 1.), (bough(n1, .62 if kind != "pine" else .70), c1, .62 if kind != "pine" else .70), (bough(n2, .80 if kind != "pine" else .86), c1, .80 if kind != "pine" else .86)):
        if kind == "cherry" and cells is c1: scale *= 1.1      # 성긴 수관에 큰 가지 그림을 줄여 달면 잎이 2cm로 뭉개져 색종이로 보인다. 멀리서도 잔가지 그림을 단다
        if kind in ("shrub",) and cells is c1: scale *= .62; p = p + u * big * scale * .27
        mid, s, cell = cards(p, u, n, o, cells, scale, C, r); ok = low_ok(mid, s, u, clear); area = np.array([C[c % 32]["fill"] for c in cell]) * s * s; lods.append([x[ok] for x in (mid, s, u, n, cell, area)])
    L = lods[0]; ref = float(L[5].mean()); out_ = []
    for (mid, s, u, n, cell, area), cells_, core in zip(lods, (c0, c1, c1), (0, .16, .26)):      # 큰 가지 카드는 한 장이 잎 수백 장이라, 카드마다 색이 튀면 커다란 잎 하나로 보인다. 멀리서는 겉에 가려 보이지 않는 한가운데의 카드를 뺀다(겹친 잎이 그리는 값의 대부분이다)
        sky = seen(L[0], mid + u * (s * .2)[:, None], ref); ok = sky >= np.quantile(sky, core if kind != "shrub" else 0); mid, s, u, n, cell, sky = (x[ok] for x in (mid, s, u, n, cell, sky)); rnd = r.random(len(mid)); rnd = rnd if cells_ is c0 else .5 + (rnd - .5) * .45; b = phase(T, mid); out_.append(dict(a=np.column_stack([mid * 1000, s * 1000]).round().astype("i2"), b=np.column_stack([oct8(u), oct8(n)]), c=np.column_stack([cell, np.round(sky * 255), np.round(rnd * 255), b]).astype("u1")))
    bones = []
    for thin, tol in ((.0065 if kind != "pine" else .008, .012), (.022, .035), (.05 if "shrub" not in name else .02, .09)):
        A, B = [], []; thin = min(thin, float(np.sort(T.R)[-12]) * .55)
        for c in T.chains(thin):
            p, q = T.P[c].copy(), T.R[c].copy()
            if T.up[c[0]] >= 0 or len(A): q[0] = min(q[0], q[1] * 1.35)
            j = g.simplify(p, q, tol); p, q = p[j], q[j]; A.append(np.column_stack([p * 1000, q * 10000])); B.append(np.column_stack([np.r_[1, np.zeros(len(j) - 1)], np.zeros(len(j)), np.zeros(len(j)), np.zeros(len(j))]))
        A, B = np.concatenate(A), np.concatenate(B); X = A[:, :3] / 1000; B[:, 1] = np.round(seen(L[0], X, ref) * 255); B[:, 2] = phase(T, X); bones.append((A.round().clip(-32767, 32767).astype("i2"), B.astype("u1")))
    return dict(cards=out_, bones=bones, layer=layer)


def phase(T, X):
    """원줄기에서 갈라진 큰 가지마다 다른 박자(0~255). 바람에 가지가 따로 논다. 0은 원줄기."""
    from scipy.spatial import cKDTree
    main = T.tips > .55 * T.tips[0]; own = np.zeros(len(T.P), int)
    for i in range(1, len(T.P)): own[i] = 0 if main[i] else (own[T.up[i]] or 1 + i * 97 % 254)
    return own[cKDTree(T.P).query(X)[1]]


def hedge(i):
    """네모로 깎은 산울타리 한 토막. 겉은 잎 달린 햇가지, 밑은 성긴 줄기."""
    name, _, (c0, c1), layer, n0, n1, _, _ = PROTOS[i]; r = np.random.default_rng(4100 + i * 17); C = json.loads((RAW / "vegetation/cells.json").read_text()); L, H, W = HEDGE
    def shell(n, k):
        top = L * W; side = L * H * .92; w = np.array([top * 1.25, side, side]); f = r.choice(3, n, p=w / w.sum()); x = (np.arange(n) + r.random(n)) / n * L - L / 2; r.shuffle(x); z = r.uniform(-W / 2, W / 2, n) * .97; y = .07 + r.beta(1.0, 1.05, n) * (H - .07); d = np.where((f == 0)[:, None], np.column_stack([x, np.full(n, H) + r.normal(0, .012, n), z]), np.column_stack([x, y, np.where(f == 1, 1, -1) * (W / 2 + r.normal(0, .012, n))])); N = np.where((f == 0)[:, None], [0, 1., 0], np.column_stack([np.zeros(n), np.full(n, .12), np.where(f == 1, 1., -1.)])); return d, unit(N + r.normal(0, .30 * k, (n, 3))), f
    lods = []
    for n, cells, size, k in ((n0, c0, .27, 1.), (n1, c1, .52, .55), (26, c1, .74, .2)):
        d, N, f = shell(n, k); U = r.normal(0, .55, (n, 3)) + np.where((f == 0)[:, None], 0, [0, .9, 0]); U = unit(U - (U * N).sum(1)[:, None] * N); s = size * r.uniform(.85, 1.15, n); mid = d - N * (.035 if n == n0 else .02) - unit(N) * 0; cell = np.array(cells)[r.integers(0, len(cells), n)] + 32 * r.integers(0, 2, n); sky = np.where(f == 0, .92, .34 + .40 * (d[:, 1] / H)); deep = np.arange(n) % 5 == 0; mid = mid - N * np.where(deep, r.uniform(.10, .22, n), 0)[:, None]; sky = np.where(deep, .10, sky); lods.append(dict(a=np.column_stack([mid * 1000, s * 1000]).round().astype("i2"), b=np.column_stack([oct8(U), oct8(N)]), c=np.column_stack([cell, np.round(sky * 255), np.round(r.random(n) * 255), r.integers(1, 255, n)]).astype("u1")))
    A, B = [], []
    for _ in range(9): x, z = r.uniform(-.48, .48) * L, r.uniform(-.3, .3) * W; q = np.array([[x, -.05, z], [x + r.normal(0, .02), .16, z + r.normal(0, .02)], [x + r.normal(0, .08), .42, z + r.normal(0, .08)]]); A.append(np.column_stack([q * 1000, [90, 75, 40]])); B.append(np.array([[1, 60, 0, 0], [0, 50, 0, 0], [0, 30, 0, 0]]))
    A, B = np.concatenate(A).round().astype("i2"), np.concatenate(B).astype("u1"); return dict(cards=lods, bones=[(A, B), (A[:9], B[:9]), (A[:3], B[:3])], layer=layer)


def one(i): return hedge(i) if PROTOS[i][1] is None else tree(i)


def mesh():
    with ProcessPoolExecutor(4) as ex: X = list(ex.map(one, range(len(PROTOS))))
    rows = []
    for name, x in zip(NAMES, X):
        a = np.concatenate([x["cards"][0]["a"], x["cards"][1]["a"]]).astype("f8") / 1000; e = a[:, 3] * .5; hi = float((a[:, 1] + e * .8).max()); c = hi / 2; R = float(max(np.sqrt(a[:, 0] ** 2 + a[:, 2] ** 2 + (a[:, 1] - c) ** 2).max() + e.mean(), c * 1.02)); rows.append(dict(name=name, center=round(c, 3), radius=round(R, 3)))
    for file, lods in (("trees", (1, 2)), ("trees_near", (0,))):
        W = Writer(kind=file, names=NAMES, layer=[x["layer"] for x in X], views=dict(rows=rows, row=list(range(len(rows)))), hedge=HEDGE); M, c, b = [], [], []; c0 = b0 = 0
        for l in lods:
            for i, x in enumerate(X): q, (A, B) = x["cards"][l], x["bones"][l]; M.append(dict(kind=i, lod=l, c0=c0, cn=len(q["a"]), b0=b0, bn=len(A))); c.append(q); b.append((A, B)); c0 += len(q["a"]); b0 += len(A)
        W.meta["lods"] = M; [W.add(f"c_{k}", np.concatenate([q[k] for q in c])) for k in "abc"]; W.add("b_a", np.concatenate([q[0] for q in b])).add("b_b", np.concatenate([q[1] for q in b])); W.save(RAW / f"vegetation/{file}.raw"); print(file, "카드", c0, "가지 마디", b0)
    np.savez_compressed(RAW / "vegetation/protos.npz", names=np.array(NAMES), **{f"{n}_{k}": v for n, x in zip(NAMES, X) for k, v in dict(cards=np.concatenate([q["a"] for q in x["cards"]]), bones=x["bones"][0][0]).items()}); print({n: (r["center"], r["radius"], len(x["cards"][0]["a"]), len(x["bones"][0][0]), len(x["bones"][1][0]), len(x["bones"][2][0])) for n, r, x in zip(NAMES, rows, X)})


if __name__ == "__main__":
    STEP = dict(leaf=leaf, bark=bark, mesh=mesh)
    for k in sys.argv[1:] or STEP: t0 = time.time(); STEP[k](); print(k, round(time.time() - t0, 1), "초")
