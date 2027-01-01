"""그려진 땅(work/raw/campus/ground.raw)의 삼각형 위에 평면 도형을 그대로 얹는다.

격자 높이(work/height.npy)로 얹으면 비탈과 갓돌 곁에서 그려진 면과 몇 cm 어긋나, 표시를 4cm나 띄워야 했다. 옆에서 보면 떠 있는 판이다.
땅의 삼각형마다 잘라 붙이면 어디서나 면에 붙어 있어 몇 mm만 띄우면 된다.
"""
import json
import struct

import numpy as np
import shapely
from webfmt import E0, N0, RAW, TYPES


class Ground:
    def __init__(self, region):
        b = (RAW / "campus/ground.raw").read_bytes(); n = struct.unpack_from("<I", b, 4)[0]; h = json.loads(b[8:8 + n]); D = {s["name"]: np.frombuffer(b, TYPES[s["type"]], s["count"] * s["comps"], 8 + n + s["off"]).reshape(-1, s["comps"]) for s in h["sections"]}
        V = np.column_stack([D["s_pos"][:, 0] + E0, N0 - D["s_pos"][:, 2], D["s_pos"][:, 1]]).astype("f8"); N = np.column_stack([D["s_nrm"][:, 0], -D["s_nrm"][:, 2], D["s_nrm"][:, 1]]) / 127.; T = D["s_idx"].reshape(-1, 3); T = T[D["s_mat"][T[:, 0], 0] != h["materials"].index("curb")]; x0, y0, x1, y1 = region.bounds; c = V[T].mean(1); T = T[(c[:, 0] > x0) & (c[:, 0] < x1) & (c[:, 1] > y0) & (c[:, 1] < y1)]; f = np.cross(V[T[:, 1]] - V[T[:, 0]], V[T[:, 2]] - V[T[:, 0]]); T = T[f[:, 2] > .3 * np.linalg.norm(f, axis=1)]
        self.V, self.N = V[T], N[T]; self.name = np.array(h["materials"])[D["s_mat"][T[:, 0], 0]]; self.poly = shapely.polygons(self.V[:, :, :2]); self.tree = shapely.STRtree(self.poly)

    def bary(self, t, P):
        a, b, c = (self.V[t, k, :2] for k in range(3)); d = lambda u, v: u[..., 0] * v[..., 1] - u[..., 1] * v[..., 0]; D = d(b - a, c - a); u, v = d(P - a, c - a) / D, d(b - a, P - a) / D; return np.stack([1 - u - v, u, v], -1)

    def height(self, P, low=False):
        """점마다 그려진 땅의 높이. 갓돌 자리에서는 두 면이 만나므로 높은 쪽(low면 낮은 쪽)을 준다. 면이 없으면 NaN."""
        P = np.atleast_2d(np.asarray(P, float)); q, t = self.tree.query(shapely.points(P), predicate="intersects"); z = (self.bary(t, P[q]) * self.V[t, :, 2]).sum(-1); out = np.full(len(P), np.inf if low else -np.inf); (np.minimum if low else np.maximum).at(out, q, z); out[np.isinf(out)] = np.nan; return out

    def lay(self, shape, only=None, lift=.004):
        """도형을 땅의 삼각형마다 자른 조각들. only = 얹을 땅의 재질들. 반환: [(점(n,3), 법선(n,3))]. 조각은 볼록하다(도형이 볼록하면)."""
        out = []
        for g in shapely.get_parts(shape):
            if g.geom_type != "Polygon" or g.is_empty: continue
            t = self.tree.query(g, predicate="intersects"); t = t if only is None else t[np.isin(self.name[t], only)]
            for i, q in zip(t, shapely.intersection(self.poly[t], g)):
                for r in shapely.get_parts(q):
                    if r.geom_type != "Polygon" or r.area < 2e-4: continue
                    c = np.array(r.exterior.coords[:-1]); c = c if r.exterior.is_ccw else c[::-1]; w = self.bary(np.full(len(c), i), c); n = w @ self.N[i]; out.append((np.column_stack([c, w @ self.V[i, :, 2] + lift]), n / np.linalg.norm(n, axis=1)[:, None]))
        return out
