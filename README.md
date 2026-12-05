# moi-finansy
Мои финансы: активы, обязательства и бюджет

Сайт: https://asylmkz-hash.github.io/moi-finansy/

## Что где лежит
- `index.html` — всё приложение (Firebase, данные хранятся в Firestore).
- `manifest.webmanifest`, `sw.js`, `icon-*.png` — установка на телефон, ярлыки «Расход»/«Доход», «Поделиться» выпиской на Android.
- `rates.json` + `scripts/kase-rates.mjs` — курсы и цены KASE, обновляются по расписанию (workflow «Курсы KASE»).
- `scripts/tg-bot.mjs` — Telegram-бот (workflow «Telegram-бот», каждые 15 минут).
- `tests/` — автоматические проверки (workflow «Проверки» при каждом изменении).

## Telegram-бот: настройка один раз
1. В Telegram: @BotFather → `/newbot` → получить токен.
2. Firebase → Настройки проекта → Сервисные аккаунты → «Создать закрытый ключ» (JSON).
3. GitHub → Settings → Secrets and variables → Actions:
   - `TG_TOKEN` — токен бота;
   - `FIREBASE_SA` — всё содержимое JSON-файла.
4. Actions → «Telegram-бот» → Run workflow.
5. В приложении: Ещё → Профиль → Telegram-бот → «Получить код» и отправить боту `/start КОД`.

Токен и ключ хранятся только в секретах GitHub, в журнал запусков личные данные не пишутся.

## Проверки локально
```
cd tests && npm ci && node run.mjs ../index.html && node tg-test.mjs
```
