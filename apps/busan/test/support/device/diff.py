"""두 화면의 차이를 숫자로. 실행: python -I diff.py a.png b.png [out.png]"""
import sys
import numpy as np
from PIL import Image
a = np.asarray(Image.open(sys.argv[1]).convert('RGB')).astype(np.int16)
b = np.asarray(Image.open(sys.argv[2]).convert('RGB')).astype(np.int16)
d = np.abs(a - b).max(axis=2)
h, w = d.shape
print(f'크기 {w}x{h} 평균차 {d.mean():.2f} 8넘는 화소 {100*(d>8).mean():.2f}% 32넘는 화소 {100*(d>32).mean():.2f}%')
# 8x6 칸별로 큰 차이의 비율
gy, gx = 6, 8
for j in range(gy):
    print(' '.join(f'{100*(d[j*h//gy:(j+1)*h//gy, i*w//gx:(i+1)*w//gx]>32).mean():5.1f}' for i in range(gx)))
if len(sys.argv) > 3:
    Image.fromarray(np.clip(d * 4, 0, 255).astype(np.uint8)).save(sys.argv[3])
