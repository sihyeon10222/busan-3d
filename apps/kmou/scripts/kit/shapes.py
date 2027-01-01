"""가구를 이루는 매끈한 도형: 굽은 관, 둥근 방석, 휜 판, 돌려 깎은 것, 모서리에 띠를 두른 합판. 모두 원형의 자리표(furniture.O: x = 앞, y = 오른쪽, z = 위)에서 쓴다.

mesh.Mesh의 네모와 원기둥만으로는 의자의 껍데기나 방석이 판자로 보인다. 여기 도형은 꼭짓점마다 법선을 주어 적은 면으로도 둥글게 읽힌다.
"""
import math

import numpy as np
from mesh import Frame, Z

O = Frame((0, 0, 0), (1, 0))
V = lambda *p: np.array(p, float)


def grid_faces(m, P, N, mat, uv, **k):
    """점의 그물 P(a,b,3)와 법선 N을 네모들로. 면의 앞뒤는 법선이 정한다."""
    a, b = P.shape[:2]
    for i in range(a - 1):
        for j in range(b - 1):
            q = ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)); n = sum(N[t] for t in q); m.quad([P[t] for t in q], mat, n, uv=[uv[t] for t in q], normals=[N[t] for t in q], **k)


def normals(P):
    """그물의 꼭짓점 법선(두 방향의 기울기를 곱한 것)."""
    du, dv = np.gradient(P, axis=0), np.gradient(P, axis=1); n = np.cross(du, dv); return n / np.maximum(np.linalg.norm(n, axis=-1, keepdims=True), 1e-9)


def spline(pts, n):
    """점들을 지나는 매끈한 곡선 위의 n점(캣멀롬). 길이를 고르게 나눈다."""
    p = np.asarray(pts, float); q = np.vstack([2 * p[0] - p[1], p, 2 * p[-1] - p[-2]]); out = []
    for i in range(1, len(q) - 2):
        for t in np.linspace(0, 1, 12, endpoint=False): out.append(.5 * (2 * q[i] + (q[i + 1] - q[i - 1]) * t + (2 * q[i - 1] - 5 * q[i] + 4 * q[i + 1] - q[i + 2]) * t * t + (3 * q[i] - q[i - 1] - 3 * q[i + 1] + q[i + 2]) * t ** 3))
    out = np.array([*out, p[-1]]); s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(out, axis=0), axis=1))]); return np.column_stack([np.interp(np.linspace(0, s[-1], n), s, out[:, k]) for k in range(p.shape[1])])


def shell(m, P, mat, t=.004, uv=None, back=None, **k):
    """휜 판(의자의 껍데기, 접힌 이불). P(a,b,3)의 앞면과, t만큼 뒤의 뒷면, 둘레의 마구리. 앞은 normals(P) 쪽이다."""
    N = normals(P); uv = np.dstack([np.cumsum(np.concatenate([np.zeros((1, P.shape[1])), np.linalg.norm(np.diff(P, axis=0), axis=2)]), 0), np.cumsum(np.concatenate([np.zeros((P.shape[0], 1)), np.linalg.norm(np.diff(P, axis=1), axis=2)], 1), 1)]) if uv is None else uv; B = P - N * t
    grid_faces(m, P, N, mat, uv, **k); grid_faces(m, B, -N, back or mat, uv, **k)
    for e, b, out in ((P[0], B[0], P[0] - P[1]), (P[-1], B[-1], P[-1] - P[-2]), (P[:, 0], B[:, 0], P[:, 0] - P[:, 1]), (P[:, -1], B[:, -1], P[:, -1] - P[:, -2])):
        for i in range(len(e) - 1): m.quad([e[i], e[i + 1], b[i + 1], b[i]], mat, out[i] + out[i + 1], **k)


def tube(m, pts, r, mat, n=8, bend=.03, seg=3, cap=True, **k):
    """꺾인 자리를 둥글린 관."""
    p = [np.asarray(q, float) for q in pts]; path = [p[0]]
    for a, b, c in zip(p[:-2], p[1:-1], p[2:]):
        u, v = a - b, c - b; lu, lv = np.linalg.norm(u), np.linalg.norm(v); d = min(bend, lu * .48, lv * .48); s, e = b + u / lu * d, b + v / lv * d
        for t in np.linspace(0, 1, seg + 1): path.append((1 - t) ** 2 * s + 2 * t * (1 - t) * b + t * t * e)
    path = np.array([*path, p[-1]]); keep = np.concatenate([[True], np.linalg.norm(np.diff(path, axis=0), axis=1) > 1e-5]); path = path[keep]; T = np.gradient(path, axis=0); T /= np.linalg.norm(T, axis=1, keepdims=True)
    s = np.cross(T[0], Z); s = s / np.linalg.norm(s) if np.linalg.norm(s) > 1e-3 else V(1, 0, 0); rings = []
    for c, t in zip(path, T): s = s - t * (s @ t); s = s / np.linalg.norm(s); u = np.cross(t, s); rings.append([s * math.cos(a) + u * math.sin(a) for a in np.linspace(0, 2 * math.pi, n + 1)])
    N = np.array(rings); P = path[:, None] + N * r; L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))]); uv = np.dstack(np.meshgrid(np.arange(n + 1) * 2 * math.pi * r / n, L)); grid_faces(m, P, N, mat, uv, **k)
    if cap:
        for q, c, t in ((P[0], path[0], -T[0]), (P[-1], path[-1], T[-1])):
            for i in range(0, n, 2): m.quad([c, q[i], q[i + 1], q[(i + 2) % n]], mat, t, **k)


def lathe(m, c, prof, mat, n=16, a0=0., a1=2 * math.pi, F=O, sx=1., sy=1., **k):
    """돌려 깎은 것. c = (x, y, z)의 바닥, prof = [(반지름, 높이)]를 아래에서 위로. sx, sy = 눌러 타원으로. 각진 자리는 같은 점을 두 번 적는다."""
    pr = np.asarray(prof, float); d = np.gradient(pr, axis=0); same = np.nonzero(np.linalg.norm(np.diff(pr, axis=0), axis=1) < 1e-9)[0]
    for i in same: d[i] = pr[i] - pr[i - 1] if i else d[i]; d[i + 1] = pr[i + 2] - pr[i + 1] if i + 2 < len(pr) else d[i + 1]
    nr = np.column_stack([d[:, 1], -d[:, 0]]); nr /= np.maximum(np.linalg.norm(nr, axis=1, keepdims=True), 1e-9); A = np.linspace(a0, a1, n + 1); L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(pr, axis=0), axis=1))])
    P = np.array([[F.p(c[0] + math.cos(a) * r * sx, c[1] + math.sin(a) * r * sy, c[2] + z) for a in A] for r, z in pr]); N = np.array([[(F.X * math.cos(a) / sx + F.Y * math.sin(a) / sy) * u + Z * w for a in A] for u, w in nr]); N /= np.linalg.norm(N, axis=-1, keepdims=True); R = max(pr[:, 0].max(), 1e-3); uv = np.dstack(np.meshgrid(A * R, L)); grid_faces(m, P, N, mat, uv, **k)


def pillow(m, x, y, z, mat, r=.03, seg=2, puff=(0, 0, 0), F=O, warp=None, **k):
    """모서리가 둥근 상자(방석, 등받이, 매트리스). puff = 축마다 가운데가 부푼 정도(m). warp(점 (n,3)) = 마지막에 점을 옮기는 함수. 법선은 옮기기 전의 것을 쓴다."""
    lo, hi = V(x[0], y[0], z[0]), V(x[1], y[1], z[1]); r = min(r, *((hi - lo) / 2.01)); T = [r * (1 - math.tan(math.pi / 4 * (1 - i / seg))) for i in range(seg + 1)]
    lines = [np.array([a + t for t in T] + ([(a + b) / 2] if puff[q] or (b - a) > .5 else []) + [b - t for t in T[::-1]]) for q, (a, b) in enumerate(zip(lo, hi))]; mid, half = (lo + hi) / 2, (hi - lo) / 2
    for ax in range(3):
        b, c = (ax + 1) % 3, (ax + 2) % 3; B, C = np.meshgrid(lines[b], lines[c], indexing="ij")
        for s in (-1, 1):
            q = np.zeros((*B.shape, 3)); q[..., b], q[..., c] = B, C; q[..., ax] = hi[ax] if s > 0 else lo[ax]; inner = np.clip(q, lo + r, hi - r); d = q - inner; N = d / np.maximum(np.linalg.norm(d, axis=-1, keepdims=True), 1e-9); P = inner + N * r; uv = np.dstack([P[..., b], P[..., c]]); e = (P - mid) / half
            if puff[ax]:
                bulge = puff[ax] * np.clip(1 - e[..., b] ** 2, 0, 1) * np.clip(1 - e[..., c] ** 2, 0, 1); P[..., ax] += s * bulge; N[..., b] += 2 * puff[ax] * e[..., b] / half[b] * np.abs(N[..., ax]); N[..., c] += 2 * puff[ax] * e[..., c] / half[c] * np.abs(N[..., ax]); N /= np.linalg.norm(N, axis=-1, keepdims=True)
            if warp: P = warp(P.reshape(-1, 3)).reshape(P.shape)
            W = P[..., :1] * F.X + P[..., 1:2] * F.Y + P[..., 2:] * Z + F.o; M = N[..., :1] * F.X + N[..., 1:2] * F.Y + N[..., 2:] * Z; grid_faces(m, W, M, mat, uv, **k)


def turned(m, at):
    """at번째부터 만든 면의 무늬를 90도 돌린다(나뭇결은 u를 따라가므로 결을 세우거나 돌릴 때)."""
    for i in range(at, len(m)): m.UV[i] = m.UV[i][:, ::-1].copy()


def slabtop(m, x, y, z, mat="laminate_maple", edge=(.1, .075, .05), along="y", r=.0025, F=O, emat="paint_color", under=None, **k):
    """합판 한 장: 위아래는 한 장의 무늬목, 둘레는 모서리 띠. along = 결이 가는 쪽."""
    (x0, x1), (y0, y1), (z0, z1) = x, y, z; at = len(m); m.flat(F, (x0 + r, x1 - r), (y0 + r, y1 - r), z1, mat, 1, **k); m.flat(F, (x0 + r, x1 - r), (y0 + r, y1 - r), z0, under or mat, -1, **k)
    if along == "y": turned(m, at)
    e = dict(k, tint=edge); q = lambda a, b, c, d, n: m.quad([F.p(*a), F.p(*b), F.p(*c), F.p(*d)], emat, F.X * n[0] + F.Y * n[1] + Z * n[2], **e)
    m.rect(F, (x0, x1), (z0, z1 - r), y0, emat, -1, **e); m.rect(F, (x0, x1), (z0, z1 - r), y1, emat, 1, **e); m.side(F, (y0, y1), (z0, z1 - r), x0, emat, -1, **e); m.side(F, (y0, y1), (z0, z1 - r), x1, emat, 1, **e); h = z1 - r
    q((x0, y0, h), (x1, y0, h), (x1 - r, y0 + r, z1), (x0 + r, y0 + r, z1), (0, -1, 1)); q((x0, y1, h), (x1, y1, h), (x1 - r, y1 - r, z1), (x0 + r, y1 - r, z1), (0, 1, 1)); q((x0, y0, h), (x0, y1, h), (x0 + r, y1 - r, z1), (x0 + r, y0 + r, z1), (-1, 0, 1)); q((x1, y0, h), (x1, y1, h), (x1 - r, y1 - r, z1), (x1 - r, y0 + r, z1), (1, 0, 1))


def panel(m, x, y, z, mat="laminate_maple", upright=True, F=O, faces="xXyYzZ", **k):
    """세운 합판(옆판, 문짝). upright면 결이 위아래로 간다."""
    at = len(m); m.box(F, x, y, z, mat, faces=faces, **k)
    if upright: turned(m, at)


def printed(m, x, y, z, uv, out=(-1, 0, 0), mat="print_paper", up=None, F=O, **k):
    """인쇄면 하나. 세운 것은 x(앞뒤 자리), y = (왼쪽, 오른쪽)의 폭, z = (아래, 위). out이 위면 z가 높이이고 x가 (아래, 위)의 자리다. uv = prints.cell의 (u0, u1, v0, v1).
    보는 사람 쪽에서 글이 바로 읽히게 왼쪽을 u0에 둔다."""
    u0, u1, v0, v1 = uv
    if out[2]: (x0, x1), (y0, y1) = x, y; P = [(x0, y0, z), (x0, y1, z), (x1, y1, z), (x1, y0, z)]      # x0 = 글의 아래쪽, y0 = 글의 왼쪽
    else: (y0, y1), (z0, z1) = y, z; P = [(x, y0, z0), (x, y1, z0), (x, y1, z1), (x, y0, z1)]
    m.quad([F.p(*p) for p in P], mat, F.X * out[0] + F.Y * out[1] + Z * out[2], uv=[(u0, v0), (u1, v0), (u1, v1), (u0, v1)], **k)
