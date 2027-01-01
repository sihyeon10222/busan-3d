"""그림 여러 장을 한 판에 모은다. 실행: ../.venv/bin/python -I test/support/board.py <결과.jpg> <칸 수> <칸 폭> <그림...>"""
import sys
from PIL import Image
out = sys.argv[1]; cols = int(sys.argv[2]); cw = int(sys.argv[3]); files = sys.argv[4:]
ch = int(cw * 0.62)
rows = (len(files) + cols - 1) // cols
sheet = Image.new('RGB', (cols * cw, rows * ch), (20, 20, 20))
for i, f in enumerate(files):
    im = Image.open(f).convert('RGB')
    r = max(cw / im.width, ch / im.height)
    im = im.resize((int(im.width * r + .5), int(im.height * r + .5)), Image.LANCZOS)
    x = (im.width - cw) // 2; y = (im.height - ch) // 2
    sheet.paste(im.crop((x, y, x + cw, y + ch)), ((i % cols) * cw, (i // cols) * ch))
sheet.save(out, quality=88)
