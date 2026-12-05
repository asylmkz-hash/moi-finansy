// «Мои финансы»: служебный обработчик только для «Поделиться» выпиской (Android).
// Ничего не кэширует: приложение всегда загружается из сети, как раньше.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "POST" || !u.pathname.endsWith("/share-target")) return;
  e.respondWith((async () => {
    const back = new URL("./?share=1", self.registration.scope).href;
    try {
      const fd = await e.request.formData();
      const files = fd.getAll("files").filter((f) => f && typeof f === "object" && f.name);
      const c = await caches.open("mf-share");
      for (const k of await c.keys()) await c.delete(k);
      let i = 0;
      for (const f of files) {
        await c.put(new Request(new URL("./shared/" + i++ + "?name=" + encodeURIComponent(f.name), self.registration.scope).href),
          new Response(f, { headers: { "content-type": f.type || "application/octet-stream" } }));
      }
    } catch (err) { /* откроем приложение и попросим загрузить вручную */ }
    return Response.redirect(back, 303);
  })());
});
