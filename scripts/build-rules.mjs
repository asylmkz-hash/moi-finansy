// Берёт правила категорий из приложения (index.html) и кладёт их в модуль для бота,
// чтобы бот подбирал категории так же, как приложение. Запускается перед деплоем и тестами.
import fs from "node:fs";
const html = fs.readFileSync(new URL("../index.html", import.meta.url), "utf8");
const parts = [
  /const MK_STOP = new Set\([\s\S]*?\]\);/,
  /function merchantKey\(s\) \{[\s\S]*?\n\}/,
  /const CAT_RULES = \[[\s\S]*?\n\];/,
  /function guessCategory\(desc, type, learned\) \{[\s\S]*?\n\}/
].map((re) => { const m = html.match(re); if (!m) throw new Error("Не найдено в index.html: " + re); return m[0]; });
const out = "// Создано scripts/build-rules.mjs из index.html — не править вручную.\n" + parts.join("\n") + "\nexport { guessCategory };\n";
fs.writeFileSync(new URL("../bot/rules.gen.mjs", import.meta.url), out);
console.log("Правила категорий обновлены:", out.length, "байт");
