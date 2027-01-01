"""글자를 형상으로 바꾼다(건물 번호, 선체의 이름). 글꼴은 SIL OFL의 Noto Sans KR이고 테두리만 쓴다."""
from functools import cache
from pathlib import Path

import mapbox_earcut as earcut
import numpy as np
from shapely.affinity import affine_transform
from shapely.geometry import Polygon

FONT = Path(__file__).resolve().parents[3] / "assets/fonts/noto-sans-kr/NotoSansKR-Bold.otf"


@cache
def font():
    from fontTools.ttLib import TTFont
    return TTFont(FONT)


@cache
def glyphs(text, height, track=.06):
    """글자를 다각형으로. 대문자의 키가 height m, 왼쪽 아래가 (0, 0). 반환: 다각형과 전체 폭."""
    from fontTools.pens.recordingPen import DecomposingRecordingPen
    f = font(); G, C = f.getGlyphSet(), f.getBestCmap(); k = height / (f["OS/2"].sCapHeight or f["head"].unitsPerEm * .73); x = 0.; out = Polygon()
    for ch in text:
        g = C[ord(ch)]; pen = DecomposingRecordingPen(G); G[g].draw(pen); rings, cur = [], []
        for op, a in pen.value:
            if op == "moveTo": cur = [a[0]]
            elif op == "lineTo": cur.append(a[0])
            elif op == "curveTo": q = [cur[-1], *a]; cur += [tuple((1 - t) ** 3 * q[0][j] + 3 * (1 - t) ** 2 * t * q[1][j] + 3 * (1 - t) * t * t * q[2][j] + t ** 3 * q[3][j] for j in (0, 1)) for t in (.25, .5, .75, 1.)]
            elif op in ("closePath", "endPath") and len(cur) > 2: rings.append(cur)
        P = Polygon()
        for r in sorted((Polygon(r).buffer(0) for r in rings), key=lambda q: -q.area): P = P.symmetric_difference(r)      # 안쪽 고리는 구멍이 된다
        out = out.union(affine_transform(P, [k, 0, 0, k, x, 0])); x += G[g].width * k + track * height
    return out.simplify(height * .006), x - track * height


def triangles(P):
    """다각형(구멍 있음)을 삼각형들로."""
    for g in getattr(P, "geoms", [P]):
        if g.is_empty or g.geom_type != "Polygon" or g.area < 1e-4: continue
        R = [np.array(r.coords[:-1]) for r in (g.exterior, *g.interiors)]; V = np.concatenate(R); T = earcut.triangulate_float64(V, np.cumsum([len(r) for r in R]).astype("uint32")).reshape(-1, 3); yield from V[T]


def plate(m, F, P, y, mat, out=1, **k):
    """벽에 나란한 다각형 판. P는 벽 자리표의 (x, z)."""
    for t in triangles(P): q = [F.p(u, y, v) for u, v in t]; m.quad([*q, q[2]], mat, F.Y * out, uv=[(u, v) for u, v in (*t, t[2])], **k)


def write(m, F, text, height, x, z, y=.04, **k):
    """벽에 글자를 붙인다. x = 왼쪽 끝."""
    from shapely.affinity import translate
    plate(m, F, translate(glyphs(text, height)[0], x, z), y, "paint_color", **k)
