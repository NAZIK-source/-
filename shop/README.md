# Магазин сантехники и отделочных материалов (Vetrola)

Статический сайт: каталог с фильтрами и поиском, карточки товаров, корзина. Заявки уходят в Telegram-бот (эндпоинт `POST /lead`).

## Как это работает
1. `catalog.csv` — каталог (id, group, category, brand, name, price, old_price, stock, image, description, specs `ключ:значение;…`, source_price).
2. `python build.py` → готовый сайт в `dist/` (страница на каждый товар и категорию, sitemap.xml, JSON-LD).
   Переменные: `SITE_URL`, `LEAD_URL`, `PHONE`, `WHATSAPP`, `SHOP_NAME`, `CITY`.
3. Предпросмотр: `python -m http.server -d dist 8000`.
4. `DEMO=1 python build.py` — компактная демо-сборка с относительными ссылками (`dist-demo/`).

## Импорт прайсов (PDF)
`python tools/import_vetrola.py <папка_с_PDF> --rate 500 --markup 1.0`
Нужны `poppler-utils` (pdftotext, pdfimages, pdftohtml) и Pillow. Цены в $ пересчитываются по курсу (`--rate 470`). Общая наценка +30% на все цены включается при сборке сайта: `MARKUP=1.3` (по умолчанию в `build.py`), в `catalog.csv` лежат цены без наценки.
Файлы ищутся по имени: «ванн», «унитаз», «мебел», «зеркал», «смесител».

Бамбуковые панели: `python tools/import_bamboo.py <прайс.pdf>` (добавляет строки в `catalog.csv`, цены уже в ₸).

Террасные доски: `python tools/import_terrace.py <прайс.pdf>` (цена за штуку, каждый цвет — отдельная позиция).

`catalog_demo.csv` — прежние демо-данные (`make_demo.py`).
