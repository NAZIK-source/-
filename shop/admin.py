"""Админка AquaPrice: список товаров с правкой цены/наличия/фото, хиты и скидки, добавление товара, прайс Excel/CSV.
Запуск:  ADMIN_PASSWORD=секрет python admin.py   (порт ADMIN_PORT, по умолчанию 8090)
Сайт собирается в OUT_DIR (по умолчанию shop/dist). Вход: любой логин, пароль ADMIN_PASSWORD."""
import base64
import asyncio
import csv
import json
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
EXTRA, OVERRIDES, PHOTOS = ROOT / "extra.csv", ROOT / "overrides.csv", ROOT / "photos.csv"
MARKUP = float(os.environ.get("MARKUP", "1.3"))
OV_FIELDS = ["id", "price", "stock", "name", "image", "hidden", "group", "category", "brand", "description", "specs"]
CARD = ("name", "group", "category", "brand", "description", "specs")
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



def read_csv(p: Path) -> list[dict]:
    if not p.exists():
        return []
    with open(p, encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f))


def read_overrides() -> dict:
    return {r["id"]: r for r in read_csv(OVERRIDES) if r.get("id")}


def write_overrides(ov: dict) -> None:
    with open(OVERRIDES, "w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, fieldnames=OV_FIELDS, extrasaction="ignore")
        w.writeheader()
        for r in ov.values():
            if any((r.get(k) or "") != "" for k in OV_FIELDS[1:]):
                w.writerow({k: r.get(k, "") for k in OV_FIELDS})


def read_featured() -> dict:
    out = {}
    for r in read_csv(FEATURED):
        if r.get("id"):
            out[r["id"].strip()] = ((r.get("hit") or "").strip() in ("1", "да", "yes"), int(float(r.get("discount") or 0)))
    return out


def write_featured(f: dict) -> None:
    with open(FEATURED, "w", encoding="utf-8-sig", newline="") as fh:
        w = csv.writer(fh)
        w.writerow(["id", "hit", "discount"])
        for i, (hit, disc) in f.items():
            if hit or disc:
                w.writerow([i, 1 if hit else "", disc or ""])


def products() -> list[dict]:
    ov, feat = read_overrides(), read_featured()
    photos = {r["id"]: r["image"] for r in read_csv(PHOTOS) if r.get("id") and r.get("image")}
    out, seen = [], set()
    for r in read_csv(CATALOG) + read_csv(EXTRA):
        i = (r.get("id") or "").strip()
        if not i or i in seen or not r.get("name"):
            continue
        seen.add(i)
        o = ov.get(i, {})
        hit, disc = feat.get(i, (False, 0))
        out.append({"id": i, "name": o.get("name") or r["name"], "cat": f'{r.get("group", "")} / {r.get("category", "")}',
                    "price": o.get("price") or r.get("price") or "", "stock": o.get("stock") or r.get("stock") or "",
                    "image": o.get("image") or photos.get(i) or r.get("image") or "", "hidden": o.get("hidden") == "1",
                    "hit": hit, "disc": disc})
    return out


async def run_build() -> str:
    r = await asyncio.to_thread(subprocess.run, [sys.executable, str(ROOT / "build.py")], capture_output=True, text=True, cwd=ROOT, timeout=300)
    return ("ok" if r.returncode == 0 else "Ошибка сборки: " + (r.stdout + r.stderr)[-800:])


PAGE = """<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>Админка AquaPrice</title>
<style>
body{font:15px system-ui,sans-serif;margin:0;color:#16283c;background:#f4f7fb}
.top{position:sticky;top:0;background:#fff;border-bottom:1px solid #d8e2ee;padding:10px 16px;display:flex;gap:10px;flex-wrap:wrap;align-items:center;z-index:5}
.top h1{font-size:1.1rem;margin:0 8px 0 0}input,select{font:inherit;padding:7px 9px;border:1px solid #c5d2e0;border-radius:8px}
button,.btn{background:#0a6fd6;color:#fff;border:0;border-radius:8px;padding:8px 14px;font:inherit;cursor:pointer;text-decoration:none}button.sec{background:#e6eef7;color:#16283c}
button:disabled{opacity:.5;cursor:default}.wrap{padding:12px 16px;max-width:1300px;margin:0 auto}
table{width:100%;border-collapse:collapse;background:#fff;border-radius:10px;overflow:hidden}th,td{padding:6px 8px;border-bottom:1px solid #e6edf5;text-align:left;vertical-align:middle}
th{background:#eef3f8;font-size:.82rem}td.n{min-width:240px}td.n small{color:#5d7088}
td img{width:48px;height:48px;object-fit:contain;background:#fff;border:1px solid #e1e8f0;border-radius:6px;display:block}
td input[type=number]{width:96px}td input.d{width:60px}tr.ch{background:#fff8dc}tr.hid td:not(.k){opacity:.45}
#msg{position:fixed;bottom:14px;left:50%;transform:translateX(-50%);background:#16283c;color:#fff;padding:10px 18px;border-radius:10px;display:none;z-index:9;max-width:90vw}
dialog{border:0;border-radius:12px;padding:18px;max-width:420px;width:92vw}dialog label{display:block;margin:8px 0 2px;font-size:.85rem;color:#5d7088}dialog input,dialog select{width:100%;box-sizing:border-box}
details{margin:18px 0;background:#fff;border:1px solid #d8e2ee;border-radius:10px;padding:10px 14px}summary{cursor:pointer;font-weight:600}small{color:#5d7088}
</style>
<div class=top><h1>Админка AquaPrice</h1><input id=q placeholder="Поиск: название или артикул" size=26><select id=c><option value="">Все разделы</option></select>
<span style="flex:1"></span><span id=cnt style="color:#5d7088"></span><button class=sec onclick="add.showModal()">+ Добавить товар</button><button id=save onclick="save()" disabled>Сохранить и опубликовать</button></div>
<div class=wrap><table><thead><tr><th>Фото<th>Артикул<th>Товар<th>Закупка, ₸<th>На сайте<th>Наличие<th>Хит<th>Скидка %<th>Скрыть</tr></thead><tbody id=tb></tbody></table>
<p><small>Цена закупки — без наценки, сайт добавляет её сам (+__PCT__%). Жёлтые строки изменены, нажмите «Сохранить и опубликовать»: сайт обновится сам за несколько секунд.</small></p>
<details><summary>Загрузить прайс Excel / CSV или несколько фото сразу</summary>
<form method=post action=upload enctype=multipart/form-data><p><b>Прайс (.xlsx или .csv)</b><br><small>Заголовки: Артикул, Название, Группа, Категория, Бренд, Цена, Остаток, Фото, Описание. <a href="template.csv">скачать шаблон</a></small></p><input type=file name=file accept=".xlsx,.csv" required> <button>Загрузить</button></form><hr>
<form method=post action=photos enctype=multipart/form-data><p><b>Фото пачкой</b> <small>(кладутся в папку images; имя файла укажите в прайсе в столбце «Фото» как images/имя.jpg)</small></p><input type=file name=photos accept="image/*" multiple required> <button>Загрузить фото</button></form></details></div>
<dialog id=add><form onsubmit="return addp(event)"><b>Новый товар</b>
<label>Артикул (можно пусто — присвоится сам)</label><input id=aid><label>Название</label><input id=an required><label>Раздел</label><select id=ag><option>Сантехника<option>Мебель для ванной<option>Террасные доски<option>Бамбуковые панели<option>Фасадные панели<option>Комплектующие</select>
<label>Категория (например: Раковины)</label><input id=ac required><label>Цена закупки, ₸ (можно пусто — «по запросу»)</label><input id=ap type=number min=0><label>Описание (можно позже)</label><input id=ad><label>Фото (можно позже)</label><input id=af type=file accept="image/*">
<p><button>Добавить</button> <button type=button class=sec onclick="add.close()">Отмена</button></p></form></dialog><dialog id=big style="max-width:96vw;width:auto;padding:10px;text-align:center"><div style="text-align:right"><button class=sec onclick="big.close()">Закрыть ✕</button></div><img id=bigimg style="max-width:92vw;max-height:82vh;display:block;margin:8px auto"><small id=bigcap></small></dialog>
<dialog id=cd style="max-width:640px"><form onsubmit="return cardsave(event)"><b>Карточка товара</b> <small id=cid></small>
<label>Артикул (можно изменить)</label><input id=cart required><label>Название</label><input id=cn required><label>Раздел</label><select id=cg><option>Сантехника<option>Мебель для ванной<option>Террасные доски<option>Бамбуковые панели<option>Фасадные панели<option>Комплектующие</select>
<label>Категория</label><input id=cc list=catlist required><datalist id=catlist></datalist><label>Бренд</label><input id=cb>
<label>Описание (пусто — убрать)</label><textarea id=cdsc rows=5 style="width:100%;box-sizing:border-box;font:inherit;padding:7px;border:1px solid #c5d2e0;border-radius:8px"></textarea>
<label>Характеристики: по одной на строке, «Параметр: значение» (удалите строку — характеристика уйдёт)</label><textarea id=csp rows=7 style="width:100%;box-sizing:border-box;font:inherit;padding:7px;border:1px solid #c5d2e0;border-radius:8px"></textarea>
<label style="display:flex;gap:8px;align-items:center;margin-top:10px"><input type=checkbox id=chd style="width:auto"> Скрыть товар с сайта (убрать)</label>
<p><button>Применить</button> <button type=button class=sec onclick="cd.close()">Отмена</button> <small>После этого нажмите «Сохранить и опубликовать».</small></p></form></dialog><div id=msg></div>
<script>
const D=__DATA__,M=__MARKUP__,ch={};let rows=[];
const $=id=>document.getElementById(id),esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const site=p=>p===''||isNaN(p)?'по запросу':(v=>(v<100?Math.round(v):Math.round(v/10)*10).toLocaleString('ru'))(p*M)+' ₸';
const cats=[...new Set(D.map(p=>p.cat))].sort();$('c').innerHTML+=cats.map(c=>`<option>${esc(c)}</option>`).join('');
function img(p){return p.image?'img/'+encodeURI(p.image.replace(/^images\\//,'')):''}
function render(){const q=$('q').value.toLowerCase(),c=$('c').value;let n=0;
$('tb').innerHTML=D.map((p,i)=>{const s=(p.name+' '+p.id).toLowerCase().includes(q)&&(!c||p.cat==c);if(!s)return'';n++;
return `<tr data-i=${i} class="${ch[p.id]?'ch':''} ${p.hidden?'hid':''}"><td class=k>${p.image?`<img src="${img(p)}" loading=lazy style="cursor:zoom-in" title="Открыть фото" onclick="zoom(${i})">`:'<img alt="">'}<label style="font-size:.75rem;color:#0a6fd6;cursor:pointer">заменить<input type=file hidden accept="image/*" onchange="photo(${i},this)"></label>
<td class=k style="font-size:.8rem;color:#16283c;word-break:break-all;min-width:90px"><b>${esc(p.id)}</b>
<td class=n><b>${esc(p.name)}</b><br><small>${esc(p.cat)}</small><br><button class=sec style="padding:3px 10px;font-size:.8rem;margin-top:4px" onclick="card(${i})">Карточка товара</button>
<td><input type=number min=0 value="${p.price}" oninput="ed(${i},'price',this.value)">
<td id=s${i}>${site(p.price)}
<td><input type=number min=0 class=d value="${p.stock}" placeholder="—" oninput="ed(${i},'stock',this.value)">
<td class=k><input type=checkbox ${p.hit?'checked':''} onchange="ed(${i},'hit',this.checked)">
<td class=k><input type=number min=0 max=90 class=d value="${p.disc||''}" oninput="ed(${i},'disc',this.value)">
<td class=k><input type=checkbox ${p.hidden?'checked':''} onchange="ed(${i},'hidden',this.checked)"></tr>`}).join('');$('cnt').textContent=n+' из '+D.length}
function ed(i,k,v){const p=D[i];p[k]=(k=='hit'||k=='hidden')?v:(k=='disc'?(+v||0):v);ch[p.id]=p;$('save').disabled=false;$('save').textContent='Сохранить и опубликовать ('+Object.keys(ch).length+')';
const r=document.querySelector(`tr[data-i="${i}"]`);r.classList.add('ch');if(k=='hidden')r.classList.toggle('hid',v);if(k=='price')$('s'+i).textContent=site(v)}
function msg(t,ms=4000){const m=$('msg');m.textContent=t;m.style.display='block';clearTimeout(m.t);m.t=setTimeout(()=>m.style.display='none',ms)}
async function save(){$('save').disabled=true;msg('Сохраняю и обновляю сайт…',60000);
try{const r=await fetch('save',{method:'POST',body:JSON.stringify(Object.values(ch))});const j=await r.json();
if(j.ok){if(Object.values(ch).some(x=>x.newid)){location.reload();return}for(const k in ch)delete ch[k];$('save').textContent='Сохранить и опубликовать';render();msg('Готово: сайт обновлён',5000)}else{msg(j.msg||'Ошибка',9000);$('save').disabled=false}}catch(e){msg('Нет связи с сервером',6000);$('save').disabled=false}}
async function photo(i,inp){const f=inp.files[0];if(!f)return;const p=D[i],fd=new FormData();fd.append('file',f);msg('Загружаю фото…',30000);
const r=await fetch('photo/'+encodeURIComponent(p.id),{method:'POST',body:fd});const j=await r.json();if(j.ok){p.image=j.image;ch[p.id]=p;$('save').disabled=false;$('save').textContent='Сохранить и опубликовать ('+Object.keys(ch).length+')';render();msg('Фото загружено. Нажмите «Сохранить и опубликовать»')}else msg(j.msg||'Ошибка фото',6000)}
async function addp(e){e.preventDefault();const fd=new FormData();fd.append('id',$('aid').value);fd.append('desc',$('ad').value);fd.append('name',$('an').value);fd.append('group',$('ag').value);fd.append('category',$('ac').value);fd.append('price',$('ap').value);if($('af').files[0])fd.append('file',$('af').files[0]);
msg('Добавляю товар…',60000);const r=await fetch('add',{method:'POST',body:fd});const j=await r.json();if(j.ok){location.reload()}else msg(j.msg||'Ошибка',8000);return false}
function zoom(i){const p=D[i];$('bigimg').src=img(p);$('bigcap').textContent=p.name+' · '+p.id;big.showModal()}
$('catlist').innerHTML=[...new Set(D.map(p=>p.cat.split(' / ')[1]))].sort().map(c=>`<option>${esc(c)}</option>`).join('');
let cur=-1;
async function card(i){cur=i;const p=D[i];if(!p.full){msg('Открываю карточку…',8000);try{const r=await fetch('item/'+encodeURIComponent(p.id));p.full=await r.json()}catch(e){msg('Нет связи');return}}
const f=p.full;$('cid').textContent='';$('cart').value=p.id;$('cn').value=f.name;$('cg').value=f.group;$('cc').value=f.category;$('cb').value=f.brand;$('cdsc').value=f.description;
$('csp').value=f.specs.map(x=>x[0]+': '+x[1]).join('\\n');$('chd').checked=!!p.hidden;cd.showModal()}
function cardsave(e){e.preventDefault();const p=D[cur],f=p.full;
const na=$('cart').value.trim();if(!na){msg('Артикул не может быть пустым');return false}if(na!==p.id&&D.some(x=>x.id===na)){msg('Такой артикул уже есть');return false}if(na!==p.id)p.newid=na;f.name=$('cn').value.trim();f.group=$('cg').value;f.category=$('cc').value.trim();f.brand=$('cb').value.trim();f.description=$('cdsc').value.trim();
f.specs=$('csp').value.split('\\n').map(l=>l.trim()).filter(Boolean).map(l=>{const k=l.indexOf(':');return k<0?[l,'']:[l.slice(0,k).trim(),l.slice(k+1).trim()]});
p.name=f.name;p.cat=f.group+' / '+f.category;p.card=f;p.hidden=$('chd').checked;ch[p.id]=p;$('save').disabled=false;$('save').textContent='Сохранить и опубликовать ('+Object.keys(ch).length+')';cd.close();render();msg('Карточка изменена. Нажмите «Сохранить и опубликовать»');return false}
$('q').oninput=render;$('c').onchange=render;render();
</script>"""


async def page_main(request):
    html_ = PAGE.replace("__DATA__", json.dumps(products(), ensure_ascii=False).replace("</", "<\\/")).replace("__MARKUP__", str(MARKUP)).replace("__PCT__", str(round((MARKUP - 1) * 100)))
    return web.Response(content_type="text/html", text=html_)


def msg_page(msg: str) -> web.Response:
    return web.Response(content_type="text/html", text=f'<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><body style="font:15px system-ui;max-width:700px;margin:30px auto;padding:0 16px"><p style="white-space:pre-wrap;background:#e8f5ec;border:1px solid #9fd4ae;padding:12px;border-radius:8px">{e(msg)}</p><p><a href="./">← назад в админку</a></p>')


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


def save_photo(data: bytes, filename: str, tag: str) -> str:
    IMAGES.mkdir(exist_ok=True)
    ext = Path(filename or "x.jpg").suffix.lower()
    ext = ext if ext in (".jpg", ".jpeg", ".png", ".webp") else ".jpg"
    name = f"adm-{re.sub(r'[^A-Za-z0-9_-]', '_', tag)[:40]}-{int(time.time())}{ext}"
    (IMAGES / name).write_bytes(data)
    return f"images/{name}"


async def img(request):
    p = (IMAGES / request.match_info["name"]).resolve()
    if IMAGES.resolve() not in p.parents or not p.is_file():
        raise web.HTTPNotFound()
    return web.FileResponse(p)


def rename_id(old: str, new: str) -> None:
    ids = {(r.get("id") or "").strip() for r in read_csv(CATALOG) + read_csv(EXTRA)}
    if new in ids:
        raise ValueError(f"Артикул {new} уже есть")
    for p, fields in ((CATALOG, FIELDS), (EXTRA, FIELDS)):
        rows = read_csv(p)
        if any((r.get("id") or "").strip() == old for r in rows):
            for r in rows:
                if (r.get("id") or "").strip() == old:
                    r["id"] = new
            with open(p, "w", encoding="utf-8-sig", newline="") as f:
                w = csv.DictWriter(f, fieldnames=fields, extrasaction="ignore")
                w.writeheader()
                w.writerows(rows)
    ov = read_overrides()
    if old in ov:
        ov[old]["id"] = new
        ov[new] = ov.pop(old)
        write_overrides(ov)
    feat = read_featured()
    if old in feat:
        feat[new] = feat.pop(old)
        write_featured(feat)
    ph = read_csv(PHOTOS)
    if any(r.get("id") == old for r in ph):
        for r in ph:
            if r.get("id") == old:
                r["id"] = new
        with open(PHOTOS, "w", encoding="utf-8-sig", newline="") as f:
            w = csv.DictWriter(f, fieldnames=["id", "image"])
            w.writeheader()
            w.writerows(ph)


async def item(request):
    i = request.match_info["id"]
    ov = read_overrides().get(i, {})
    for r in read_csv(CATALOG) + read_csv(EXTRA):
        if (r.get("id") or "").strip() == i:
            g = lambda k: (ov.get(k) or "") if (ov.get(k) or "") not in ("", "-") else ("" if ov.get(k) == "-" else (r.get(k) or ""))
            specs = [x.split(":", 1) for x in g("specs").split(";") if ":" in x]
            return web.json_response({"name": g("name"), "group": g("group"), "category": g("category"), "brand": g("brand"), "description": g("description"), "specs": specs})
    raise web.HTTPNotFound()


async def save(request):
    try:
        items = json.loads(await request.text())
        for it in items:
            n = re.sub(r"[^\w.\-]", "_", str(it.get("newid") or "").strip())
            if n and n != str(it["id"]).strip():
                rename_id(str(it["id"]).strip(), n)
                it["id"] = n
        ov, feat = read_overrides(), read_featured()
        for it in items:
            i = str(it["id"]).strip()
            o = ov.setdefault(i, {"id": i})
            for k in ("price", "stock"):
                v = num(str(it.get(k, "")))
                o[k] = v
            o["image"] = it.get("image", "") if it.get("image", "").startswith("images/adm-") else o.get("image", "")
            o["hidden"] = "1" if it.get("hidden") else ""
            c = it.get("card")
            if c:
                for k in CARD:
                    v = c.get(k, "")
                    if k == "specs":
                        v = ";".join(f"{a[0].replace(';', ',').replace(':', ' ')}:{(a[1] if len(a) > 1 else '').replace(';', ',')}" for a in v if a and a[0])
                    o[k] = (str(v).strip() or "-")
            feat[i] = (bool(it.get("hit")), max(0, min(90, int(float(it.get("disc") or 0)))))
        write_overrides(ov)
        write_featured(feat)
    except Exception as ex:
        return web.json_response({"ok": False, "msg": f"Ошибка: {ex}"})
    res = await run_build()
    return web.json_response({"ok": res == "ok", "msg": res})


async def photo(request):
    f = await (await request.multipart()).next()
    data = bytes(await f.read(decode=False))
    if not f.filename or not re.search(r"\.(jpe?g|png|webp)$", f.filename, re.I) or len(data) < 100:
        return web.json_response({"ok": False, "msg": "Нужен файл JPG, PNG или WEBP"})
    return web.json_response({"ok": True, "image": save_photo(data, f.filename, request.match_info["id"])})


async def add(request):
    form = {}
    data = filename = None
    reader = await request.multipart()
    while (part := await reader.next()) is not None:
        if part.name == "file":
            filename, data = part.filename, bytes(await part.read(decode=False))
        else:
            form[part.name] = (await part.text()).strip()
    if not form.get("name") or not form.get("category"):
        return web.json_response({"ok": False, "msg": "Нужны название и категория"})
    pid = re.sub(r"[^\w.\-]", "_", form.get("id", "")) or f"NEW-{int(time.time())}"
    if any((r.get("id") or "").strip() == pid for r in read_csv(CATALOG) + read_csv(EXTRA)):
        return web.json_response({"ok": False, "msg": f"Артикул {pid} уже есть"})
    row = {k: "" for k in FIELDS}
    row.update(id=pid, group=form.get("group", ""), category=form["category"], name=form["name"], price=num(form.get("price", "")), description=form.get("desc", ""))
    if data and filename and len(data) > 100:
        row["image"] = save_photo(data, filename, pid)
    rows = read_csv(EXTRA)
    new = not EXTRA.exists()
    with open(EXTRA, "a", encoding="utf-8-sig", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=FIELDS, extrasaction="ignore")
        if new or not rows:
            w.writeheader()
        w.writerow(row)
    res = await run_build()
    return web.json_response({"ok": res == "ok", "msg": res})


async def upload(request):
    f = await (await request.multipart()).next()
    data = await f.read(decode=False)
    rows = load_catalog()
    try:
        upd, new, errs = merge(rows, read_table(f.filename or "x.csv", bytes(data)))
    except Exception as ex:
        return msg_page(f"Ошибка: {ex}")
    save_catalog(rows)
    res = await run_build()
    return msg_page(f"Готово. Обновлено: {upd}, добавлено: {new}. " + ("Сайт обновлён." if res == "ok" else res) + (("\nПредупреждения:\n" + "\n".join(errs[:20])) if errs else ""))


async def photos(request):
    IMAGES.mkdir(exist_ok=True)
    n = 0
    reader = await request.multipart()
    while (part := await reader.next()) is not None:
        if part.filename and re.search(r"\.(jpe?g|png|webp)$", part.filename, re.I):
            name = re.sub(r"[^\w.\-]", "_", Path(part.filename).name)
            (IMAGES / name).write_bytes(bytes(await part.read(decode=False)))
            n += 1
    return msg_page(f"Загружено фото: {n}. Чтобы они появились на товарах, укажите их в прайсе (столбец «Фото») или нажмите «фото» у нужной строки.")


async def template(request):
    return web.Response(text="﻿Артикул,Название,Группа,Категория,Бренд,Цена,Остаток,Фото,Описание\nUN-001,Унитаз пример,Сантехника,Унитазы,Brand,50000,5,images/un-001.jpg,Описание\n",
                        content_type="text/csv", headers={"Content-Disposition": 'attachment; filename="aquaprice-template.csv"'})


def make_app() -> web.Application:
    app = web.Application(middlewares=[auth], client_max_size=64 * 1024 * 1024)
    app.add_routes([web.get("/", page_main), web.get("/img/{name:.+}", img), web.post("/save", save), web.get("/item/{id:.+}", item), web.post("/photo/{id}", photo),
                    web.post("/add", add), web.post("/upload", upload), web.post("/photos", photos), web.get("/template.csv", template)])
    return app


if __name__ == "__main__":
    if not PASSWORD:
        sys.exit("Задайте ADMIN_PASSWORD")
    web.run_app(make_app(), host=os.getenv("ADMIN_HOST", "127.0.0.1"), port=int(os.getenv("ADMIN_PORT", "8090")))
