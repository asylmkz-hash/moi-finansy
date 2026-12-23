// Обход всех экранов: нажимает каждую кнопку на каждом экране и в каждом открывшемся окне
// и ищет кнопки, которые ничего не делают или падают с ошибкой.
// Запуск: CRAWL=1 node run.mjs ../index.html (после основного сценария, на заполненных данных).
export async function crawl({ w, store, errors, getDownloaded, resetDownloaded }) {
  const doc = w.document;
  const app = doc.getElementById("app");
  const modal = doc.getElementById("modal");
  const tick = (ms = 25) => new Promise((r) => setTimeout(r, ms));
  let printed = 0, prompted = 0, opened = 0;
  w.print = () => { printed++; };
  w.prompt = () => { prompted++; return null; };
  w.open = () => { opened++; return null; };
  const SKIP = /^(Выйти|Обновить страницу|Обновить сейчас|Установить|Войти через Google|Забыли пароль\?|Отправить письмо ещё раз|Я подтвердил)$/;
  const label = (b) => (b.getAttribute("aria-label") || b.textContent || b.title || "").replace(/\s+/g, " ").trim().slice(0, 60);
  const vals = () => [...doc.querySelectorAll("input,select,textarea")].map((e) => e.type === "checkbox" ? e.checked : e.value).join("\u0001");
  const snapshot = () => [app.innerHTML, modal.innerHTML, vals(), [...doc.querySelectorAll(".toast")].map((t) => t.textContent).join("|"),
    JSON.stringify([...store.entries()]), printed, prompted, opened, !!getDownloaded(), doc.activeElement && doc.activeElement.outerHTML.slice(0, 80)].join("\u0002");
  const closeAll = async () => { modal.replaceChildren(); doc.body.style.overflow = ""; doc.querySelectorAll(".toast").forEach((t) => t.remove()); await tick(); };
  const navBtn = (lab) => [...doc.querySelectorAll("nav button")].find((b) => b.getAttribute("aria-label") === lab);
  const tabs = [...doc.querySelectorAll("nav button")].map((b) => b.getAttribute("aria-label"));
  const appButtons = () => [...app.querySelectorAll("button")].filter((b) => !b.closest("nav") && !b.disabled && b.offsetParent !== undefined);
  const segsOf = () => [...app.querySelectorAll(".seg")].slice(0, 1).flatMap((s) => [...s.querySelectorAll("button")].map((b) => b.textContent.trim()));

  async function goto(tab, segLabel) {
    await closeAll();
    const other = tabs.find((t) => t !== tab);
    navBtn(other).click(); await tick();
    navBtn(tab).click(); await tick(40);
    if (segLabel) { const b = [...app.querySelectorAll(".seg")][0] && [...[...app.querySelectorAll(".seg")][0].querySelectorAll("button")].find((x) => x.textContent.trim() === segLabel); if (b) { b.click(); await tick(40); } }
  }
  // служебные слова на экране (false, null, NaN) — ошибка
  const junkText = () => { for (const root of [app, modal]) { const tw = doc.createTreeWalker(root, 4); let n; while ((n = tw.nextNode())) { const v = n.nodeValue.trim(); if (/^(false|true|null|undefined)$|\bNaN\b|\[object|undefined/.test(v)) return v.slice(0, 60); } } return ""; };
  const dead = [], crashed = [], seen = new Set();
  let clicks = 0;
  async function press(b) {
    const e0 = errors.length, before = snapshot();
    resetDownloaded();
    b.click(); clicks++;
    await tick(60);
    const after = snapshot();
    const junk = junkText(); if (junk) errors.push(`на экране напечатано «${junk}»`);
    return { changed: before !== after, err: errors.length > e0 ? errors.slice(e0).map(String).join(" | ").slice(0, 200) : "" };
  }
  for (const tab of tabs) {
    await goto(tab);
    const segs = segsOf();
    for (const sg of segs.length ? segs : [null]) {
      await goto(tab, sg);
      const where = tab + (sg ? " › " + sg : "");
      const n = appButtons().length;
      for (let i = 0; i < n; i++) {
        await goto(tab, sg);
        const b = appButtons()[i];
        if (!b) break;
        const lb = label(b);
        if (SKIP.test(lb) || [...app.querySelectorAll(".seg")][0]?.contains(b)) continue;
        const key = where + "|" + lb;
        if (seen.has(key)) continue;
        seen.add(key);
        const r = await press(b);
        if (r.err) crashed.push(`${where} › «${lb}»: ${r.err}`);
        else if (!r.changed) dead.push(`${where} › «${lb}»`);
        // открылось окно — нажимаем кнопки в нём (на один уровень)
        if (modal.querySelector("button")) {
          const mlabels = [...modal.querySelectorAll("button")].map(label);
          for (let j = 0; j < mlabels.length; j++) {
            const ml = mlabels[j];
            if (SKIP.test(ml) || /^(×|Закрыть)$/.test(ml)) continue;
            const mkey = key + " › " + ml;
            if (seen.has(mkey)) continue;
            seen.add(mkey);
            await goto(tab, sg);
            const b2 = appButtons()[i];
            if (!b2 || label(b2) !== lb) break;
            b2.click(); await tick(60);
            const mb = [...modal.querySelectorAll("button")].filter((x) => label(x) === ml)[0];
            if (!mb) continue;
            const r2 = await press(mb);
            if (r2.err) crashed.push(`${where} › «${lb}» › «${ml}»: ${r2.err}`);
            else if (!r2.changed) dead.push(`${where} › «${lb}» › «${ml}»`);
          }
        }
      }
    }
  }
  await closeAll();
  return { dead, crashed, clicks };
}
