// Проверка служебного обработчика (sw.js) в имитации браузера: сеть есть, сети нет, медленная сеть,
// библиотеки Firebase, запросы к данным, «Поделиться».
import fs from "node:fs";
import vm from "node:vm";
const src = fs.readFileSync(new URL("../sw.js", import.meta.url), "utf8");
let failed = 0;
const ok = (n, c, x = "") => { console.log((c ? "OK   " : "FAIL ") + n + (c ? "" : "  → " + x)); if (!c) { failed++; process.exitCode = 1; } };
const SCOPE = "https://asylmkz-hash.github.io/moi-finansy/";
const stores = new Map();
const keyOf = (r, ignoreSearch) => { const u = new URL(typeof r === "string" ? r : r.url); if (ignoreSearch) u.search = ""; return u.href; };
const cacheObj = (name) => { if (!stores.has(name)) stores.set(name, new Map()); const m = stores.get(name);
  return { put: async (r, res) => { m.set(keyOf(r), res); }, match: async (r, o = {}) => { for (const [k, v] of m) if (k === keyOf(r, o.ignoreSearch) || (o.ignoreSearch && keyOf(k, true) === keyOf(r, true))) return v.clone(); },
    keys: async () => [...m.keys()].map((k) => new Request(k)), delete: async (r) => m.delete(keyOf(r)) }; };
const caches = { open: async (n) => cacheObj(n), keys: async () => [...stores.keys()], delete: async (n) => stores.delete(n),
  match: async (r, o) => { for (const n of stores.keys()) { const hit = await cacheObj(n).match(r, o); if (hit) return hit; } } };
let net = "on"; const fetched = [];
const fetchMock = async (req) => { const u = typeof req === "string" ? req : req.url; fetched.push(u);
  if (net === "off") throw new TypeError("Failed to fetch");
  if (net === "slow") await new Promise((r) => setTimeout(r, 6000));
  return new Response("BODY " + new URL(u).pathname + " v" + version, { status: 200 }); };
let version = 1;
const handlers = {};
const self = { addEventListener: (t, f) => { handlers[t] = f; }, skipWaiting: () => {}, clients: { claim: async () => {} }, registration: { scope: SCOPE }, location: new URL(SCOPE + "sw.js") };
vm.runInNewContext(src, { self, caches, fetch: fetchMock, Request, Response, URL, setTimeout, Promise, console, encodeURIComponent });
let lastJobs = null; // фоновые дела обработчика (waitUntil)
async function go(url, { mode = "cors", method = "GET", body } = {}) {
  let p = null;
  const req = new Request(url, { method, body, ...(mode === "navigate" ? {} : { mode }) });
  Object.defineProperty(req, "mode", { value: mode });
  const jobs = [];
  handlers.fetch({ request: req, respondWith: (x) => { p = Promise.resolve(x); }, waitUntil: (x) => { jobs.push(x); } });
  lastJobs = Promise.allSettled(jobs);
  if (!p) return null; // не перехвачено — браузер сам
  try { const r = await p; return r; } catch (e) { return "ERR"; }
}
const text = async (r) => (r && r !== "ERR" ? await r.text() : String(r));
// установка: модули чтения PDF сохраняются сразу; если сети нет — установка всё равно проходит
const PDF = SCOPE + "lib/pdfjs-4.4.168/pdf.min.mjs", XLS = SCOPE + "lib/xlsx-0.18.5/xlsx.mjs";
const install = async () => { let p; handlers.install({ waitUntil: (x) => { p = x; } }); await p; };
net = "off"; await install(); ok("установка без сети не падает", true);
net = "on"; await install();
ok("при установке сохранены оба файла PDF-модуля", fetched.filter((u) => u.includes("/lib/pdfjs")).length >= 2 && !!(await caches.match(PDF)) && !!(await caches.match(PDF.replace("pdf.min", "pdf.worker.min"))));
const nInst = fetched.length; await install(); ok("повторная установка не качает их заново", fetched.length === nInst);
await handlers.activate({ waitUntil: (p) => p });
// онлайн: страница из сети и сохранена
let r = await go(SCOPE + "?share=1", { mode: "navigate" });
ok("онлайн: страница из сети", (await text(r)).includes("v1"));
r = await go(SCOPE + "config.js"); ok("онлайн: config.js из сети", (await text(r)).includes("config.js v1"));
r = await go("https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js"); ok("библиотека Firebase загружена", (await text(r)).includes("firebase-app.js"));
// новая версия на сайте — онлайн всегда свежая
version = 2;
r = await go(SCOPE, { mode: "navigate" }); ok("онлайн: всегда свежая версия", (await text(r)).includes("v2"));
// без сети: всё из сохранённой копии
net = "off";
r = await go(SCOPE + "index.html", { mode: "navigate" }); let b = await text(r); ok("без сети: страница из копии (последняя версия)", b.includes("v2"), b);
r = await go(SCOPE + "config.js?x=1"); ok("без сети: config.js из копии", (await text(r)).includes("config.js"));
const n0 = fetched.length;
r = await go("https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js"); ok("без сети: Firebase из кэша, без запроса в сеть", (await text(r)).includes("firebase-app.js") && fetched.length === n0);
r = await go("https://firestore.googleapis.com/google.firestore.v1.Firestore/Listen"); ok("запросы к данным не перехватываются", r === null);
r = await go("https://asylmkz-hash.github.io/remont/", { mode: "navigate" }); ok("приложение «Ремонт» не перехватывается", r === null);
r = await go(SCOPE + "tests/run.mjs"); ok("прочие файлы не кэшируются", r === null);
// модули чтения выписок
let n1 = fetched.length;
r = await go(PDF); ok("без сети: PDF-модуль из кэша, без запроса в сеть", (await text(r)).includes("pdf.min.mjs") && fetched.length === n1);
r = await go(PDF + "?r=abc"); ok("без сети: повтор «?r=» тоже отдаёт сохранённый модуль", (await text(r)).includes("pdf.min.mjs") && fetched.length === n1 + 1);
r = await go(XLS); ok("без сети: Excel-модуль ещё не сохранён — ошибка", r === "ERR");
net = "on"; version = 3;
r = await go(PDF + "?r=def"); ok("повтор «?r=» берёт модуль из сети заново", (await text(r)).includes("v3"));
await new Promise((f) => setTimeout(f, 20));
r = await go(PDF); ok("и обновляет сохранённую копию (одну, без «?r=»)", (await text(r)).includes("v3") && (await cacheObj("mf-app-v1").keys()).filter((q) => q.url.includes("pdf.min.mjs")).length === 1);
r = await go(XLS); ok("Excel-модуль сохраняется при первом чтении", (await text(r)).includes("xlsx.mjs"));
net = "off"; await new Promise((f) => setTimeout(f, 20));
r = await go(XLS); ok("без сети: Excel-модуль из кэша", (await text(r)).includes("xlsx.mjs"));
version = 2;
r = await go(SCOPE + "manifest.webmanifest"); ok("без сети и без копии — обычная ошибка", r === "ERR");
// медленная сеть: через 4 секунды копия
net = "slow"; const vOld = version; version = 4;
const t0 = Date.now();
r = await go(SCOPE, { mode: "navigate" }); ok("медленная сеть: копия через ~4 с", (await text(r)).includes("v" + vOld) && Date.now() - t0 < 5500, Date.now() - t0);
await lastJobs; b = await text(await caches.match(SCOPE));
ok("медленная сеть: свежая версия докачалась в фоне — откроется в следующий раз", b.includes("v4"), b);
// медленная установка не держит приложение: модули докачаются при следующем открытии
stores.clear(); const t1 = Date.now(); await install(); ok("установка на медленной сети — не дольше 8 с", Date.now() - t1 < 8600, Date.now() - t1);
net = "on"; await new Promise((f) => setTimeout(f, 5000)); stores.clear();
await go(SCOPE, { mode: "navigate" }); await lastJobs; ok("открыли приложение — недостающие модули сохранены", !!(await caches.match(PDF)) && !!(await caches.match(PDF.replace("pdf.min", "pdf.worker.min"))));
// «Поделиться» выпиской
const fd = new FormData(); fd.append("files", new File(["%PDF"], "vypiska.pdf", { type: "application/pdf" }));
r = await go(SCOPE + "share-target", { method: "POST", body: fd });
ok("«Поделиться»: файл сохранён, переход в приложение", r && r.status === 303 && (await cacheObj("mf-share").keys()).length === 1);
console.log(failed ? `Ошибок: ${failed}` : "Служебный обработчик: все проверки пройдены");
