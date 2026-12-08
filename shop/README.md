# Магазин: сантехника, террасные доски, бамбуковые и фасадные панели

1. Заполните `catalog.csv` (колонки: id, group, category, brand, name, price, old_price, stock, image, description, specs `ключ:значение;ключ:значение`).
   Демо-данные: `python make_demo.py`.
2. `python build.py` → готовый сайт в `dist/` (страница на каждый товар и категорию, sitemap.xml, JSON-LD).
   Переменные: `SITE_URL`, `LEAD_URL` (адрес бота `/lead`), `PHONE`, `WHATSAPP`, `SHOP_NAME`, `CITY`.
3. Предпросмотр: `python -m http.server -d dist 8000`. Загрузите `dist/` на любой хостинг.
4. Заказы из корзины приходят в Telegram: бот (`bot/main.py`) принимает `POST /lead`.
