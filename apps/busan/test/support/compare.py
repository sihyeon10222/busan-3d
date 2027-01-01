"""웹 화면과 원본 렌더를 격자로 나눠 밝기와 색을 비교한다. 실행: ../.venv/bin/python -I test/support/compare.py <웹.png> <원본.png> [칸수]"""
import sys

import numpy as np
from PIL import Image

a, b = (Image.open(p).convert("RGB") for p in sys.argv[1:3]); n = int(sys.argv[3]) if len(sys.argv) > 3 else 6
b = b.resize(a.size, Image.LANCZOS); A, B = np.asarray(a, "f4"), np.asarray(b, "f4"); h, w, _ = A.shape; m = max(3, round(n * h / w)); c = lambda X: X[: h // m * m, : w // n * n].reshape(m, h // m, n, w // n, 3).mean((1, 3)); a, b = c(A), c(B)
print("평균 절대 차", round(float(np.abs(A - B).mean()), 1), "| 전체 평균 웹", A.mean((0, 1)).round(), "원본", B.mean((0, 1)).round())
for i in range(m): print(" ".join(f"{a[i, j].mean():4.0f}/{b[i, j].mean():<4.0f}" for j in range(n)))
