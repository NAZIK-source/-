"""Собирает статический сайт из catalog.csv в папку dist/.
Запуск: python build.py   Предпросмотр: python -m http.server -d dist 8000
Настройки через переменные окружения: SITE_URL, LEAD_URL, PHONE, WHATSAPP, SHOP_NAME, CITY
"""
import i18n
import seo_texts
import blog_texts
from urllib.parse import quote
import csv
import html
import json
import os
import re
import shutil
from collections import OrderedDict
from pathlib import Path

ROOT = Path(__file__).parent


def _ver(f):  # версия файла в адресе, чтобы браузер не держал старые стили и скрипты
    import hashlib
    return hashlib.md5((ROOT / 'static' / f).read_bytes()).hexdigest()[:8]


CSS_V, JS_V = _ver('style.css'), _ver('app.js')
DEMO = os.getenv("DEMO") == "1"  # демо: относительные ссылки, маленький набор, всё инлайн
OUT = Path(os.environ["OUT_DIR"]) if os.getenv("OUT_DIR") else ROOT / ("dist-demo" if DEMO else "dist")
SITE_URL = os.getenv("SITE_URL", "https://example.kz").rstrip("/")
LEAD_URL = os.getenv("LEAD_URL", "http://localhost:8080/lead")
PHONE = os.getenv("PHONE", "+7 775 181 05 95")
WHATSAPP = os.getenv("WHATSAPP", "https://wa.me/77751810595")
EMAIL = os.getenv("EMAIL", "info@aquaprice.kz")
SHOP = os.getenv("SHOP_NAME", "AquaPrice")
CITY = os.getenv("CITY", "Алматы")
CUR = "₸"
MARKUP = float(os.getenv("MARKUP", "1.3"))  # общая наценка на все цены из catalog.csv (1.3 = +30%)


def with_markup(v):
    v = float(v) * MARKUP
    return int(v + 0.5) if v < 100 else int(v / 10 + 0.5) * 10

ICONS = {"Сантехника": "🚽", "Мебель для ванной": "🪞", "Террасные доски": "🪵", "Бамбуковые панели": "🎋", "Фасадные панели": "🏠", "Комплектующие": "🔩"}
CAT_ICONS = {"Тумбы с раковиной": "🗄️", "Зеркала": "🪞", "Раковины": "🚿", "Душевые поддоны": "🚿", "Душевые кабины": "🚿", "Душевые стойки": "🚿", "Унитазы": "🚽", "Ванны": "🛁", "Смесители для кухни": "🚰", "Смесители для ванны": "🚰", "Смесители для умывальника": "🚰", "Раковины и умывальники": "🚿", "Душевые": "🚿"}
GROUP_ORDER = list(ICONS)
RU = dict(zip("абвгдеёжзийклмнопрстуфхцчшщъыьэюя", "a b v g d e e zh z i y k l m n o p r s t u f h ts ch sh sch @ y @ e yu ya".split()))
e = html.escape


def slugify(s):
    s = "".join(RU.get(c, c) for c in s.lower()).replace("@", "")
    return re.sub(r"[^a-z0-9]+", "-", s).strip("-")[:80] or "x"


def money(v):
    return f"{int(v):,}".replace(",", " ") + f" {CUR}"


def ask_url(p):
    sep = "&" if "?" in WHATSAPP else "?"
    return f"{WHATSAPP}{sep}text={e('Здравствуйте! Интересует цена: ' + p['name'] + ' (арт. ' + p['id'] + ')')}"


def featured():
    """featured.csv: id, hit (1 = хит продаж), discount (скидка в %). Не затирается при импорте прайсов."""
    out = {}
    fp = ROOT / "featured.csv"
    if fp.exists():
        with open(fp, encoding="utf-8-sig", newline="") as f:
            for r in csv.DictReader(f):
                out[r["id"].strip()] = (r.get("hit", "").strip() in ("1", "да", "yes"), int(float(r.get("discount") or 0)))
    return out


def photos():
    """photos.csv: id,image -- свои фото товаров; переживает повторный импорт прайсов."""
    p = ROOT / "photos.csv"
    if not p.exists():
        return {}
    with open(p, encoding="utf-8-sig", newline="") as f:
        return {r["id"]: r["image"] for r in csv.DictReader(f) if r.get("id") and r.get("image")}


def overrides():
    """overrides.csv: id,price,stock,name,image,hidden -- правки из админки; переживают повторный импорт прайсов."""
    p = ROOT / "overrides.csv"
    if not p.exists():
        return {}
    with open(p, encoding="utf-8-sig", newline="") as f:
        return {r["id"]: r for r in csv.DictReader(f) if r.get("id")}


def load():
    items, seen, feat = [], set(), featured()
    PHOTOS, OV = photos(), overrides()
    def rows():
        for name in ("catalog.csv", "extra.csv"):  # extra.csv: добавленные вручную товары, переживают импорт прайсов
            p = ROOT / name
            if p.exists():
                with open(p, encoding="utf-8-sig", newline="") as f:
                    yield from csv.DictReader(f)

    if True:
        for row in rows():
            if not row.get("name"):
                continue
            row = {k: (v or "").strip() for k, v in row.items()}
            ov = OV.get(row["id"], {})
            if (ov.get("hidden") or "").strip() == "1":
                continue
            for k in ("price", "stock", "name", "group", "category", "brand", "description", "specs"):
                if (ov.get(k) or "").strip() != "":
                    row[k] = "" if ov[k].strip() == "-" and k in ("brand", "description", "specs") else ov[k].strip()
            slug = row["id"] if DEMO else f"{slugify(row['name'])}-{row['id']}"
            if slug in seen:
                continue
            seen.add(slug)
            row.update(
                slug=slug,
                url=f"/product/{slug}/",
                price=with_markup(row["price"]) if row.get("price") else 0,
                old=with_markup(row["old_price"]) if row.get("old_price") else 0,
                stock=int(row["stock"]) if row.get("stock") else None,
                specs=[tuple(x.split(":", 1)) for x in row.get("specs", "").split(";") if ":" in x],
            )
            if row["id"] in PHOTOS:
                row["image"] = PHOTOS[row["id"]]
                row["description"] = re.sub(r"\s*Фото ориентировочно\.?", "", row.get("description", ""))
            if row["category"] == "Смесители":  # делим по назначению
                nl = row["name"].lower()
                row["category"] = "Смесители для кухни" if ("кухн" in nl or "кухон" in nl) else "Смесители для ванны" if "для ванны" in nl else "Смесители для умывальника"
            if row["category"] == "Вагонка":  # вагонка — это фасадные панели
                row["group"] = "Фасадные панели"
            if (ov.get("image") or "").strip():
                row["image"] = ov["image"].strip()
            hit, disc = feat.get(row["id"], (False, 0))
            row["hit"], row["disc"] = hit, disc
            if disc and row["price"] and not row["old"]:  # скидка: зачёркиваем цену с наценкой, показываем сниженную
                row["old"] = row["price"]
                row["price"] = int(row["price"] * (100 - disc) / 100 / 10 + 0.5) * 10
            items.append(row)
    return items


SIZE_RE = re.compile(r"\s*(\d+(?:[.,]\d+)?\s*[×xх*]\s*\d+(?:[.,]\d+)?(?:\s*[×xх*]\s*\d+(?:[.,]\d+)?)?)\s*(?:см|мм|cm|mm)?")


COLORS = ("матовое золото", "золотистый", "хром", "черный", "графит")


def group_variants(items):
    """Объединяем товары-варианты: ванны/зеркала — по размеру, смесители — по цвету.
    p["vars"] — все варианты, p["rep"] — показывать в каталоге, p["vlabel"] — подпись варианта."""
    g = {}
    for p in items:
        p["vars"], p["rep"], p["vlabel"], p["vkind"], p["base"] = [p], True, "", "", p["name"]
        name, m = p["name"], None
        if p["category"] in ("Ванны", "Душевые поддоны"):
            name = re.sub(r"\b([A-Z]+\d+)[-\d/]*", r"\1", name)
        m = SIZE_RE.search(name)
        if m:
            lab = re.sub(r"\s+", " ", m.group(0).strip()).replace("x", "×").replace("х", "×").replace("*", "×")
            p["vlabel"], p["vkind"] = lab if re.search(r"см|мм", lab) else lab + " см", "Размер"
            p["base"] = SIZE_RE.sub("", name, count=1).replace(" ,", ",").strip()
        elif p["category"] in ("Тумбы с раковиной", "Раковины") and re.search(r",\s*\d+\s*см", name):
            mm = re.search(r",\s*(\d+)\s*см", name)
            p["vlabel"], p["vkind"] = mm.group(1) + " см", "Размер"
            p["base"] = (name[:mm.start()] + name[mm.end():]).strip()
            p["vsort"] = int(mm.group(1))
        elif p["category"] in MIXERS + ("Душевые стойки",):
            for c in COLORS:
                mm = re.search(r",\s*" + c + r"(?:,\s*длинный излив)?", name)
                if mm:
                    p["vlabel"], p["vkind"] = mm.group(0).lstrip(", ").capitalize(), "Цвет"
                    if re.search(r"-\d\d$", p["id"]):
                        p["mcode"] = p["id"][:-3]
                    p["base"] = (name[:mm.start()] + name[mm.end():]).strip()
                    break
        if p["vkind"]:
            g.setdefault((p["category"], p["brand"], p["base"], p["vkind"], p.get("mcode", "")), []).append(p)
    for v in g.values():
        if len(v) > 1:
            if v[0]["vkind"] == "Размер":
                v.sort(key=lambda p: [p["vsort"]] if "vsort" in p else None) if all("vsort" in p for p in v) else v.sort(key=lambda p: [float(x.replace(",", ".")) for x in re.findall(r"\d+(?:[.,]\d+)?", p["vlabel"])])
            for p in v:
                p["vars"] = v
                p["rep"] = p is v[0]


def head(title, desc, path, extra=""):
    return f"""<!doctype html><html lang="ru"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>{e(title)}</title><meta name="description" content="{e(desc)}">
{'<meta name="robots" content="noindex">' if DEMO else ""}<link rel="canonical" href="{SITE_URL}{path}"><link rel="icon" href="/favicon.ico" sizes="48x48"><link rel="icon" href="/static/favicon.svg" type="image/svg+xml"><link rel="icon" href="/static/favicon-192.png" type="image/png" sizes="192x192"><link rel="apple-touch-icon" href="/static/apple-touch-icon.png"><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Montserrat:wght@500;800&display=swap"><link rel="stylesheet" href="/static/style.css?v={CSS_V}">{extra}</head><body>"""


NAVTREE = {}


def header(groups):
    dr = ""
    for g in groups:
        gs = slugify(g)
        subs = "".join(f'<a href="/catalog/{gs}/{slugify(c)}/">{e(c)} <small>{n}</small></a>' for c, n in NAVTREE.get(g, []))
        dr += f'<details><summary>{e(g)}</summary><a class="all" href="/catalog/{gs}/">Все товары раздела</a>{subs}</details>'
    pages = "".join(f'<a href="/{sl}/">{e(t)}</a>' for sl, t, _ in i18n.PAGES if sl in ("delivery", "oplata", "warranty", "about", "contacts"))
    drawer = (f'<div class="navov" id="navov"></div><aside class="navdr" id="navdr" aria-label="Разделы каталога"><div class="ndh"><b>Все разделы</b><button class="ndx" id="navx" type="button" aria-label="Закрыть меню">✕</button></div>'
              f'<div class="ndp"><a class="pill s" href="/sale/">Акции</a><a class="pill o" href="/optom/">Оптовикам</a></div>{dr}'
              f'<div class="ndl"><a href="/komplekty/">Готовые комплекты</a><a href="/calculator/">Калькуляторы</a><a href="/blog/">Полезные советы</a>{pages}</div></aside>')
    fx = '<span class="fx-rates" data-mode="corner"></span><script src="https://rates.aquaprice.kz/widget.js"></script>'
    return f"""<div class="bg"><img src="/images/bg-bathroom.jpg" alt=""></div><header class="top"><div class="wrap bar">
<button class="menubtn" id="menubtn" type="button" aria-expanded="false" aria-controls="navdr">☰ <span>Меню</span></button><a class="logo" href="/" aria-label="{e(SHOP)}"><svg class="lg" width="214" height="40" viewBox="0 0 250 48" role="img" aria-label="AquaPrice"><g transform="translate(0,4) scale(.9)"><path d="M20 3C20 3 7 17 7 26a13 13 0 0 0 26 0C33 17 20 3 20 3Z" fill="none" stroke="#c9a24b" stroke-width="2.6"/><path d="M13 27a7 7 0 0 0 7 7" stroke="#c9a24b" stroke-width="2.2" fill="none" stroke-linecap="round"/></g><text x="42" y="31" font-family="Montserrat,Manrope,Inter,sans-serif" font-size="21" font-weight="500" fill="currentColor" letter-spacing="4.5">AQUA<tspan fill="#c9a24b" font-weight="800">PRICE</tspan></text></svg><small>{e(CITY)}</small></a>
<div class="search"><input id="q" type="search" placeholder="Поиск: унитаз, смеситель, доска…" autocomplete="off"><div id="sres"></div></div>
<a class="pill s" href="/sale/">Акции</a><a class="pill o" href="/optom/">Оптовикам</a><div class="contact"><a class="tel" href="tel:{re.sub(r'[^+0-9]', '', PHONE)}">{e(PHONE)}</a><a class="mail" href="mailto:{e(EMAIL)}">{e(EMAIL)}</a></div>
<a class="hl" href="/favorites/" title="Избранное">♡<b id="fc">0</b></a><a class="hl" href="/compare/" title="Сравнение">⇄<b id="pc">0</b></a><button class="lang" id="lang" type="button" title="Тіл / Язык">ҚАЗ</button>
<a class="cartlink" href="/cart/">Корзина <b id="cc">0</b></a></div>
</header>{drawer}{fx}<main class="wrap">"""


def rq_form(kind, title, lead, ph, btn):
    return (f'<section class="rqbox"><h2>{e(title)}</h2><p class="mut">{e(lead)}</p><form class="rq" data-kind="{e(kind)}">'
            f'<input name="name" placeholder="Ваше имя" required><input name="phone" type="tel" placeholder="Телефон" required>'
            f'<textarea name="comment" placeholder="{e(ph)}"></textarea><input name="site" class="hp" tabindex="-1" autocomplete="off">'
            f'<div class="rqb"><button class="btn" type="submit">{e(btn)}</button><a class="btn alt" target="_blank" rel="noopener" href="{e(WHATSAPP)}">Прислать фото в WhatsApp</a></div><p class="rqmsg"></p></form></section>')


FIND = ("Не нашли нужный товар?", "Пришлите артикул, название или фото, мы найдём этот товар или подберём аналог.", "Артикул, название или что вы ищете", "Отправить запрос")


def footer():
    return f"""</main><section class="shopmap wrap"><div class="smi"><h2>Склад и шоурум</h2><p>г. Алматы, Рыскулова 93/1</p><p>Пн–Пт 9:00–17:00<br><a href="tel:{re.sub(r'[^+0-9]', '', PHONE)}">{e(PHONE)}</a><br><a href="mailto:{e(EMAIL)}">{e(EMAIL)}</a></p><a class="btn" href="https://2gis.kz/almaty/geo/?m=76.894932,43.278192/17" target="_blank" rel="noopener">Открыть в 2ГИС</a> <a class="btn alt" href="https://2gis.kz/almaty/routeSearch/rsType/car/to/76.894932,43.278192" target="_blank" rel="noopener">Построить маршрут</a></div><iframe title="Карта: Алматы, Рыскулова 93/1" loading="lazy" src="https://www.openstreetmap.org/export/embed.html?bbox=76.8905%2C43.2760%2C76.8995%2C43.2805&amp;layer=mapnik&amp;marker=43.278192%2C76.894932"></iframe></section><footer><div class="wrap"><div><b>{e(SHOP)}</b><br>{e(CITY)}, Рыскулова 93/1<br>Пн–Пт 9:00–17:00</div>
<div><a href="tel:{re.sub(r'[^+0-9]', '', PHONE)}">{e(PHONE)}</a><br><a href="mailto:{e(EMAIL)}">{e(EMAIL)}</a><br><a href="{e(WHATSAPP)}">WhatsApp</a></div>
<div><div id="fx-rates"></div><script src="https://rates.aquaprice.kz/widget.js"></script></div>
<div class="flinks">{"".join(f'<a href="/{sl}/">{e(t)}</a>' for sl, t, _ in i18n.PAGES)}<a href="/komplekty/">Готовые комплекты</a><a href="/calculator/">Калькуляторы</a><a href="/blog/">Полезные советы</a></div>
</div></footer>
<nav class="mbar"><a href="/">🏠<span>Главная</span></a><a href="/#cats">🗂<span>Каталог</span></a><a href="/cart/">🛒<span>Корзина <b class="cc2">0</b></span></a><a href="{e(WHATSAPP)}" target="_blank" rel="noopener">💬<span>WhatsApp</span></a></nav>
<a class="wafab" href="{e(WHATSAPP)}" aria-label="Написать в WhatsApp" target="_blank" rel="noopener"><svg viewBox="0 0 32 32" width="30" height="30" fill="#fff"><path d="M16 3C9 3 3.3 8.6 3.3 15.5c0 2.4.7 4.7 1.9 6.6L3 29l7.1-1.9c1.9 1 4 1.6 6.2 1.6h0c7 0 12.7-5.600 12.7-12.500S23 3 16 3zm0 22.800c-1.900 0-3.800-.5-5.400-1.500l-.4-.2-4.200 1.100 1.100-4.100-.3-.4c-1.100-1.700-1.700-3.700-1.700-5.700C5.100 9.600 10 4.900 16 4.900s10.900 4.700 10.900 10.600S22 25.800 16 25.800zm6-7.900c-.3-.2-1.900-.9-2.200-1-.3-.1-.5-.2-.7.200-.2.300-.8 1-1 1.200-.2.200-.4.200-.7.100-.3-.2-1.400-.5-2.600-1.600-1-.9-1.600-1.900-1.800-2.200-.2-.3 0-.5.100-.7l.5-.5c.1-.2.2-.3.300-.5.1-.2 0-.4 0-.5-.1-.2-.7-1.700-1-2.300-.3-.6-.5-.5-.7-.5h-.6c-.2 0-.5.100-.8.400-.3.300-1.100 1.100-1.100 2.600s1.100 3 1.300 3.200c.2.200 2.200 3.300 5.300 4.600.7.300 1.300.5 1.800.7.700.2 1.400.2 2 .1.600-.1 1.900-.8 2.200-1.500.3-.7.300-1.400.2-1.500-.1-.2-.3-.2-.6-.4z"/></svg></a>
<script>window.SHOP={{leadUrl:{json.dumps(LEAD_URL)},cur:"{CUR}",wa:{json.dumps(WHATSAPP)}}}</script><script src="/static/app.js?v={JS_V}"></script></body></html>"""


def badges(p):
    out = ""
    if p.get("hit"):
        out += '<i class="bd hit">Хит</i>'
    if p.get("disc") and p["old"]:
        out += f'<i class="bd sale">−{p["disc"]}%</i>'
    return f'<span class="bds">{out}</span>' if out else ""


def facet(p, key):
    return sorted({v.strip() for q in p["vars"] for k, v in q["specs"] if k == key and v.strip()})


def card(p):
    multi = len(p["vars"]) > 1
    nm = p["base"] if multi else p["name"]
    if multi:
        pr = [x["price"] for x in p["vars"] if x["price"]]
        p = dict(p, price=min(pr) if pr else 0, old=0 if len(pr) > 0 else 0)
    img = f'<img loading="lazy" src="/{e(p["image"])}" alt="{e(nm)}">' if p["image"] else f'<span class="ph">{CAT_ICONS.get(p["category"]) or ICONS.get(p["group"], "📦")}</span>'
    old = f'<s>{money(p["old"])}</s>' if p["old"] > p["price"] else ""
    st = "" if p["stock"] is None else '<i class="ok">В наличии</i>' if p["stock"] else '<i class="no">Под заказ</i>'
    return (f'<article class="card" data-b="{e(p["brand"])}" data-p="{p["price"]}" data-s="{p["stock"] if p["stock"] is not None else ""}" data-c="{e(p["category"])}" '
            f'data-col="{e("|".join(facet(p, "Цвет")))}" data-sz="{e("|".join(facet(p, "Размер")))}" data-mt="{e("|".join(facet(p, "Материал")))}" data-n="{e(p["name"].lower())}"><a class="im" href="{p["url"]}">{img}{badges(p)}</a><span class="acts"><button class="fv" data-fav="{p["id"]}" title="В избранное" aria-label="В избранное">♡</button><button class="cp" data-cmp="{p["id"]}" title="Сравнить" aria-label="Сравнить">⇄</button></span>'
            f'<a class="nm" href="{p["url"]}">{e(nm)}</a><div class="br">{e(p["brand"])} {st}</div>'
            + (f'<div class="pr"><b>{"от " if multi else ""}{money(p["price"])}</b>{old}</div>' + (f'<a class="add" href="{p["url"]}">Выбрать {"цвет" if p["vkind"] == "Цвет" else "размер"}</a></article>' if multi else f'<button class="add" data-add="{p["id"]}">В корзину</button></article>') if p["price"]
             else f'<div class="pr"><b class="ask">Цена по запросу</b></div><a class="add" href="{ask_url(p)}">Запросить цену</a></article>'))


def crumbs(parts):
    out = ['<a href="/">Главная</a>']
    for name, url in parts:
        out.append(f'<a href="{url}">{e(name)}</a>' if url else f"<span>{e(name)}</span>")
    return '<nav class="crumbs">' + " › ".join(out) + "</nav>"


def seo_block(st):
    if not st:
        return ""
    return '<div class="seotext"><h2>' + e(st[1]) + '</h2>' + "".join(f"<p>{e(x)}</p>" for x in st[2]) + '</div>'


def listing_page(title, h1, desc, path, groups, items, side_cats, parts):
    st = seo_texts.T.get(path)
    if st:
        desc = st[0]
    brands = sorted({p["brand"] for p in items if p["brand"]})
    side = "".join(f'<a href="{u}"{" class=on" if on else ""}>{e(n)} <small>{c}</small></a>' for n, u, c, on in side_cats)
    bl = "".join(f'<label><input type="checkbox" name="b" value="{e(b)}"> {e(b)}</label>' for b in brands)
    pmax = max((p["price"] for p in items), default=0)
    fac = ""
    for key, nm_, lab in (("col", "Цвет", "Цвет"), ("sz", "Размер", "Размер"), ("mt", "Материал", "Материал")):
        cnt = {}
        for p in items:
            for v in facet(p, nm_):
                cnt[v] = cnt.get(v, 0) + 1
        if 2 <= len(cnt) <= 40:
            opts = "".join(f'<label><input type="checkbox" name="{key}" value="{e(v)}"> {e(v)} <small>{n}</small></label>' for v, n in sorted(cnt.items(), key=lambda x: (-x[1], x[0])))
            fac += f'<details open><summary>{lab}</summary><div class="brands">{opts}</div></details>'
    prs = [q["price"] for p in items for q in p["vars"] if q["price"]]
    if st and prs:
        st = (st[0], st[1], list(st[2]) + [f"Цены в разделе: от {money(min(prs))} до {money(max(prs))}, всего {sum(len(p["vars"]) for p in items)} позиций."])
    return (head(title, desc, path) + header(groups) + crumbs(parts) + f"""<h1>{e(h1)}</h1>
<div class="layout"><aside class="filters"><div class="side">{side}</div>
<details open><summary>Цена, {CUR}</summary><div class="rng"><input id="pmin" type="number" min="0" placeholder="от"><input id="pmax" type="number" min="0" placeholder="до {pmax}"></div></details>
{f'<details open><summary>Бренд</summary><div class="brands">{bl}</div></details>' if brands else ""}{fac}
{'<label class="chk"><input id="instock" type="checkbox"> Только в наличии</label>' if any(p["stock"] is not None for p in items) else '<input id="instock" type="checkbox" hidden>'}<button id="reset" class="ghost">Сбросить</button></aside>
<section><div class="tools"><span id="cnt">{len(items)} товаров</span>
<select id="sort"><option value="">По умолчанию</option><option value="pa">Сначала дешевле</option><option value="pd">Сначала дороже</option><option value="na">По названию</option></select></div>
{"" if items else f'<div class="empty"><p>Раздел наполняется — ассортимент и цены скоро появятся.</p><a class="btn" href="{e(WHATSAPP)}?text={e(h1)}">Узнать в WhatsApp</a></div>'}<div id="list" class="grid">{"".join(card(p) for p in items)}</div><button id="more" class="more">Показать ещё</button>{seo_block(st)}{rq_form("Не нашли товар", *FIND)}</section></div>""" + footer())


MIXERS = ("Смесители для кухни", "Смесители для ванны", "Смесители для умывальника")
CROSS = {"Ванны": [*MIXERS, "Душевые стойки"], "Душевые поддоны": ["Душевые стойки", *MIXERS], "Унитазы": ["Раковины", "Ванны"],
         "Раковины": [*MIXERS, "Тумбы с раковиной"], "Тумбы с раковиной": ["Зеркала", *MIXERS, "Раковины"], "Зеркала": ["Тумбы с раковиной", *MIXERS],
         "Смесители": ["Раковины", "Тумбы с раковиной", "Ванны"], "Душевые стойки": ["Душевые поддоны", "Ванны"],
         "Террасная доска": ["Лаги, балясины, рейки", "Крепёж и аксессуары"], "Вагонка": ["Крепёж и аксессуары", "Клей"],
         "Лаги, балясины, рейки": ["Террасная доска", "Крепёж и аксессуары"], "Заборная доска": ["Лаги, балясины, рейки", "Крепёж и аксессуары"],
         "Стеновые панели (листы)": ["Профили для панелей", "Клей", "Уголки и перила"], "Реечные панели": ["Профили для панелей", "Клей"],
         "3D-панели": ["Клей", "Профили для панелей"], "Гибкий камень": ["Клей"], "Декоративные панели": ["Клей", "Профили для панелей"]}


def cross_sell(p, items):
    """До 4 сопутствующих товаров из связанных категорий (по кругу), того же бренда в приоритете."""
    pools = []
    cats = CROSS.get(p["category"], [])
    if p["category"] in MIXERS:
        n = p["name"].lower()
        cats = ["Ванны", "Душевые стойки", "Душевые поддоны"] if "для ванны" in n else ["Раковины", "Тумбы с раковиной", "Зеркала"] if "умывальник" in n else ["Раковины"] if "кухонн" in n else ["Душевые стойки", "Ванны"]
    for c in cats:
        pool = [x for x in items if x["category"] == c and x["rep"]]
        pool.sort(key=lambda x: (x["brand"] != p["brand"], x["id"]))
        if pool:
            pools.append(pool)
    out, i = [], 0
    while len(out) < 4 and any(pools):
        pl = pools[i % len(pools)]
        if pl:
            out.append(pl.pop(0))
        i += 1
    return out


def sizes_block(p):
    if len(p["vars"]) < 2:
        return ""
    rows = "".join(f'<a class="sz{" on" if x is p else ""}" href="{x["url"]}" data-id="{e(x["id"])}" data-name="{e(x["name"])}" data-price="{x["price"]}" data-old="{x["old"] if x["old"] > x["price"] else 0}" data-label="{e(x["vlabel"])}" data-img="{e(x["image"])}" data-desc="{e(x["description"])}"><b>{e(x["vlabel"])}</b><span>{money(x["price"]) if x["price"] else "по запросу"}</span></a>' for x in p["vars"])
    return f'<h2>{"Цвета" if p["vkind"] == "Цвет" else "Размеры"}</h2><div class="szs" data-kind="{e(p["vkind"])}">{rows}</div>'


def product_page(p, groups, rel, cross=()):
    gs = slugify(p["group"])
    cs = f"{gs}/{slugify(p['category'])}"
    img = f'<img src="/{e(p["image"])}" alt="{e(p["name"])}">' if p["image"] else f'<span class="ph big">{CAT_ICONS.get(p["category"]) or ICONS.get(p["group"], "📦")}</span>'
    old = f'<s>{money(p["old"])}</s>' if p["old"] > p["price"] else ""
    specs = "".join(f"<tr><th>{e(k)}</th><td>{e(v)}</td></tr>" for k, v in p["specs"])
    if p["brand"]:
        specs = f"<tr><th>Бренд</th><td>{e(p['brand'])}</td></tr>" + specs
    ld = {"@context": "https://schema.org", "@type": "Product", "name": p["name"], "description": p["description"] or p["name"], "sku": p["id"],
          "category": f'{p["group"]} > {p["category"]}'}
    ld["brand"] = {"@type": "Brand", "name": p["brand"] or "AquaPrice"}
    if p["price"]:
        ld["offers"] = {"@type": "Offer", "priceCurrency": "KZT", "price": p["price"], "url": SITE_URL + p["url"],
                        "itemCondition": "https://schema.org/NewCondition",
                        "availability": "https://schema.org/InStock" if p["stock"] or p["stock"] is None else "https://schema.org/PreOrder",
                        "seller": {"@type": "Organization", "name": "AquaPrice"},
                        "shippingDetails": {"@type": "OfferShippingDetails",
                            "shippingDestination": {"@type": "DefinedRegion", "addressCountry": "KZ"},
                            "deliveryTime": {"@type": "ShippingDeliveryTime",
                                "handlingTime": {"@type": "QuantitativeValue", "minValue": 0, "maxValue": 2, "unitCode": "DAY"},
                                "transitTime": {"@type": "QuantitativeValue", "minValue": 1, "maxValue": 7, "unitCode": "DAY"}}},
                        "hasMerchantReturnPolicy": {"@type": "MerchantReturnPolicy", "applicableCountry": "KZ",
                            "returnPolicyCategory": "https://schema.org/MerchantReturnFiniteReturnWindow",
                            "merchantReturnDays": 14, "returnMethod": "https://schema.org/ReturnInStore",
                            "returnFees": "https://schema.org/ReturnFeesCustomerResponsibility"}}
    if p["image"]:
        ld["image"] = f"{SITE_URL}/{p['image']}"
    ld_bc = {"@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [
        {"@type": "ListItem", "position": i + 1, "name": n, "item": SITE_URL + u} for i, (n, u) in enumerate(
            [("Главная", "/"), (p["group"], f"/catalog/{gs}/"), (p["category"], f"/catalog/{cs}/"), (p["name"], p["url"])])]}
    desc = f'{p["name"]} — {money(p["price"]) if p["price"] else "цена по запросу"}. {p["description"]}'[:160]
    return (head(f'{p["name"]} — купить в {CITY} | {SHOP}', desc, p["url"], f'<script type="application/ld+json">{json.dumps(ld, ensure_ascii=False)}</script><script type="application/ld+json">{json.dumps(ld_bc, ensure_ascii=False)}</script>')
            + header(groups) + crumbs([(p["group"], f"/catalog/{gs}/"), (p["category"], f"/catalog/{cs}/"), (p["name"], None)])
            + f"""<div class="pdp" data-pid="{e(p["id"])}"><div class="pimg">{img}{badges(p)}</div><div><h1>{e(p["name"])}</h1>
<p class="sku">Артикул: {e(p["id"])}</p><div class="price">{f'<b>{money(p["price"])}</b>{old}' if p["price"] else '<b class="ask">Цена по запросу</b>'}</div>
<p>{"" if p["stock"] is None else '<i class="ok">В наличии</i>' if p["stock"] else '<i class="no">Под заказ — уточняйте срок</i>'}</p>
{f'<div class="buy"><input id="qty" type="number" min="1" value="1"><button class="add big" data-add="{p["id"]}" data-qty="#qty">В корзину</button></div>' if p["price"] else f'<div class="buy"><a class="add big" href="{ask_url(p)}">Запросить цену в WhatsApp</a></div>'}
<div class="pacts"><button class="ghost" data-fav="{p["id"]}" type="button">♡ В избранное</button><button class="ghost" data-cmp="{p["id"]}" type="button">⇄ Сравнить</button>{f'<button class="btn alt oc1" id="oc" data-oc type="button" data-name="{e(p["name"])}" data-price="{p["price"]}">Купить в 1 клик</button>' if p["price"] else ""}</div>
<a class="wa" href="{e(WHATSAPP)}?text={e(p['name'])}">Спросить в WhatsApp</a>
{sizes_block(p)}<h2>Описание</h2><p id="pdesc">{e(p["description"])}</p><h2>Характеристики</h2><table class="specs">{specs}</table></div></div>
{f'<h2>С этим покупают</h2><div class="grid">{"".join(card(x) for x in cross)}</div>' if cross else ""}
<h2>Похожие товары</h2><div class="grid">{"".join(card(x) for x in rel)}</div><div id="rv"></div>""" + footer())


def build_kits(items):
    """Готовые комплекты для ванной: тумба с раковиной + зеркало + смеситель + унитаз, три ценовых уровня."""
    cats = (("Тумбы с раковиной", "Тумба с раковиной"), ("Зеркала", "Зеркало"), ("Смесители для умывальника", "Смеситель"), ("Унитазы", "Унитаз"))
    pools = [(label, sorted([p for p in items if p["category"] == c and p["rep"] and p["image"] and p["price"]], key=lambda p: p["price"])) for c, label in cats]
    if any(len(pl) < 3 for _, pl in pools):
        return []
    out = []
    for name, q, tag in (("Эконом", .15, "Бюджетный вариант"), ("Стандарт", .5, "Оптимальное сочетание"), ("Премиум", .85, "Максимум комфорта")):
        its = [(label, pl[int((len(pl) - 1) * q)]) for label, pl in pools]
        out.append({"name": name, "tag": tag, "items": its, "total": sum(p["price"] for _, p in its)})
    return out


def kit_card(k):
    rows = "".join(f'<a class="ki" href="{p["url"]}"><img loading="lazy" src="/{e(p["image"])}" alt="{e(p["name"])}"><span><small>{e(label)}</small>{e(p["name"])}</span><b>{money(p["price"])}</b></a>' for label, p in k["items"])
    ids = ",".join(p["id"] for _, p in k["items"])
    txt = f"Здравствуйте! Интересует комплект для ванной «{k['name']}»: " + "; ".join(f"{p['name']} (арт. {p['id']})" for _, p in k["items"]) + f". Итого {money(k['total'])}."
    sep = "&" if "?" in WHATSAPP else "?"
    return (f'<article class="kit"><div class="kh"><h3>Комплект «{e(k["name"])}»</h3><small>{e(k["tag"])}</small></div>{rows}'
            f'<div class="kt"><span>Итого</span><b>{money(k["total"])}</b></div>'
            f'<div class="ka"><button class="btn" type="button" data-addset="{e(ids)}">В корзину весь комплект</button>'
            f'<a class="btn alt" target="_blank" rel="noopener" href="{e(WHATSAPP)}{sep}text={quote(txt)}">Узнать в WhatsApp</a></div></article>')


def article_page(a):
    secs = "".join(f"<h2>{e(h)}</h2>" + "".join(f"<p>{e(x)}</p>" for x in ps) for h, ps in a["sections"])
    links = "".join(f'<li><a href="{u}">{e(t)}</a></li>' for t, u in a["links"])
    return f"<article class=\"page\"><h1>{e(a['title'])}</h1><p class=\"mut\">{a['date']}</p><p>{e(a['intro'])}</p>{secs}<h2>Полезные ссылки</h2><ul>{links}</ul></article>"


def calc_form(kind):
    if kind == "terrace":
        return """<div class="calc" id="calc-terrace"><div class="cf"><label>Длина террасы, м<input id="ct-a" type="number" min="0.5" step="0.1" value="5"></label><label>Ширина террасы, м<input id="ct-b" type="number" min="0.5" step="0.1" value="4"></label></div>
<label>Террасная доска<select id="ct-board"></select></label><label>Цвет<select id="ct-color"></select></label><label>Лага<select id="ct-lag"></select></label>
<div class="cf"><label>Шаг лаг<select id="ct-step"><option value="0.3">30 см</option><option value="0.4" selected>40 см</option><option value="0.5">50 см</option></select></label><label>Запас материала<select id="ct-res"><option value="0.05">5%</option><option value="0.1" selected>10%</option><option value="0.15">15%</option></select></label></div>
<div id="ct-out" class="cout"></div></div>"""
    return """<div class="calc" id="calc-panels"><div class="cf"><label>Ширина стены, м<input id="cp-a" type="number" min="0.5" step="0.1" value="4"></label><label>Высота стены, м<input id="cp-b" type="number" min="0.5" step="0.1" value="2.7"></label></div>
<label>Окна и двери (вычесть), м²<input id="cp-open" type="number" min="0" step="0.1" value="0"></label>
<label>Панель<select id="cp-panel"></select></label><label>Запас материала<select id="cp-res"><option value="0.05">5%</option><option value="0.1" selected>10%</option><option value="0.15">15%</option></select></label>
<div id="cp-out" class="cout"></div></div>"""


def main():
    items = load()
    if DEMO:
        cnt = {}
        items = [p for p in items if cnt.__setitem__(p["category"], cnt.get(p["category"], 0) + 1) or cnt[p["category"]] <= int(os.getenv("DEMO_PER_CAT", "12"))]
    group_variants(items)
    if OUT.exists():
        shutil.rmtree(OUT)
    (OUT / "static").mkdir(parents=True)
    if not DEMO:
        for f in (ROOT / "static").iterdir():
            shutil.copy(f, OUT / "static" / f.name)
    for f in ("favicon.svg", "favicon-48.png", "favicon-192.png", "apple-touch-icon.png"):
        shutil.copy(ROOT / "static" / f, OUT / "static" / f)
    shutil.copy(ROOT / "static" / "favicon.ico", OUT / "favicon.ico")
    used_imgs = {p["image"] for p in items if p["image"]} | {"images/bg-bathroom.jpg"} | {f"images/slide-{i}.jpg" for i in range(1, 7)}
    (OUT / "images").mkdir()
    for im in used_imgs:
        shutil.copy(ROOT / im, OUT / im)

    tree = OrderedDict()
    for g in sorted({p["group"] for p in items}, key=lambda g: GROUP_ORDER.index(g) if g in GROUP_ORDER else 99):
        tree[g] = OrderedDict()
    for p in items:
        if p["rep"]:
            tree[p["group"]].setdefault(p["category"], []).append(p)
    tree.setdefault("Фасадные панели", OrderedDict())  # прайса пока нет — раздел-заглушка
    tree.move_to_end("Фасадные панели", last=False) if False else None
    tree = OrderedDict(sorted(tree.items(), key=lambda kv: GROUP_ORDER.index(kv[0]) if kv[0] in GROUP_ORDER else 99))
    groups = list(tree)
    NAVTREE.clear()
    NAVTREE.update({g: [(c, len(v)) for c, v in cats.items()] for g, cats in tree.items()})
    urls = ["/"] + ["/cart/"]

    css = (ROOT / "static/style.css").read_text(encoding="utf-8")
    js = (ROOT / "static/app.js").read_text(encoding="utf-8")

    def write(path, content):
        if DEMO:
            depth = path.strip("/").count("/") + 1 if path != "/" else 0
            pre = "../" * depth or "./"

            content = content.replace(f'<link rel="stylesheet" href="/static/style.css?v={CSS_V}">', f"<style>{css}</style>")

            def fix(m):
                u = m.group(2)
                if u == "" or u.endswith("/"):
                    u += "index.html"
                return f'href="{pre}{u}"'

            content = re.sub(r'(href)="/((?!/)[^"#]*)"', fix, content)
            content = re.sub(r'src="/(images/[^"]+)"', lambda m: f'src="{pre}{m.group(1)}"', content)
            content = re.sub(r'href="/#', f'href="{pre}index.html#', content)
            content = content.replace(f'<script src="/static/app.js?v={JS_V}"></script>', "<script>" + js + "</script>")
            content = content.replace("window.SHOP={", f'window.SHOP={{root:"{pre}",demo:1,')
            content = content.replace("[ВСТАВКА]", "")
            if path == "/" and not os.getenv("PAGES"):  # главная публикуется как артефакт: он сам оборачивает страницу
                title = re.search(r"<title>.*?</title>", content, re.S).group(0)
                st = re.search(r"<style>.*?</style>", content, re.S).group(0)
                body = content.split("<body>", 1)[1].rsplit("</body>", 1)[0]
                content = title + st + body
        d = OUT / path.strip("/")
        d.mkdir(parents=True, exist_ok=True)
        (d / "index.html").write_text(content, encoding="utf-8")

    for g, cats in tree.items():
        gp = [p for c in cats.values() for p in c]
        gs = slugify(g)
        side = [(f"Все: {g}", f"/catalog/{gs}/", len(gp), True)] + [(c, f"/catalog/{gs}/{slugify(c)}/", len(v), False) for c, v in cats.items()]
        path = f"/catalog/{gs}/"
        write(path, listing_page(f"{g} — купить в {CITY}, цены | {SHOP}", g, f"{g}: {len(gp)} товаров в каталоге {SHOP}. Доставка по Казахстану.", path, groups, gp, side, [(g, None)]))
        urls.append(path)
        for c, v in cats.items():
            cs = [(n, u, k, u.endswith(f"/{slugify(c)}/")) for n, u, k, _ in side]
            cs[0] = (cs[0][0], cs[0][1], cs[0][2], False)
            path = f"/catalog/{gs}/{slugify(c)}/"
            write(path, listing_page(f"{c} — купить в {CITY}, цены | {SHOP}", c, f"{c}: {len(v)} товаров. Цены, наличие, доставка по Казахстану.", path, groups, v, cs, [(g, f"/catalog/{gs}/"), (c, None)]))
            urls.append(path)

    for p in items:
        rel = [x for x in tree[p["group"]][p["category"]] if x is not p and x not in p["vars"]][:4]
        write(p["url"], product_page(p, groups, rel, cross_sell(p, items)))
        urls.append(p["url"])

    def cover(prods):
        return next((x for x in prods if x["image"]), None)

    def tile(href, title, count, prods, big=False):
        c = cover(prods) if prods else None
        pic = f'<img loading="lazy" src="/{e(c["image"])}" alt="{e(title)}">' if c else f'<span class="ph">{ICONS.get(title, "📦")}</span>'
        return f'<a class="tile{" big" if big else ""}" href="{href}"><span class="tp">{pic}</span><b>{e(title)}</b><small>{f"{count} товаров" if count else "скоро в каталоге"}</small></a>'

    tiles = "".join(tile(f"/catalog/{slugify(g)}/", g, sum(len(v) for v in c.values()), [p for v in c.values() for p in v], True) for g, c in tree.items())
    cat_tiles = "".join(tile(f"/catalog/{slugify(g)}/{slugify(cn)}/", cn, len(v), v) for g, c in tree.items() for cn, v in c.items())
    hits = [p for p in items if p["hit"] and p["rep"]][:16]
    if len(hits) < 16:  # добираем до двух рядов по 8: по кругу из разных категорий, только с фото и ценой
        pools = {}
        for p in items:
            if p["rep"] and p["image"] and p["price"] and p not in hits:
                pools.setdefault(p["category"], []).append(p)
        lists = list(pools.values())
        k = 0
        while len(hits) < 16 and any(lists):
            lst = lists[k % len(lists)]
            if lst:
                hits.append(lst.pop(0))
            k += 1
    sales = [p for p in items if p["old"] and p["rep"]][:16]
    kits = build_kits(items)
    kits_home = f'<h2>Готовые комплекты для ванной</h2><div class="kits">{"".join(kit_card(k) for k in kits)}<p class="mut"><a href="/komplekty/">Все комплекты</a></p></div>' if kits else ""
    calc_home = '<h2>Калькуляторы материалов</h2><div class="calcband"><a class="cb" href="/calculator/terrasnaya-doska/"><b>Террасная доска</b><span>Посчитайте доску, лаги и крепёж по размерам террасы</span></a><a class="cb" href="/calculator/stenovye-paneli/"><b>Стеновые панели</b><span>Сколько панелей нужно на вашу стену</span></a></div>'
    blog_home = '<h2>Полезные советы</h2><div class="blogrow">' + "".join(f'<a class="bl" href="/blog/{a["slug"]}/"><b>{e(a["title"])}</b></a>' for a in blog_texts.ARTICLES[:3]) + '</div><p class="mut"><a href="/blog/">Все статьи</a></p>'
    names = ", ".join(g.lower() for g in groups)
    slides = [("images/slide-1.jpg", f"Сантехника, мебель для ванной и отделочные панели в {CITY}", f"Душевые кабины, ванны, смесители, террасные доски и панели — {len(items)}+ позиций", "#cats", "Открыть каталог"),
              ("images/slide-2.jpg", "Мебель для ванной", "Тумбы с раковиной, зеркала с LED-подсветкой", "/catalog/mebel-dlya-vannoy/", "Смотреть"),
              ("images/slide-3.jpg", "Ванны, унитазы, смесители", "Сантехника для дома и отелей", "/catalog/santehnika/", "Смотреть"),
              ("images/slide-4.jpg", "Душевые и поддоны", "Душевые стойки, поддоны, аксессуары", "/catalog/santehnika/", "Смотреть"),
              ("images/slide-5.jpg", "Бамбуковые панели и отделка", "Стеновые панели, 3D-панели, профили", "/catalog/bambukovye-paneli/", "Смотреть")]
    if sales:
        slides.append(("images/slide-6.jpg", "Скидки до 15%", "Выгодные предложения на сантехнику и мебель", "/sale/", "Все акции"))
    sl = ""
    for i, (im, t, d, href, btn) in enumerate(slides):
        lazy = "" if i == 0 else 'loading="lazy"'
        hh = "h1" if i == 0 else "h2"
        sl += f'<div class="slide{" on" if i == 0 else ""}"><img class="sbg" src="/{im}" alt="" {lazy}><div class="st"><{hh}>{e(t)}</{hh}><p>{e(d)}</p><a class="btn" href="{href}">{e(btn)}</a></div></div>'
    dots = "".join(f'<i{" class=on" if i == 0 else ""}></i>' for i in range(len(slides)))
    perks = "".join(f'<div class="perk"><b>{e(t)}</b><span>{e(d)}</span></div>' for t, d in (
        ("Доставка по Казахстану", "Алматы и регионы"), ("Помощь в подборе", "Подскажем и рассчитаем"),
        ("Гарантия производителя", "На всю сантехнику"), ("Заказ в WhatsApp", "Ответим в рабочее время")))
    org = {"@context": "https://schema.org", "@type": "Store", "name": SHOP, "url": SITE_URL, "telephone": PHONE, "email": EMAIL,
           "address": {"@type": "PostalAddress", "addressLocality": CITY, "addressCountry": "KZ"}}
    mp = {}
    for p in items:
        if p["rep"] and p["image"]:
            mp.setdefault(p["category"], []).append(p)
    lists, run = list(mp.values()), []
    while len(run) < 120 and any(lists):  # по кругу из всех категорий
        for lst in lists:
            if lst and len(run) < 120:
                run.append(lst.pop(0))
    mq = "".join(f'<a href="{p["url"]}" title="{e(p["name"])}"><img loading="lazy" src="/{e(p["image"])}" alt="{e(p["name"])}"></a>' for p in run)
    marquee = f'<div class="marq" aria-label="Наш ассортимент"><div class="mtrack" style="animation-duration:{len(run) * 3}s">{mq}{mq}</div></div>'
    slider = f'<section class="slider">{sl}<button class="sa prev" aria-label="Назад">‹</button><button class="sa next" aria-label="Вперёд">›</button><div class="dots">{dots}</div></section>'
    write("/", head(f"{SHOP}: сантехника и отделка в {CITY}", f"Сантехника, мебель для ванной, террасные доски, бамбуковые и фасадные панели в {CITY}. {len(items)}+ товаров, доставка по Казахстану, склад и шоурум на Рыскулова 93/1.", "/", f'<script type="application/ld+json">{json.dumps(org, ensure_ascii=False)}</script>')
          + header(groups) + f'{slider}{marquee}'
          + f'<div class="perks">{perks}</div><a class="optband" href="/optom/"><span><b>Оптовикам и строителям</b>Специальные цены под объём, комплектация объектов, коммерческое предложение</span><i class="btn">Запросить КП</i></a><div id="cats" class="tiles">{tiles}</div>{f'<h2>Хиты продаж</h2><div class="grid g8">{"".join(card(p) for p in hits)}</div>' if hits else ""}{f'<h2 id="sale">Скидки</h2><div class="grid g8">{"".join(card(p) for p in sales)}</div>' if sales else ""}' + kits_home + calc_home + blog_home + footer())
    seen_v, sale_items = set(), []
    for p in items:
        if p["old"] and id(p["vars"][0]) not in seen_v:
            seen_v.add(id(p["vars"][0]))
            sale_items.append(p)
    write("/sale/", listing_page(f"Акции и скидки — {SHOP}", "Акции и скидки", f"Товары со скидками в каталоге {SHOP}.", "/sale/", groups, sale_items,
                                 [("Все акции", "/sale/", len(sale_items), True)], [("Акции", None)]))
    urls.append("/sale/")
    for sl, title, blocks in i18n.PAGES:
        body = ""
        for kind, v in blocks:
            if kind == "h2":
                body += f"<h2>{e(v)}</h2>"
            elif kind == "p":
                body += f"<p>{e(v)}</p>"
            else:
                body += "<ul>" + "".join(f"<li>{e(x.format(phone=PHONE, city=CITY))}</li>" for x in v) + "</ul>"
        if sl == "about":
            body += '<p><small>Цены и наличие уточняйте у менеджера. Не является публичной офертой.<br>Фото слайдов и фона: Basile Morin, Daniela, Isiwal, w_lemay, <a href="https://commons.wikimedia.org/">Wikimedia Commons</a> (CC BY / CC BY-SA). Фон: <a href="https://commons.wikimedia.org/wiki/File:Bathtub_of_Khan_Pool_Suite_in_Amantaka_luxury_Resort_%26_Hotel_in_Luang_Prabang_Laos.jpg">Basile Morin</a>, <a href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a></small></p>'
        if sl == "optom":
            body += rq_form("Запрос КП (опт)", "Запросить коммерческое предложение", "Напишите, что и в каком объёме нужно, и мы подготовим предложение.", "Список товаров или артикулы, объём, город доставки, название компании", "Запросить КП")
        if sl == "contacts":
            body += f'<p>Почта: <a href="mailto:{e(EMAIL)}">{e(EMAIL)}</a></p><p><a class="btn" href="{e(WHATSAPP)}">Написать в WhatsApp</a></p>'
        path = f"/{sl}/"
        write(path, head(f"{title} — {SHOP}", f"{title}. {SHOP}, {CITY}.", path) + header(groups) + crumbs([(title, None)])
              + f'<article class="page"><h1>{e(title)}</h1>{body}</article>' + footer())
        urls.append(path)
    write("/favorites/", head(f"Избранное | {SHOP}", "Избранные товары", "/favorites/", '<meta name="robots" content="noindex">') + header(groups)
          + '<h1>Избранное</h1><div id="favgrid" class="grid"></div>' + footer())
    write("/compare/", head(f"Сравнение товаров | {SHOP}", "Сравнение товаров", "/compare/", '<meta name="robots" content="noindex">') + header(groups)
          + '<h1>Сравнение товаров</h1><p class="mut">Можно сравнить до 4 товаров.</p><div id="cmp" class="cmpwrap"></div>' + footer())
    write("/cart/", head(f"Корзина | {SHOP}", "Оформление заявки", "/cart/", '<meta name="robots" content="noindex">') + header(groups)
          + """<h1>Корзина</h1><div id="cart"></div><a id="waorder" class="btn wab" href="#" hidden>Заказать в WhatsApp</a><form id="lead" class="lead" hidden><h2>Оформить заявку</h2>
<input name="name" placeholder="Ваше имя" required><input name="phone" type="tel" placeholder="Телефон" required>
<textarea name="comment" placeholder="Комментарий, город, адрес доставки"></textarea><input name="site" class="hp" tabindex="-1" autocomplete="off">
<button class="btn" type="submit">Отправить заявку</button><p id="msg"></p></form>""" + footer())
    write("/search/", head(f"Поиск | {SHOP}", "Поиск по каталогу", "/search/", '<meta name="robots" content="noindex">') + header(groups)
          + '<h1>Поиск</h1><p id="scnt"></p><div id="sgrid" class="grid"></div>' + rq_form("Не нашли товар", *FIND) + footer())

    # --- комплекты, калькуляторы, статьи ---
    if kits:
        write("/komplekty/", head(f"Готовые комплекты для ванной — {SHOP}", "Готовые комплекты для ванной комнаты: тумба с раковиной, зеркало, смеситель и унитаз. Три ценовых уровня. Алматы.", "/komplekty/") + header(groups)
              + crumbs([("Комплекты", None)]) + f'<h1>Готовые комплекты для ванной</h1><p class="mut">Собрали сочетания из каталога на три бюджета: тумба с раковиной, зеркало, смеситель и унитаз. Цены актуальны на сегодня, наличие уточняйте у менеджера.</p><div class="kits">{"".join(kit_card(k) for k in kits)}</div>' + footer())
        urls.append("/komplekty/")
    write("/calculator/", head(f"Калькуляторы материалов — {SHOP}", "Калькуляторы расхода террасной доски и стеновых панелей: количество, комплектующие и примерная стоимость.", "/calculator/") + header(groups)
          + crumbs([("Калькуляторы", None)]) + '<h1>Калькуляторы материалов</h1><div class="calcband"><a class="cb" href="/calculator/terrasnaya-doska/"><b>Террасная доска</b><span>Количество доски, лаг и крепежа по размерам террасы</span></a><a class="cb" href="/calculator/stenovye-paneli/"><b>Стеновые панели</b><span>Сколько панелей нужно на вашу стену</span></a></div>' + footer())
    write("/calculator/terrasnaya-doska/", head(f"Калькулятор террасной доски — расчёт доски, лаг и крепежа | {SHOP}", "Рассчитайте, сколько террасной доски, лаг и крепежа нужно на вашу террасу. Примерная стоимость и заказ в WhatsApp.", "/calculator/terrasnaya-doska/") + header(groups)
          + crumbs([("Калькуляторы", "/calculator/"), ("Террасная доска", None)]) + '<h1>Калькулятор террасной доски</h1><p class="mut">Введите размеры террасы и выберите доску, и мы посчитаем количество материала и примерную стоимость. Расчёт приблизительный, точный подтвердит менеджер.</p>' + calc_form("terrace") + footer())
    write("/calculator/stenovye-paneli/", head(f"Калькулятор стеновых панелей — сколько панелей нужно | {SHOP}", "Рассчитайте, сколько стеновых панелей нужно на вашу стену. Примерная стоимость и заказ в WhatsApp.", "/calculator/stenovye-paneli/") + header(groups)
          + crumbs([("Калькуляторы", "/calculator/"), ("Стеновые панели", None)]) + '<h1>Калькулятор стеновых панелей</h1><p class="mut">Введите размеры стены и выберите панель. Расчёт приблизительный, профили и клей подберёт менеджер.</p>' + calc_form("panels") + footer())
    urls += ["/calculator/", "/calculator/terrasnaya-doska/", "/calculator/stenovye-paneli/"]
    write("/blog/", head(f"Полезные советы — {SHOP}", "Статьи о выборе сантехники, мебели для ванной, террасной доски и стеновых панелей.", "/blog/") + header(groups)
          + crumbs([("Полезные советы", None)]) + '<h1>Полезные советы</h1><div class="blogrow">' + "".join(f'<a class="bl" href="/blog/{a["slug"]}/"><b>{e(a["title"])}</b><span>{e(a["desc"])}</span></a>' for a in blog_texts.ARTICLES) + '</div>' + footer())
    urls.append("/blog/")
    for a in blog_texts.ARTICLES:
        ld = {"@context": "https://schema.org", "@type": "Article", "headline": a["title"], "description": a["desc"], "datePublished": a["date"], "inLanguage": "ru",
              "author": {"@type": "Organization", "name": SHOP}, "publisher": {"@type": "Organization", "name": SHOP}, "mainEntityOfPage": f"{SITE_URL}/blog/{a['slug']}/"}
        write(f"/blog/{a['slug']}/", head(f"{a['title']} | {SHOP}", a["desc"], f"/blog/{a['slug']}/", f'<script type="application/ld+json">{json.dumps(ld, ensure_ascii=False)}</script>') + header(groups)
              + crumbs([("Полезные советы", "/blog/"), (a["title"], None)]) + article_page(a) + footer())
        urls.append(f"/blog/{a['slug']}/")

    compact = [{"i": p["id"], "n": p["name"], "p": p["price"], "u": p["url"], "g": CAT_ICONS.get(p["category"]) or ICONS.get(p["group"], "📦"), "im": ("/" + p["image"]) if p["image"] else "", "b": p["brand"], "c": p["category"], "r": 1 if p["rep"] else 0, "vl": p["vlabel"], "sp": [list(x) for x in p["specs"]]} for p in items]
    (OUT / "products.json").write_text(json.dumps(compact, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    if not DEMO:
        (OUT / "404.html").write_text(head(f"Страница не найдена — {SHOP}", "Страница не найдена", "/404.html", '<meta name="robots" content="noindex">') + header(groups)
            + '<article class="page" style="text-align:center"><h1>Страница не найдена</h1><p>Возможно, товар переехал или ссылка устарела.</p><p><a class="btn" href="/">На главную</a></p></article>' + footer(), encoding="utf-8")
    kz = dict(i18n.KZ)
    (OUT / "i18n-kz.json").write_text(json.dumps({"d": kz, "r": i18n.KZ_RE}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    (OUT / "sitemap.xml").write_text('<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'
                                     + "".join(f"<url><loc>{SITE_URL}{u}</loc></url>" for u in urls) + "</urlset>", encoding="utf-8")
    (OUT / "robots.txt").write_text(f"User-agent: *\nDisallow: /cart/\nDisallow: /search/\nSitemap: {SITE_URL}/sitemap.xml\n")
    print(f"OK: {len(items)} товаров, {len(urls)} страниц -> {OUT}")


if __name__ == "__main__":
    main()
