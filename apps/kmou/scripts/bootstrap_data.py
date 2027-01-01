"""부산 3D의 전역 자료에서 해양대 범위(campus/area.json)만 잘라 첫 자료를 만든다.

실행: ../.venv/bin/python -I scripts/bootstrap_data.py   다음: node scripts/pack.mjs global
읽는 것(읽기만): ../web/public/data/{global,sea,night}, ../data/processed/{terrain,landmask}.npy
쓰는 것: public/data/{global,sea,night}의 일부, work/raw/global/{shade,detail,detail_s}.raw

그늘, 하늘 보임, 가로등 빛, 물가는 여기서 만들지 않는다. 캠퍼스 형상을 다 지은 뒤 그 형상에서 굽는다(npm run data:light. 이것까지 돌려야 앱이 뜬다).
나무의 원형과 그림도 가져오지 않는다. make_trees.py가 만든다.
지형(shade.raw)도 임시 자료다. build_ground.py가 같은 이름으로 덮어쓴다.
부산 3D의 하늘 자료(look.bin, clouds, glow)가 그사이 바뀌었으면 여기의 하늘과 해의 높이도 바뀐다. 이미 자료가 있으면 다시 돌리지 않는다.
다음 차례는 README의 "자료"를 따른다.
"""
import json
import shutil
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent / "lib"))
import numpy as np
from PIL import Image
from scipy import ndimage as ni
from webfmt import BUSAN, NORTH, OUT, RAW, SIZE, WEST, Writer, read_bin

SRC = BUSAN / "web/public/data"
CITY = 18000.          # 부산 전역 그림이 덮는 한 변(m). 0행이 북쪽 끝
CELL = 4               # 지형·그늘 그림의 한 칸(m)
N = SIZE // CELL


def crop(name, size, how=Image.BILINEAR, out=None):
    """부산 전역 그림에서 우리 범위를 잘라 size 화소로 맞춘다. 값이 자료인 그림이라 손실 없이 적는다."""
    im = Image.open(SRC / name); k = im.width / CITY; x0, y0 = (WEST + CITY / 2) * k, (CITY / 2 - NORTH) * k
    p = OUT / (out or name); p.parent.mkdir(parents=True, exist_ok=True)
    im.resize((size, size), how, box=(x0, y0, x0 + SIZE * k, y0 + SIZE * k)).save(p, lossless=True, method=4, exact=True)
    return p


def grid(a, step=10., size=N, order=1):
    """부산의 10m 격자(0행 북쪽, 0열 서쪽 끝 = -9000m)를 우리 범위의 칸 가운데에서 읽는다."""
    c = (np.arange(size) + .5) * (SIZE / size); col = (WEST + c + CITY / 2) / step; row = (CITY / 2 - (NORTH - c)) / step
    return ni.map_coordinates(a, np.meshgrid(row, col, indexing="ij"), order=order, mode="nearest")


def ground():
    """지형 높이와 육지 표시. 높이는 5cm 단위를 가로로 차분한 16비트, 아래 바이트 전부 다음에 위 바이트 전부."""
    T = np.maximum(grid(np.load(BUSAN / "data/processed/terrain.npy")), 0); land = grid((np.load(BUSAN / "data/processed/landmask.npy") == 1).astype("f4")) > .5
    g = np.diff(np.round(T * 20).astype("i4"), axis=1, prepend=0).astype("<i2").reshape(-1).view("u1")
    W = Writer(kind="shade", size=N, cell=CELL, ground=dict(size=N, cell=CELL, scale=20, delta="x"), source="부산 3D의 지형(Copernicus DEM GLO-30을 10m로)을 다시 읽은 임시 자료")
    W.add("ground", np.concatenate([g[::2], g[1::2]]), "raw").add("land", land.astype("u1").reshape(-1), "raw").save(RAW / "global/shade.raw")
    print("지형", T.shape, "최고", round(float(T.max()), 1), "m, 육지", round(float(land.mean()) * 100, 1), "%")


def detail():
    """이음매 없이 이어지는 잡음 두 장(noise, voro). 부산 3D의 묶음에는 지면 재질의 무늬 두 장(tex0, tex1)도 들어 있지만 이 앱은 쓰지 않아 뺀다
    (9MB 가운데 8MB였다). 낮음과 중간 단계는 절반 크기(detail_s)를 받는다."""
    head, D = read_bin(SRC / "global/detail.bin"); meta = {k: v for k, v in head.items() if k != "sections"}; W = Writer(**meta); S = Writer(**meta, small=True)
    for name in ("noise", "voro"):
        a = D[name]; n = int(round(len(a) ** .5)); W.add(name, np.ascontiguousarray(a).reshape(-1, 4), "raw"); S.add(name, np.round(a.reshape(n // 2, 2, n // 2, 2, 4).astype("f4").mean((1, 3))).astype("u1").reshape(-1, 4), "raw")
    W.save(RAW / "global/detail.raw"); S.save(RAW / "global/detail_s.raw")


if __name__ == "__main__":
    for f in ("global/look.bin", "global/clouds.webp", "sea/waves.json"):
        (OUT / f).parent.mkdir(parents=True, exist_ok=True); shutil.copyfile(SRC / f, OUT / f)
    crop("global/sea_sat.webp", 256, Image.BICUBIC); crop("night/glow.webp", 64, Image.BICUBIC)
    ground(); detail()
    print(json.dumps({str(p.relative_to(OUT)): p.stat().st_size for p in sorted(OUT.rglob("*")) if p.is_file()}, indent=1))
