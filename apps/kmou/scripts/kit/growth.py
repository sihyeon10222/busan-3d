"""나무의 뼈대를 기른다. 수관이 될 자리에 빛(점)을 뿌리고, 가지 끝이 가까운 빛을 향해 한 마디씩 자라며 닿은 빛을 먹는다(공간 차지하기).
가지의 굵기는 위에 매단 잔가지의 수에서 나온다(관 모형). 그래서 갈림, 휘어짐, 가늘어짐이 실제 나무처럼 이어진다.
좌표는 m, y가 위다. 밑동은 원점에 있다.
"""
import numpy as np
from scipy import ndimage as ni
from scipy.spatial import cKDTree

unit = lambda v: v / (np.linalg.norm(v, axis=-1, keepdims=True) + 1e-9)


class Tree:
    def __init__(self, r): self.r, self.P, self.up = r, [np.zeros(3)], [-1]

    def path(self, start, pts, wob=.0):
        """start 마디에서 pts를 지나는 가지를 심는다. 반환: 마디 번호들."""
        q = np.vstack([self.P[start], pts]).astype(float); L = np.r_[0, np.cumsum(np.linalg.norm(np.diff(q, axis=0), axis=1))]; n = max(2, int(L[-1] / .16)); t = np.linspace(0, 1, n + 1)[1:]; from scipy.interpolate import PchipInterpolator as Pc; f = Pc(L / L[-1], q, axis=0)(t); w = np.cumsum(self.r.normal(0, wob, (n, 3)), 0); w -= t[:, None] * w[-1] * .5; f = f + w * [1, .3, 1]; out = []; k = start
        for p in f: self.P.append(p); self.up.append(k); k = len(self.P) - 1; out.append(k)
        return out

    def grow(self, A, step=.16, reach=1.2, eat=.32, lift=.0, keep=.55, rounds=160, floor=None):
        """A의 빛을 향해 자란다. lift = 위로 끌리는 정도, keep = 가던 쪽으로 계속 가려는 정도, floor(p) = 이 자리에 가지를 둬도 되는지."""
        A = np.array(A); D = [np.zeros(3)] + [unit(self.P[i] - self.P[self.up[i]]) for i in range(1, len(self.P))]; kids = np.bincount(np.array(self.up[1:]), minlength=len(self.P)).tolist()
        for _ in range(rounds):
            if not len(A): break
            P = np.array(self.P); d, i = cKDTree(P).query(A); near = d < reach
            if not near.any(): j = int(d.argmin()); near = np.arange(len(A)) == j
            g = np.zeros_like(P); np.add.at(g, i[near], unit(A[near] - P[i[near]])); s = np.flatnonzero(np.bincount(i[near], minlength=len(P))); new = 0
            for k in s:
                if kids[k] >= 3: continue
                v = unit(unit(g[k]) + keep * D[k] + [0, lift, 0] + self.r.normal(0, .16, 3)); p = P[k] + v * step
                if floor is not None and not floor(p): continue
                self.P.append(p); self.up.append(int(k)); D.append(v); kids[k] += 1; kids.append(0); new += 1
            if not new: break
            P = np.array(self.P); d, _ = cKDTree(P).query(A); A = A[d > eat]
        return self

    def finish(self, girth, tip=.0032):
        """굵기를 매기고 살짝 펴서 마무리한다. girth = 가슴 높이의 반지름(m)."""
        P, up = np.array(self.P), np.array(self.up); n = len(P); kids = np.bincount(up[1:], minlength=n); 
        for _ in range(2):      # 마디마다 꺾인 각을 둥글린다(갈림점과 끝은 둔다)
            c = np.zeros_like(P); np.add.at(c, up[1:], P[1:]); m = (kids > 0) & (up >= 0); m[0] = False; Q = P.copy(); Q[m] = P[m] * .5 + .25 * (P[up[m]] + c[m] / kids[m][:, None]); P = Q
        tips = (kids == 0).astype(float); far = np.zeros(n); order = np.argsort(-self.depth(up), kind="stable")
        for i in order:
            if up[i] >= 0: tips[up[i]] += tips[i]; far[up[i]] = max(far[up[i]], far[i] + np.linalg.norm(P[i] - P[up[i]]))
        e = np.log(girth / tip) / np.log(max(4, tips[0])); R = tip * tips ** e; R *= 1 + .10 * np.clip(far, 0, 6) * (R < girth * .5) * 0; low = P[:, 1] < 1.3; trunk = tips > .92 * tips[0]; R[trunk] *= 1 + .16 * np.clip(1.3 - P[trunk, 1], 0, 1.3) / 1.3; self.P, self.up, self.R, self.tips, self.far, self.kids = P, up, R, tips, far, kids; return self

    @staticmethod
    def depth(up):
        d = np.zeros(len(up), int)
        for i in range(1, len(up)): d[i] = d[up[i]] + 1
        return d

    def chains(self, thin):
        """굵기가 thin보다 굵은 마디를 이어진 가지로 묶는다. 갈림점에서는 가장 굵은 쪽이 원줄기를 잇는다. 반환: 마디 번호의 줄들."""
        up, R = self.up, self.R; ok = R >= thin; best = np.full(len(up), -1)
        for i in np.argsort(R, kind="stable"):
            if up[i] >= 0 and ok[i]: best[up[i]] = i
        out = []
        for i in np.flatnonzero(ok):
            if up[i] >= 0 and best[up[i]] == i: continue
            c = [i] if up[i] < 0 else [up[i], i]; j = i
            while best[j] >= 0: j = best[j]; c.append(j)
            if len(c) > 1: out.append(c)
        return out


def simplify(P, R, tol):
    """꺾임이 tol보다 작은 마디를 뺀다(더글러스-포이커). 반환: 남는 번호."""
    keep = np.zeros(len(P), bool); keep[[0, -1]] = True; st = [(0, len(P) - 1)]
    while st:
        a, b = st.pop()
        if b - a < 2: continue
        t = np.linspace(0, 1, b - a + 1)[1:-1, None]; d = P[b] - P[a]; q = P[a + 1:b] - P[a]; k = np.clip((q @ d) / max(d @ d, 1e-9), 0, 1); e = np.linalg.norm(q - k[:, None] * d, axis=1) + np.abs(R[a + 1:b] - (R[a] + (R[b] - R[a]) * t[:, 0])) * 2; j = int(e.argmax())
        if e[j] > tol: keep[a + 1 + j] = True; st += [(a, a + 1 + j), (a + 1 + j, b)]
    return np.flatnonzero(keep)


def light(r, n, inside, lo, hi):
    """inside(점들) -> 0~1의 몫만큼 고르게 뿌린 빛."""
    out = []; got = 0
    while got < n: q = r.uniform(lo, hi, (n * 3, 3)); q = q[r.random(len(q)) < inside(q)]; out.append(q); got += len(q)
    return np.concatenate(out)[:n]


def lumpy(r, q, size=1.3, amount=.30):
    """덩어리진 빈 곳: 수관이 매끈한 공이 되지 않게 부드러운 잡음으로 솎는다."""
    g = r.random((14, 14, 14)); v = ni.map_coordinates(g, (q / size + 7).T, order=1, mode="wrap"); return v > amount


# ---------- 수종. 반환: 다 자란 Tree. clear = 이 높이 아래에는 가지와 잎이 없다(길가에 서는 나무)
def vase(r, H, W, fork, leaders, spread, clear, low=.42, n=3600, droop=0., girth=.15):
    """느티나무, 벚나무: 낮게 갈라진 여러 큰 가지가 위로 벌어진다."""
    T = Tree(r); lean = r.normal(0, .05, 2); f = T.path(0, [[lean[0] * .5, fork * .5, lean[1] * .5], [lean[0] * fork, fork, lean[1] * fork]], .006); a0 = r.uniform(0, 6.283); base = f[-1]
    for i in range(leaders):
        a = a0 + 6.283 * i / leaders + r.normal(0, .22); s = spread * r.uniform(.7, 1.2) * (1 if i or leaders < 4 else .25); d = np.array([np.cos(a), 0, np.sin(a)]); j = f[-1 - (i % 3) if len(f) > 4 else -1]; h = H * r.uniform(.42, .60); p = np.array(T.P[j]); T.path(j, [p + d * s * h * .34 + [0, h * .38, 0], p + d * s * h * .80 + [0, h * .84, 0]], .016)
    mid = clear + (H - clear) * low
    def inside(q):
        y = q[:, 1]; rad = np.hypot(q[:, 0] - lean[0] * y, q[:, 2] - lean[1] * y); t = np.clip((y - mid) / (H - mid), 0, 1); b = np.clip((mid - y) / (mid - clear), 0, 1); R = W * np.where(y > mid, np.sqrt(np.clip(1 - t ** 2.2, 0, 1)), np.sqrt(np.clip(1 - (b * .96) ** 2.6, 0, 1))); k = rad / np.maximum(R, .05); return ((k < 1) & (y > clear + .12) & lumpy(r_, q)) * np.clip(.16 + k ** 2.2, 0, 1)
    r_ = np.random.default_rng(int(r.integers(1 << 30))); A = light(r, n, inside, [-W * 1.2, clear, -W * 1.2], [W * 1.2, H, W * 1.2]); r_ = None; T.grow(A, lift=.10 - droop, floor=lambda p: p[1] > clear or np.hypot(p[0], p[2]) < .3); return T.finish(girth)


def spire(r, H, W, clear, n=2600, girth=.14, whorl=.42):
    """은행나무: 곧은 원줄기에서 가지가 비스듬히 위로 뻗는다."""
    T = Tree(r); lean = r.normal(0, .02, 2); t = T.path(0, [[lean[0] * h, h, lean[1] * h] for h in (H * .3, H * .6, H * .93)], .007); y = clear + .1; a = r.uniform(0, 6)
    while y < H * .86:
        k = t[int(np.argmin([abs(T.P[i][1] - y) for i in t]))]; u = (y - clear) / (H - clear); L = W * (1.12 - .85 * u ** 1.3) * r.uniform(.7, 1.05); a += 2.4 + r.normal(0, .3); d = np.array([np.cos(a), 0, np.sin(a)]); p = np.array(T.P[k]); T.path(k, [p + d * L * .5 + [0, L * .30, 0], p + d * L * .95 + [0, L * (.62 + .4 * u), 0]], .012); y += whorl * r.uniform(.6, 1.25)
    r_ = np.random.default_rng(int(r.integers(1 << 30)))
    def inside(q): y = q[:, 1]; rad = np.hypot(q[:, 0], q[:, 2]); u = np.clip((y - clear) / (H - clear), 0, 1); R = W * np.clip(np.minimum(.55 + 2.6 * u, 1.10 - .92 * u ** 1.5), .06, 1.05); k = rad / R; return ((k < 1) & lumpy(r_, q, 1.0, .33)) * np.clip(.2 + k ** 1.8, 0, 1)
    T.grow(light(r, n, inside, [-W * 1.2, clear, -W * 1.2], [W * 1.2, H, W * 1.2]), lift=.12, eat=.28, floor=lambda p: p[1] > clear or np.hypot(p[0], p[2]) < .3); return T.finish(girth)


def dome(r, H, W, clear, n=3400, girth=.14, stems=1, lump=.26):
    """상록수와 떨기나무: 밑에서부터 빽빽한 둥근 수관."""
    T = Tree(r)
    for i in range(stems * 3 if stems == 1 else stems):
        a = r.uniform(0, 6.283); d = np.array([np.cos(a), 0, np.sin(a)])
        if stems == 1:
            if i == 0: f = T.path(0, [[r.normal(0, .06), H * .22, r.normal(0, .06)], [r.normal(0, .15), H * .62, r.normal(0, .15)]], .012)
            k = f[int(len(f) * r.uniform(.35, .75))]; p = np.array(T.P[k]); T.path(k, [p + d * W * .3 + [0, H * .14, 0], p + d * W * .5 + [0, H * .32, 0]], .014)
        else: T.path(0, [d * W * .22 + [0, H * .32, 0], d * W * r.uniform(.3, .6) + [0, H * r.uniform(.55, .8), 0]], .012)
    r_ = np.random.default_rng(int(r.integers(1 << 30))); mid = clear + (H - clear) * .40
    def inside(q): y = q[:, 1]; rad = np.hypot(q[:, 0], q[:, 2]); R = W * np.sqrt(np.clip(1 - np.where(y > mid, (y - mid) / (H - mid), (mid - y) / (mid - clear + .01) * .85) ** 2, 0, 1)); k = rad / np.maximum(R, .05); return ((k < 1) & lumpy(r_, q, 1.1, lump)) * np.clip(.12 + k ** 2.4, 0, 1)
    T.grow(light(r, n, inside, [-W * 1.2, clear, -W * 1.2], [W * 1.2, H, W * 1.2]), eat=.30 if H > 3 else .2, step=.16 if H > 3 else .11, lift=.04); return T.finish(girth, .0032 if H > 3 else .0026)


def pine(r, H, W, clear, lean, girth=.15, pads=15, crook=.05):
    """곰솔: 기울고 굽은 줄기, 옆으로 뻗은 큰 가지, 그 끝마다 납작하게 뜬 잎 층."""
    T = Tree(r); a = r.uniform(0, 6.283); d = np.array([np.cos(a), 0, np.sin(a)]); e = np.array([-d[2], 0, d[0]]); ys = np.linspace(0, H * .96, 7)[1:]; bend = np.cumsum(r.normal(0, crook, 6)) * H * .30; t = T.path(0, [d * np.sin(lean) * y * (1 + .25 * np.sin(y / H * 3.1)) + e * b + [0, y, 0] for y, b in zip(ys, bend)], .008); at = lambda y: t[int(np.argmin([abs(T.P[i][1] - y) for i in t]))]; A = []; b = r.uniform(0, 6)
    for i in range(pads):
        u = (i + .5) / pads; y = clear + (H * .94 - clear) * u ** .85; k = at(y - .15); p = np.array(T.P[k]); b += 2.4 + r.normal(0, .45); L = W * (1.05 - .72 * u ** 1.6) * r.uniform(.55, 1.1); o = np.array([np.cos(b), 0, np.sin(b)]); rise = L * r.uniform(-.06, .22) + .15 * u; c = p + o * L + [0, rise, 0]; T.path(k, [p + o * L * .45 + [0, rise * .25 - .04 * L, 0], c - o * .25], .020)
        for j in range(int(r.integers(2, 4)) if L > .9 else 1):      # 가지 하나에 층이 두세 겹
            q = c - o * L * .26 * j + np.cross(o, [0, 1, 0]) * r.normal(0, .42) * (j > 0) + [0, r.normal(.04, .12) * (j > 0), 0]; s = r.uniform(.62, 1.02) * (.80 + .22 * W / 2.6) * (1 - .28 * u); m = int(170 * s * s); v = r.normal(size=(m, 3)); v = unit(v) * r.random((m, 1)) ** .4; A.append(q + v * [s, s * .24, s] + [0, .10, 0])
    top = np.array(T.P[t[-1]]); v = unit(r.normal(size=(150, 3))) * r.random((150, 1)) ** .4; A.append(top + v * [W * .30, .42, W * .30]); T.grow(np.concatenate(A), step=.13, reach=.9, eat=.21, lift=.08, keep=.7); return T.finish(girth, .0042)
