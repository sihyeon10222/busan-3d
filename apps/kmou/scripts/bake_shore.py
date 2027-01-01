"""바다가 읽는 물가 그림을 이 앱의 땅에서 굽는다(처음에는 부산 전역을 8m 칸으로 구운 그림을 잘라 써서, 포말이 안벽과 모래에서 몇 m씩 떨어져 있었다).

실행: ../.venv/bin/python -I scripts/bake_shore.py   (build_ground.py 다음). pack.mjs를 거치지 않는다. 1분쯤
읽는 것: work/raw/campus/ground.raw(그려지는 땅의 형상), campus/osm/landuse.json과 campus/cover.json(모래사장과 자갈 해변), ../web/public/data/{sea/shore,global/sea_ctrl}.webp(너울이 드는 정도와 잔잔함)
쓰는 것(0행이 북쪽):
  public/data/sea/shore.webp     1m 칸, 회색. 물가까지 부호 있는 거리(물이 +). d = 3 sinh((v - V0) K): 물가에서 9cm, 10m에서 0.3m, 100m에서 3m 단위로 400m까지
  public/data/sea/shore_s.webp   2m 칸. 낮음과 중간 단계
  public/data/global/sea_ctrl.webp  4m 칸. R = 너울이 드는 정도(0 항만 안 ~ 1 외해), G = 모래사장 가까움, B = 갇힌 물의 잔잔함
너울과 잔잔함은 범위 밖의 해안선까지 봐야 하고 넓게 흐린 값이라 부산 3D의 것을 그대로 쓴다. 뭍의 칸은 가장 가까운 물의 값으로 채운다.
"""
import json
import struct
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent / "lib"))
import numpy as np
import shapely
from affine import Affine
from cover import landuse
from PIL import Image
from rasterio.features import rasterize
from scipy import ndimage as ni
from shapely.geometry import Polygon
from webfmt import BUSAN, E0, N0, NORTH, OUT, RAW, ROOT, SIZE, WEST

N = SIZE
SEA = .03                       # 잔잔한 물의 높이(m). sea-material.ts의 판이 이 높이에 있다
LO, HI, BEND = -16., 400., 3.   # sea-material.ts의 SHORE와 같은 값
K = (np.arcsinh(HI / BEND) - np.arcsinh(LO / BEND)) / 255
encode = lambda d: np.clip(np.round((np.arcsinh(np.clip(d, LO, HI) / BEND) - np.arcsinh(LO / BEND)) / K), 0, 255).astype("u1")


def raw(path):
    b = Path(path).read_bytes(); n = struct.unpack_from("<I", b, 4)[0]; h = json.loads(b[8:8 + n]); T = dict(u8="u1", i8="i1", u16="<u2", i16="<i2", u32="<u4", f32="<f4")
    return h, {s["name"]: np.frombuffer(b, T[s["type"]], s["count"] * s["comps"], 8 + n + s["off"]).reshape(-1, s["comps"]) for s in h["sections"]}


def cut(T):
    """삼각형에서 수면 위에 있는 조각(다각형). 물에 잠긴 비탈은 물이다."""
    y = T[..., 1] - SEA; up = y > 0; whole = up.all(1); out = [shapely.polygons(np.concatenate([T[whole], T[whole][:, :1]], 1)[..., [0, 2]])]
    for t, v in zip(T[up.any(1) & ~whole], y[up.any(1) & ~whole]):
        c = []
        for i in range(3):
            a, b, p, q = v[i], v[(i + 1) % 3], t[i], t[(i + 1) % 3]
            if a > 0: c.append(p[[0, 2]])
            if (a > 0) != (b > 0): c.append((p + (q - p) * a / (a - b))[[0, 2]])
        if len(c) > 2: out.append(np.array([Polygon(c)]))
    return np.concatenate(out)


if __name__ == "__main__":
    h, D = raw(RAW / "campus/ground.raw"); V = D["s_pos"].astype("f8") + h["origin"]; T = V[D["s_idx"].reshape(-1, 3)]; n = np.cross(T[:, 1] - T[:, 0], T[:, 2] - T[:, 0]); flat = np.abs(n[:, 1]) > .02 * np.linalg.norm(n, axis=1); g = cut(T[flat])
    # 0.5m 칸으로 찍어 부호 있는 거리를 재고 1m로 줄인다. 물가의 선이 화소의 계단을 따라 흔들리지 않는다
    f = 2; dry = rasterize([(p, 1) for p in g if not p.is_empty], out_shape=(N * f, N * f), transform=Affine(1 / f, 0, -SIZE / 2, 0, 1 / f, -SIZE / 2), dtype="uint8", all_touched=False).astype(bool); dry = ni.binary_closing(dry, iterations=1) | dry
    lab, k = ni.label(~dry); size = np.bincount(lab.ravel()); wet = ~dry & (size[lab] > 400 * f * f)      # 땅속의 낮은 틈은 물이 아니다
    d = np.where(wet, ni.distance_transform_edt(wet) - .5, .5 - ni.distance_transform_edt(~wet)).astype("f4") / f; d = ni.gaussian_filter(d, .8); d1 = d.reshape(N, f, N, f).mean((1, 3)); water = d1 > 0
    print("육지", round(float(1 - water.mean()), 3), "물가의 길이쯤", int((np.abs(d1) < .5).sum()), "m")
    # ---------- 4m 그림: 너울, 모래사장, 잔잔함
    n4 = N // 4; mean4 = lambda a: a.reshape(n4, 4, n4, 4).mean((1, 3)); beach = [Polygon(a["outline"]).buffer(0) for a in landuse() if a["kind"] in ("beach", "pebble")]
    b = rasterize([(p, 1) for p in beach], out_shape=(n4, n4), transform=Affine(4, 0, WEST, 0, -4, NORTH), dtype="uint8", all_touched=True).astype(bool); G = np.clip(1 - (ni.distance_transform_edt(~b) * 4 - 12) / 50, 0, 1); G = G * G * (3 - 2 * G)
    def busan(name, c):
        im = Image.open(BUSAN / "web/public/data" / name).convert("RGB"); k = im.width / 18000; x0, y0 = (WEST + 9000) * k, (9000 - NORTH) * k; return np.asarray(im.getchannel(c).resize((n4, n4), Image.BILINEAR, box=(x0, y0, x0 + SIZE * k, y0 + SIZE * k)), "f4") / 255
    was = busan("sea/shore.webp", 0) * 127.5 - 16 > 6; near = ni.distance_transform_edt(~was, return_distances=False, return_indices=True); fill = lambda a: ni.gaussian_filter(a[near[0], near[1]], 1.5); swell, calm = fill(busan("sea/shore.webp", 1)), fill(busan("global/sea_ctrl.webp", 2))
    q8 = lambda a: np.clip(np.round(a * 255), 0, 255).astype("u1"); sizes = {}
    def save(name, a, **how): p = OUT / name; p.parent.mkdir(parents=True, exist_ok=True); Image.fromarray(a).save(p, method=6 if a.shape[0] <= 2048 else 4, exact=True, **how); sizes[p.name] = f"{p.stat().st_size / 1e3:.0f}KB"
    rgb = lambda a: np.repeat(a[..., None], 3, -1); save("sea/shore.webp", rgb(encode(d1)), lossless=True); save("sea/shore_s.webp", rgb(encode(d1.reshape(N // 2, 2, N // 2, 2).mean((1, 3)))), lossless=True); save("global/sea_ctrl.webp", np.dstack([q8(swell), q8(G), q8(calm)]), lossless=True)
    print(sizes, "모래사장", len(beach), "K", round(float(K), 6))
