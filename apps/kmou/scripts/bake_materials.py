"""재질 표(campus/materials.json)의 그림 묶음을 웹용 배열 그림으로 굽는다.

실행: ../.venv/bin/python -I scripts/bake_materials.py [--table]
tex가 'panels:<바탕>:<가로>:<세로>'면 바탕 그림에 판의 줄눈을 그어 만든다(외벽의 석재 판처럼 크기를 정해야 하는 것).
읽는 것: ../assets/textures/<이름>/2k (부산 3D가 받아 둔 Poly Haven·ambientCG, CC0), work/downloads/<id> (이 프로젝트가 받은 ambientCG, CC0)
쓰는 것: public/data/campus/tex_a_<크기>.webp  색. 층을 가로 COLS장씩 줄지어 놓았다(WebP의 한 변이 16,383화소까지라 세로로만 쌓을 수 없다). 값 = (선형색 / 그 그림의 평균) / 2 를 sRGB로. 셰이더가 2를 곱해 재질의 color에 곱한다
         public/data/campus/tex_n_<크기>.webp  R, G = 법선(OpenGL 방향), B = (거칠기 / 평균) / 2, A = 틈의 가림
         public/data/campus/materials.json     표에 layer(그림 층 번호, 없으면 -1)를 더한 것
같은 그림을 여러 재질이 쓰면 층 하나를 함께 쓴다. 평균으로 나누어 두므로 색과 거칠기는 표의 값이 정한다.
"""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent / "lib"))
import numpy as np
from PIL import Image
from webfmt import BUSAN, OUT, ROOT

SIZES = (1024, 512)
COLS = 4
lin = lambda c: np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4)
srgb = lambda c: np.where(c <= .0031308, c * 12.92, 1.055 * np.clip(c, 0, None) ** (1 / 2.4) - .055)


def folder(tex):
    return ROOT / "work/downloads" / tex[3:] if tex.startswith("dl:") else BUSAN / "assets/textures" / tex / "2k"


def find(d, *ends):
    return next((p for e in ends for p in sorted(d.iterdir()) if p.name.endswith(e)), None)


def panels(c, n, r, a, cols, rows, size):
    """민무늬 바탕에 판의 줄눈을 긋는다. 줄눈은 폭 6mm쯤의 어두운 홈이고, 판마다 밝기가 조금 다르다(실제 석재 판이 그렇다)."""
    rng = np.random.default_rng(cols * 97 + rows); y, x = np.mgrid[0:size, 0:size]; px, py = size / cols, size / rows; fx, fy = (x % px) / px, (y % py) / py
    w = max(1.2, size / 900); dx = np.minimum(fx, 1 - fx) * px; dy = np.minimum(fy, 1 - fy) * py; groove = np.clip(1 - np.minimum(dx, dy) / w, 0, 1)
    tone = rng.uniform(.9, 1.08, (rows, cols))[(y // py).astype(int) % rows, (x // px).astype(int) % cols]
    n = .5 + (n - .5) * .28      # 바탕 사진의 굴곡을 그대로 두면 다듬은 돌판이 아니라 쪼갠 돌로 보인다
    c = 1 + (c - 1) * .55      # 노출 콘크리트의 얼룩을 누른다. 판으로 붙인 외벽은 훨씬 고르다
    c = c * tone[..., None] * (1 - .7 * groove[..., None]); a = a * (1 - .5 * groove); r = np.clip(r + .25 * groove, 0, 2)
    # 홈의 비탈: 가장자리에서 안쪽을 보게 법선을 기울인다
    sx = np.where(dx < dy, np.where(fx < .5, 1., -1.), 0.) * groove; sy = np.where(dy <= dx, np.where(fy < .5, 1., -1.), 0.) * groove
    n = np.clip(n + np.dstack([sx, -sy]) * .34, 0, 1)
    return c, n, r, a


def hull(cells, size):
    """배의 외판(한 변 9.6m): 2.4m 폭의 철판 넷을 어긋나게 이은 용접선과, 늑골 사이(0.8m)마다 조금씩 우그러진 면. 새 배도 낮은 햇빛에서는 이 무늬가 드러난다."""
    rng = np.random.default_rng(5); y, x = (np.mgrid[0:size, 0:size] + .5) / size; fx, fy = x * cells, y * cells; amp = rng.uniform(.25, 1., (cells, cells))[(fy.astype(int)), (fx.astype(int))]; h = -amp * (np.sin(np.pi * (fx % 1)) * np.sin(np.pi * (fy % 1))) ** 2 * .0055
    row = (y * 4).astype(int) % 4; seam = np.abs(((y * 4 + .5) % 1) - .5) / 4; butt = np.abs((x + row * .37 + .5) % 1 - .5); line = lambda d: np.exp(-(d * 9.6 / .016) ** 2); weld = np.maximum(line(seam), line(butt)); h = h + weld * .0016
    k = 9.6 / size; gx, gy = np.gradient(h, k, axis=1), np.gradient(h, k, axis=0); n = np.dstack([.5 - gx * .5, .5 + gy * .5]); blotch = sum(np.kron(rng.normal(size=(q, q)), np.ones((size // q, size // q))) * w for q, w in ((8, .3), (16, .2))); from scipy import ndimage as ni; blotch = ni.gaussian_filter(blotch, size / 40, mode="wrap")
    c = np.repeat((1 - .13 * weld + .05 * blotch)[..., None], 3, 2); return c.astype("f4"), np.clip(n, 0, 1).astype("f4"), np.clip(1 + .2 * weld + .3 * blotch, 0, 2).astype("f4"), (1 - .15 * weld).astype("f4")


def load(tex, size):
    """tex가 'panels:<바탕 그림>:<가로 장수>:<세로 장수>'면 바탕 그림에 판의 줄눈을 그어 만든다(끝에 수를 더 적으면 바탕의 명암을 그만큼으로 줄인다. 갓 지은 돌판은 콘크리트처럼 얼룩지지 않는다). 'deep:<그림>:<배>'면 알갱이의 명암을 키운다(고른 자갈 사진은 멀리서 콘크리트로 보인다)."""
    if tex.startswith("hull:"): c, n, r, a = hull(int(tex[5:]), size); return np.round(np.clip(srgb(np.clip(c / c.mean() / 2, 0, 1)), 0, 1) * 255).astype("u1"), np.round(np.dstack([n, np.clip(r / 2, 0, 1), a]) * 255).astype("u1")
    cut = tex.split(":") if tex.startswith("panels:") else None; deep = tex.split(":") if tex.startswith("deep:") else None; d = folder((cut or deep or [0, tex])[1]); get = lambda p, mode: np.asarray(Image.open(p).convert(mode).resize((size, size), Image.LANCZOS), "f4") / 255
    c = lin(get(find(d, "_diff_2k.jpg", "_Color.jpg"), "RGB")); c = c / np.maximum(c.reshape(-1, 3).mean(0), 1e-4)
    n = get(find(d, "_nor_gl_2k.png", "_nor_gl_2k.jpg", "_NormalGL.jpg"), "RGB")[..., :2]
    r = find(d, "_rough_2k.jpg", "_Roughness.jpg"); r = get(r, "L") if r else np.full((size, size), .5, "f4"); r = r / max(float(r.mean()), 1e-4)
    a = find(d, "_ao_2k.jpg", "_AmbientOcclusion.jpg"); a = get(a, "L") if a else np.ones((size, size), "f4")
    if cut and len(cut) > 4: c = 1 + (c - 1) * float(cut[4])
    if deep: c = np.clip(1 + (c - 1) * float(deep[2]), .05, 3) * a[..., None] ** 1.5; c = c / np.maximum(c.reshape(-1, 3).mean(0), 1e-4)
    if cut: c, n, r, a = panels(c, n, r, a, int(cut[2]), int(cut[3]), size)
    A = np.clip(srgb(np.clip(c / 2, 0, 1)), 0, 1); N = np.dstack([n, np.clip(r / 2, 0, 1), a])
    return np.round(A * 255).astype("u1"), np.round(N * 255).astype("u1")


if __name__ == "__main__":
    T = json.loads((ROOT / "campus/materials.json").read_text()); layers = []
    for m in T["materials"]:
        if m.get("indoor"): m.pop("tex", None)      # 방 안에서만 쓰는 재질의 그림은 bake_room_materials.py가 따로 담는다(첫 화면에 받지 않는다)
        t = m.get("tex")
        if t and t not in layers: layers.append(t)
        m["layer"] = layers.index(t) if t else -1
    D = OUT / "campus"; D.mkdir(parents=True, exist_ok=True)
    for size in () if "--table" in sys.argv else SIZES:      # --table = 색만 고쳤을 때. 그림은 그대로 두고 표만 쓴다
        L = [load(t, size) for t in layers]
        # 작은 판은 휴대폰이 처음에 받는 것이라 더 누른다. 법선과 거칠기는 품질 80 안팎에서도 벽과 바닥의 무늬로는 차이가 보이지 않는다
        # 넷째 값(가림)은 WebP가 따로, 기본으로는 손실 없이 담아 파일의 큰 몫을 차지한다. 그것도 눌러 담는다(큰 판 15.3 -> 8MB대에 오차는 255 가운데 평균 2, 작은 판 3.1 -> 1.3MB. 낮음의 첫 내려받기 예산)
        for k, name, q in ((0, "a", 84 if size > 512 else 80), (1, "n", 84 if size > 512 else 72)):
            rows = -(-len(L) // COLS); sheet = np.zeros((rows * size, COLS * size, L[0][k].shape[2]), "u1")
            for i, x in enumerate(L): sheet[(i // COLS) * size:(i // COLS + 1) * size, (i % COLS) * size:(i % COLS + 1) * size] = x[k]
            p = D / f"tex_{name}_{size}.webp"; Image.fromarray(sheet).save(p, quality=q, alpha_quality=70 if size > 512 else 55, method=5, exact=True); print(p.name, f"{p.stat().st_size / 1e6:.2f}MB", "층", len(L))
    (D / "materials.json").write_text(json.dumps(dict(layers=layers, cols=COLS, materials=[{k: v for k, v in m.items() if k not in ("room", "indoor")} for m in T["materials"]]), ensure_ascii=False))
    print("층:", layers)
