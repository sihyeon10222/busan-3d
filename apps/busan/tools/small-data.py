"""휴대폰 단계와 첫 화면이 쓰는 작은 판을 굽는다. 이미 공개 폴더에 있는 자료를 줄일 뿐 새 자료를 만들지 않는다.

실행: ../.venv/bin/python -I tools/small-data.py [--only shade,far]
  읽는 곳: BUSAN_DATA(기본 public/data). 쓰는 곳: BUSAN_PUB(기본 public/data/_v2/device2) 아래 small/<같은 경로>.
  끝나면 `node tools/overlay.mjs _v2/device2`로 덮개 목록을 다시 만든다.
결과: small/index.json(경로 -> 한 변을 나눈 수들), small/<나눈 수>/<같은 경로>, small/{1,2}/ground/far.webp와 far.json(모든 타일의 작은 지면 그림을 한 장에 깐 것. 1은 한 변 256 그대로, 2는 128).
  2는 휴대폰 단계가 쓰는 절반 크기, 4는 첫 화면을 여는 동안만 쓰는 크기다(열린 뒤 제 크기로 바꾼다).
앱은 목록에 있는 경로만 작은 판으로 받고(shared/lib/loader.ts), 목록이 없으면 본래 파일을 받아 실행 중에 줄인다.
"""
import gzip
import json
import os
import struct
import sys
import time
from pathlib import Path

import numpy as np
from PIL import Image

Image.MAX_IMAGE_PIXELS = None
WEB = Path(__file__).resolve().parents[1]
DATA = Path(os.environ.get("BUSAN_DATA", WEB / "public/data"))
OUT = Path(os.environ.get("BUSAN_PUB", WEB / "public/data/_v2/device2")) / "small"

# 경로: (한 변을 나눈 수들, 무손실인가). 높이와 가림처럼 값을 셈에 쓰는 그림은 원본처럼 무손실로 둔다
IMAGES = {
    "global/shade.webp": ((2, 4), True),
    "global/rooftop.webp": ((2, 4), True),
    "global/horizon.webp": ((2, 4), True),
    # 빛 갈래가 rooftop·horizon과 한 배열로 쌓는 그림. 같은 수로 줄여야 쌓을 수 있다. 없으면 건너뛴다.
    # bounce는 원본이 손실 압축이라 무손실로 줄이면 원본보다 커진다. 구름은 좁은 문턱으로 잘라 읽어 손실 압축의 결이 드러난다
    "global/bounce.webp": ((2, 4), False),
    "global/cloud.webp": ((2, 4), True),
    "global/lamps.webp": ((2,), False),
    # 간판 글자의 거리장. 넷을 한 장의 채널로 합치므로 넷의 크기가 같아야 한다. 넷으로 나누면 글자 칸이 12화소라 읽히지 않는다
    **{f"global/letters_{k}.webp": ((2,), False) for k in range(4)},
    "vegetation/views.webp": ((2,), False),
    "vegetation/leaf.webp": ((2,), False),
}
# 정밀 구역의 그림. 느린 통신에서 구역에 닿기 전에 받는 양의 셋에 하나가 이 그림이다. 휴대폰 단계는 어차피 줄여 올린다.
# 나눈 수는 app/device-tier.ts의 휴대폰 단계(zones.shrink 2, slope 2와 4, 마스크는 그 둘의 곱 4, 잎 2)와 같아야 쓰인다
ZONES = (("zones/tex/*_c.webp", (2,)), ("zones/tex/*_n.webp", (2, 4)), ("zones/*/pic_m_*.webp", (4,)), ("zones/*/pic_[0-9]*.webp", (2,)), ("zones/*/leaves.webp", (2,)))
# 묶음 파일: 구획(정사각 RGBA 그림)마다 줄이고, 머리말의 크기 값도 함께 고친다
BINS = {"global/detail.bin": ((2, 4), {"size": ["noise", "voro"], "tex": ["tex0", "tex1"]})}
FAR = {"sizes": (256, 128), "cols": 16}


def halve(a, k):
    """(h, w, c) 배열을 k x k 칸의 평균으로 줄인다."""
    h, w, c = a.shape
    return a.reshape(h // k, k, w // k, k, c).astype(np.float32).mean((1, 3)).round().astype(np.uint8)


def fit(v, k):
    """한 변 v를 k로 나눈 크기. 나누어떨어지지 않으면 4의 배수로 맞춘다(반은 올림. JS의 Math.round와 같다)."""
    return v // k if v % k == 0 else max(4, int(v / k / 4 + 0.5) * 4)


def image(path, k, lossless):
    src = Image.open(DATA / path).convert("RGB")
    out = OUT / str(k) / path
    out.parent.mkdir(parents=True, exist_ok=True)
    # 칸 평균(BOX). 한 변이 나누어떨어지지 않는 그림(2250 / 4)도 고르게 줄인다.
    # 크기는 앱이 실행 중에 줄일 때(decode.worker.ts의 fit)와 같아야 한다. 작은 판이 있는 그림과 없는 그림을 한 배열로 쌓을 수 있다
    small = src.resize((fit(src.width, k), fit(src.height, k)), Image.BOX)
    small.save(out, "WEBP", lossless=lossless, quality=100 if lossless else 86, method=6)
    return out


def container(path, k, fields):
    raw = gzip.open(DATA / path).read()
    assert raw[:4] == b"B3D1", path
    n = struct.unpack("<I", raw[4:8])[0]
    head = json.loads(raw[8:8 + n])
    base = 8 + n
    blobs = []
    for s in head["sections"]:
        assert s.get("enc", "raw") == "raw" and s["type"] == "u8" and s["comps"] == 4, s
        side = int(round(s["count"] ** 0.5))
        a = np.frombuffer(raw, np.uint8, s["count"] * 4, base + s["off"]).reshape(side, side, 4)
        b = halve(a, k)
        blobs.append(b.tobytes())
        s["count"] = b.shape[0] * b.shape[1]
    for key, names in fields.items():
        assert all(any(s["name"] == x for s in head["sections"]) for x in names), key
        head[key] = head[key] // k
    off = 0
    for s, b in zip(head["sections"], blobs):
        s["off"], s["len"] = off, len(b)
        off += -(-len(b) // 4) * 4
    h = json.dumps(head, separators=(",", ":")).encode()
    h += b" " * (-len(h) % 4)
    body = bytearray(off)
    for s, b in zip(head["sections"], blobs):
        body[s["off"]:s["off"] + len(b)] = b
    out = OUT / str(k) / path
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_bytes(gzip.compress(b"B3D1" + struct.pack("<I", len(h)) + h + bytes(body), 9))
    return out


def far_ground(size):
    """땅 타일의 작은 지면 그림(ground/<타일>_s.webp)을 한 장에 깐다. 차례는 tiles.json에서 땅인 타일의 차례다(앱의 층 번호와 같다)."""
    tiles = [k for k, v in json.loads((DATA / "tiles.json").read_text())["tiles"].items() if v["land"]]
    cols = FAR["cols"]
    rows = -(-len(tiles) // cols)
    sheet = np.zeros((rows * size, cols * size, 4), np.uint8)
    for i, t in enumerate(tiles):
        f = DATA / f"ground/{t}_s.webp"
        if not f.exists():
            continue
        a = np.asarray(Image.open(f).convert("RGBA"))
        k = a.shape[0] // size
        y, x = (i // cols) * size, (i % cols) * size
        sheet[y:y + size, x:x + size] = halve(a, k) if k > 1 else a
    out = OUT / str(256 // size) / "ground/far.webp"
    out.parent.mkdir(parents=True, exist_ok=True)
    # 넷째 채널은 지면의 종류라 색처럼 뭉개면 안 된다. exact는 투명한 화소의 색도 지킨다
    Image.fromarray(sheet).save(out, "WEBP", lossless=False, quality=80 if size > 128 else 86, alpha_quality=100, exact=True, method=4)
    (out.parent / "far.json").write_text(json.dumps({"size": size, "cols": cols, "tiles": tiles}, separators=(",", ":")))
    return out


def main():
    only = sys.argv[sys.argv.index("--only") + 1].split(",") if "--only" in sys.argv else None
    want = lambda name: only is None or any(o in name for o in only)
    OUT.mkdir(parents=True, exist_ok=True)
    index_file = OUT / "index.json"
    index = json.loads(index_file.read_text()) if index_file.exists() else {}
    mb = lambda p: f"{p.stat().st_size / 1e6:.2f}MB"
    for path, (ks, lossless) in IMAGES.items():
        if not want(path) or not (DATA / path).exists():
            continue
        for k in ks:
            t0 = time.time()
            out = image(path, k, lossless)
            print(f"{path} /{k}: {mb(DATA / path)} -> {mb(out)}  ({time.time() - t0:.1f}초)")
        index[path] = list(ks)
    for rule, ks in ZONES:
        sums = [0.0] * (len(ks) + 1)
        for f in sorted(DATA.glob(rule)):
            path = f.relative_to(DATA).as_posix()
            if not want(path):
                continue
            sums[0] += f.stat().st_size / 1e6
            for i, k in enumerate(ks):
                sums[i + 1] += image(path, k, False).stat().st_size / 1e6
            index[path] = list(ks)
        print(rule, ks, " -> ".join(f"{v:.2f}MB" for v in sums))
    # 구역의 하늘빛 부피는 정점 압축이 걸려 있어 tools/repack.mjs가 줄인다. 여기서는 목록에만 올린다
    for f in sorted((OUT / "2").glob("zones/*/light.bin")):
        index[f.relative_to(OUT / "2").as_posix()] = [2]
    # 외벽 그림도 repack.mjs가 줄인다(실내 층을 빼야 해서 BINS의 셈으로는 안 된다)
    if (OUT / "2/global/atlas.bin").exists():
        index["global/atlas.bin"] = [2]
    for path, (ks, fields) in BINS.items():
        if not want(path) or not (DATA / path).exists():
            continue
        for k in ks:
            out = container(path, k, fields)
            print(f"{path} /{k}: {mb(DATA / path)} -> {mb(out)}")
        index[path] = list(ks)
    if want("ground/far"):
        # 타일마다의 256 그림을 나눈 수. 앱은 이 항목이 있으면 242개 파일 대신 이 한 장을 받는다
        index["ground/far.webp"] = [256 // s for s in FAR["sizes"]]
        src = sum(f.stat().st_size for f in (DATA / "ground").glob("*_s.webp"))
        for size in FAR["sizes"]:
            out = far_ground(size)
            print(f"ground/far.webp {size}: {src / 1e6:.2f}MB(파일 {len(list((DATA / 'ground').glob('*_s.webp')))}개) -> {mb(out)}")
    index_file.write_text(json.dumps(dict(sorted(index.items())), indent=1))


if __name__ == "__main__":
    main()
