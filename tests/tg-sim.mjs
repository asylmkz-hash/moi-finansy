// Поддельные Telegram Bot API и Firestore REST для проверки бота без сети.
import crypto from "node:crypto";
const { privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
export const SA = { project_id: "p", client_email: "sa@p", private_key: privateKey.export({ type: "pkcs8", format: "pem" }) };
process.env.TG_TOKEN = "T";
process.env.FIREBASE_SA = JSON.stringify(SA);
export const db = new Map();
export const sent = [];
export const updates = [];
export const hook = { url: "" };
export const files = new Map(); // file_id -> Uint8Array
export const calls = [];
const enc = (v) => v === null || v === undefined ? { nullValue: null } : typeof v === "boolean" ? { booleanValue: v } : typeof v === "number" ? (Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v }) : typeof v === "string" ? { stringValue: v } : Array.isArray(v) ? { arrayValue: { values: v.map(enc) } } : { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, enc(x)])) } };
const dec = (v) => "stringValue" in v ? v.stringValue : "integerValue" in v ? Number(v.integerValue) : "doubleValue" in v ? v.doubleValue : "booleanValue" in v ? v.booleanValue : "nullValue" in v ? null : "timestampValue" in v ? v.timestampValue : "arrayValue" in v ? (v.arrayValue.values || []).map(dec) : Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, dec(x)]));
const ROOT = "projects/p/databases/(default)/documents";
const docJ = (path) => ({ name: `${ROOT}/${path}`, fields: enc(db.get(path)).mapValue.fields });
const J = (o, status = 200) => ({ ok: status < 400, status, json: async () => o, arrayBuffer: async () => new ArrayBuffer(0) });
const splitPath = (fp) => (fp.match(/`[^`]*`|[^.]+/g) || []).map((x) => x.replace(/`/g, ""));
globalThis.fetch = async (url, opt = {}) => {
  url = String(url);
  if (url.includes("oauth2")) return J({ access_token: "tok" });
  if (url.startsWith("https://api.telegram.org/file/botT/")) {
    const id = url.split("/").pop();
    const b = files.get(id);
    return b ? { ok: true, status: 200, arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) } : J({}, 404);
  }
  if (url.includes("api.telegram.org")) {
    const m = url.split("/").pop();
    calls.push(m);
    if (m === "getWebhookInfo") return J({ ok: true, result: { url: hook.url } });
    if (m === "getUpdates") { if (hook.url) return J({ ok: false, error_code: 409 }, 409); const off = JSON.parse(opt.body).offset; return J({ ok: true, result: updates.filter((u) => u.update_id >= off) }); }
    if (m === "getFile") { const id = JSON.parse(opt.body).file_id; return J(files.has(id) ? { ok: true, result: { file_path: "voice/" + id } } : { ok: false }); }
    if (m === "sendDocument") { sent.push({ doc: opt.body.get("document").name, chat: opt.body.get("chat_id") }); return J({ ok: true }); }
    const b = JSON.parse(opt.body); sent.push({ chat: String(b.chat_id), text: b.text }); return J({ ok: true });
  }
  if (!url.includes("firestore.googleapis.com")) throw new Error("неожиданный адрес " + url);
  const u = new URL(url); const path = decodeURIComponent(u.pathname).replace(`/v1/${ROOT}`, "").replace(/^\//, "");
  if (path.endsWith(":commit")) {
    const writes = JSON.parse(opt.body).writes;
    for (const w of writes) if (w.update && w.currentDocument && w.currentDocument.exists === false && db.has(w.update.name.replace(ROOT + "/", ""))) return J({ error: { message: "ALREADY_EXISTS" } }, 409);
    for (const w of writes) {
      if (w.update) db.set(w.update.name.replace(ROOT + "/", ""), dec({ mapValue: { fields: w.update.fields } }));
      if (w.transform) { const p = w.transform.document.replace(ROOT + "/", ""); const d = { ...(db.get(p) || {}) }; for (const t of w.transform.fieldTransforms) d[t.fieldPath] = (d[t.fieldPath] || 0) + dec(t.increment); db.set(p, d); }
    }
    return J({});
  }
  if (path.endsWith(":runQuery")) {
    const base = path.replace(":runQuery", ""); const q = JSON.parse(opt.body).structuredQuery; const [a, b] = q.where.compositeFilter.filters.map((f) => f.fieldFilter.value.stringValue);
    return J([...db.keys()].filter((k) => k.startsWith(base + "/transactions/") && k.split("/").length === base.split("/").length + 2).filter((k) => db.get(k).date >= a && db.get(k).date <= b).map((k) => ({ document: docJ(k) })));
  }
  const segs = path.split("/");
  if (!opt.method || opt.method === "GET") {
    if (segs.length % 2 === 1) return J({ documents: [...db.keys()].filter((k) => k.startsWith(path + "/") && k.split("/").length === segs.length + 1).map(docJ) });
    return db.has(path) ? J(docJ(path)) : J({ error: { message: "nf" } }, 404);
  }
  if (opt.method === "PATCH") {
    const data = dec({ mapValue: { fields: JSON.parse(opt.body).fields } });
    const masks = u.searchParams.getAll("updateMask.fieldPaths").map(splitPath);
    const cur = structuredClone(db.get(path) || {});
    for (const fp of masks) {
      let src = data, dst = cur;
      for (let i = 0; i < fp.length - 1; i++) { src = src && src[fp[i]]; dst = dst[fp[i]] = dst[fp[i]] && typeof dst[fp[i]] === "object" ? dst[fp[i]] : {}; }
      const k = fp[fp.length - 1];
      if (src && k in src) dst[k] = src[k]; else delete dst[k];
    }
    db.set(path, cur); return J(docJ(path));
  }
  throw new Error("unhandled " + url);
};
