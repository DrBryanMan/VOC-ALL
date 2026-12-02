# VOC-ALL — Каталоґ українського фандабу

![VOC-ALL — Каталоґ українського фандабу](frontend/assets/promo-banner.png)

Каталоґ українського фандабу: аніме-тайтли, релізи озвучення та субтитрів, команди й актори.

- **Автономний фолбек-сайт (GitHub Pages):** https://drbryanman.github.io/VOC-ALL/
- **Telegram-канал:** https://t.me/cprcatalog

## Локальний запуск (FastAPI + PostgreSQL)

1. Встановити залежності:
   ```bash
   pip install -r requirements.txt
   ```
2. Налаштувати `.env` (параметри PostgreSQL та `ADMIN_PASSWORD`).
3. Запустити сервер:
   ```bash
   python server.py
   ```
   Сайт відкриється за адресою `http://127.0.0.1:8080/`.

## Оновлення JSON-фолбеку для GitHub Pages

1. Згенерувати свіжі JSON-зрізи (через модалку «JSON фолбек БД» на локальному сайті або командою):
   ```bash
   python backend/app/services/fallback_builder.py --section all
   ```
2. Закомітити й запушити оновлені файли — GitHub Actions автоматично перезбере й оновить GitHub Pages:
   ```bash
   git add data/fallback
   git commit -m "Update JSON fallback snapshot"
   git push
   ```
