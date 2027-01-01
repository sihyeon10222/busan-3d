"""실습선 두 척을 부두에 대고, 거주구와 선교의 속을 짓는다.

실행: ../.venv/bin/python -I scripts/build_ships.py   (build_buildings.py와 build_interiors.py 다음. 그 둘이 쓰는 목록에 배를 더한다)   다음: build_directory.py, node scripts/pack.mjs campus
쓰는 것: work/raw/campus/ships.raw   s_ 불투명한 면, g_ 유리(칸 건물과 같은 흐름), e_ 밤에 켜는 등. 머리말 ships[{name, deck(갑판의 테두리), y(갑판 높이), house(거주구의 벽), solids(들어가지 않는 집의 벽), gang(현문의 비탈), lamps(갑판을 비추는 등: x, y, z, 세기), fairleads(계선줄이 나가는 구멍: x, z, 높이)}]
         work/raw/campus/shipkit.raw  가까이에서만 받는 잔 장비(닻, 계선주, 윈치, 눈금)와 녹 자국
           자리는 three 좌표의 x, z이고 origin 기준이다
         work/raw/campus/int_<시설 번호>_<층>.raw, public/data/campus/int/*.webp   층마다의 방과 구운 빛(build_interiors.py와 같은 형식). 주갑판부터 차례로, 맨 위가 선교(한나라호 다섯, 한바다호 넷)
         public/data/campus/interior.json, cells.json   배 두 척을 더하거나 바꾼다. 배의 층은 저마다 외곽선(ring)과 이름(name)이 있다
길이와 폭은 공개된 제원(한나라호 133m x 19.4m, 한바다호 117.2m x 17.8m)이다. 정박 자리는 공식 캠퍼스맵의 번호 자리(B5, B6)에서 가장 가까운 곧은 안벽(실습선부두)이고,
두 배는 고물을 맞대고 이물이 서로 반대쪽을 본다(로드뷰, 2025년 11월. 자리 at도 거기서 읽었다). 위성 사진에는 두 척 다 북쪽을 본 때도 있다. 속의 배치는 모두 추정이다.
"""
import json
import math
import sys
import time
from multiprocessing import Pool
from pathlib import Path

sys.path[:0] = [str(Path(__file__).resolve().parent / "lib"), str(Path(__file__).resolve().parent / "kit"), str(Path(__file__).resolve().parent)]
import numpy as np
import interior
from build_buildings import MATS, write
from build_interiors import groups, light, xz as xz3
from furniture import PROTOS
from mesh import Frame, Mesh
from ship import gangway, lettering, ship
from ship_rooms import NAMES, SWAP, ring
from webfmt import E0, N0, OUT, RAW, Writer, qcol, to3

# 실습선부두: 캠퍼스 서쪽의 곧은 안벽(three 좌표의 남쪽 끝과 북쪽 끝). campus/osm/coast.json에서 읽은 값
QUAY = ((-431.4, 251.3), (-263.9, -36.5)); QUAY_Y = 2.6
# at = 안벽의 남쪽 끝에서 고물까지, ahead = 이물이 보는 쪽(1이면 북쪽)
SHIPS = [dict(key="B6", name="한나라호", latin="HANNARA", L=133., B=19.4, at=140.3, ahead=-1), dict(key="B5", name="한바다호", latin="HANBADA", L=117.2, B=17.8, at=187.5, ahead=1)]


def level(job):
    """배 한 척의 한 층을 짓고 굽는다. 형식은 build_interiors.build와 같다."""
    s, L, k, n, F, O, top = job; key = s["key"]; interior.NAME.update(NAMES); E = L["edges"]
    for e in E: e["holes"] = [e["holes"] if j == k else [] for j in range(n)]
    sp = dict(id=key, s=dict(parapet=0.), kind="ship", ship=F, boxes=L["rooms"], levels=[dict(z=L["z"], h=L["h"], kind="normal")] * n, edges=E, inner=[], open={}, columns=[], top=top, z0=L["z"], solids=[])
    pl = dict(angle=math.atan2(F.X[1], F.X[0]), levels=[dict(rooms=L["rooms"], doors=L["doors"])] * n, entrance=None); m = Mesh(); info = interior.build_level(sp, pl, k, m); info["centre"] = (E0 + O[0], N0 - O[2])
    for i, name in enumerate(m.mat):
        if name in SWAP: m.mat[i] = SWAP[name][0]; m.tint[i] = tuple(a * b for a, b in zip(m.tint[i], SWAP[name][1]))
    A = m.arrays(); uv1, lit, means = light(key, k, m, info)
    W = Writer(kind="interior", id=key, name=s["name"], level=k, origin=O.tolist(), y=round(L["z"], 3), h=round(L["h"], 3), materials=MATS, lightmap=lit)
    W.meta["rooms"] = [dict(r, poly=[xz3(p, O) for p in r["poly"]], mean=[round(float(v), 5) for v in means.get(r["id"], (.02, 0, .05))]) for r in info["rooms"]]
    W.meta["doors"] = [dict(p=[xz3(d["p"], O)[0], round(d["p"][2], 3), xz3(d["p"], O)[1]], yaw=d["yaw"], w=d["w"], a=d["a"], b=d["b"]) for d in info["doors"]]
    ext = []      # 바깥벽. 갑판으로 난 문 자리만 튼다. 조종대처럼 걸어서 지나면 안 되는 것도 벽으로 막는다
    for e in E:
        cut = sorted(u for d in L["doors"] if d["b"] < 0 and abs((np.array(d["p"]) - e["a"]) @ e["F"].Y[:2]) < .4 for u in [float((np.array(d["p"]) - e["a"]) @ e["F"].X[:2])] if 0 < u < e["L"]); x = 0.
        for u in cut + [None]:
            hi = e["L"] if u is None else u - .5
            if hi - x > .05: ext.append([*xz3(e["F"].p(x, 0, 0), O), *xz3(e["F"].p(hi, 0, 0), O)])
            x = hi + 1.
    for q in sp["solids"]: ext += [[*xz3(F.p(*a, 0), O), *xz3(F.p(*b, 0), O)] for a, b in zip(q, q[1:] + q[:1])]
    W.meta["walls"] = [[*xz3(w[:2], O), *xz3(w[2:], O)] for w in info["walls"]] + ext; W.meta["floors"] = [dict(poly=[xz3(p, O) for p in f["poly"]], y=f["z"]) for f in info["floors"]]
    W.meta["ramps"] = [dict(poly=[xz3(p, O) for p in r["poly"]], a=xz3(r["a"], O), b=xz3(r["b"], O), y0=r["z0"], y1=r["z1"]) for r in info["ramps"]]; W.meta["elevators"] = []; W.meta["counts"] = groups(W, A, uv1, O); W.meta["inst"] = []
    for j, name in enumerate(PROTOS):
        rows = sorted(info["inst"].get(name, []), key=lambda r: r[7])
        if rows: Q = np.array(rows); W.add(f"inst{j}_xf", np.column_stack([Q[:, 0] - E0 - O[0], Q[:, 2], -(Q[:, 1] - N0) - O[2], Q[:, 3]]).astype("<f4")); W.add(f"inst{j}_ct", np.column_stack([qcol(Q[:, 4:7]), Q[:, 7]]).astype("u1")); W.meta["inst"].append(dict(proto=name, k=j, count=len(rows)))
    W.save(RAW / f"campus/int_{key}_{k}.raw"); mean = np.mean([means.get(r["id"], (.02, 0, .05)) for r in info["rooms"]], 0)
    return dict(y=round(L["z"], 3), h=round(L["h"], 3), file=f"campus/int_{key}_{k}.bin", rooms=len(info["rooms"]), mean=[round(float(v), 4) for v in mean], name=L["name"], ring=[xz3(p) for p in ring(F, L["pts"])]), A["n"]


def insides(info):
    """두 척의 모든 층. interior.json과 cells.json의 두 척을 바꿔 넣는다."""
    t0 = time.time(); jobs = []; meta = []
    for s, g in zip(SHIPS, info):
        c = np.mean(g["house"], 0); O = np.array([round(c[0] - E0, 2), 0., round(-(c[1] - N0), 2)]); meta.append((s, g, O)); jobs += [(s, L, k, len(g["levels"]), g["F"], O, g["top"]) for k, L in enumerate(g["levels"])]
    with Pool(4) as pool: got = pool.map(level, jobs, chunksize=1)
    p = OUT / "campus/interior.json"; index = json.loads(p.read_text()); q = OUT / "campus/cells.json"; cells = json.loads(q.read_text()); keep = [s["key"] for s in SHIPS]; new = []; at = 0
    for s, g, O in meta:
        n = len(g["levels"]); lv = [r[0] for r in got[at:at + n]]; at += n; P = np.array([v for l in lv for v in l["ring"]]); print(s["key"], s["name"], "층", n, "방", sum(l["rooms"] for l in lv), "면", sum(r[1] for r in got[at - n:at]))
        new.append(dict(key=s["key"], id=s["key"], name=s["name"], stuck=0, lost=0, origin=O.tolist(), min=[float(P[:, 0].min()), round(g["z"], 2), float(P[:, 1].min())], max=[float(P[:, 0].max()), round(g["top"], 2), float(P[:, 1].max())], ring=lv[0]["ring"], levels=lv))
        cells["places"] = [r for r in cells["places"] if r["id"] != s["key"]] + [dict(id=s["key"], name=s["name"], aliases=[f"실습선 {s['name']}", "실습선"], kind="ship", zone="campus", x=round(float(O[0]), 1), z=round(float(O[2]), 1), top=round(g["top"] + 4, 1), interior=True)]
    index["buildings"] = sorted([b for b in index["buildings"] if b["key"] not in keep] + new, key=lambda b: b["key"]); index["protos"] = list(PROTOS); p.write_text(json.dumps(index, ensure_ascii=False)); q.write_text(json.dumps(cells, ensure_ascii=False)); print(f"{time.time() - t0:.0f}초")


def berths():
    """배마다 (제원, 고물 한가운데에 둔 자리표, 부두가 있는 쪽). build_life.py가 등과 깃대를 같은 자리에 단다."""
    a, b = (np.array([p[0] + E0, -p[1] + N0]) for p in QUAY); d = (b - a) / np.hypot(*(b - a)); water = np.array([-d[1], d[0]])      # 안벽을 따라 남쪽으로, 물은 그 왼쪽(서쪽)
    if water[0] > 0: water = -water
    for s in SHIPS: stern = a + d * s["at"] + water * (s["B"] / 2 + 1.6); F = Frame((stern[0], stern[1], 0), d * s["ahead"]); yield s, F, 1 if F.Y[:2] @ water < 0 else -1      # 부두는 물의 반대쪽


if __name__ == "__main__":
    a = np.array([QUAY[0][0] + E0, -QUAY[0][1] + N0]); m, km = Mesh(), Mesh(); m.keys = []; info = []
    for s, F, quay in berths():
        k = len(m); g = ship(m, F, s["L"], s["B"], s["name"], quay=quay, kit=km); gangway(m, F, g["gang"], QUAY_Y, g["z"], "T/S " + s["latin"]); lettering(m, F, s["L"], s["B"], s["name"][:-1], s["latin"]); info.append(g); m.keys.append((k, len(m), s["key"]))
    bad = sorted({*m.mat, *km.mat} - set(MATS))
    if bad: raise SystemExit(f"재질 표에 없는 이름 {bad}")
    O = np.array([round(float(a[0] - E0), 1), 0., round(float(-(a[1] - N0)), 1)]); xz = lambda p: [round(float(p[0] - E0 - O[0]), 2), round(float(-(p[1] - N0) - O[2]), 2)]
    write("ships", m, O, kind="ships", ships=[dict(name=g["name"], deck=[xz(p) for p in g["deck"]], y=g["z"], house=[xz(p) for p in g["house"]], solids=[[xz(p) for p in q] for q in g["solids"]], gang=dict(a=xz(g["gang"]["a"]), b=xz(g["gang"]["b"]), w=g["gang"]["w"], y0=QUAY_Y), lamps=[[*xz(p), round(float(p[2]), 2), p[3]] for p in g["shine"]], fairleads=[[*xz(p), round(float(p[2]), 2)] for p in g["fairleads"]]) for g in info])
    write("shipkit", km, O, kind="shipkit"); print("실습선", [(g["name"], n[1] - n[0]) for g, n in zip(info, m.keys)], "면", len(m), "잔 장비", len(km))
    insides(info)
