// «Мои финансы»: служебный обработчик.
//  • «Поделиться» выпиской (Android) — файлы кладём в кэш и открываем приложение;
//  • запуск без интернета: файлы приложения берём из сети (всегда свежие), а если сети нет — из сохранённой копии;
//    библиотеки Firebase (адрес с номером версии) — из кэша. Данные и вход (Firestore, Google) не трогаем;
//  • модули чтения выписок (lib/) сохраняем сразу — PDF читается без интернета.
const APP = "mf-app-v1";
const SHARE = "mf-share";
const NET_WAIT = 4000; // столько ждём сеть, потом открываем сохранённую копию

const LIB_FILES = ["lib/pdfjs-4.4.168/pdf.min.mjs", "lib/pdfjs-4.4.168/pdf.worker.min.mjs"];

async function saveLibs() {
  const c = await caches.open(APP);
  for (const f of LIB_FILES) {
    const url = new URL(f, self.registration.scope).href;
    if (!(await c.match(url))) { const res = await fetch(url); if (res.ok) await c.put(url, res); }
  }
}
const LIB_FIRST = 8000; // на медленной связи установку не держим: модули докачаются при следующем открытии приложения
self.addEventListener("install", (e) => { self.skipWaiting(); e.waitUntil(Promise.race([saveLibs().catch(() => {}), new Promise((r) => setTimeout(r, LIB_FIRST))])); });
self.addEventListener("activate", (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== APP && k !== SHARE) await caches.delete(k);
  await self.clients.claim();
})()));

const inScope = (u) => u.href.startsWith(self.registration.scope);
const isAppFile = (u) => inScope(u) && /\/(index\.html|config\.js|rates\.json|manifest\.webmanifest|icon-\d+\.png)?$/.test(u.pathname);
const isLib = (u) => u.origin === "https://www.gstatic.com" && u.pathname.startsWith("/firebasejs/");
const isOwnLib = (u) => inScope(u) && /\/lib\/.+\.mjs$/.test(u.pathname);

async function put(req, res) {
  try { if (res && res.ok) { const c = await caches.open(APP); await c.put(req, res); } } catch (e) { /* место в кэше закончилось — не страшно */ }
}
// сеть первой; нет сети или долго — сохранённая копия (свежая при этом докачивается и откроется в следующий раз)
async function networkFirst(e, req, isPage) {
  let saved;
  const net = fetch(req).then((res) => { saved = put(isPage ? new Request(new URL("./", self.registration.scope).href) : req, res.clone()); return res; });
  e.waitUntil(net.then(() => saved, () => {}));
  const timeout = new Promise((resolve) => setTimeout(resolve, NET_WAIT, null));
  try {
    const first = await Promise.race([net, timeout]);
    if (first) return first;
  } catch (e) { /* нет сети */ }
  const cached = isPage ? await caches.match(new URL("./", self.registration.scope).href) : await caches.match(req, { ignoreSearch: true });
  if (cached) return cached;
  return net; // копии нет — ждём сеть дальше (или ошибка, как без обработчика)
}
async function cacheFirst(req) {
  const hit = await caches.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  put(req, res.clone());
  return res;
}
// свои модули: из кэша; «?r=…» — повтор после сбоя: берём из сети заново и обновляем копию
async function ownLib(e, u) {
  const key = u.origin + u.pathname;
  const hit = await caches.match(key);
  if (hit && !u.search) return hit;
  try {
    const res = await fetch(key, { cache: u.search ? "reload" : "default" });
    if (res.ok || !hit) { e.waitUntil(put(key, res.clone())); return res; }
  } catch (err) { if (!hit) throw err; }
  return hit;
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  const u = new URL(req.url);
  if (req.method === "POST" && u.pathname.endsWith("/share-target")) return e.respondWith(shareTarget(e));
  if (req.method !== "GET") return;
  if (req.mode === "navigate" && inScope(u)) { e.waitUntil(saveLibs().catch(() => {})); return e.respondWith(networkFirst(e, req, true)); }
  if (isAppFile(u)) return e.respondWith(networkFirst(e, req, false));
  if (isLib(u)) return e.respondWith(cacheFirst(req));
  if (isOwnLib(u)) return e.respondWith(ownLib(e, u));
});

async function shareTarget(e) {
  const back = new URL("./?share=1", self.registration.scope).href;
  try {
    const fd = await e.request.formData();
    const files = fd.getAll("files").filter((f) => f && typeof f === "object" && f.name);
    const c = await caches.open(SHARE);
    for (const k of await c.keys()) await c.delete(k);
    let i = 0;
    for (const f of files) {
      await c.put(new Request(new URL("./shared/" + i++ + "?name=" + encodeURIComponent(f.name), self.registration.scope).href),
        new Response(f, { headers: { "content-type": f.type || "application/octet-stream" } }));
    }
  } catch (err) { /* откроем приложение и попросим загрузить вручную */ }
  return Response.redirect(back, 303);
}
