// Поддельные Telegram API и Firestore REST для проверки бота.
import crypto from "node:crypto";
const { privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
process.env.TG_TOKEN = "T";
process.env.FIREBASE_SA = JSON.stringify({ project_id: "p", client_email: "sa@p", private_key: privateKey.export({ type: "pkcs8", format: "pem" }) });
const db = new Map(); // path -> fields (plain)
const enc = (v) => v === null || v === undefined ? { nullValue: null } : typeof v === "boolean" ? { booleanValue: v } : typeof v === "number" ? (Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v }) : typeof v === "string" ? { stringValue: v } : Array.isArray(v) ? { arrayValue: { values: v.map(enc) } } : { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, enc(x)])) } };
const dec = (v) => "stringValue" in v ? v.stringValue : "integerValue" in v ? Number(v.integerValue) : "doubleValue" in v ? v.doubleValue : "booleanValue" in v ? v.booleanValue : "nullValue" in v ? null : "timestampValue" in v ? v.timestampValue : "arrayValue" in v ? (v.arrayValue.values || []).map(dec) : Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, dec(x)]));
const ROOT = "projects/p/databases/(default)/documents";
const docJ = (path) => ({ name: `${ROOT}/${path}`, fields: enc(db.get(path)).mapValue.fields });
export const sent = []; export let updates = [];
const J = (o, status = 200) => ({ ok: status < 400, status, json: async () => o });
globalThis.fetch = async (url, opt = {}) => {
  url = String(url);
  if (url.includes("oauth2")) return J({ access_token: "tok" });
  if (url.includes("api.telegram.org")) {
    const m = url.split("/").pop();
    if (m === "getUpdates") { const off = JSON.parse(opt.body).offset; return J({ ok: true, result: updates.filter((u) => u.update_id >= off) }); }
    if (m === "sendDocument") { sent.push({ doc: opt.body.get("document").name, chat: opt.body.get("chat_id") }); return J({ ok: true }); }
    const b = JSON.parse(opt.body); sent.push({ chat: b.chat_id, text: b.text }); return J({ ok: true });
  }
  const u = new URL(url); let path = decodeURIComponent(u.pathname).replace(`/v1/${ROOT}`, "").replace(/^\//, "");
  if (path.endsWith(":commit")) {
    for (const w of JSON.parse(opt.body).writes) {
      if (w.update) { const p = w.update.name.replace(ROOT + "/", ""); if (w.currentDocument && w.currentDocument.exists === false && db.has(p)) return J({ error: { message: "exists" } }, 409); db.set(p, dec({ mapValue: { fields: w.update.fields } })); }
      if (w.transform) { const p = w.transform.document.replace(ROOT + "/", ""); const d = db.get(p) || {}; for (const t of w.transform.fieldTransforms) d[t.fieldPath] = (d[t.fieldPath] || 0) + dec(t.increment); db.set(p, d); }
    }
    return J({});
  }
  if (path.endsWith(":runQuery")) {
    const base = path.replace(":runQuery", ""); const q = JSON.parse(opt.body).structuredQuery; const [a, b] = q.where.compositeFilter.filters.map((f) => f.fieldFilter.value.stringValue);
    const out = [...db.keys()].filter((k) => k.startsWith(base + "/transactions/") && k.split("/").length === base.split("/").length + 2).filter((k) => db.get(k).date >= a && db.get(k).date <= b).map((k) => ({ document: docJ(k) }));
    return J(out);
  }
  const segs = path.split("/");
  if (opt.method === "GET" || !opt.method) {
    if (segs.length % 2 === 1) { const docs = [...db.keys()].filter((k) => k.startsWith(path + "/") && k.split("/").length === segs.length + 1).map(docJ); return J({ documents: docs }); }
    return db.has(path) ? J(docJ(path)) : J({ error: { message: "nf" } }, 404);
  }
  if (opt.method === "PATCH") {
    const data = dec({ mapValue: { fields: JSON.parse(opt.body).fields } });
    const masks = u.searchParams.getAll("updateMask.fieldPaths").map((x) => x.replace(/`/g, ""));
    const cur = masks.length ? { ...(db.get(path) || {}) } : {}; for (const k of masks.length ? masks : Object.keys(data)) cur[k] = data[k]; db.set(path, cur); return J(docJ(path));
  }
  throw new Error("unhandled " + url);
};
export { db };
