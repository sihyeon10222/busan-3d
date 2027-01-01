"""범위 안 모든 건물의 외부를 일반 생성기(scripts/kit/generic.py)로 짓는다.

실행: ../.venv/bin/python -I scripts/build_buildings.py   (build_ground.py 다음)   다음: node scripts/pack.mjs campus
읽는 것: 대조표와 외곽선, 터의 높이(lib/facilities.py)
쓰는 것: work/raw/campus/cell_<i>_<j>.raw  256m 칸마다 그 안의 건물을 한 덩어리로(묶음은 write()의 머리말). 다가간 칸만 받는다
         work/raw/campus/kit_<i>_<j>.raw   그 칸의 잔 설비(홈통, 난간, 방범창)와 벽의 얼룩. 더 가까이에서만 받는다
         work/raw/campus/fittings.raw       되풀이되는 설비(실외기, 물탱크, 태양광판, 벽등)의 원형과 자리
         work/raw/campus/far.raw            멀리서 보는 가벼운 판. 칸 k의 묶음이 c<k>s_. 처음에 통째로 받고, 가까운 판을 받은 칸은 감춘다
         work/raw/campus/walls.raw          방을 짓지 않는 건물의 외벽 선분(three 좌표의 x0, z0, x1, z1). 걷는 사람이 건물을 뚫지 못하게 한다
         public/data/campus/cells.json      칸의 목록과 테두리 상자, 건물마다의 이름과 자리(이름표와 검색이 읽는다)
실내를 만드는 건물은 평면(kit/plan.py)이 정한 자리에 정문을 내고, 창 너머의 어두운 속을 두지 않는다(방이 보인다).
"""
import json
import sys
from multiprocessing import Pool
from pathlib import Path

sys.path[:0] = [str(Path(__file__).resolve().parent / "lib"), str(Path(__file__).resolve().parent / "kit")]
import numpy as np
from facilities import load, spec_of
from fittings import PROTOS
from generic import building, building_far
from mass import smooth
from mesh import Mesh
from panes import inside
from parts import rnd
from plan import make_plan
from shapely.geometry import Polygon
from stains import COLS, ROWS
from webfmt import E0, N0, OUT, RAW, ROOT, SIZE, Writer, qcol, snap, to3

CELL = 256.
FIT = json.loads((ROOT / "campus/fittings.json").read_text())
MATS = [m["name"] for m in json.loads((ROOT / "campus/materials.json").read_text())["materials"]]


TABLE = {m["name"]: m for m in json.loads((ROOT / "campus/materials.json").read_text())["materials"]}; BRIGHT = {m["bright_of"]: k for k, m in TABLE.items() if "bright_of" in m}


def settle(A):
    """곱하는 색이 1을 넘는 면을 같은 무늬의 밝은 재질로 옮긴다. 정점 색은 0~1만 담아, 그대로 쓰면 1에서 잘려 흰 벽이 회색이 된다."""
    mat = A["mat"].astype("U24"); tint = A["tint"].copy(); over = tint.max(1) > 1.001
    for a, b in BRIGHT.items(): k = over & (mat == a); mat[k] = b; tint[k] = tint[k] * np.array(TABLE[a]["color"]) / np.array(TABLE[b]["color"])
    return dict(A, mat=mat, tint=tint)


TALL = 128.      # 벽의 자리(uv1)의 1이 뜻하는 높이(m). src/features/campus/lib/facade.ts와 같은 값


def cues(m, n):
    """면마다 (터의 높이, 벽 꼭대기의 높이, 나이, 씨앗). 건물의 면이 아니면 나이가 0이다."""
    C = np.zeros((n, 4))
    for i, j, *v in m.owners if hasattr(m, "owners") else []: C[i:j] = v
    return C


def streams(W, pre, A, k, P3, N3, mat, C=None):
    """불투명한 면의 정점 흐름을 pre_ 이름으로 쓴다. C(cues)를 주면 벽의 세월에 쓰는 값을 함께 싣는다: uv1 = 밑에서의 높이와 꼭대기에서의 깊이, mat의 둘째와 셋째 = 나이와 건물의 씨앗."""
    n = A["n"]; rep = lambda a: np.repeat(a, 4, axis=0); at = np.zeros((len(k), 4, 2)); own = np.zeros((len(k), 3))
    if C is not None: y = P3[k][..., 1]; c = C[k]; at = np.stack([y - c[:, :1], c[:, 1:2] - y], -1) / TALL * (c[:, 2] > 0)[:, None, None]; own = np.column_stack([np.round(c[:, 2] * 255), np.round(c[:, 3] * 255), np.zeros(len(k))])
    W.add(f"{pre}_pos", P3[k].reshape(-1, 3)).add(f"{pre}_nrm", np.column_stack([np.clip(np.round(N3[k].reshape(-1, 3) * 127), -127, 127), np.zeros(len(k) * 4)]).astype("i1")).add(f"{pre}_uv", A["UV"].reshape(n, 4, 2)[k].reshape(-1, 2).astype("<f4"))
    W.add(f"{pre}_uv1", np.clip(np.round(at.reshape(-1, 2) * 65535), 0, 65535).astype("<u2")).add(f"{pre}_col", rep(np.column_stack([qcol(A["tint"][k]), np.round(A["wear"][k] * 255)]).astype("u1"))).add(f"{pre}_mat", rep(np.column_stack([mat[k], own]).astype("u1")))
    W.add(f"{pre}_idx", quads(len(k)), "index")


def quads(n): return np.arange(n * 4).reshape(-1, 4)[:, [0, 1, 2, 0, 2, 3]].reshape(-1).astype("<u4")


def thin(W, pre, A, k, P3, N3, more=None):
    """유리(g), 창(w, r), 얼룩(d), 빛나는 면(e)의 정점 흐름. pan = 한 장 안에서의 자리(0~1)와 폭, 높이(16m가 1)."""
    rep = lambda a: np.repeat(a, 4, axis=0); W.add(f"{pre}_pos", P3[k].reshape(-1, 3)).add(f"{pre}_nrm", np.column_stack([np.clip(np.round(N3[k].reshape(-1, 3) * 127), -127, 127), np.zeros(len(k) * 4)]).astype("i1")).add(f"{pre}_col", rep(np.column_stack([qcol(A["tint"][k]), np.clip(np.round(A["wear"][k] * 255), 0, 255)]).astype("u1")))
    uv = A["UV"].reshape(-1, 4, 2)[k]; lo, hi = uv.min(1, keepdims=True), uv.max(1, keepdims=True); at = (uv - lo) / np.maximum(hi - lo, 1e-6)
    if pre == "d":      # 그림의 칸. 위(물이 나온 자리)가 그림의 윗줄이다
        t = np.array([more[i][:2] for i in k]); part = np.array([(more[i] + (0, 1))[2:4] if len(more[i]) < 4 else more[i][2:4] for i in k]); at[..., 1] = part[:, :1] + at[..., 1] * (part[:, 1:] - part[:, :1]); u = np.where(t[:, 1:] > 0, 1 - at[..., 0], at[..., 0]) * .97 + .015; v = (1 - at[..., 1]) * .97 + .015; W.add("d_uv1", np.round(np.stack([(t[:, :1] % COLS + u) / COLS, (t[:, :1] // COLS + v) / ROWS], -1).reshape(-1, 2) * 65535).astype("<u2"))
    elif pre != "e":
        W.add(f"{pre}_pan", np.clip(np.round(np.concatenate([at, np.broadcast_to((hi - lo) / 16, at.shape)], -1).reshape(-1, 4) * 255), 0, 255).astype("u1"))
        if more is not None: q = [more.get(i, (0, .5, 0)) for i in k]; W.add(f"{pre}_mat", rep(np.array([(a, round(b * 255), 0, 0) for a, b, _ in q])).astype("u1"))
    W.add(f"{pre}_idx", quads(len(k)), "index")


def shape(m, origin):
    """면들과 three 좌표의 꼭짓점. 자리는 1mm, 무늬의 자리는 2mm 남짓으로 잘라 소수의 아래 비트를 비운다. 눈에 보이지 않으면서 파일이 크게 준다."""
    A = settle(m.arrays()); O = np.array(origin); A["UV"] = snap(A["UV"], 1 / 512); return A, snap(to3(A["P"]) - O, 1 / 1024).astype("f4").reshape(A["n"], 4, 3), np.column_stack([A["N"][:, 0], A["N"][:, 2], -A["N"][:, 1]]).reshape(A["n"], 4, 3), np.array([MATS.index(x) for x in A["mat"]])


def write(name, m, origin, **meta):
    """칸 하나. s_ 불투명한 면, g_ 유리, w_ 방을 짓지 않은 창, r_ 방을 받지 않은 층의 창 너머(머리말 rooms가 건물의 열쇠와 층마다의 색인 구간을 적는다), d_ 얼룩, e_ 밤에 켜는 등."""
    A, P3, N3, mat = shape(m, origin); n = A["n"]; rooms = []; at = lambda g: np.nonzero(A["group"] == g)[0]
    k = at("room"); own = {i: key for a, b, key in getattr(m, "keys", []) for i in range(a, b)}; tag = [(own[i], m.more[i][2]) for i in k]; o = sorted(range(len(k)), key=lambda j: tag[j]); k = k[o]; tag = [tag[j] for j in o]
    for j, t in enumerate(tag):
        if not rooms or (rooms[-1]["key"], rooms[-1]["level"]) != t: rooms.append(dict(key=t[0], level=t[1], start=j * 6, count=0))
        rooms[-1]["count"] += 6
    W = Writer(**dict(dict(kind="campus", id=name), **meta), origin=[round(float(v), 3) for v in origin], materials=MATS, rooms=rooms, r_groups=[dict(start=r["start"], count=r["count"]) for r in rooms]); counts = {}
    if len(at("solid")): streams(W, "s", A, at("solid"), P3, N3, mat, cues(m, n))
    for g, pre, q in (("glass", "g", at("glass")), ("pane", "w", at("pane")), ("room", "r", k), ("stain", "d", at("stain")), ("emit", "e", at("emit"))):
        if len(q): thin(W, pre, A, q, P3, N3, None if pre in "ge" else {i: m.more[i] for i in q if i in m.more})
    for g in ("solid", "glass", "pane", "room", "stain", "emit"): counts[g] = int((A["group"] == g).sum())
    W.meta["counts"] = counts; W.save(RAW / f"campus/{name}.raw"); return counts


def cell(job):
    """칸 하나의 건물들. 가까운 판(cell_)과 잔 설비(kit_)는 여기서 바로 쓰고, 먼 판의 면과 건물마다의 높이, 막는 벽, 되풀이되는 설비의 자리를 돌려준다."""
    (i, j), members = job; m, fm, km = Mesh(), Mesh(), Mesh(); tall = {}; walls = []; inst = {}; m.keys = []
    for q in (m, fm, km): q.owners = []
    for b, f, sp in members:
        own = FIT["buildings"].get((f or {}).get("id"), {}); s = {k: v for k, v in own.items() if k != "age"}; sp["age"] = own.get("age", FIT["default"].get((f or {}).get("zone") or "town") * (.7 + .5 * rnd("age", b["id"]))); sp["name"] = f["name"] if f else None
        for q in [sp["s"], *(e["s"] for e in sp["edges"])]: q.update(s)
        if sp["interior"]:
            pl = make_plan(sp)
            if pl["levels"]: sp["door"] = pl["entrance"]; sp["rooms"] = True; sp["blinds"] = inside(sp, pl)
        if not sp.get("rooms"): walls += [[e["a"][0] - E0, -(e["a"][1] - N0), e["c"][0] - E0, -(e["c"][1] - N0)] for e in sp["edges"]]
        at = [len(q) for q in (m, fm, km)]; tall[b["id"]] = round(sp["z0"] + building(m, sp, km, inst), 1); building_far(fm, sp)
        if sp["s"].get("smooth"): [smooth(q, k, sp) for q, k in zip((m, fm), at)]
        cue = (sp["z0"], sp["top"] + sp["s"]["parapet"], sp["age"], rnd("seed", b["id"]))
        walls += [[x0 - E0, -(y0 - N0), x1 - E0, -(y1 - N0)] for x0, y0, x1, y1 in sp.get("solids") or []]
        for q, a in zip((m, fm, km), at): q.owners.append((a, len(q), *cue))
        if sp.get("rooms"): m.keys.append((at[0], len(m), f["id"] + ("" if f["osm"].index(b["id"]) == 0 else "abcdefgh"[f["osm"].index(b["id"]) - 1])))
    origin = [(i + .5) * CELL - SIZE / 2, 0, (j + .5) * CELL - SIZE / 2]; name = f"cell_{i:02d}_{j:02d}"; c = write(name, m, origin); P = to3(m.arrays()["P"]); kit = f"kit_{i:02d}_{j:02d}"; raw = RAW / f"campus/{kit}.raw"
    if len(km): write(kit, km, origin)
    elif raw.exists(): raw.unlink()
    far = settle(fm.arrays()); far.update(cue=cues(fm, len(fm)), more=fm.more)
    return dict(name=name, kit=kit if len(km) else None, origin=origin, counts=c, extra=len(km), inst=inst, min=[round(float(v), 1) for v in P.min(0)], max=[round(float(v), 1) for v in P.max(0)], far=far, tall=tall, walls=walls)


def fittings_file(got):
    """되풀이되는 설비의 원형과 자리. p<k>i_, p<k>j_ = 가까운 모양과 성긴 모양, p<k>e_ = 밤에 켜는 면. inst<k>_xf = 자리(three 좌표)와 각, inst<k>_sc = 크기, inst<k>_ct = 색"""
    W = Writer(kind="fittings", materials=MATS, protos=[]); total = {}
    for k, (name, make, until) in enumerate(PROTOS):
        for lo, tag in ((False, "i"), (True, "j")):
            if lo and not until[1]: continue
            m = Mesh(); make(m, lo); A, P3, N3, mat = shape(m, (0, 0, 0)); P3 = P3 - to3(np.zeros((1, 3))).astype("f4"); q = np.nonzero(A["group"] == "solid")[0]; streams(W, f"p{k}{tag}", A, q, P3, N3, mat); q = np.nonzero(A["group"] == "emit")[0]
            if len(q) and not lo: thin(W, "e", A, q, P3, N3); [s.update(name=f"p{k}{s['name']}") for s in W.sec if s["name"].startswith("e_")]
        R = np.array([r for g in got for r in g["inst"].get(name, [])]).reshape(-1, 10); total[name] = len(R); W.meta["protos"].append(dict(name=name, count=len(R), until=[u for u in until if u]))
        if len(R): W.add(f"inst{k}_xf", np.column_stack([snap(R[:, 0] - E0, 1 / 64), snap(R[:, 2], 1 / 64), snap(-(R[:, 1] - N0), 1 / 64), snap(R[:, 3], 1 / 256)]).astype("<f4")).add(f"inst{k}_ct", np.column_stack([qcol(R[:, 7:10] / 2), np.zeros(len(R))]).astype("u1"))
    W.save(RAW / "campus/fittings.raw"); return total


if __name__ == "__main__":
    B, inv, of, pads = load(); cells = {}; places = []; tall = {}; walls = []
    for b in B:
        f = of.get(b["id"]); sp = spec_of(b, f, pads); P = Polygon(b["outline"]); tall[b["id"]] = round(pads.get(b["id"], b["ground"]), 1)
        if sp is None: continue
        cells.setdefault((int((P.centroid.x - E0 + SIZE / 2) // CELL), int((N0 + SIZE / 2 - P.centroid.y) // CELL)), []).append((b, f, sp))
    with Pool(4) as pool: got = pool.map(cell, sorted(cells.items(), key=lambda c: -sum(5 if q[2]["interior"] else 1 for q in c[1])), chunksize=1)      # 일이 많은 칸부터
    got.sort(key=lambda g: g["name"]); [(tall.update(g["tall"]), walls.extend(g["walls"])) for g in got]
    for f in inv:
        ids = [i for i in (f["osm"] or []) if any(b["id"] == i for b in B)]
        if not ids or f.get("label") is False: continue
        ring = np.concatenate([np.asarray(b["outline"]) for b in B if b["id"] in ids]); c = ring.mean(0)
        places.append(dict(id=f["id"], name=f["name"], aliases=f["aliases"], kind=f["kind"], zone=f["zone"], x=round(float(c[0] - E0), 1), z=round(float(-(c[1] - N0)), 1), top=max(tall[i] for i in ids), interior=f["interior"]))
    index = []; total = dict(solid=0, glass=0); FW = Writer(kind="far", materials=MATS); fq = 0; print("설비", fittings_file(got), "잔 설비의 면", sum(g["extra"] for g in got))
    for k, g in enumerate(got):
        FA = g["far"]; fq += FA["n"]; O = np.array(g["origin"]); P3, N3 = snap(to3(FA["P"]) - O, 1 / 64).astype("f4").reshape(-1, 4, 3), np.column_stack([FA["N"][:, 0], FA["N"][:, 2], -FA["N"][:, 1]]).reshape(-1, 4, 3); FA["UV"] = snap(FA["UV"], 1 / 16)
        streams(FW, f"c{k}s", FA, np.nonzero(FA["group"] == "solid")[0], P3, N3, np.array([MATS.index(x) for x in FA["mat"]]), FA["cue"]); q = np.nonzero(FA["group"] == "pane")[0]
        if len(q): thin(FW, f"c{k}w", FA, q, P3, N3, {i: FA["more"][i] for i in q})
        index.append(dict(file=f"campus/{g['name']}.bin", **(dict(kit=f"campus/{g['kit']}.bin") if g["kit"] else {}), origin=g["origin"], min=g["min"], max=g["max"])); total = {q: total[q] + g["counts"].get(q, 0) for q in total}
    W = Writer(kind="walls"); W.add("w_seg", np.array(walls, "<f4")); W.save(RAW / "campus/walls.raw"); FW.save(RAW / "campus/far.raw")
    (OUT / "campus").mkdir(parents=True, exist_ok=True); (OUT / "campus/cells.json").write_text(json.dumps(dict(cells=index, places=places), ensure_ascii=False))
    print("건물", len(B), "칸", len(index), "면", total, "이름 있는 시설", len(places), "막는 벽", len(walls), "먼 판의 면", fq)
