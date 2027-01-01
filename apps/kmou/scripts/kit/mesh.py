"""건물 도구의 바탕: 네모 면을 모으는 그릇과 기본 도형.

좌표는 부산 3D의 로컬 m(동, 북, 위)다. 면은 네 꼭짓점의 네모이고, 바깥을 향한 방향(hint)을 주면 감는 방향을 거기에 맞춘다.
묶음(group): solid = 불투명 재질(재질 이름마다 그림 층 하나), glass = 유리, emit = 스스로 빛나는 면.
uv는 m 단위다(셰이더가 재질의 무늬 크기로 나눈다). lm=True인 면은 빛 지도(라이트맵)에 자리를 받는다(pack_lightmap).
"""
import math

import numpy as np

Z = np.array([0., 0., 1.])


class Frame:
    """벽을 기준으로 한 자리표. x = 벽을 따라, y = 벽의 바깥쪽, z = 위. 밖에서 벽을 보면 x가 오른쪽이다."""

    def __init__(self, origin, along, out=None):
        self.o = np.asarray(origin, float); a = np.asarray(along, float); a = a / np.linalg.norm(a); self.X = np.array([a[0], a[1], 0.])
        # 밖에서 볼 때 x가 오른쪽이면 바깥은 x를 시계 방향으로 90도 돌린 쪽이다
        self.Y = np.array([a[1], -a[0], 0.]) if out is None else np.array([out[0], out[1], 0.]) / np.linalg.norm(out)

    def p(self, x, y, z): return self.o + self.X * x + self.Y * y + Z * z
    def at(self, x, y, z=0.): return Frame(self.p(x, y, z), self.X[:2], self.Y[:2])
    def flip(self): return Frame(self.o, -self.X[:2], -self.Y[:2])


class Mesh:
    def __init__(self):
        self.P, self.N, self.UV, self.mat, self.tint, self.group, self.lm, self.wear, self.room, self.glow = [], [], [], [], [], [], [], [], [], []
        self.sheet = []; self.sheets = []      # sheets = 빛 지도의 판(네 꼭짓점, 밀도, 방). 한 벽을 이루는 면들이 판 하나를 나눠 쓴다(sheet = 면마다의 판 번호, 없으면 -1)
        self.lights = []; self.marks = []      # marks = 형상 대신 자리만 적는 것(블라인드)
        self.more = {}      # 면 번호 -> 창과 얼룩에만 있는 값(kit/panes.py, kit/stains.py)

    def __len__(self): return len(self.P)

    def quad(self, P, mat, hint=None, uv=None, tint=(1, 1, 1), group="solid", lm=False, wear=0., normals=None, room=0, glow=0., sheet=-1):
        """P (4,3): 차례로 도는 네 꼭짓점. hint가 있으면 그쪽을 바라보게 뒤집는다. uv가 없으면 첫 변을 u, 넷째 변을 v로 한 m 단위."""
        P = np.asarray(P, float); n = np.cross(P[1] - P[0], P[3] - P[0]); ln = np.linalg.norm(n)
        if ln < 1e-12: return
        n = n / ln
        if uv is None:
            a = P[1] - P[0]; la = np.linalg.norm(a); a = a / max(la, 1e-9); b = np.cross(n, a); uv = np.array([[np.dot(q - P[0], a), np.dot(q - P[0], b)] for q in P])
        uv = np.asarray(uv, float)
        if hint is not None and np.dot(n, hint) < 0:
            P, uv, n = P[::-1], uv[::-1], -n
            normals = None if normals is None else np.asarray(normals)[::-1]
        self.P.append(P); self.N.append(np.tile(n, (4, 1)) if normals is None else np.asarray(normals, float)); self.UV.append(uv)
        self.mat.append(mat); self.tint.append(tint); self.group.append(group); self.lm.append(lm); self.wear.append(wear); self.room.append(room); self.glow.append(glow); self.sheet.append(sheet)

    def spread(self, F, x, z, y, room, lm=1.):
        """벽 하나의 빛 지도 판을 만든다. 창과 문에 갈리고 마감이 바뀌어도 빛은 한 장으로 이어진다. 반환: 번호(quad의 sheet)."""
        self.sheets.append((np.array([F.p(x[0], y, z[0]), F.p(x[1], y, z[0]), F.p(x[1], y, z[1]), F.p(x[0], y, z[1])]), float(lm), room, F.Y * -1.)); return len(self.sheets) - 1

    def rect(self, F, x, z, y, mat, out=1, **k):
        """벽면에 나란한 네모. out=1이면 바깥(+y), -1이면 안쪽을 본다. uv는 벽의 x, z 그대로라 이웃 면과 무늬가 이어진다."""
        (x0, x1), (z0, z1) = x, z
        if x1 - x0 < 1e-6 or z1 - z0 < 1e-6: return
        self.quad([F.p(x0, y, z0), F.p(x1, y, z0), F.p(x1, y, z1), F.p(x0, y, z1)], mat, F.Y * out, uv=[(x0, z0), (x1, z0), (x1, z1), (x0, z1)], **k)

    def flat(self, F, x, y, z, mat, up=1, **k):
        """수평면(바닥, 천장, 지붕). up=1이면 위를 본다."""
        (x0, x1), (y0, y1) = x, y
        if x1 - x0 < 1e-6 or y1 - y0 < 1e-6: return
        self.quad([F.p(x0, y0, z), F.p(x1, y0, z), F.p(x1, y1, z), F.p(x0, y1, z)], mat, Z * up, uv=[(x0, y0), (x1, y0), (x1, y1), (x0, y1)], **k)

    def side(self, F, y, z, x, mat, right=1, **k):
        """벽에 수직인 세로면(창 옆턱, 상자의 옆). right=1이면 +x를 본다."""
        (y0, y1), (z0, z1) = y, z
        if y1 - y0 < 1e-6 or z1 - z0 < 1e-6: return
        self.quad([F.p(x, y0, z0), F.p(x, y1, z0), F.p(x, y1, z1), F.p(x, y0, z1)], mat, F.X * right, uv=[(y0, z0), (y1, z0), (y1, z1), (y0, z1)], **k)

    def box(self, F, x, y, z, mat, faces="xXyYzZ", **k):
        """상자. faces: x=-x면, X=+x면, y, Y, z(아랫면), Z(윗면). 안 보이는 면은 빼서 삼각형을 아낀다."""
        if "x" in faces: self.side(F, y, z, x[0], mat, -1, **k)
        if "X" in faces: self.side(F, y, z, x[1], mat, 1, **k)
        if "y" in faces: self.rect(F, x, z, y[0], mat, -1, **k)
        if "Y" in faces: self.rect(F, x, z, y[1], mat, 1, **k)
        if "z" in faces: self.flat(F, x, y, z[0], mat, -1, **k)
        if "Z" in faces: self.flat(F, x, y, z[1], mat, 1, **k)

    def wall(self, F, x, z, y, holes, mat, out=1, **k):
        """구멍(창, 문) 뚫린 벽면. holes: [(x0, x1, z0, z1)]. 구멍의 가장자리로 격자를 나눠 구멍이 아닌 칸만 깐다."""
        xs = sorted({x[0], x[1], *[v for h in holes for v in h[:2] if x[0] < v < x[1]]}); zs = sorted({z[0], z[1], *[v for h in holes for v in h[2:] if z[0] < v < z[1]]})
        inside = lambda cx, cz: any(h[0] < cx < h[1] and h[2] < cz < h[3] for h in holes)
        for j in range(len(zs) - 1):
            i = 0
            while i < len(xs) - 1:
                if inside((xs[i] + xs[i + 1]) / 2, (zs[j] + zs[j + 1]) / 2): i += 1; continue
                e = i      # 구멍이 아닌 칸을 가로로 이어 붙여 면 수를 줄인다
                while e + 1 < len(xs) - 1 and not inside((xs[e + 1] + xs[e + 2]) / 2, (zs[j] + zs[j + 1]) / 2): e += 1
                self.rect(F, (xs[i], xs[e + 1]), (zs[j], zs[j + 1]), y, mat, out, **k); i = e + 1

    def reveal(self, F, hole, y, mat, out=1, sill=None, **k):
        """구멍의 네 옆면(벽 두께). y = (안쪽, 바깥쪽). 창턱만 다른 재질로 할 수 있다."""
        x0, x1, z0, z1 = hole
        self.side(F, y, (z0, z1), x0, mat, 1, **k); self.side(F, y, (z0, z1), x1, mat, -1, **k)
        self.flat(F, (x0, x1), y, z0, sill or mat, 1, **k); self.flat(F, (x0, x1), y, z1, mat, -1, **k)

    def cyl(self, F, c, z, r, mat, n=24, caps="", **k):
        """세로 원기둥. c = (x, y). 옆면은 부드러운 법선."""
        (cx, cy), (z0, z1) = c, z; A = [2 * math.pi * i / n for i in range(n + 1)]; ring = lambda a, zz: F.p(cx + math.cos(a) * r, cy + math.sin(a) * r, zz); nr = lambda a: F.X * math.cos(a) + F.Y * math.sin(a)
        for a, b in zip(A[:-1], A[1:]):
            self.quad([ring(a, z0), ring(b, z0), ring(b, z1), ring(a, z1)], mat, nr((a + b) / 2), uv=[(a * r, z0), (b * r, z0), (b * r, z1), (a * r, z1)], normals=[nr(a), nr(b), nr(b), nr(a)], **k)
        for cap, zz, up in (("z", z0, -1), ("Z", z1, 1)):
            if cap in caps:
                for a, b in zip(A[:-1:2], A[2::2]):
                    m = (a + b) / 2; self.quad([F.p(cx, cy, zz), ring(a, zz), ring(m, zz), ring(b, zz)], mat, Z * up, **k)

    def beam(self, a, b, w, d, mat, **k):
        """두 점을 잇는 네모 단면의 부재(기울어진 기둥, 난간대). w, d = 단면의 두 변."""
        a, b = np.asarray(a, float), np.asarray(b, float); t = b - a; L = np.linalg.norm(t); t = t / L; s = np.cross(t, Z); s = s / np.linalg.norm(s) if np.linalg.norm(s) > 1e-6 else np.array([1., 0., 0.]); u = np.cross(s, t)
        c = [(-w / 2, -d / 2), (w / 2, -d / 2), (w / 2, d / 2), (-w / 2, d / 2)]; R = lambda q, e: q + s * e[0] + u * e[1]
        for i in range(4):
            e0, e1 = c[i], c[(i + 1) % 4]; mid = s * (e0[0] + e1[0]) + u * (e0[1] + e1[1]); self.quad([R(a, e0), R(a, e1), R(b, e1), R(b, e0)], mat, mid, **k)
        self.quad([R(a, e) for e in c], mat, -t, **k); self.quad([R(b, e) for e in c], mat, t, **k)

    def light(self, p, color=(1., .94, .86), power=1., room=0, spill=1.):
        """실내등 하나. power = 형광등 한 개를 1로 본 세기, spill = 옆과 위로 새는 빛의 몫(0이면 천장에 묻힌 등)."""
        self.lights.append(dict(p=[float(v) for v in p], color=list(color), power=power, room=room, spill=spill))

    def arrays(self):
        n = len(self.P); P = np.asarray(self.P).reshape(-1, 3); N = np.asarray(self.N).reshape(-1, 3); UV = np.asarray(self.UV).reshape(-1, 2)
        return dict(n=n, P=P, N=N, UV=UV, mat=np.asarray(self.mat), tint=np.asarray(self.tint, float), group=np.asarray(self.group), lm=np.asarray(self.lm), wear=np.asarray(self.wear, float), room=np.asarray(self.room), glow=np.asarray(self.glow, float), sheet=np.asarray(self.sheet))


def pack_lightmap(mesh, size=1024, density=16, pad=2, blocks=()):
    """lm인 면마다 빛 지도의 네모 자리를 준다. lm 값은 밀도의 배율이다(1 = 보통, 2 = 두 배로 촘촘히). 판(sheets)에 딸린 면은 그 판의 자리를 나눠 갖는다.
    blocks = 면이 아닌 네모(방의 빛 격자)의 크기 [(가로, 세로) 화소]. 밀도와 상관없이 그 크기로 자리를 받는다.
    반환: (n,4,2)의 uv1(0~1, 자리가 없는 면은 -1), 실제로 쓴 밀도, blocks의 왼쪽 위 화소, 구울 판들 {P (m,4,3), N (m,3), room (m), rect (m,4) = 왼쪽 위와 가로·세로 화소}.

    선반 방식: 높이 순으로 줄에 채운다. 안 들어가면 밀도를 낮춰 다시 한다. 면의 가장자리에서 반 화소 들여 이웃 자리의 값이 번지지 않게 한다.
    """
    A = mesh.arrays(); P = A["P"].reshape(-1, 4, 3); lone = np.nonzero((A["lm"] > 0) & (A["sheet"] < 0))[0]; S = mesh.sheets; Q = np.concatenate([P[lone], np.array([s[0] for s in S]).reshape(-1, 4, 3)]); k = np.concatenate([A["lm"][lone].astype(float), [s[1] for s in S]]); N = np.concatenate([A["N"].reshape(-1, 4, 3)[lone, 0], np.array([s[3] for s in S]).reshape(-1, 3)]); rooms = np.concatenate([A["room"][lone], [s[2] for s in S]]).astype(int)
    W = np.linalg.norm(Q[:, 1] - Q[:, 0], axis=1) * k; H = np.linalg.norm(Q[:, 3] - Q[:, 0], axis=1) * k; B = np.asarray(blocks, int).reshape(-1, 2)
    while True:
        w = np.concatenate([np.maximum(2, np.ceil(W * density)).astype(int), B[:, 0]]) + pad; h = np.concatenate([np.maximum(2, np.ceil(H * density)).astype(int), B[:, 1]]) + pad; order = np.argsort(-h, kind="stable"); x = y = row = 0; at = np.zeros((len(w), 2), int); ok = True
        for i in order:
            if x + w[i] > size: x, y, row = 0, y + row, 0
            if y + h[i] > size or w[i] > size: ok = False; break
            at[i] = (x, y); x += w[i]; row = max(row, h[i])
        if ok: break
        density *= .88
    uv1 = np.full((A["n"], 4, 2), -1.); half = pad / 2 + .5; m = len(Q); lo = at[:m] + half; hi = at[:m] + np.column_stack([w[:m], h[:m]]) - half
    for j, i in enumerate(lone): (x0, y0), (x1, y1) = lo[j], hi[j]; uv1[i] = np.array([(x0, y0), (x1, y0), (x1, y1), (x0, y1)]) / size
    for i in np.nonzero((A["lm"] > 0) & (A["sheet"] >= 0))[0]:
        j = len(lone) + A["sheet"][i]; q = Q[j]; u, v = q[1] - q[0], q[3] - q[0]; d = P[i] - q[0]; s, t = d @ u / (u @ u), d @ v / (v @ v); uv1[i] = (lo[j] + np.column_stack([s, t]) * (hi[j] - lo[j])) / size
    return uv1, density, at[m:] + pad // 2, dict(P=Q, N=N, room=rooms, rect=np.column_stack([at[:m] + pad // 2, w[:m] - pad, h[:m] - pad]))
