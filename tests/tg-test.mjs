// Проверка Telegram-бота на поддельных Telegram и Firestore (без сети):
// запасной режим на GitHub, бот на Cloudflare (webhook), голосовые, утренние напоминания, отчёт, копия.
import { db, sent, updates, hook, files, calls } from "./tg-sim.mjs";
await import("../scripts/build-rules.mjs");
const BOT = new URL("../scripts/tg-bot.mjs", import.meta.url).href;
const { webhookSecret } = await import("../bot/core.mjs");
const worker = (await import("../worker/index.mjs")).default;

let failed = 0;
const ok = (n, c, x = "") => { console.log((c ? "OK   " : "FAIL ") + n + (c ? "" : "  → " + x)); if (!c) { failed++; process.exitCode = 1; } };
const norm = (s) => String(s || "").replace(/\s/g, " ");
const msgs = () => sent.map((m) => m.chat + ": " + norm(m.text || m.doc));
const txOf = (uid) => [...db.keys()].filter((k) => k.startsWith(`users/${uid}/transactions/`)).map((k) => db.get(k));
const realNow = Date.now;
const at = (iso) => { Date.now = () => Date.parse(iso); };
const upd = (id, chat, text, extra = {}) => ({ update_id: id, message: { message_id: id, chat: { id: chat }, from: { first_name: "Асылбек" }, ...(text ? { text } : {}), ...extra } });

// ---------- исходные данные ----------
at("2026-12-07T06:00:00Z"); // понедельник, 11:00 по Астане
const t = "2026-12-07";
db.set("users/U1", { email: "a@b.kz", name: "Асылбек", baseCurrency: "KZT", status: "active" });
db.set("users/U1/accounts/A1", { name: "Kaspi Gold", currency: "KZT", balance: 100000 });
db.set("users/U1/settings/telegram", { code: "123456", codeAt: new Date(Date.now()).toISOString(), accountId: "A1" });
db.set("users/U1/liabilities/L1", { name: "Ипотека", balance: 5000000, paymentDay: 7, monthlyPayment: 150000, currency: "KZT" });
db.set("users/U1/transactions/X1", { type: "expense", amount: 3000, currency: "KZT", date: t, category: "Кафе и рестораны" });
db.set("users/U1/transactions/E1", { type: "expense", amount: 0, currency: "KZT", date: t, category: "Кредиты и проценты", liabId: "L1", early: true, principal: 0 }); // досрочное не отменяет напоминание
db.set("bot/state", { lastDaily: "2000-01-01", lastBackup: t });

// ---------- 1. запасной режим на GitHub ----------
updates.push(upd(1, 777, "/start 000000"), upd(2, 777, "/start 123456"), upd(3, 777, "такси 2500"), upd(4, 777, "+500000 зарплата"),
  upd(5, 777, "/report"), upd(6, 999, "привет"), upd(7, 777, "абв"), upd(8, 777, null, { voice: { file_id: "v0", duration: 3 } }));
await import(BOT + "?1");
let m = msgs();
ok("неверный код", m[0].includes("Код не найден"), m[0]);
ok("подключение по коду", db.get("users/U1/settings/telegram").chatId === "777" && db.get("users/U1/settings/telegram").code === null && db.get("bot/state").chats["777"] === "U1");
let tx = txOf("U1").filter((x) => x.src === "telegram");
ok("расход и доход записаны", tx.length === 2 && tx.some((x) => x.type === "expense" && x.amount === 2500 && x.category === "Транспорт" && x.accountId === "A1") && tx.some((x) => x.type === "income" && x.amount === 500000 && x.category === "Зарплата"), JSON.stringify(tx));
ok("остаток счёта изменён", db.get("users/U1/accounts/A1").balance === 100000 - 2500 + 500000, db.get("users/U1/accounts/A1").balance);
ok("отчёт за месяц по команде", m.some((x) => x.includes("Расходы: 5 500 ₸")), m.join(" | "));
ok("чужой чат получает подсказку", m.some((x) => x.startsWith("999:") && x.includes("Получить код")));
ok("непонятное сообщение", m.some((x) => x.includes("Не нашёл сумму")));
ok("голосовое в запасном режиме — подсказка", m.some((x) => x.includes("Голосовые пока не распознаю")));
ok("утреннее напоминание об ипотеке", m.some((x) => x.includes("Доброе утро") && x.includes("Ипотека: платёж 150 000 ₸ сегодня")), m.join(" | "));
ok("смещение сохранено", db.get("bot/state").offset === 8, JSON.stringify(db.get("bot/state")));

// повторный запуск: старые сообщения не обрабатываются, отключение в приложении работает
sent.length = 0;
db.set("users/U1/settings/telegram", { ...db.get("users/U1/settings/telegram"), chatId: null });
updates.push(upd(9, 777, "кофе 1500"));
await import(BOT + "?2");
ok("после отключения в приложении не пишет", sent.length === 1 && sent[0].text.includes("Бот отключён") && txOf("U1").filter((x) => !x.early).length === 3 && !db.get("bot/state").chats["777"], JSON.stringify(sent));
ok("утренняя рассылка один раз в день", !msgs().some((x) => x.includes("Доброе утро")));

// защита от подбора кода
sent.length = 0;
for (let i = 0; i < 7; i++) updates.push(upd(20 + i, 555, "/start 99999" + i));
await import(BOT + "?3");
ok("защита от подбора кода", sent.filter((x) => x.text.includes("Слишком много")).length === 2, sent.map((x) => x.text).join("|"));

// ---------- 2. бот на Cloudflare (webhook) ----------
db.set("users/U1/settings/telegram", { ...db.get("users/U1/settings/telegram"), chatId: "777" });
const st = db.get("bot/state"); st.chats = { "777": "U1" }; db.set("bot/state", st);
hook.url = "https://moi-finansy-bot.x.workers.dev/tg";
const SECRET = await webhookSecret("T");
const aiCalls = [];
const AI = { run: async (model, input) => {
  aiCalls.push(model);
  const key = model.endsWith("turbo") ? Buffer.from(input.audio, "base64").toString() : Buffer.from(input.audio).toString();
  if (key === "BROKEN" && model.endsWith("turbo")) throw new Error("bad format");
  return { text: { VOICE1: " Такси, две тысячи пятьсот тенге. Кофе девятьсот.", VOICE2: "Привет, как дела?", BROKEN: "Продукты двенадцать тысяч" }[key] || "" };
} };
const env = { TG_TOKEN: "T", FIREBASE_SA: process.env.FIREBASE_SA, AI };
const post = (u, secret = SECRET) => worker.fetch(new Request("https://moi-finansy-bot.x.workers.dev/tg", { method: "POST", headers: { "content-type": "application/json", "x-telegram-bot-api-secret-token": secret }, body: JSON.stringify(u) }), env);
files.set("v1", new TextEncoder().encode("VOICE1")); files.set("v2", new TextEncoder().encode("VOICE2")); files.set("v3", new TextEncoder().encode("BROKEN"));

sent.length = 0;
let r = await post(upd(100, 777, "такси 2500"), "wrong");
ok("чужой запрос к боту отклонён", r.status === 403 && sent.length === 0);
r = await post(upd(101, 777, null, { voice: { file_id: "v1", duration: 4, mime_type: "audio/ogg" } }));
m = msgs();
tx = txOf("U1").filter((x) => x.src === "telegram-voice");
ok("голосовое: две записи из одного сообщения", r.status === 200 && tx.length === 2 && tx.some((x) => x.amount === 2500 && x.category === "Транспорт") && tx.some((x) => x.amount === 900 && x.category === "Кафе и рестораны"), JSON.stringify(tx));
ok("ответ показывает, что услышал бот", m.some((x) => x.includes("🎤 «Такси, две тысячи пятьсот тенге. Кофе девятьсот.»") && x.includes("Расход 2 500 ₸ · Транспорт") && x.includes("Расход 900 ₸ · Кафе и рестораны")), m.join(" | "));
ok("остаток счёта уменьшился на 3 400", db.get("users/U1/accounts/A1").balance === 100000 - 2500 + 500000 - 3400, db.get("users/U1/accounts/A1").balance);
sent.length = 0;
await post(upd(101, 777, null, { voice: { file_id: "v1", duration: 4 } }));
ok("повтор того же сообщения не создаёт дубль", txOf("U1").filter((x) => x.src === "telegram-voice").length === 2 && sent.length === 0, JSON.stringify(sent));
await post(upd(102, 777, null, { voice: { file_id: "v2", duration: 2 } }));
ok("голосовое без суммы — подсказка", msgs().some((x) => x.includes("🎤 «Привет, как дела?»") && x.includes("Не нашёл сумму")));
sent.length = 0;
await post(upd(103, 777, null, { voice: { file_id: "v3", duration: 2 } }));
ok("запасная модель распознавания", aiCalls.includes("@cf/openai/whisper") && txOf("U1").some((x) => x.amount === 12000 && x.category === "Продукты"), aiCalls.join(","));
await post(upd(104, 777, null, { voice: { file_id: "v1", duration: 300 } }));
ok("слишком длинное голосовое", msgs().some((x) => x.includes("Слишком длинное")));
sent.length = 0;
await post(upd(105, 777, "Обед 3,5к и хлеб 400"));
ok("текст: несколько записей", txOf("U1").some((x) => x.amount === 3500) && txOf("U1").some((x) => x.amount === 400 && x.note === "хлеб"), msgs().join(" | "));
r = await worker.fetch(new Request("https://moi-finansy-bot.x.workers.dev/"), env);
ok("страница бота отвечает", r.status === 200 && (await r.text()).includes("бот работает"));

// утренняя рассылка по расписанию Cloudflare: 1 февраля 2027, 9:00 — напоминания и отчёт за январь
at("2027-02-01T04:00:00Z");
sent.length = 0;
db.set("users/U1/liabilities/L1", { ...db.get("users/U1/liabilities/L1"), paymentDay: 1 });
db.set("users/U1/recurring/R1", { name: "Интернет", amount: 9000, currency: "KZT", day: 2, active: true, auto: false });
db.set("users/U1/transactions/J1", { type: "expense", amount: 40000, currency: "KZT", date: "2027-01-15", category: "Продукты" });
db.set("users/U1/transactions/J2", { type: "income", amount: 600000, currency: "KZT", date: "2027-01-10", category: "Зарплата" });
db.set("users/U1/plans/2027-01", { status: "approved", income: { "Зарплата": 600000 }, expense: { "Продукты": 80000 } });
await worker.scheduled({}, env, {});
m = msgs();
ok("утро: ипотека сегодня, интернет завтра", m.some((x) => x.includes("Ипотека: платёж 150 000 ₸ сегодня") && x.includes("Интернет: 9 000 ₸ завтра")), m.join(" | "));
ok("отчёт за январь", m.some((x) => x.includes("Итоги за январь") && x.includes("Доходы: 600 000 ₸") && x.includes("Расходы: 40 000 ₸") && x.includes("расходы 50%")), m.join(" | "));
sent.length = 0; await worker.scheduled({}, env, {});
ok("рассылка не повторяется в тот же день", sent.length === 0);

// GitHub при боте на Cloudflare: не забирает сообщения, только копия по понедельникам
at("2027-02-01T05:00:00Z");
calls.length = 0; sent.length = 0;
await import(BOT + "?4");
ok("GitHub не мешает Cloudflare", !calls.includes("getUpdates") && !msgs().some((x) => x.includes("Доброе утро")), calls.join(","));
ok("копия данных по понедельникам", sent.some((x) => x.doc === "moi-finansy-2027-02-01.json"), JSON.stringify(sent));
sent.length = 0; await import(BOT + "?5");
ok("копия один раз в неделю", sent.length === 0);

Date.now = realNow;
console.log(failed ? `Ошибок: ${failed}` : "Все проверки бота пройдены");
