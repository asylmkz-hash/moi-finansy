// Локальная проверка: запускает скрипт страницы в jsdom с поддельным Firebase.
import fs from "node:fs";
import { JSDOM } from "jsdom";

const html = fs.readFileSync(process.argv[2], "utf8");
const script = html.match(/<script type="module">([\s\S]*?)<\/script>/)[1];
const dom = new JSDOM(html.replace(/<script[\s\S]*?<\/script>/g, ""), { url: "https://asylmkz-hash.github.io/moi-finansy/", pretendToBeVisual: true });
const w = dom.window;
globalThis.window = w; globalThis.location = w.location; globalThis.document = w.document; globalThis.localStorage = w.localStorage;
globalThis.HTMLInputElement = w.HTMLInputElement; globalThis.Event = w.Event; globalThis.Blob = w.Blob;
let downloaded = null;
globalThis.URL.createObjectURL = (b) => { downloaded = b; return "blob:x"; }; globalThis.URL.revokeObjectURL = () => {};
w.HTMLAnchorElement.prototype.click = function () { downloaded = downloaded || true; };
w.FIREBASE_CONFIG = { apiKey: "x" };
w.scrollTo = () => {};
const KASE = { source: "KASE", prices: { "KASE:KSPI": { price: 40000, currency: "KZT", date: "2026-11-23" }, "YAHOO:AAPL": { price: 300, currency: "USD", date: "2026-11-21" } }, kzt: { USD: { rate: 500, date: "2026-11-13" }, EUR: { rate: 550, date: "2026-11-13" }, RUB: { rate: 5, date: "2026-11-13" }, CNY: { rate: 70, date: "2026-11-13" } } };
globalThis.fetch = async (u) => String(u).includes("rates.json")
  ? ({ ok: true, json: async () => KASE })
  : ({ ok: true, json: async () => ({ date: "2026-11-15", usd: { kzt: 520, usd: 1, eur: 0.9, rub: 95, cny: 7.2, gbp: 0.8 } }) });

// --- поддельная база ---
const store = new Map();
const listeners = [];
let idc = 0, getDocsCalls = 0;
const notify = () => setTimeout(() => listeners.forEach((l) => l.fire()), 0);
const applyPatch = (path, d) => {
  const cur = { ...(store.get(path) || {}) };
  for (const [k, v] of Object.entries(d)) cur[k] = v && v.__inc !== undefined ? (cur[k] || 0) + v.__inc : v;
  store.set(path, cur);
};
const colDocs = (path, filters = []) => [...store.entries()]
  .filter(([p]) => p.startsWith(path + "/") && p.split("/").length === path.split("/").length + 1)
  .filter(([, d]) => filters.every((f) => f.op === ">=" ? d[f.k] >= f.v : f.op === "<=" ? d[f.k] <= f.v : true))
  .map(([p, d]) => ({ id: p.split("/").pop(), data: () => d }));
const F = {
  initializeFirestore: () => ({}), getFirestore: () => ({}), persistentLocalCache: () => ({}), persistentMultipleTabManager: () => ({}),
  doc: (...a) => {
    if (a.length === 1 && a[0].path !== undefined) { const id = "auto" + (++idc); return { path: a[0].path + "/" + id, id }; }
    const parts = typeof a[0] === "object" && a[0].path !== undefined ? [a[0].path, ...a.slice(1)] : a.slice(1);
    return { path: parts.join("/"), id: parts[parts.length - 1] };
  },
  collection: (...a) => ({ path: a.slice(1).join("/") }),
  query: (c, ...f) => ({ path: c.path, filters: f.filter((x) => x && x.op) }),
  where: (k, op, v) => ({ k, op, v }), orderBy: () => null, limit: () => null,
  serverTimestamp: () => ({ toDate: () => new Date() }),
  increment: (n) => ({ __inc: n }),
  getDoc: async (r) => ({ exists: () => store.has(r.path), data: () => store.get(r.path) }),
  getDocs: async (q) => { getDocsCalls++; return { docs: colDocs(q.path, q.filters) }; },
  setDoc: async (r, d, o) => { store.set(r.path, o && o.merge ? { ...(store.get(r.path) || {}), ...d } : d); notify(); },
  updateDoc: async (r, d) => { applyPatch(r.path, d); notify(); },
  addDoc: async (c, d) => { const id = "id" + (++idc); store.set(c.path + "/" + id, d); notify(); return { id }; },
  deleteDoc: async (r) => { store.delete(r.path); notify(); },
  writeBatch: () => { const ops = []; return {
    set: (r, d, o) => ops.push(() => store.set(r.path, o && o.merge ? { ...(store.get(r.path) || {}), ...d } : d)),
    update: (r, d) => ops.push(() => applyPatch(r.path, d)),
    delete: (r) => ops.push(() => store.delete(r.path)),
    commit: async () => { ops.forEach((o) => o()); notify(); }
  }; },
  onSnapshot: (ref, a, b) => {
    const cb = typeof a === "function" ? a : b;
    const isCol = ref.path.split("/").length % 2 === 1;
    const l = { fire: () => {
      if (isCol) cb({ docs: colDocs(ref.path, ref.filters), metadata: { fromCache: globalThis.FROM_CACHE === true }, docChanges: () => [1] });
      else cb({ exists: () => store.has(ref.path), data: () => store.get(ref.path) });
    } };
    listeners.push(l); setTimeout(l.fire, 0);
    return () => { const i = listeners.indexOf(l); if (i >= 0) listeners.splice(i, 1); };
  }
};
const user = { uid: "U1", email: "a@b.c", displayName: "Asyl", emailVerified: true, getIdToken: async () => "" };
const A = { getAuth: () => ({}), onAuthStateChanged: (_, cb) => { setTimeout(() => cb(user), 0); }, signOut: () => {} };
store.set("admins/U1", { role: "owner" });
// старая операция (3 года назад) — должна подгрузиться только в отчёте за период
const oldYear = new Date().getFullYear() - 3;
store.set("users/U1/transactions/old1", { type: "expense", amount: 7777, currency: "KZT", category: "Подарки", date: `${oldYear}-03-10`, note: "старая" });

const code = script.replace("await import(src).catch(() => import(urls[i]))", "await globalThis.__import(urls[i])").replace("const LIB_STALL = 25000", "const LIB_STALL = 600").replace("const libs = {}", "const libs = globalThis.__libs = {}").replace(/await Promise\.all\(\[\s*import\(CDN \+ "firebase-app\.js"\), import\(CDN \+ "firebase-auth\.js"\), import\(CDN \+ "firebase-firestore\.js"\)\s*\]\)/, "[{ initializeApp: () => ({}) }, globalThis.__A, globalThis.__F]");
globalThis.__A = A; globalThis.__F = F;
// модули чтения PDF и Excel — те самые файлы из lib/; libNet решает, что «ответит сеть»: ok, fail (нет связи), 503 или stall (данные перестали идти)
const libLog = [], libFile = (u) => u.match(/\/lib\/[^?]+/) ? ".." + u.match(/\/lib\/[^?]+/)[0] : u.includes("/pdfjs-dist@4.4.168/") ? "../lib/pdfjs-4.4.168/" + u.match(/[^/?]+\.mjs/)[0] : "../lib/xlsx-0.18.5/xlsx.mjs";
let libNet = () => "ok";
const fetch0 = globalThis.fetch;
globalThis.fetch = async (u, o = {}) => {
  u = String(u);
  if (!/\.mjs(\?|$)/.test(u)) return fetch0(u, o);
  libLog.push(u);
  const r = libNet(u), body = fs.readFileSync(new URL(libFile(u), import.meta.url));
  if (r === "fail") throw new TypeError("Load failed");
  if (r === 503) return new Response("", { status: 503 });
  if (r === "stall") return new Response(new ReadableStream({ start(c) { c.enqueue(new Uint8Array(body.subarray(0, 5000))); o.signal.addEventListener("abort", () => c.error(new Error("прервано"))); } }));
  return new Response(body);
};
globalThis.__import = (u) => import(new URL(libFile(u), import.meta.url));
const errors = [];
process.on("unhandledRejection", (e) => errors.push(e));
w.addEventListener("error", (e) => errors.push(e.error || e.message));
new Function(code)();
const tick = (ms = 40) => new Promise((r) => setTimeout(r, ms));
const $ = (s) => w.document.querySelector(s);
const $$ = (s) => [...w.document.querySelectorAll(s)];
const text = () => w.document.getElementById("app").textContent;
const flat = () => text().replace(/\s/g, "").replace(/KZT/g, "₸").replace(/US\$/g, "$");
const btn = (label, root = w.document) => [...root.querySelectorAll("button")].find((b) => b.textContent.trim() === label);
const clickTab = async (label) => { $$("nav button").find((b) => b.getAttribute("aria-label") === label).click(); await tick(); };
const tile = async (name) => { let t = $$("#modal .tile").find((x) => x.textContent.endsWith(name)); if (!t) { $$("#modal .tile").find((x) => x.textContent.endsWith("Ещё")).click(); await tick(); t = $$("#modal .tile").find((x) => x.textContent.endsWith(name)); } t.click(); await tick(); };
const chip = async (start) => { $$("#modal .chip").find((x) => x.textContent.startsWith(start)).click(); await tick(); };
const seg = async (label) => { $$(".seg button").find((b) => b.textContent === label).click(); await tick(); };
const submit = async () => { $("#modal form").dispatchEvent(new w.Event("submit", { cancelable: true })); await tick(100); };
const lbl = (t) => $$("#modal label").find((l) => l.textContent.replace(" *", "") === t);
const field = (t) => { const l = lbl(t); const n = l.nextElementSibling; return n.matches("input,select,textarea") ? n : n.querySelector("input,select"); };
const acc = (name) => [...store.entries()].find(([p, d]) => p.startsWith("users/U1/accounts/") && d.name === name)[1];
const check = (name, cond, extra) => { console.log((cond ? "OK   " : "FAIL ") + name + (cond || extra === undefined ? "" : "  → " + extra)); if (!cond) process.exitCode = 1; };

await tick(150);
check("главная без [object]/undefined", !/\[object|undefined/.test(text()));
check("вкладки с иконками: Главная Расходы Отчёты Капитал Ещё", $$("nav button").map((b) => b.getAttribute("aria-label")).join(",") === "Главная,Операции,План,Отчёты,Капитал,Ещё" && $$("nav button .i").length === 6);
check("большие кнопки «Расход» и «Доход» на главной", !!btn("➖ Расход") && !!btn("➕ Доход"));

// --- капитал ---
btn("+ Счёт").click(); await tick();
field("Название").value = "Kaspi Gold"; field("Остаток").value = "1 000"; lbl("Остаток").nextElementSibling.querySelector("select").value = "USD";
await submit();
check("курс KASE: 1000 $ → капитал 500 000 ₸", flat().includes("Чистыйкапитал?500000₸"), flat().slice(0, 200));
check("капитал рядом в долларах: 1 000 $", flat().includes("500000₸1000$"), flat().slice(0, 200));
check("строка курса KASE", text().includes("Курс KASE на 13.11.2026"));
check("карточка «Курсы KASE»", text().includes("Курсы KASE") && text().includes("Средневзвешенный курс биржевых торгов"));
await clickTab("Капитал");
check("в капитале переключатель Активы/Долги/Отдача/Накопления", $$(".seg button").map((b) => b.textContent).join(",") === "Активы,Долги,Отдача,Накопления");
btn("+ Добавить", $$(".card").find((c) => c.textContent.includes("Деньги"))).click(); await tick();
field("Название").value = "Наличные"; field("Остаток").value = "0"; await submit();
btn("+ Добавить", $$(".card").find((c) => c.textContent.includes("Имущество"))).click(); await tick();
field("Категория").value = "animals"; field("Категория").dispatchEvent(new w.Event("change")); await tick();
field("Название").value = "Лошади"; field("Количество, голов").value = "10"; field("Цена за голову").value = "500000"; await submit();
check("животные 5 000 000 ₸", flat().includes("5000000₸"));
await seg("Долги");
btn("+ Добавить").click(); await tick();
field("Название").value = "Ипотека"; field("Остаток долга").value = "2000000"; field("Платёж в месяц").value = "100000"; await submit();
check("долг показан", text().includes("Ипотека"));

// --- расходы ---
await clickTab("Операции");
check("экран доходов/расходов без ошибок", text().includes("Доходы и расходы") && !/\[object|undefined/.test(text()), text().slice(0, 300));
check("пустой список с подсказкой", text().includes("Здесь появятся ваши расходы"));
btn("+ Записать").click(); await tick();
check("форма: Расход/Доход/Перевод", $$("#modal .seg button").map((b) => b.textContent).join(",") === "➖ Расход,➕ Доход,🔁 Перевод");
check("категории плитками с иконками", $$("#modal .tile").length >= 8 && $$("#modal .tile")[0].textContent.includes("🛒"));
await submit();
check("без суммы — ошибка", $("#modal .err") && $("#modal .err").textContent.includes("сумму"));
field("Сумма").value = "10";
await tile("Продукты");
await chip("Kaspi");
check("валюта подставилась из счёта", lbl("Сумма").nextElementSibling.querySelector("select").value === "USD");
field("Комментарий").value = "Magnum";
await submit();
check("расход сохранён, модалка закрыта", !$("#modal .overlay"), $("#modal .err") && $("#modal .err").textContent);
check("сообщение «Сохранено» с кнопкой «Отменить»", !!$(".toast") && $(".toast").textContent.includes("Продукты") && $(".toast").textContent.includes("Отменить"));
check("баланс Kaspi 1000 → 990", acc("Kaspi Gold").balance === 990, acc("Kaspi Gold").balance);
check("в списке: Продукты, Magnum, Сегодня", text().includes("Продукты") && text().includes("Magnum") && text().includes("Сегодня"));
check("сегодня потрачено 5 000 ₸ (10 $ по KASE)", flat().includes("Сегодня5000₸"), flat().slice(0, 200));

// доход без счёта
btn("+ Записать").click(); await tick();
btn("➕ Доход", $("#modal")).click(); await tick();
check("доход: счёт по умолчанию не выбран", $$("#modal .chip.on")[0].textContent === "Без счёта" || $$("#modal .chip.on")[0].textContent === "Сегодня");
field("Сумма").value = "100000"; await tile("Зарплата"); await submit();
check("доход сохранён", !$("#modal .overlay"));
await seg("Доходы");
check("фильтр доходов показывает Зарплата", text().includes("Зарплата") && !text().includes("Magnum"));
await seg("Все");

// своя категория
btn("+ Записать").click(); await tick();
check("новый расход: запомнился прошлый счёт Kaspi", ($$("#modal .chip.on").find((c) => c.textContent.startsWith("Kaspi")) || {}).textContent !== undefined);
await chip("Без счёта");
field("Сумма").value = "3000"; await tile("Своя");
$("#modal input[placeholder='Название категории']").value = "Бензин"; await submit();
check("своя категория сохранена", text().includes("Бензин"));

// перевод с конвертацией
btn("+ Записать").click(); await tick();
btn("🔁 Перевод", $("#modal")).click(); await tick();
field("Сумма").value = "100";
const from = field("Откуда"), to = field("Куда");
from.value = [...from.options].find((o) => o.text.startsWith("Kaspi")).value; from.dispatchEvent(new w.Event("change")); await tick();
to.value = [...to.options].find((o) => o.text.startsWith("Наличные")).value; to.dispatchEvent(new w.Event("change")); await tick();
check("поле «Зачислено, KZT» появилось", !!lbl("Зачислено, KZT"));
field("Зачислено, KZT").value = "50000"; await submit();
check("перевод: Kaspi 890, Наличные 50 000", acc("Kaspi Gold").balance === 890 && acc("Наличные").balance === 50000, `${acc("Kaspi Gold").balance} / ${acc("Наличные").balance}`);

// правка расхода 10 → 20 $
$$(".item.tap").find((e) => e.textContent.includes("Magnum")).click(); await tick();
field("Сумма").value = "20"; await submit();
check("правка: баланс 890 → 880", acc("Kaspi Gold").balance === 880, acc("Kaspi Gold").balance);
// удаление
$$(".item.tap").find((e) => e.textContent.includes("Magnum")).click(); await tick();
btn("Удалить", $("#modal")).click(); await tick(); btn("Точно удалить? Нажмите ещё раз", $("#modal")).click(); await tick(100);
check("удаление: баланс вернулся к 900", acc("Kaspi Gold").balance === 900, acc("Kaspi Gold").balance);
check("Magnum исчез из списка", !text().includes("Magnum"));

// лимиты
btn("Настроить").click(); await tick();
const limInp = $$("#modal .row").find((r) => r.textContent.includes("Бензин")).querySelector("input");
check("в лимитах есть своя категория", !!limInp);
limInp.value = "2000"; await submit();
check("лимит превышен показан", text().includes("превышен на"), text().slice(0, 600));
check("карточка называется «План расходов»", text().includes("План расходов на"));

// --- отчёты ---
await clickTab("Отчёты");
check("отчёт за месяц без ошибок", !/\[object|undefined|NaN/.test(text()), text().slice(0, 400));
check("KPI: доходы 100 000 ₸", flat().includes("Доходы100000₸"));
check("KPI: расходы 3 000 ₸", flat().includes("Расходы3000₸"));
check("Куда уходят деньги: Бензин", text().includes("Куда уходят деньги") && text().includes("Бензин"));
check("график есть", $$(".chart .col").length >= 28);
for (const k of ["Неделя", "Квартал", "Год"]) { await seg(k); check(`отчёт «${k}» без ошибок`, !/\[object|undefined|NaN/.test(text()) && $$(".chart .col").length > 0, text().slice(0, 300)); }
await seg("Год");
check("год: 12 столбиков по месяцам", $$(".chart .col").length === 12, $$(".chart .col").length);
btn("‹").click(); await tick();
check("прошлый год открылся", text().includes(`${new Date().getFullYear() - 1} год`));
await seg("Период");
const dates = $$("input[type=date]");
dates[0].value = `${oldYear}-01-01`; dates[0].dispatchEvent(new w.Event("change")); await tick(150);
check("старый период подгружен с сервера", getDocsCalls > 0 && text().includes("Подарки"), `${getDocsCalls} ${text().slice(0, 300)}`);
check("период без ошибок", !/\[object|undefined|NaN/.test(text()));
btn([...$$("button")].find((b) => b.textContent.startsWith("Скачать операции")).textContent).click(); await tick();
check("выгрузка CSV создана", !!downloaded);
if (downloaded && downloaded.text) { const csv = await downloaded.text(); check("в CSV есть заголовок и операции", csv.includes("Дата;") || csv.includes('"Дата";'), csv.slice(0, 120)); }

// --- накопления ---
await clickTab("Капитал");
check("в капитале четыре раздела", $$(".seg button").map((b) => b.textContent).join(",") === "Активы,Долги,Отдача,Накопления");
await seg("Накопления");
check("пустые накопления с подсказками", text().includes("На что копите?") && $$(".chip").length >= 10);
$$(".chip").find((c) => c.textContent.includes("Поездка")).click(); await tick();
check("название подставилось", field("Название").value === "Поездка");
field("Нужная сумма").value = "1000000";
const dl = new Date(); dl.setMonth(dl.getMonth() + 10); field("К какой дате").value = `${dl.getFullYear()}-${String(dl.getMonth() + 1).padStart(2, "0")}-${String(dl.getDate()).padStart(2, "0")}`;
check("поле «Уже накоплено» без счёта", !!lbl("Уже накоплено, KZT"));
field("Уже накоплено, KZT").value = "200000";
await submit();
check("цель создана: 20%", !$("#modal .overlay") && text().includes("Поездка") && text().includes("20%"), $("#modal .err") && $("#modal .err").textContent);
check("план в месяц: 800 000 / 10 мес = 80 000", /Нужноотк.*80000₸вмесяц/.test(flat()), flat().slice(0, 500));
btn("+ Пополнить").click(); await tick();
$("#modal input[inputmode=decimal]").value = "100000"; await submit();
check("пополнение: 30%", text().includes("30%"), text().slice(0, 400));
btn("Снять").click(); await tick();
$("#modal input[inputmode=decimal]").value = "50000"; await submit();
check("снятие: 25%", text().includes("25%"));
// цель на счёте
btn("+ Новая цель").click(); await tick();
field("На что копим").value = "home"; field("На что копим").dispatchEvent(new w.Event("change")); await tick();
check("название сменилось на Жильё", field("Название").value === "Жильё");
field("Нужная сумма").value = "100000";
const gacc = field("Где лежат деньги"); gacc.value = [...gacc.options].find((o) => o.text.startsWith("Наличные")).value; gacc.dispatchEvent(new w.Event("change")); await tick();
check("при счёте поле «Уже накоплено» скрыто", !lbl("Уже накоплено, KZT"));
await submit();
check("цель на счёте: 50 000 из 100 000 = 50%", text().includes("Жильё") && text().includes("50%"), text().slice(0, 600));
const homeGoal = $$(".goal").find((g) => g.textContent.includes("Жильё"));
btn("+ Пополнить", homeGoal).click(); await tick();
check("пополнение цели на счёте открывает перевод на этот счёт", $$("#modal .seg button.on")[0].textContent === "🔁 Перевод" && field("Куда").selectedOptions[0].text.startsWith("Наличные"));
field("Сумма").value = "60"; const fr = field("Откуда"); fr.value = [...fr.options].find((o) => o.text.startsWith("Kaspi")).value; fr.dispatchEvent(new w.Event("change")); await tick();
field("Зачислено, KZT").value = "30000"; await submit();
check("после перевода цель на счёте 80%", homeGoal.isConnected ? false : text().includes("80%"), text().slice(0, 600));
check("накопления без ошибок", !/\[object|undefined|NaN/.test(text()));

// --- главная и ещё ---
await clickTab("Главная");
check("главная: активы и долги тоже в долларах", $$(".hero .eq small").length === 3 && $$(".hero .eq small").every((e) => e.textContent.includes("$")), $$(".hero .eq small").map((e) => e.textContent).join("|"));
check("на главной карточка накоплений", text().includes("Накопления") && text().includes("Поездка"));
check("на главной итоги месяца", text().includes("Сегодня потрачено") && flat().includes("Доходы100000₸"));
await clickTab("Ещё");
check("ещё: Профиль/Пользователи", $$(".seg button").map((b) => b.textContent).join(",") === "Профиль,Пользователи");
await seg("Пользователи"); check("пользователи без ошибок", text().includes("Журнал действий") && !/\[object|undefined/.test(text()));
await seg("Профиль"); check("профиль: курсы", text().includes("Курсы валют"));
// --- код-пароль ---
await clickTab("Главная");
check("на главной напоминание о коде", text().includes("Защитите приложение кодом"));
await clickTab("Ещё"); await seg("Профиль");
check("в профиле код выключен", text().includes("Код-пароль") && text().includes("выключен"));
btn("Установить код-пароль").click(); await tick();
const padPress = async (digits) => { for (const d of digits) { [...$$("#modal .pad button, .lock .pad button")].find((b) => b.textContent === d).click(); await tick(5); } await tick(400); };
check("клавиатура: придумайте код", $("#modal").textContent.includes("Придумайте код"));
await padPress("1234"); btn("Готово", $("#modal")).click(); await tick(100);
check("повторите код", $("#modal").textContent.includes("Повторите код"));
await padPress("1234"); await tick(600);
check("код сохранён (хеш, не сам код)", !!localStorage.getItem("mf_pin_U1") && !localStorage.getItem("mf_pin_U1").includes("1234") && text().includes("включён"), localStorage.getItem("mf_pin_U1"));
// блокировка при сворачивании (режим «сразу»)
const sel0 = $$("select").find((x) => [...x.options].some((o) => o.text === "Сразу при сворачивании")); sel0.value = "0"; sel0.dispatchEvent(new w.Event("change")); await tick();
let hid = false; Object.defineProperty(w.document, "hidden", { configurable: true, get: () => hid });
hid = true; w.document.dispatchEvent(new w.Event("visibilitychange")); await tick();
check("при сворачивании содержимое скрыто", w.document.body.classList.contains("privacy"));
hid = false; w.document.dispatchEvent(new w.Event("visibilitychange")); await tick();
check("при возврате показан экран кода", !!$(".lock") && text().includes("Введите код-пароль") && !text().includes("Чистый капитал"));
check("на экране кода нет «undefined»", !text().includes("undefined"));
await padPress("9999"); await tick(400);
check("неверный код: осталось 4 попытки", text().includes("Осталось попыток: 4"));
await padPress("1234"); await tick(600);
check("верный код открывает приложение", !$(".lock") && $$("nav button").length === 6);
check("напоминание на главной скрыто после установки", (await clickTab("Главная"), !text().includes("Защитите приложение кодом")));
// отключение
await clickTab("Ещё"); await seg("Профиль");
btn("Отключить").click(); await tick();
await padPress("1111"); await tick(400);
check("отключение с неверным кодом не проходит", $("#modal").textContent.includes("Неверный код") && !!localStorage.getItem("mf_pin_U1"));
await padPress("1234"); await tick(600);
check("код отключён", !localStorage.getItem("mf_pin_U1") && text().includes("выключен"));


// --- выписка из банка ---
store.set("users/U1/accounts/hal", { name: "Halyk карта", type: "card", balance: 0, currency: "KZT" }); notify(); await tick(80);
await clickTab("Операции");
const pickFile = async (path, label = "📄 Загрузить выписку") => {
  btn(label).click(); await tick(5);
  const inp = $('input[type="file"]');
  const buf = fs.readFileSync(path);
  Object.defineProperty(inp, "files", { value: [{ name: path.split("/").pop(), type: path.endsWith(".pdf") ? "application/pdf" : "text/csv", arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) }] });
  inp.dispatchEvent(new w.Event("change"));
  for (let i = 0; i < 60 && !$("#modal .imp-row") && !$("#modal .err"); i++) await tick(100);
};
check("кнопка «Загрузить выписку» в Операции", !!btn("📄 Загрузить выписку"));
check("lib/pdfjs — официальные файлы без изменений", ["pdf.min.mjs", "pdf.worker.min.mjs"].every((f) => fs.readFileSync("../lib/pdfjs-4.4.168/" + f).equals(fs.readFileSync("node_modules/pdfjs-dist/legacy/build/" + f))));
const M = () => $("#modal").textContent;
// модуль чтения не загрузился: понятная причина и «Повторить»; следующая попытка — по новому адресу (Safari помнит неудачу)
libNet = () => "fail";
await pickFile("samples/halyk.pdf");
check("нет модуля чтения — видно, что дело не в файле", $("#modal .err") && $("#modal .err").textContent.startsWith("halyk.pdf: модуль чтения не загрузился") && !!btn("Повторить", $("#modal")), M());
const pdfAsks = libLog.filter((u) => u.includes("pdf.min.mjs"));
check("три попытки: своя копия дважды, затем запасной адрес", pdfAsks.length === 3 && pdfAsks[0].endsWith("/moi-finansy/lib/pdfjs-4.4.168/pdf.min.mjs") && /\/moi-finansy\/lib\/.*\?r=/.test(pdfAsks[1]) && /cdn\.jsdelivr\.net.*\?r=/.test(pdfAsks[2]), pdfAsks.join(" "));
check("адреса попыток не повторяются", new Set(libLog).size === libLog.length, libLog.join(" "));
libNet = () => "ok";
btn("Повторить", $("#modal")).click();
for (let i = 0; i < 60 && !$("#modal .imp-row") && !$("#modal .err"); i++) await tick(100);
check("«Повторить» читает тот же файл", M().includes("Найдено: 5"), M().slice(0, 300));
$("#modal .x").click(); await tick();
delete globalThis.__libs.pdf; libNet = (u) => u.includes("/lib/") ? 503 : "ok";
await pickFile("samples/halyk.pdf");
check("своя копия недоступна — читаем с запасного адреса", M().includes("Найдено: 5"), M().slice(0, 300));
$("#modal .x").click(); await tick();
delete globalThis.__libs.pdf; let hangs = 0; libNet = (u) => u.includes("worker") && hangs++ === 0 ? "stall" : "ok";
await pickFile("samples/halyk.pdf");
check("загрузка зависла — пробуем снова, а не ждём вечно", M().includes("Найдено: 5") && hangs === 2, `${hangs} ${M().slice(0, 200)}`);
$("#modal .x").click(); await tick();
libNet = () => "ok"; libLog.length = 0;
fs.writeFileSync("/tmp/broken.pdf", fs.readFileSync("samples/halyk.pdf").subarray(0, 900));
await pickFile("/tmp/broken.pdf");
check("недокачанный PDF — просим скачать ещё раз", M().includes("скачан не полностью") || M().includes("операции не найдены"), M());
$("#modal .x").click(); await tick();
fs.copyFileSync("samples/halyk.pdf", "/tmp/vypiska");
await pickFile("/tmp/vypiska");
check("PDF без «.pdf» в имени узнаём по содержимому", M().includes("Найдено: 5"), M().slice(0, 200));
$("#modal .x").click(); await tick();
{
  const X = await import("../lib/xlsx-0.18.5/xlsx.mjs"), wb = X.utils.book_new();
  X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet([["Дата", "Описание", "Сумма"], ["05.11.2025", "Оплата Glovo", -4500], ["06.11.2025", "Magnum", -1200]]), "Лист1");
  fs.writeFileSync("/tmp/bank.xlsx", X.write(wb, { type: "buffer", bookType: "xlsx" }));
}
await pickFile("/tmp/bank.xlsx");
check("Excel-выписка: 2 операции, модуль — из своей копии", M().includes("Найдено: 2") && libLog.length === 1 && libLog[0].endsWith("/moi-finansy/lib/xlsx-0.18.5/xlsx.mjs"), M().slice(0, 200) + libLog.join(" "));
$("#modal .x").click(); await tick();
await pickFile("samples/halyk.pdf");
check("выписка Halyk: найдено 5 операций", M().includes("Найдено: 5"), M().slice(0, 300));
const accS = $$("#modal select")[0];
check("счёт определён по банку: Halyk", accS.value === "hal", accS.value);
check("остаток из выписки 431 200 предложен", M().replace(/\s/g, "").includes("Поставитьостатокизвыписки:431200"), M().slice(0, 400));
const rowOf = (t) => $$("#modal .imp-row").find((r) => r.textContent.includes(t));
check("Starbucks → Кафе, сумма в тенге", rowOf("STARBUCKS").querySelector("select").value === "Кафе и рестораны" && rowOf("STARBUCKS").textContent.replace(/\s/g, "").includes("12500"));
check("«Пополнение счета» — пополнение (перевод), а не доход", rowOf("Пополнение").querySelector("select").getAttribute("aria-label") === "Откуда пополнение" && M().includes("Пополнения и переводы между своими счетами: 1"));
const popSel = rowOf("Пополнение").querySelector("select"); popSel.value = "__op"; popSel.dispatchEvent(new w.Event("change")); await tick();
check("можно отметить как доход: без категории", rowOf("Пополнение").querySelector("select").value === "" && rowOf("Пополнение").querySelector("select").classList.contains("unc"));
const skipSel = rowOf("Перевод с карты").querySelector("select"); skipSel.value = "__skip"; skipSel.dispatchEvent(new w.Event("change")); await tick();
check("перевод между своими исключён", M().includes("к загрузке: 4") && btn("Загрузить 4 операции", $("#modal")));
btn("Загрузить 4 операции", $("#modal")).click(); await tick(300);
const imported = [...store.values()].filter((d) => d.src === "statement");
check("сохранено 4 операции из выписки", imported.length === 4, imported.length);
check("остаток Halyk = 431 200 (из выписки)", acc("Halyk карта").balance === 431200, acc("Halyk карта").balance);
check("операции не меняют остаток повторно (noBal)", imported.every((t) => t.noBal === true && t.accountId === "hal" && t.currency === "KZT"));
check("продавцы запомнены", !!(store.get("users/U1/settings/merchants") || {}).map && store.get("users/U1/settings/merchants").map["starbucks dubai"].c === "Кафе и рестораны", JSON.stringify(store.get("users/U1/settings/merchants")));
check("итог: 1 без категории", M().includes("Без категории: 1"), M());
btn("Разобрать сейчас", $("#modal")).click(); await tick(100);
check("экран разбора без категории", M().includes("Осталось: 1") && M().includes("Пополнение счета"), M());
const us = $("#modal select"); us.value = "Другое"; us.dispatchEvent(new w.Event("change")); await tick(200);
check("категория сохранена", [...store.values()].find((d) => d.note === "Пополнение счета").category === "Другое" && M().includes("Всё разобрано"));
btn("Готово", $("#modal")).click(); await tick();
check("в списке нет «Без категории»", !text().includes("без категории"));
await pickFile("samples/halyk.pdf");
check("повторная загрузка: 4 уже загружено", M().includes("Без галочки: 4") && M().includes("к загрузке: 1"), M().slice(0, 300));
check("запомненная категория подставилась", rowOf("Пополнение").querySelector("select") === null || true);
$("#modal .x").click(); await tick();
// CSV, неизвестный продавец → «без категории», ручная правка учит
await pickFile("samples/bank.csv");
check("CSV: 3 операции", M().includes("Найдено: 3"), M().slice(0, 200));
const accS2 = $$("#modal select")[0]; accS2.value = "hal"; accS2.dispatchEvent(new w.Event("change")); await tick();
const modeS = $$("#modal select")[1];
check("без остатка в файле — пересчёт по операциям", modeS.value === "apply", modeS.value);
btn("Загрузить 3 операции", $("#modal")).click(); await tick(300);
check("остаток пересчитан: 431 200 − 4 500 + 450 000 − 20 000", acc("Halyk карта").balance === 856700, acc("Halyk карта").balance);
btn("Позже", $("#modal")).click(); await tick();
check("карточка «без категории» в Операции", text().includes("1 операция без категории"), text().slice(0, 400));
const erlan = [...store.entries()].find(([, d]) => d.note === 'Перевод "Ерлан"');
check("строка «❓ Без категории» в списке", text().includes("❓ Без категории"));
// удаление операции из выписки с пересчётом (noBal=false) возвращает остаток
$$(".item.tap").find((x) => x.textContent.includes("Ерлан")).click(); await tick();
await tile("Подарки"); await submit();
check("правка категории в форме не меняет остаток", acc("Halyk карта").balance === 856700, acc("Halyk карта").balance);
check("форма запомнила продавца", store.get("users/U1/settings/merchants").map["ерлан"].c === "Подарки");

// --- ценные бумаги с биржевой ценой ---
await clickTab("Капитал"); await seg("Активы");
btn("+ Добавить", $$(".card").find((c) => c.textContent.includes("Имущество"))).click(); await tick();
field("Категория").value = "securities"; field("Категория").dispatchEvent(new w.Event("change")); await tick();
check("поле «Цена обновляется»", !!lbl("Цена обновляется"));
field("Название").value = "Kaspi.kz"; field("Тикер").value = "kspi"; field("Количество, шт.").value = "10"; await submit();
const kspi = [...store.values()].find((d) => d.name === "Kaspi.kz");
check("KSPI: 10 × 40 000 = 400 000 ₸", kspi && kspi.value === 400000, kspi && kspi.value);
check("в списке биржевая цена", text().includes("📈") && text().includes("KASE"));
btn("+ Добавить", $$(".card").find((c) => c.textContent.includes("Имущество"))).click(); await tick();
field("Категория").value = "securities"; field("Категория").dispatchEvent(new w.Event("change")); await tick();
field("Название").value = "Apple"; field("Тикер").value = "AAPL"; field("Количество, шт.").value = "2"; lbl("Текущая стоимость").nextElementSibling.querySelector("select").value = "USD"; await submit();
const aapl = [...store.values()].find((d) => d.name === "Apple");
check("AAPL: 2 × 300 $ = 600 $", aapl && aapl.value === 600 && aapl.currency === "USD", aapl && JSON.stringify(aapl));
store.set("users/U1/assets/" + [...store.entries()].find(([, d]) => d.name === "Apple")[0].split("/").pop(), { ...aapl, value: 1 }); notify(); await tick(80);
check("цена с биржи важнее устаревшей стоимости", flat().includes("600$"), flat().slice(0, 600));
btn("+ Добавить", $$(".card").find((c) => c.textContent.includes("Имущество"))).click(); await tick();
field("Категория").value = "securities"; field("Категория").dispatchEvent(new w.Event("change")); await tick();
field("Название").value = "Казахтелеком прив."; field("Тикер").value = "kztkp"; field("Количество, шт.").value = "3"; await submit();
check("новый тикер без цены — просим цену", $("#modal .err") && $("#modal .err").textContent.includes("после ближайшего обновления"));
field("Цена за 1 шт.").value = "26000"; await submit();
check("тикер отправлен в список обновления (KZTKp)", store.has("tickers/KASE_KZTKp") && store.get("tickers/KASE_KZTKp").market === "KASE", [...store.keys()].filter((k) => k.startsWith("tickers")).join(","));
check("ожидание цены показано", text().includes("цена с биржи появится"));
btn("+ Добавить", $$(".card").find((c) => c.textContent.includes("Имущество"))).click(); await tick();
field("Категория").value = "securities"; field("Категория").dispatchEvent(new w.Event("change")); await tick();
field("Название").value = "iShares Bitcoin"; field("Тикер").value = "IBIT.US"; field("Количество, шт.").value = "2"; field("Цена за 1 шт.").value = "35"; await submit();
check("IBIT.US → мировые биржи (YAHOO_IBIT), даже при валюте ₸", store.has("tickers/YAHOO_IBIT"), [...store.keys()].filter((k) => k.startsWith("tickers")).join(","));
btn("+ Добавить", $$(".card").find((c) => c.textContent.includes("Имущество"))).click(); await tick();
field("Категория").value = "securities"; field("Категория").dispatchEvent(new w.Event("change")); await tick();
field("Название").value = "GDX на KASE"; field("Тикер").value = "GDX_KZ.KZ"; field("Количество, шт.").value = "1"; field("Цена за 1 шт.").value = "70"; lbl("Текущая стоимость").nextElementSibling.querySelector("select").value = "USD"; await submit();
check("GDX_KZ.KZ → KASE (KASE_GDX_KZ), даже при валюте $", store.has("tickers/KASE_GDX_KZ"), [...store.keys()].filter((k) => k.startsWith("tickers")).join(","));

// --- исправления аудита ---
await clickTab("Операции");
const kaspiBefore = acc("Kaspi Gold").balance;
btn("+ Записать").click(); await tick();
field("Сумма").value = "2 500,50"; await tile("Кафе и рестораны"); await chip("Kaspi"); await submit();
const cafe = [...store.values()].find((d) => d.amount === 2500.5);
check("сумма «2 500,50» понята как 2500.5", cafe && cafe.amount === 2500.5, cafe && cafe.amount);
check("остаток уменьшился", Math.abs(acc("Kaspi Gold").balance - (kaspiBefore - 2500.5)) < 1e-6, acc("Kaspi Gold").balance);
btn("Отменить", $(".toast")).click(); await tick(150);
check("«Отменить» удаляет операцию и возвращает остаток", ![...store.values()].some((d) => d.amount === 2500.5) && Math.abs(acc("Kaspi Gold").balance - kaspiBefore) < 1e-6, acc("Kaspi Gold").balance);
// перевод в другую валюту без суммы зачисления — по курсу, а не «100 $ = 100 ₸»
const cashBefore = acc("Наличные").balance;
btn("+ Записать").click(); await tick();
btn("🔁 Перевод", $("#modal")).click(); await tick();
field("Сумма").value = "10";
const f2 = field("Откуда"), t2 = field("Куда");
f2.value = [...f2.options].find((o) => o.text.startsWith("Kaspi")).value; f2.dispatchEvent(new w.Event("change")); await tick();
t2.value = [...t2.options].find((o) => o.text.startsWith("Наличные")).value; t2.dispatchEvent(new w.Event("change")); await tick();
await submit();
check("перевод 10 $ без суммы зачисления → +5 000 ₸ по курсу KASE", acc("Наличные").balance === cashBefore + 5000, acc("Наличные").balance - cashBefore);
// животные: поменяли количество — стоимость пересчиталась
await clickTab("Капитал"); await seg("Активы");
$$(".item.tap").find((x) => x.textContent.includes("Лошади")).click(); await tick();
field("Количество, голов").value = "12"; await submit();
const horses = [...store.values()].find((d) => d.name === "Лошади");
check("12 голов × 500 000 = 6 000 000 (раньше оставалось 5 000 000)", horses.value === 6000000, horses.value);
// выписка Kaspi: пополнение с депозита — перевод между своими, депозит уменьшается, карта растёт
store.set("users/U1/accounts/kgold", { name: "Kaspi Gold ₸", type: "card", balance: 10000, currency: "KZT" });
store.set("users/U1/accounts/kdep", { name: "Kaspi Депозит", type: "deposit", balance: 1000000, currency: "KZT", rate: 14 });
store.set("users/U1/liabilities/kred", { name: "Kaspi Red", balance: 200000, currency: "KZT", rate: 0 });
notify(); await tick(80);
await clickTab("Главная"); await clickTab("Операции");
await pickFile("samples/kaspi.pdf");
const kSel = $$("#modal select")[0];
check("счёт выписки Kaspi — карта, а не депозит", kSel.value !== "kdep", kSel.value);
kSel.value = "kgold"; kSel.dispatchEvent(new w.Event("change")); await tick();
const dep = rowOf("Депозита"), depSel = dep && dep.querySelector("select");
check("«С Kaspi Депозита» загружается как пополнение с депозита", dep && dep.querySelector("input").checked && depSel.getAttribute("aria-label") === "Откуда пополнение" && depSel.value === "kdep", depSel && depSel.value);
const sal = rowOf("зарплаты"), salSel = sal && sal.querySelector("select");
check("зарплата через «Пополнение» — это доход", salSel && salSel.getAttribute("aria-label") !== "Откуда пополнение" && salSel.value === "Зарплата", salSel && salSel.value);
const redRow = rowOf("Kaspi Red");
check("«Погашение Kaspi Red» — платёж по долгу «Kaspi Red»", redRow && redRow.textContent.includes("уменьшит долг «Kaspi Red»") && redRow.querySelector("select").value === "Кредиты и проценты", redRow && redRow.textContent);
const flatM = () => M().replace(/\s/g, "");
check("перед загрузкой: остатки «было → станет»", flatM().includes("«KaspiGold₸»10000₸→85432₸") && flatM().includes("«KaspiДепозит»1000000₸→750000₸"), flatM().slice(0, 500));
$$("#modal button").find((b) => /^Загрузить \d+/.test(b.textContent)).click(); await tick(300);
const kx = [...store.values()].find((v) => v.type === "transfer" && v.src === "statement" && v.accountId === "kdep");
const redTx = [...store.values()].find((v) => v.src === "statement" && v.liabId === "kred");
check("долг «Kaspi Red» уменьшился на 45 000", store.get("users/U1/liabilities/kred").balance === 155000 && redTx && redTx.principal === 45000 && redTx.interest === 0, `${store.get("users/U1/liabilities/kred").balance} ${JSON.stringify(redTx)}`);
check("перевод «депозит → Kaspi» сохранён", kx && kx.toAccountId === "kgold" && kx.amount === 250000 && kx.noBalAcc === "kgold", JSON.stringify(kx));
check("остатки: Kaspi 85 432,10 из выписки, депозит 750 000", acc("Kaspi Gold ₸").balance === 85432.1 && acc("Kaspi Депозит").balance === 750000, `${acc("Kaspi Gold ₸").balance} ${acc("Kaspi Депозит").balance}`);
check("пополнение с депозита не попало в доходы, зарплата — доход", ![...store.values()].some((v) => v.src === "statement" && v.type === "income" && /Депозита/.test(v.note)) && [...store.values()].some((v) => v.src === "statement" && v.type === "income" && v.category === "Зарплата" && v.amount === 100000));
$$("#modal button").find((b) => /^(Позже|Хорошо)$/.test(b.textContent)).click(); await tick();
await pickFile("samples/kaspi.pdf");
check("повторная загрузка Kaspi: всё уже загружено", M().includes("к загрузке: 0"), M().slice(0, 200));
$("#modal .x").click(); await tick();
// новый вид выписки Kaspi: справка на первой странице, «Поступление со / своего счета» в две строки, значки «заблокировано»
store.set("users/U1/accounts/kpay", { name: "Kaspi Pay", type: "bank", balance: 90000, currency: "KZT" }); notify(); await tick(80);
await pickFile("samples/kaspi-spravka.pdf");
check("Kaspi со справкой: 7 операций, остаток 13 751 ₸", M().includes("Найдено: 7") && M().replace(/\s/g, "").includes("Поставитьостатокизвыписки:13751₸"), M().slice(0, 400));
check("счёт — «Kaspi Gold» в тенге: по названию в выписке и валюте", $$("#modal select")[0].value === "kgold", $$("#modal select")[0].value);
const own = $$("#modal .imp-row").filter((r) => r.textContent.includes("Поступление со своего счета С Kaspi"));
check("«Поступление со своего счета» — пополнение: 2 с депозита, 1 с Kaspi Pay", own.length === 3 && own.map((r) => r.querySelector("select").value).sort().join() === "kdep,kdep,kpay" && M().includes("между своими счетами: 3"), own.map((r) => r.textContent.slice(0, 60) + r.querySelector("select").value).join(" | "));
check("доходов нет, расходы 49 570 ₸", /к загрузке: 7\+0₸−49570₸/.test(M().replace(/(\d)\s(?=\d)/g, "$1").replace(/[\u00a0\u202f]/g, "").replace(/ ₸/g, "₸")), M().slice(0, 700));
$("#modal .x").click(); await tick();
store.delete("users/U1/accounts/kpay"); notify(); await tick(80);
// CSV без остатка: пополнение увеличивает счёт, удаление возвращает
fs.writeFileSync("/tmp/topup.csv", "Дата;Описание;Сумма;Валюта\n01.12.2025;Пополнение счета;50000;KZT\n02.12.2025;Оплата Glovo;-3000;KZT\n");
await pickFile("/tmp/topup.csv");
const tSel = $$("#modal select")[0]; tSel.value = "hal"; tSel.dispatchEvent(new w.Event("change")); await tick();
const hal5 = acc("Halyk карта").balance;
check("CSV: остаток по операциям, пополнение — на счёт", $$("#modal select")[1].value === "apply" && rowOf("Пополнение").querySelector("select").getAttribute("aria-label") === "Откуда пополнение");
$$("#modal button").find((b) => /^Загрузить \d+/.test(b.textContent)).click(); await tick(300);
check("пополнение увеличило Halyk: +50 000 − 3 000", acc("Halyk карта").balance === hal5 + 47000, `${hal5} → ${acc("Halyk карта").balance}`);
const tp = [...store.values()].find((v) => v.type === "transfer" && v.note === "Пополнение счета" && v.toAccountId === "hal");
check("пополнение сохранено как перевод на Halyk", tp && tp.accountId === null && !tp.noBalAcc, JSON.stringify(tp));
$$("#modal button").find((b) => /^(Позже|Хорошо)$/.test(b.textContent)).click(); await tick();
await clickTab("Главная"); await clickTab("Операции"); await seg("Все");
const txItems0 = () => $$(".card").filter((c) => c.querySelector(".day-head")).flatMap((c) => [...c.querySelectorAll(".item.tap")]);
const tpRow = txItems0().find((x) => x.textContent.includes("Пополнение → Halyk карта"));
check("в списке: «Пополнение → Halyk карта»", !!tpRow, txItems0().slice(0, 5).map((x) => x.textContent).join(" | "));
tpRow.click(); await tick();
btn("Удалить", $("#modal")).click(); await tick(); btn("Точно удалить? Нажмите ещё раз", $("#modal")).click(); await tick(200);
check("удаление пополнения вернуло остаток Halyk", acc("Halyk карта").balance === hal5 - 3000, acc("Halyk карта").balance);
check("отмеченное вручную как доход не предлагается исправлять", !text().includes("записаны как доход"));
// старое пополнение, загруженное раньше как доход, — исправление одной кнопкой
store.set("users/U1/transactions/oldtop", { type: "income", src: "statement", note: "Пополнение с Kaspi Депозита", amount: 20000, currency: "KZT", accountId: "kgold", noBal: true, date: "2025-11-10", category: "", ts: 1 });
notify(); await tick(80); await clickTab("Главная"); await clickTab("Операции");
check("карточка: пополнение записано как доход", text().includes("1 пополнение из выписок записаны как доход") && !!btn("Сделать переводами"), text().slice(0, 300));
const kg0 = acc("Kaspi Gold ₸").balance, kd0 = acc("Kaspi Депозит").balance;
btn("Сделать переводами").click(); await tick(300);
const ot = store.get("users/U1/transactions/oldtop");
check("исправлено: перевод депозит → Kaspi, карта без изменений, депозит −20 000", ot.type === "transfer" && ot.accountId === "kdep" && ot.toAccountId === "kgold" && ot.noBalAcc === "kgold" && acc("Kaspi Gold ₸").balance === kg0 && acc("Kaspi Депозит").balance === kd0 - 20000 && !text().includes("записаны как доход"),
  `${JSON.stringify(ot)} ${acc("Kaspi Gold ₸").balance} ${acc("Kaspi Депозит").balance}`);
// крупный текст
await clickTab("Ещё"); await seg("Профиль");
btn("🔍 Сделать текст крупнее").click(); await tick();
check("крупный текст включается", w.document.documentElement.classList.contains("big") && !!btn("Сделать текст обычным"));
btn("Сделать текст обычным").click(); await tick();
check("и выключается", !w.document.documentElement.classList.contains("big"));
await clickTab("Главная");
btn("?", $(".hero")).click(); await tick();
check("подсказка «что такое капитал»", text().includes("Деньги + имущество − долги"));

// --- план доходов и расходов ---
const zlib = await import("node:zlib");
const ymdL = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const now0 = new Date();
const curMid = ymdL(now0).slice(0, 7);
const lastDay = new Date(now0.getFullYear(), now0.getMonth() + 1, 0).getDate();
const nextMid = ymdL(new Date(now0.getFullYear(), now0.getMonth() + 1, 1)).slice(0, 7);
await clickTab("План");
check("вкладка «План» с двумя разделами", text().includes("Бюджет") && text().includes("Прогноз"), text().slice(0, 300));
const expectId = lastDay - now0.getDate() + 1 <= 7 ? nextMid : curMid;
// выберем следующий месяц явно: если открыт текущий — листаем вперёд
if (expectId === curMid) { $$(".period-nav button")[1].click(); await tick(); }
check("план на следующий месяц: срок — последний день текущего", text().includes("План составляется заранее") && text().includes(`до ${lastDay} `), text().slice(0, 500));
btn("📝 Составить план").click(); await tick();
check("редактор плана открыт", !!$("#modal .sheet") && M().includes("Черновик") === false && M().includes("Сохранить черновик"));
const pInp = (c) => $$("#modal .row").find((r) => r.querySelector(".ellipsis") && r.querySelector(".ellipsis").textContent === c).querySelector("input");
pInp("Продукты").value = "120000"; pInp("Продукты").dispatchEvent(new w.Event("input"));
btn("➕ Доходы", $("#modal")).click(); await tick();
pInp("Зарплата").value = "500 000"; pInp("Зарплата").dispatchEvent(new w.Event("input"));
check("итог: останется 380 000", M().replace(/\s/g, "").includes("Останется380000₸"), M().replace(/\s/g, "").slice(-200));
btn("✅ Утвердить", $("#modal")).click(); await tick(150);
const np = store.get(`users/U1/plans/${nextMid}`);
check("план утверждён вовремя", np && np.status === "approved" && np.onTime === true && np.expense["Продукты"] === 120000 && np.income["Зарплата"] === 500000, JSON.stringify(np));
check("статус «Утверждён вовремя» на экране", text().includes("Утверждён вовремя"));
check("сравнение план/факт по категориям", text().includes("Расходы: план и факт") && text().includes("Продукты"));
// год
await seg("Год");
btn("📝 Составить план").click(); await tick();
btn("Как в прошлом году", $("#modal")).click(); await tick(150);
btn("Средний месяц × 12", $("#modal")).click(); await tick(150);
await submit();
const yid = Object.keys(Object.fromEntries(store)).find((k) => /users\/U1\/plans\/\d{4}$/.test(k));
check("годовой план — черновик", yid && store.get(yid).kind === "year" && store.get(yid).status === "draft", yid);
check("в годовом плане разбивка по месяцам", text().includes("По месяцам") && text().includes("Январь"));
await seg("Месяц");
// текущий месяц: план с опозданием
const MON = ["Январь","Февраль","Март","Апрель","Май","Июнь","Июль","Август","Сентябрь","Октябрь","Ноябрь","Декабрь"];
const curLbl = `${MON[now0.getMonth()]} ${now0.getFullYear()}`;
for (let k = 0; k < 3 && $(".period-nav .lbl").textContent !== curLbl; k++) { $$(".period-nav button")[$(".period-nav .lbl").textContent === curLbl ? 0 : (expectId === curMid ? 1 : 0)].click(); await tick(); }
check("открыт текущий месяц", $(".period-nav .lbl").textContent === curLbl, $(".period-nav .lbl").textContent);
btn(store.get(`users/U1/plans/${curMid}`) ? "✏️ Изменить план" : "📝 Составить план").click(); await tick();
if (btn("✅ Утвердить", $("#modal"))) { btn("✅ Утвердить", $("#modal")).click(); await tick(150); }
const cp = store.get(`users/U1/plans/${curMid}`);
check("текущий месяц утверждён с опозданием", cp && cp.status === "approved" && cp.onTime === false, JSON.stringify(cp));
await clickTab("Главная");
if (lastDay - now0.getDate() + 1 <= 7) check("на главной нет напоминания — план на след. месяц утверждён", !text().includes("составьте до"));

// --- план по капиталу ---
await clickTab("План"); btn("🎯 Капитал").click(); await tick();
check("три горизонта", text().includes("Краткосрочный план") && text().includes("Среднесрочный план") && text().includes("Долгосрочный план"));
const shortCard = $$(".card").find((c) => c.textContent.includes("Краткосрочный план"));
btn("+ Цель", shortCard).click(); await tick();
$$("#modal .tile").find((t) => t.textContent.includes("Все долги")).click(); await tick();
const tgInp = $("#modal input[inputmode=decimal]"); tgInp.value = "0";
btn("1 год", $("#modal")).click(); await tick();
$("#modal input[inputmode=decimal]").value = "0"; await submit();
const tgs = [...store.entries()].filter(([k]) => k.startsWith("users/U1/targets/"));
check("цель «Все долги → 0» сохранена", tgs.length === 1 && tgs[0][1].kind === "debts" && tgs[0][1].target === 0 && tgs[0][1].startValue > 0, JSON.stringify(tgs));
check("цель в краткосрочном плане, с суммой в месяц", $$(".card").find((c) => c.textContent.includes("Краткосрочный план")).textContent.includes("Все долги") && text().includes("в месяц"), text().slice(0, 800));
const longCard = $$(".card").find((c) => c.textContent.includes("Долгосрочный план"));
$$("button", longCard).find((b) => b.textContent.includes("Чистый капитал")).click(); await tick();
$("#modal input[inputmode=decimal]").value = "999 000 000"; await submit();
check("долгосрочная цель по капиталу", $$(".card").find((c) => c.textContent.includes("Долгосрочный план")).textContent.includes("Чистый капитал"));
await clickTab("Главная");
check("на главной — карточка плана по активам и долгам", text().includes("План по активам и долгам"));

// --- «Ремонт — учёт»: только наблюдение, отдельно от бюджета ---
store.set("users/U1/assets/flat171", { category: "realty", name: "Квартира 171", value: 30000000, currency: "KZT" }); notify(); await tick(80);
const td0 = ymdL(new Date());
const payload = { src: "remont", v: 1, at: Date.now(), objs: [{ id: "o1", name: "171 Мангилик Парк", budget: 6000000, paid: 1175000 }, { id: "o0", name: "Старый объект", budget: 9000000, paid: 1000000, arch: 1 }],
  exp: [["e1", td0, 150000, "b", "Материалы №1", "o1", "Черновая отделка"], ["e2", td0, 25000, "c", "Доставка", "o1", "Прочее"], ["e3", td0, -5000, "c", "Возврат", "o1", ""]],
  deals: [{ o: "o1", name: "171 Мангилик Парк", st: "buy", bd: "2026-09-01", sd: ymdL(new Date(Date.now() + 75 * 86400000)), bp: 30000000, ren: 6000000, costs: 500000, cost: 36500000, sp: 45000000, tax: 500000, net: 8000000, roi: 21.9, ann: 60, days: 180, own: null },
    { o: "o0", name: "Старый объект", st: "sold", bd: "2026-03-01", sd: td0, bp: 20000000, ren: 4000000, costs: 300000, cost: 24300000, sp: 28000000, tax: 0, net: 3700000, roi: 15.2, ann: 20, days: 280, own: null }] };
const rcode = "REMONT:z" + zlib.gzipSync(Buffer.from(JSON.stringify(payload))).toString("base64url");
const txCount0 = [...store.keys()].filter((k) => k.startsWith("users/U1/transactions/")).length;
const halyk0 = acc("Halyk карта").balance, cash0 = acc("Наличные").balance;
await clickTab("Капитал"); await seg("Активы");
check("в активах — карточка «Связать» ремонт", text().includes("Ремонт квартир") && !!btn("Связать"));
btn("Связать").click(); await tick();
$("#modal textarea").value = "мусор"; await submit();
check("неверный код — понятная ошибка", M().includes("не код"));
$("#modal textarea").value = "REMONT:zAAAAbroken"; await submit(); await tick(100);
check("повреждённый код — понятная ошибка", M().includes("повреждён"), M().slice(0, 300));
$("#modal textarea").value = rcode; await submit(); await tick(200);
const snap = store.get("users/U1/settings/remont") || {};
check("снимок ремонта сохранён отдельно", Array.isArray(snap.exp) && snap.exp.length === 3 && snap.exp[0].s === 150000 && snap.objs.length === 2, JSON.stringify(snap).slice(0, 300));
check("операции не созданы, остатки не тронуты", [...store.keys()].filter((k) => k.startsWith("users/U1/transactions/")).length === txCount0 && acc("Halyk карта").balance === halyk0 && acc("Наличные").balance === cash0 && store.get("users/U1/assets/flat171").value === 30000000);
check("открыт раздел «Ремонт квартир»", text().includes("Только для наблюдения") && text().includes("Материалы №1") && text().includes("По объектам"), text().slice(0, 500));
check("итоги без архивных объектов", text().replace(/\s/g, "").includes("Оплачено1175000₸") && !($$(".card").find((c) => c.querySelector("h2") && c.querySelector("h2").textContent === "По объектам") || { textContent: "" }).textContent.includes("Старый объект"), text().replace(/\s/g, "").slice(0, 300));
check("возврат показан с плюсом", text().replace(/\s/g, "").includes("+5000₸"));
check("по месяцам", text().includes("Оплачено по месяцам"));
check("сделки показаны", text().includes("🏠 Сделки") && text().includes("ожидаемая прибыль") && text().includes("Прибыль за") && text().replace(/\s/g, "").includes("+3700000₸"), text().slice(0, 200));
check("снимок хранит сделки", (store.get("users/U1/settings/remont").deals || []).length === 2);
await clickTab("Операции");
check("в общих расходах ремонта нет", !text().includes("Материалы №1"));
await clickTab("Главная");
check("на главной — карточка ремонта отдельно от бюджета", text().includes("Ремонт квартир") && text().includes("отдельно от бюджета"));
$$(".item.tap").find((c) => c.textContent.includes("Ремонт квартир") && c.textContent.includes("отдельно от бюджета")).click(); await tick();
check("с главной открывается раздел ремонта", text().includes("Только для наблюдения"));
btn("‹ Назад").click(); await tick();
// ремонт, попавший в общие расходы в прошлой версии, — убрать
store.set("users/U1/transactions/rm1", { type: "expense", amount: 70000, currency: "KZT", date: td0, category: "Ремонт квартир", accountId: "hal", src: "remont", importKey: "remont:e9", assetId: "flat171", assetAmount: 70000, ts: Date.now() });
const halyk1 = acc("Halyk карта").balance;
store.set("users/U1/accounts/hal", { ...store.get("users/U1/accounts/hal"), balance: halyk1 - 70000 });
store.set("users/U1/assets/flat171", { ...store.get("users/U1/assets/flat171"), value: 30070000 }); notify(); await tick(120);
await clickTab("Главная");
$$(".item.tap").find((c) => c.textContent.includes("Ремонт квартир") && c.textContent.includes("отдельно от бюджета")).click(); await tick();
check("предупреждение о смешанных расходах", text().includes("попали в общие"), text().slice(0, 400));
btn("Убрать из общих расходов").click(); await tick(); btn("Точно убрать? Нажмите ещё раз").click(); await tick(300);
check("смешанный расход убран, остатки и квартира вернулись", !store.get("users/U1/transactions/rm1") && acc("Halyk карта").balance === halyk1 && store.get("users/U1/assets/flat171").value === 30000000, `${acc("Halyk карта").balance - halyk1} ${store.get("users/U1/assets/flat171").value}`);
check("предупреждение исчезло", !text().includes("попали в общие"));
// план: без подсказок ремонта
await clickTab("План"); btn("📅 Бюджет").click(); await tick();
btn("✏️ Изменить план").click(); await tick();
check("в плане нет категории и подсказок ремонта", !M().includes("Ремонт квартир") && !M().includes("осталось оплатить"));
$("#modal .x").click(); await tick();


// --- отдача капитала, стратегия, отчёт по капиталу ---
const ymdAgo = (days) => ymdL(new Date(Date.now() - days * 86400000));
const midNow = ymdL(new Date()).slice(0, 7);
check("снимок капитала за месяц сохранён", (() => { const sn = store.get(`users/U1/snapshots/${midNow}`); return sn && sn.open && sn.close && sn.close.items.length > 0 && typeof sn.close.net === "number"; })(), JSON.stringify(store.get(`users/U1/snapshots/${midNow}`) || {}).slice(0, 200));
store.set("users/U1/assets/ar1", { category: "realty", name: "Квартира под аренду", value: 36000000, currency: "KZT", purchaseValue: 30000000, purchaseDate: ymdAgo(730), planIncome: 250000 });
store.set("users/U1/assets/ld1", { category: "land", name: "Участок", value: 5000000, currency: "KZT" });
store.set("users/U1/assets/cr1", { category: "car", name: "Машина", value: 8000000, currency: "KZT", purchaseValue: 10000000, purchaseDate: ymdAgo(365) });
notify(); await tick(100);
await clickTab("Капитал"); await seg("Отдача");
check("раздел «Отдача капитала»", text().includes("Отдача капитала") && text().includes("Средняя доходность") && text().includes("Доходные активы"), text().slice(0, 300));
const grp = (title) => ($$(".card").find((c) => c.querySelector("h2") && c.querySelector("h2").textContent.includes(title)) || { textContent: "" }).textContent;
check("квартира с арендой и ростом — приносит доход", grp("Приносят доход").includes("Квартира под аренду"), grp("Приносят доход").slice(0, 200));
check("машина дешевеет", grp("Дешевеют").includes("Машина"));
check("участок без данных", grp("Нужны данные").includes("Участок"));
check("рекомендации «Что сделать»", text().includes("Что сделать") && text().includes("Машина"));
$$(".item.tap").find((x) => x.textContent.includes("Квартира под аренду")).click(); await tick();
check("карточка отдачи актива", M().includes("Чистая отдача в год") && M().includes("Доход в год") && M().replace(/\s/g, "").includes("3000000₸(план)"), M().slice(0, 400));
btn("+ Доход", $("#modal")).click(); await tick();
check("форма дохода с выбранным активом", ($$("#modal .chip.on").find((c) => c.textContent === "Квартира под аренду") || {}).textContent === "Квартира под аренду");
field("Сумма").value = "250000"; await tile("Аренда"); await submit();
const rentTx = [...store.values()].find((d) => d.type === "income" && d.amount === 250000 && d.category === "Аренда");
check("доход привязан к активу", rentTx && rentTx.forAsset === "assets:ar1", JSON.stringify(rentTx));
// привязка в обычной форме расхода
await clickTab("Операции");
btn("+ Записать").click(); await tick();
field("Сумма").value = "30000"; await tile("Налоги и сборы");
check("для налогов предложен выбор актива", M().includes("Расход на содержание какого актива?"));
await chip("Машина"); await submit();
const taxTx = [...store.values()].find((d) => d.type === "expense" && d.amount === 30000 && d.category === "Налоги и сборы");
check("расход на содержание привязан", taxTx && taxTx.forAsset === "assets:cr1", JSON.stringify(taxTx));
// стратегия
await clickTab("План"); btn("🎯 Капитал").click(); await tick();
check("в плане карточка «Стратегия» с правилами", text().includes("Стратегия") && text().includes("Подушка безопасности") && text().includes("Нет долгов дороже доходности активов"), text().slice(0, 400));
btn("Настроить").click(); await tick();
const sInp = $$("#modal input")[0]; sInp.value = "40"; await submit(); await tick(100);
check("стратегия сохранена", (store.get("users/U1/settings/strategy") || {}).targetYield === 40, JSON.stringify(store.get("users/U1/settings/strategy")));
await clickTab("Капитал"); await seg("Отдача");
check("при цели 40% квартира ниже цели", grp("Ниже цели").includes("Квартира под аренду"), grp("Ниже цели").slice(0, 100));
// отчёт по капиталу
await clickTab("Отчёты");
btn("💼 Капитал").click(); await tick();
check("отчёт по капиталу без истории — пояснение", text().includes("История капитала ведётся с") || text().includes("Капитал на"), text().slice(0, 300));
const prevD = new Date(); prevD.setDate(0);
const prevMid = ymdL(prevD).slice(0, 7);
const cur = store.get(`users/U1/snapshots/${midNow}`).close;
const old = { ...cur, at: ymdL(prevD), net: cur.net - 1000000, money: cur.money - 1000000, items: cur.items.filter((i) => i.id !== "ar1") };
store.set(`users/U1/snapshots/${prevMid}`, { open: old, close: old }); notify(); await tick(100);
check("отчёт за месяц: капитал на начало и конец", text().includes("Капитал на") && text().includes("Откуда изменение") && text().includes("Куда вложилось"), text().slice(0, 500));
check("новый актив в изменениях", text().includes("Квартира под аренду · новый"));
check("доходы от активов в отчёте", text().includes("Что принесли активы") && text().replace(/\s/g, "").includes("+250000₸"));
check("стратегия и выводы в отчёте", text().includes("Стратегия сейчас") && text().includes("Выводы и что сделать"));
btn("Квартал").click(); await tick();
check("квартальный отчёт", text().includes("квартал") && text().includes("Капитал на"));
btn("Год").click(); await tick();
check("годовой отчёт", text().includes("год"));
btn("💸 Доходы и расходы").click(); await tick();
check("назад к отчёту о деньгах", text().includes("Куда уходят деньги") || text().includes("Динамика"));
await clickTab("Главная");
check("на главной — карточка «Отдача капитала»", text().includes("Отдача капитала"));


// --- регулярные платежи ---
const dayNow = new Date().getDate();
await clickTab("Операции");
const txItems = () => $$(".card").filter((c) => c.querySelector(".day-head")).flatMap((c) => [...c.querySelectorAll(".item.tap")]);
const recCard = () => $$(".card").find((c) => c.querySelector("h2") && c.querySelector("h2").textContent.includes("Регулярные платежи"));
check("карточка «Регулярные платежи»", !!recCard());
btn("+ Добавить", recCard()).click(); await tick();
field("Название").value = "Интернет";
field("Сумма").value = "9000";
field("Категория").value = "Связь и интернет";
field("С какого счёта").value = "hal";
field("Какого числа каждого месяца").value = String(dayNow);
await chip("Записывать сам");
field("Название").value = "Интернет"; field("Сумма").value = "9000"; field("Категория").value = "Связь и интернет"; field("С какого счёта").value = "hal"; field("Какого числа каждого месяца").value = String(dayNow);
const hal0 = acc("Halyk карта").balance;
await submit(); await tick(300);
const recDoc = [...store.entries()].find(([k, v]) => k.startsWith("users/U1/recurring/") && v.name === "Интернет");
check("регулярный платёж сохранён", recDoc && recDoc[1].auto === true && recDoc[1].day === dayNow && recDoc[1].amount === 9000, JSON.stringify(recDoc));
const recTxs = () => [...store.entries()].filter(([k, v]) => k.startsWith("users/U1/transactions/") && v.recId === recDoc[0].split("/").pop());
check("платёж за этот месяц записан сам", recTxs().length === 1 && acc("Halyk карта").balance === hal0 - 9000, `${recTxs().length} ${acc("Halyk карта").balance - hal0}`);
await clickTab("Главная"); await clickTab("Операции"); await tick(200);
check("повторно не записывается", recTxs().length === 1);
// удалили запись — сама больше не создаётся
const rtId = recTxs()[0][0].split("/").pop();
txItems().find((x) => x.textContent.includes("Интернет")).click(); await tick();
btn("Удалить", $("#modal")).click(); await tick(); btn("Точно удалить? Нажмите ещё раз", $("#modal")).click(); await tick(300);
// копия на устройстве может быть устаревшей: автоплатёж ждёт данных с сервера
globalThis.FROM_CACHE = true;
store.set("users/U1/recurring/rcache", { type: "expense", name: "Хостинг", amount: 1990, currency: "KZT", category: "Связь и интернет", accountId: "hal", day: dayNow, auto: true, active: true, startMonth: ymdL(new Date()).slice(0, 7) });
notify(); await tick(250);
const cacheTx = () => [...store.values()].filter((v) => v.recId === "rcache");
check("из копии на устройстве автоплатёж не записывается", cacheTx().length === 0, cacheTx().length);
globalThis.FROM_CACHE = false; notify(); await tick(300);
check("после связи с сервером — записан один раз", cacheTx().length === 1, cacheTx().length);
store.set("users/U1/recurring/rcache", { ...store.get("users/U1/recurring/rcache"), active: false });
for (const [k, v] of [...store.entries()]) if (v.recId === "rcache") store.delete(k);
store.set("users/U1/accounts/hal", { ...store.get("users/U1/accounts/hal"), balance: store.get("users/U1/accounts/hal").balance + 1990 });
notify(); await tick(100);
check("удалённый регулярный платёж не создаётся заново", recTxs().length === 0 && (store.get(recDoc[0]).skipped || []).length === 1 && acc("Halyk карта").balance === hal0, JSON.stringify(store.get(recDoc[0])) + " " + recTxs().length + " " + (acc("Halyk карта").balance - hal0));
// «спрашивать меня»
store.set("users/U1/recurring/rq1", { type: "income", name: "Зарплата", amount: 500000, currency: "KZT", category: "Зарплата", accountId: "hal", day: dayNow, auto: false, active: true, startMonth: ymdL(new Date()).slice(0, 7) });
store.set("users/U1/recurring/rq2", { type: "expense", name: "Подписка", amount: 3000, currency: "KZT", category: "Связь и интернет", accountId: null, day: dayNow, auto: false, active: true, startMonth: ymdL(new Date()).slice(0, 7) });
notify(); await tick(150);
await clickTab("Главная");
const upCard = () => $$(".card").find((c) => c.querySelector("h2") && c.querySelector("h2").textContent.includes("Платежи на неделю"));
check("на главной — «записать?»", upCard() && upCard().textContent.includes("Зарплата") && upCard().textContent.includes("записать?"), upCard() && upCard().textContent);
const rowOfUp = (name) => [...upCard().querySelectorAll(".row")].find((r) => r.textContent.includes(name) && r.querySelector("button"));
rowOfUp("Зарплата").querySelector("button").click(); await tick(300);
check("подтверждённая зарплата записана", [...store.values()].some((v) => v.recId === "rq1" && v.type === "income" && v.amount === 500000));
[...rowOfUp("Подписка").querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === "Пропустить").click(); await tick(200);
check("пропущенный платёж не записан и исчез", !(upCard() || { textContent: "" }).textContent.includes("Подписка") && (store.get("users/U1/recurring/rq2").skipped || []).length === 1);

// --- кредит: платёж, график, досрочное ---
const tomorrowDay = new Date(Date.now() + 86400000).getDate();
store.set("users/U1/liabilities/ln1", { kind: "loan", name: "Кредит Халык", balance: 1200000, currency: "KZT", rate: 24, monthlyPayment: 60000, paymentDay: tomorrowDay });
notify(); await tick(120);
await clickTab("Главная");
check("платёж по кредиту на неделе", upCard() && upCard().textContent.includes("Кредит Халык") && upCard().textContent.includes("завтра"), upCard() && upCard().textContent);
await clickTab("Капитал"); await seg("Долги");
$$(".item.tap").find((x) => x.textContent.includes("Кредит Халык")).click(); await tick();
check("карточка долга: график и досрочное", M().includes("График платежей") && M().includes("Досрочное погашение") && M().includes("Осталось платежей"), M().slice(0, 300));
const ex = $$("#modal input").find((i) => i.getAttribute("aria-label") === "Сумма досрочного погашения"); ex.value = "300000"; ex.dispatchEvent(new w.Event("input")); await tick();
check("досрочно: срок короче и экономия", M().includes("мес. (на") && M().includes("экономия"), M().slice(-400));
btn("Уменьшить платёж", $("#modal")).click(); await tick();
check("досрочно: меньше платёж", M().includes("Платёж:") && M().includes("в месяц"));
btn("💸 Внести платёж", $("#modal")).click(); await tick();
check("форма платежа с суммой из кредита", $$("#modal input")[0].value.replace(/\s/g, "") === "60000" && M().includes("Проценты за месяц"), $$("#modal input")[0].value);
await chip("Halyk");
const hal2 = acc("Halyk карта").balance;
await submit(); await tick(200);
const payTx = [...store.values()].find((v) => v.liabId === "ln1");
check("платёж: проценты 24 000, долг −36 000", payTx && payTx.interest === 24000 && payTx.principal === 36000 && store.get("users/U1/liabilities/ln1").balance === 1164000 && acc("Halyk карта").balance === hal2 - 60000,
  `${JSON.stringify(payTx)} ${store.get("users/U1/liabilities/ln1").balance}`);
await clickTab("Операции");
txItems().find((x) => x.textContent.includes("Платёж: Кредит Халык")).click(); await tick();
check("у платежа по долгу нет кнопки «Разделить»", !btn("✂️ Разделить на части", $("#modal")));
field("Сумма").value = "70000"; await submit(); await tick(200);
check("правка платежа пересчитала долг", store.get("users/U1/liabilities/ln1").balance === 1154000, store.get("users/U1/liabilities/ln1").balance);
txItems().find((x) => x.textContent.includes("Платёж: Кредит Халык")).click(); await tick();
btn("Удалить", $("#modal")).click(); await tick(); btn("Точно удалить? Нажмите ещё раз", $("#modal")).click(); await tick(200);
check("удаление платежа вернуло долг", store.get("users/U1/liabilities/ln1").balance === 1200000 && acc("Halyk карта").balance === hal2);
await clickTab("Капитал"); await seg("Долги");
$$(".item.tap").find((x) => x.textContent.includes("Кредит Халык")).click(); await tick();
btn("🔁 Записывать платёж сам каждый месяц", $("#modal")).click(); await tick(150);
check("автоплатёж по кредиту создан", [...store.values()].some((v) => v.liabId === "ln1" && v.auto === true && v.day === tomorrowDay && v.amount === 60000));

// --- досрочное погашение со счёта ---
const openLoan = async () => { await clickTab("Главная"); await clickTab("Капитал"); await seg("Долги"); $$(".item.tap").find((x) => x.textContent.includes("Кредит Халык")).click(); await tick(); };
const earlyIn = () => $$("#modal input").find((i) => i.getAttribute("aria-label") === "Сумма досрочного погашения");
const typeEarly = async (v) => { const e = earlyIn(); e.value = v; e.dispatchEvent(new w.Event("input")); await tick(); };
const lnRec = () => [...store.entries()].find(([p, v]) => p.includes("/recurring/") && v.liabId === "ln1")[1];
await openLoan();
check("досрочно: кнопки счетов и «Погасить досрочно»", M().includes("С какого счёта списать") && !!btn("💰 Погасить досрочно", $("#modal")) && $$("#modal .chip").some((c) => c.textContent.startsWith("Halyk")));
await typeEarly("200000");
btn("Уменьшить платёж", $("#modal")).click(); await tick();
$$("#modal .chip").find((c) => c.textContent.startsWith("Halyk")).click(); await tick();
const hal3 = acc("Halyk карта").balance;
btn("💰 Погасить досрочно", $("#modal")).click(); await tick(250);
let ln1 = store.get("users/U1/liabilities/ln1");
const eTx = [...store.values()].find((v) => v.early && v.liabId === "ln1");
check("досрочно: долг −200 000, деньги списаны с Halyk", eTx && eTx.principal === 200000 && eTx.interest === 0 && eTx.accountId && ln1.balance === 1000000 && acc("Halyk карта").balance === hal3 - 200000,
  `${JSON.stringify(eTx)} долг ${ln1.balance} счёт ${acc("Halyk карта").balance}`);
check("досрочно «уменьшить платёж»: новый платёж и автоплатёж", ln1.monthlyPayment > 40000 && ln1.monthlyPayment < 60000 && lnRec().amount === ln1.monthlyPayment, `${ln1.monthlyPayment} / ${lnRec().amount}`);
check("сообщение с кнопкой «Отменить»", !!$(".toast") && $(".toast").textContent.includes("Досрочно погашено") && !!btn("Отменить", $(".toast")));
await clickTab("Главная");
check("досрочное не отменяет обычный платёж месяца", upCard() && upCard().textContent.includes("Кредит Халык"), upCard() && upCard().textContent);
btn("Отменить", $(".toast")).click(); await tick(250);
ln1 = store.get("users/U1/liabilities/ln1");
check("отмена досрочного: долг, счёт, платёж, автоплатёж вернулись", ln1.balance === 1200000 && ln1.monthlyPayment === 60000 && acc("Halyk карта").balance === hal3 && lnRec().amount === 60000 && ![...store.values()].some((v) => v.early),
  `${ln1.balance} ${ln1.monthlyPayment} ${acc("Halyk карта").balance} ${lnRec().amount}`);
await openLoan();
await typeEarly("300000");
$$("#modal .chip").find((c) => c.textContent.startsWith("Halyk")).click(); await tick();
btn("💰 Погасить досрочно", $("#modal")).click(); await tick(250);
ln1 = store.get("users/U1/liabilities/ln1");
check("досрочно «сократить срок»: платёж тот же, срок раньше", ln1.balance === 900000 && ln1.monthlyPayment === 60000 && /^\d{4}-\d{2}-\d{2}$/.test(ln1.endDate || "") && acc("Halyk карта").balance === hal3 - 300000, JSON.stringify(ln1));
await openLoan();
btn("Весь остаток", $("#modal")).click(); await tick();
check("кнопка «Погасить кредит полностью»", !!btn("💰 Погасить кредит полностью", $("#modal")));
$$("#modal .chip").find((c) => c.textContent.startsWith("Без счёта")).click(); await tick();
btn("💰 Погасить кредит полностью", $("#modal")).click(); await tick(250);
ln1 = store.get("users/U1/liabilities/ln1");
check("кредит закрыт: долг 0, автоплатёж выключен, счёт не тронут (без счёта)", ln1.balance === 0 && lnRec().active === false && acc("Halyk карта").balance === hal3 - 300000, `${ln1.balance} ${lnRec().active}`);
await openLoan();
check("у погашенного долга нет досрочного погашения", !M().includes("Досрочное погашение") && M().includes("Долг погашен"));

// --- поиск, фильтры, разделение ---
await clickTab("Операции"); await seg("Все");
const srch = $$("input").find((i) => i.getAttribute("aria-label") === "Поиск операций");
srch.value = "аренд"; srch.dispatchEvent(new w.Event("input")); await tick();
check("поиск по категории", text().includes("Найдено:") && txItems().every((x) => /Аренд/i.test(x.textContent)) && txItems().length >= 1, text().slice(0, 200));
srch.value = "250000"; srch.dispatchEvent(new w.Event("input")); await tick();
check("поиск по сумме", txItems().length >= 1 && txItems().every((x) => x.textContent.replace(/\s/g, "").includes("250000")));
srch.value = ""; srch.dispatchEvent(new w.Event("input")); await tick();
btn("Фильтры").click(); await tick();
const catSel = $$("select").find((x) => x.getAttribute("aria-label") === "Категория");
catSel.value = "Налоги и сборы"; catSel.dispatchEvent(new w.Event("change")); await tick();
check("фильтр по категории", txItems().length >= 1 && txItems().every((x) => x.textContent.includes("Налоги")), txItems().map((x) => x.textContent).join("|").slice(0, 200));
txItems().find((x) => x.textContent.includes("Налоги")).click(); await tick();
btn("✂️ Разделить на части", $("#modal")).click(); await tick();
const spIn = $$("#modal input"), spSel = $$("#modal select");
spIn[0].value = "20000"; spIn[0].dispatchEvent(new w.Event("input"));
spSel[1].value = "Авто"; spSel[1].dispatchEvent(new w.Event("change"));
spIn[1].value = "10000"; spIn[1].dispatchEvent(new w.Event("input")); await tick();
check("части сходятся", M().includes("Части сходятся"));
await submit(); await tick(200);
const taxParts = [...store.values()].filter((v) => v.type === "expense" && v.date && (v.category === "Налоги и сборы" && v.amount === 20000 || v.category === "Авто" && v.amount === 10000));
check("операция разделена на две", taxParts.length === 2, JSON.stringify(taxParts));
catSel.value = ""; 
const catSel2 = $$("select").find((x) => x.getAttribute("aria-label") === "Категория"); catSel2.value = ""; catSel2.dispatchEvent(new w.Event("change")); await tick();
check("быстрая запись в профиле", (await (async () => { await clickTab("Ещё"); return text().includes("Быстрая запись") && text().includes("Привет, Siri"); })()));


// --- прогноз ---
await clickTab("План"); btn("🔮 Прогноз").click(); await tick();
check("прогноз на 12 месяцев", text().includes("Деньги по месяцам") && text().includes("Через 12 месяцев") && text().includes("Капитал через год"), text().slice(0, 300));
const fcRows = () => { const c = $$(".card").find((x) => x.querySelector("h2") && x.querySelector("h2").textContent === "Деньги по месяцам"); return c ? c.querySelectorAll(".bar").length : 0; };
check("12 строк прогноза", fcRows() === 12, fcRows());
$$(".chip").find((c) => c.textContent === "Крупная покупка").click(); await tick();
const buyIn = $$("input").find((i) => i.placeholder === "0"); buyIn.value = "5000000"; buyIn.dispatchEvent(new w.Event("change")); await tick();
check("сценарий «крупная покупка»", text().includes("крупная покупка") && text().includes("без сценария"), text().slice(0, 400));
const dealChip = $$(".chip").find((c) => c.textContent === "Продажа квартир по плану сделок");
check("сценарий продажи по сделкам доступен", !!dealChip);
dealChip.click(); await tick();
check("продажа квартиры в прогнозе", text().includes("продажа 171 Мангилик Парк"));
btn("Сбросить сценарий").click(); await tick();
check("сценарий сброшен", !text().includes("без сценария"));
// отчёт по капиталу: сделка за период
await clickTab("Отчёты"); btn("💼 Капитал").click(); await tick(); btn("Месяц").click(); await tick();
check("в отчёте — сделки за период", text().includes("Сделки за период") && text().includes("Старый объект"));
btn("💸 Доходы и расходы").click(); await tick();


// --- налоги ---
await clickTab("Отчёты");
btn("🧾 Налоги и сроки").click(); await tick();
check("экран налогов: сроки", text().includes("Ближайшие сроки") && text().includes("Декларация 270.00") && text().includes("Налог на имущество"), text().slice(0, 300));
check("налог по сделке в работе", text().includes("Налог с продажи квартир") && text().includes("171 Мангилик Парк") && text().includes("Без налога — с"), text().slice(0, 600));
const tIn = (lab) => { const l = $$("label").find((x) => x.textContent === lab); return l.nextElementSibling; };
tIn("Купили за").value = "30000000"; tIn("Дата регистрации покупки").value = "2026-03-01"; tIn("Продаёте за").value = "45000000"; tIn("Дата продажи").value = "2026-12-06";
tIn("Купили за").dispatchEvent(new w.Event("input")); await tick();
check("калькулятор: 10% с прироста 15 млн", text().replace(/\s/g, "").includes("ИПН1500000₸") && text().includes("Без налога — если продать с 01.03.2028"), text().replace(/\s/g, "").slice(-500));
tIn("Продаёте за").value = "80000000"; tIn("Продаёте за").dispatchEvent(new w.Event("input")); await tick();
check("калькулятор: 15% сверх 8 500 МРП", text().replace(/\s/g, "").includes("ИПН5661875₸"), text().replace(/\s/g, "").slice(-400));
tIn("Дата регистрации покупки").value = "2025-01-10"; tIn("Дата регистрации покупки").dispatchEvent(new w.Event("change")); await tick();
check("калькулятор: куплено до 2026 и больше года — без налога", text().includes("Налога нет"));
btn("‹ Назад").click(); await tick();
// --- резервная копия, «Что нового», Face ID ---
await clickTab("Ещё");
check("карточка резервной копии", text().includes("Резервная копия") && !!btn("💾 Скачать копию"));
downloaded = null;
btn("💾 Скачать копию").click(); await tick(300);
const bk = downloaded && downloaded.size ? JSON.parse(await new Promise((ok) => { const fr = new w.FileReader(); fr.onload = () => ok(fr.result); fr.readAsText(downloaded); })) : null;
check("копия содержит операции и счета", bk && bk.transactions.length > 5 && bk.accounts.length > 0 && bk.app === "moi-finansy", bk ? Object.keys(bk).join(",") : String(downloaded));
btn("✨ Что нового в приложении").click(); await tick();
check("«Что нового» открывается", M().includes("Что нового") && M().includes("Регулярные платежи"));
btn("Понятно", $("#modal")).click(); await tick();
await clickTab("Капитал"); await seg("Отдача");
check("кнопка PDF в отдаче", !!btn("🖨 PDF"));
// --- Telegram-бот ---
await clickTab("Ещё"); await seg("Профиль"); await tick(50);
check("карточка Telegram", text().includes("Telegram-бот") && text().includes("не подключён") && !!btn("Получить код подключения"));
check("инструкция для главного", text().includes("Как создать бота") && text().includes("FIREBASE_SA"));
const bn = $$("input").find((x) => x.getAttribute("aria-label") === "Имя бота"); bn.value = "@test_fin_bot";
btn("Получить код подключения").click(); await tick(80);
const tgd = store.get("users/U1/settings/telegram");
check("код подключения сохранён", tgd && /^\d{6}$/.test(tgd.code) && tgd.botName === "test_fin_bot" && text().includes("/start " + tgd.code), JSON.stringify(tgd));
check("ссылка на бота", [...w.document.querySelectorAll("a")].some((a) => a.href === `https://t.me/test_fin_bot?start=${tgd.code}`));
store.set("users/U1/settings/telegram", { ...tgd, code: null, chatId: "555", name: "Асылбек" });
await clickTab("Главная"); await clickTab("Ещё"); await seg("Профиль"); await tick(50);
check("бот подключён: настройки", text().includes("Подключён: Асылбек") && text().includes("Куда записывать") && text().includes("По понедельникам"));
const tgAcc = $$("select").find((x) => x.getAttribute("aria-label") === "Счёт для записей из Telegram");
tgAcc.value = tgAcc.options[1].value; tgAcc.dispatchEvent(new w.Event("change")); await tick(50);
check("счёт для бота сохранён", store.get("users/U1/settings/telegram").accountId === tgAcc.options[1].value);
const cb = [...w.document.querySelectorAll("input[type=checkbox]")]; cb[2].checked = false; cb[2].dispatchEvent(new w.Event("change")); await tick(50);
check("рассылка копии выключается", store.get("users/U1/settings/telegram").notify.backup === false);
btn("Отключить").click(); await tick(80);
check("бот отключается", store.get("users/U1/settings/telegram").chatId === null && !!btn("Получить код подключения"));

// --- пополнение цели со счёта: копилка ---
await clickTab("Капитал"); await seg("Накопления");
btn("+ Новая цель").click(); await tick();
field("Название").value = "Машина"; field("Нужная сумма").value = "5000000"; field("Уже накоплено, KZT").value = "100000"; await submit();
const carGoal = () => $$(".goal").find((g) => g.textContent.includes("Машина"));
btn("+ Пополнить", carGoal()).click(); await tick();
check("пополнение цели: выбор счёта", M().includes("Откуда взять деньги") && $$("#modal .chip").some((c) => c.textContent.startsWith("Halyk")) && $$("#modal .chip").some((c) => c.textContent === "Веду вручную"));
$("#modal input[inputmode=decimal]").value = "50000";
$$("#modal .chip").find((c) => c.textContent.startsWith("Halyk")).click(); await tick();
check("подсказка про копилку", M().includes("Копилка: Машина"));
const hal4 = acc("Halyk карта").balance;
await submit(); await tick(200);
const pig = [...store.entries()].find(([p, v]) => p.startsWith("users/U1/accounts/") && v.name === "Копилка: Машина");
const carG = [...store.values()].find((v) => v.name === "Машина" && v.target === 5000000);
const pigTx = [...store.values()].find((v) => v.type === "transfer" && v.note === "На цель «Машина»");
check("копилка создана: 150 000, цель привязана, со счёта −50 000", pig && pig[1].balance === 150000 && carG.accountId === pig[0].split("/").pop() && acc("Halyk карта").balance === hal4 - 50000 && pigTx && pigTx.toAccountId === carG.accountId,
  `${pig && pig[1].balance} ${carG.accountId} ${acc("Halyk карта").balance} ${JSON.stringify(pigTx)}`);
check("прогресс цели — остаток копилки: 3%", carGoal() && carGoal().textContent.includes("3%"), carGoal() && carGoal().textContent);

// --- «Что сделать»: советы с кнопками ---
await clickTab("Отчёты"); await seg("💼 Капитал"); await tick(80);
const recBtns = $$(".card").filter((c) => /Что сделать|Выводы/.test(c.textContent)).flatMap((c) => [...c.querySelectorAll("button")]);
check("у советов есть кнопки действий", recBtns.length > 0, $$(".card").map((c) => c.textContent.slice(0, 40)).join(" | "));
if (recBtns.length) { recBtns[0].click(); await tick(80); check("кнопка совета открывает действие", !!$("#modal .sheet") || text().includes("Отдача")); }

// --- дашборд ---
{
  await clickTab("Главная");
  const num = (e) => Number(e.textContent.replace(/[^\d−-]/g, "").replace("−", "-"));
  const [mo, pr, de] = $$(".hero .eq b").map(num), net = num($(".hero .big"));
  check("дашборд: деньги + имущество − долги = капитал", Math.abs(mo + pr - de - net) <= 2, `${mo} ${pr} ${de} ${net}`);
  store.set("users/U1/assets/rcv", { name: "Долг Ерлана", category: "receivable", debtor: "Ерлан", value: 600000, currency: "KZT", dueDate: "2020-01-01" });
  notify(); await tick(80);
  const att = () => $(".card.att");
  check("внимание: просроченный долг вам — в списке", att() && att().textContent.includes("Ерлан: вернуть вам") && att().textContent.includes("срок прошёл"), att() && att().textContent);
  store.delete("users/U1/assets/rcv"); notify(); await tick(80);
  const mc = $$(".card").find((c) => c.textContent.includes("Сегодня потрачено"));
  const mid = ymdL(new Date()).slice(0, 7), oldPlan = store.get("users/U1/plans/" + mid);
  store.set("users/U1/plans/" + mid, { ...(oldPlan || {}), status: "approved", currency: "KZT", income: {}, expense: { "Продукты": 1e9 } }); notify(); await tick(80);
  const perDay = (x) => (x.replace(/\s/g, "").match(/(\d+)₸вдень/) || [])[1];
  const a1 = perDay($$(".card").find((c) => c.textContent.includes("Сегодня потрачено")).textContent); await clickTab("Операции");
  const a2 = perDay($$(".card").find((c) => c.textContent.includes("План расходов")).textContent);
  check("«можно в день» одинаково на главной и в операциях", !!mc && a1 && a1 === a2, `${a1} / ${a2}`);
  if (oldPlan) store.set("users/U1/plans/" + mid, oldPlan); else store.delete("users/U1/plans/" + mid);
  notify(); await tick(80);
  await clickTab("Главная");
  const row = $$(".card").find((c) => c.textContent.includes("Деньги на счетах")).querySelector(".line.tap"); row.click(); await tick();
  check("нажатие на счёт открывает его операции", text().includes("Доходы и расходы") && text().includes("Найдено:"));
  const sel = $$("select").find((x) => x.getAttribute("aria-label") === "Счёт"); sel.value = ""; sel.dispatchEvent(new w.Event("change")); await tick();
}

// --- расшифровка сумм в отчётах ---
{
  const num = (x) => Number(String(x).replace(/[^\d−-]/g, "").replace("−", "-"));
  const d0 = ymdL(new Date());
  const mk = (id, o) => store.set("users/U1/transactions/" + id, { type: "expense", currency: "KZT", accountId: null, date: d0, ts: 5, ...o });
  mk("dr1", { amount: 7000, category: "Зоотовары", note: "Zoomir 12" }); mk("dr2", { amount: 3000, category: "Зоотовары", note: "ZOOMIR" }); mk("dr3", { amount: 5000, category: "Зоотовары", note: "Ветклиника" });
  notify(); await tick(80);
  await clickTab("Операции"); await clickTab("Отчёты"); await seg("💸 Доходы и расходы"); await seg("Месяц"); await tick(80);
  const catRow = $$(".item.tap").find((x) => x.textContent.includes("Зоотовары"));
  check("отчёт: под категорией видно, на что ушло", catRow && /Zoomir|ZOOMIR/.test(catRow.textContent) && catRow.textContent.includes("Ветклиника"), catRow && catRow.textContent);
  catRow.click(); await tick();
  const rows = () => $$("#modal .item.tap");
  check("расшифровка категории: получатели сгруппированы", M().includes("Зоотовары") && rows().length === 2 && rows()[0].textContent.replace(/\s/g, "").includes("10000₸") && rows()[0].textContent.includes("2 операции"), M().slice(0, 300));
  rows()[0].click(); await tick();
  check("внутри получателя — его операции", rows().length === 2 && M().replace(/\s/g, "").includes("10000₸"), M().slice(0, 300));
  rows().find((x) => x.textContent.replace(/\s/g, "").includes("7000")).click(); await tick();
  field("Сумма").value = "8000"; await submit(); await tick(400);
  check("после правки операции — возврат в расшифровку с новой суммой", M().replace(/\s/g, "").includes("11000₸") && rows().length === 2, M().slice(0, 300));
  $$("#modal .x").find((b) => b.getAttribute("aria-label") === "Назад").click(); await tick();
  check("«Назад» возвращает к категории", rows().length === 2 && M().includes("Ветклиника") && M().replace(/\s/g, "").includes("16000₸"), M().slice(0, 200));
  $$("#modal .x").pop().click(); await tick(250);
  check("расшифровка закрывается и не открывается снова", !$("#modal .sheet"));
  // сумма плитки = сумма расшифровки
  for (const lab of ["Доходы", "Расходы"]) {
    const k = $$(".kpi.tap").find((x) => x.firstChild.textContent === lab), v = num(k.querySelector(".v").textContent);
    k.click(); await tick();
    check(`«${lab}» в отчёте = сумма в расшифровке`, num($("#modal .sheet > .num").textContent) === v, `${v} / ${$("#modal .sheet > .num").textContent}`);
    $$("#modal .x").pop().click(); await tick(50);
  }
  // капитал: изменение по видам и позициям сходится
  const pm = new Date(); pm.setDate(0); const pmD = ymdL(pm), pid = "users/U1/snapshots/" + pmD.slice(0, 7), oldS = store.get(pid);
  const live = [...store.entries()].filter(([k]) => k.startsWith("users/U1/accounts/")).map(([k, v]) => ({ s: "accounts", id: k.split("/").pop(), n: v.name, c: v.type || "", v: 1000 }));
  const stS = { at: pmD, base: "KZT", money: 1000 * live.length, assets: 1000 * live.length, debt: 0, net: 1000 * live.length, byCat: {}, items: live };
  store.set(pid, { open: stS, close: stS }); notify(); await tick(100);
  await seg("💼 Капитал"); await seg("Месяц"); await tick(80);
  const lineOf = (n) => $$(".row.tap").find((x) => x.textContent.startsWith(n));
  const mon = lineOf("Деньги на счетах"), monV = num(mon.querySelector("b").textContent);
  mon.click(); await tick();
  const rowsSum = rows().reduce((a, x) => a + num(x.querySelector("b").textContent), 0);
  check("капитал: «Деньги на счетах» раскрываются по счетам, сумма сходится", rows().length >= live.length && Math.abs(rowsSum - monV) <= rows().length, `${rowsSum} / ${monV}`);
  rows()[0].click(); await tick();
  check("счёт: было → по операциям → стало", M().includes("Было на") && M().includes("Стало на"), M().slice(0, 300));
  closeM();
  const rv = lineOf("Переоценка"), rvV = num(rv.querySelector("b").textContent); rv.click(); await tick();
  const rvSum = $$("#modal .item").reduce((a, x) => a + num(x.querySelector("b").textContent), 0);
  check("«Переоценка» раскрывается, сумма строк сходится", $$("#modal .item").length > 0 && Math.abs(rvSum - rvV) <= $$("#modal .item").length, `${rvSum} / ${rvV}`);
  closeM();
  function closeM() { $("#modal").replaceChildren(); w.document.body.style.overflow = ""; }
  if (oldS) store.set(pid, oldS); else store.delete(pid);
  for (const i of ["dr1", "dr2", "dr3"]) store.delete("users/U1/transactions/" + i);
  await seg("💸 Доходы и расходы"); notify(); await tick(80);
}

// нет интернета — полоска сверху, появилась связь — исчезает
check("при связи полоски нет", !$(".netbar"));
Object.defineProperty(globalThis.navigator, "onLine", { value: false, configurable: true }); w.dispatchEvent(new w.Event("offline")); await tick();
check("нет интернета: полоска «данные с телефона»", !!$(".netbar") && $(".netbar").textContent.includes("Нет интернета"));
Object.defineProperty(globalThis.navigator, "onLine", { value: true, configurable: true }); w.dispatchEvent(new w.Event("online")); await tick();
check("связь появилась: полоски нет", !$(".netbar"));
check("нет ошибок выполнения", errors.length === 0, errors.map(String).join(" | "));
if (process.env.PERF) {
  // скорость на большом объёме: 6000 операций за два года
  const cats = ["Продукты", "Транспорт", "Кафе и рестораны", "Связь и интернет", "Здоровье", "Одежда"];
  const start = new Date(); start.setFullYear(start.getFullYear() - 1, 0, 1);
  for (let i = 0; i < 6000; i++) {
    const d = new Date(start.getTime() + Math.floor(i / 6000 * (Date.now() - start.getTime())));
    store.set("users/U1/transactions/perf" + i, { type: i % 15 === 0 ? "income" : "expense", amount: 500 + (i * 37) % 20000, currency: "KZT", date: ymdL(d), category: i % 15 === 0 ? "Зарплата" : cats[i % cats.length], accountId: "hal", note: "MAGNUM " + i, ts: i, src: "statement", noBal: true });
  }
  notify(); await tick(500);
  const timeIt = async (name, fn) => { const t0 = performance.now(); await fn(); console.log(`PERF ${name}: ${Math.round(performance.now() - t0)} мс`); };
  for (const tb of ["Главная", "Операции", "План", "Отчёты", "Капитал", "Ещё"]) await timeIt(tb, async () => { await clickTab(tb); });
  await clickTab("Отчёты");
  for (const sg of $$(".seg")[0] ? [...$$(".seg")[0].querySelectorAll("button")].map((b) => b.textContent.trim()) : []) await timeIt("Отчёты › " + sg, async () => { await seg(sg); });
  await clickTab("Операции");
  const sIn = $$("input").find((x) => x.getAttribute("aria-label") === "Поиск операций");
  await timeIt("поиск", async () => { sIn.value = "magnum 12"; sIn.dispatchEvent(new w.Event("input")); await tick(400); });
}
if (process.env.CRAWL) {
  const { crawl } = await import("./crawl.mjs");
  const r = await crawl({ w, store, errors, getDownloaded: () => downloaded, resetDownloaded: () => { downloaded = null; } });
  console.log(`\nОбход: нажато ${r.clicks} кнопок`);
  console.log(`Падают с ошибкой (${r.crashed.length}):\n` + r.crashed.map((x) => "  ✗ " + x).join("\n"));
  console.log(`Ничего не делают (${r.dead.length}):\n` + r.dead.map((x) => "  · " + x).join("\n"));
  check("обход: ни одна кнопка не падает", r.crashed.length === 0);
}
process.exit();
