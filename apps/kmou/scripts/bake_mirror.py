"""유리가 비출 캠퍼스를 위에서 본 그림 두 장으로 굽는다. 화면은 반사된 시선을 이 높이 위로 걸어, 맞은편의 건물과 나무와 땅을 찾는다(src/features/campus/lib/reflection.ts).

실행: ../.venv/bin/python -I scripts/bake_mirror.py   (build_ground, build_buildings, build_trees, build_ships 다음. pack.mjs를 거치지 않는다). 10초쯤
읽는 것: work/raw/campus/{ground,cell_*,ships}.raw, work/raw/vegetation/plants.raw, campus/materials.json
쓰는 것(public/data/global, 0행이 북쪽. _s는 낮음과 중간 단계가 받는 절반 크기):
  mirror_h.webp  R = 땅과 지붕의 높이, G = 수관의 꼭대기, B = 수관의 밑(모두 해발, 1이 STEP m). 나무가 없으면 G = 0
  mirror_c.webp  왼쪽 절반 = 땅과 외벽의 색, 오른쪽 절반 = 수관의 색(선형 반사율의 제곱근). 건물의 가장자리 칸은 지붕이 아니라 그 벽의 색이다
"""
import json
import sys
from pathlib import Path

sys.path[:0] = [str(Path(__file__).resolve().parent / "lib"), str(Path(__file__).resolve().parent)]
import numpy as np
import shapely
from affine import Affine
from bake_shade import N, ground, json_head, raw, tops
from PIL import Image
from rasterio.features import rasterize
from scipy import ndimage as ni
from webfmt import OUT, RAW, ROOT, SIZE

SIDE, CX, CZ, STEP = 1024, -110, 100, .6      # 한 변(m), 가운데(three 좌표), 높이의 눈금. mirror-walk.ts의 값과 같아야 한다
SKIP = {"void", "window_far", "glass_panel", "window", "led"}
TABLE = json.loads((ROOT / "campus/materials.json").read_text())["materials"]; COLOR = np.array([m["color"] for m in TABLE]); GLASSY = np.array([m["name"] in SKIP for m in TABLE])
cut = (slice(int(CZ - SIDE / 2 + SIZE / 2), int(CZ + SIDE / 2 + SIZE / 2)), slice(int(CX - SIDE / 2 + SIZE / 2), int(CX + SIDE / 2 + SIZE / 2)))
T0 = Affine(1, 0, CX - SIDE / 2, 0, 1, CZ - SIDE / 2)


def tris(f):
    """삼각형의 꼭짓점(three 좌표)과 색, 재질 번호. 범위 밖은 버린다."""
    h, D = raw(f)
    if "s_idx" not in D: return None
    I = D["s_idx"].reshape(-1, 3); V = D["s_pos"].astype("f8") + h["origin"]; q = V[I]; k = (np.abs(q[..., 0].mean(1) - CX) < SIDE / 2 + 9) & (np.abs(q[..., 2].mean(1) - CZ) < SIDE / 2 + 9); m = D["s_mat"][I[k][:, 0], 0].astype(int); c = (D["s_col"][I[k][:, 0], :3] / 255.) ** 2 * COLOR[m]; return q[k], c, m


def paint(img, shapes, colors):
    """다각형마다 색을 칠한다(뒤의 것이 위에 온다)."""
    if not len(shapes): return
    R = rasterize(zip(shapes, np.arange(1, len(shapes) + 1)), out_shape=(SIDE, SIDE), transform=T0, dtype="int32"); k = R > 0; img[k] = colors[R[k] - 1]



# 수종의 잎 색(푸른 잎, 다 든 잎). src/features/vegetation/lib/species.ts의 값을 어림으로 옮겼다
LEAF = dict(pine=((.044, .062, .03), (.12, .085, .035)), cherry=((.058, .084, .03), (.165, .048, .028)), zelkova=((.055, .084, .028), (.17, .08, .034)), ginkgo=((.075, .108, .032), (.36, .26, .03)), evergreen=((.04, .065, .022), (.1, .09, .03)), oak=((.06, .08, .028), (.16, .09, .035)))


def tone(name, turn): a, b = LEAF.get(name.split("_")[0], LEAF["evergreen"]); return [p + (q - p) * turn for p, q in zip(a, b)]


if __name__ == "__main__":
    T, land = ground(); H = tops(T)[cut]; T, land = T[cut], land[cut]; img = np.tile(np.array([.012, .03, .04]), (SIDE, SIDE, 1))
    q, c, m = tris(RAW / "campus/ground.raw"); paint(img, shapely.polygons(np.concatenate([q[..., [0, 2]], q[:, :1, [0, 2]]], 1)), c)
    for f in [*sorted((RAW / "campus").glob("cell_*.raw")), RAW / "campus/ships.raw"]:
        got = tris(f)
        if got is None or not len(got[0]): continue
        q, c, m = got; n = np.cross(q[:, 1] - q[:, 0], q[:, 2] - q[:, 0]); a = np.linalg.norm(n, axis=1) + 1e-9; n = n / a[:, None]; k = (n[:, 1] > .7) & (a > 4) & ~GLASSY[m]; paint(img, shapely.polygons(np.concatenate([q[k][..., [0, 2]], q[k][:, :1, [0, 2]]], 1)), c[k])
        k = np.nonzero((np.abs(n[:, 1]) < .3) & (a > 5) & ~GLASSY[m])[0]; k = k[np.argsort(a[k])]; P = q[k][..., [0, 2]]; lo, hi = P.min(1), P.max(1); d = n[k][:, [0, 2]]; e = np.where((d[:, :1] * d[:, 1:] < 0), 1, -1)      # 벽: 바깥에서 안으로 2m까지 그 벽의 색
        A = np.column_stack([lo[:, 0], np.where(e[:, 0] > 0, lo[:, 1], hi[:, 1])]); B = np.column_stack([hi[:, 0], np.where(e[:, 0] > 0, hi[:, 1], lo[:, 1])]); ring = np.stack([A + d * .4, B + d * .4, B - d * 2, A - d * 2, A + d * .4], 1); paint(img, shapely.polygons(ring), c[k])
    # 나무: 수관마다 꼭대기와 밑, 색. 잎 사이로 하늘이 비치는 것은 화면이 잡음으로 흉내낸다
    top, bot, leaf = np.zeros((SIDE, SIDE), "f4"), np.full((SIDE, SIDE), 999., "f4"), np.tile(np.array([.05, .08, .02]), (SIDE, SIDE, 1)); h, D = raw(RAW / "vegetation/plants.raw"); V = json_head(OUT / "vegetation/trees.bin")["views"]; rows = [V["rows"][r] for r in V["row"]]; count = 0
    for pre in "fs":
        if f"{pre}_pos" not in D: continue
        for p, s, k, turn in zip(D[f"{pre}_pos"], D[f"{pre}_scale"], D[f"{pre}_kind"][:, 0] % 256, D[f"{pre}_color"][:, 0]):
            x, z = p[0] - CX + SIDE / 2, p[2] - CZ + SIDE / 2
            if not (4 < x < SIDE - 4 and 4 < z < SIDE - 4): continue
            v = rows[k]; r = min(v["radius"] * .7, 4.8) * s[0]; i0, i1, j0, j1 = int(z - r), int(z + r) + 2, int(x - r), int(x + r) + 2; d = np.hypot(np.arange(i0, i1)[:, None] + .5 - z, np.arange(j0, j1)[None] + .5 - x) / r; w = (slice(max(0, i0), i1), slice(max(0, j0), j1)); d = d[max(0, -i0):, max(0, -j0):][:SIDE - max(0, i0), :SIDE - max(0, j0)]
            y = float(T[min(SIDE - 1, int(z)), min(SIDE - 1, int(x))]); hi = y + (v["center"] + v["radius"] * .72 * np.sqrt(np.clip(1 - d * d, 0, 1))) * s[1]; lo = y + max(v["center"] - v["radius"] * .55, .3) * s[1] * (1 - .12 * (1 - d)); on = d < 1; new = on & (hi > top[w]); top[w] = np.where(new, hi, top[w]); bot[w] = np.where(on, np.minimum(bot[w], lo), bot[w]); leaf[w][new] = tone(v["name"], turn / 255); count += 1
    img[(H < .2) & ~land] = (.012, .03, .04); bot[top == 0] = 0; img = np.stack([ni.gaussian_filter(img[..., i], .5) for i in range(3)], -1); leaf = np.stack([ni.gaussian_filter(leaf[..., i], 1.2) for i in range(3)], -1); D = OUT / "global"
    q8 = lambda a: np.clip(np.round(a), 0, 255).astype("u1"); hh = np.dstack([q8(H / STEP), q8(top / STEP), q8(bot / STEP)]); cc = np.concatenate([q8(np.sqrt(np.clip(np.where(np.isfinite(a), a, 0), 0, 1)) * 255) for a in (img, leaf)], 1)
    half = lambda a: a.reshape(a.shape[0] // 2, 2, a.shape[1] // 2, 2, -1).mean((1, 3)).round().astype("u1")
    hs = np.dstack([half(hh[..., :1])[..., 0], hh[::2, ::2, 1], hh[::2, ::2, 2]])      # 수관의 꼭대기와 밑은 평균하면 없는 자리(0)와 섞인다. 하나만 고른다
    for name, a, how in (("mirror_h", hh, dict(lossless=True, exact=True)), ("mirror_c", cc, dict(quality=80)), ("mirror_h_s", (hs + 1) // 2 * 2, dict(lossless=True, exact=True)), ("mirror_c_s", half(cc), dict(quality=60))):      # 높이는 손실 압축이 색차로 섞어 버린다
        p = D / f"{name}.webp"; Image.fromarray(a).save(p, method=6, **how); print(p.name, f"{p.stat().st_size / 1e3:.0f}KB", a.shape)
    print("나무", count, "최고", round(float(H.max()), 1))
