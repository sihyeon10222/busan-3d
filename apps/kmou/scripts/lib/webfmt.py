"""웹 형상 파일(B3D1)의 공통 규약: 범위, 좌표 바꾸기, 양자화, 구획 쓰기.

여기서 쓴 work/raw/<폴더>/*.raw 를 scripts/pack.mjs 가 meshopt 와 gzip 으로 묶어 public/data/<폴더>/*.bin 으로 만든다.
파일: 'B3D1' | 머리말 길이 u32 | 머리말 JSON(UTF-8, 4바이트 정렬) | 구획들(각각 4바이트 정렬)
머리말 sections: [{name, type(u8|i8|u16|i16|u32|f32), comps, count, kind(vertex|index|raw), off, len}]
색은 선형 값의 제곱근을 8비트로 둔다(어두운 색의 계단을 막는다). 셰이더에서 제곱한다.
"""
import gzip
import json
import struct
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
BUSAN = ROOT.parent                      # 부산 3D 폴더. 읽기만 한다
RAW = ROOT / "work/raw"
OUT = ROOT / "public/data"
AREA = json.loads((ROOT / "campus/area.json").read_text())
E0, N0, SIZE = AREA["origin_east"], AREA["origin_north"], AREA["size"]
WEST, EAST, SOUTH, NORTH = E0 - SIZE / 2, E0 + SIZE / 2, N0 - SIZE / 2, N0 + SIZE / 2
TYPES = {"u8": "u1", "i8": "i1", "u16": "<u2", "i16": "<i2", "u32": "<u4", "f32": "<f4"}


def to3(V):
    """로컬 m(동, 북, 위) -> 앱의 three 좌표(x = 동, y = 위, z = 남)."""
    V = np.asarray(V, "f8"); return np.column_stack([V[:, 0] - E0, V[:, 2], -(V[:, 1] - N0)])


def snap(a, step):
    """2의 거듭제곱 분의 1 간격으로 자른다. 소수의 아래 비트가 0이 되어 파일이 크게 준다(값은 f32 그대로)."""
    return np.round(np.asarray(a, "f8") / step) * step


def qcol(c): return np.clip(np.round(np.sqrt(np.clip(c, 0, 1)) * 255), 0, 255).astype("u1")
def q8(x): return np.clip(np.round(np.asarray(x) * 255), 0, 255).astype("u1")
def qnrm(N, w=None): return np.column_stack([np.clip(np.round(N * 127), -127, 127), np.zeros(len(N)) if w is None else w]).astype("i1")


class Writer:
    def __init__(self, **meta): self.meta, self.sec, self.blob = meta, [], []

    def add(self, name, a, kind="vertex"):
        a = np.ascontiguousarray(a); ty = next(k for k, v in TYPES.items() if np.dtype(v) == a.dtype); comps = 1 if a.ndim == 1 else a.shape[1]; b = a.tobytes()
        self.sec.append(dict(name=name, type=ty, comps=comps, count=len(a), kind=kind)); self.blob.append(b + b"\0" * (-len(b) % 4)); return self

    def save(self, path):
        off = 0
        for s, b in zip(self.sec, self.blob): s["off"], s["len"] = off, len(b); off += len(b)
        h = json.dumps(dict(self.meta, sections=self.sec), ensure_ascii=False, separators=(",", ":")).encode(); h += b" " * (-len(h) % 4); path = Path(path); path.parent.mkdir(parents=True, exist_ok=True)
        with open(path, "wb") as f:
            f.write(b"B3D1" + struct.pack("<I", len(h)) + h)
            for b in self.blob: f.write(b)
        return off


def read_bin(path):
    """pack.mjs가 묶은 .bin을 읽는다. 압축하지 않은(raw) 구획만 푼다. 반환: 머리말, {이름: 배열}"""
    b = gzip.decompress(Path(path).read_bytes()); assert b[:4] == b"B3D1", path; n = struct.unpack_from("<I", b, 4)[0]; head = json.loads(b[8:8 + n]); out = {}
    for s in head["sections"]:
        if s.get("enc", "raw") != "raw": continue
        a = np.frombuffer(b, TYPES[s["type"]], s["count"] * s["comps"], 8 + n + s["off"]); out[s["name"]] = a.reshape(-1, s["comps"]) if s["comps"] > 1 else a
    return head, out
