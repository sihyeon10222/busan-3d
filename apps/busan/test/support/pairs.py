"""사진 대조판을 다시 찍어 "사진 | 처음 화면 | 지금 화면"으로 붙인다. 개선할 때마다 같은 자리에서 견주는 고정 검수판이다.

실행(web 또는 작업 공간 폴더에서): ../.venv/bin/python -I test/support/pairs.py <이름> [--set street|air|all] [--only 8,12] [--q "overlay=_v2/form"] [--time noon]
  포트는 BUSAN_PORT를 따른다. 목록은 data/work/web/v2/pairs/{street,air}.json, 결과는 data/work/web/v2/boards/<이름>/<묶음>_<번호>_<자리>.jpg
  --time을 주면 목록의 시간 대신 그 시간으로 찍는다. 사진의 화소가 들어가므로 결과를 밖으로 내보내지 않는다.
"""
import argparse
import json
import os
import subprocess
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

WEB = Path(__file__).resolve().parents[2]
ROOT = WEB.parent
PAIRS = ROOT / "data/work/web/v2/pairs"
FONT = ImageFont.truetype(str(ROOT / "assets/fonts/noto-sans-kr/NotoSansKR-Bold.otf"), 20)
W, H = 800, 450


def fit(im, w, h):
    """자르지 않고 칸 안에 넣는다."""
    im = im.convert("RGB"); r = min(w / im.width, h / im.height); im = im.resize((max(1, round(im.width * r)), max(1, round(im.height * r))), Image.LANCZOS)
    out = Image.new("RGB", (w, h), (16, 16, 16)); out.paste(im, ((w - im.width) // 2, (h - im.height) // 2)); return out


def label(im, text):
    d = ImageDraw.Draw(im); w = d.textlength(text, font=FONT); d.rectangle([0, 0, w + 14, 28], fill=(0, 0, 0)); d.text((7, 1), text, font=FONT, fill=(255, 232, 90)); return im


def normal(p):
    """하늘 목록(air.json)은 짝마다 화각·자리 하나와 시간 여럿으로 적혀 있다. 거리 목록과 같은 꼴(shots)로 바꾼다."""
    if "shots" not in p:
        p["shots"] = [dict(file=f"data/work/web/shots/photo_air_{p['view']}_{p['no']:02d}_{t}.png", ref=p["view"], at=p.get("at") or None, time=t) for t in p["times"]]
    p["photo"].setdefault("id", "_".join(Path(p["photo"]["file"]).stem.split("_")[:2])); return p


def shoot(job):
    name, tag, s, q, time = job
    ref = s.get("view") or s["ref"]
    cmd = ["node", "test/support/shot.mjs", ref, "--out", f"pairs_{name}", "--tag", tag, "--w", str(s.get("w", 1280)), "--q", f"time={time or s.get('time', 'noon')}&{q}"]
    if s.get("at"): cmd += ["--at", s["at"]]
    r = subprocess.run(cmd, cwd=WEB, capture_output=True, text=True, env=os.environ)
    line = (r.stdout.strip().splitlines() or ["?"])[0]
    return ROOT / f"data/work/web/shots/pairs_{name}_{ref}_{tag}.png", "준비됨" in line, line[:160]


def main():
    ap = argparse.ArgumentParser(); ap.add_argument("name"); ap.add_argument("--set", default="all"); ap.add_argument("--only", default=""); ap.add_argument("--q", default=""); ap.add_argument("--time", default="")
    A = ap.parse_args(); only = {int(x) for x in A.only.split(",") if x}; out = ROOT / f"data/work/web/v2/boards/{A.name}"; out.mkdir(parents=True, exist_ok=True)
    for kind in (["street", "air"] if A.set == "all" else [A.set]):
        f = PAIRS / f"{kind}.json"
        if not f.exists(): print(kind, "목록이 없다"); continue
        pairs = [normal(p) for p in json.loads(f.read_text())["pairs"] if not only or p["no"] in only]
        jobs = [(A.name, f"{kind[0]}{p['no']:02d}{chr(97 + i)}", s, A.q, A.time) for p in pairs for i, s in enumerate(p["shots"])]
        with ThreadPoolExecutor(4) as ex: done = list(ex.map(shoot, jobs))
        k = 0
        for p in pairs:
            n = len(p["shots"]); now = done[k:k + n]; k += n; h = H * n
            photo = label(fit(Image.open(ROOT / p["photo"]["file"]), W, h), f"사진 {p['photo']['id']}")
            cols = [photo]
            for title, files in (("처음", [ROOT / s["file"] for s in p["shots"]]), ("지금", [d[0] for d in now])):
                col = Image.new("RGB", (W, h), (16, 16, 16))
                for i, fpath in enumerate(files):
                    if fpath.exists(): col.paste(label(fit(Image.open(fpath), W, H), f"{title} {p['shots'][i].get('time', '') if title == '처음' or not A.time else A.time}"), (0, i * H))
                cols.append(col)
            board = Image.new("RGB", (W * 3, h)); [board.paste(c, (i * W, 0)) for i, c in enumerate(cols)]
            board.save(out / f"{kind}_{p['no']:02d}_{p['name']}.jpg", quality=88)
            bad = [d[2] for d in now if not d[1]]
            print(f"{kind}_{p['no']:02d}_{p['name']}", "확인 필요: " + " / ".join(bad) if bad else "")
    print("결과:", out)


if __name__ == "__main__":
    main()
