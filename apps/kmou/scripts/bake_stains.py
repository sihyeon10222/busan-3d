"""벽 얼룩의 그림 묶음(가림 하나짜리 회색, 가로 4칸 세로 2칸)을 굽는다. 물이 흐른 자국의 사진 재질(ambientCG Leaking, CC0)의 가림 그림과, 만들어 낸 두 칸을 쓴다.

실행: ../.venv/bin/python -I scripts/bake_stains.py
쓰는 것: public/data/campus/stains.webp   칸의 차례는 scripts/kit/stains.py. 위쪽이 물이 나온 자리다
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent / "lib"))
import numpy as np
from PIL import Image
from scipy import ndimage as ni
from webfmt import BUSAN, OUT

S = 256


def photo(name, crop=(0, 0, 1, 1), gain=1.):
    d = BUSAN / "assets/textures" / f"ambientcg_{name}/2k"; im = Image.open(next(p for p in d.iterdir() if "Opacity" in p.name)).convert("L"); w, h = im.size; im = im.crop((int(crop[0] * w), int(crop[1] * h), int(crop[2] * w), int(crop[3] * h))).resize((S, S), Image.LANCZOS); return np.clip(np.asarray(im, "f4") / 255 * gain, 0, 1)


def fade(a, sides=.06, top=0., bottom=.12):
    """칸의 가장자리에서 0으로 떨어뜨린다. 네모 판의 테가 벽에 보이지 않게 한다."""
    y, x = (np.mgrid[0:S, 0:S] + .5) / S; k = np.clip(np.minimum(x, 1 - x) / max(sides, 1e-3), 0, 1) * np.clip((1 - y) / max(bottom, 1e-3), 0, 1); return a * (k * np.clip(y / top, 0, 1) if top else k)


def ears(seed):
    """창턱의 귀에서 가늘게 몇 줄."""
    rng = np.random.default_rng(seed); y, x = (np.mgrid[0:S, 0:S] + .5) / S; out = np.zeros((S, S)); wob = ni.gaussian_filter(rng.normal(size=(S, 9)), (34, 0)) * 1.0
    for i in range(9): c = rng.normal(.5, .15); w = rng.uniform(.012, .045); L = rng.uniform(.3, 1.); out = np.maximum(out, np.exp(-((x - c - wob[:, i:i + 1] * .3) / (w * (1 + .8 * y))) ** 2) * np.clip(1 - y / L, 0, 1) ** .7 * rng.uniform(.4, 1.))
    return np.clip(out * (.8 + ni.gaussian_filter(rng.normal(size=(S, S)), (40, 1.4)) * 4), 0, 1)


def bloom(seed):
    """벽돌의 백화: 뭉게뭉게 번진 얼룩."""
    rng = np.random.default_rng(seed); n = sum(ni.gaussian_filter(rng.normal(size=(S, S)), (s * 1.6, s)) * s * w for s, w in ((26, 1.), (10, .7), (3, .5))); y, x = (np.mgrid[0:S, 0:S] + .5) / S; r = np.hypot(x - .5, (y - .4) * .9) * 2; return np.clip((n * 1.3 + .75 - r) * 1.2, 0, 1)


if __name__ == "__main__":
    T = [fade(photo("Leaking001", gain=1.15)), fade(photo("Leaking004", gain=1.15)), fade(photo("Leaking005", gain=1.7)), fade(photo("Leaking006", (.1, 0, .9, .95))), fade(photo("Leaking007", gain=1.35), bottom=.001, top=.1), fade(photo("Leaking010C", (.36, .05, .64, .85), 1.2), sides=.12, bottom=.2), fade(ears(3), sides=.1, bottom=.05), fade(bloom(8), sides=.12, top=.1)]
    sheet = np.concatenate([np.concatenate(T[:4], 1), np.concatenate(T[4:], 1)], 0); p = OUT / "campus/stains.webp"; Image.fromarray(np.round(sheet * 255).astype("u1")).save(p, quality=78, method=6); print(p.name, f"{p.stat().st_size / 1e3:.0f}KB")
