// Synchro bancaire : Régie <-> petit serveur Cloudflare <-> Enable Banking <-> la banque.
// Les réglages (adresse du serveur, code, accès bancaire, comptes reliés) sont dans settings.bank,
// donc partagés entre l'ordi et le téléphone par Dropbox.

export const STATE = "regie-banque";
const dayDiff = (a, b) => Math.abs((Date.parse(a) - Date.parse(b)) / 864e5);

export async function api(cfg, method, path, body) {
  let r;
  try {
    r = await fetch(cfg.url.replace(/\/+$/, "") + path, {
      method, headers: { "X-Regie-Code": cfg.code, ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch { throw Object.assign(new Error("offline"), { code: "offline" }); }
  const txt = await r.text();
  let j = null; try { j = JSON.parse(txt); } catch {}
  if (!r.ok) {
    const code = r.status === 401 && j?.error === "code" ? "code" : j?.error === "config" ? "config" : j?.error === "key" ? "key"
      : /EXPIRED_SESSION|SESSION_EXPIRED|expired/i.test(txt) ? "expired" : "http";
    throw Object.assign(new Error(code), { code, status: r.status, detail: txt.slice(0, 300) });
  }
  return j;
}

// banques populaires proposées par Enable Banking en France
export async function listBanks(cfg) {
  const j = await api(cfg, "GET", "/aspsps?country=FR");
  return (j.aspsps || []).filter(a => /banque populaire|bred|casden|crédit coopératif|credit cooperatif/i.test(a.name)).map(a => a.name).sort();
}

export async function startAuth(cfg, bankName, redirect, days = 180) {
  const validUntil = new Date(Date.now() + days * 864e5).toISOString();
  const j = await api(cfg, "POST", "/auth", { access: { valid_until: validUntil }, aspsp: { name: bankName, country: "FR" }, state: STATE, redirect_url: redirect, psu_type: "personal" });
  return j.url;
}

export async function finishAuth(cfg, code) {
  const j = await api(cfg, "POST", "/sessions", { code });
  return {
    id: j.session_id,
    validUntil: j.access?.valid_until || "",
    bank: j.aspsp?.name || "",
    accounts: (j.accounts || []).map(a => ({ uid: a.uid, name: a.name || a.product || "", iban: a.account_id?.iban || "", product: a.product || "" })),
  };
}

// devine le compte Régie qui correspond à un compte de la banque
export function guessAccount(ba, accounts) {
  const s = (ba.name + " " + ba.product).toLowerCase();
  const by = re => accounts.find(a => re.test(a.name.toLowerCase()))?.id;
  if (/tirelire|[ée]pargne|livret(?! a\b)|pel\b|cel\b/.test(s)) return "";
  if (/joint|\bou (m|mme|mr|mlle)\b|\bou madame|\bou monsieur/.test(s)) return by(/joint/) || "";
  if (/ldds|d[ée]veloppement durable/.test(s)) return by(/ldds/) || "";
  if (/livret a\b|livret a$/.test(s)) return by(/livret a/) || "";
  if (/assurance|vie/.test(s)) return by(/assurance/) || "";
  if (/pr[eê]t|cr[ée]dit/.test(s)) return by(/pr[eê]t/) || "";
  // le compte principal seulement pour un compte courant à un seul titulaire
  if (/ch[eè]que|courant|d[ée]p[oô]t/.test(s)) return accounts.find(a => a.main)?.id || "";
  return "";
}

export async function fetchTxs(cfg, uid, dateFrom) {
  const out = [];
  let ck = "";
  for (let i = 0; i < 40; i++) {
    const q = new URLSearchParams({ date_from: dateFrom }); if (ck) q.set("continuation_key", ck);
    const j = await api(cfg, "GET", `/accounts/${encodeURIComponent(uid)}/transactions?${q}`);
    out.push(...(j.transactions || []));
    ck = j.continuation_key || "";
    if (!ck) break;
  }
  return out;
}

export async function fetchBalance(cfg, uid) {
  const j = await api(cfg, "GET", `/accounts/${encodeURIComponent(uid)}/balances`);
  return pickBalance(j.balances || []);
}

export function pickBalance(list) {
  for (const t of ["CLBD", "ITBD", "XPCD", "ITAV", "CLAV", "OTHR"]) {
    const b = list.find(x => x.balance_type === t);
    if (b) return { amount: Math.round(Number(b.balance_amount.amount) * 100) / 100, date: (b.reference_date || "").slice(0, 10) };
  }
  return list[0] ? { amount: Number(list[0].balance_amount.amount), date: (list[0].reference_date || "").slice(0, 10) } : null;
}

// opération Enable Banking -> forme d'une ligne de relevé importé
export function toParsed(t) {
  if (t.status && t.status !== "BOOK") return null;
  const date = (t.booking_date || t.value_date || t.transaction_date || "").slice(0, 10);
  let amount = Number(t.transaction_amount?.amount);
  if (!date || !amount) return null;
  if (t.credit_debit_indicator === "DBIT") amount = -Math.abs(amount); else if (t.credit_debit_indicator === "CRDT") amount = Math.abs(amount);
  const other = amount < 0 ? t.creditor?.name : t.debtor?.name;
  const rem = (t.remittance_information || []).map(x => String(x).trim()).filter(Boolean);
  // paiement par carte : la 1re ligne n'est que la date et le n° de carte (« 061226 CB****7368 »), le commerçant vient après
  const label = (other || rem.find(x => !isCardRef(x)) || rem[0] || t.bank_transaction_code?.description || "Opération").trim();
  const detail = rem.filter(x => x !== label && !isCardRef(x)).join(" · ");
  const id = t.entry_reference || t.transaction_id || "";
  return { date, amount: Math.round(amount * 100) / 100, label, detail, bankCat: "", ...(id ? { fitid: "eb:" + id } : {}) };
}

export const isCardRef = s => /^\d{6}\s*CB\*+\d+$/i.test(String(s || "").trim());

// Répare une opération déjà synchronisée dont le nom est resté « 061226 CB****7368 » : le commerçant est dans le détail.
export function repairCardLabel(t) {
  if (!(t.key || "").includes("|eb:") || !isCardRef(t.label)) return null;
  const parts = String(t.detail || "").split(" · ").map(x => x.trim()).filter(Boolean);
  if (!parts.length) return null;
  return { ...t, label: parts[0], detail: parts.slice(1).join(" · ") };
}

// Retire ce qui est déjà là par un import de relevé (même compte, même montant, 4 jours d'écart au plus).
export function dropKnown(parsed, accountId, existing) {
  const pool = existing.filter(t => t.accountId === accountId && !t.manual && !(t.key || "").includes("|eb:"));
  const used = new Set();
  return parsed.filter(p => {
    const m = pool.find(t => !used.has(t.id) && Math.abs(t.amount - p.amount) < 0.005 && dayDiff(t.date, p.date) <= 4);
    if (m) { used.add(m.id); return false; }
    return true;
  });
}

// nom lisible du type de compte renvoyé par la banque
export function kindLabel(product) {
  const p = (product || "").trim().toLowerCase();
  if (!p) return "";
  if (/ch[eè]que|courant/.test(p)) return "Compte courant";
  return p.charAt(0).toUpperCase() + p.slice(1);
}
