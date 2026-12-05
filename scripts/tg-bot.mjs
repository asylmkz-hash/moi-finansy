// Telegram-бот «Мои финансы»: запускается на GitHub Actions каждые 15 минут.
//  • принимает сообщения вида «такси 2500» и записывает расход;
//  • утром напоминает о платежах, сроке плана и налогах;
//  • 1-го числа присылает отчёт за прошлый месяц;
//  • по понедельникам присылает резервную копию данных.
// Нужны секреты репозитория: TG_TOKEN (от @BotFather) и FIREBASE_SA (ключ сервисного аккаунта Firebase, JSON).
// В журнал GitHub не пишем ничего личного — только счётчики.
import crypto from "node:crypto";
import fs from "node:fs";

const TOKEN = process.env.TG_TOKEN;
const SA = process.env.FIREBASE_SA ? JSON.parse(process.env.FIREBASE_SA) : null;
if (!TOKEN || !SA) { console.log("Нет секретов TG_TOKEN / FIREBASE_SA — бот не настроен, выходим."); process.exit(0); }
const PROJECT = SA.project_id;
const ROOT = `projects/${PROJECT}/databases/(default)/documents`;
const API = `https://firestore.googleapis.com/v1/${ROOT}`;
const TG = `https://api.telegram.org/bot${TOKEN}`;
const TZ_OFFSET = 5; // Астана/Алматы, UTC+5

// ---------- время по Астане ----------
const nowLocal = () => new Date(Date.now() + TZ_OFFSET * 3600e3);
const ymd = (d) => d.toISOString().slice(0, 10);
const today = () => ymd(nowLocal());
const MONTHS = ["январь", "февраль", "март", "апрель", "май", "июнь", "июль", "август", "сентябрь", "октябрь", "ноябрь", "декабрь"];
const MONTHS_G = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];
const dayWord = (s) => `${+s.slice(8, 10)} ${MONTHS_G[+s.slice(5, 7) - 1]}`;
const fmt = (n, cur = "KZT") => `${Math.round(n || 0).toLocaleString("ru-RU").replace(/,/g, " ")} ${({ KZT: "₸", USD: "$", EUR: "€", RUB: "₽" })[cur] || cur}`;
const addDays = (s, n) => { const d = new Date(s + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return ymd(d); };
const dueDate = (y, m, day) => { const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate(); return ymd(new Date(Date.UTC(y, m, Math.min(Math.max(1, +day || 1), last)))); };

// ---------- доступ к Firestore по REST от имени сервисного аккаунта ----------
let token = null;
async function auth() {
  const now = Math.floor(Date.now() / 1000);
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const unsigned = b64({ alg: "RS256", typ: "JWT" }) + "." + b64({ iss: SA.client_email, scope: "https://www.googleapis.com/auth/datastore", aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 });
  const sig = crypto.createSign("RSA-SHA256").update(unsigned).sign(SA.private_key, "base64url");
  const r = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: unsigned + "." + sig }) });
  const j = await r.json();
  if (!j.access_token) throw new Error("Не удалось войти в Firebase: " + (j.error || r.status));
  token = j.access_token;
}
const enc = (v) => v === null || v === undefined ? { nullValue: null }
  : typeof v === "boolean" ? { booleanValue: v }
  : typeof v === "number" ? (Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v })
  : typeof v === "string" ? { stringValue: v }
  : v instanceof Date ? { timestampValue: v.toISOString() }
  : Array.isArray(v) ? { arrayValue: { values: v.map(enc) } }
  : { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, enc(x)])) } };
const dec = (v) => !v ? null : "stringValue" in v ? v.stringValue : "integerValue" in v ? Number(v.integerValue) : "doubleValue" in v ? v.doubleValue
  : "booleanValue" in v ? v.booleanValue : "nullValue" in v ? null : "timestampValue" in v ? v.timestampValue
  : "arrayValue" in v ? (v.arrayValue.values || []).map(dec) : "mapValue" in v ? decF(v.mapValue.fields) : null;
const decF = (f) => Object.fromEntries(Object.entries(f || {}).map(([k, x]) => [k, dec(x)]));
const docOf = (d) => ({ id: d.name.split("/").pop(), ...decF(d.fields) });
async function fs_(method, url, body) {
  const r = await fetch(url, { method, headers: { authorization: "Bearer " + token, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  if (r.status === 404) return null;
  const j = await r.json();
  if (!r.ok) throw new Error(`Firestore ${r.status}: ${(j.error && j.error.message) || ""}`.slice(0, 200));
  return j;
}
const getDoc = async (path) => { const j = await fs_("GET", `${API}/${path}`); return j ? docOf(j) : null; };
async function list(path) {
  const out = []; let pt = "";
  do {
    const j = await fs_("GET", `${API}/${path}?pageSize=300${pt ? "&pageToken=" + encodeURIComponent(pt) : ""}`);
    if (!j) break;
    (j.documents || []).forEach((d) => out.push(docOf(d)));
    pt = j.nextPageToken || "";
  } while (pt);
  return out;
}
async function setDoc(path, data, merge = true) {
  const mask = merge ? "?" + Object.keys(data).map((k) => "updateMask.fieldPaths=" + encodeURIComponent("`" + k.replace(/`/g, "") + "`")).join("&") : "";
  return fs_("PATCH", `${API}/${path}${mask}`, { fields: enc(data).mapValue.fields });
}
async function txBetween(uid, from, to) {
  const j = await fs_("POST", `${API}/users/${uid}:runQuery`, { structuredQuery: { from: [{ collectionId: "transactions" }], where: { compositeFilter: { op: "AND", filters: [
    { fieldFilter: { field: { fieldPath: "date" }, op: "GREATER_THAN_OR_EQUAL", value: { stringValue: from } } },
    { fieldFilter: { field: { fieldPath: "date" }, op: "LESS_THAN_OR_EQUAL", value: { stringValue: to } } }] } } } });
  return (j || []).filter((x) => x.document).map((x) => docOf(x.document));
}
// новая операция + изменение остатка счёта одной записью
async function addTx(uid, tx, accId) {
  const id = crypto.randomBytes(10).toString("hex");
  const writes = [{ update: { name: `${ROOT}/users/${uid}/transactions/${id}`, fields: enc(tx).mapValue.fields }, currentDocument: { exists: false } }];
  if (accId) writes.push({ transform: { document: `${ROOT}/users/${uid}/accounts/${accId}`, fieldTransforms: [{ fieldPath: "balance", increment: enc(tx.type === "income" ? tx.amount : -tx.amount) }] } });
  await fs_("POST", `https://firestore.googleapis.com/v1/${ROOT}:commit`, { writes });
  return id;
}

// ---------- Telegram ----------
async function tg(method, body) {
  const r = await fetch(`${TG}/${method}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return r.json();
}
const send = (chat, text) => tg("sendMessage", { chat_id: chat, text, disable_web_page_preview: true });
async function sendFile(chat, name, content, caption) {
  const fd = new FormData();
  fd.append("chat_id", String(chat)); fd.append("caption", caption || "");
  fd.append("document", new Blob([content], { type: "application/json" }), name);
  const r = await fetch(`${TG}/sendDocument`, { method: "POST", body: fd });
  return r.json();
}

// ---------- категории: те же правила, что в приложении ----------
let guess = () => "";
try {
  const html = fs.readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const pick = (re) => (html.match(re) || [""])[0];
  const code = [pick(/const MK_STOP = new Set\([\s\S]*?\]\);/), pick(/function merchantKey\(s\) \{[\s\S]*?\n\}/), pick(/const CAT_RULES = \[[\s\S]*?\n\];/), pick(/function guessCategory\(desc, type, learned\) \{[\s\S]*?\n\}/)].join("\n");
  guess = new Function(code + "\nreturn guessCategory;")();
} catch (e) { console.log("Правила категорий не загружены — записи будут без категории"); }

function parseText(text) {
  const t = String(text || "").trim();
  const m = t.match(/([+-]?)\s*(\d[\d\s]*(?:[.,]\d+)?)\s*(к|k|тыс\.?|т\.?)?(?=\s|$)/i);
  if (!m) return null;
  let amount = parseFloat(m[2].replace(/\s/g, "").replace(",", "."));
  if (m[3]) amount *= 1000;
  if (!(amount > 0)) return null;
  const desc = (t.slice(0, m.index) + " " + t.slice(m.index + m[0].length)).replace(/\s+/g, " ").trim();
  const income = m[1] === "+" || /^(доход|зарплата|получил|получила|аванс|кэшбэк|вернули)/i.test(desc);
  return { amount: Math.round(amount * 100) / 100, desc, type: income ? "income" : "expense" };
}

// ---------- отчёты и напоминания ----------
const sumBy = (list, type, cur) => list.filter((t) => t.type === type).reduce((a, t) => a + (t.currency === cur || !t.currency ? t.amount || 0 : 0), 0);
async function monthReport(uid, prof) {
  const cur = prof.baseCurrency || "KZT";
  const d = nowLocal(), y = d.getUTCFullYear(), m = d.getUTCMonth();
  const from = ymd(new Date(Date.UTC(y, m - 1, 1))), to = ymd(new Date(Date.UTC(y, m, 0))), mid = from.slice(0, 7);
  const list = await txBetween(uid, from, to);
  const inc = sumBy(list, "income", cur), exp = sumBy(list, "expense", cur);
  const byCat = {};
  for (const t of list) if (t.type === "expense" && (t.currency || cur) === cur) byCat[t.category || "Без категории"] = (byCat[t.category || "Без категории"] || 0) + t.amount;
  const top = Object.entries(byCat).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const lines = [`📊 Итоги за ${MONTHS[m - 1 < 0 ? 11 : m - 1]}`, `Доходы: ${fmt(inc, cur)}`, `Расходы: ${fmt(exp, cur)}`, `${inc - exp >= 0 ? "Отложено" : "Перерасход"}: ${fmt(Math.abs(inc - exp), cur)}`];
  const plan = await getDoc(`users/${uid}/plans/${mid}`);
  if (plan && plan.expense) {
    const pe = Object.values(plan.expense).reduce((a, b) => a + b, 0), pi = Object.values(plan.income || {}).reduce((a, b) => a + b, 0);
    lines.push(`План: доходы ${pi ? Math.round(inc / pi * 100) : 0}%, расходы ${pe ? Math.round(exp / pe * 100) : 0}%`);
  }
  if (top.length) lines.push("", "Больше всего ушло:", ...top.map(([c, v]) => `• ${c} — ${fmt(v, cur)}`));
  const snap = await getDoc(`users/${uid}/snapshots/${mid}`);
  if (snap && snap.open && snap.close && snap.close.at > snap.open.at) {
    const dn = snap.close.net - snap.open.net;
    lines.push("", `Капитал: ${fmt(snap.close.net, cur)} (${dn >= 0 ? "+" : "−"}${fmt(Math.abs(dn), cur)} за месяц)`);
  }
  lines.push("", "Подробно — в приложении: Отчёты.");
  return lines.join("\n");
}
async function dailyReminders(uid) {
  const t = today(), tm = addDays(t, 1), y = +t.slice(0, 4), m = +t.slice(5, 7) - 1, mid = t.slice(0, 7);
  const out = [];
  const [liabs, recs] = await Promise.all([list(`users/${uid}/liabilities`), list(`users/${uid}/recurring`)]);
  const monthTx = await txBetween(uid, mid + "-01", t);
  for (const l of liabs) {
    if (!l.paymentDay || !(l.balance > 0) || recs.some((x) => x.liabId === l.id && x.active !== false)) continue;
    const due = dueDate(y, m, l.paymentDay);
    if ((due === t || due === tm) && !monthTx.some((x) => x.liabId === l.id)) out.push(`💳 ${l.name}: платёж ${l.monthlyPayment ? fmt(l.monthlyPayment, l.currency) : ""} ${due === t ? "сегодня" : "завтра"}`);
  }
  for (const x of recs) {
    if (x.active === false) continue;
    const due = dueDate(y, m, x.day);
    if (due === t || due === tm) out.push(`🔁 ${x.name}: ${fmt(x.amount, x.currency)} ${due === t ? "сегодня" : "завтра"}${x.auto ? " — запишется сам" : " — подтвердите в приложении"}`);
  }
  const last = dueDate(y, m, 31), daysLeft = (Date.parse(last) - Date.parse(t)) / 864e5;
  if (daysLeft <= 3) {
    const next = ymd(new Date(Date.UTC(y, m + 1, 1))).slice(0, 7);
    const p = await getDoc(`users/${uid}/plans/${next}`);
    if (!p || p.status !== "approved") out.push(`📅 План на ${MONTHS[(m + 1) % 12]}: ${p ? "утвердите" : "составьте"} до ${dayWord(last)}`);
  }
  for (const [md, title] of [["04-01", "налог на транспорт"], ["09-15", "декларация 270.00 (если продавали жильё)"], ["09-25", "оплата ИПН с продажи"], ["10-01", "налог на имущество"]]) {
    const d = `${y}-${md}`, left = (Date.parse(d) - Date.parse(t)) / 864e5;
    if (left === 14 || left === 3 || left === 0) out.push(`🧾 ${dayWord(d)} — ${title}${left ? `, осталось ${left} дн.` : ", сегодня последний день"}`);
  }
  return out;
}
async function backupJson(uid, prof) {
  const out = { app: "moi-finansy", at: new Date().toISOString(), user: prof.email || "", uid };
  for (const c of ["accounts", "assets", "liabilities", "goals", "transactions", "plans", "targets", "recurring", "snapshots", "settings"]) out[c] = await list(`users/${uid}/${c}`);
  return JSON.stringify(out, null, 1);
}

// ---------- основной цикл ----------
await auth();
const state = (await getDoc("bot/state")) || {};
const chats = state.chats || {};
let users = null;
const loadUsers = async () => (users = users || await list("users"));
let handled = 0, created = 0;

// 1. новые сообщения
const upd = await tg("getUpdates", { offset: (state.offset || 0) + 1, timeout: 0, allowed_updates: ["message"] });
let offset = state.offset || 0;
for (const u of upd.result || []) {
  offset = Math.max(offset, u.update_id);
  const msg = u.message; if (!msg || !msg.text) continue;
  handled++;
  const chat = String(msg.chat.id), text = msg.text.trim();
  const start = text.match(/^\/start\s+(\d{6})$/);
  if (start) {
    // защита от подбора кода: не больше 5 попыток в сутки с одного чата
    const fails = state.fails = state.fails || {};
    const f = fails[chat] && fails[chat].d === today() ? fails[chat] : { d: today(), n: 0 };
    if (f.n >= 5) { await send(chat, "Слишком много попыток. Попробуйте завтра."); continue; }
    let ok = null;
    for (const usr of await loadUsers()) {
      const tgs = await getDoc(`users/${usr.id}/settings/telegram`);
      if (tgs && String(tgs.code) === start[1] && tgs.codeAt && Date.now() - Date.parse(tgs.codeAt) < 86400e3) { ok = usr; break; }
    }
    if (!ok) { f.n++; fails[chat] = f; await send(chat, "Код не найден или устарел. В приложении: Ещё → Профиль → Telegram-бот → «Получить код» — и отправьте /start с новым кодом."); continue; }
    await setDoc(`users/${ok.id}/settings/telegram`, { chatId: chat, linkedAt: new Date().toISOString(), code: null, name: [msg.from.first_name, msg.from.last_name].filter(Boolean).join(" ") });
    chats[chat] = ok.id;
    await send(chat, `✓ Подключено: ${ok.name || ok.email || "ваш бюджет"}.\n\nПишите расходы прямо сюда: «такси 2500», «продукты 12 300», «+500000 зарплата».\n/report — итоги месяца, /help — подсказка.`);
    continue;
  }
  const uid = chats[chat];
  if (!uid) { await send(chat, "Чтобы подключить бюджет: откройте «Мои финансы» → Ещё → Профиль → Telegram-бот → «Получить код» и отправьте сюда /start КОД."); continue; }
  const tgs = (await getDoc(`users/${uid}/settings/telegram`)) || {};
  if (tgs.chatId !== chat) { delete chats[chat]; await send(chat, "Бот отключён в приложении. Подключить снова: Ещё → Профиль → Telegram-бот."); continue; }
  const prof = (await getDoc(`users/${uid}`)) || {};
  const cur = prof.baseCurrency || "KZT";
  if (/^\/(help|start)$/.test(text)) { await send(chat, "Как писать: «такси 2500», «обед 3,5к», «+500000 зарплата» (плюс — доход).\nКатегорию подберу сам, если не пойму — появится в «без категории».\n/report — итоги месяца\n/today — расходы за сегодня\n/stop — отключить бота"); continue; }
  if (text === "/stop") { delete chats[chat]; await setDoc(`users/${uid}/settings/telegram`, { chatId: null }); await send(chat, "Бот отключён. Подключить снова: Ещё → Профиль → Telegram-бот."); continue; }
  if (/^\/(report|отчет|отчёт)$/i.test(text)) {
    const t = today(), list0 = await txBetween(uid, t.slice(0, 7) + "-01", t);
    await send(chat, `📊 ${MONTHS[+t.slice(5, 7) - 1]}, по ${dayWord(t)}\nДоходы: ${fmt(sumBy(list0, "income", cur), cur)}\nРасходы: ${fmt(sumBy(list0, "expense", cur), cur)}`); continue;
  }
  if (text === "/today") { const t = today(), l0 = await txBetween(uid, t, t); await send(chat, `Сегодня: расходы ${fmt(sumBy(l0, "expense", cur), cur)}, доходы ${fmt(sumBy(l0, "income", cur), cur)}`); continue; }
  const p = parseText(text);
  if (!p) { await send(chat, "Не понял сумму. Пример: «такси 2500» или «+500000 зарплата»."); continue; }
  const merch = (await getDoc(`users/${uid}/settings/merchants`)) || {};
  let cat = "";
  try { cat = guess(p.desc, p.type, merch.map || {}) || ""; } catch (e) { cat = ""; }
  const acc = tgs.accountId ? await getDoc(`users/${uid}/accounts/${tgs.accountId}`) : null;
  const txCur = acc ? acc.currency || cur : cur;
  await addTx(uid, { type: p.type, amount: p.amount, currency: txCur, date: today(), category: cat, accountId: acc ? acc.id : null, toAccountId: null, toAmount: null,
    note: p.desc.slice(0, 200), src: "telegram", ts: Date.now(), createdAt: new Date(), createdBy: uid }, acc ? acc.id : null);
  created++;
  await send(chat, `✓ ${p.type === "income" ? "Доход" : "Расход"} ${fmt(p.amount, txCur)}${cat ? " · " + cat : " · без категории (разберите в приложении)"}${acc ? " · " + acc.name : ""}`);
}

// 2. ежедневное, ежемесячное и еженедельное — после 9:00 по Астане
const loc = nowLocal(), t0 = today();
let daily = 0;
if (loc.getUTCHours() >= 9 && state.lastDaily !== t0) {
  for (const [chat, uid] of Object.entries(chats)) {
    try {
      const tgs = (await getDoc(`users/${uid}/settings/telegram`)) || {};
      if (tgs.chatId !== chat) { delete chats[chat]; continue; }
      const prof = (await getDoc(`users/${uid}`)) || {};
      const nf = tgs.notify || {};
      if (nf.daily !== false) { const r = await dailyReminders(uid); if (r.length) { await send(chat, "Доброе утро! На сегодня:\n" + r.join("\n")); daily++; } }
      if (nf.monthly !== false && t0.endsWith("-01")) await send(chat, await monthReport(uid, prof));
      if (nf.backup !== false && loc.getUTCDay() === 1) await sendFile(chat, `moi-finansy-${t0}.json`, await backupJson(uid, prof), "💾 Еженедельная копия ваших данных. Сохраните файл — он пригодится, если что-то пойдёт не так.");
    } catch (e) { console.log("Ошибка рассылки одному пользователю:", String(e.message || e).slice(0, 120)); }
  }
  state.lastDaily = t0;
}

const fails = Object.fromEntries(Object.entries(state.fails || {}).filter(([, v]) => v.d === t0));
await setDoc("bot/state", { offset, chats, fails, lastDaily: state.lastDaily || null, runAt: new Date().toISOString() });
console.log(`Сообщений: ${handled}, записей: ${created}, утренних рассылок: ${daily}`);
