"""부산 3D가 가공하며 버린 OSM 태그 가운데 "살아 있는 캠퍼스"에 필요한 것만 다시 꺼낸다: 길의 일방통행과 회전 교차로, 등대와 등부표의 등질.

실행: ../.venv/bin/python -I scripts/extract_osm_tags.py   (extract_osm.py 다음)
읽는 것(읽기만): ../data/raw/osm/busan.osm.pbf, campus/osm/{roads,points}.json
쓰는 것: campus/osm/tags.json   oneway {길 번호: 1(그린 차례대로) | -1(거꾸로)}, lights [{id, x, y(동, 북), name, type, color, character, group, period(초), height(m)}]
출처: © OpenStreetMap contributors(ODbL). 등질은 OSM에 적힌 값 그대로다(원자료는 항로표지 목록 Pub. 112).
"""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent / "lib"))
import osmium
from webfmt import BUSAN, ROOT

OSM = ROOT / "campus/osm"; roads = {r["id"] for r in json.loads((OSM / "roads.json").read_text())["roads"]}; marks = {q["id"]: q for q in json.loads((OSM / "points.json").read_text())["seamarks"]}
oneway, lights = {}, []


class Read(osmium.SimpleHandler):
    def way(self, w):
        if f"w{w.id}" not in roads: return
        t = dict(w.tags); v = t.get("oneway")
        if v in ("yes", "1", "true") or (v is None and t.get("junction") == "roundabout"): oneway[f"w{w.id}"] = 1
        elif v == "-1": oneway[f"w{w.id}"] = -1

    def node(self, n):
        q = marks.get(f"n{n.id}")
        if q is None: return
        t = {k[8:]: v for k, v in n.tags if k.startswith("seamark:")}; kind = t.get("type", "")
        # 등의 색이 없으면 표지의 색을 따른다(측방 표지의 등은 몸체와 같은 색이다)
        lights.append(dict(id=q["id"], x=q["x"], y=q["y"], name=t.get("name"), type=kind, color=t.get("light:colour") or t.get(f"{kind}:colour"), character=t.get("light:character", "Fl"), group=int(t.get("light:group", 1)), period=float(t.get("light:period", 5)), height=float(t.get("light:height", 0))))


Read().apply_file(str(BUSAN / "data/raw/osm/busan.osm.pbf")); lights.sort(key=lambda q: q["id"])
(OSM / "tags.json").write_text(json.dumps(dict(oneway=dict(sorted(oneway.items())), lights=lights), ensure_ascii=False, indent=1)); print("일방통행", len(oneway), "등", len(lights)); [print("  ", q) for q in lights]
