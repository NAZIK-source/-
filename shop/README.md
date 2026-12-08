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

## Запуск на хостинге (чек-лист)

1. **Сборка сайта:** `SITE_URL=https://aquaprice.kz LEAD_URL=https://aquaprice.kz/lead PHONE="+7 775 181 05 95" WHATSAPP=https://wa.me/77751810595 python build.py` → папка `dist/` — это готовый сайт, его раздаёт nginx.
2. **Бот и заявки (Telegram):** в корне репозитория скопировать `.env.example` в `.env`, заполнить `BOT_TOKEN`, `ADMIN_CHAT_ID`, `NOTIFY_SECRET`, `SITE_URL=https://aquaprice.kz`
   (если сайт открывается и с `www`, добавьте `SITE_ORIGINS=https://www.aquaprice.kz`), затем `pip install -r requirements.txt && python -m bot.main`.
   Бот слушает порт `WEBHOOK_PORT` (8080); nginx проксирует `/lead` на него. Заявки из корзины и «Заказать в 1 клик» приходят в чат `ADMIN_CHAT_ID`.
3. **Админка:** `cd shop && ADMIN_PASSWORD=длинный-пароль OUT_DIR=/var/www/aquaprice python admin.py` (порт 8090, только localhost; открывать через nginx с HTTPS).
   В ней: загрузка прайса Excel/CSV, фото, хиты и скидки, кнопка «Пересобрать сайт». Каждая загрузка сохраняет резервную копию `catalog.*.bak.csv`.
4. **nginx (пример):**
```
server {
  server_name aquaprice.kz www.aquaprice.kz;
  root /var/www/aquaprice;
  location /lead { proxy_pass http://127.0.0.1:8080; proxy_set_header X-Forwarded-For $remote_addr; }
  location /admin/ { proxy_pass http://127.0.0.1:8090/; client_max_body_size 64m; }
}
```
   HTTPS: `certbot --nginx`. Админку лучше дополнительно закрыть по IP или VPN.
5. **Язык RU/KZ:** переводятся элементы интерфейса и статические страницы (словарь в `i18n.py`); названия товаров остаются как в прайсе. Казахские тексты стоит проверить носителю языка.
6. **Свои тексты:** страницы «О нас», «Контакты», «Доставка и оплата», «Гарантия» редактируются в `i18n.py` (`PAGES`). Адрес склада и условия доставки заполните реальными данными.
