"""방 안의 빛을 빛 지도에 굽는다(numpy만 쓴다). 방 하나씩, 면을 조각으로 나눠 서로 주고받는 빛을 푼다(라디오시티).

몫은 셋이고 값은 "색을 뺀 확산광"(면이 받는 복사조도 / pi)이다. 셰이더(features/campus의 실내 재질)가 이 단위를 읽는다.
  sky   하늘 전체가 휘도 1일 때. 창으로 든 하늘빛과 방 안에서 되비친 빛. 막힘 없는 수평면이 1이다. 창 아래쪽으로 보이는 땅은 0.18로 친다
  sun   해의 복사조도가 1일 때, 직접 닿은 빛은 빼고 되비친 빛만(직접광은 실시간 그림자가 맡는다). 늦은 오후의 해
  lamp  실내등의 축 방향 세기가 1일 때(아래로 코사인 분포) 직접 닿은 빛과 되비친 빛
가구는 방의 빛을 주고받는 데에는 넣지 않고, 바닥에 지는 그늘만 상판과 좌판이 가리는 몫으로 셈한다(shade_floor). 문 너머로 새는 빛은 세지 않는다.
빛 지도가 없는 것(가구, 벽의 설비)을 위해 방마다 책상 높이의 빛 격자를 함께 굽는다(probe_grid): 점마다 여섯 쪽에서 드는 빛.
Blender로 굽던 것을 바꾼 까닭: 방이 4천 개라 굽는 시간과 잡음, 받는 양이 감당되지 않았다. 이 방식은 잡음이 없어 그림이 작게 눌린다.
"""
import numpy as np
import shapely

SUN = np.array([-.969612, -.153120, .190809])      # 늦은 오후의 해가 있는 쪽. 방위는 하늘 자료(global/look.bin)의 golden, 높이는 bake_shade.py의 GOLDEN_ALT(11도)를 로컬(동, 북, 위)로 옮긴 값
GLASS_T = .8          # 유리를 지나는 빛의 몫
SPILL = .045         # 등이 옆과 위로도 내는 옅은 빛(축 방향에 견준 몫). 확산판의 두께와 틀에서 샌다. 없으면 등 둘레의 천장이 등만 뜬 검은 판으로 보인다
GROUND = .18          # 창 아래로 보이는 땅과 바다의 밝기(하늘을 1로)
MAXN = 2200           # 방 하나를 푸는 조각 수의 상한
INSET = .36           # 창에서 방 안쪽으로 이만큼 들어온 점(벽 두께 0.30보다 조금 깊게)


def bilinear(P, s, t):
    """네모 P(4,3)의 (s, t) 자리. s, t는 같은 모양의 배열."""
    s = s[..., None]; t = t[..., None]; return (1 - s) * (1 - t) * P[0] + s * (1 - t) * P[1] + s * t * P[2] + (1 - s) * t * P[3]


def on_chart(P, s, t):
    """빛 지도의 화소가 놓이는 자리. 화면은 네모를 세모 둘(0-1-2, 0-2-3)로 그리며 자리를 곧게 잇는다. 비뚠 네모와 세모(넷째 점이 셋째와 같다)를 bilinear로 재면 화면과 어긋나 등의 빛 무리가 등에서 비켜난다."""
    if np.linalg.norm(P[3] - P[2]) < 1e-6: m = np.maximum(0, t - s) / 2; s, t = s + m, t - m      # 세모의 빈 반쪽은 빗변 위의 값으로 채운다(방 밖을 재지 않게)
    s, t = s[..., None], t[..., None]; return np.where(t <= s, P[0] + s * (P[1] - P[0]) + t * (P[2] - P[1]), P[0] + t * (P[3] - P[0]) + s * (P[2] - P[3]))


def dot(a, b): return np.einsum("...k,...k->...", a, b)


def crossing(A, B, E):
    """A(n,2)에서 B(m,2)로 가는 선분이 벽 E(k,4)를 넘는가. (n,m)의 참/거짓."""
    out = np.zeros((len(A), len(B)), bool); AB = B[None] - A[:, None]
    for x0, y0, x1, y1 in E:
        e = np.array([x1 - x0, y1 - y0]); p = np.array([x0, y0]); d1 = e[0] * (A[:, 1] - p[1]) - e[1] * (A[:, 0] - p[0]); d2 = e[0] * (B[:, 1] - p[1]) - e[1] * (B[:, 0] - p[0])
        pa = p[None] - A; qa = p[None] + e[None] - A; d3 = AB[..., 0] * pa[:, None, 1] - AB[..., 1] * pa[:, None, 0]; d4 = AB[..., 0] * qa[:, None, 1] - AB[..., 1] * qa[:, None, 0]
        out |= (d1[:, None] * d2[None] < -1e-9) & (d3 * d4 < -1e-9)
    return out


def direct(X, N, wins, lamps, E):
    """점 X(n,3), 법선 N(n,3)에 직접 닿는 빛 (n,3) = 하늘, 해, 등. wins: [(P4, 바깥 법선)], lamps: (k,5) = 자리, 세기, 새는 몫. E = 가리는 벽(볼록한 방이면 빈 배열)."""
    out = np.zeros((len(X), 3)); Xs, Ns = X.astype("f4"), N.astype("f4")      # 가림은 배정도로 가리고(벽 위의 점이 제 벽에 걸리지 않게), 양이 많은 거리와 각도는 단정도로 센다
    for P, no in wins:
        U = P[1] - P[0]; V = P[3] - P[0]; wu, wv = np.linalg.norm(U), np.linalg.norm(V); nu, nv = max(1, int(round(wu / .4))), max(1, int(round(wv / .4))); s, t = np.meshgrid((np.arange(nu) + .5) / nu, (np.arange(nv) + .5) / nv); W = bilinear(P, s.ravel(), t.ravel()); da = wu * wv / (nu * nv)
        d = W.astype("f4")[None] - Xs[:, None]; r2 = np.maximum(dot(d, d), np.float32(.04)); dn = d / np.sqrt(r2)[..., None]; cx = np.clip(np.einsum("ijk,ik->ij", dn, Ns), 0, None); cw = np.clip(dn @ no.astype("f4"), 0, None); L = GROUND + (1 - GROUND) * np.clip((dn[..., 2] + .05) / .2, 0, 1); f = L * cx * cw * da / r2
        # 창은 방의 둘레선보다 바깥(벽 두께 속)에 있다. 그대로 재면 오목한 방에서는 창이 선 제 벽에 가려 낮빛이 0이 된다. 가림은 창 바로 안쪽의 점으로 잰다
        if len(E): f = np.where(crossing(X[:, :2], W[:, :2] - no[:2] * INSET, E) & crossing(X[:, :2], W[:, :2], E), 0, f)      # 창턱과 옆면(벽 두께 속의 면)은 안쪽 점으로 재면 거꾸로 제 벽에 가린다. 두 점에서 모두 가릴 때만 막는다
        out[:, 0] += GLASS_T / np.pi * f.sum(1)
        den = SUN @ no      # 해: 이 창을 지나 들어온 빛이 닿는 자리인가
        if den > .02:
            t = ((P[0] - X) @ no) / den; H = X + t[:, None] * SUN - P[0]; u = H @ (U / wu); v = H @ (V / wv); lit = (t > 0) & (u > 0) & (u < wu) & (v > 0) & (v < wv); out[:, 1] = np.maximum(out[:, 1], GLASS_T * np.clip(N @ SUN, 0, None) * lit / np.pi)
    if len(lamps):
        d = Xs[:, None] - lamps[None, :, :3].astype("f4"); r2 = np.maximum(dot(d, d), np.float32(.0625)); dn = d / np.sqrt(r2)[..., None]; f = lamps[None, :, 3].astype("f4") * (np.clip(-dn[..., 2], 0, None) + np.float32(SPILL) * lamps[None, :, 4].astype("f4")) * np.clip(-np.einsum("ijk,ik->ij", dn, Ns), 0, None) / r2
        if len(E): f = np.where(crossing(X[:, :2], lamps[:, :2], E), 0, f)
        out[:, 2] = f.sum(1) / np.pi
    return out


def facing(X, N, C, U, V):
    """점 X(k,3), 법선 N(k,3)에서 본 네모(가운데 C, 반변 U, V)의 정확한 형상 계수(람버트). 지평선 아래의 귀는 지평선으로 올린다.
    조각을 점 하나로 어림하면 맞닿은 조각의 몫이 크게 빠져 방의 모서리마다 검은 얼룩이 진다."""
    c = np.stack([C - U - V, C + U - V, C + U + V, C - U + V], 1) - X[:, None]; h = np.einsum("ijk,ik->ij", c, N); c -= np.minimum(h, 0)[..., None] * N[:, None]; c /= np.maximum(np.sqrt(np.einsum("ijk,ijk->ij", c, c)), 1e-6)[..., None]
    q = np.roll(c, -1, 1); x = np.stack([c[..., 1] * q[..., 2] - c[..., 2] * q[..., 1], c[..., 2] * q[..., 0] - c[..., 0] * q[..., 2], c[..., 0] * q[..., 1] - c[..., 1] * q[..., 0]], -1); m = np.sqrt(np.einsum("ijk,ijk->ij", x, x)); a = np.arctan2(m, np.einsum("ijk,ijk->ij", c, q)); return np.abs((a / np.maximum(m, 1e-6) * np.einsum("ijk,ik->ij", x, N)).sum(1)) / (2 * np.pi)


def shade_floor(X, slabs):
    """바닥의 점 X(n,3)에서 하늘 쪽 반구가 가구의 판(상판, 좌판, 매트리스)에 가려지지 않은 몫. slabs: (k,8) = 가운데 x, y, 축의 cos, sin, 반폭 둘, 바닥에서의 높이, 가리는 정도."""
    out = np.ones(len(X))
    def corner(a, b, h): A, B = a / h, b / h; p, q = np.sqrt(1 + A * A), np.sqrt(1 + B * B); return (A / p * np.arctan(B / p) + B / q * np.arctan(A / q)) / (2 * np.pi)
    for cx, cy, c, s, hx, hy, h, op in slabs:
        dx, dy = X[:, 0] - cx, X[:, 1] - cy; k = np.nonzero((np.abs(dx) < hx + hy + 1.6) & (np.abs(dy) < hx + hy + 1.6))[0]
        if not len(k): continue
        u = dx[k] * c + dy[k] * s; v = -dx[k] * s + dy[k] * c; h = max(h, .03); out[k] *= 1 - op * np.clip(corner(u + hx, v + hy, h) - corner(u - hx, v + hy, h) - corner(u + hx, v - hy, h) + corner(u - hx, v - hy, h), 0, 1)
    return out


AXES = 6      # 격자의 점마다의 방향: 위, 아래, +u, -u, +v, -v. 그림에서는 윗줄에 셋, 아랫줄에 셋이다(materials.ts의 probeOf가 이 차례로 읽는다)


def probe_grid(poly, z):
    """방의 빛 격자: 가장 긴 변에 맞춘 0.8m쯤의 네모 그물. 반환: (점 (ny,nx,3), 방 안인지 (ny,nx), 축 u, v (3), 머리말의 값)."""
    P = np.asarray(poly, float); e = np.roll(P, -1, 0) - P; k = int(np.argmax(np.hypot(*e.T))); u = e[k] / np.hypot(*e[k]); v = np.array([u[1], -u[0]])      # three의 (x, z)에서 v = (-uz, ux). 동북 좌표로는 시계 방향으로 90도
    a, b = P @ u, P @ v; a0, a1, b0, b1 = a.min() + .2, a.max() - .2, b.min() + .2, b.max() - .2; nx, ny = (int(np.clip(round((t1 - t0) / .8) + 1, 2, 28)) for t0, t1 in ((a0, a1), (b0, b1))); g0 = np.linspace(a0, max(a1, a0 + .1), nx); g1 = np.linspace(b0, max(b1, b0 + .1), ny); xy = g0[None, :, None] * u + g1[:, None, None] * v
    R = shapely.Polygon(P).buffer(-.05); ok = shapely.contains_xy(R, xy[..., 0], xy[..., 1]); return np.dstack([xy, np.full((ny, nx), z)]), ok, np.append(u, 0.), np.append(v, 0.), dict(o=xy[0, 0], u=u, step=(float(g0[1] - g0[0]), float(g1[1] - g1[0])), n=(nx, ny))


REACH = 14.          # 이보다 먼 조각끼리는 빛을 주고받지 않는다고 본다(긴 복도에서 계산이 조각 수의 제곱으로 느는 것을 막는다)


def room_light(Q, Nq, rho, C, Nc, rects, poly, wins, lamps, slabs=(), grid=None):
    """방 하나. Q(n,4,3) = 빛을 주고받는 면, C(m,4,3) = 빛 지도의 판, rects(m,4) = 그 자리 (x0, y0, nx, ny). slabs = 바닥에 그늘을 지우는 가구의 판, grid = (점 (m,3), 축마다의 법선 (6,3)).
    반환: 판마다의 (ny, nx, 3) 값들, 방의 평균, 격자의 값 (6, m, 3)."""
    o3 = np.append(np.asarray(poly)[0], Q[0, 0, 2]); Q = Q - o3; C = C - o3; poly = np.asarray(poly) - o3[:2]; wins = [(P - o3, no) for P, no in wins]; lamps = lamps - np.append(o3, [0., 0.]); slabs = np.asarray(slabs, float).reshape(-1, 8) - np.array([o3[0], o3[1], 0, 0, 0, 0, 0, 0]); zf = 0.      # 단정도로 세려고 원점을 방으로 옮긴다
    n = len(Q); W = np.linalg.norm(Q[:, 1] - Q[:, 0], axis=1); H = np.linalg.norm(Q[:, 3] - Q[:, 0], axis=1); area = np.linalg.norm(np.cross(Q[:, 1] - Q[:, 0], Q[:, 3] - Q[:, 0]), axis=1) * np.where(np.linalg.norm(Q[:, 3] - Q[:, 2], axis=1) < 1e-6, .5, 1.)
    cs = max(.55, float(np.sqrt(area.sum() / MAXN))); X, N, A, R, HU, HV = [], [], [], [], [], []
    for i in range(n):      # 푸는 조각
        mx, my = max(1, int(round(W[i] / cs))), max(1, int(round(H[i] / cs))); s, t = np.meshgrid((np.arange(mx) + .5) / mx, (np.arange(my) + .5) / my); X.append(bilinear(Q[i], s.ravel(), t.ravel())); N.append(np.tile(Nq[i], (mx * my, 1))); A.append(np.full(mx * my, area[i] / (mx * my))); R.append(np.full(mx * my, rho[i])); s, t = s.ravel()[:, None], t.ravel()[:, None]; HU.append(((1 - t) * (Q[i, 1] - Q[i, 0]) + t * (Q[i, 2] - Q[i, 3])) / (2 * mx)); HV.append(((1 - s) * (Q[i, 3] - Q[i, 0]) + s * (Q[i, 2] - Q[i, 1])) / (2 * my))
    X, N, A, R, HU, HV = (np.concatenate(q) for q in (X, N, A, R, HU, HV)); HU, HV = HU.astype("f4"), HV.astype("f4")
    ring = np.asarray(poly); e0 = ring - np.roll(ring, 1, 0); e1 = np.roll(ring, -1, 0) - ring; turn = e0[:, 0] * e1[:, 1] - e0[:, 1] * e1[:, 0]; convex = bool((turn > -1e-6).all()) or bool((turn < 1e-6).all()); EA = np.zeros((0, 4)) if convex else np.concatenate([ring, np.roll(ring, -1, 0)], 1)
    span = np.ptp(ring, 0); ax = int(span[1] > span[0]); big = span.max() > 2 * REACH      # 긴 방은 긴 쪽으로 토막을 내어 가까운 것끼리만 센다
    def near(Xa, P, extra=0.):
        """받는 점들 가까이의 것만 고른다: (고른 번호, 그 근처의 벽)."""
        if not big: return slice(None), EA
        lo, hi = Xa[:, ax].min() - REACH - extra, Xa[:, ax].max() + REACH + extra; k = np.nonzero((P[:, ax] >= lo) & (P[:, ax] <= hi))[0]; e = EA[(np.maximum(EA[:, ax], EA[:, 2 + ax]) >= lo) & (np.minimum(EA[:, ax], EA[:, 2 + ax]) <= hi)] if len(EA) else EA
        return k, e
    def form(Xa, Na):
        """받는 점 Xa에서 가까운 조각들로의 형상 계수: (고른 번호, (a, k))."""
        k, e = near(Xa, X); Xk = X[k]; d = Xk.astype("f4")[None] - Xa.astype("f4")[:, None]; r2 = np.maximum(dot(d, d), np.float32((.6 * cs) ** 2)); f = np.clip(np.einsum("ijk,ik->ij", d, Na.astype("f4")), 0, None) * np.clip(-np.einsum("ijk,jk->ij", d, N[k].astype("f4")), 0, None) * A[k].astype("f4") / (np.float32(np.pi) * r2 * r2)
        i, j = np.nonzero((r2 < (3. * cs) ** 2) & (np.einsum("ijk,jk->ij", d, N[k].astype("f4")) < -1e-5)); kk = np.arange(len(X))[k][j]; f[i, j] = facing(Xa[i].astype("f4"), Na[i].astype("f4"), Xk[j].astype("f4"), HU[kk], HV[kk])
        if len(e): f = np.where(crossing(Xa[:, :2], Xk[:, :2], e), 0, f)
        return k, f / np.maximum(1, f.sum(1))[:, None]      # 점으로 어림한 탓에 합이 1을 넘는 줄은 눌러 준다(빛이 저절로 불어나지 않게)
    def lit(Xa, Na):
        kl, e = near(Xa, lamps[:, :3]) if len(lamps) else (slice(0, 0), EA); kw = [w for w in wins if not big or (w[0][:, ax].max() >= Xa[:, ax].min() - 2 * REACH and w[0][:, ax].min() <= Xa[:, ax].max() + 2 * REACH)]
        return direct(Xa, Na, kw, lamps[kl] if len(lamps) else lamps, e)
    order = np.argsort(X[:, ax], kind="stable"); X, N, A, R, HU, HV = X[order], N[order], A[order], R[order], HU[order], HV[order]; step = 400 if big else 1500; parts = [(i, min(i + step, len(X))) for i in range(0, len(X), step)]
    D = np.concatenate([lit(X[a:b], N[a:b]) for a, b in parts]); F = [form(X[a:b], N[a:b]) for a, b in parts]; u = D.copy()
    for _ in range(8):
        g = R[:, None] * u; u = D + np.concatenate([f @ g[k] for k, f in F])
    g = R[:, None] * u; out = []; acc = np.zeros(3); wsum = 0.
    def gather(Xf, Nf):
        """점들이 받는 빛: 직접 닿는 빛은 제자리에서 다시 세고, 되비친 빛은 조각들에서 모은다."""
        o = np.argsort(Xf[:, ax], kind="stable"); v = np.zeros((len(Xf), 3)); stepf = 600 if big else 3000
        for j in range(0, len(Xf), stepf): q = o[j:j + stepf]; k, f = form(Xf[q], Nf[q]); ind = f @ g[k]; d = lit(Xf[q], Nf[q]); v[q] = d + ind; v[q, 1] = ind[:, 1]
        return v
    # 빛 지도의 화소마다. 끝 화소는 3cm 안쪽에서 잰다: 모서리 위의 점은 맞닿은 벽의 평면 위에 있어 그 벽의 빛을 하나도 받지 못한다(모서리마다 검은 줄이 진다). 작은 면이 많은 방에서 면마다 부르지 않고 한꺼번에 센다
    at = [0]; XF, NF = [], []
    nc = len(C); CW, CH = np.linalg.norm(C[:, 1] - C[:, 0], axis=1), np.linalg.norm(C[:, 3] - C[:, 0], axis=1)
    for i in range(nc): x0, y0, nx, ny = rects[i]; e0, e1 = min(.03 / max(CW[i], 1e-3), .3), min(.03 / max(CH[i], 1e-3), .3); s, t = np.meshgrid(np.linspace(e0, 1 - e0, nx), np.linspace(e1, 1 - e1, ny)); XF.append(on_chart(C[i], s.ravel(), t.ravel()) + Nc[i] * .01); NF.append(np.tile(Nc[i], (nx * ny, 1))); at.append(at[-1] + nx * ny)
    XF, NF = np.concatenate(XF), np.concatenate(NF); V = gather(XF, NF)
    if len(slabs): k = np.nonzero((NF[:, 2] > .9) & (XF[:, 2] < XF[:, 2].min() + .1))[0]; V[k] *= shade_floor(XF[k], slabs)[:, None]
    for i in range(nc): x0, y0, nx, ny = rects[i]; v = V[at[i]:at[i + 1]]; out.append(v.reshape(ny, nx, 3)); acc += v.mean(0) * CW[i] * CH[i]; wsum += CW[i] * CH[i]
    seen = None if grid is None else gather(np.tile(grid[0] - o3, (len(grid[1]), 1)), np.repeat(grid[1], len(grid[0]), 0)).reshape(len(grid[1]), -1, 3)
    return out, acc / max(wsum, 1e-9), seen


def bake(A, charts, size, rooms, windows, lamps, albedo, slabs=None, grids=None, spots=None):
    """한 층. A = Mesh.arrays(), charts = pack_lightmap이 준 판들. rooms: {방 번호: (다각형, 트인 복도 조각인지)}, windows: [(방, P4, 바깥 법선)], lamps: [(방, x, y, z, 세기, 새는 몫)], albedo: 재질 이름 -> 반사율.
    slabs: {방 번호: shade_floor의 판}, grids: {방 번호: probe_grid의 결과}, spots: {방 번호: 격자가 차지하는 그림의 자리}.
    반환: (size, size, 3)의 그림(0행이 윗줄)과 {방 번호: 평균}."""
    img = np.zeros((size, size, 3), "f4"); P = A["P"].reshape(-1, 4, 3); N = A["N"].reshape(-1, 4, 3)[:, 0]; has = np.nonzero(A["lm"] > 0)[0]; means = {}; rects = charts["rect"]
    rho = np.array([float(np.mean(albedo[A["mat"][i]]) * np.mean(A["tint"][i])) for i in has]).clip(.02, .9); room = A["room"][has]
    L = np.array([l[1:] for l in lamps]).reshape(-1, 5); Lr = np.array([l[0] for l in lamps]); open_ = {rid for rid, (poly, op) in rooms.items() if op}
    for rid, (poly, op) in rooms.items():
        k = np.nonzero(room == rid)[0]
        c = np.nonzero(charts["room"] == rid)[0]
        if not len(k) or not len(c): continue
        mine = Lr == rid
        if op and len(L):      # 트인 복도 조각: 이웃 조각의 가까운 등도 비춘다(조각의 이음매에서 밝기가 끊기지 않게)
            r = np.asarray(poly); lo, hi = r.min(0) - 5., r.max(0) + 5.; mine |= np.isin(Lr, list(open_)) & (L[:, 0] > lo[0]) & (L[:, 0] < hi[0]) & (L[:, 1] > lo[1]) & (L[:, 1] < hi[1])
        grid = (grids or {}).get(rid)
        if grid: X, ok, u, v, _ = grid; z = np.array([0., 0., 1.]); grid = (X[ok], np.array([z, -z, u, -u, v, -v])) if ok.any() else None
        vals, mean, seen = room_light(P[has[k]], N[has[k]], rho[k], charts["P"][c], charts["N"][c], rects[c], poly, [(np.asarray(w[1]), np.asarray(w[2])) for w in windows if w[0] == rid], L[mine], (slabs or {}).get(rid, ()), grid); means[rid] = mean
        for (x0, y0, nx, ny), v in zip(rects[c], vals):
            img[y0:y0 + ny, x0:x0 + nx] = v; img[y0 - 1, x0:x0 + nx] = v[0]; img[y0 + ny, x0:x0 + nx] = v[-1]      # 둘레 한 화소를 번지게 해 이웃 자리의 값이 섞이지 않게 한다
            img[y0 - 1:y0 + ny + 1, x0 - 1] = img[y0 - 1:y0 + ny + 1, x0]; img[y0 - 1:y0 + ny + 1, x0 + nx] = img[y0 - 1:y0 + ny + 1, x0 + nx - 1]
        if (grids or {}).get(rid):
            X, ok = grids[rid][:2]; ny, nx = ok.shape; sx, sy = spots[rid]; near = None      # 방 밖의 점은 가장 가까운 안쪽 점의 값을 쓴다
            if ok.any(): I = np.argwhere(ok); J = np.argwhere(np.ones_like(ok)); near = ((J[:, None] - I[None]) ** 2).sum(-1).argmin(1)
            for a in range(AXES): img[sy + a // 3 * ny:sy + (a // 3 + 1) * ny, sx + a % 3 * nx:sx + (a % 3 + 1) * nx] = (seen[a][near] if near is not None else np.tile(mean, (ny * nx, 1))).reshape(ny, nx, 3)
    return img, means
