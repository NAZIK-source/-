"""Разбор прайса на смесители (PDF -> список вариантов). Используется import_vetrola.py"""
import re
import subprocess

ROW = re.compile(r"^\s*(?P<code>[A-Z][A-Z0-9\-/ ]*?\d[A-Z0-9/\-]*(?: ?\d+/\d+)?)\s+(?P<price>\d+(?:[.,]\d+)?)\s*\$\s*(?P<color>[а-яёА-ЯЁ]+(?: [а-яё]+)?)?\s*$")
TITLE = re.compile(r"(?i)(?:^|\s)(?:с|м)?еситель|душевая стойка")


def page_text(pdf, p):
    return subprocess.run(["pdftotext", "-layout", "-f", str(p), "-l", str(p), pdf, "-"], capture_output=True, text=True).stdout


def parse(pdf, pages):
    """Возвращает [{page, title, code, usd, color}] в порядке следования на странице."""
    out = []
    for p in range(2, pages + 1):
        title, collecting = "", False
        for raw in page_text(pdf, p).splitlines():
            line = re.sub(r"\s+", " ", raw).strip()
            if not line:
                continue
            m = ROW.match(line)
            if m:
                col = (m.group("color") or "").strip().lower()
                out.append(dict(page=p, title=title.strip(" ,"), code=m.group("code").strip(),
                                usd=float(m.group("price").replace(",", ".")), color=col or "хром"))
                collecting = False
                continue
            if line.lower().startswith("код товара"):
                collecting = False
                continue
            if line.startswith("Комплектация"):
                continue
            if TITLE.search(line):
                title, collecting = line, True
            elif collecting and not re.search(r"\d", line):
                title += " " + line
    return out


if __name__ == "__main__":
    import sys
    rows = parse(sys.argv[1], 30)
    for r in rows:
        print(r)
    print(len(rows))
