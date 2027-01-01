"""덮개 여럿을 실물 자료 위에 겹친 "합친 입력 폴더"를 링크로 만든다(읽기용). 굽기 도구가 BUSAN_DATA로 읽는다.
실행: python -I merge-data.py <출력 폴더> <덮개,덮개,...> <경로 앞부분,...>
  뒤의 덮개가 이긴다(앱의 ?overlay=와 같다). 경로 앞부분에 맞는 파일만 잇는다(예: global/,vegetation/,ground/,tiles.json)."""
import json
import os
import sys
from pathlib import Path

DATA = Path(__file__).resolve().parents[1] / "public/data"
out, overlays, keep = Path(sys.argv[1]), sys.argv[2].split(","), tuple(sys.argv[3].split(","))
src = {}
for p in DATA.rglob("*"):
    r = p.relative_to(DATA).as_posix()
    if p.is_file() and not r.startswith(("_v2/", "small/")) and r.startswith(keep): src[r] = p
won = {}
for o in overlays:
    for f in json.loads((DATA / o / "overlay.json").read_text())["files"]:
        if f.startswith(keep) and not f.startswith("small/"): src[f] = DATA / o / f; won[f] = o
for r, p in src.items():
    q = out / r; q.parent.mkdir(parents=True, exist_ok=True)
    if q.is_symlink() or q.exists(): q.unlink()
    os.symlink(p, q)
by = {}
for f, o in won.items(): by[o] = by.get(o, 0) + 1
print(len(src), "개를 이음. 덮개가 이긴 것:", by)
