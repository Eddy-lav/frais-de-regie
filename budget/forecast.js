// Prévision du solde du compte principal et alertes. Pur calcul : pas d'accès au DOM ni au stockage.
import * as L from "./logic.js";

const DAY = 864e5;
const addDays = (d, n) => L.todayStr(new Date(Date.parse(d + "T12:00:00") + n * DAY));
const median = a => { const s = a.slice().sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0; };
const round = n => Math.round(n * 100) / 100;
const clampDay = (month, day) => `${month}-${String(Math.min(day, L.lastDayOfMonth(month))).padStart(2, "0")}`;
const nextMonth = m => { const [y, mm] = m.split("-").map(Number); return mm === 12 ? `${y + 1}-01` : `${y}-${String(mm + 1).padStart(2, "0")}`; };

export const DEFAULT_ALERTS = { low: null, big: true, unusual: true, newPrlv: true, cap: true, late: false };
export const alertCfg = settings => ({ ...DEFAULT_ALERTS, ...(settings.alerts || {}) });

// ARE : montant moyen des 3 derniers versements et jour habituel
export function areHabit(txs, accId, today) {
  const are = txs.filter(t => t.accountId === accId && t.cat === "are" && t.amount > 0 && t.date < today).sort((a, b) => a.date < b.date ? 1 : -1);
  if (are.length < 2) return null;
  const last = are.slice(0, 3);
  const amount = round(last.reduce((s, t) => s + t.amount, 0) / last.length);
  return { amount, day: median(last.map(t => +t.date.slice(8))), lastDate: are[0].date };
}

// Dépenses courantes par jour : moyenne des 3 derniers mois, hors charges fixes reconnues
export function dailySpend(data, accId, today) {
  const month = L.ym(today);
  const prev = L.prevMonths(month, 3);
  const txs = data.txs.filter(t => t.accountId === accId);
  const months = prev.filter(m => txs.some(t => L.ym(t.date) === m));
  if (!months.length) return 0;
  const charges = data.charges.filter(c => c.accountId === accId);
  let tot = 0;
  for (const m of months) {
    const fixed = new Set(charges.map(c => L.chargeMatch(c, txs, m)?.id).filter(Boolean));
    tot -= txs.filter(t => L.ym(t.date) === m && L.catType(t.cat) === "dep" && !fixed.has(t.id)).reduce((s, t) => s + t.amount, 0);
  }
  return Math.max(0, tot / months.length / 30.4);
}

// Prévision jour par jour sur `days` jours. owed : frais pro pas encore remboursés [{amount, label}].
export function forecast(data, { owed = [], days = 42, now = new Date() } = {}) {
  const today = L.todayStr(now);
  const main = data.accounts.find(a => a.main) || data.accounts.find(a => a.kind === "courant");
  if (!main) return null;
  const start = L.balanceOf(main, data.txs);
  if (start == null) return null;
  const end = addDays(today, days);
  const events = [];
  const mtx = data.txs.filter(t => t.accountId === main.id);
  // charges fixes : ce mois-ci si pas encore passées, puis chaque mois
  for (let m = L.ym(today); m <= L.ym(end); m = nextMonth(m)) {
    for (const c of data.charges.filter(c => c.accountId === main.id)) {
      if (m === L.ym(today) && L.chargeMatch(c, mtx, m)) continue;
      let d = clampDay(m, Number(c.day) || 1);
      if (d < today) { if (m === L.ym(today)) d = today; else continue; }
      if (d <= end) events.push({ date: d, amount: -Number(c.amount || 0), label: c.name, kind: "charge" });
    }
  }
  // ARE attendue
  const are = areHabit(data.txs, main.id, today);
  if (are) {
    for (let m = L.ym(today); m <= L.ym(end); m = nextMonth(m)) {
      if (m === L.ym(are.lastDate)) continue;
      let d = clampDay(m, are.day);
      if (d < today) d = addDays(today, 1);
      if (d <= end) events.push({ date: d, amount: are.amount, label: "ARE", kind: "are", sub: "moyenne de tes 3 derniers versements" });
    }
  }
  // rentrées prévues notées à la main (cachets…), sauf si déjà arrivées sur le compte
  for (const p of data.settings.planned || []) {
    if (p.deleted || !p.date || p.date > end) continue;
    const got = mtx.find(t => t.amount > 0 && Math.abs(t.amount - p.amount) <= Math.max(1, p.amount * .02) && Math.abs(Date.parse(t.date) - Date.parse(p.date)) <= 10 * DAY);
    if (got) continue;
    if (p.date < addDays(today, -7)) continue;
    events.push({ date: p.date < today ? today : p.date, amount: Number(p.amount), label: p.label || "Rentrée prévue", kind: "planned", id: p.id });
  }
  // frais pro à se faire rembourser : attendus dans deux semaines
  const owedTot = owed.reduce((s, x) => s + (Number(x.amount) || 0), 0);
  if (owedTot > 0) events.push({ date: addDays(today, 14), amount: round(owedTot), label: "Frais pro à te faire rembourser", kind: "frais" });
  events.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
  // courbe
  const daily = dailySpend(data, main.id, today);
  const points = [];
  let bal = start, min = { date: today, bal: start };
  for (let i = 0; i <= days; i++) {
    const d = addDays(today, i);
    if (i > 0) bal -= daily;
    for (const e of events) if (e.date === d) bal += e.amount;
    points.push({ date: d, bal: round(bal) });
    if (bal < min.bal) min = { date: d, bal: round(bal) };
  }
  return { main, start, today, end, events, points, min, daily: round(daily), are };
}

// Alertes du moment. Chaque alerte a un id stable pour pouvoir la masquer.
export function alerts(data, { fc = null, owedItems = [], capsOver = [], now = new Date() } = {}) {
  const cfg = alertCfg(data.settings);
  const today = L.todayStr(now);
  const seen = new Set(data.settings.alertsSeen || []);
  const out = [];
  const accName = id => data.accounts.find(a => a.id === id)?.name || "";
  const courant = data.accounts.filter(a => a.kind === "courant").map(a => a.id);
  const low = cfg.low == null || cfg.low === "" ? Number(data.settings.cushion || 0) : Number(cfg.low);
  // solde bas : seulement sur les 3 prochaines semaines (au-delà, les cachets pas encore notés manquent)
  const near = fc ? fc.points.filter(p => p.date <= addDays(today, 21)) : [];
  const nearMin = near.reduce((m, p) => p.bal < m.bal ? p : m, near[0] || { bal: Infinity });
  if (fc && nearMin.bal < low) {
    const dip = near.find(p => p.bal < low);
    out.push({ id: `low|${L.ym(dip.date)}`, level: "hot", title: dip.date === today ? "Solde sous ton seuil" : `Solde bas prévu le ${dip.date.slice(8, 10)}/${dip.date.slice(5, 7)}`,
      text: `Ton ${fc.main.name.toLowerCase()} passerait à ${Math.round(nearMin.bal)} € le ${nearMin.date.slice(8, 10)}/${nearMin.date.slice(5, 7)}, sous ton seuil de ${Math.round(low)} €. Un cachet arrive d'ici là ? Note-le dans la prévision.` });
  }
  const recent = data.txs.filter(t => courant.includes(t.accountId) && t.date >= addDays(today, -10) && t.date <= today);
  if (cfg.big) for (const t of recent) {
    if (t.amount < 0 && L.catType(t.cat) === "dep" && !["joint", "logement", "impots"].includes(t.cat) && -t.amount >= Number(data.settings.bigSpend || 150) && t.date >= addDays(today, -3))
      out.push({ id: `big|${t.id}`, level: "mid", title: "Grosse dépense", text: `${L.displayName(t)} : ${(-t.amount).toLocaleString("fr-FR", { minimumFractionDigits: 2 })} € sur le ${accName(t.accountId).toLowerCase()}.`, tx: t.id });
  }
  // prélèvements : plus cher que d'habitude, ou jamais vu
  const isPrlv = t => t.amount < 0 && /\bPRLV\b|PRELEVEMENT/.test(L.normLabel(t.label + " " + (t.detail || "")));
  for (const t of recent.filter(isPrlv)) {
    const k = L.keyOf(t.label);
    if (!k) continue;
    const before = data.txs.filter(x => x.accountId === t.accountId && x.id !== t.id && x.amount < 0 && x.date < t.date && x.date >= addDays(t.date, -200) && L.keyOf(x.label) === k);
    if (!before.length) {
      if (cfg.newPrlv) out.push({ id: `new|${t.id}`, level: "mid", title: "Nouveau prélèvement", text: `${L.displayName(t)}, ${(-t.amount).toLocaleString("fr-FR", { minimumFractionDigits: 2 })} € sur le ${accName(t.accountId).toLowerCase()}. C'est un nouvel abonnement ?`, tx: t.id });
      continue;
    }
    const usual = median(before.slice(-4).map(x => -x.amount));
    if (cfg.unusual && -t.amount > usual * 1.15 && -t.amount - usual >= 5)
      out.push({ id: `unu|${t.id}`, level: "hot", title: "Prélèvement inhabituel", text: `${L.displayName(t)} a prélevé ${(-t.amount).toLocaleString("fr-FR", { minimumFractionDigits: 2 })} € sur le ${accName(t.accountId).toLowerCase()}, contre ${Math.round(usual)} € d'habitude.`, tx: t.id });
  }
  if (cfg.cap) for (const c of capsOver) out.push({ id: `cap|${L.ym(today)}|${c.cat}`, level: "hot", title: "Plafond dépassé", text: `${c.name} : ${Math.round(c.now)} € dépensés pour un plafond de ${Math.round(c.cap)} €.`, cat: c.cat });
  if (cfg.late) {
    const late = owedItems.filter(x => x.status === "envoyee" && x.sentAt && Date.parse(x.sentAt) < now - 30 * DAY);
    if (late.length) out.push({ id: `late|${late.map(x => x.id).sort().join(",")}`, level: "mid", title: "Remboursement en retard", text: `${late.length} note${late.length > 1 ? "s" : ""} de frais envoyée${late.length > 1 ? "s" : ""} il y a plus de 30 jours, toujours pas remboursée${late.length > 1 ? "s" : ""}.`, go: "frais" });
  }
  return out.filter(a => !seen.has(a.id));
}
