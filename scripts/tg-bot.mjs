// Telegram-бот «Мои финансы» на GitHub Actions.
// Основной бот работает на Cloudflare (мгновенно, понимает голосовые) — см. worker/ и workflow «Бот на Cloudflare».
// Здесь:
//  • еженедельная копия данных в Telegram (большие файлы удобнее собирать здесь);
//  • запасной режим, пока бот не перенесён на Cloudflare: забирает сообщения, утром — напоминания.
// Секреты: TG_TOKEN и FIREBASE_SA. В журнал не пишем ничего личного — только счётчики.
import { makeBot, nowLocal } from "../bot/core.mjs";
import { guessCategory } from "../bot/rules.gen.mjs";

const TOKEN = process.env.TG_TOKEN;
const SA = process.env.FIREBASE_SA ? JSON.parse(process.env.FIREBASE_SA) : null;
if (!TOKEN || !SA) { console.log("Нет секретов TG_TOKEN / FIREBASE_SA — бот не настроен, выходим."); process.exit(0); }
const bot = makeBot({ token: TOKEN, sa: SA, guess: guessCategory, stt: null });

const hook = await bot.tg("getWebhookInfo");
const onCloudflare = !!(hook.ok && hook.result && hook.result.url);
let handled = 0, recorded = 0, daily = 0;
if (!onCloudflare) {
  const state = await bot.loadState();
  let offset = state.offset || 0;
  const upd = await bot.tg("getUpdates", { offset: offset + 1, timeout: 0, allowed_updates: ["message"] });
  for (const u of upd.result || []) {
    offset = Math.max(offset, u.update_id);
    try { const r = await bot.handleUpdate(u); if (r.kind !== "skip") handled++; if (r.kind === "recorded") recorded += r.count; }
    catch (e) { console.log("Ошибка обработки сообщения:", String(e.message || e).slice(0, 120)); }
  }
  await bot.setFields("bot/state", { offset, runAt: new Date().toISOString() });
  if (nowLocal().getUTCHours() >= 9) daily = (await bot.daily()).sent || 0;
}
const backup = await bot.weeklyBackup();
console.log(onCloudflare ? "Бот работает на Cloudflare — здесь только копия данных." : "Запасной режим (бот ещё не на Cloudflare).",
  `Сообщений: ${handled}, записей: ${recorded}, утренних рассылок: ${daily}, копий: ${backup.sent}`);
