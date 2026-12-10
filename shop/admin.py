"""Админка AquaPrice: загрузка прайса из Excel/CSV, фото, хиты и скидки, пересборка сайта.
Запуск:  ADMIN_PASSWORD=секрет python admin.py   (порт ADMIN_PORT, по умолчанию 8090)
Сайт собирается в OUT_DIR (по умолчанию shop/dist). Вход: любой логин, пароль ADMIN_PASSWORD."""
import base64
import csv
import hmac
import html
import io
import os
import re
import shutil
import subprocess
import sys
import time
import zipfile
import xml.etree.ElementTree as ET
from pathlib import Path

from aiohttp import web

ROOT = Path(__file__).parent
CATALOG, FEATURED, IMAGES = ROOT / "catalog.csv", ROOT / "featured.csv", ROOT / "images"
PASSWORD = os.environ.get("ADMIN_PASSWORD", "")
FIELDS = ["id", "group", "category", "brand", "name", "price", "old_price", "stock", "image", "description", "specs", "source_price"]
# заголовки столбцов в файле (рус/англ) -> поле каталога
ALIASES = {
    "id": "id", "артикул": "id", "код": "id", "sku": "id",
    "group": "group", "группа": "group", "раздел": "group",
    "category": "category", "категория": "category",
    "brand": "brand", "бренд": "brand", "производитель": "brand",
    "name": "name", "название": "name", "наименование": "name",
    "price": "price", "цена": "price", "old_price": "old_price", "старая цена": "old_price",
    "stock": "stock", "остаток": "stock", "наличие": "stock", "количество": "stock",
    "image": "image", "фото": "image", "картинка": "image",
    "description": "description", "описание": "description", "specs": "specs", "характеристики": "specs",
}
e = html.escape


def read_xlsx(data: bytes) -> list[list[str]]:
    """Первый лист .xlsx без внешних библиотек."""
    z = zipfile.ZipFile(io.BytesIO(data))
    ns = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
    shared = []
    if "xl/sharedStrings.xml" in z.namelist():
        for si in ET.fromstring(z.read("xl/sharedStrings.xml")).findall("m:si", ns):
            shared.append("".join(t.text or "" for t in si.iter("{%s}t" % ns["m"])))
    sheet = sorted(n for n in z.namelist() if n.startswith("xl/worksheets/sheet"))[0]
    rows = []
    for r in ET.fromstring(z.read(sheet)).iter("{%s}row" % ns["m"]):
        row = {}
        for c in r.findall("m:c", ns):
            col = re.match(r"[A-Z]+", c.get("r")).group(0)
            idx = 0
            for ch in col:
                idx = idx * 26 + ord(ch) - 64
            v = c.find("m:v", ns)
            t = c.get("t")
            if t == "s" and v is not None:
                val = shared[int(v.text)]
            elif t == "inlineStr":
                val = "".join(x.text or "" for x in c.iter("{%s}t" % ns["m"]))
            else:
                val = v.text if v is not None else ""
                if val and re.fullmatch(r"-?\d+\.0+", val):
                    val = val.split(".")[0]
            row[idx] = (val or "").strip()
        if row:
            rows.append([row.get(i, "") for i in range(1, max(row) + 1)])
    return rows


def read_table(name: str, data: bytes) -> list[dict]:
    if name.lower().endswith(".xlsx"):
        rows = read_xlsx(data)
    else:
        text = data.decode("utf-8-sig", errors="replace")
        rows = list(csv.reader(io.StringIO(text), delimiter=";" if text.split("\n", 1)[0].count(";") > text.split("\n", 1)[0].count(",") else ","))
    if not rows:
        return []
    head = [ALIASES.get(h.strip().lower()) for h in rows[0]]
    if "id" not in head:
        raise ValueError("В первой строке нужен столбец «Артикул» (id).")
    out = []
    for r in rows[1:]:
        d = {h: (r[i].strip() if i < len(r) else "") for i, h in enumerate(head) if h}
        if d.get("id"):
            out.append(d)
    return out


def load_catalog() -> list[dict]:
    with open(CATALOG, encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f))


def save_catalog(rows: list[dict]) -> None:
    if CATALOG.exists():
        shutil.copy(CATALOG, CATALOG.with_name(f"catalog.{time.strftime('%Y%m%d-%H%M%S')}.bak.csv"))
        for old in sorted(ROOT.glob("catalog.*.bak.csv"))[:-10]:
            old.unlink()
    with open(CATALOG, "w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, fieldnames=FIELDS, extrasaction="ignore")
        w.writeheader()
        w.writerows(rows)


def num(v: str) -> str:
    v = re.sub(r"[^\d.,]", "", v or "").replace(",", ".")
    return str(int(float(v))) if v else ""


def merge(rows: list[dict], upload: list[dict]) -> tuple[int, int, list[str]]:
    by_id = {r["id"]: r for r in rows}
    upd = new = 0
    errs = []
    for d in upload:
        for k in ("price", "old_price", "stock"):
            if k in d:
                try:
                    d[k] = num(d[k])
                except ValueError:
                    errs.append(f"{d['id']}: неверное число в «{k}»")
                    d.pop(k)
        if d["id"] in by_id:
            by_id[d["id"]].update({k: v for k, v in d.items() if v != "" or k in ("old_price", "stock")})
            upd += 1
        elif d.get("name") and d.get("group") and d.get("category"):
            r = {k: "" for k in FIELDS}
            r.update(d)
            rows.append(r)
            by_id[d["id"]] = r
            new += 1
        else:
            errs.append(f"{d['id']}: новый товар без названия/группы/категории, пропущен")
    return upd, new, errs


def page(body: str, msg: str = "") -> web.Response:
    n = len(load_catalog()) if CATALOG.exists() else 0
    feat = FEATURED.read_text(encoding="utf-8-sig") if FEATURED.exists() else "id,hit,discount\n"
    return web.Response(content_type="text/html", text=f"""<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1">
<title>Админка AquaPrice</title><style>body{{font:15px system-ui,sans-serif;max-width:860px;margin:24px auto;padding:0 16px;color:#16283c}}
h1{{margin:0 0 4px}}section{{border:1px solid #d8e2ee;border-radius:12px;padding:16px;margin:16px 0}}h2{{margin:0 0 8px;font-size:1.1rem}}
button{{background:#0a6fd6;color:#fff;border:0;border-radius:8px;padding:9px 16px;font:inherit;cursor:pointer}}textarea{{width:100%;height:160px;font:13px monospace}}
.msg{{background:#e8f5ec;border:1px solid #9fd4ae;padding:10px 14px;border-radius:8px;white-space:pre-wrap}}small{{color:#5d7088}}code{{background:#eef3f8;padding:1px 5px;border-radius:4px}}</style>
<h1>Админка AquaPrice</h1><p><small>Товаров в каталоге: <b>{n}</b></small></p>{f'<p class=msg>{e(msg)}</p>' if msg else ''}
<section><h2>1. Загрузить прайс (Excel .xlsx или CSV)</h2>
<form method=post action=upload enctype=multipart/form-data><input type=file name=file accept=".xlsx,.csv" required>
<p><small>Первая строка — заголовки: <code>Артикул, Название, Группа, Категория, Бренд, Цена, Остаток, Фото, Описание</code>. Нужен только «Артикул» и то, что меняете.
Товары находятся по артикулу: цена и остаток обновятся, новые добавятся (для новых обязательны название, группа, категория).
Цена указывается <b>без наценки</b>: сайт добавит её сам. Остаток: число; пусто = не показывать «в наличии».</small></p>
<button>Загрузить</button> <a href="template.csv">скачать шаблон</a></form></section>
<section><h2>2. Фото товаров</h2><form method=post action=photos enctype=multipart/form-data>
<input type=file name=photos accept="image/*" multiple required><p><small>Файлы сохраняются в папку images. В прайсе в столбце «Фото» укажите <code>images/имя-файла.jpg</code>.</small></p><button>Загрузить фото</button></form></section>
<section><h2>3. Хиты продаж и скидки</h2><form method=post action=featured><textarea name=csv>{e(feat)}</textarea>
<p><small>Формат: <code>артикул,hit,discount</code>. hit=1 — «Хит продаж», discount — процент скидки (например 10).</small></p><button>Сохранить</button></form></section>
<section><h2>4. Опубликовать</h2><form method=post action=rebuild><p><small>Пересобирает сайт с новыми данными. Занимает несколько секунд.</small></p><button>Пересобрать сайт</button></form></section>""")


@web.middleware
async def auth(request: web.Request, handler):
    h = request.headers.get("Authorization", "")
    ok = False
    if h.startswith("Basic ") and PASSWORD:
        try:
            ok = hmac.compare_digest(base64.b64decode(h[6:]).decode("utf-8").split(":", 1)[1].encode(), PASSWORD.encode())
        except Exception:
            ok = False
    if not ok:
        return web.Response(status=401, text="Нужен логин и пароль. Обновите страницу и введите пароль администратора.", content_type="text/plain", headers={"WWW-Authenticate": 'Basic realm="AquaPrice admin", charset="UTF-8"'})
    return await handler(request)


async def index(request):
    return page("")


async def upload(request):
    f = await (await request.multipart()).next()
    data = await f.read(decode=False)
    rows = load_catalog()
    try:
        upd, new, errs = merge(rows, read_table(f.filename or "x.csv", bytes(data)))
    except Exception as ex:
        return page("", f"Ошибка: {ex}")
    save_catalog(rows)
    return page("", f"Готово. Обновлено: {upd}, добавлено: {new}." + (("\nПредупреждения:\n" + "\n".join(errs[:20])) if errs else "") + "\nНе забудьте нажать «Пересобрать сайт».")


async def photos(request):
    IMAGES.mkdir(exist_ok=True)
    n = 0
    reader = await request.multipart()
    while (part := await reader.next()) is not None:
        if part.filename and re.search(r"\.(jpe?g|png|webp)$", part.filename, re.I):
            name = re.sub(r"[^\w.\-]", "_", Path(part.filename).name)
            (IMAGES / name).write_bytes(bytes(await part.read(decode=False)))
            n += 1
    return page("", f"Загружено фото: {n}.")


async def featured(request):
    text = (await request.post()).get("csv", "")
    rows = list(csv.reader(io.StringIO(text)))
    if not rows or [c.strip() for c in rows[0][:3]] != ["id", "hit", "discount"]:
        return page("", "Ошибка: первая строка должна быть id,hit,discount")
    FEATURED.write_text(text.strip() + "\n", encoding="utf-8-sig")
    return page("", "Хиты и скидки сохранены. Нажмите «Пересобрать сайт».")


async def rebuild(request):
    r = subprocess.run([sys.executable, str(ROOT / "build.py")], capture_output=True, text=True, cwd=ROOT, timeout=300)
    return page("", ("Сайт пересобран.\n" if r.returncode == 0 else "Ошибка сборки:\n") + (r.stdout + r.stderr)[-1500:])


async def template(request):
    return web.Response(text="﻿Артикул,Название,Группа,Категория,Бренд,Цена,Остаток,Фото,Описание\nUN-001,Унитаз пример,Сантехника,Унитазы,Vetrola,50000,5,images/un-001.jpg,Описание товара\n",
                        content_type="text/csv", headers={"Content-Disposition": 'attachment; filename="aquaprice-template.csv"'})


def make_app() -> web.Application:
    app = web.Application(middlewares=[auth], client_max_size=64 * 1024 * 1024)
    app.add_routes([web.get("/", index), web.post("/upload", upload), web.post("/photos", photos), web.post("/featured", featured),
                    web.post("/rebuild", rebuild), web.get("/template.csv", template)])
    return app


if __name__ == "__main__":
    if not PASSWORD:
        sys.exit("Задайте ADMIN_PASSWORD")
    web.run_app(make_app(), host=os.getenv("ADMIN_HOST", "127.0.0.1"), port=int(os.getenv("ADMIN_PORT", "8090")))
