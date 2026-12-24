# moi-finansy
Мои финансы: активы, обязательства и бюджет

Сайт: https://asylmkz-hash.github.io/moi-finansy/

## Что где лежит
- `index.html` — всё приложение (Firebase, данные хранятся в Firestore).
- `manifest.webmanifest`, `sw.js`, `icon-*.png` — установка на телефон, ярлыки «Расход»/«Доход», «Поделиться» выпиской на Android, запуск без интернета.
- `lib/` — модули чтения выписок: PDF (pdf.js 4.4.168) и Excel (SheetJS 0.18.5), официальные файлы без изменений. Сайт отдаёт их сам, `sw.js` хранит на телефоне; jsdelivr — только запасной адрес.
- `firestore.rules` — копия правил доступа (действуют правила из консоли Firebase).
- `rates.json` + `scripts/kase-rates.mjs` — курсы и цены KASE, обновляются по расписанию (workflow «Курсы KASE»).
- `bot/core.mjs` — Telegram-бот: разбор «такси 2500» и голосовых, напоминания, отчёты.
- `worker/` + `wrangler.toml` — бот на Cloudflare Workers (workflow «Бот на Cloudflare»): ответ сразу, голосовые, напоминания в 9:00.
- `scripts/tg-bot.mjs` — еженедельная копия данных в Telegram и запасной режим (workflow «Telegram-бот»).
- `tests/` — автоматические проверки (workflow «Проверки» при каждом изменении).

## Telegram-бот: настройка один раз
1. В Telegram: @BotFather → `/newbot` → получить токен.
2. Firebase → Настройки проекта → Сервисные аккаунты → «Создать закрытый ключ» (JSON).
3. Cloudflare (бесплатно): My Profile → API Tokens → Create Token → шаблон «Edit Cloudflare Workers»; Account ID — на главной странице аккаунта.
4. GitHub → Settings → Secrets and variables → Actions:
   - `TG_TOKEN` — токен бота; `FIREBASE_SA` — всё содержимое JSON-файла;
   - `CLOUDFLARE_API_TOKEN` — токен Cloudflare; `CLOUDFLARE_ACCOUNT_ID` — Account ID.
5. Actions → «Бот на Cloudflare» → Run workflow (дальше обновляется сам при изменениях).
6. В приложении: Ещё → Профиль → Telegram-бот → «Получить код» и отправить боту `/start КОД`.

Токены и ключи хранятся только в секретах GitHub и Cloudflare, в журналы личные данные не пишутся.
Голосовые распознаёт модель Whisper в Cloudflare Workers AI (бесплатно в пределах дневного лимита).

## Проверки локально
```
node scripts/build-rules.mjs && cd tests && npm ci && CRAWL=1 node run.mjs ../index.html && node sw-test.mjs && node parse-test.mjs && node tg-test.mjs
```
