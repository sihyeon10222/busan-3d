"""실내의 인쇄물 두 장: 책등(books)과 종이·화면·계기판(paper). 자리(CELLS)는 가구와 방을 짓는 쪽이, 그림은 bake_room_materials.py가 읽는다.

글은 모두 지어낸 것이다. 상표, 사람 이름, 학교의 상징은 넣지 않는다. 글꼴은 SIL OFL의 Noto Sans KR과 나눔이다.
그림은 1024 화소로 적고, 그림 층 하나를 통째로 쓴다(재질 print_books, print_paper의 scale이 1이라 uv가 곧 그림의 자리다).
"""
import random
from functools import cache
from pathlib import Path

SIZE = 1024
FONTS = Path(__file__).resolve().parents[3] / "assets/fonts"
SPINES = 128      # 책등: 폭 32, 높이 256 화소 칸이 32개씩 네 줄
BINDERS = 8
# 이름: (폭, 높이) 화소. 높이가 큰 것부터 줄에 채운다
SHEETS = dict(poster0=(176, 248), poster1=(176, 248), poster2=(176, 248), poster3=(176, 248), chart=(248, 248),
              evac=(236, 168), safety=(150, 212), timetable=(150, 212), calendar=(150, 212), menu=(300, 128),
              a4_0=(106, 150), a4_1=(106, 150), a4_2=(106, 150), a4_3=(106, 150), screen0=(256, 144), screen1=(256, 144), screen2=(256, 144),
              keyboard=(256, 82), meter0=(128, 84), meter1=(128, 84), scope=(128, 84), label_box=(128, 84), label_ext=(56, 84), panel=(100, 84), dial=(84, 84),
              **{f"binder{i}": (30, 128) for i in range(BINDERS)})


def _layout():
    out = {}; x = y = row = 0
    for k, (w, h) in sorted(SHEETS.items(), key=lambda q: (-q[1][1], q[0])):
        if x + w + 4 > SIZE: x, y, row = 0, y + row, 0
        out[k] = (x + 2, y + 2, w, h); x += w + 4; row = max(row, h + 4)
    assert y + row <= SIZE, f"종이 그림이 넘친다: {y + row}"
    return out


CELLS = _layout()


def cell(name, in_=1.):
    """종이 그림 한 칸의 uv (u0, u1, v0, v1). v는 위로 간다. in_ = 가장자리에서 들일 화소."""
    x, y, w, h = CELLS[name]; return (x + in_) / SIZE, (x + w - in_) / SIZE, 1 - (y + h - in_) / SIZE, 1 - (y + in_) / SIZE


def spine(i, in_=1.):
    """책등 하나의 uv."""
    c, r = i % 32, i // 32 % 4; return (c * 32 + in_) / SIZE, (c * 32 + 32 - in_) / SIZE, 1 - (r * 256 + 256 - in_) / SIZE, 1 - (r * 256 + in_) / SIZE


def cover(i):
    """책의 앞뒤 표지로 쓸 민무늬 자리(책등의 맨 위 띠)."""
    c, r = i % 32, i // 32 % 4; return (c * 32 + 8) / SIZE, (c * 32 + 24) / SIZE, 1 - (r * 256 + 10) / SIZE, 1 - (r * 256 + 4) / SIZE


# ---------------------------------------------------------------- 그리기

@cache
def face(size, name="noto-sans-kr/NotoSansKR-Medium.otf"):
    from PIL import ImageFont
    return ImageFont.truetype(str(FONTS / name), size)


BOLD, SERIF, REG = "noto-sans-kr/NotoSansKR-Bold.otf", "nanum-myeongjo/NanumMyeongjo-ExtraBold.ttf", "noto-sans-kr/NotoSansKR-Regular.otf"
# 천과 종이 표지의 가라앉은 색(sRGB). 실제 대학 서가는 흰빛, 남색, 짙은 풀색, 자주, 회갈색이 많다
CLOTH = ["#23304a", "#2f3b36", "#5b2a2c", "#6b6455", "#84796a", "#1f2226", "#3d4a5c", "#74302b", "#4b3b2f", "#2c4a4a", "#8a8d8c", "#51543f"]
PAPER = ["#e9e5da", "#dcd8cc", "#f0eee8", "#c9d2d4", "#d9cfb8", "#cfd6c8", "#e4d3c0", "#b9c4cc", "#ece6d2", "#c8b7a2"]
TITLES = "해양학개론 유체역학 선박구조역학 항해학 일반물리학 미분적분학 재료역학 열역학 해사법규 기관공학 조선공학개론 해양기상학 전자회로 제어공학 선형대수 공업수학 확률과통계 해운경제 항만물류 국제무역론 연안생태학 지구과학 음향공학 용접공학 수치해석 디지털공학 해저지질 선박설계 운항관리 해양환경 영어회화 현대문학 한국사 철학입문 경영통계 자료구조 운영체제 인공지능 신호처리 내연기관".split()


def _spines():
    from PIL import Image, ImageDraw
    im = Image.new("RGB", (SIZE, SIZE), "#888"); rng = random.Random(7)
    for i in range(SPINES):
        cloth = rng.random() < .52; bg = rng.choice(CLOTH if cloth else PAPER); ink = rng.choice(["#d8c48a", "#e6e2d6", "#cfd3d6"]) if cloth else rng.choice(["#1d2430", "#7a2320", "#1f4a6b", "#2f4a34", "#333333"]); w, h = 32, 256
        s = Image.new("RGB", (w, h), bg); d = ImageDraw.Draw(s); style = rng.randrange(5)
        if style == 0:
            for y in (22, 26, h - 78, h - 74): d.line([(0, y), (w, y)], fill=ink, width=1)
        elif style == 1: d.rectangle([0, 16, w, 44], fill=rng.choice(CLOTH)); d.line([(0, h - 66), (w, h - 66)], fill=ink, width=2)
        elif style == 2: d.rectangle([0, h - 92, w, h - 62], fill=rng.choice(["#a3493b", "#33566f", "#5d6b4a", "#b08a4a"]))
        elif style == 3:
            for y in range(20, h - 60, 46): d.rectangle([0, y, w, y + 3], fill=ink)      # 가죽 장정의 도드라진 띠
        t = rng.choice(TITLES); f = face(rng.choice([15, 17, 19]), rng.choice([BOLD, SERIF, REG])); one = rng.random() < .75; n = Image.new("L", (190, 30)); q = ImageDraw.Draw(n)
        if one:      # 우리 책의 책등은 대개 글자를 하나씩 세워 내려 쓴다
            y = 34
            for ch in t + (" " + "ⅠⅡ"[rng.randrange(2)] if rng.random() < .3 else ""):
                if ch != " ": d.text((w / 2, y + 9), ch, font=f, fill=ink, anchor="mm")
                y += f.size + 3
        else: q.text((0, 15), t, font=f, fill=255, anchor="lm"); r = n.rotate(-90, expand=True); s.paste(Image.new("RGB", r.size, ink), (1, 36), r)
        if rng.random() < .86:      # 청구기호 딱지
            y = h - 52; d.rectangle([2, y, w - 3, y + 38], fill="#eeece4"); d.rectangle([2, y, w - 3, y + 6], fill=rng.choice(["#b5483c", "#3b6ea5", "#4e8a5a", "#c9a23c", "#7a5a96"])); g = face(9, REG)
            for k, u in enumerate((f"{rng.randrange(100, 999)}.{rng.randrange(1, 9)}", f"해{rng.randrange(10, 99)}", f"c.{rng.randrange(1, 4)}")): d.text((w / 2, y + 12 + k * 9), u, font=g, fill="#2a2a2a", anchor="mm")
        for x, a in ((0, .72), (1, .88), (w - 2, .9), (w - 1, .74)):      # 둥근 책등의 가장자리
            for y in range(h): p = s.getpixel((x, y)); s.putpixel((x, y), tuple(int(v * a) for v in p))
        d.rectangle([0, 0, w, 12], fill=bg); im.paste(s, (i % 32 * 32, i // 32 * 256))
    return im


def _lines(d, x0, x1, y, n, step, rng, fill="#6d6f73", h=2):
    for k in range(n): d.rectangle([x0, y + k * step, x0 + (x1 - x0) * (rng.uniform(.82, 1.) if k % 5 != 4 else rng.uniform(.3, .7)), y + k * step + h - 1], fill=fill)


def _paper():
    from PIL import Image, ImageDraw
    im = Image.new("RGB", (SIZE, SIZE), "#e8e6e0"); rng = random.Random(11); pics = {}
    def new(k, bg="#f4f2ec"): s = Image.new("RGB", CELLS[k][2:], bg); pics[k] = s; return s, ImageDraw.Draw(s), *CELLS[k][2:]
    P = [("#17324f", "#e9e4d6", "바다를\n기록하다", "해양 환경 사진 전시", "1층 로비"), ("#e8dfcc", "#7b2d26", "함께 읽는\n저녁", "독서 모임 회원 모집", "도서관 세미나실"), ("#2f5a4e", "#f0ead8", "안전은\n습관입니다", "실험실 안전 교육", "모든 신입생"), ("#d9dde0", "#20303c", "항로의\n끝에서", "항해 실습 이야기", "공개 강연")]
    for i, (bg, ink, big, sub, at) in enumerate(P):
        s, d, w, h = new(f"poster{i}", bg)
        if i == 0:
            for k in range(9): y = 128 + k * 9; d.line([(x, y + 5 * __import__("math").sin(x / 13 + k)) for x in range(0, w, 3)], fill="#8fb1c4" if k % 2 else "#4f7f9c", width=3)
        elif i == 1:
            for k in range(6): d.rectangle([22 + k * 22, 200 - (k * 37 % 60) - 40, 40 + k * 22, 200], fill=["#7b2d26", "#c08a4e", "#355c6b", "#8b8a5a", "#a65b3f", "#2d3b45"][k])
        elif i == 2: d.ellipse([44, 118, 132, 206], fill="#e0a83c"); d.rectangle([80, 134, 96, 172], fill=bg); d.ellipse([80, 178, 96, 194], fill=bg)
        else:
            d.polygon([(30, 190), (146, 190), (128, 210), (50, 210)], fill="#20303c"); d.rectangle([84, 112, 88, 190], fill="#20303c"); d.polygon([(92, 116), (92, 184), (136, 184)], fill="#a8483c")
        d.multiline_text((14, 14), big, font=face(30, BOLD), fill=ink, spacing=2); d.text((14, 222), sub, font=face(12, BOLD), fill=ink); d.text((w - 14, 236), at, font=face(9), fill=ink, anchor="ra")
    s, d, w, h = new("chart", "#dfe9ec"); d.text((8, 5), "연안 수심도(예시)", font=face(14, BOLD), fill="#223")      # 벽에 거는 해도
    for k in range(9): c = ["#c4dbe4", "#b2d0dc", "#a0c4d3", "#8eb8ca", "#7dabc0", "#6c9eb5", "#5e92ab", "#5286a0", "#487b96"][k]; q = 14 * k; d.ellipse([10 + q * 1.1, 30 + q, 300 - q * .4, 270 - q * .3], fill=c)
    d.polygon([(8, 30), (70, 30), (96, 78), (62, 118), (80, 160), (40, 200), (8, 236)], fill="#e6d9b4", outline="#a58f58")
    for k in range(60): d.text((rng.uniform(100, 236), rng.uniform(34, 236)), str(rng.randrange(4, 90)), font=face(7), fill="#2d4a5a")
    for k in range(0, 248, 41): d.line([(k, 26), (k, 248)], fill="#6f8b98"); d.line([(0, 26 + k), (248, 26 + k)], fill="#6f8b98")
    s, d, w, h = new("evac", "#fbfbf8"); d.rectangle([0, 0, w, 24], fill="#0f7a48"); d.text((8, 12), "대피 안내도", font=face(15, BOLD), fill="#fff", anchor="lm"); d.rectangle([12, 40, w - 12, 128], outline="#333", width=2); d.rectangle([12, 76, w - 12, 92], outline="#333")
    for k in range(1, 8): d.line([(12 + k * 26.5, 40), (12 + k * 26.5, 76)], fill="#333"); d.line([(12 + k * 26.5, 92), (12 + k * 26.5, 128)], fill="#333")
    d.line([(60, 84), (200, 84)], fill="#0f9a55", width=4); d.polygon([(210, 84), (196, 76), (196, 92)], fill="#0f9a55"); d.ellipse([54, 78, 66, 90], fill="#d5322a"); d.text((12, 140), "● 현 위치    → 대피 방향    승강기를 쓰지 마십시오", font=face(9), fill="#333")
    s, d, w, h = new("safety", "#fffdf4"); d.rectangle([0, 0, w, 34], fill="#e3a91c"); d.text((w / 2, 17), "실험실 안전 수칙", font=face(16, BOLD), fill="#222", anchor="mm")
    for k, t in enumerate(["보안경과 실험복을 입습니다", "음식물을 들이지 않습니다", "약품에는 이름을 적습니다", "가스 밸브를 잠급니다", "혼자 실험하지 않습니다", "비상 샤워 위치를 익힙니다", "사고는 바로 알립니다"]): d.ellipse([8, 45 + k * 23, 18, 55 + k * 23], fill="#c0392b"); d.text((23, 50 + k * 23), t, font=face(9), fill="#222", anchor="lm")
    s, d, w, h = new("timetable"); d.text((w / 2, 14), "강의실 시간표", font=face(14, BOLD), fill="#223", anchor="mm")
    for i in range(5):
        d.text((32 + i * 24 + 10, 34), "월화수목금"[i], font=face(9, BOLD), fill="#333", anchor="mm")
        for j in range(9):
            if (i * 5 + j * 3 + i * j) % 7 < 4: d.rectangle([32 + i * 24, 42 + j * 18, 54 + i * 24, 58 + j * 18], fill=["#cfe0ea", "#ead9c4", "#d5e3cb", "#e6cfcf"][(i + j // 2) % 4])
    for j in range(10): d.line([(8, 41 + j * 18), (152, 41 + j * 18)], fill="#aaa"); j < 9 and d.text((18, 50 + j * 18), str(j + 9), font=face(8), fill="#555", anchor="mm")
    s, d, w, h = new("calendar", "#ffffff"); d.rectangle([0, 0, w, 92], fill="#5e87a0"); d.polygon([(0, 92), (0, 62), (44, 40), (90, 66), (150, 34), (150, 92)], fill="#2f5468"); d.ellipse([104, 12, 124, 32], fill="#f0dfb0"); d.text((w / 2, 104), "12월", font=face(13, BOLD), fill="#333", anchor="mm")
    for k in range(31): i = k + 2; d.text((14 + i % 7 * 20.5, 124 + i // 7 * 18), str(k + 1), font=face(9), fill="#c0392b" if i % 7 == 0 else "#333", anchor="mm")
    s, d, w, h = new("menu", "#22282b"); d.text((14, 8), "오늘의 식단", font=face(18, BOLD), fill="#f2d28a")
    for i, (t, L) in enumerate((("한식", ["쌀밥", "된장국", "제육볶음", "배추김치"]), ("일품", ["카레덮밥", "우동국물", "단무지"]), ("분식", ["라면", "김밥", "어묵"]))): d.text((16 + i * 96, 38), t, font=face(14, BOLD), fill="#fff"); [d.text((16 + i * 96, 58 + k * 16), u, font=face(12), fill="#d6dadb") for k, u in enumerate(L)]
    for i in range(4):
        s, d, w, h = new(f"a4_{i}", "#fbfaf6"); d.text((10, 8), ["실험 보고서", "회의 자료", "강의 계획서", "공지"][i], font=face(10, BOLD), fill="#333"); _lines(d, 10, w - 10, 28, 8 if i % 2 else 15, 7, rng)
        if i % 2: d.rectangle([14, 88, w - 14, 136], outline="#888"); d.line([(14 + k * 8, 132 - (k * k * 7 % 37)) for k in range(10)], fill="#a5382d" if i == 1 else "#2d5f8a", width=2)
    s, d, w, h = new("screen0", "#16507a")      # 바탕 화면
    for y in range(h): d.line([(0, y), (w, y)], fill=(16 + y // 4, 70 + y // 2, 110 + y // 2))
    d.rectangle([40, 16, 216, 116], fill="#f5f6f7"); d.rectangle([40, 16, 216, 26], fill="#dfe3e6"); _lines(d, 50, 206, 36, 12, 6, rng); d.rectangle([0, h - 10, w, h], fill="#1c2430"); [d.rectangle([6 + k * 12, h - 8, 13 + k * 12, h - 2], fill=c) for k, c in enumerate(["#4aa3df", "#f0c040", "#6cc070", "#e07050"])]
    s, d, w, h = new("screen1", "#ffffff"); d.rectangle([0, 0, w, 14], fill="#1f7246")      # 표
    for k in range(0, w, 26): d.line([(k, 14), (k, h)], fill="#ccc")
    for k in range(14, h, 9): d.line([(0, k), (w, k)], fill="#ccc"); [d.rectangle([4 + j * 26, k + 3, 4 + j * 26 + rng.randrange(8, 20), k + 5], fill="#777") for j in range(9)]
    s, d, w, h = new("screen2", "#1d2126")      # 글자가 많은 어두운 화면
    for k in range(20): x = 24 + (k * 5 % 4) * 9; [(d.rectangle([x, 8 + k * 6.6, x + (q := rng.randrange(8, 40)), 11 + k * 6.6], fill=rng.choice(["#7fb0d8", "#c8a06a", "#8cbf88", "#b9bec4"])), x := x + q + 5) for _ in range(rng.randrange(1, 5))]
    d.rectangle([0, 0, 16, h], fill="#2a3038")
    s, d, w, h = new("keyboard", "#1b1c1e")
    for r in range(5):
        x = 4
        for k in range(15 if r < 4 else 9): q = 40 if r == 4 and k == 3 else 20 if (r, k) in ((1, 14), (2, 13), (3, 0), (3, 13)) else 12.4 - (.6 if r == 2 else 0); d.rounded_rectangle([x, 4 + r * 15, x + q - 2, 16 + r * 15], 2, fill="#34363a"); d.rectangle([x + 3, 8 + r * 15, x + 5, 10 + r * 15], fill="#a9adb3"); x += q + .4
        for k in range(3): d.rounded_rectangle([212 + k * 14, 4 + r * 15, 224 + k * 14, 16 + r * 15], 2, fill="#34363a")
    for i in range(2):
        s, d, w, h = new(f"meter{i}", "#d8dad6" if i else "#c9cdd2"); d.rectangle([8, 10, 74, 38], fill="#0b0f0c"); d.text((41, 24), ["12.48", "0.735"][i], font=face(20, BOLD), fill="#5fe08a" if i else "#ff6a4a", anchor="mm")
        for k in range(8): d.ellipse([10 + k % 4 * 17, 48 + k // 4 * 16, 20 + k % 4 * 17, 58 + k // 4 * 16], fill="#3a3d42"); d.line([(15 + k % 4 * 17, 49 + k // 4 * 16), (15 + k % 4 * 17, 53 + k // 4 * 16)], fill="#eee")
        d.ellipse([84, 12, 118, 46], fill="#2c2f33"); d.line([(101, 29), (112, 18)], fill="#fff", width=2); [d.ellipse([86 + k * 12, 58, 94 + k * 12, 66], fill=c) for k, c in enumerate(["#b03028", "#222", "#c9a21c"])]
    s, d, w, h = new("scope", "#4a4f55"); d.rectangle([6, 6, 78, 60], fill="#06150f")
    for k in range(1, 8): d.line([(6 + k * 9, 6), (6 + k * 9, 60)], fill="#12382a"); k < 6 and d.line([(6, 6 + k * 9), (78, 6 + k * 9)], fill="#12382a")
    d.line([(x, 33 + 17 * __import__("math").sin(x / 6.2)) for x in range(7, 78)], fill="#e8e04a", width=2); d.line([(x, 42 + 7 * __import__("math").sin(x / 3.1)) for x in range(7, 78)], fill="#4ad0e8"); [d.ellipse([86 + k % 2 * 19, 8 + k // 2 * 18, 98 + k % 2 * 19, 20 + k // 2 * 18], fill="#1c1e21", outline="#8a8f96") for k in range(8)]
    s, d, w, h = new("label_box", "#b98f60"); d.rectangle([18, 16, 78, 56], fill="#efece2"); d.text((48, 28), "물품 상자", font=face(11, BOLD), fill="#333", anchor="mm"); _lines(d, 24, 72, 38, 3, 6, rng); d.polygon([(96, 20), (106, 34), (86, 34)], fill="#54402a"); d.rectangle([92, 34, 100, 50], fill="#54402a")
    s, d, w, h = new("label_ext", "#f2f0ea"); d.rectangle([0, 0, w, 18], fill="#b3261e"); d.text((w / 2, 9), "소화기", font=face(12, BOLD), fill="#fff", anchor="mm"); _lines(d, 6, w - 6, 24, 8, 7, rng)
    s, d, w, h = new("panel", "#cfd2d2"); d.text((w / 2, 12), "분전반", font=face(12, BOLD), fill="#333", anchor="mm"); d.polygon([(50, 26), (72, 64), (28, 64)], fill="#e8b81c", outline="#222"); d.line([(50, 38), (46, 50), (54, 50), (50, 60)], fill="#222", width=2)
    s, d, w, h = new("dial", "#f5f4ee"); d.ellipse([4, 4, 80, 80], outline="#333", width=2)
    for k in range(11): a = __import__("math").radians(135 + k * 27); c, q = __import__("math").cos(a), __import__("math").sin(a); d.line([(42 + c * 28, 42 + q * 28), (42 + c * 34, 42 + q * 34)], fill="#222", width=2)
    d.line([(42, 42), (24, 30)], fill="#b03028", width=3); d.ellipse([38, 38, 46, 46], fill="#222")
    for i in range(BINDERS):
        s, d, w, h = new(f"binder{i}", ["#22426b", "#20242a", "#22426b", "#7a2a28", "#e6e4de", "#2f5b46", "#20242a", "#8d8f92"][i]); d.rectangle([4, 12, w - 5, 62], fill="#f5f3ec"); [d.text((w / 2, 22 + k * 13), c, font=face(11), fill="#333", anchor="mm") for k, c in enumerate(["문서", "실험", "예산", "학사", "점검", "회의", "자재", "기록"][i] + "철")]; d.ellipse([9, h - 30, w - 10, h - 19], fill="#c9ccd0", outline="#555")
    for k, s in pics.items(): x, y, w, h = CELLS[k]; im.paste(s.resize((w + 4, h + 4)), (x - 2, y - 2)); im.paste(s, (x, y))      # 둘레 2화소를 번지게 해 줄인 그림에서 이웃이 섞이지 않게 한다
    return im


def draw(name): return _spines() if name == "books" else _paper()
