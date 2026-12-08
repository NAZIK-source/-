"""Импорт прайса на бамбуковые панели (PDF) -> дописывает строки в shop/catalog.csv, фото в shop/images/

python tools/import_bamboo.py <файл.pdf>
Цены в прайсе уже в ₸ (колонка «Almaty цена/шт»). Повторный запуск заменяет ранее добавленные строки (id BAM-*, PRF-*, KLEY-*).
"""
import csv
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from import_vetrola import H, Layout, Pdf, SHOP  # noqa: E402

G_PANEL, G_PARTS = "Бамбуковые панели", "Комплектующие"
out = []
skipped = []


def row(pid, group, cat, name, price, image, desc, specs):
    out.append([pid, group, cat, "", name, price if price else "", "", "", image, desc, ";".join(f"{k}:{v}" for k, v in specs), f"{price} ₸" if price else "нет цены в прайсе"])


def nearest(imgs, y, col=None):
    c = [i for i in imgs if i["h"] > 40 and (col is None or col[0] <= i["left"] <= col[1])]
    return min(c, key=lambda i: abs(i["top"] + i["h"] / 2 - y)) if c else None


def rows_of(pg, key):
    """Строки таблицы: по текстам с ценой (3-5 цифр справа) группируем соседние тексты той же строки."""
    prices = [t for t in pg["txt"] if t["left"] > 600 and re.fullmatch(r"\d{3,6}", t["text"])]
    res = []
    for pr in sorted(prices, key=lambda t: t["top"]):
        same = [t for t in pg["txt"] if abs(t["top"] - pr["top"]) <= 14 and t is not pr]
        res.append(dict(top=pr["top"], price=int(pr["text"]), texts=[t["text"] for t in sorted(same, key=lambda t: t["left"])]))
    return res


def main(pdf):
    p = Pdf(pdf, "bam")
    lay = Layout(p)
    # 1. листы 1220×2900 (страницы 1-9): код, размер, цена
    for page in range(1, 10):
        pg = lay.pages[page]
        imgs = pg["imgs"]
        for t in pg["txt"]:
            if not re.fullmatch(r"26\d\d", t["text"]):
                continue
            code = t["text"]
            tops = [x for x in pg["txt"] if abs(x["top"] - t["top"]) <= 24]
            price = next((x["text"] for x in tops if x["left"] > 600), None)
            if not price or not price.isdigit():
                skipped.append(code)  # в прайсе вместо цены «###» -> товар без цены («Цена по запросу»)
                price = ""
            im = nearest(imgs, t["top"] + 15, (200, 320))
            extra = " (RS-01)" if code == "2601" else ""
            row(f"BAM-{code}", G_PANEL, "Стеновые панели (листы)", f"Бамбуковая стеновая панель {code}{extra}, 1220×2900 мм", int(price) if price else 0, p.save(im["num"]),
                "Стеновая панель 1220×2900 мм." + (" Цена за лист." if price else " Цена по запросу."), [("Размер", "1220×2900 мм"), ("Код", code + extra)])
    # 2. реечные панели (стр. 10-11)
    reiki = [(10, 238, "150×2900", 2100), (10, 380, "168×2900", 2300), (10, 533, "160×2900", 2300), (10, 694, "159×2900", 2300), (10, 847, "158×2900", 2300),
             (10, 1004, "160×2900", 2600), (11, 163, "200×2900", 2800), (11, 344, "140×2900", 2300)]
    for n, (page, y, size, price) in enumerate(reiki, 1):
        im = nearest(lay.pages[page]["imgs"], y + 15, (200, 320))
        row(f"BAM-REYKA-{n:02d}", G_PANEL, "Реечные панели", f"Реечная панель {size} мм", price, p.save(im["num"]), f"Реечная панель {size} мм. Цена за штуку.", [("Размер", size + " мм")])
    brown, white = nearest(lay.pages[11]["imgs"], 530, (200, 320)), nearest(lay.pages[11]["imgs"], 704, (200, 320))
    for n, (size, price, im) in enumerate([("150×2900", 3500, brown), ("320×2900", 6500, brown), ("100×2900", 3000, brown), ("200×2900", 5000, white), ("300×2900", 6500, white)], 9):
        row(f"BAM-REYKA-{n:02d}", G_PANEL, "Реечные панели", f"Реечная панель {size} мм", price, p.save(im["num"]), f"Реечная панель {size} мм. Цена за штуку.", [("Размер", size + " мм")])
    # 3. 3D-панели 600×3000 (стр. 13)
    for code, y, nm in [("2627", 390, "3D 2627"), ("2625", 534, "3D 2625"), ("WOOD", 679, "3D Wood")]:
        im = nearest(lay.pages[13]["imgs"], y + 20, (200, 320))
        row(f"BAM-3D-{code}", G_PANEL, "3D-панели", f"Панель {nm}, 600×3000 мм", 25000, p.save(im["num"]), "Декоративная 3D-панель 600×3000 мм.", [("Размер", "600×3000 мм")])
    # 4. гибкий камень
    for n, (page, y, size, price) in enumerate([(13, 903, "600×1200", 12000), (13, 1047, "600×1200", 5000)], 1):
        im = nearest(lay.pages[page]["imgs"], y + 15, (200, 320))
        row(f"BAM-FLEX-{n}", G_PANEL, "Гибкий камень", f"Гибкий камень {size} мм, вариант {n}", price, p.save(im["num"]), f"Гибкий камень {size} мм.", [("Размер", size + " мм")])
    for n, y in enumerate([138, 282, 426, 570, 711], 3):
        im = nearest(lay.pages[14]["imgs"], y + 15, (240, 320))
        row(f"BAM-FLEX-{n}", G_PANEL, "Гибкий камень", f"Гибкий камень 1200×3000 мм, вариант {n - 2}", 38000, p.save(im["num"]), "Гибкий камень 1200×3000 мм.", [("Размер", "1200×3000 мм")])
    # 5. 3D-панели 600×1200 (правая колонка — чистое фото панели)
    for n, (page, y) in enumerate([(14, 949), (15, 141), (15, 288), (15, 433)], 1):
        im = nearest(lay.pages[page]["imgs"], y + 15, (240, 320))
        row(f"BAM-3D1200-{n}", G_PANEL, "3D-панели", f"3D-панель 600×1200 мм, вариант {n}", 5000, p.save(im["num"]), "Декоративная 3D-панель 600×1200 мм.", [("Размер", "600×1200 мм")])
    # 6. декоративные панели (стр. 15)
    for code, y, size, price in [("557X900", 636, "18×557×900", 5500), ("626X799", 783, "18×626×799", 5500), ("600X600", 917, "9×600×600", 3500)]:
        im = nearest(lay.pages[15]["imgs"], y + 15, (60, 160))
        row(f"BAM-DEK-{code}", G_PANEL, "Декоративные панели", f"Декоративная панель {size} мм", price, p.save(im["num"]), f"Декоративная панель {size} мм.", [("Размер", size + " мм")])
    # 7. профили и клей
    prof = [(11, 905, "2950 мм", 580), (11, 1048, "2950 мм", 580), (12, 137, "2950 мм", 680), (12, 279, "2950 мм", 680), (12, 421, "2950 мм", 880), (12, 565, "2950 мм", 880),
            (12, 709, "1,5 см", 580), (12, 854, "2 см", 680)]
    for n, (page, y, size, price) in enumerate(prof, 1):
        im = nearest(lay.pages[page]["imgs"], y + 15, (200, 320))
        row(f"PRF-{n:02d}", G_PARTS, "Профили для панелей", f"Профиль для панелей, {size}, вариант {n}", price, p.save(im["num"]), f"Профиль для монтажа панелей, {size}.", [("Размер", size)])
    im = nearest(lay.pages[13]["imgs"], 190, (200, 320))
    row("KLEY-01", G_PARTS, "Клей", "Клей для панелей", 650, p.save(im["num"]), "Клей для монтажа панелей.", [])

    cat = SHOP / "catalog.csv"
    with open(cat, encoding="utf-8-sig", newline="") as f:
        old = [r for r in csv.reader(f)][1:]
    old = [r for r in old if not re.match(r"(BAM|PRF|KLEY)-", r[0])]
    with open(cat, "w", encoding="utf-8-sig", newline="") as f:
        w = csv.writer(f)
        w.writerow(H)
        w.writerows(old + out)
    print(len(out), "товаров добавлено; без цены в прайсе (на сайте «Цена по запросу»):", ", ".join(skipped))


if __name__ == "__main__":
    main(sys.argv[1])
