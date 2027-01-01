"""밤의 가로등 빛을 땅에 구운 그림. 실측 조도가 아니라 build_props.py가 세운 등의 자리와 세기로 셈한 연출값이다.

실행: ../.venv/bin/python -I scripts/bake_lamps.py   (build_props.py, build_ships.py 다음). pack.mjs를 거치지 않는다. 10초쯤
읽는 것: work/raw/campus/{props,ships}.raw
쓰는 것: public/data/global/lamps.webp(2m 칸), lamps_s.webp(4m 칸. 낮음과 중간 단계), 0행이 북쪽. 값은 세기의 제곱근
           R = 가로등이 평평한 땅에 주는 빛(세기 x cos / 거리의 제곱. 1이 FULL), G = 빈 칸(부산 3D의 그림에서는 가게의 불빛), B = 실습선의 갑판 등
가까운 등은 앱이 하나씩 센다(src/shared/tsl/lamps.ts). 이 그림은 그 밖의 먼 등과, 바다에 비치는 불빛이 읽는다.
"""
import json
import struct
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent / "lib"))
import numpy as np
from PIL import Image
from webfmt import OUT, RAW, SIZE

FULL = .04      # src/shared/tsl/lamps.ts의 LAMP_FULL과 같은 값
CELL = 2.
N = int(SIZE / CELL)
QUAY = 2.6      # 배 곁의 부두 높이(m). build_ships.py의 QUAY_Y와 같은 값
REACH = 45.     # 등 하나가 땅을 비추는 거리(m)


def raw(path):
    b = Path(path).read_bytes(); n = struct.unpack_from("<I", b, 4)[0]; h = json.loads(b[8:8 + n]); T = dict(u8="u1", i8="i1", u16="<u2", i16="<i2", u32="<u4", f32="<f4")
    return h, {s["name"]: np.frombuffer(b, T[s["type"]], s["count"] * s["comps"], 8 + n + s["off"]).reshape(-1, s["comps"]) for s in h["sections"]}


def splat(E, x, z, h, power):
    """높이 h의 등이 땅에 주는 빛을 더한다. 칸 안을 4 x 4로 나눠 평균해 좁은 웅덩이가 칸에 걸쳐 튀지 않게 한다."""
    i0, i1, j0, j1 = (int(np.clip((v + SIZE / 2) // CELL + e, 0, N)) for v, e in ((z - REACH, 0), (z + REACH, 1), (x - REACH, 0), (x + REACH, 1)))
    if i1 <= i0 or j1 <= j0: return
    ax = lambda a, b: ((np.arange(a * 4, b * 4) + .5) / 4 * CELL - SIZE / 2); r2 = (ax(i0, i1)[:, None] - z) ** 2 + (ax(j0, j1)[None] - x) ** 2; d2 = r2 + h * h; e = power * h / d2 ** 1.5 * np.clip((REACH - np.sqrt(r2)) / 10, 0, 1); E[i0:i1, j0:j1] += e.reshape(i1 - i0, 4, j1 - j0, 4).mean((1, 3))


if __name__ == "__main__":
    h, D = raw(RAW / "campus/props.raw"); R, B = np.zeros((N, N)), np.zeros((N, N)); n = 0
    for k, p in enumerate(h["protos"]):
        if not p["lamp"] or f"inst{k}_xf" not in D: continue
        for x, _, z, a in D[f"inst{k}_xf"]: splat(R, x + np.cos(a) * p["lamp"]["x"], z - np.sin(a) * p["lamp"]["x"], p["lamp"]["y"], p["lamp"]["power"]); n += 1      # three의 y축 회전 a는 +x를 (cos a, -sin a)로 돌린다
    ships = RAW / "campus/ships.raw"; m = 0
    if ships.exists():
        h, _ = raw(ships); o = h["origin"]
        for q in h["ships"]:
            for x, z, y, power in q["lamps"]: splat(B, x + o[0], z + o[2], max(2., y - QUAY), power); m += 1
    E = np.stack([R, np.zeros((N, N)), B], -1); q = lambda a: np.clip(np.round(np.sqrt(np.clip(a / FULL, 0, 1)) * 255), 0, 255).astype("u1")
    for tag, a in (("", E), ("_s", E.reshape(N // 2, 2, N // 2, 2, 3).mean((1, 3)))): p = OUT / f"global/lamps{tag}.webp"; Image.fromarray(q(a)).save(p, lossless=True, method=6, exact=True); print(p.name, a.shape[0], f"{p.stat().st_size / 1e3:.0f}KB")
    print("가로등", n, "배의 등", m, "가장 밝은 땅", round(float(R.max()), 4), "비추는 땅", round(float((R > FULL * .02).mean()), 3))
