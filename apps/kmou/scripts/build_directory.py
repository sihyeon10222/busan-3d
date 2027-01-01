"""건물마다의 층 안내를 한 파일로 모은다. 벽의 층 안내판과 건물 정보 창이 읽는다(건물에 다가가거나 정보를 열 때만 받는다).

실행: ../.venv/bin/python -I scripts/build_directory.py   (build_interiors.py와 build_ships.py 다음)
읽는 것: work/raw/campus/int_*.raw의 머리말(방의 종류), campus/inventory.json(층수와 그 출처)
쓰는 것: public/data/campus/directory.json   floors{건물 열쇠: [층마다 [[방 이름, 수], ...]]}, facts{시설 번호: {floors, basement, gross, src}}
           src: gosi = 영도구 고시의 시설 조서, seen = 로드뷰로 센 것, guess = 추정
"""
import json
import struct
import sys
from collections import Counter
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent / "lib"))
from webfmt import OUT, RAW, ROOT

HIDE = ("corridor", "stair", "elev")      # 안내판에 적지 않는 것


def head(path):
    with open(path, "rb") as f: assert f.read(4) == b"B3D1", path; return json.loads(f.read(struct.unpack("<I", f.read(4))[0]))


if __name__ == "__main__":
    floors = {}; facts = {}; index = json.loads((OUT / "campus/interior.json").read_text())["buildings"]; osm = {b["id"]: b for b in json.loads((ROOT / "campus/osm/buildings.json").read_text())["buildings"]}
    if not any(b["key"] in ("B5", "B6") for b in index): raise SystemExit("interior.json에 배가 없다. build_ships.py를 먼저 돌린다(build_interiors.py를 통째로 돌리면 배가 빠진다)")
    for b in index:
        floors[b["key"]] = []
        for l in b["levels"]:
            h = head(RAW / l["file"].replace(".bin", ".raw")); n = Counter()
            for r in h["rooms"]:
                if r["kind"] not in HIDE: n["화장실" if r["kind"].startswith("wc") else r["name"]] += 1
            n["화장실"] = min(n["화장실"], 1); floors[b["key"]].append([[k, v] for k, v in n.most_common() if v])
    for f in json.loads((ROOT / "campus/inventory.json").read_text())["facilities"]:
        n = f.get("floors") or max([osm[i]["floors"] for i in f["osm"] or [] if i in osm] or [0]); src = "gosi" if f.get("floors_src") else "seen" if f.get("grade") == "observed" else "guess"
        if n: facts[f["id"]] = dict(floors=int(n), basement=f.get("basement") or 0, gross=f.get("gross") or 0, src=src)
    p = OUT / "campus/directory.json"; p.write_text(json.dumps(dict(floors=floors, facts=facts), ensure_ascii=False, separators=(",", ":"))); print("건물", len(floors), "층", sum(map(len, floors.values())), "시설", len(facts), p.stat().st_size, "바이트")
