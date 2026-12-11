// Общая логика Telegram-бота «Мои финансы».
// Работает в Cloudflare Worker (мгновенно, по webhook) и на GitHub Actions (запасной режим и еженедельная копия).
// Без внешних библиотек: Firestore REST + WebCrypto + Telegram Bot API.
// В журналы не пишем ничего личного — только счётчики.

export const TZ_OFFSET = 5; // Астана/Алматы, UTC+5
const MONTHS = ["январь", "февраль", "март", "апрель", "май", "июнь", "июль", "август", "сентябрь", "октябрь", "ноябрь", "декабрь"];
const MONTHS_G = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];
const CUR_SIGN = { KZT: "₸", USD: "$", EUR: "€", RUB: "₽" };

export const nowLocal = () => new Date(Date.now() + TZ_OFFSET * 3600e3);
const ymd = (d) => d.toISOString().slice(0, 10);
export const today = () => ymd(nowLocal());
const dayWord = (s) => `${+s.slice(8, 10)} ${MONTHS_G[+s.slice(5, 7) - 1]}`;
const addDays = (s, n) => { const d = new Date(s + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return ymd(d); };
const dueDate = (y, m, day) => { const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate(); return ymd(new Date(Date.UTC(y, m, Math.min(Math.max(1, +day || 1), last)))); };
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
export const fmt = (n, cur = "KZT") => `${String(Math.round(n || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, " ")} ${CUR_SIGN[cur] || cur}`;

// ---------- base64 и подписи (WebCrypto есть и в Node, и в Cloudflare) ----------
export function toB64(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
const b64url = (bytes) => toB64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const utf8 = (s) => new TextEncoder().encode(s);
export async function sha256hex(s) {
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", utf8(s)));
  return [...h].map((b) => b.toString(16).padStart(2, "0")).join("");
}
// секрет вебхука выводим из токена бота, чтобы не заводить ещё один секрет
export const webhookSecret = async (token) => (await sha256hex("tg-webhook:" + token)).slice(0, 48);

// ---------- суммы словами и разбор сообщения ----------
const NUM_WORDS = {
  ноль: 0, один: 1, одна: 1, одну: 1, два: 2, две: 2, три: 3, четыре: 4, пять: 5, шесть: 6, семь: 7, восемь: 8, девять: 9,
  десять: 10, одиннадцать: 11, двенадцать: 12, тринадцать: 13, четырнадцать: 14, пятнадцать: 15, шестнадцать: 16,
  семнадцать: 17, восемнадцать: 18, девятнадцать: 19, двадцать: 20, тридцать: 30, сорок: 40, пятьдесят: 50,
  шестьдесят: 60, семьдесят: 70, восемьдесят: 80, девяносто: 90, сто: 100, двести: 200, триста: 300, четыреста: 400,
  пятьсот: 500, шестьсот: 600, семьсот: 700, восемьсот: 800, девятьсот: 900, полторы: 1.5, полтора: 1.5
};
const MULT_RX = [[/^(тысяч[аиу]?|тыс\.?|тыщ[аи]?)$/, 1e3], [/^(миллион(а|ов)?|млн\.?|лям(а|ов)?)$/, 1e6]];
const multOf = (w) => { for (const [rx, m] of MULT_RX) if (rx.test(w)) return m; return 0; };
const L = "а-яәіңғүұқөһa-z";
const NUM_TOK = `(?:\\d+(?:[.,]\\d+)?|${Object.keys(NUM_WORDS).join("|")}|тысяч[аиу]?|тыс\\.?|тыщ[аи]?|миллион(?:а|ов)?|млн\\.?|лям(?:а|ов)?)`;
const SEQ_RX = new RegExp(`(?<![${L}\\d])${NUM_TOK}(?:\\s+(?:${NUM_TOK}|с\\s+половиной))*(?![${L}\\d])`, "gi");
function seqValue(str) {
  const toks = str.toLowerCase().split(/\s+/);
  let total = 0, cur = 0, lastMult = 0, nums = 0;
  for (let i = 0; i < toks.length; i++) {
    const w = toks[i];
    if (w === "с" && toks[i + 1] === "половиной") { if (cur) cur += 0.5; else if (lastMult) total += lastMult / 2; i++; continue; }
    const m = multOf(w);
    if (m) { total += (cur || 1) * m; cur = 0; lastMult = m; continue; }
    const n = /^\d/.test(w) ? parseFloat(w.replace(",", ".")) : NUM_WORDS[w];
    if (n === undefined) continue;
    cur += n; nums++;
  }
  return { value: total + cur, nums, words: toks.length };
}
export function normalizeText(text) {
  let s = String(text || "").replace(/ /g, " ").replace(/ё/g, "е").replace(/Ё/g, "Е");
  s = s.replace(/(?<![\d.,])\d{1,3}(?:\s\d{3})+(?![\d.,]\d)/g, (m) => m.replace(/\s/g, "")); // «12 300», «1 200 000»
  s = s.replace(/(?<![а-яa-z])(тенге|теңге|тнг|тг|kzt)(?![а-яa-z])|₸/gi, " ");
  s = s.replace(SEQ_RX, (m) => {
    const t = m.trim().toLowerCase();
    if (/^(один|одна|одну)$/.test(t)) return m; // «одна чашка кофе» — не сумма
    const v = seqValue(m);
    return v.value ? String(Math.round(v.value * 100) / 100) : m;
  });
  return s.replace(/\s+/g, " ").trim();
}
const INCOME_RX = /^(\+|плюс(?![а-я])|доход|зарплат|зп(?![а-я])|аванс|получил|получила|пришл[оаи]|поступлени|кэшб[эе]к|вернули|возврат|премия|бонус|дивиденд)/i;
const FILLER_RX = /^(я\s+)?(потратил[аи]?|купил[аи]?|заплатил[аи]?|оплатил[аи]?|расход[ы]?|трата)\s+((на|за)\s+)?/i;
export function parseOne(seg) {
  const s = String(seg || "").trim();
  const re = /([+-]?)(\d+(?:[.,]\d+)?)\s*(к|k|тыс\.?|т)?(?![а-яa-z\d])/gi;
  let best = null, m;
  while ((m = re.exec(s))) {
    let v = parseFloat(m[2].replace(",", "."));
    if (m[3]) v *= 1000;
    if (v > 0 && (!best || v > best.v)) best = { v, m, idx: m.index, len: m[0].length };
  }
  if (!best) return null;
  let desc = (s.slice(0, best.idx) + " " + s.slice(best.idx + best.len)).replace(/[,.;:!?«»"]+/g, " ").replace(/\s+/g, " ").trim();
  const income = best.m[1] === "+" || INCOME_RX.test(desc) || INCOME_RX.test(s);
  desc = desc.replace(/^плюс\s+/i, "").replace(FILLER_RX, "").trim();
  return { amount: Math.round(best.v * 100) / 100, desc, type: income ? "income" : "expense" };
}
// одно сообщение может содержать несколько записей: «такси 2500, продукты 12000 и кофе 800»
export function parseText(text) {
  const s = normalizeText(text);
  // режем по запятым, точкам и «и»; куски без суммы приклеиваем к соседней сумме («Такси, 2500» — одна запись)
  const parts = s.split(/(\s*(?:[;\n]|[,.](?=\s)|\s+и\s+|\s+а\s+ещ[её]\s+)\s*)/i); // текст, разделитель, текст, …
  const groups = [];
  let cur = "";
  for (let i = 0; i < parts.length; i += 2) {
    const piece = parts[i] || "", sep = parts[i + 1] || "";
    cur += piece;
    if (/\d/.test(piece)) { groups.push({ text: cur, sep }); cur = ""; } else cur += sep;
  }
  if (cur.trim()) { if (groups.length) { const g = groups[groups.length - 1]; g.text += g.sep + cur; } else groups.push({ text: cur }); }
  return groups.map((g) => parseOne(g.text)).filter(Boolean).slice(0, 10);
}

// ---------- бот ----------
export function makeBot({ token, sa, guess = () => "", stt = null }) {
  const PROJECT = sa.project_id;
  const ROOT = `projects/${PROJECT}/databases/(default)/documents`;
  const API = `https://firestore.googleapis.com/v1/${ROOT}`;
  const TG = `https://api.telegram.org/bot${token}`;
  let access = null, accessExp = 0, keyP = null;

  async function auth() {
    if (access && Date.now() < accessExp) return access;
    if (!keyP) {
      const der = Uint8Array.from(atob(sa.private_key.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "")), (c) => c.charCodeAt(0));
      keyP = crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
    }
    const now = Math.floor(Date.now() / 1000);
    const enc64 = (o) => b64url(utf8(JSON.stringify(o)));
    const unsigned = enc64({ alg: "RS256", typ: "JWT" }) + "." + enc64({ iss: sa.client_email, scope: "https://www.googleapis.com/auth/datastore", aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 });
    const sig = new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", await keyP, utf8(unsigned)));
    const r = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: unsigned + "." + b64url(sig) }) });
    const j = await r.json();
    if (!j.access_token) throw new Error("Не удалось войти в Firebase: " + (j.error || r.status));
    access = j.access_token; accessExp = Date.now() + 50 * 60e3;
    return access;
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
  async function req(method, url, body) {
    const r = await fetch(url, { method, headers: { authorization: "Bearer " + await auth(), "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    if (r.status === 404) return null;
    const j = await r.json();
    if (!r.ok) { const e = new Error(`Firestore ${r.status}: ${((j.error && j.error.message) || "").slice(0, 120)}`); e.status = r.status; throw e; }
    return j;
  }
  const getDoc = async (path) => { const j = await req("GET", `${API}/${path}`); return j ? docOf(j) : null; };
  async function list(path) {
    const out = []; let pt = "";
    do {
      const j = await req("GET", `${API}/${path}?pageSize=300${pt ? "&pageToken=" + encodeURIComponent(pt) : ""}`);
      if (!j) break;
      (j.documents || []).forEach((d) => out.push(docOf(d)));
      pt = j.nextPageToken || "";
    } while (pt);
    return out;
  }
  // updates: [[["chats", "777"], value], [["offset"], 5]]; value undefined — удалить поле
  async function patch(path, updates) {
    const q = (seg) => /^[A-Za-z_][A-Za-z_0-9]*$/.test(seg) ? seg : "`" + String(seg).replace(/[`\\]/g, "") + "`";
    const root = {};
    for (const [fp, v] of updates) {
      if (v === undefined) continue;
      let node = root;
      fp.slice(0, -1).forEach((k) => { node = node[k] = node[k] && typeof node[k] === "object" && !Array.isArray(node[k]) ? node[k] : {}; });
      node[fp[fp.length - 1]] = v;
    }
    const mask = updates.map(([fp]) => "updateMask.fieldPaths=" + encodeURIComponent(fp.map(q).join("."))).join("&");
    return req("PATCH", `${API}/${path}?${mask}`, { fields: enc(root).mapValue.fields });
  }
  const setFields = (path, obj) => patch(path, Object.entries(obj).map(([k, v]) => [[k], v]));
  async function txBetween(uid, from, to) {
    const j = await req("POST", `${API}/users/${uid}:runQuery`, { structuredQuery: { from: [{ collectionId: "transactions" }], where: { compositeFilter: { op: "AND", filters: [
      { fieldFilter: { field: { fieldPath: "date" }, op: "GREATER_THAN_OR_EQUAL", value: { stringValue: from } } },
      { fieldFilter: { field: { fieldPath: "date" }, op: "LESS_THAN_OR_EQUAL", value: { stringValue: to } } }] } } } });
    return (j || []).filter((x) => x.document).map((x) => docOf(x.document));
  }
  // записи + изменение остатка счёта одним атомарным запросом; повтор того же сообщения не создаст дубль
  async function addTxs(uid, items, accId) {
    const writes = items.map(({ id, tx }) => ({ update: { name: `${ROOT}/users/${uid}/transactions/${id}`, fields: enc(tx).mapValue.fields }, currentDocument: { exists: false } }));
    const delta = items.reduce((a, { tx }) => a + (tx.type === "income" ? tx.amount : -tx.amount), 0);
    if (accId && delta) writes.push({ transform: { document: `${ROOT}/users/${uid}/accounts/${accId}`, fieldTransforms: [{ fieldPath: "balance", increment: enc(delta) }] } });
    try { await req("POST", `https://firestore.googleapis.com/v1/${ROOT}:commit`, { writes }); return true; }
    catch (e) { if (e.status === 409) return false; throw e; }
  }

  // ---------- Telegram ----------
  async function tg(method, body) {
    const r = await fetch(`${TG}/${method}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body || {}) });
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
  async function download(fileId) {
    const f = await tg("getFile", { file_id: fileId });
    if (!f.ok || !f.result || !f.result.file_path) throw new Error("getFile");
    const r = await fetch(`https://api.telegram.org/file/bot${token}/${f.result.file_path}`);
    if (!r.ok) throw new Error("download " + r.status);
    return new Uint8Array(await r.arrayBuffer());
  }

  // ---------- состояние бота: какие чаты к каким бюджетам привязаны ----------
  const loadState = async () => (await getDoc("bot/state")) || {};
  const linkChat = (chat, uid) => patch("bot/state", [[["chats", chat], uid]]);
  const unlinkChat = (chat) => patch("bot/state", [[["chats", chat], undefined]]);

  const sumBy = (arr, type, cur) => arr.filter((t) => t.type === type).reduce((a, t) => a + ((t.currency || cur) === cur ? t.amount || 0 : 0), 0);
  const LINK_HINT = "Чтобы подключить бюджет: откройте «Мои финансы» → Ещё → Профиль → Telegram-бот → «Получить код» и отправьте сюда /start КОД.";
  const HELP = "Как записывать:\n• текстом: «такси 2500», «обед 3,5к», «+500000 зарплата» (плюс — доход)\n• голосом: «такси две тысячи пятьсот», «продукты двенадцать тысяч»\n• несколько сразу: «такси 2500, кофе 900 и хлеб 400»\nКатегорию подберу сам; если не пойму — запись попадёт в «без категории».\n/report — итоги месяца\n/today — за сегодня\n/stop — отключить бота";

  // ---------- одно входящее сообщение ----------
  async function handleUpdate(u) {
    const msg = u && u.message;
    if (!msg || !msg.chat) return { kind: "skip" };
    const chat = String(msg.chat.id);
    const voice = msg.voice || msg.audio || null;
    let text = (msg.text || msg.caption || "").trim();
    if (!text && !voice) return { kind: "skip" };
    const state = await loadState();

    const start = text.match(/^\/start\s+(\d{6})$/);
    if (start) {
      const fails = state.fails || {};
      const f = fails[chat] && fails[chat].d === today() ? fails[chat] : { d: today(), n: 0 };
      if (f.n >= 5) { await send(chat, "Слишком много попыток. Попробуйте завтра."); return { kind: "blocked" }; }
      let ok = null;
      for (const usr of await list("users")) {
        const tgs = await getDoc(`users/${usr.id}/settings/telegram`);
        if (tgs && String(tgs.code) === start[1] && tgs.codeAt && Date.now() - Date.parse(tgs.codeAt) < 864e5) { ok = usr; break; }
      }
      if (!ok) {
        await patch("bot/state", [[["fails", chat], { d: today(), n: f.n + 1 }]]);
        await send(chat, "Код не найден или устарел. В приложении: Ещё → Профиль → Telegram-бот → «Получить код» — и отправьте /start с новым кодом.");
        return { kind: "badcode" };
      }
      await setFields(`users/${ok.id}/settings/telegram`, { chatId: chat, linkedAt: new Date().toISOString(), code: null, name: [msg.from && msg.from.first_name, msg.from && msg.from.last_name].filter(Boolean).join(" ") });
      await linkChat(chat, ok.id);
      await send(chat, `✓ Подключено: ${ok.name || ok.email || "ваш бюджет"}.\n\n${HELP}`);
      return { kind: "linked" };
    }

    const uid = (state.chats || {})[chat];
    if (!uid) { await send(chat, LINK_HINT); return { kind: "stranger" }; }
    const tgs = (await getDoc(`users/${uid}/settings/telegram`)) || {};
    if (tgs.chatId !== chat) { await unlinkChat(chat); await send(chat, "Бот отключён в приложении. Подключить снова: Ещё → Профиль → Telegram-бот."); return { kind: "unlinked" }; }
    const prof = (await getDoc(`users/${uid}`)) || {};
    const cur = prof.baseCurrency || "KZT";

    if (/^\/(help|start)$/.test(text)) { await send(chat, HELP); return { kind: "help" }; }
    if (text === "/stop") { await unlinkChat(chat); await setFields(`users/${uid}/settings/telegram`, { chatId: null }); await send(chat, "Бот отключён. Подключить снова: Ещё → Профиль → Telegram-бот."); return { kind: "stop" }; }
    if (/^\/(report|отчет|отчёт)$/i.test(text)) {
      const t = today(), l0 = await txBetween(uid, t.slice(0, 7) + "-01", t);
      await send(chat, `📊 ${MONTHS[+t.slice(5, 7) - 1]}, по ${dayWord(t)}\nДоходы: ${fmt(sumBy(l0, "income", cur), cur)}\nРасходы: ${fmt(sumBy(l0, "expense", cur), cur)}`);
      return { kind: "report" };
    }
    if (text === "/today") { const t = today(), l0 = await txBetween(uid, t, t); await send(chat, `Сегодня: расходы ${fmt(sumBy(l0, "expense", cur), cur)}, доходы ${fmt(sumBy(l0, "income", cur), cur)}`); return { kind: "today" }; }

    let heard = "";
    if (voice) {
      if (!stt) { await send(chat, "Голосовые пока не распознаю — напишите текстом, например «такси 2500». (Можно нажать микрофон на клавиатуре телефона — он сам превратит речь в текст.)"); return { kind: "novoice" }; }
      if ((voice.duration || 0) > 90) { await send(chat, "Слишком длинное голосовое — до полутора минут, пожалуйста."); return { kind: "toolong" }; }
      try { heard = (await stt(await download(voice.file_id), voice.mime_type || "audio/ogg")) || ""; }
      catch (e) { await send(chat, "Не получилось распознать голосовое. Попробуйте ещё раз или напишите текстом."); return { kind: "sttfail" }; }
      heard = heard.replace(/\s+/g, " ").trim();
      if (!heard) { await send(chat, "Не расслышал. Скажите, например: «такси две тысячи пятьсот»."); return { kind: "sttempty" }; }
      text = heard;
    }
    const entries = parseText(text);
    if (!entries.length) {
      await send(chat, (heard ? `🎤 «${heard}»\n` : "") + "Не нашёл сумму. Пример: «такси 2500»" + (heard ? " или голосом: «такси две тысячи пятьсот»." : " или «+500000 зарплата»."));
      return { kind: "nosum", voice: !!voice };
    }
    const merch = (await getDoc(`users/${uid}/settings/merchants`)) || {};
    const acc = tgs.accountId ? await getDoc(`users/${uid}/accounts/${tgs.accountId}`) : null;
    const txCur = acc ? acc.currency || cur : cur;
    const items = entries.map((p, i) => {
      let cat = "";
      try { cat = guess(p.desc, p.type, merch.map || {}) || ""; } catch (e) { cat = ""; }
      return { p, cat, id: `tg_${chat.replace(/[^0-9-]/g, "")}_${msg.message_id || u.update_id}_${i}`,
        tx: { type: p.type, amount: p.amount, currency: txCur, date: today(), category: cat, accountId: acc ? acc.id : null, toAccountId: null, toAmount: null,
          note: (p.desc || heard || "").slice(0, 200), src: voice ? "telegram-voice" : "telegram", ts: Date.now() + i, createdAt: new Date(), createdBy: uid } };
    });
    const fresh = await addTxs(uid, items, acc ? acc.id : null);
    if (!fresh) return { kind: "duplicate" };
    const lines = items.map(({ p, cat }) => `✓ ${p.type === "income" ? "Доход" : "Расход"} ${fmt(p.amount, txCur)}${cat ? " · " + cat : " · без категории"}${p.desc ? " · " + p.desc : ""}`);
    const tail = (items.some((x) => !x.cat) ? "\nБез категории — разберите в приложении." : "") + (acc ? `\nСчёт: ${acc.name}` : "");
    await send(chat, (heard ? `🎤 «${heard}»\n` : "") + lines.join("\n") + tail);
    return { kind: "recorded", count: items.length, voice: !!voice };
  }

  // ---------- утренние напоминания и отчёты ----------
  async function monthReport(uid, prof) {
    const cur = prof.baseCurrency || "KZT";
    const d = nowLocal(), y = d.getUTCFullYear(), m = d.getUTCMonth();
    const from = ymd(new Date(Date.UTC(y, m - 1, 1))), to = ymd(new Date(Date.UTC(y, m, 0))), mid = from.slice(0, 7);
    const arr = await txBetween(uid, from, to);
    const inc = sumBy(arr, "income", cur), exp = sumBy(arr, "expense", cur);
    const byCat = {};
    for (const t of arr) if (t.type === "expense" && (t.currency || cur) === cur) byCat[t.category || "Без категории"] = (byCat[t.category || "Без категории"] || 0) + t.amount;
    const top = Object.entries(byCat).sort((a, b) => b[1] - a[1]).slice(0, 5);
    const lines = [`📊 Итоги за ${MONTHS[(m + 11) % 12]}`, `Доходы: ${fmt(inc, cur)}`, `Расходы: ${fmt(exp, cur)}`, `${inc - exp >= 0 ? "Отложено" : "Перерасход"}: ${fmt(Math.abs(inc - exp), cur)}`];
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
  async function reminders(uid) {
    const t = today(), tm = addDays(t, 1), y = +t.slice(0, 4), m = +t.slice(5, 7) - 1, mid = t.slice(0, 7);
    const out = [];
    const [liabs, recs, monthTx] = await Promise.all([list(`users/${uid}/liabilities`), list(`users/${uid}/recurring`), txBetween(uid, mid + "-01", t)]);
    for (const l of liabs) {
      if (!l.paymentDay || !(l.balance > 0) || recs.some((x) => x.liabId === l.id && x.active !== false)) continue;
      const due = dueDate(y, m, l.paymentDay);
      if ((due === t || due === tm) && !monthTx.some((x) => x.liabId === l.id && !x.early)) out.push(`💳 ${l.name}: платёж ${l.monthlyPayment ? fmt(l.monthlyPayment, l.currency) : ""} ${due === t ? "сегодня" : "завтра"}`);
    }
    for (const x of recs) {
      if (x.active === false) continue;
      const due = dueDate(y, m, x.day);
      if (due === t || due === tm) out.push(`🔁 ${x.name}: ${fmt(x.amount, x.currency)} ${due === t ? "сегодня" : "завтра"}${x.auto ? " — запишется сам" : " — подтвердите в приложении"}`);
    }
    const last = dueDate(y, m, 31);
    if (daysBetween(t, last) <= 3) {
      const next = ymd(new Date(Date.UTC(y, m + 1, 1))).slice(0, 7);
      const p = await getDoc(`users/${uid}/plans/${next}`);
      if (!p || p.status !== "approved") out.push(`📅 План на ${MONTHS[(m + 1) % 12]}: ${p ? "утвердите" : "составьте"} до ${dayWord(last)}`);
    }
    for (const [md, title] of [["04-01", "налог на транспорт"], ["09-15", "декларация 270.00 (если продавали жильё)"], ["09-25", "оплата ИПН с продажи"], ["10-01", "налог на имущество"]]) {
      const d = `${y}-${md}`, left = daysBetween(t, d);
      if (left === 14 || left === 3 || left === 0) out.push(`🧾 ${dayWord(d)} — ${title}${left ? `, осталось ${left} дн.` : ", сегодня последний день"}`);
    }
    return out;
  }
  // каждому подключённому: утренние напоминания и 1-го числа отчёт за месяц
  async function daily() {
    const state = await loadState(), t0 = today();
    if (state.lastDaily === t0) return { sent: 0, skipped: true };
    await setFields("bot/state", { lastDaily: t0 });
    let sent = 0;
    for (const [chat, uid] of Object.entries(state.chats || {})) {
      try {
        const tgs = (await getDoc(`users/${uid}/settings/telegram`)) || {};
        if (tgs.chatId !== chat) { await unlinkChat(chat); continue; }
        const nf = tgs.notify || {};
        if (nf.daily !== false) { const r = await reminders(uid); if (r.length) { await send(chat, "Доброе утро! На сегодня:\n" + r.join("\n")); sent++; } }
        if (nf.monthly !== false && t0.endsWith("-01")) { await send(chat, await monthReport(uid, (await getDoc(`users/${uid}`)) || {})); sent++; }
      } catch (e) { console.log("Ошибка утренней рассылки одному пользователю:", String(e.message || e).slice(0, 100)); }
    }
    return { sent };
  }
  // копия данных раз в неделю — по понедельникам (или позже, если запуск в понедельник пропал)
  async function weeklyBackup() {
    const state = await loadState(), t0 = today(), loc = nowLocal();
    if (loc.getUTCHours() < 9 || state.lastBackup === t0) return { sent: 0 };
    const due = loc.getUTCDay() === 1 || (state.lastBackup && daysBetween(state.lastBackup, t0) >= 8);
    if (!due) return { sent: 0 };
    await setFields("bot/state", { lastBackup: t0 });
    let sent = 0;
    for (const [chat, uid] of Object.entries(state.chats || {})) {
      try {
        const tgs = (await getDoc(`users/${uid}/settings/telegram`)) || {};
        if (tgs.chatId !== chat || (tgs.notify || {}).backup === false) continue;
        const prof = (await getDoc(`users/${uid}`)) || {};
        const out = { app: "moi-finansy", at: new Date().toISOString(), user: prof.email || "", uid };
        for (const c of ["accounts", "assets", "liabilities", "goals", "transactions", "plans", "targets", "recurring", "snapshots", "settings"]) out[c] = await list(`users/${uid}/${c}`);
        await sendFile(chat, `moi-finansy-${t0}.json`, JSON.stringify(out, null, 1), "💾 Еженедельная копия ваших данных. Сохраните файл — он пригодится, если что-то пойдёт не так.");
        sent++;
      } catch (e) { console.log("Ошибка копии одному пользователю:", String(e.message || e).slice(0, 100)); }
    }
    return { sent };
  }

  return { auth, tg, send, getDoc, list, patch, setFields, loadState, handleUpdate, daily, weeklyBackup, monthReport, reminders };
}
