"""범위의 그늘과 하늘 보임을 캠퍼스 형상에서 굽는다(처음에는 부산 전역을 4m 칸으로 구운 그림을 잘라 썼다).

실행: ../.venv/bin/python -I scripts/bake_shade.py   (build_ground.py, build_buildings.py, build_trees.py, build_ships.py 다음). pack.mjs를 거치지 않는다. 2분쯤
읽는 것: work/raw/global/shade.raw(지면 높이), work/raw/campus/{cell_*,ships}.raw(건물과 배의 윗면), work/raw/vegetation/plants.raw(나무의 자리),
         public/data/global/look.bin의 머리말(해의 방향), ../data/work/web/{heights4m.npz, look/sky_golden_light.npy}(범위 밖의 산과 시가지, 하늘의 밝기)
쓰는 것(public/data/global, 0행이 북쪽. _s는 낮음과 중간 단계가 받는 2m 판):
  shade.webp    1m   R = 늦은 오후, G = 한낮의 그늘 천장(지면에서 이 높이까지 그늘. sqrt(m / 300)), B = 지면의 하늘 보임(고도 20도 위)
  horizon.webp  1m   회색. 지면의 하늘 보임(고도 20도 아래). 앱이 shade의 알파에 싣는다(그림을 하나 덜 읽는다. WebP의 알파로 담으면 브라우저의 캔버스가 색을 깨뜨린다)
  rooftop.webp  4m   R = 둘레 지붕의 높이(m), G = 산만으로 생기는 늦은 오후의 그늘 천장, B = 지붕 높이의 하늘 보임(위 띠)
  roofline.webp 4m   회색. 지붕 높이의 하늘 보임(아래 띠). 앱이 rooftop의 알파에 싣는다
나무는 땅만 가린다: 그늘 천장을 1.4m까지만 올리고(더 올리면 먼 나무가 제 그늘에 통째로 잠긴다) 지면의 하늘 보임을 수관이 덮은 만큼 줄인다.
"""
import gzip
import json
import struct
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent / "lib"))
import numpy as np
import shapely
from affine import Affine
from PIL import Image
from rasterio.features import rasterize
from scipy import ndimage as ni
from webfmt import BUSAN, E0, EAST, N0, NORTH, OUT, RAW, SIZE, SOUTH, WEST

N, CELL = SIZE, 1.                 # 1m 칸
JOBS = 4
GOLDEN_ALT = 11.                   # 늦은 오후의 해 고도(도). src/features/look/lib/sky.ts의 GOLDEN_ALT와 같아야 한다. 하늘 자료의 7도로는 눈높이의 캠퍼스가 거의 다 그늘에 잠긴다
AZ = 24                            # 하늘을 보는 방위의 수
NEAR = (1, 2, 3, 5, 8, 12, 18, 27, 40, 60, 90)                    # 1m 그림에서 가림을 찾는 거리(m)
FAR = (120, 170, 240, 340, 500, 800, 1300, 2100, 3000)            # 4m 그림에서 찾는 거리. 범위 밖의 산과 시가지까지 본다
PAD = 800                          # 4m 그림의 둘레에 붙이는 칸 수(3.2km)
CANOPY = (.62, .72)                # 수관이 빽빽한 곳의 땅이 잃는 하늘빛(위 띠, 아래 띠)
q8 = lambda x: np.clip(np.round(np.asarray(x) * 255), 0, 255).astype("u1")
t0 = time.time()
log = lambda *a: print(f"{time.time() - t0:5.0f}초", *a, flush=True)


def raw(path):
    b = Path(path).read_bytes(); n = struct.unpack_from("<I", b, 4)[0]; h = json.loads(b[8:8 + n]); T = dict(u8="u1", i8="i1", u16="<u2", i16="<i2", u32="<u4", f32="<f4")
    return h, {s["name"]: np.frombuffer(b, T[s["type"]], s["count"] * s["comps"], 8 + n + s["off"]).reshape(-1, s["comps"]) for s in h["sections"]}


def ground():
    """지면 높이(1m 칸). 앱이 읽는 2m 그림과 같은 값을 같은 방식(칸 가운데 사이의 직선)으로 늘린다."""
    h, D = raw(RAW / "global/shade.raw"); n = h["ground"]["size"]; b = D["ground"][:, 0]; g = (b[:n * n].astype("u2") | (b[n * n:].astype("u2") << 8)).astype("<i2").reshape(n, n); z = np.cumsum(g, 1, dtype="i4") / h["ground"]["scale"]; k = N // n
    return ni.zoom(z.astype("f4"), k, order=1, mode="nearest", grid_mode=True), np.repeat(np.repeat(D["land"].reshape(n, n) > 0, k, 0), k, 1)


def tops(T):
    """건물과 배의 위를 본 면을 가장 높은 값으로 찍는다. 창턱처럼 작은 면은 뺀다."""
    Q, Z = [], []
    for f in [*sorted((RAW / "campus").glob("cell_*.raw")), RAW / "campus/ships.raw"]:
        if not f.exists(): continue
        h, D = raw(f)
        if "s_idx" not in D: continue
        V = D["s_pos"].astype("f8") + h["origin"]; q = V[D["s_idx"].reshape(-1, 3)]; n = np.cross(q[:, 1] - q[:, 0], q[:, 2] - q[:, 0]); a = np.linalg.norm(n, axis=1); m = (np.abs(n[:, 1]) > .4 * a) & (np.abs(n[:, 1]) > .8); Q.append(q[m][..., [0, 2]]); Z.append(q[m][..., 1].max(1))
    Q, Z = np.concatenate(Q), np.concatenate(Z); o = np.argsort(Z); H = np.full((N, N), -99., "f4"); g = shapely.polygons(np.concatenate([Q[o], Q[o][:, :1]], 1)); rasterize(zip(g, Z[o]), out=H, transform=Affine(1, 0, -SIZE / 2, 0, 1, -SIZE / 2)); log("위를 본 면", len(Q)); return np.maximum(H, T)


def trees(T):
    """수관이 땅을 덮은 정도(0~1)와 수관 꼭대기의 높이."""
    p = RAW / "vegetation/plants.raw"; K, H = np.zeros((N, N), "f4"), T.copy()
    if not p.exists(): print("plants.raw가 없어 나무의 그늘을 굽지 않는다"); return K, H
    h, D = raw(p); sheet = json_head(OUT / "vegetation/trees.bin")["views"]; R = np.array([sheet["rows"][r]["radius"] for r in sheet["row"]]); C = np.array([sheet["rows"][r]["center"] for r in sheet["row"]])
    for pre in "fs":
        if f"{pre}_pos" not in D: continue
        P, S, k = D[f"{pre}_pos"], D[f"{pre}_scale"], D[f"{pre}_kind"][:, 0] % 256; r = np.minimum(R[k] * .62, 4.6) * S[:, 0]; top = C[k] * S[:, 1] + R[k] * .55 * S[:, 1]
        for x, z, a, t in zip(P[:, 0] + SIZE / 2, P[:, 2] + SIZE / 2, r, top):
            i0, i1, j0, j1 = max(0, int(z - a)), min(N, int(z + a) + 2), max(0, int(x - a)), min(N, int(x + a) + 2)
            if i1 <= i0 or j1 <= j0: continue
            d = np.hypot(np.arange(i0, i1)[:, None] + .5 - z, np.arange(j0, j1)[None] + .5 - x) / a; c = np.clip((1 - d) * 2.2, 0, 1); w = K[i0:i1, j0:j1]; np.maximum(w, c, out=w); y = T[min(N - 1, max(0, int(z))), min(N - 1, max(0, int(x)))]; w = H[i0:i1, j0:j1]; np.maximum(w, np.where(d < .8, y + t * (1 - .35 * d), -99), out=w)
    log("나무", sum(len(D[f"{p}_pos"]) for p in "fs" if f"{p}_pos" in D), "덮은 땅", round(float(K.mean()), 3)); return K, H


def json_head(path): b = gzip.decompress(Path(path).read_bytes()); n = struct.unpack_from("<I", b, 4)[0]; return json.loads(b[8:8 + n])


def ceiling(H, e, a, cell, reach, first):
    """그늘 천장: 해 쪽으로 물러나며 높이에서 (거리 x tan 고도)를 뺀 값의 최댓값. 두 배씩 건너뛰며 쌓는다."""
    di, dj = -np.cos(a) / cell, np.sin(a) / cell; f = lambda A, m: ni.shift(A, (-di * m, -dj * m), order=1, mode="constant", cval=-99., prefilter=False); C = f(H, first) - first * np.tan(e); m = cell
    while m < reach: C = np.maximum(C, f(C, m) - m * np.tan(e)); m *= 2
    return C


def moved(A, di, dj):
    """칸 단위로 옮긴 그림(가장자리는 늘인다)."""
    n, m = A.shape; return A[np.clip(np.arange(n) + di, 0, n - 1)][:, np.clip(np.arange(m) + dj, 0, m - 1)]


if __name__ == "__main__":
    T, land = ground(); H = tops(T); K, HT = trees(T); log("높이: 최고", round(float(H.max()), 1), "m")
    # ---------- 둘레 3.2km를 붙인 4m 그림: 범위 안은 우리 형상, 밖은 부산 3D의 높이
    B = np.load(BUSAN / "data/work/web/heights4m.npz"); n4 = N // 4; r0, c0 = int((9000 - NORTH) / 4) - PAD, int((WEST + 9000) / 4) - PAD; size = n4 + 2 * PAD; idx = np.ix_(np.clip(np.arange(r0, r0 + size), 0, 4499), np.clip(np.arange(c0, c0 + size), 0, 4499)); H4, T4 = B["H"][idx].astype("f4"), B["T"][idx].astype("f4"); mid = slice(PAD, PAD + n4); own = (mid, mid)
    box4 = lambda A, how: how(A.reshape(n4, 4, n4, 4), axis=(1, 3)); H4[own], T4[own] = box4(H, np.max), box4(T, np.mean)
    times = json_head(OUT / "global/look.bin")["times"]; times["golden"]["alt"] = GOLDEN_ALT; caps = {}; up = lambda A: ni.zoom(A, 4, order=1, mode="nearest", grid_mode=True)
    for k, reach in (("golden", 1000), ("noon", 500)):
        e, a = np.radians(times[k]["alt"]), np.radians(times[k]["az"])
        with ThreadPoolExecutor(3) as ex: near, wood, far = ex.map(lambda q: ceiling(*q), [(H, e, a, 1., reach, 1.5), (HT, e, a, 1., 160, 1.5), (np.where(H4 - T4 > 60, H4, T4) if k == "golden" else T4, e, a, 4., 8000, 24.)])
        hill = far[own]; caps[k] = np.maximum(np.maximum(near, up(hill)), np.minimum(wood, T + 1.4))
        if k == "golden": hillcap = np.sqrt(np.clip(ceiling(T4, e, a, 4., 8000, 24.)[own] - T4[own], 0, 300) / 300)
        log("그늘 천장", k, "고도", times[k]["alt"], "그늘진 땅", round(float((caps[k] > T + .5)[land].mean()), 3))
    # ---------- 하늘 보임. 두 띠의 무게는 부산 3D의 bake_global.py와 같다(앱의 sky-light-node가 같은 20도에서 하늘을 나눈다)
    L = np.load(BUSAN / "data/work/web/look/sky_golden_light.npy")[256:].mean(-1); el = np.radians((np.arange(256) + .5) / 256 * 90); cut = round(20 / 90 * 256); top4 = ni.uniform_filter(ni.maximum_filter((H4 - T4)[PAD - 20:PAD + n4 + 20, PAD - 20:PAD + n4 + 20], 7), 9)[20:-20, 20:-20]

    def sector(q):
        a = 2 * np.pi * (q + .5) / AZ; col = int(((a / (2 * np.pi)) + .5) % 1 * 1024); s = np.take(L, np.arange(col - 32, col + 33) % 1024, axis=1).mean(1); cu = [np.r_[np.cumsum(w[::-1])[::-1], 0.] for w in (np.where(np.arange(256) < cut, s * np.cos(el) ** 2, 0), np.where(np.arange(256) >= cut, s * np.cos(el) * np.sin(el), 0))]
        hr = np.zeros((n4, n4), "f4"); base = T4[own] + top4 + 1; hf = np.zeros((n4, n4), "f4"); steps = lambda m, c: (int(round(np.sin(a) * m / c)), int(round(np.cos(a) * m / c)))      # a는 three 방위(동에서 남으로). 행은 남쪽으로 커진다
        for m in (8, 16, 28, 44, 70, *FAR):
            di, dj = steps(m, 4); i = H4[np.ix_(np.clip(np.arange(n4) + PAD + di, 0, size - 1), np.clip(np.arange(n4) + PAD + dj, 0, size - 1))]; np.maximum(hr, (i - base) / m, out=hr)
            if m in FAR: np.maximum(hf, (i - T4[own]) / m, out=hf)
        hf = ni.gaussian_filter(hf, 1.5); hg = np.repeat(np.repeat(hf, 4, 0), 4, 1)      # 먼 지붕의 모서리가 방위마다 줄무늬로 남지 않게 흐린다
        for m in NEAR: d = max(m, 1.); np.maximum(hg, (moved(H, *steps(m, 1)) - T) / d, out=hg)
        see = lambda h: [np.interp(np.degrees(np.arctan(h)) / 90 * 256, np.arange(257), c).astype("f4") for c in cu]
        return see(hg), see(hr), [c[0] for c in cu]

    gl, gh, rl, rh = np.zeros((N, N), "f4"), np.zeros((N, N), "f4"), np.zeros((n4, n4), "f4"), np.zeros((n4, n4), "f4"); tot = [0., 0.]
    with ThreadPoolExecutor(JOBS) as ex:
        for g, r, t in ex.map(sector, range(AZ)): gl += g[0]; gh += g[1]; rl += r[0]; rh += r[1]; tot = [tot[0] + t[0], tot[1] + t[1]]
    gl, rl, gh, rh = gl / tot[0], rl / tot[0], gh / tot[1], rh / tot[1]; log("하늘 보임(땅의 평균) 아래 띠", round(float(gl[land].mean()), 3), "위 띠", round(float(gh[land].mean()), 3))
    shade = ni.gaussian_filter(K, 1.6); gh, gl = ni.gaussian_filter(gh, .7) * (1 - CANOPY[0] * shade), ni.gaussian_filter(gl, .7) * (1 - CANOPY[1] * shade)
    # ---------- 적기
    cap = lambda C: np.sqrt(np.clip(C - T, 0, 300) / 300); planes = [cap(caps["golden"]), cap(caps["noon"]), gh, gl]; sea = ~ni.binary_dilation(land, iterations=60)
    for p in planes[:2]: p[p < .012] = 0
    for p in planes[2:]: p[sea & (p > .97)] = 1      # 먼바다는 한 값으로 눌러 파일을 줄인다
    D = OUT / "global"; D.mkdir(parents=True, exist_ok=True); half = lambda a: a.reshape(N // 2, 2, N // 2, 2).mean((1, 3)); sizes = {}

    def save(name, a, **how): p = D / f"{name}.webp"; Image.fromarray(a).save(p, method=6 if a.shape[0] <= 2048 else 4, **how); sizes[p.name] = p.stat().st_size

    save("shade", np.dstack([q8(p) for p in planes[:3]]), lossless=True, exact=True); save("horizon", q8(planes[3]), quality=88)
    # 작은 판: 천장은 42단계, 하늘 보임은 32단계로 거칠게 적어 받는 양을 줄인다
    step = lambda a, k: np.round(np.clip(a, 0, 1) * k) / k
    save("shade_s", np.dstack([q8(step(half(planes[0]), 42)), q8(step(half(planes[1]), 42)), q8(step(half(planes[2]), 32))]), lossless=True, exact=True); save("horizon_s", q8(half(planes[3])), quality=70)
    save("rooftop", np.dstack([np.clip(top4, 0, 255).astype("u1"), q8(hillcap), q8(ni.gaussian_filter(rh, 1.2))]), lossless=True, exact=True); save("roofline", q8(ni.gaussian_filter(rl, 1.2)), quality=85)
    log({k: f"{v / 1e3:.0f}KB" for k, v in sizes.items()})
