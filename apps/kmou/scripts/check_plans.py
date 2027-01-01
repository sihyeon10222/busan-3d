"""실내를 만드는 모든 건물의 평면을 한 장에 그리고, 방과 문의 수, 닿지 못한 방을 센다.

실행: ../.venv/bin/python -I scripts/check_plans.py [층 번호]   (build_ground.py 다음)
쓰는 것: work/plans.png  건물마다 한 층의 평면(방 종류마다 색, 문은 빨간 점)
형상을 짓고 빛을 굽기 전에 배치의 잘못(문 없는 방, 대체 배치로 떨어진 건물)을 싸게 잡으려는 것이다.
"""
import json
import sys
from pathlib import Path

sys.path[:0] = [str(Path(__file__).resolve().parent / "lib"), str(Path(__file__).resolve().parent / "kit")]
import numpy as np
from PIL import Image, ImageDraw
from facilities import interiors
from plan import make_plan, rot
from webfmt import ROOT

COLOR = dict(corridor=(238, 232, 215), lecture=(150, 190, 230), office=(240, 200, 150), seminar=(180, 215, 170), lab=(200, 170, 220), prep=(215, 200, 225), stair=(120, 120, 120), elev=(70, 70, 70), wc_m=(120, 170, 190), wc_f=(200, 150, 170), dorm=(245, 215, 170), lounge=(190, 225, 200),
             reading=(170, 200, 235), stacks=(150, 170, 200), club=(225, 205, 150), cafeteria=(245, 190, 140), shop=(240, 170, 170), court=(190, 215, 160), auditorium=(215, 170, 160), fitness=(180, 210, 190), locker=(200, 200, 215), storage=(200, 200, 200), workshop=(215, 200, 180), meeting=(180, 215, 170), archive=(205, 205, 190), laundry=(190, 215, 230))


if __name__ == "__main__":
    want = int(sys.argv[1]) if len(sys.argv) > 1 else 1; rows = [(f, sp) for _, f, sp in interiors()]; cols = 6; S = 360; img = Image.new("RGB", (cols * S, ((len(rows) + cols - 1) // cols) * S), (255, 255, 255)); d = ImageDraw.Draw(img); tot = dict(rooms=0, repaired=0, lost=0); modes = {}
    for k, (f, sp) in enumerate(rows):
        pl = make_plan(sp); modes[pl["mode"]] = modes.get(pl["mode"], 0) + 1; tot = {q: tot[q] + pl["stats"][q] for q in tot}; ox, oy = (k % cols) * S, (k // cols) * S
        g = [r["kind"] for r in pl["levels"][0]["rooms"] if r["kind"] in ("cafeteria", "shop", "court", "auditorium", "reading", "fitness", "laundry")] if pl["levels"] else []
        print(f["id"], f["name"], pl["mode"], "층", len(sp["levels"]), "넓이", round(sp["poly"].area), "방", pl["stats"]["rooms"], "고친 문", pl["stats"]["repaired"], "닿지 못함", pl["stats"]["lost_rooms"] or 0, "1층의 큰 방", g, [(w["mode"], w["L"], w["W"]) for w in pl["wings"]][:4])
        if not pl["levels"]: continue
        lv = pl["levels"][min(want, len(pl["levels"]) - 1)]; ring = rot(sp["ring"], pl["angle"]); lo, hi = ring.min(0), ring.max(0); sc = (S - 40) / max(*(hi - lo), 1); to = lambda p: [(ox + 20 + (q[0] - lo[0]) * sc, oy + S - 20 - (q[1] - lo[1]) * sc) for q in rot(np.asarray(p), pl["angle"]).reshape(-1, 2)]
        d.polygon(to(sp["ring"]), fill=(60, 60, 60))
        for r in sorted(lv["rooms"], key=lambda r: r["kind"] != "corridor"): d.polygon(to(r["poly"]), fill=COLOR.get(r["kind"], (255, 0, 255)), outline=(90, 90, 90))
        for e in sp["edges"]:
            for h in e["holes"][min(want, len(sp["levels"]) - 1)]: d.line(to([e["F"].p(h[0], 0, 0)[:2], e["F"].p(h[1], 0, 0)[:2]]), fill=(40, 150, 255), width=3)
        for q in lv["doors"]:
            if q.get("open"): continue
            x, y = to([q["p"]])[0]; d.ellipse((x - 3, y - 3, x + 3, y + 3), fill=(220, 30, 30) if q["b"] >= 0 else (20, 160, 60))
        d.text((ox + 6, oy + 4), f'{f["id"]} {pl["mode"]} {len(lv["rooms"])}', fill=(0, 0, 0))
    (ROOT / "work").mkdir(exist_ok=True); img.save(ROOT / "work/plans.png"); print("건물", len(rows), "배치", modes, "합계", tot)
