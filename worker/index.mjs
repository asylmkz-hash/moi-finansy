// Cloudflare Worker: Telegram-бот «Мои финансы».
//  • /tg — сюда Telegram мгновенно присылает сообщения (webhook), включая голосовые;
//  • по расписанию в 9:00 по Астане — утренние напоминания и 1-го числа отчёт за месяц.
// Секреты Worker: TG_TOKEN, FIREBASE_SA (кладутся автоматически из секретов GitHub при деплое).
import { makeBot, toB64, webhookSecret } from "../bot/core.mjs";
import { guessCategory } from "../bot/rules.gen.mjs";

const PROMPT = "Учёт расходов в тенге. Такси 2500. Продукты 12300. Обед 3500. Бензин 15000. Зарплата 500000.";

function botFor(env) {
  const stt = env.AI ? async (bytes) => {
    try {
      const r = await env.AI.run("@cf/openai/whisper-large-v3-turbo", { audio: toB64(bytes), language: "ru", initial_prompt: PROMPT });
      if (r && typeof r.text === "string") return r.text;
    } catch (e) { /* попробуем запасную модель */ }
    const r2 = await env.AI.run("@cf/openai/whisper", { audio: [...bytes] });
    return (r2 && r2.text) || "";
  } : null;
  return makeBot({ token: env.TG_TOKEN, sa: JSON.parse(env.FIREBASE_SA), guess: guessCategory, stt });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== "/tg") return new Response("Мои финансы — бот работает", { headers: { "content-type": "text/plain; charset=utf-8" } });
    if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });
    if (request.headers.get("x-telegram-bot-api-secret-token") !== await webhookSecret(env.TG_TOKEN)) return new Response("Forbidden", { status: 403 });
    let update;
    try { update = await request.json(); } catch (e) { return new Response("Bad request", { status: 400 }); }
    try {
      const r = await botFor(env).handleUpdate(update);
      console.log("Сообщение:", r.kind, r.count || "");
    } catch (e) {
      console.log("Ошибка обработки:", String(e.message || e).slice(0, 120));
      // ответ 200, чтобы Telegram не присылал то же сообщение снова и снова
      try { const chat = update && update.message && update.message.chat && update.message.chat.id; if (chat) await botFor(env).send(chat, "Что-то пошло не так, запись не сохранена. Попробуйте ещё раз через минуту."); } catch (e2) { /* ignore */ }
    }
    return new Response("ok");
  },
  async scheduled(event, env, ctx) {
    const r = await botFor(env).daily();
    console.log("Утренняя рассылка:", r.sent, r.skipped ? "(уже была)" : "");
  }
};
