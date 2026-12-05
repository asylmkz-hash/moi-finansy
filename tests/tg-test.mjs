// Проверка Telegram-бота на поддельных Telegram и Firestore (без сети).
const BOT = new URL("../scripts/tg-bot.mjs", import.meta.url).href;
import { db, sent, } from "./tg-sim.mjs";
import * as sim from "./tg-sim.mjs";
const now = new Date(Date.now() + 5 * 3600e3), t = now.toISOString().slice(0, 10);
db.set("users/U1", { email: "a@b.kz", name: "Асылбек", baseCurrency: "KZT", status: "active" });
db.set("users/U1/accounts/A1", { name: "Kaspi Gold", currency: "KZT", balance: 100000 });
db.set("users/U1/settings/telegram", { code: "123456", codeAt: new Date().toISOString(), accountId: "A1" });
db.set("users/U1/liabilities/L1", { name: "Ипотека", balance: 5000000, paymentDay: +t.slice(8, 10), monthlyPayment: 150000, currency: "KZT" });
db.set("users/U1/transactions/X1", { type: "expense", amount: 3000, currency: "KZT", date: t, category: "Кафе и рестораны" });
const upd = (id, chat, text) => ({ update_id: id, message: { chat: { id: chat }, from: { first_name: "Асылбек" }, text } });
const ok = (n, c, x = "") => { console.log((c ? "OK   " : "FAIL ") + n, c ? "" : x); if (!c) process.exitCode = 1; };
// run 1: wrong code, link, expense, income, report, stranger
const U = [upd(1, 777, "/start 000000"), upd(2, 777, "/start 123456"), upd(3, 777, "такси 2500"), upd(4, 777, "+500000 зарплата"), upd(5, 777, "/report"), upd(6, 999, "привет"), upd(7, 777, "абв")];
sim.updates.push(...U);
db.set("bot/state", { lastDaily: "2000-01-01" });
await import(BOT + "?1");
const msgs = sent.map((m) => m.chat + ": " + (m.text || m.doc));
console.log(msgs.join("\n---\n"));
ok("неверный код", msgs[0].includes("Код не найден"));
ok("подключение", db.get("users/U1/settings/telegram").chatId === "777" && db.get("users/U1/settings/telegram").code === null);
const txs = [...db.keys()].filter((k) => k.startsWith("users/U1/transactions/") && k !== "users/U1/transactions/X1").map((k) => db.get(k));
ok("расход и доход записаны", txs.length === 2 && txs.some((x) => x.type === "expense" && x.amount === 2500 && x.category === "Транспорт" && x.accountId === "A1") && txs.some((x) => x.type === "income" && x.amount === 500000 && x.category === "Зарплата"), JSON.stringify(txs));
ok("остаток счёта изменён", db.get("users/U1/accounts/A1").balance === 100000 - 2500 + 500000, db.get("users/U1/accounts/A1").balance);
ok("отчёт за месяц", msgs.some((m) => m.replace(/\s/g, " ").includes("Расходы: 5 500 ₸")), "");
ok("чужой чат", msgs.some((m) => m.startsWith("999:") && m.includes("Получить код")));
ok("непонятное сообщение", msgs.some((m) => m.includes("Не понял сумму")));
const hour = now.getUTCHours();
ok("утреннее напоминание об ипотеке" + (hour < 9 ? " (до 9:00 — пропуск)" : ""), hour < 9 || msgs.some((m) => m.includes("Ипотека") && m.includes("сегодня")));
const st = db.get("bot/state");
ok("состояние сохранено", st.offset === 7 && st.chats["777"] === "U1", JSON.stringify(st));
// run 2: no repeats, unlink in app
sent.length = 0; db.set("users/U1/settings/telegram", { ...db.get("users/U1/settings/telegram"), chatId: null });
sim.updates.push(upd(8, 777, "кофе 1500"));
await import(BOT + "?2");
ok("после отключения в приложении не пишет", sent.length === 1 && sent[0].text.includes("Бот отключён") && [...db.keys()].filter((k) => k.startsWith("users/U1/transactions/")).length === 3, JSON.stringify(sent));
ok("старые сообщения не повторяются", !sent.some((m) => (m.text || "").includes("Транспорт")));
// brute force
sent.length = 0;
for (let i = 0; i < 7; i++) sim.updates.push(upd(20 + i, 555, "/start 99999" + i));
await import(BOT + "?3");
ok("защита от подбора", sent.filter((m) => m.text.includes("Слишком много")).length === 2, sent.map((m) => m.text).join("|"));

// run 4: Monday 1 Feb 2027, 10:00 Astana — daily reminders, monthly report, backup
sent.length = 0;
const realNow = Date.now; Date.now = () => Date.parse("2027-02-01T05:00:00Z");
db.set("users/U1/settings/telegram", { ...db.get("users/U1/settings/telegram"), chatId: "777" });
const st0 = db.get("bot/state"); st0.chats = { "777": "U1" }; db.set("bot/state", st0);
db.set("users/U1/liabilities/L1", { ...db.get("users/U1/liabilities/L1"), paymentDay: 1 });
db.set("users/U1/recurring/R1", { name: "Интернет", amount: 9000, currency: "KZT", day: 2, active: true, auto: false });
db.set("users/U1/transactions/J1", { type: "expense", amount: 40000, currency: "KZT", date: "2027-01-15", category: "Продукты" });
db.set("users/U1/transactions/J2", { type: "income", amount: 600000, currency: "KZT", date: "2027-01-10", category: "Зарплата" });
db.set("users/U1/plans/2027-01", { status: "approved", income: { "Зарплата": 600000 }, expense: { "Продукты": 80000 } });
await import(BOT + "?4");
const m4 = sent.map((m) => (m.text || m.doc).replace(/\s/g, " "));
console.log(m4.join("\n---\n"));
ok("утро: ипотека сегодня, интернет завтра", m4.some((m) => m.includes("Ипотека: платёж 150 000 ₸ сегодня") && m.includes("Интернет: 9 000 ₸ завтра")));
ok("отчёт за январь", m4.some((m) => m.includes("Итоги за январь") && m.includes("Доходы: 600 000 ₸") && m.includes("Расходы: 40 000 ₸") && m.includes("расходы 50%")));
ok("копия по понедельникам", sent.some((m) => m.doc === "moi-finansy-2027-02-01.json"));
sent.length = 0; await import(BOT + "?5");
ok("утренняя рассылка один раз в день", sent.length === 0, JSON.stringify(sent));
Date.now = realNow;
