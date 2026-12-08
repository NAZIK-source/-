"""Импорт прайсов Vetrola (PDF) -> shop/catalog.csv + shop/images/*.jpg

python tools/import_vetrola.py <папка_с_PDF> [--rate 500] [--markup 1.0]
Цены в $ пересчитываются: usd * rate * markup (курс и наценку задаёт владелец).
Файлы определяются по имени: ванн, зеркал, мебел, смесител, унитаз.
"""
import argparse
import csv
import re
import subprocess
import sys
import tempfile
from pathlib import Path

from PIL import Image

sys.path.insert(0, str(Path(__file__).parent))
from parse_smesiteli import page_text, parse as parse_sm  # noqa: E402

SHOP = Path(__file__).resolve().parent.parent
IMG_DIR = SHOP / "images"
BRAND = "Vetrola"
H = ["id", "group", "category", "brand", "name", "price", "old_price", "stock", "image", "description", "specs", "source_price"]
rows, used_ids = [], set()
RU = dict(zip("абвгдеёжзийклмнопрстуфхцчшщъыьэюя", "a b v g d e e zh z i y k l m n o p r s t u f h ts ch sh sch _ y _ e yu ya".split()))


def run(*a):
    return subprocess.run(a, capture_output=True, text=True, check=True).stdout


class Pdf:
    """Картинки PDF: номер -> файл (с применением прозрачности) и список по страницам."""

    def __init__(self, path, tag):
        self.tag, self.path = tag, path
        self.tmp = Path(tempfile.mkdtemp(prefix="pdfimg-"))
        subprocess.run(["pdfimages", "-png", str(path), str(self.tmp / "i")], check=True)
        lst = [l.split() for l in run("pdfimages", "-list", str(path)).splitlines()[2:]]
        self.items = [dict(page=int(l[0]), num=int(l[1]), type=l[2], w=int(l[3]), h=int(l[4])) for l in lst]

    def page_images(self, page, min_side=150):
        """Фото страницы по порядку (без обложек, фонов, иконок)."""
        out = []
        for it in self.items:
            if it["page"] != page or it["type"] != "image" or min(it["w"], it["h"]) < min_side or (it["w"] > 900 and it["h"] > 1300) or it["w"] > 1000 and it["h"] > 1500:
                continue
            out.append(it["num"])
        return out

    def save(self, num, crop_bottom=0.0):
        name = f"{self.tag}-{num:03d}.jpg"
        dst = IMG_DIR / name
        if dst.exists():
            return f"images/{name}"
        img = Image.open(self.tmp / f"i-{num:03d}.png").convert("RGB")
        nxt = next((i for i in self.items if i["num"] == num + 1 and i["type"] == "smask"), None)
        if nxt:  # прозрачный фон -> белый
            mask = Image.open(self.tmp / f"i-{num + 1:03d}.png").convert("L").resize(img.size)
            bg = Image.new("RGB", img.size, "white")
            bg.paste(img, mask=mask)
            img = bg
        if crop_bottom:
            img = img.crop((0, 0, img.width, int(img.height * (1 - crop_bottom))))
        img.thumbnail((720, 720))
        IMG_DIR.mkdir(exist_ok=True)
        img.save(dst, "JPEG", quality=82, optimize=True)
        return f"images/{name}"


class Layout:
    """Положение картинок и подписей на страницах (pdftohtml -xml). Картинки идут в том же порядке, что и в pdfimages."""

    def __init__(self, pdf: Pdf):
        d = Path(tempfile.mkdtemp(prefix="pdfxml-"))
        subprocess.run(["pdftohtml", "-xml", "-q", str(pdf.path), str(d / "x")], check=True, capture_output=True)
        xml = (d / "x.xml").read_text(encoding="utf-8", errors="ignore")
        self.pages = {}
        for m in re.finditer(r'<page number="(\d+)"[^>]*>(.*?)(?=<page number=|</pdf2xml>)', xml, re.S):
            n, body = int(m.group(1)), m.group(2)
            imgs = [dict(top=int(a), left=int(b), w=abs(int(c)), h=abs(int(e))) for a, b, c, e in re.findall(r'<image top="(-?\d+)" left="(-?\d+)" width="(-?\d+)" height="(-?\d+)"', body)]
            txt = [dict(top=int(a), left=int(b), text=re.sub(r"<[^>]+>", "", t).strip()) for a, b, t in re.findall(r'<text top="(-?\d+)" left="(-?\d+)"[^>]*>(.*?)</text>', body)]
            nums = [it["num"] for it in pdf.items if it["page"] == n and it["type"] == "image"]
            if len(nums) == len(imgs):
                for im, num in zip(imgs, nums):
                    im["num"] = num
            else:
                print(f"  ! стр. {n}: {len(imgs)} картинок в разметке и {len(nums)} в PDF", file=sys.stderr)
                imgs = []
            self.pages[n] = dict(imgs=imgs, txt=txt)

    def photos(self, page, min_side=100):
        return [i for i in self.pages[page]["imgs"] if min(i["w"], i["h"]) >= min_side and i["w"] < 800]


def add(pid, group, cat, name, price, image, desc, specs, source_price, rate=None):
    pid = re.sub(r"[^A-Za-z0-9_-]+", "-", "".join(RU.get(c, c) for c in pid.lower() if True)).strip("-").upper()
    assert pid not in used_ids, pid
    used_ids.add(pid)
    rows.append([pid, group, cat, BRAND, name, int(price), "", "", image, desc, ";".join(f"{k}:{v}" for k, v in specs), source_price])


def kzt(usd, rate, markup):
    return round(usd * rate * markup / 10) * 10


def find(d, key):
    return next(p for p in sorted(d.glob("*.pdf")) if key in p.name.lower())


def baths(pdf):
    p = Pdf(pdf, "van")
    A = p.save(3, crop_bottom=0.12)  # внизу фото подпись чужого артикула, обрезаем
    B, C, D = p.save(4), p.save(5), p.save(6)
    mat = ("Материал", "акрил")
    for code, size, price in [("WA9020-120", "1200x700x550", 38140), ("WA9020-130", "1300x700x550", 39480), ("WA9020-140", "1400x700x550", 37900),
                              ("WA9020-150", "1500x700x550", 38645), ("WA9020-160", "1600x700x550", 39390), ("WA9020-170-70", "1700x700x550", 39890),
                              ("WA9020-180-70", "1800x700x550", 44295)]:
        add(code, "Сантехника", "Ванны", f"Ванна акриловая {code} {size.replace('x', '×')} мм", price, A,
            "Акриловая ванна. Комплектация: ванна, ножки, каркас, экран.", [("Размер", size.replace("x", "×") + " мм"), mat, ("Комплектация", "ванна, ножки, каркас, экран")], f"{price} ₸")
    for code, size, price in [("WA9007-170-75", "1700x750x550", 41130), ("WA1030-170-80", "1700x800x550", 59600), ("WA9020-180-80", "1800x800x550", 44965), ("WA9007-190-80", "1900x800x550", 49245)]:
        add(code, "Сантехника", "Ванны", f"Ванна акриловая {code} {size.replace('x', '×')} мм", price, B,
            "Акриловая ванна. Комплектация: ванна, ножки, каркас, экран.", [("Размер", size.replace("x", "×") + " мм"), mat, ("Комплектация", "ванна, ножки, каркас, экран")], f"{price} ₸")
    add("WA6060-170-70-39", "Сантехника", "Ванны", "Ванна акриловая WA6060-170-70/39 1700×700×390 мм", 23820, B,
        "Акриловая ванна низкая. Комплектация: ванна, ножки.", [("Размер", "1700×700×390 мм"), mat, ("Комплектация", "ванна, ножки")], "23820 ₸")
    add("WA1030-170-75", "Сантехника", "Ванны", "Ванна акриловая WA1030-170-75 с ручками и подушкой 1700×750×550 мм", 58215, C,
        "Акриловая ванна с ручками и подушкой. Комплектация: ванна, ножки, каркас, экран, ручки и подушка.",
        [("Размер", "1700×750×550 мм"), mat, ("Комплектация", "ванна, ножки, каркас, экран, ручки и подушка")], "58215 ₸")
    for code, size, price in [("WA6001-90-90", "900x900x140", 18020), ("WA6001-120-80", "1200x800x140", 20075)]:
        add(code, "Сантехника", "Душевые поддоны", f"Поддон душевой акриловый {code} {size.replace('x', '×')} мм", price, D,
            "Акриловый душевой поддон.", [("Размер", size.replace("x", "×") + " мм"), mat], f"{price} ₸")


def toilets(pdf, rate, mk):
    p = Pdf(pdf, "uni")
    lay = Layout(p)
    prices = {"94": 65, "88": 79.31, "89": 79.31, "23": 103, "89M": 103, "25A": 102, "25M": 107, "26B": 131, "26G": 147}
    look = {"94": "белый, компакт", "88": "белый", "89": "белый", "23": "белый мрамор с золотой полосой, квадратный", "89M": "белый мрамор", "25A": "белый",
            "25M": "белый мрамор", "26B": "чёрный мрамор", "26G": "тёмно-серый"}
    for page in range(2, 6):
        pg = lay.pages[page]
        free = lay.photos(page, 150)
        for t in pg["txt"]:
            m = re.match(r"^: (\w+)$", t["text"])
            if not m or m.group(1) not in prices:
                continue
            code = m.group(1)
            im = min(free, key=lambda i: abs(i["top"] + i["h"] / 2 - (t["top"] + 30)))
            free.remove(im)
            specs = [("Вид", look[code])] + ([("Смыв", "торнадо")] if code != "94" else [])
            add("UN-" + code, "Сантехника", "Унитазы", f"Унитаз Vetrola {code}", kzt(prices[code], rate, mk), p.save(im["num"]),
                f"Унитаз Vetrola, код {code}." + (" Смыв «торнадо»." if code != "94" else ""), specs, f"{prices[code]} $")
    assert len(used_ids) >= 9


def furniture(pdf, rate, mk):
    p = Pdf(pdf, "meb")
    imgs = {"графит": p.save(4), "белый": p.save(5), "грей": p.save(7)}
    code80 = [("60", "графит", 24200), ("70", "графит", 28050), ("70", "белый глянец", 28050), ("80", "грей", 29150)]
    for size, color, price in code80:
        key = "белый" if color.startswith("белый") else "грей" if color == "грей" else "графит"
        add(f"TB80-{size}-{color}", "Мебель для ванной", "Тумбы с раковиной", f"Тумба с раковиной Vetrola код 80, {size} см, {color}", price, imgs[key],
            "Тумба для ванной комнаты с раковиной.", [("Модель", "код 80"), ("Ширина", f"{size} см"), ("Цвет", color)], f"{price} ₸")
    code70 = [("60", "белый глянец", 24200), ("60", "сантьяго бежевый", 24200), ("70", "белый мрамор", 30800), ("70", "белый глянец", 30800), ("80", "грей серый", 29150),
              ("80", "белый глянец", 29150), ("100", "бежевый", 31900), ("100", "белый глянец", 31900)]
    for code, img, items in [("70", p.save(9), code70), ("135", p.save(8), [("100", "бетон", 31900)]), ("140", p.save(10), [("70-140", "графит", 24200)])]:
        for size, color, price in items:
            add(f"TB{code}-{size}-{color}", "Мебель для ванной", "Тумбы с раковиной", f"Тумба с раковиной Vetrola код {code}, {size} см, {color}", price, img,
                "Тумба для ванной комнаты с раковиной.", [("Модель", f"код {code}"), ("Ширина", f"{size} см"), ("Цвет", color)], f"{price} ₸")
    for code, size, price, img, nm in [("1302-60", "60", 5000, 11, "1302"), ("1302-70", "70", 6000, 11, "1302"), ("1302-80", "80", 6400, 11, "1302"), ("836", "80", 11300, 15, "836"),
                                      ("863-50", "50", 7300, 17, "863-50 угловая")]:
        add("RK-" + code, "Сантехника", "Раковины", f"Раковина Vetrola {nm}, {size} см", price, p.save(img), "Раковина для ванной комнаты.", [("Ширина", f"{size} см")], f"{price} ₸")
    for code, nm, usd, img in [("120E", "120E двойная", 69.12, 19), ("1170-120D", "1170-120 двойная", 57.69, 21), ("1170-120", "1170-120", 40.94, 23)]:
        add("RK-" + code, "Сантехника", "Раковины", f"Раковина Vetrola {nm}, 120 см", kzt(usd, rate, mk), p.save(img), "Раковина для ванной комнаты.", [("Ширина", "120 см")], f"{usd} $")


MIRROR_PAGES = {  # страница: (название, особенности)
    2: ("Зеркало с LED-подсветкой в рамке", "рамка;подсветка 3 режима;подогрев"), 3: ("Зеркало с LED-подсветкой в рамке", "рамка;подсветка 3 режима;подогрев"),
    4: ("Зеркало с LED-подсветкой без рамки", "без рамки;подсветка 3 режима;подогрев"), 5: ("Зеркало с LED-подсветкой без рамки", "без рамки;подсветка 3 режима;подогрев"),
    6: ("Зеркало круглое с LED-подсветкой в рамке", "рамка;подсветка 3 режима;подогрев"), 7: ("Зеркало круглое с LED-подсветкой без рамки", "без рамки;подсветка 3 режима;подогрев"),
    8: ("Зеркало круглое на ремне с LED-подсветкой", "рамка;подсветка 3 режима;подогрев"), 9: ("Зеркало в раме без подсветки", "рамка;без подсветки;без подогрева"),
    10: ("Зеркало в раме без подсветки", "рамка;без подсветки;без подогрева"), 11: ("Зеркало овальное с LED-подсветкой в рамке", "рамка;подсветка 3 режима;подогрев"),
    12: ("Зеркало овальное с LED-подсветкой", "подсветка 3 режима;подогрев"),
}
COLOR = re.compile(r"(?P<c>ХРОМ|ЧЕРНЫЙ|ГРАФИТ|матовое золото)\s+(?P<p>\d[\d ]*\d|\d)\s*$", re.I)
CODE = re.compile(r"\b(V0\d{3,6}|V1\d{3,5})\s+(\d{2,3}(?:X\d{2,3})?)\b")


def mirrors(pdf):
    p = Pdf(pdf, "zer")
    for page in range(2, 13):
        title, feat = MIRROR_PAGES[page]
        img = p.save(p.page_images(page, 300)[0])
        text = page_text(str(pdf), page)
        lines = [re.sub(r"\s+", " ", l).strip() for l in text.splitlines() if l.strip()]
        codes = [(m.group(1), m.group(2)) for l in lines for m in [CODE.search(l)] if m]
        framed = any(COLOR.search(l) for l in lines)
        if page == 6:
            codes[0] = ("V0566", codes[0][1])  # в прайсе опечатка: V04128 вместо V0566
        entries = []
        if framed:
            cp = [(m.group("c").lower(), int(m.group("p").replace(" ", ""))) for l in lines for m in [COLOR.search(l)] if m]
            g = len(cp) // len(codes)
            assert g * len(codes) == len(cp), (page, len(cp), len(codes))
            for i, (code, size) in enumerate(codes):
                for c, pr in cp[i * g:(i + 1) * g]:
                    entries.append((code, size, c, pr))
        else:
            for l in lines:
                m = re.match(r"^(V\d{3,6})\s+(\d{2,3}(?:X\d{2,3})?)\s+(\d{4,6})$", l)
                if m:
                    entries.append((m.group(1), m.group(2), None, int(m.group(3))))
        for code, size, color, pr in entries:
            sz = size.replace("X", "×") + " см" if "X" in size else f"диаметр {size} см"
            nm = f"{title} {sz}" + (f", рамка {color}" if color else "")
            sp = [("Размер", sz)] + ([("Цвет рамки", color)] if color else []) + [("Особенности", feat.replace(";", ", "))]
            add(f"ZR-{code}" + (f"-{color.replace(' ', '-')}" if color else ""), "Мебель для ванной", "Зеркала", nm, pr, img,
                f"{title}. Размер {sz}.", sp, f"{pr} ₸")


NAMES = {"EL": "ELITE", "PM": "PRIME", "PF": "PUREFLOW", "SP": "SUPREME", "FL": "FLOW", "FM": "FORMA", "NX": "NEXA", "VR": "VERTEX", "IM": "IMPERIAL", "MJ": "MAJESTIC",
         "AX": "AXIS", "RY": "ROYAL", "VL": "VELORA", "VX": "VORTEX", "BF": "BF", "WV": "WAVE", "MT": "MONTERO", "SG": "SIGNATURE", "CS": "CASCADE", "LM": "LUMIRA",
         "NV": "NOVA", "UR": "URBAN", "MD": "MODO", "PR": "PRESTIGE", "LX": "LUXE", "AQ": "AQUA", "MI": "MIST", "ST": "STEAM", "LO": "LUNARO", "VO": "VETRO"}
TYPES = {"31": "Смеситель для умывальника", "37": "Смеситель для умывальника высокий", "35": "Смеситель для ванны", "36": "Смеситель для ванны с коротким гусаком",
         "32": "Смеситель кухонный", "34": "Смеситель без гусака с гигиеническим душем", "33": "Душевая стойка со смесителем"}


PRICE = re.compile(r"\d+[.,]?\d*\s*\$")
CAPTION = re.compile(r"^[A-Z]{1,4}[-A-Z0-9/ ]*\d{3,}[A-Z]?$")


def same_variant(cap, code):
    cap, code = cap.replace(" ", ""), code.replace(" ", "")
    return cap == code or (cap[:2] == code[:2] and len(cap) == 6 and cap[-4:] == code[-4:].rstrip("L")[-4:] and not code.startswith("SMD"))


def faucets(pdf, rate, mk):
    p = Pdf(pdf, "sm")
    lay = Layout(p)
    rows_ = parse_sm(str(pdf), 30)
    pages = {}
    for r in rows_:
        pages.setdefault(r["page"], []).append(r)
    for page, rs in pages.items():
        pg = lay.pages[page]
        price_rows = {t["top"] for t in pg["txt"] if PRICE.search(t["text"])}
        caps = [t for t in pg["txt"] if CAPTION.match(t["text"]) and not any(abs(t["top"] - y) < 6 for y in price_rows)]
        photos = lay.photos(page)
        for r in rs:
            code = r["code"]
            best, num = None, None
            for im in photos:  # подпись под картинкой: ближайшая снизу в пределах ширины
                below = [c for c in caps if c["top"] >= im["top"] + im["h"] * 0.5 and im["left"] - 80 <= c["left"] <= im["left"] + im["w"] + 20 and same_variant(c["text"], code)]
                if below:
                    d = min(c["top"] - (im["top"] + im["h"]) for c in below)
                    if best is None or d < best:
                        best, num = d, im["num"]
            r["num"] = num
        if any(r["num"] is None for r in rs):  # подписей нет: берём картинки по порядку, если их ровно столько же
            ordered = sorted(photos, key=lambda i: (round(i["top"] / 80), i["left"]))
            if len(ordered) == len(rs):
                for r, im in zip(rs, ordered):
                    r["num"] = r["num"] or im["num"]
            else:
                print(f"  ! смесители, стр. {page}: часть фото не сопоставлена", file=sys.stderr)
        for r in rs:
            code = r["code"]
            flat = re.sub(r"[^A-Z0-9]", "", code.rstrip("L"))
            if code.startswith("SMD"):
                typ, ser = TYPES["31"], "SMD"
            elif code.startswith("EL60"):
                typ, ser = "Смеситель для умывальника (холодная вода)", "ELEMENT"
            else:
                typ, ser = TYPES[flat[-4:-2]], NAMES[flat[:2]]
            extra = " (латунь)" if ser in ("ROYAL", "LUNARO") else ""
            cat = "Душевые стойки" if typ.startswith("Душевая") else "Смесители"
            nm = f"{typ} {ser}{extra}, {r['color']}"
            if code.endswith("L"):
                nm += ", длинный излив"
            add("SM-" + code, "Сантехника", cat, nm, kzt(r["usd"], rate, mk), p.save(r["num"]) if r["num"] else "",
                f"{typ} {ser}, цвет {r['color']}. Комплектация: смеситель, гайка, шланг." if cat == "Смесители" else f"{typ} {ser}, цвет {r['color']}.",
                [("Серия", ser), ("Цвет", r["color"]), ("Артикул", code)], f"{r['usd']} $")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("folder")
    ap.add_argument("--rate", type=float, default=470, help="курс ₸ за 1 $")
    ap.add_argument("--markup", type=float, default=1.0, help="наценка здесь не нужна (1.0): общая наценка на все товары задаётся при сборке сайта, MARKUP в build.py")
    a = ap.parse_args()
    d = Path(a.folder)
    baths(find(d, "ванн"))
    toilets(find(d, "унитаз"), a.rate, a.markup)
    furniture(find(d, "мебел"), a.rate, a.markup)
    mirrors(find(d, "зеркал"))
    faucets(find(d, "смесител"), a.rate, a.markup)
    with open(SHOP / "catalog.csv", "w", newline="", encoding="utf-8-sig") as f:
        w = csv.writer(f)
        w.writerow(H)
        w.writerows(rows)
    print(len(rows), "товаров;", len(list(IMG_DIR.glob("*.jpg"))), "фото")


if __name__ == "__main__":
    main()
