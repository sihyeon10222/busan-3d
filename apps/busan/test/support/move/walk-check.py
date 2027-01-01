"""walk.mjs가 적은 걸음을 구운 벽(bake_walls.py의 raw)과 견준다: 건물 속에 있던 시간의 몫, 벽을 가로지른 수, 갇힌 자리.
실행: .venv/bin/python -I walk-check.py <walk_이름.json> [...]     (BUSAN_RAW/walk/w_*.raw를 읽는다)"""
import json
import os
import sys
from pathlib import Path

import numpy as np
import shapely

RAW = Path(os.environ["BUSAN_RAW"]) / "walk"


def rings(t):
    f = RAW / f"w_{t}.raw"
    if not f.exists(): return []
    b = f.read_bytes(); n = int.from_bytes(b[4:8], "little"); h = json.loads(b[8:8 + n]); s = {q["name"]: q for q in h["sections"]}; g = lambda k, ty: np.frombuffer(b[8 + n + s[k]["off"]:], ty, s[k]["count"])
    xy = g("rings", "<u2").reshape(-1, 2) / h["unit"] - h["pad"]; x0, z0 = (int(t[1:3]) - 9) * 1000, (8 - int(t[5:7])) * 1000; e = g("ends", "<u4"); return [xy[a:c] + [x0, z0] for a, c in zip(np.r_[0, e[:-1]], e) if c - a > 2]


cache = {}
for f in sys.argv[1:]:
    D = json.loads(Path(f).read_text()); rows = []
    for r in D:
        P = np.array(r["path"])[:, [0, 2]]; T = {f"x{int((x + 9000) // 1000):02d}_y{int((9000 - z) // 1000):02d}" for x, z in P}
        for t in T:
            if t not in cache: R = rings(t); cache[t] = shapely.STRtree([shapely.Polygon(q) for q in R]) if R else None
        ins = np.zeros(len(P), int); cross = 0; seg = shapely.linestrings(np.stack([P[:-1], P[1:]], 1))
        for t in T:
            if cache[t] is None: continue
            a, _ = cache[t].query(shapely.points(P), predicate="within"); np.add.at(ins, a, 1); a, b = cache[t].query(seg, predicate="intersects"); cross += int(shapely.crosses(seg[a], shapely.boundary(cache[t].geometries[b])).sum())
        q = P[len(P) * 2 // 3:]; rows.append((r["v"], r["mode"], (ins % 2 == 1).mean(), cross, np.hypot(*np.diff(P, axis=0).T).sum(), np.ptp(q, axis=0).max()))
    print(Path(f).stem, "걸음", len(rows))
    for m in ("ahead", "turns"):
        k = [r for r in rows if r[1] == m]; print(f"  {m}: 벽을 가로지른 걸음 {sum(r[3] > 0 for r in k)}/{len(k)}, 가로지른 수 {sum(r[3] for r in k)}, 건물 속에 있던 시간 {np.mean([r[2] for r in k]):.1%}, 걸은 거리 중앙 {np.median([r[4] for r in k]):.0f}m, 마지막 20초에 2m도 못 간 자리 {[r[0] for r in k if r[5] < 2] if m == 'turns' else '-'}")
    for r in sorted(rows, key=lambda r: -r[3])[:6]: print("   ", r[0], r[1], f"속 {r[2]:.0%} 가로지름 {r[3]} 거리 {r[4]:.0f}m")
