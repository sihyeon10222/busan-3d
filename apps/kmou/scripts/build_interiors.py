"""실내를 만드는 모든 건물의 방을 층마다 한 파일로 짓고 빛을 굽는다. 가구의 원형도 여기서 쓴다.

실행: ../.venv/bin/python -I scripts/build_interiors.py [B1 A3 ...]   (build_ground.py 다음. 번호를 안 주면 전부)   다음: node scripts/pack.mjs campus
읽는 것: 대조표와 외곽선(lib/facilities.py), campus/materials.json
쓰는 것: work/raw/campus/int_<열쇠>_<층>.raw   한 층의 방. 묶음: i_ 불투명한 면, g_ 유리, e_ 빛나는 면(build_buildings.py의 s_, g_와 같은 흐름. i_mat = 재질, 방 번호, 빛 지도가 있으면 1)
                                                   가구: inst<k>_xf f32x4 = 자리(three 좌표, 층 원점 기준)와 방향(y축 둘레의 각), inst<k>_ct u8x4 = 곱하는 색(제곱근), 방 번호. 방 번호 차례로 놓인다
                                                   머리말: origin, level, y(바닥 높이), h(층고), rooms[{id, kind, name, poly, h, lamps, mean}], doors, walls, floors, ramps, elevators, inst[{proto, count}], lightmap{file, size, scale}
                                                   자리는 모두 three 좌표이고 x, z는 origin 기준, 높이는 절대값이다
         public/data/campus/int/<열쇠>_<층>.webp   구운 빛(kit/radiosity.py의 세 몫). 값 = sqrt(빛 / scale)
         work/raw/campus/furniture.raw             가구의 원형. 원형 k의 묶음은 p<k>s_, p<k>g_, p<k>e_
         public/data/campus/interior.json          건물과 층의 목록, 건물의 테두리(안에 있는지 가리는 데 쓴다)
"""
import hashlib
import json
import os
import sys
import time
from multiprocessing import Pool
from pathlib import Path

os.environ.setdefault("VECLIB_MAXIMUM_THREADS", "1")      # 층마다 프로세스를 나눠 돌리므로 numpy가 저마다 여러 실을 띄우지 않게 한다
os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")

sys.path[:0] = [str(Path(__file__).resolve().parent / "lib"), str(Path(__file__).resolve().parent / "kit")]
import numpy as np
import shapely
from facilities import interiors
from furniture import LODS, PROTOS, SLABS, build_all
from interior import build_level
from mesh import Mesh, pack_lightmap
from PIL import Image
from plan import make_plan, round_cuts
from radiosity import bake, probe_grid
from room_table import room_table
from webfmt import E0, N0, OUT, RAW, ROOT, Writer, qcol, snap

TABLE = room_table(); MATS = [m["name"] for m in TABLE]; ALBEDO = {m["name"]: m["color"] for m in TABLE}
BAKER = (ROOT / "scripts/kit/radiosity.py").read_bytes()
DENSITY = 5.      # 빛 지도의 촘촘함(화소/m). 한 층이 1024 화소 판에 안 들어가면 낮춘다


def xz(p, O=(0, 0, 0)): return [round(float(p[0] - E0 - O[0]), 3), round(float(-(p[1] - N0) - O[2]), 3)]


def groups(W, A, uv1, O, pre=""):
    """Mesh의 면을 묶음(i 불투명, g 유리, e 빛나는 면)마다 정점 흐름으로 쓴다. O = 원점(three 좌표). 자리는 1/4096m, uv는 1/8192로 자른다(소수의 아래 비트가 0이 되어 파일이 크게 준다)."""
    n = A["n"]; P3 = (np.column_stack([A["P"][:, 0] - E0, A["P"][:, 2], -(A["P"][:, 1] - N0)]) - O).astype("f4").reshape(n, 4, 3) if O is not None else np.column_stack([A["P"][:, 0], A["P"][:, 2], -A["P"][:, 1]]).astype("f4").reshape(n, 4, 3)
    N3 = np.column_stack([A["N"][:, 0], A["N"][:, 2], -A["N"][:, 1]]).reshape(n, 4, 3); mat = np.array([MATS.index(x) for x in A["mat"]]); counts = {}
    for g, c in (("solid", "i"), ("glass", "g"), ("emit", "e")):
        k = np.nonzero(A["group"] == g)[0]; counts[g] = int(len(k))
        if not len(k): continue
        rep = lambda a: np.repeat(a, 4, axis=0); p = f"{pre}{c}"
        W.add(f"{p}_pos", snap(P3[k].reshape(-1, 3), 1 / 4096).astype("<f4")).add(f"{p}_nrm", np.column_stack([np.clip(np.round(N3[k].reshape(-1, 3) * 127), -127, 127), np.zeros(len(k) * 4)]).astype("i1")).add(f"{p}_uv", snap(A["UV"].reshape(n, 4, 2)[k].reshape(-1, 2), 1 / 8192).astype("<f4"))
        if g == "solid":
            has = uv1[k, 0, 0] >= 0 if uv1 is not None else np.zeros(len(k), bool); W.add(f"{p}_uv1", (np.round(np.clip(uv1[k], 0, 1) * 65535) if uv1 is not None else np.zeros((len(k), 4, 2))).reshape(-1, 2).astype("<u2"))
            W.add(f"{p}_col", rep(np.column_stack([qcol(A["tint"][k]), np.round(A["wear"][k] * 255)]).astype("u1"))).add(f"{p}_mat", rep(np.column_stack([mat[k], A["room"][k], has, np.zeros(len(k))]).astype("u1")))
        else: W.add(f"{p}_col", rep(np.column_stack([qcol(A["tint"][k] * (A["glow"][k, None] if g == "emit" else 1)), A["room"][k]]).astype("u1")))
        W.add(f"{p}_idx", np.arange(len(k) * 4).reshape(-1, 4)[:, [0, 1, 2, 0, 2, 3]].reshape(-1).astype("<u4"), "index")
    return counts


def furniture():
    protos = build_all(); W = Writer(kind="furniture", protos=list(protos), materials=MATS, lods=LODS)
    for k, (name, (m, far)) in enumerate(protos.items()):
        for q, pre in ((m, f"p{k}"), (far, f"p{k}l")):      # l = 멀리서 쓰는 가벼운 판
            if q is None: continue
            A = q.arrays(); bad = sorted(set(A["mat"]) - set(MATS))
            if bad: raise SystemExit(f"{name}: 재질 표에 없는 이름 {bad}")
            groups(W, A, None, None, pre)
    W.save(RAW / "campus/furniture.raw"); return list(protos)


def one(job):
    """건물 하나. 실패하면 까닭을 찍고 None을 돌려준다(한 건물 때문에 나머지를 잃지 않게)."""
    try: return build(job)
    except Exception as e: print(job[0], job[1]["name"], "실패:", repr(e)[:200], flush=True); return None


STAMPS = ROOT / "work/cache/bake"      # 층마다 구운 값의 도장. 빛에 드는 것(면, 창, 등, 굽는 코드)이 그대로면 다시 굽지 않는다


def light(key, lv, m, info):
    """한 층의 빛 지도를 굽거나, 입력이 지난번과 같으면 그대로 쓴다. 반환: (uv1, 빛 지도의 머리말, 방마다의 평균)."""
    A = m.arrays(); P = A["P"].reshape(-1, 4, 3); lm = A["lm"] > 0; area = float((np.linalg.norm(P[lm, 1] - P[lm, 0], axis=1) * np.linalg.norm(P[lm, 3] - P[lm, 0], axis=1) * A["lm"][lm].astype(float) ** 2).sum()); size = next((s for s in (128, 256, 512, 768, 1024, 1280) if area * DENSITY ** 2 < .62 * s * s), 1536)
    grids = {r["id"]: probe_grid(r["poly"], r["z"] + (1.1 if r["h"] > 5 else .85)) for r in info["rooms"]}; ids = list(grids); uv1, density, spots, charts = pack_lightmap(m, size, DENSITY, blocks=[(grids[i][4]["n"][0] * 3, grids[i][4]["n"][1] * 2) for i in ids]); spots = {i: tuple(int(v) for v in q) for i, q in zip(ids, spots)}
    slabs = {}      # 바닥에 그늘을 지우는 가구: 원형마다의 판(furniture.SLABS)을 놓인 자리로 옮긴다
    for name, rows in info["inst"].items():
        for x0, x1, y0, y1, h, op in SLABS.get(name, ()):
            for r in rows: c, s_ = np.cos(r[3]), np.sin(r[3]); u, v = (x0 + x1) / 2, -(y0 + y1) / 2; slabs.setdefault(r[7], []).append((r[0] + u * c - v * s_, r[1] + u * s_ + v * c, c, s_, (x1 - x0) / 2, (y1 - y0) / 2, h, op))
    rooms = {r["id"]: (r["poly"], r["kind"] == "corridor") for r in info["rooms"]}; lamps = [(l["room"], *l["p"], l["power"], l["spill"]) for l in m.lights]; lmf = f"campus/int/{key}_{lv}.webp"; h = hashlib.sha1(BAKER)
    for a in (P[lm], A["N"].reshape(-1, 4, 3)[lm], uv1[lm], A["room"][lm], A["tint"][lm]): h.update(np.round(np.asarray(a, float), 4).tobytes())
    used = sorted(set(A["mat"][lm].tolist())); h.update(repr((A["mat"][lm].tolist(), rooms, info["windows"], lamps, size, [(k, ALBEDO[k]) for k in used], sorted(spots.items()), [(k, np.round(v, 3).tolist()) for k, v in sorted(slabs.items())])).encode()); stamp = STAMPS / f"{key}_{lv}.json"; old = json.loads(stamp.read_text()) if stamp.exists() else {}
    if old.get("sha") == h.hexdigest() and (OUT / lmf).exists(): return uv1, old["head"], {int(k): v for k, v in old["means"].items()}
    img, means = bake(A, charts, size, rooms, info["windows"], lamps, ALBEDO, slabs, grids, spots); scale = [max(1e-4, float(np.percentile(img[..., c][img[..., c] > 0], 99.9)) if (img[..., c] > 0).any() else 1e-4) for c in range(3)]; (OUT / "campus/int").mkdir(parents=True, exist_ok=True)
    Image.fromarray(np.round(np.sqrt(np.clip(img / scale, 0, 1)) * 255).astype("u1")).save(OUT / lmf, lossless=True, method=6)
    c = info["centre"]; probes = {str(i): dict(at=spots[i], n=g["n"], o=[round(float(g["o"][0] - c[0]), 3), round(float(-(g["o"][1] - c[1])), 3)], u=[round(float(g["u"][0]), 4), round(float(-g["u"][1]), 4)], step=[round(v, 4) for v in g["step"]]) for i, (*_, g) in grids.items()}
    head = dict(file=lmf, size=size, scale=[round(s, 5) for s in scale], density=round(density, 2), probes=probes); means = {int(k): [float(x) for x in v] for k, v in means.items()}; STAMPS.mkdir(parents=True, exist_ok=True); stamp.write_text(json.dumps(dict(sha=h.hexdigest(), head=head, means=means))); return uv1, head, means


def build(job):
    """건물의 한 층."""
    key, f, sp, lv, pl = job; t0 = time.time(); protos = list(PROTOS); c = sp["poly"].centroid; O = np.array([round(c.x - E0, 2), 0., round(-(c.y - N0), 2)]); stuck = False; level = None
    if lv < len(pl["levels"]):
        m = Mesh(); info = build_level(sp, pl, lv, m); info["centre"] = (E0 + O[0], N0 - O[2]); A = m.arrays(); bad = sorted(set(A["mat"]) - set(MATS))
        if bad: raise SystemExit(f"{key}: 재질 표에 없는 이름 {bad}")
        assert len(info["rooms"]) < 255, f"{key} {lv}층: 방이 {len(info['rooms'])}개다. 방 번호는 한 바이트에 담는다"
        if lv < len(pl["levels"]) - 1 and not info["ramps"] and not info["elevators"]: stuck = True      # 위로 갈 계단도 승강기도 없는 층
        uv1, lit, means = light(key, lv, m, info)
        L = sp["levels"][lv]; W = Writer(kind="interior", id=key, name=f["name"], level=lv, origin=O.tolist(), y=round(L["z"], 3), h=round(L["h"], 3), materials=MATS, lightmap=lit)
        W.meta["rooms"] = [dict(r, poly=[xz(p, O) for p in r["poly"]], mean=[round(float(v), 5) for v in means.get(r["id"], (.02, 0, .05))]) for r in info["rooms"]]
        W.meta["doors"] = [dict(d, p=[*xz(d["p"], O), d["p"][2]], p3=None) for d in info["doors"]]
        for d in W.meta["doors"]: d["p"] = [d["p"][0], round(d["p"][2], 3), d["p"][1]]; del d["p3"]
        walls = {e["i"]: e["F"] for e in sp["edges"] + sp["inner"]}      # 밖으로 난 문: 가운데 자리와 밖을 보는 방향. 시험(test/ui/interiors.mjs의 doors)이 여기로 걸어 든다
        W.meta["out"] = [dict(p=[xz(d["p"], O)[0], round(L["z"], 3), xz(d["p"], O)[1]], n=[round(float(walls[d["edge"]].Y[0]), 4), round(-float(walls[d["edge"]].Y[1]), 4)], w=d["w"]) for d in pl["levels"][lv]["doors"] if d["b"] == -1 and d.get("edge") in walls]
        ext = []      # 외벽의 바깥 면도 막는다. 정문 자리(1층)와 트인 자리(필로티)는 비우고, 트인 자리의 뒷벽을 더한다
        for e in sp["edges"] + [e for e in sp["inner"] if e["level"] == lv]:
            cuts = list(e["gaps"].get(lv, [])); x = 0.
            if lv == 0 and pl["entrance"] and e["i"] == pl["entrance"][0]: cuts.append((pl["entrance"][1] - 1.2, pl["entrance"][1] + 1.2))
            if e.get("door"): cuts.append((e["door"][0] - e["door"][1] / 2, e["door"][0] + e["door"][1] / 2))
            for lo, hi in sorted(cuts) + [(e["L"], e["L"])]:
                if lo - x > .05: ext.append([*xz(e["F"].p(x, 0, 0), O), *xz(e["F"].p(lo, 0, 0), O)])
                x = max(x, hi)
        for c in sp["columns"] if any(k == lv for k, _ in sp["pilotis"]) else []:
            q = [xz((c["p"][0] + dx * c["r"] * .8, c["p"][1] + dy * c["r"] * .8), O) for dx, dy in ((-1, -1), (1, -1), (1, 1), (-1, 1))]; ext += [[*q[i], *q[(i + 1) % 4]] for i in range(4)]
        W.meta["walls"] = [[*xz(w[:2], O), *xz(w[2:], O)] for w in info["walls"]] + ext
        W.meta["floors"] = [dict(poly=[xz(p, O) for p in fl["poly"]], y=fl["z"]) for fl in info["floors"]]
        W.meta["ramps"] = [dict(poly=[xz(p, O) for p in r["poly"]], a=xz(r["a"], O), b=xz(r["b"], O), y0=r["z0"], y1=r["z1"]) for r in info["ramps"]]
        W.meta["elevators"] = [dict(p=[xz(e["p"], O)[0], round(e["p"][2], 3), xz(e["p"], O)[1]], n=[e["n"][0], -e["n"][1]]) for e in info["elevators"]]
        W.meta["counts"] = groups(W, A, uv1, O); W.meta["inst"] = []
        for k, name in enumerate(protos):
            rows = sorted(info["inst"].get(name, []), key=lambda r: r[7])
            if not rows: continue
            R = np.array(rows); W.add(f"inst{k}_xf", np.column_stack([R[:, 0] - E0 - O[0], R[:, 2], -(R[:, 1] - N0) - O[2], R[:, 3]]).astype("<f4")); W.add(f"inst{k}_ct", np.column_stack([qcol(R[:, 4:7]), R[:, 7]]).astype("u1")); W.meta["inst"].append(dict(proto=name, k=k, count=len(rows)))
        W.save(RAW / f"campus/int_{key}_{lv}.raw"); ar = np.array([abs(sum(p[0] * q[1] - q[0] * p[1] for p, q in zip(r["poly"], r["poly"][1:] + r["poly"][:1]))) / 2 for r in info["rooms"]]); mean = (np.array([means.get(r["id"], (.02, 0, .05)) for r in info["rooms"]]) * ar[:, None]).sum(0) / max(ar.sum(), 1e-6)
        level = dict(y=round(L["z"], 3), h=round(L["h"], 3), file=f"campus/int_{key}_{lv}.bin", rooms=len(info["rooms"]), **(dict(lift=True) if info["elevators"] else {}), mean=[round(float(v), 4) for v in mean])
    return dict(key=key, lv=lv, level=level, stuck=stuck, seconds=time.time() - t0)


def planned(job):
    """건물의 평면. 창 구멍을 고친 명세도 함께 돌려준다(make_plan이 계단실의 창을 바꾼다)."""
    pl = make_plan(job[2]); return *job, pl


def entry(key, f, sp, pl, got):
    """interior.json의 건물 하나: 층마다의 결과를 모으고 테두리와 트인 자리를 더한다."""
    c = sp["poly"].centroid; ring = [xz(p) for p in sp["ring"]]; P3 = np.array(ring); top = sp["top"] + sp["s"]["parapet"]; stuck = [g["lv"] + 1 for g in got if g["stuck"]]
    cuts = [shapely.Polygon(c).buffer(.3, join_style=2) for c in round_cuts(sp)]      # 둥글린 모서리에서 어두운 벽의 귀가 밖으로 비어져 나오지 않게 자른다
    for g in got:      # 필로티 층은 벽의 둘레가 외곽선과 다르다. 받지 않은 층을 대신하는 어두운 벽을 여기에 세운다
        if g["lv"] not in sp["open"] and not cuts: continue
        q = sp["poly"].difference(shapely.unary_union([sp["open"][g["lv"]].buffer(.05) if g["lv"] in sp["open"] else shapely.Polygon(), *cuts])); q = max(q.geoms, key=lambda q: q.area) if hasattr(q, "geoms") else q; g["level"]["ring"] = [xz(p) for p in shapely.geometry.polygon.orient(q).exterior.coords[:-1]]
    print(key, f["name"], pl["mode"], "층", len(got), "방", pl["stats"]["rooms"], "닿지 못한 방", pl["stats"]["lost_rooms"] or 0, "오를 길 없는 층", stuck or 0, f"{sum(g['seconds'] for g in got):.0f}초", flush=True)
    return dict(key=key, id=f["id"], name=f["name"], stuck=len(stuck), lost=pl["stats"]["lost"], origin=[round(c.x - E0, 2), 0., round(-(c.y - N0), 2)], min=[float(P3[:, 0].min()), round(sp["z0"], 2), float(P3[:, 1].min())], max=[float(P3[:, 0].max()), round(top, 2), float(P3[:, 1].max())], ring=ring, open=[dict(ring=[xz(p) for p in g.exterior.coords[:-1]], y0=round(sp["levels"][k]["z"], 2), y1=round(sp["levels"][k]["z"] + sp["levels"][k]["h"] - (.3 if k == 0 else 0.), 2)) for k, u in sp["open"].items() for g in getattr(u, "geoms", [u])], levels=[g["level"] for g in got])


if __name__ == "__main__":
    want = set(sys.argv[1:]); B = [j for j in interiors() if not want or j[1]["id"] in want]; protos = furniture(); t0 = time.time(); p = OUT / "campus/interior.json"
    with Pool(int(os.environ.get("KMOU_JOBS", 4))) as pool:
        B = pool.map(planned, B, chunksize=1); jobs = sorted(((key, f, sp, lv, pl) for key, f, sp, pl in B for lv in range(len(sp["levels"]))), key=lambda j: -j[2]["poly"].area)      # 넓은 층부터. 마지막에 큰 층 하나만 남아 기다리지 않게
        out = pool.map(one, jobs, chunksize=1)
    failed = sorted({f"{j[0]} {j[3] + 1}층" for j, g in zip(jobs, out) if not g}); done = []
    for key, f, sp, pl in B:
        got = sorted((g for g in out if g and g["key"] == key), key=lambda g: g["lv"])
        if len(got) == len(sp["levels"]): done.append(entry(key, f, sp, pl, [g for g in got if g["level"]]))
    old = {b["key"]: b for b in json.loads(p.read_text())["buildings"]} if want and p.exists() else {}; old.update({b["key"]: b for b in done})
    p.write_text(json.dumps(dict(protos=protos, buildings=sorted(old.values(), key=lambda b: b["key"])), ensure_ascii=False)); print("건물", len(done), "실패", failed, "원형", len(protos), "닿지 못한 방", sum(b["lost"] for b in done), "오를 길 없는 층", sum(b["stuck"] for b in done), f"{time.time() - t0:.0f}초")
    if failed: raise SystemExit(1)
