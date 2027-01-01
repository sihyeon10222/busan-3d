"""실내 재질의 그림을 배열 그림으로 굽는다. 바깥의 그림(bake_materials.py)과 나눈 까닭: 방에 들어갈 때 처음 받으면 되므로 첫 화면의 내려받기에서 빠진다.

실행: ../.venv/bin/python -I scripts/bake_room_materials.py [--table]   (--table = 색과 거칠기만 고쳤을 때)
읽는 것: campus/materials.json. 한 줄의 room에 적은 값이 방 안에서 그 재질의 값을 덮는다(바깥과 같은 이름이라도 방 안의 벽은 갈라진 회벽이 아니다). indoor면 방 안에서만 쓰는 재질이라 bake_materials.py가 그림을 담지 않는다
         tex가 'made:<이름>'이면 kit/room_textures.py가 셈으로, 'print:<이름>'이면 kit/prints.py가 글자와 그림으로 그린다. 'terrazzo:<그림>'은 사진의 알갱이를 눌러 줄눈을 넣는다. 나머지는 bake_materials.py와 같다
쓰는 것: public/data/campus/room_a_<크기>.webp, room_n_<크기>.webp   꼴은 tex_a, tex_n과 같다. 행은 아래에서 위로 간다(v가 위)
         public/data/campus/room.json   {layers, cols, materials} 방 안의 재질 표. 차례(재질 번호)는 materials.json과 같다
"""
import json
import sys
from pathlib import Path

sys.path[:0] = [str(Path(__file__).resolve().parent), str(Path(__file__).resolve().parent / "lib"), str(Path(__file__).resolve().parent / "kit")]
import numpy as np
import prints
import room_textures
from bake_materials import COLS, SIZES, lin, load, srgb
from PIL import Image
from room_table import room_table
from webfmt import OUT


def layer(tex, size):
    """그림 한 층. 반환: (색 u8 (S,S,3), 법선·거칠기·가림 u8 (S,S,4))."""
    kind, _, name = tex.partition(":")
    if kind == "print":      # 인쇄물은 평균으로 나누지 않는다. 색이 곧 그림이다
        c = np.asarray(prints.draw(name).resize((size, size), Image.LANCZOS), "f4")[::-1] / 255; A = srgb(np.clip(lin(c) / 2, 0, 1)); N = np.zeros((size, size, 4)); N[..., :3] = .5; N[..., 3] = 1
        return np.round(A * 255).astype("u1"), np.round(N * 255).astype("u1")
    if kind == "made": c, n, r, a = room_textures.make(name, size)
    else:
        A, N = load(name, size // 2) if kind == "terrazzo" else load(tex, size); A, N = A[::-1] / 255, N[::-1] / 255; c, n, r, a = lin(A) * 2, N[..., :2], N[..., 2] * 2, N[..., 3]
        if kind == "terrazzo": c, n, r, a = room_textures.terrazzo(c, n, r, a, size)
    c = c / np.maximum(c.reshape(-1, 3).mean(0), 1e-4); r = r / r.mean(); return np.round(srgb(np.clip(c / 2, 0, 1)) * 255).astype("u1"), np.round(np.clip(np.dstack([n, r / 2, a]), 0, 1) * 255).astype("u1")


if __name__ == "__main__":
    T = room_table(); layers = []
    for m in T:
        t = m.get("tex")
        if t and t not in layers: layers.append(t)
        m["layer"] = layers.index(t) if t else -1
    D = OUT / "campus"
    for size in () if "--table" in sys.argv else SIZES:
        L = [layer(t, size) for t in layers]; rows = -(-len(L) // COLS)
        for k, name, q in ((0, "a", 86 if size > 512 else 82), (1, "n", 86 if size > 512 else 76)):
            sheet = np.zeros((rows * size, COLS * size, L[0][k].shape[2]), "u1")
            for i, x in enumerate(L): sheet[(i // COLS) * size:(i // COLS + 1) * size, (i % COLS) * size:(i % COLS + 1) * size] = x[k]
            p = D / f"room_{name}_{size}.webp"; Image.fromarray(sheet).save(p, quality=q, alpha_quality=70 if size > 512 else 55, method=5, exact=True); print(p.name, f"{p.stat().st_size / 1e6:.2f}MB", "층", len(L))
    (D / "room.json").write_text(json.dumps(dict(layers=layers, cols=COLS, materials=[{k: v for k, v in m.items() if k not in ("room", "indoor")} for m in T]), ensure_ascii=False)); print("층:", layers)
