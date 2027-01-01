"""잎이 달린 잔가지 그림(잎 그림판)과 나무껍질 그림을 그린다. 남의 그림을 쓰지 않는다: 잎 한 장 한 장을 휜 면으로 세우고 위에서 내려다본 모습을 화소로 옮긴다.

그림판은 4 x 4칸이다. 잔가지(sprig, 폭 0.5m 안팎)는 눈앞의 잎, 큰 가지(bough, 폭 1.2m 안팎)는 몇십 m 밖의 잎이 쓴다. 두 칸의 잎은 실제 크기가 같다.
칸마다 화소에 담는 값: 밝기(평균 0.5), 법선 x, 법선 y, 불투명도 | 잎마다 다른 값, 단풍이 먼저 드는 자리
"""
import numpy as np
from scipy import ndimage as ni

GRID, SS = 4, 4
# 수종마다: 잎의 꼴, 길이(m), 폭/길이, 마디 사이(m), 잎이 벌어지는 각, 늘어짐, 골(잎맥을 따라 접힘), 톱니
KIND = dict(
    cherry=dict(L=.082, asp=.50, gap=.021, open=.95, droop=.35, fold=.30, saw=.05, peak=.52),
    zelkova=dict(L=.052, asp=.44, gap=.0135, open=.85, droop=.12, fold=.22, saw=.12, peak=.42),
    ginkgo=dict(L=.062, asp=1.25, gap=.023, open=.80, droop=.10, fold=.10, saw=.03, peak=.5),
    evergreen=dict(L=.098, asp=.38, gap=.018, open=.80, droop=-.05, fold=.26, saw=.0, peak=.60),
    hedge=dict(L=.056, asp=.44, gap=.014, open=.72, droop=-.05, fold=.30, saw=.02, peak=.52),
    oak=dict(L=.105, asp=.42, gap=.023, open=.90, droop=.20, fold=.22, saw=.06, peak=.60),
    pine=dict(L=.092, asp=.021, gap=.0, open=.5, droop=.0, fold=.0, saw=.0, peak=.5),
)
CELLS = ["cherry", "cherry", "zelkova", "ginkgo", "evergreen", "hedge", "oak", "pine", "cherry+", "zelkova+", "ginkgo+", "evergreen+", "oak+", "pine+", "hedge+", "pine"]
unit = lambda v: v / (np.linalg.norm(v, axis=-1, keepdims=True) + 1e-9)


def turn(d, a, z=0.):
    """그림 면에서 a만큼 돌리고 앞뒤(z)로 기울인 방향."""
    c, s = np.cos(a), np.sin(a); return unit(np.array([d[0] * c - d[1] * s, d[0] * s + d[1] * c, d[2] * .5 + z]))


class Plate:
    """잎과 가지를 모아 한 칸의 그림으로 만든다. 자리의 단위는 m이고 다 모은 뒤 칸에 맞춘다."""
    def __init__(self, kind, r): self.k, self.r, self.T, self.A, self.n = kind, r, [], [], 0      # T = 삼각형의 자리(x, y, z), A = 꼭짓점마다의 t, s, 법선, 잎 번호(-1은 가지)

    def leaf(self, p, d, n, L):
        q, r = KIND[self.k], self.r; n = unit(n - d * (n @ d)); b = np.cross(n, d); self.n += 1; curl = q["droop"] * r.uniform(.3, 1.5) + r.normal(0, .12); fold = q["fold"] * r.uniform(.4, 1.6); w = q["asp"] * L * r.uniform(.88, 1.1)
        if self.k == "pine":
            e = p + d * L + n * L * r.normal(0, .08); s = b * L * q["asp"] * .5; m = unit(n + b * r.normal(0, .7)); self.quad(p - s, p + s, e + s * .55, e - s * .55, m, (0, 1)); return
        if self.k == "ginkgo":      # 부채꼴: 잎자루 끝에서 퍼지고 가운데가 살짝 갈라진다
            st = p + d * L * .45; self.line(p, st, .0011, .0009, -2); R, H = np.linspace(0, 1, 5), np.linspace(-1, 1, 11); g = np.array([[st + (d * np.cos(h * 1.05) + b * np.sin(h * 1.05)) * a * L * .72 * (1 - .22 * np.exp(-(h / .10) ** 2)) + n * (a * a * curl * L * .4 + .06 * L * np.sin(h * 7 + self.n) * a) for h in H] for a in R]); ts = np.array([[(a, h) for h in H] for a in R])
        else:
            t = np.linspace(0, 1, 9); pk = q["peak"]; f = np.where(t < pk, np.sin(np.pi / 2 * (t / pk) ** .8), np.cos(np.pi / 2 * (np.maximum(t - pk, 0) / (1 - pk)) ** 1.35)); f = np.maximum(f, .02); S = np.array([-1., -.5, 0, .5, 1.]); pet = .16 * L; self.line(p, p + d * pet, .0010, .0008, -2); p = p + d * pet
            g = np.array([[p + d * a * L * np.cos(curl * a * .8) - n * L * curl * a * a * .6 + b * s * w * .5 * h * np.cos(fold) + n * abs(s) * w * .5 * h * np.sin(fold) for s in S] for a, h in zip(t, f)]); ts = np.array([[(a, s) for s in S] for a in t])
        du, dv = np.gradient(g, axis=0), np.gradient(g, axis=1); N = unit(np.cross(du, dv)); h, m = g.shape[:2]; i = (np.arange(h - 1)[:, None] * m + np.arange(m - 1)).ravel(); F = np.concatenate([np.column_stack([i, i + 1, i + m]), np.column_stack([i + 1, i + m + 1, i + m])]); self.T.append(g.reshape(-1, 3)[F]); self.A.append(np.concatenate([ts.reshape(-1, 2), N.reshape(-1, 3), np.full((h * m, 1), self.n)], 1)[F])

    def quad(self, a, b, c, d, n, t, own=None):
        P = np.array([a, b, c, d]); A = np.column_stack([[t[0], t[0], t[1], t[1]], [-1, 1, 1, -1], np.tile(n, (4, 1)), np.full(4, self.n if own is None else own)]); F = [[0, 1, 2], [0, 2, 3]]; self.T.append(P[F]); self.A.append(A[F])

    def line(self, a, b, ra, rb, own=-1):
        d = unit(b - a); s = unit(np.cross(d, [0, 0, 1.])); self.quad(a - s * ra, a + s * ra, b + s * rb, b - s * rb, np.array([0, 0, 1.]), (0, 1), own)

    def draw(self, cell):
        """칸(cell 화소)에 그린다. 반환: 여섯 채널의 그림, 칸 한 변의 실제 길이(m), 아래 가운데(가지가 나온 자리)의 칸 안 자리."""
        T, A = np.concatenate(self.T), np.concatenate(self.A); lo, hi = T[..., :2].reshape(-1, 2).min(0), T[..., :2].reshape(-1, 2).max(0); size = float((hi - lo).max() / .965); mid = (lo + hi) / 2; S = cell * SS; X = (T[..., 0] - mid[0]) / size * S + S / 2; Y = S / 2 - (T[..., 1] - mid[1]) / size * S; Z = T[..., 2]
        zb = np.full((S, S), -9., "f4"); G = np.zeros((S, S, 6), "f4"); G[..., 5] = -9; saw, nid = KIND[self.k]["saw"], self.n
        for x, y, z, a in zip(X, Y, Z, A):
            x0, x1, y0, y1 = max(0, int(x.min())), min(S, int(x.max()) + 2), max(0, int(y.min())), min(S, int(y.max()) + 2)
            if x1 <= x0 or y1 <= y0: continue
            px, py = np.arange(x0, x1) + .5, (np.arange(y0, y1) + .5)[:, None]; D = (x[1] - x[0]) * (y[2] - y[0]) - (x[2] - x[0]) * (y[1] - y[0])
            if abs(D) < 1e-6: continue
            v = ((px - x[0]) * (y[2] - y[0]) - (x[2] - x[0]) * (py - y[0])) / D; w = ((x[1] - x[0]) * (py - y[0]) - (px - x[0]) * (y[1] - y[0])) / D; u = 1 - v - w; q = u * z[0] + v * z[1] + w * z[2]; ok = (u >= 0) & (v >= 0) & (w >= 0) & (q > zb[y0:y1, x0:x1])
            if saw and a[0, 5] > 0: t, s = (u * a[0, i] + v * a[1, i] + w * a[2, i] for i in (0, 1)); ok &= np.abs(s if self.k != "ginkgo" else t) < 1 - saw * ((t if self.k != "ginkgo" else s) * (13 if self.k != "zelkova" else 9) % 1)
            if ok.any(): zb[y0:y1, x0:x1][ok] = q[ok]; G[y0:y1, x0:x1][ok] = (u[..., None] * a[0] + v[..., None] * a[1] + w[..., None] * a[2])[ok]
        return self.shade(zb, G, cell, size, nid), size, ((0 - mid[0]) / size + .5, (0 - mid[1]) / size + .5)

    def shade(self, zb, G, cell, size, nid):
        t, s, n, own = G[..., 0], G[..., 1], G[..., 2:5], np.round(G[..., 5]).astype(int); on = own > -9; leaf = own > 0; r = np.random.default_rng(5); rnd = r.random(nid + 2); tone_ = r.normal(1, .13, nid + 2).clip(.6, 1.4); id_ = np.where(leaf, own, 0); n = unit(np.where((n[..., 2] < 0)[..., None], -n, n)); back = (G[..., 4] < 0) & leaf
        if self.k == "pine": tone = (.38 + 1.05 * t) * tone_[id_] * (1 + .2 * s)
        elif self.k == "ginkgo": tone = (1.02 - .10 * t) * (1 + .07 * np.sin(s * 60)) * tone_[id_]
        else:
            side = np.abs(np.sin((t * 1. - np.abs(s) * .22) * np.pi * 9)); rib = np.exp(-(s / .07) ** 2); vein = np.exp(-(side / .16) ** 2) * (1 - np.abs(s) ** 4); tone = tone_[id_] * (1 + .26 * rib + .10 * vein) * (1.02 - .10 * np.abs(s) ** 3 + .05 * np.sign(s)); n = unit(n + np.stack([s * 0, s * 0 + (np.cos((t - np.abs(s) * .22) * np.pi * 18) * .10) * leaf, s * 0], -1))
        tone = np.where(back, tone * 1.16, tone)      # 잎 뒷면은 더 밝고 뿌옇다
        # 겹친 잎의 아래쪽은 어둡다: 둘레의 가장 앞선 면보다 뒤에 있을수록 줄인다
        z = np.where(on, zb, np.nan); near = ni.maximum_filter(np.where(on, zb, -9), size=int(cell * SS * .012 / size) | 1); near = ni.uniform_filter(near, int(cell * SS * .016 / size) | 1); tone = tone * (1 - .55 * np.clip((near - np.where(on, zb, near)) / .030, 0, 1)); tone = np.where(own == -1, .50 + .1 * r.random(own.shape), tone); tone = np.where(own == -2, .95, tone); turned = np.where(leaf, np.clip(.25 + .55 * np.abs(s) ** 2 + .35 * (t - .5), 0, 1), .5)
        C = np.stack([tone * .5, .5 + .5 * n[..., 0], .5 + .5 * n[..., 1], on * 1., np.where(leaf, rnd[id_], .5), turned], -1).astype("f4"); al = C[..., 3:4]; f = lambda X: X.reshape(cell, SS, cell, SS, -1).mean((1, 3)); a = f(al); O = f(C * al) / np.maximum(a, 1e-6); e = ni.distance_transform_edt(a[..., 0] < .02, return_distances=False, return_indices=True); O = O[e[0], e[1]]; a[:2] = a[-2:] = 0; a[:, :2] = a[:, -2:] = 0; O[..., 3] = a[..., 0]; m = a[..., 0] > .5; O[..., 0] *= .5 / O[m][:, 0].mean(); return np.clip(O, 0, 1)


def shoot(P, p, d, length, thick, side=1, sub=0, leafy=(.08, 1.)):
    """잔가지 하나: 휘며 뻗고, 마디마다 잎을 어긋나게 단다. sub = 곁가지의 수."""
    k, r = P.k, P.r; q = KIND[k]; m = max(3, int(length / .035)); at = [p]; D = [d]
    for i in range(m): d = turn(d, r.normal(0, .10), r.normal(0, .06)); p = p + d * length / m; at.append(p); D.append(d); P.line(at[-2], p, thick * (1 - .7 * i / m), thick * (1 - .7 * (i + 1) / m))
    at, D = np.array(at), np.array(D); on = lambda t: (at[min(m - 1, int(t * m))] + (at[min(m, int(t * m) + 1)] - at[min(m - 1, int(t * m))]) * (t * m % 1), D[min(m, int(t * m) + 1)])
    if k == "pine":
        for t in np.r_[1 - r.random(95 if length < .5 else 58) ** 1.1 * min(1, .085 / length)]:      # 바늘잎은 가지 끝 9cm에 붓처럼 모여 난다
            c, u = on(min(t, .999)); a = r.uniform(0, 2 * np.pi); o = np.array([-u[1], u[0], 0]) * np.cos(a) + np.array([0, 0, 1.]) * np.sin(a); e = unit(u * r.uniform(.12, 1.7) + o); [P.leaf(c, unit(e + r.normal(0, .05, 3)), o, q["L"] * r.uniform(.75, 1.12)) for _ in (0, 1)]
    else:
        t, i = leafy[0], 0
        while t < 1:
            c, u = on(t); s = side * (1 if i % 2 else -1); whorl = k in ("evergreen", "hedge"); n = unit(np.array([r.normal(0, .42), r.normal(0, .42), 1.])); a = s * q["open"] * r.uniform(.6, 1.25) * (1. if not whorl else 1.25 - .6 * t); L = q["L"] * r.uniform(.72, 1.12) * (.75 + .25 * np.sin(np.pi * min(1, t + .2)))
            if whorl: n = unit(n + np.array([-u[1], u[0], 0]) * s * .25)
            for _ in range(3 if k == "ginkgo" else 1): P.leaf(c + np.array([0, 0, r.normal(0, .006)]), turn(u, a + (r.normal(0, .5) if k == "ginkgo" else 0), r.normal(-.05, .22)), n, L)
            t += q["gap"] / length * (1. if not whorl else 1.5 - .9 * t) * r.uniform(.8, 1.2) * (2.1 if k == "ginkgo" else 1); i += 1
        P.leaf(at[-1], D[-1], unit(np.array([r.normal(0, .3), r.normal(0, .3), 1.])), q["L"] * .95)
    for i in range(sub):
        t = (i + .55) / (sub + .35); c, u = on(t); s = side * (1 if i % 2 else -1); yield c, turn(u, s * r.uniform(.6, .95), r.normal(0, .16)), length * (.74 - .42 * t) * r.uniform(.7, 1.15), thick * .62, s


def plate(i, cell):
    """그림판의 i번째 칸."""
    name = CELLS[i]; big = name.endswith("+"); k = name.rstrip("+"); r = np.random.default_rng(1300 + i); P = Plate(k, r); up = np.array([0, 1., 0]); o = np.zeros(3)
    def grow(p, d, L, th, s, subs):
        for c in shoot(P, p, d, L, th, s, subs[0] if subs else 0, (.10 if len(subs) < 2 else .45, 1.)): grow(*c, subs[1:])
    if k == "hedge" and big:      # 깎은 산울타리의 겉면: 짧은 햇가지가 빈틈없이 앞을 본다
        for x in np.arange(-.3, .3, .036):
            for y in np.arange(-.3, .3, .036): a = r.uniform(0, 6.283); grow(np.array([x + r.normal(0, .02), y + r.normal(0, .02), r.uniform(-.05, .05)]), unit(np.array([np.cos(a), np.sin(a) + .3, .5])), r.uniform(.08, .13), .0018, 1, ())
    elif k == "pine": grow(o, up, .27 if not big else .74, .0045 if not big else .008, 1, (11,) if not big else (17, 6))
    elif big: grow(o, up, dict(zelkova=.95, ginkgo=.9, evergreen=.85).get(k, .92), .007, 1, (12, 6))
    else: grow(o, up, dict(zelkova=.36, hedge=.24, ginkgo=.36, evergreen=.30).get(k, .34), .0030, 1, (8,) if k != "zelkova" else (11,))
    return P.draw(cell)


# ---------- 나무껍질: 네 층(곰솔, 벚나무, 느티와 상록수의 매끈한 껍질, 참나무와 은행의 골진 껍질). 한 장이 가로 0.8m x 세로 1.6m이고 사방이 이어진다
def noise(r, w, h, fx, fy): return ni.zoom(r.normal(size=(fy, fx)), (h / fy, w / fx), order=3, mode="grid-wrap", grid_mode=True)


def fbm(r, w, h, fx, fy, n=4, fall=.55): return sum(noise(r, w, h, min(w // 2, fx * 2 ** i), min(h // 2, fy * 2 ** i)) * fall ** i for i in range(n))


def plates(r, w, h, n, stretch, warp, amp):
    """길쭉한 판으로 갈라진 무늬(이어지는 보로노이). 반환: 판의 가장자리까지의 거리, 판마다의 값."""
    from scipy.spatial import cKDTree
    y, x = np.mgrid[0:h, 0:w].astype("f4"); x = x + warp[0] * amp; y = y + warp[1] * amp; q = r.random((n, 2)) * [w, h * stretch]; Q = np.concatenate([q + [i * w, j * h * stretch] for i in (-1, 0, 1) for j in (-1, 0, 1)]); d, i = cKDTree(Q).query(np.column_stack([x.ravel(), y.ravel() * stretch]), 2); return ((d[:, 1] - d[:, 0]) / np.sqrt(w * h * stretch / n)).reshape(h, w), r.random(n)[i[:, 0] % n].reshape(h, w)


def bark(layer, w):
    """껍질 한 층. 반환: 밝기(평균 0.5), 법선 x, y, 골의 어두움."""
    h = 2 * w; r = np.random.default_rng(77 + layer); W = (fbm(r, w, h, 6, 8), fbm(r, w, h, 6, 8)); fine = fbm(r, w, h, 40, 30, 3)
    if layer == 0:      # 곰솔: 거북 등처럼 갈라진 두꺼운 판이 켜켜이 떨어진다
        e, v = plates(r, w, h, 96, .36, W, w * .026); e2, v2 = plates(r, w, h, 520, .42, W, w * .04); wide = .05 + .13 * np.clip(.5 + .35 * fbm(r, w, h, 7, 9, 3), 0, 1); H = np.clip(e / wide, 0, 1) ** .7 * (.66 + .34 * v)
        for q in (.35, .6, .85): H += .055 * (fbm(r, w, h, 9, 16, 5, .62) * .4 + .5 > q)      # 얇은 켜가 들쭉날쭉 떨어져 나간 자리
        H += .10 * np.clip(e2 / .10, 0, 1) + .035 * fine; tone = .30 + .44 * np.clip(H, 0, 1.2) + .30 * (v2 - .5) + .26 * (v - .5) + .14 * fine; g = 7
    elif layer == 1:      # 벚나무: 가로로 난 숨구멍 줄과 매끈한 윤
        H = .5 + .05 * fbm(r, w, h, 5, 10); tone = 1 + .10 * fbm(r, w, h, 4, 14) + .03 * fine; y, x = np.mgrid[0:h, 0:w]
        for _ in range(430):
            cx, cy, L, t = r.random() * w, r.random() * h, w * r.uniform(.02, .11), h * r.uniform(.0016, .0042); dx = (x[0] - cx + w / 2) % w - w / 2; dy = (y[:, 0] - cy + h / 2) % h - h / 2; i, j = np.flatnonzero(np.abs(dy) < 4 * t + 2), np.flatnonzero(np.abs(dx) < L); b = np.exp(-((dy[i][:, None] + 2 * np.sin(dx[j] / w * 30)) / t) ** 2) * np.sqrt(np.clip(1 - (dx[j] / L) ** 2, 0, 1)); H[np.ix_(i, j)] += .30 * b; tone[np.ix_(i, j)] += (.55 if r.random() < .7 else -.45) * b
        crack, _ = plates(r, w, h, 22, .5, W, w * .012); b = np.exp(-(crack / .012) ** 2) * np.clip(noise(r, w, h, 9, 14) - .6, 0, 1); tone -= .35 * b; H -= .25 * b; g = 9
    elif layer == 2:      # 느티, 후박: 잿빛의 매끈한 바탕에 벗겨진 자국과 좁쌀 같은 숨구멍
        e, v = plates(r, w, h, 90, .8, W, w * .025); scar = (v > .72) * np.clip(e / .05, 0, 1); dots = np.clip(fbm(r, w, h, 60, 90, 1) - 1.5, 0, 1); H = .5 - .16 * scar + .10 * dots + .04 * fbm(r, w, h, 8, 20) + .015 * fine; tone = 1 + .30 * scar - .10 * (v - .5) + .22 * dots + .09 * fbm(r, w, h, 5, 9) + .05 * fine; g = 9
    else:      # 참나무, 은행: 세로로 길게 이어지는 골
        q = np.abs(noise(r, w, h, 15, 5) + .55 * noise(r, w, h, 30, 11) + .25 * noise(r, w, h, 60, 28)); H = np.clip(q * 1.25, 0, 1) ** .6 + .05 * fine + .06 * fbm(r, w, h, 20, 60, 2); tone = .45 + .55 * H + .06 * fine; g = 12
    grit = fbm(r, w, h, 70, 110, 3, .8); H = H + (.05, .012, .018, .035)[layer] * grit; tone = tone * (1 + (.17, .07, .09, .13)[layer] * grit).clip(.4, 1.7); H = ni.gaussian_filter(H, w / 900, mode="wrap"); k = g * w / 512; gx, gy = np.gradient(H, axis=1) if False else (np.roll(H, -1, 1) - np.roll(H, 1, 1)) / 2, (np.roll(H, -1, 0) - np.roll(H, 1, 0)) / 2; low = ni.gaussian_filter(H, w * .02, mode="wrap"); ao = np.clip(1 - 1.1 * np.clip(low - H, 0, 1), .25, 1); tone = tone / tone.mean() * .5
    return np.clip(np.stack([tone, .5 - np.clip(gx * k, -1, 1) * .5, .5 + np.clip(gy * k, -1, 1) * .5, ao], -1), 0, 1)
