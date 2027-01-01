"""시설 대조표와 외곽선을 읽어 건물 명세를 만든다. 외부(build_buildings.py)와 실내(build_interiors.py, check_plans.py)가 같은 명세를 써야 창과 문이 맞는다."""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "kit"))
from shapely.geometry import Polygon
from spec import make_spec
from webfmt import ROOT


def load():
    """반환: 외곽선 목록, 시설 목록, {외곽선 id: 시설}, {외곽선 id: 터의 높이}"""
    B = json.loads((ROOT / "campus/osm/buildings.json").read_text())["buildings"]; inv = json.loads((ROOT / "campus/inventory.json").read_text())["facilities"]; pads = json.loads((ROOT / "work/ground.json").read_text())["pads"]
    return B, inv, {i: f for f in inv for i in (f["osm"] or [])}, pads


def spec_of(b, f, pads):
    """외곽선 하나의 명세. f = 그 외곽선의 시설(없으면 None)."""
    P = Polygon(b["outline"]).simplify(.15)
    return make_spec(dict(b, outline=[list(c) for c in P.exterior.coords[:-1]], kind=f["kind"] if f else None, style=((f or {}).get("styles") or {}).get(b["id"]) or (f or {}).get("style"), floors=(f or {}).get("floors") or b["floors"], interior=bool(f and f["interior"]), code=(f or {}).get("id")), pads.get(b["id"], b["ground"]))


def interiors():
    """실내를 만드는 외곽선마다 (열쇠, 시설, 명세). 열쇠는 시설 번호이고, 외곽선이 여럿이면 둘째부터 a, b...를 붙인다."""
    B, inv, of, pads = load(); by = {b["id"]: b for b in B}
    for f in inv:
        if not f["interior"]: continue
        for k, i in enumerate(f["osm"] or []):
            sp = spec_of(by[i], f, pads)
            if sp: yield f["id"] + ("" if k == 0 else "abcdefgh"[k - 1]), f, sp
