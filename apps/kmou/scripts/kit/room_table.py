"""방 안에서 쓰는 재질 표: campus/materials.json의 줄마다 room에 적은 값을 덮은 것. 빛 굽기(반사율)와 그림 굽기가 같이 읽는다."""
import json
from pathlib import Path

TABLE = Path(__file__).resolve().parents[2] / "campus/materials.json"


def room_table():
    """반환: [재질]. 차례는 materials.json 그대로다. 바깥에서만 쓰는 재질은 그림을 뺀다(room도 indoor도 없는 것 가운데 그림이 있는 것)."""
    out = []
    for m in json.loads(TABLE.read_text())["materials"]:
        r = dict(m, **m.get("room", {})); own = "room" in m or m.get("indoor")
        if not own: r.pop("tex", None)
        out.append(r)
    return out
