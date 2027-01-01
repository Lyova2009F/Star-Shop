# StarWish

Сервис продажи Telegram Stars на **Firebase (Hosting + Firestore + Google Auth для админов)** и **Cloudflare Worker** для Telegram-бота (`/start`) и мгновенных уведомлений после нажатия **«Оплатил»**.

## Возможности

- Загрузочный экран из движущихся точек (3 секунды) и спокойный космический фон.
- Главный экран с построчным прайсом, вводом произвольного количества звёзд и компактным нижним меню (**Информация**, **Мои заказы**, **Поддержка**).
- Покупателям **не нужен вход в Google** — заказы автоматически привязаны к устройству (история за 30 дней, строго изолирована).
- Поэтапное оформление: выбор количества → `@username` → реквизиты (`Альфа-Банк` / `СБП`) с копированием в один клик → кнопка **«Оплатил»**.
- Скрытый вход в админ-панель: **тройное нажатие** на верхний логотип **StarWish** → вход через Google.
  - **Главный админ** (`superadmin`) — полный доступ (заказы, цены, реквизиты, контакты, доступы админов).
  - **Обычный админ** (`admin`) — управление заказами и ценами без доступа к реквизитам.

## Переход с Render на Firebase Hosting + Cloudflare Worker

### 1. Деплой сайта на Firebase Hosting (бесплатно, 10 ГБ/мес, не засыпает)

```bash
npm install
# при необходимости задайте публичный адрес вашего Worker перед сборкой:
VITE_CLOUDFLARE_WORKER_URL="https://starwish-bot.<ваш-поддомен>.workers.dev" npm run build
npx firebase deploy
```

Сайт откроется на `https://triple-blend-t6lcq.web.app`.

### 2. Настройка Cloudflare Worker (бот `/start` и уведомления «Оплатил»)

1. Создайте бесплатный Worker в панели Cloudflare и вставьте код из `cloudflare-worker/worker.js`.
2. В настройках Worker (**Settings → Variables and Secrets**) задайте:
   - `TELEGRAM_BOT_TOKEN` — токен бота от `@BotFather` (Secret)
   - `TELEGRAM_ADMIN_CHAT_ID` — ваш числовой `chat_id` в Telegram (Secret)
   - `WEBHOOK_SECRET` — любая случайная строка для защиты webhook (Secret)
   - `APP_URL` — `https://triple-blend-t6lcq.web.app`
3. Один раз откройте в браузере (подставив свои значения):
   ```
   https://api.telegram.org/bot<TOKEN>/setWebhook?url=https://<WORKER>.workers.dev/webhook&secret_token=<WEBHOOK_SECRET>
   ```

> После этого старый сервис на Render можно полностью остановить или удалить.

## Локальная разработка

```bash
npm run dev
```

Приложение запустится на `http://localhost:3000`.
