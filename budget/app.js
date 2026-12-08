import * as S from "./store.js";
import * as L from "./logic.js";
import * as B from "./bank.js";
import * as F from "./forecast.js";

const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" });
const fmt0 = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
const eur = n => fmt.format(n || 0), eur0 = n => fmt0.format(Math.round(n || 0));
const signed = n => (n > 0 ? "+" : "") + eur(n);
const dLong = d => new Date(d + "T12:00:00").toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
const dShort = d => new Date(d + "T12:00:00").toLocaleDateString("fr-FR", { day: "numeric", month: "long" });
const mLong = m => new Date(m + "-15T12:00:00").toLocaleDateString("fr-FR", { month: "long", year: "numeric" });
const mShort = m => new Date(m + "-15T12:00:00").toLocaleDateString("fr-FR", { month: "short" });
const num = v => L.parseNumber(v);
const KIND = { courant: "Compte courant", epargne: "Épargne", credit: "Crédit" };

// Pastille de catégorie : une icône sur une teinte propre à la catégorie.
const ICON = { courses: "🛒", logement: "🏠", joint: "🏡", factures: "💡", transport: "🚗", sante: "💊", enfants: "🧸", sorties: "🍽️", shopping: "🛍️", cadeaux: "🎁", musique: "🎧", impots: "🏛️", banque: "🏦", especes: "💶", autre: "🧩", cachets: "🎚️", are: "📄", ventes: "💿", rembours: "↩️", rev_autre: "➕", epargne: "🐷", interne: "🔁" };
const HUE = { courses: 140, logement: 28, joint: 18, factures: 48, transport: 205, sante: 350, enfants: 300, sorties: 12, shopping: 265, cadeaux: 320, musique: 280, impots: 225, banque: 215, especes: 95, autre: 210, cachets: 150, are: 220, ventes: 290, rembours: 170, rev_autre: 160, epargne: 330, interne: 210 };
const ico = cat => `<span class="ico" style="--h:${HUE[cat] ?? 210}" aria-hidden="true">${ICON[cat] || "•"}</span>`;
const catName = cat => L.CAT[cat]?.name || "";
const txSub = t => { const ty = L.catType(t.cat), n = ty === "int" || ty === "epa" ? L.transferNote(t) : ""; return catName(t.cat) + (n ? ` (${n})` : ""); };

const data = () => ({ accounts: S.list("accounts"), txs: S.list("txs"), charges: S.list("charges"), rules: S.list("rules"), settings: S.settings() });
const accName = id => S.list("accounts").find(a => a.id === id)?.name || "?";
const mainAcc = () => { const a = S.list("accounts"); return a.find(x => x.main) || a.find(x => x.kind === "courant"); };
function catOptions(sel, sign) {
  const groups = [["Dépenses", "dep"], ["Rentrées", "rev"], ["Ni dépense ni rentrée", "epa,int"]];
  return groups.filter(([, t]) => !sign || t.includes(sign) || t.includes("epa"))
    .map(([g, t]) => `<optgroup label="${g}">` + L.CATS.filter(c => t.includes(c.type)).map(c => `<option value="${c.id}"${c.id === sel ? " selected" : ""}>${esc(c.name)}</option>`).join("") + "</optgroup>").join("");
}

function catChips(sel, sign) {
  const groups = [["Dépenses", "dep"], ["Rentrées", "rev"], ["Ni dépense ni rentrée", "epa,int"]].filter(([, t]) => !sign || t.includes(sign) || t.includes("epa"));
  return groups.map(([g, t]) => `<p class="chips-g">${g}</p><div class="chips-row">` + L.CATS.filter(c => t.includes(c.type)).map(c =>
    `<label class="chip" style="--h:${HUE[c.id] ?? 210}"><input type="radio" name="cat" value="${c.id}"${c.id === sel ? " checked" : ""}><span>${ICON[c.id] || ""} ${esc(c.name)}</span></label>`).join("") + "</div>").join("");
}

/* ---------- Frais pro : l'appli Frais de régie dans un cadre ---------- */
const frame = $("fraisFrame");
const fapi = () => { try { return frame.contentWindow?.fraisAPI || null; } catch { return null; } };
function fraisData() {
  const a = fapi();
  if (a) return { exp: a.expenses(), emps: a.employers() };
  try {
    const d = JSON.parse(localStorage.getItem("frais_state") || "{}").data || {};
    return { exp: (d.expenses || []).filter(x => !x.deleted), emps: (d.employers || []).filter(x => !x.deleted) };
  } catch { return { exp: [], emps: [] }; }
}
const empNameOf = (fr, id) => fr.emps.find(e => e.id === id)?.name || "Sans employeur";
const dayDiff = (a, b) => Math.abs((Date.parse(a) - Date.parse(b)) / 864e5);
const needFrais = () => { toast("Les frais pro se chargent. Réessaie dans un instant."); return null; };
// le cadre occupe l'écran entre l'en-tête et la barre d'onglets
function placeFrame() {
  if (tab !== "frais") return;
  const tabs = document.querySelector(".tabs"), sec = $("tab-frais");
  const bottomBar = getComputedStyle(tabs).position === "fixed";
  const top = bottomBar ? document.querySelector(".top").getBoundingClientRect().bottom + 8 : tabs.getBoundingClientRect().bottom + 12;
  sec.style.setProperty("--fr-top", Math.max(0, top) + "px");
  sec.style.setProperty("--fr-bottom", (bottomBar ? tabs.offsetHeight : 0) + "px");
}
addEventListener("resize", placeFrame);
addEventListener("message", e => {
  if (e.origin !== location.origin || e.data?.type !== "frais-ready") return;
  fapi()?.onChange(() => { if (tab !== "frais") queueRender(); });
  queueRender();
});

/* ---------- onglets ---------- */
let tab = "mois";
let opsMonth = L.ym(L.todayStr());
function show(t) {
  tab = t;
  for (const b of document.querySelectorAll(".tabs button")) { if (b.dataset.tab === t) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current"); }
  for (const s of document.querySelectorAll(".tab")) s.hidden = s.id !== "tab-" + t;
  $("fab").hidden = t === "frais";
  document.body.classList.toggle("on-frais", t === "frais");
  placeFrame();
  render();
  scrollTo({ top: 0 });
  if (location.hash !== "#" + t) history.replaceState(null, "", t === "mois" ? location.pathname : "#" + t);
}
for (const b of document.querySelectorAll(".tabs button")) b.onclick = () => show(b.dataset.tab);
document.addEventListener("click", e => { const g = e.target.closest("[data-go]"); if (g) show(g.dataset.go); });

function render() {
  renderSync();
  if (tab === "mois") renderMois();
  if (tab === "ops") renderOps();
  if (tab === "import") renderImportForm();
  if (tab === "comptes") renderComptes();
}

/* ---------- remboursements de frais repérés sur le relevé ---------- */
// Un virement reçu qui vaut exactement un ticket, les tickets envoyés d'un employeur, ou tous ses tickets pas remboursés.
function reimbSuggestions(d, fr) {
  const done = new Set(d.settings.reimbDone || []);
  const cour = new Set(d.accounts.filter(a => a.kind === "courant").map(a => a.id));
  const since = new Date(Date.now() - 60 * 864e5).toISOString().slice(0, 10);
  const open = fr.exp.filter(x => x.status !== "remboursee");
  const groups = new Map();
  for (const x of open) { const k = x.employerId || ""; groups.set(k, (groups.get(k) || []).concat(x)); }
  const sum = a => a.reduce((s, x) => s + (Number(x.amount) || 0), 0);
  const out = [], used = new Set();
  for (const t of d.txs.filter(t => cour.has(t.accountId) && t.amount > 0 && t.date >= since && !done.has(t.id) && L.catType(t.cat) !== "int")) {
    let hit = null;
    for (const [k, items] of groups) {
      const sent = items.filter(x => x.status === "envoyee" && !used.has(x.id)), all = items.filter(x => !used.has(x.id));
      for (const set of [sent, all, ...all.map(x => [x])]) if (set.length && Math.abs(sum(set) - t.amount) < 0.02) { hit = { tx: t, emp: empNameOf(fr, k), items: set }; break; }
      if (hit) break;
    }
    if (hit) { out.push(hit); hit.items.forEach(x => used.add(x.id)); }
  }
  return out;
}

/* ---------- Ce mois ---------- */
const SEG = 32;
let catsOpen = false;
function renderMois() {
  const d = data();
  const s = L.monthSummary(d);
  const el = $("tab-mois");
  const hasTx = s.main && d.txs.some(t => t.accountId === s.main.id);
  const banner = `${S.isConnected() ? "" : `<p class="note">Tes données ne sont que sur cet appareil. <button class="linkbtn" type="button" data-go="comptes">Connecte Dropbox</button> pour retrouver celles de ton téléphone ou de ton ordi.</p>`}`;
  const bk = S.settings().bank, bkLeft = bk?.session?.validUntil ? Math.floor((Date.parse(bk.session.validUntil) - Date.now()) / 864e5) : null;
  const bankNote = bk?.session && (bkLeft == null || bkLeft <= 14) ? `<p class="note">${bkLeft == null || bkLeft < 0 ? "L'accès à ta banque a expiré" : `L'accès à ta banque expire dans ${bkLeft} jour${bkLeft > 1 ? "s" : ""}`}. <button class="linkbtn" type="button" data-go="comptes">Le renouveler</button> pour garder la synchro.</p>` : "";
  const setupCard = `<div class="card stack">
      <h2>Combien il te reste ce mois-ci</h2>
      <p class="muted">Pour le calculer, il me faut ce qui est sur ton compte perso et ce qui va encore en partir avant la fin du mois.</p>
      <ol class="steps">
        <li>${hasTx ? "Relevé importé." : `Importe le relevé de ton compte perso (fichier CSV de la Banque Populaire).`}</li>
        <li>Indique le solde affiché par la banque (on te le demande à l'import).</li>
        <li>Vérifie tes charges fixes : l'appli repère toute seule les prélèvements qui reviennent.</li>
      </ol>
      <div class="row"><button class="btn primary" type="button" data-go="import">Importer un relevé</button>
      ${hasTx ? `<button class="btn" type="button" id="btnSetBal">Indiquer le solde</button>` : ""}</div>
    </div>`;
  if (!s.main) { el.innerHTML = banner + setupCard; return; }
  const end = dShort(`${s.month}-${String(L.lastDayOfMonth(s.month)).padStart(2, "0")}`);
  const neg = s.left < 0;
  // vumètre : le solde découpé en reste / charges à venir / coussin
  const D = Math.max(s.balance, s.upcomingTotal + s.cushion, 1);
  const nGo = s.balance <= 0 ? 0 : Math.round(Math.max(s.left, 0) / D * SEG);
  const nMid = Math.round(s.upcomingTotal / D * SEG), nCush = Math.max(0, Math.round(s.cushion / D * SEG));
  const nHot = neg ? Math.min(SEG, Math.max(1, Math.round(-s.left / D * SEG))) : 0;
  let segs = "";
  for (let i = 0; i < SEG; i++) {
    let c = i < nGo ? "go" : i < nGo + nMid ? "mid" : i < nGo + nMid + nCush ? "cush" : "";
    if (neg && i >= SEG - nHot) c = "hot";
    segs += `<i class="${c}" style="--n:${i}"></i>`;
  }
  const lastTx = d.txs.filter(t => t.accountId === s.main.id && !t.manual).map(t => t.date).sort().pop();
  const stale = lastTx && (Date.parse(s.today) - Date.parse(lastTx)) / 864e5 > 6;

  const shownCats = s.cats.filter(c => c.now > 0 || c.avg);
  const caps = d.settings.caps || {};
  const capsOver = s.cats.filter(c => caps[c.cat] > 0 && c.now > caps[c.cat]).map(c => ({ ...c, cap: caps[c.cat], name: catName(c.cat) }));
  const catLines = shownCats.slice(0, catsOpen ? 12 : 5).map(c => {
    const max = Math.max(...s.cats.map(x => Math.max(x.now, x.avg || 0)), 1);
    const cap = caps[c.cat] > 0 ? caps[c.cat] : 0;
    if (cap) {
      const r = c.now / cap, lvl = r > 1 ? "hot" : r >= .8 ? "mid" : "go";
      return `<button type="button" class="line tap withico capped" data-cat="${c.cat}" aria-label="Voir les opérations ${esc(catName(c.cat))}">
      ${ico(c.cat)}<span>${esc(catName(c.cat) || c.cat)}</span><span class="money">${eur0(c.now)} / ${eur0(cap)}</span>
      <div class="bar"><b class="${lvl}" style="width:${Math.min(100, r * 100)}%"></b></div>
      <span class="sub">${r > 1 ? `Plafond dépassé de ${eur0(c.now - cap)}` : `Il reste ${eur0(cap - c.now)} pour le mois`}${c.avg ? `. D'habitude ${eur0(c.avg)}` : ""}</span>
    </button>`;
    }
    return `<button type="button" class="line tap withico${c.high ? " warn" : ""}" data-cat="${c.cat}" aria-label="Voir les opérations ${esc(catName(c.cat))}">
      ${ico(c.cat)}<span>${esc(catName(c.cat) || c.cat)}</span><span class="money">${eur0(c.now)}</span>
      <div class="bar"><b style="width:${c.now / max * 100}%"></b>${c.avg ? `<s style="left:${c.avg / max * 100}%"></s>` : ""}</div>
      ${c.avg != null ? `<span class="sub">${!c.avg ? "Rien les mois précédents" : (c.high ? "Plus que d'habitude. " : "") + `D'habitude ${eur0(c.avg)} par mois`}</span>` : ""}
    </button>`;
  }).join("");

  const incMax = Math.max(...s.incomeMonths.map(m => m.are + m.cachets + m.other), 1);
  const incKnown = s.incomeMonths.filter(m => m.has);
  const incAvg = incKnown.length ? incKnown.reduce((a, m) => a + m.are + m.cachets + m.other, 0) / incKnown.length : 0;
  const cols = s.incomeMonths.map(m => {
    const t = m.are + m.cachets + m.other, h = v => (v / incMax * 92).toFixed(1) + "px";
    return `<div class="mcol" title="${esc(mLong(m.month))} : ARE ${eur0(m.are)}, cachets ${eur0(m.cachets)}, autres ${eur0(m.other)}">
      <span class="v">${m.has ? eur0(t) : ""}</span>
      <div class="stackbar"><span style="height:${h(m.are)};background:var(--accent)"></span><span style="height:${h(m.cachets)};background:var(--go)"></span><span style="height:${h(m.other)};background:var(--mid)"></span></div>
      <span>${mShort(m.month)}</span></div>`;
  }).join("");

  const sav = d.accounts.filter(a => a.matelas);
  // frais pro avancés, à se faire rembourser
  const fr = fraisData();
  const owed = fr.exp.filter(x => x.status !== "remboursee");
  const byEmp = new Map();
  for (const x of owed) { const k = x.employerId || ""; const o = byEmp.get(k) || { t: 0, n: 0, sent: 0 }; o.t += Number(x.amount) || 0; o.n++; if (x.status === "envoyee") o.sent++; byEmp.set(k, o); }
  const owedTot = owed.reduce((a, x) => a + (Number(x.amount) || 0), 0);
  const reimbs = reimbSuggestions(d, fr);
  const reimbHtml = (reimbs.length ? reimbs.map((r, i) => `<div class="note ok stack tight"><span>Virement reçu le ${esc(dShort(r.tx.date))} : ${eur(r.tx.amount)}. Ça correspond ${r.items.length > 1 ? `aux ${r.items.length} tickets` : "au ticket"} ${esc(r.emp)}${r.items.length > 1 ? "" : ` (${esc(r.items[0].merchant || "")})`}.</span>
      <div class="row"><button class="btn" type="button" data-reimb="${i}">Marquer comme remboursé${r.items.length > 1 ? "s" : ""}</button><button class="btn ghost" type="button" data-reimb-no="${i}">Ce n'est pas ça</button></div></div>`).join("") : "")
    + (owed.length ? `<section class="card stack"><div class="row between"><h2>À te faire rembourser</h2><span class="money due big2">${eur(owedTot)}</span></div>
      <div class="lines">${[...byEmp].sort((a, b) => b[1].t - a[1].t).map(([k, o]) => `<button type="button" class="line tap" data-go="frais"><span>${esc(empNameOf(fr, k))}</span><span class="money">${eur(o.t)}</span>
        <span class="sub">${[o.sent ? `${o.sent} envoyé${o.sent > 1 ? "s" : ""}` : "", o.n - o.sent ? `${o.n - o.sent} à envoyer` : ""].filter(Boolean).join(", ")}</span></button>`).join("")}</div></section>` : "");
  const savMissing = sav.filter(a => L.balanceOf(a, d.txs) == null);

  // prévision, alertes, dernières opérations, objectif d'épargne
  const fc = s.balance == null ? null : F.forecast(d, { owed });
  const lowTh = F.alertCfg(d.settings).low ?? Number(d.settings.cushion || 0);
  const al = F.alerts(d, { fc, owedItems: owed, capsOver });
  const alertsHtml = al.length ? `<section class="stack tight" aria-label="Alertes">${al.map(a => `<div class="note alert ${a.level}"><b>${esc(a.title)}</b><span>${esc(a.text)}</span>
      <span class="row">${a.tx ? `<button class="linkbtn" type="button" data-tx="${esc(a.tx)}">Voir l'opération</button>` : ""}${a.go ? `<button class="linkbtn" type="button" data-go="${esc(a.go)}">Voir</button>` : ""}${a.cat ? `<button class="linkbtn" type="button" data-cat="${esc(a.cat)}">Voir</button>` : ""}<button class="linkbtn" type="button" data-seen="${esc(a.id)}">J'ai vu</button></span></div>`).join("")}</section>` : "";
  const fcHtml = !fc ? "" : `<section class="card stack" id="fcCard">
    <div class="row between"><h2>Prévision du ${esc(fc.main.name.toLowerCase())}</h2><span class="muted">6 semaines</span></div>
    <div class="fcfig"><svg id="fcSvg" role="img" aria-label="Courbe du solde prévu jusqu'au ${esc(dShort(fc.end))}, point le plus bas ${eur0(fc.min.bal)} le ${esc(dShort(fc.min.date))}"></svg></div>
    <p class="muted">${fc.min.bal < fc.start ? `Point le plus bas : <b>${eur0(fc.min.bal)}</b> le ${esc(dShort(fc.min.date))}.` : "Pas de creux en vue."} Compte environ ${eur0(fc.daily)} de dépenses courantes par jour (ta moyenne, hors charges fixes). Les cachets n'y sont que si tu les notes.</p>
    <div class="lines">${fc.events.slice(0, 6).map(e => `<${e.kind === "planned" ? `button type="button" class="line tap" data-plan="${esc(e.id)}"` : `div class="line"`}><span>${esc(dShort(e.date))}</span><span class="money${e.amount > 0 ? " pos" : ""}">${signed(Math.round(e.amount))}</span><span class="sub">${esc(e.label)}${e.sub ? ", " + esc(e.sub) : ""}</span></${e.kind === "planned" ? "button" : "div"}>`).join("")}</div>
    <div class="row"><button class="btn" type="button" id="fcAdd">Ajouter une rentrée prévue</button></div>
  </section>`;
  const lastHtml = d.accounts.filter(a => a.kind === "courant" && d.txs.some(t => t.accountId === a.id)).map(a => {
    const ts = d.txs.filter(t => t.accountId === a.id).sort((x, y) => y.date.localeCompare(x.date) || (y.createdAt || "").localeCompare(x.createdAt || "")).slice(0, 3);
    const b = L.balanceOf(a, d.txs);
    return `<section class="card stack"><div class="row between"><h2>${esc(a.name)}</h2>${b == null ? "" : `<span class="money big2">${eur(b)}</span>`}</div>
      <div class="lines">${ts.map(t => `<button type="button" class="line tap withico" data-tx="${t.id}">${ico(t.cat)}<span>${esc(L.displayName(t))}</span><span class="money${t.amount > 0 ? " pos" : ""}">${signed(t.amount)}</span><span class="sub">${esc(dShort(t.date))}, ${esc(catName(t.cat) || "")}</span></button>`).join("")}</div>
      <button class="btn ghost more" type="button" data-allops="${a.id}">Tout voir</button></section>`;
  }).join("");
  const goal = d.settings.goal;
  let goalHtml = "";
  if (sav.length && !savMissing.length) {
    if (!goal?.target) goalHtml = `<button class="btn" type="button" id="goalSet">Fixer un objectif d'épargne</button>`;
    else {
      const saved = s.savings, target = Number(goal.target), pct = Math.max(0, Math.min(1, saved / target));
      const [gy, gm] = (goal.month || "").split("-").map(Number), [ny, nm] = s.month.split("-").map(Number);
      const monthsLeft = gy ? Math.max(1, (gy - ny) * 12 + gm - nm) : null;
      const need = monthsLeft ? Math.max(0, (target - saved) / monthsLeft) : null;
      const savIds = new Set(sav.map(a => a.id)), prev3 = L.prevMonths(s.month, 3);
      const rate = d.txs.filter(t => savIds.has(t.accountId) && prev3.includes(L.ym(t.date))).reduce((a, t) => a + t.amount, 0) / 3;
      const left = target - saved;
      let eta = "";
      if (left <= 0) eta = "Objectif atteint, bravo.";
      else if (rate > 0) { const n = Math.ceil(left / rate); const dd = new Date(ny, nm - 1 + n, 1); eta = `Au rythme de tes 3 derniers mois (${signed(Math.round(rate))} par mois), tu y arrives en ${dd.toLocaleDateString("fr-FR", { month: "long", year: "numeric" })}.`; }
      else eta = "Ces 3 derniers mois, tes livrets n'ont pas augmenté.";
      goalHtml = `<div class="block stack tight goal">
        <div class="row between"><h3>${esc(goal.name || "Objectif d'épargne")}</h3><button class="linkbtn" type="button" id="goalSet">Modifier</button></div>
        <p class="goalnum"><b>${eur0(saved)}</b> sur ${eur0(target)}${goal.month ? ` visés pour ${esc(new Date(gy, gm - 1, 1).toLocaleDateString("fr-FR", { month: "long", year: "numeric" }))}` : ""}</p>
        <div class="bar thick"><b class="go" style="width:${pct * 100}%"></b></div>
        ${left > 0 && need != null ? `<p class="muted">À mettre de côté : <b>${eur0(need)} par mois</b> pendant ${monthsLeft} mois.</p>` : ""}
        <p class="muted">${esc(eta)}</p></div>`;
    }
  }

  const heroHtml = s.balance == null ? setupCard : `
  <section class="card hero" aria-labelledby="heroLead">
    <p class="lead" id="heroLead">${neg ? "Ce mois-ci, il manque" : "Tu peux encore dépenser"}</p>
    <p class="big${neg ? " neg" : ""}">${eur0(Math.abs(s.left))}</p>
    <p class="perday">${neg
      ? `Les charges à venir dépassent ce qu'il y a sur le compte. Un cachet ou l'ARE arrive avant le ${esc(end)} ?`
      : `jusqu'au ${esc(end)}, soit environ <b>${eur0(s.perDay)} par jour</b> (${s.daysLeft} jour${s.daysLeft > 1 ? "s" : ""}).`}</p>
    <div class="meter on" role="img" aria-label="Solde ${eur0(s.balance)} : ${eur0(Math.max(s.left, 0))} libres, ${eur0(s.upcomingTotal)} de charges à venir, ${eur0(s.cushion)} de coussin">${segs}</div>
    <div class="legend"><span style="--c:var(--go)">Libre</span><span style="--c:var(--mid)">Charges à venir</span><span style="--c:color-mix(in srgb,var(--muted) 55%,transparent)">Coussin</span>${neg ? `<span style="--c:var(--hot)">Manque</span>` : ""}</div>
    <details class="how"><summary>Comment c'est calculé</summary>
    <dl class="calc">
      <dt>Sur ${esc(s.main.name.toLowerCase().startsWith("compte") ? "le " + s.main.name.toLowerCase() : s.main.name)}</dt><dd class="money">${eur(s.balance)}</dd>
      <dt>Charges encore à venir</dt><dd class="money">− ${eur(s.upcomingTotal)}</dd>
      <dt>Coussin gardé de côté</dt><dd class="money">− ${eur(s.cushion)}</dd>
      <dt class="tot">${neg ? "Manque" : "Reste à dépenser"}</dt><dd class="money">${eur(s.left)}</dd>
    </dl></details>
    ${stale ? `<p class="note">Dernière opération importée le ${esc(dShort(lastTx))}. <button class="linkbtn" type="button" data-go="import">Importer le relevé</button> pour un chiffre à jour.</p>` : ""}
  </section>`;
  el.innerHTML = `
  ${banner}${bankNote}${alertsHtml}
  ${heroHtml}
  ${fcHtml}

  <section class="card stack">
    <div class="row between"><h2>${esc(mLong(s.month).replace(/^./, c => c.toUpperCase()))}</h2><button class="linkbtn" type="button" id="goOps">Voir les opérations</button></div>
    <p class="muted">Dépensé ${eur0(s.spent)}, rentré ${eur0(s.income)}.${s.history ? ` Le trait montre ta moyenne des ${s.history} mois précédents.` : ""}</p>
    <div class="lines">${catLines || `<p class="muted">Rien encore ce mois-ci.</p>`}</div>
    <div class="row between">${shownCats.length > 5 ? `<button class="btn ghost more" type="button" id="catsMore" aria-expanded="${catsOpen}">${catsOpen ? "Voir moins" : `Voir les ${shownCats.length} catégories`}</button>` : "<span></span>"}<button class="linkbtn" type="button" id="btnCaps">${Object.keys(caps).length ? "Modifier les plafonds" : "Fixer des plafonds"}</button></div>
  </section>
  ${lastHtml}

  ${reimbHtml}
  ${s.upcoming.length ? `<section class="card stack"><h2>Encore à payer ce mois-ci</h2><div class="lines">${s.upcoming.map(c =>
    `<div class="line"><span>${esc(c.name)}</span><span class="money">${eur(c.amount)}</span><span class="sub">vers le ${c.day}</span></div>`).join("")}</div></section>` : ""}


  ${s.big.length ? `<section class="card stack"><h2>Grosses dépenses du mois</h2><div class="lines">${s.big.slice(0, 5).map(t =>
    `<button type="button" class="line tap withico" data-tx="${t.id}">${ico(t.cat)}<span>${esc(L.displayName(t))}</span><span class="money">${eur(-t.amount)}</span><span class="sub">${esc(dShort(t.date))}, ${esc(txSub(t))}</span></button>`).join("")}</div></section>` : ""}

  <section class="card stack">
    <h2>Rentrées des 6 derniers mois</h2>
    <div class="months">${cols}</div>
    <div class="legend"><span style="--c:var(--accent)">ARE</span><span style="--c:var(--go)">Cachets & salaires</span><span style="--c:var(--mid)">Autres</span></div>
    ${incKnown.length ? `<p class="muted">En moyenne ${eur0(incAvg)} par mois sur ${incKnown.length} mois importé${incKnown.length > 1 ? "s" : ""}.</p>` : ""}
  </section>

  <section class="card stack">
    <h2>Épargne</h2>
    ${!sav.length ? `<p class="muted">Coche « épargne de secours » sur tes livrets dans Comptes.</p>`
      : savMissing.length ? `<p class="muted">Indique le solde de ${savMissing.map(a => esc(a.name)).join(" et ")} pour savoir combien de mois tu tiens sans rentrée.</p><button class="btn" type="button" data-go="comptes">Mettre à jour les soldes</button>`
      : s.months == null ? `<p>Épargne de secours : <b>${eur0(s.savings)}</b>.</p>`
      : `<p class="runway"><b>${s.months.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} mois</b> sans aucune rentrée</p>
         <p class="muted">${eur0(s.savings)} d'épargne de secours (${sav.map(a => esc(a.name)).join(" + ")}), pour ${eur0(s.avgOut)} de sorties par mois en moyenne. Les intermittents visent souvent 3 mois.</p>`}
    ${s.pots.map(p => `<div class="lines block">
      <div class="line"><span>${esc(p.acc.name)} : avance à rembourser</span><span class="money${p.debt > 0 ? " due" : " pos"}">${eur(p.debt)}</span>
        ${p.debt > 0 ? `<span class="sub">Le prochain versement vers le ${esc(p.acc.name)} la rembourse en premier.</span>` : ""}</div>
      <div class="line"><span>Congés spectacles</span><span class="money">${eur(p.conges)}</span></div>
      ${p.balance != null ? `<div class="line"><span>Épargne libre sur le ${esc(p.acc.name)}</span><span class="money">${eur(p.balance - Math.max(0, p.conges))}</span></div>` : ""}
      ${p.debt > 0 && p.conges > 0 ? `<button class="btn" type="button" data-cover="${p.acc.id}">Couvrir l'avance avec les congés (${eur(Math.min(p.debt, p.conges))})</button>` : ""}
    </div>`).join("")}
    ${goalHtml}
  </section>`;
  $("btnSetBal")?.addEventListener("click", () => editAccount(s.main));
  $("catsMore")?.addEventListener("click", () => { catsOpen = !catsOpen; renderMois(); });
  $("btnCaps").onclick = () => editCaps(s);
  $("goalSet")?.addEventListener("click", () => editGoal(s));
  $("fcAdd")?.addEventListener("click", () => editPlanned(null));
  for (const b of el.querySelectorAll("[data-plan]")) b.onclick = () => editPlanned((S.settings().planned || []).find(p => p.id === b.dataset.plan));
  for (const b of el.querySelectorAll("[data-seen]")) b.onclick = () => S.saveSettings({ alertsSeen: [...(S.settings().alertsSeen || []), b.dataset.seen].slice(-300) });
  for (const b of el.querySelectorAll("[data-allops]")) b.onclick = () => { resetOpsFilter(); opsFilter.per = "all"; syncOpsInputs(); opsFilter.acc = b.dataset.allops; show("ops"); };
  if (fc) drawForecast($("fcSvg"), fc, lowTh);
  $("goOps").onclick = () => { opsMonth = s.month; resetOpsFilter(); opsFilter.acc = s.main.id; show("ops"); };
  // une catégorie -> ses opérations du mois ; une grosse dépense -> sa fiche
  for (const b of el.querySelectorAll("[data-cat]")) b.onclick = () => {
    opsMonth = s.month; resetOpsFilter(); opsFilter.cat = b.dataset.cat; opsFilter.acc = s.main.id; show("ops");
  };
  for (const b of el.querySelectorAll("[data-tx]")) b.onclick = () => editTx(S.list("txs").find(t => t.id === b.dataset.tx));
  for (const b of el.querySelectorAll("[data-reimb]")) b.onclick = () => {
    const r = reimbs[+b.dataset.reimb], a = fapi();
    if (!a) return needFrais();
    for (const x of r.items) a.save({ ...x, status: "remboursee" });
    S.saveSettings({ reimbDone: [...(S.settings().reimbDone || []), r.tx.id] });
    toast(r.items.length > 1 ? `${r.items.length} tickets marqués remboursés.` : "Ticket marqué remboursé.");
  };
  for (const b of el.querySelectorAll("[data-reimb-no]")) b.onclick = () => S.saveSettings({ reimbDone: [...(S.settings().reimbDone || []), reimbs[+b.dataset.reimbNo].tx.id] });
  for (const b of el.querySelectorAll("[data-cover]")) b.onclick = () => {
    if (b.dataset.armed !== "1") { b.dataset.armed = "1"; b.textContent = "Appuie encore pour confirmer"; return; }
    const a = S.list("accounts").find(x => x.id === b.dataset.cover), p = L.potsOf(a, S.list("txs"));
    const amount = Math.min(p.debt, p.conges);
    S.save("accounts", { ...a, pots: { ...a.pots, moves: [...(a.pots.moves || []), { date: L.todayStr(), amount }] } });
    toast(`${eur(amount)} de congés utilisés pour rembourser l'avance.`);
  };
}

/* ---------- prévision : courbe ---------- */
let fcRO = null;
function drawForecast(svg, fc, low) {
  if (!svg) return;
  fcRO?.disconnect();
  const draw = () => {
    const W = svg.clientWidth || 320, H = svg.clientHeight || 180, l = 6, r = 6, t = 26, b = 24;
    const vals = fc.points.map(p => p.bal).concat([low]);
    let lo = Math.min(...vals), hi = Math.max(...vals);
    const pad = (hi - lo) * .08 || 50; lo -= pad; hi += pad;
    const n = fc.points.length - 1;
    const X = i => l + i / n * (W - l - r), Y = v => t + (hi - v) / (hi - lo) * (H - t - b);
    const line = fc.points.map((p, i) => `${i ? "L" : "M"}${X(i).toFixed(1)} ${Y(p.bal).toFixed(1)}`).join("");
    const mi = fc.points.findIndex(p => p.date === fc.min.date);
    const step = W < 520 ? 14 : 7;
    let ticks = "";
    for (let i = step; i < n; i += step) ticks += `<text x="${X(i)}" y="${H - 6}" text-anchor="middle">${esc(dShort(fc.points[i].date).replace(/(\d+) (\w{3,4})\w*/, "$1 $2."))}</text>`;
    const evs = fc.events.filter(e => e.amount > 0).map(e => { const i = fc.points.findIndex(p => p.date === e.date); return i < 0 ? "" : `<circle cx="${X(i)}" cy="${Y(fc.points[i].bal)}" r="3.5" fill="var(--go)"/>`; }).join("");
    const mx = X(mi), anchor = mx > W * .7 ? "end" : mx < W * .3 ? "start" : "middle";
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    svg.innerHTML = `
      <path d="${line}L${X(n)} ${H - b}L${X(0)} ${H - b}Z" fill="var(--accent-soft)"/>
      <line x1="${l}" x2="${W - r}" y1="${Y(low)}" y2="${Y(low)}" stroke="var(--hot)" stroke-width="1.2" stroke-dasharray="4 4"/>
      <text x="${l + 2}" y="${Y(low) - 5}">seuil ${esc(eur0(low))}</text>
      <path d="${line}" fill="none" stroke="var(--accent)" stroke-width="2.5" stroke-linejoin="round"/>
      ${evs}
      <circle cx="${X(0)}" cy="${Y(fc.start)}" r="4" fill="var(--accent)"/>
      <text x="${X(0) + 2}" y="${Math.max(14, Y(fc.start) - 9)}">auj. ${esc(eur0(fc.start))}</text>
      ${mi > 0 && fc.min.bal < fc.start ? `<circle cx="${mx}" cy="${Y(fc.min.bal)}" r="5" fill="${fc.min.bal < low ? "var(--hot)" : "var(--mid)"}"/><text x="${mx}" y="${Math.min(H - b - 4, Y(fc.min.bal) + 18)}" text-anchor="${anchor}">${esc(dShort(fc.min.date))} : ${esc(eur0(fc.min.bal))}</text>` : ""}
      ${ticks}`;
  };
  fcRO = new ResizeObserver(draw); fcRO.observe(svg);
}

/* ---------- rentrées prévues (cachets…) ---------- */
function editPlanned(p) {
  const isNew = !p;
  const x = p || { id: S.uid(), date: L.todayStr(), amount: "", label: "" };
  openDialog(`<h2>${isNew ? "Rentrée prévue" : "Modifier la rentrée prévue"}</h2>
    <p class="muted">Un cachet ou un salaire que tu attends. Il compte dans la prévision jusqu'à ce qu'il arrive sur le compte.</p>
    <div class="grid2">
      <div class="field"><label for="pAmt">Montant (€)</label><input id="pAmt" name="amount" inputmode="decimal" required value="${x.amount === "" ? "" : String(x.amount).replace(".", ",")}" placeholder="0,00"></div>
      <div class="field"><label for="pDate">Date prévue</label><input type="date" id="pDate" name="date" required value="${esc(x.date)}"></div>
    </div>
    <div class="field"><label for="pLab">Pour quoi</label><input id="pLab" name="label" value="${esc(x.label)}" placeholder="Cachet Live Nation, salaire…"></div>
    ${dlgButtons(isNew ? "" : "Supprimer")}`,
  fd => {
    const amount = Math.abs(num(fd.get("amount")));
    if (!amount) return false;
    const list = (S.settings().planned || []).filter(q => q.id !== x.id);
    S.saveSettings({ planned: [...list, { ...x, amount, date: fd.get("date"), label: fd.get("label").trim() }] });
    toast("Rentrée prévue enregistrée.");
  }, { onDelete: () => { S.saveSettings({ planned: (S.settings().planned || []).filter(q => q.id !== x.id) }); toast("Supprimée."); } });
}

/* ---------- plafonds par catégorie ---------- */
function editCaps(s) {
  const caps = S.settings().caps || {};
  const avg = Object.fromEntries(s.cats.map(c => [c.cat, c.avg]));
  const list = L.CATS.filter(c => c.type === "dep");
  openDialog(`<h2>Plafonds par catégorie</h2>
    <p class="muted">Un montant par mois, seulement là où tu en veux un. Laisse vide pour ne pas en mettre. La barre passe à l'orange à 80 % et au rouge au-dessus.</p>
    <div class="caps">${list.map(c => `<div class="field capf"><label for="cap-${c.id}">${esc(c.name)}${avg[c.id] ? ` <span class="muted">(moy. ${eur0(avg[c.id])})</span>` : ""}</label>
      <input id="cap-${c.id}" name="${c.id}" inputmode="decimal" value="${caps[c.id] ? String(caps[c.id]).replace(".", ",") : ""}" placeholder="${avg[c.id] ? Math.round(avg[c.id] / 10) * 10 : ""}"></div>`).join("")}</div>
    ${dlgButtons("")}`,
  fd => {
    const out = {};
    for (const c of list) { const v = num(fd.get(c.id)); if (v > 0) out[c.id] = v; }
    S.saveSettings({ caps: out });
    toast("Plafonds enregistrés.");
  });
}

/* ---------- objectif d'épargne ---------- */
function editGoal(s) {
  const g = S.settings().goal || {};
  const sugg = s.avgOut ? Math.round(s.avgOut * 3 / 100) * 100 : "";
  openDialog(`<h2>Objectif d'épargne</h2>
    <p class="muted">Compté sur tes livrets d'épargne de secours, sans l'argent des congés spectacles.${sugg ? ` 3 mois de dépenses, c'est environ ${eur0(sugg)}.` : ""}</p>
    <div class="field"><label for="gName">Nom</label><input id="gName" name="name" value="${esc(g.name || "Matelas pour les mois creux")}"></div>
    <div class="grid2">
      <div class="field"><label for="gAmt">Montant visé (€)</label><input id="gAmt" name="target" inputmode="decimal" required value="${g.target ? String(g.target).replace(".", ",") : sugg}"></div>
      <div class="field"><label for="gMonth">Pour quand</label><input type="month" id="gMonth" name="month" value="${esc(g.month || "")}"></div>
    </div>
    ${dlgButtons(g.target ? "Retirer l'objectif" : "")}`,
  fd => {
    const target = num(fd.get("target"));
    if (!(target > 0)) return false;
    S.saveSettings({ goal: { name: fd.get("name").trim(), target, month: fd.get("month") || "" } });
    toast("Objectif enregistré.");
  }, { onDelete: () => { S.saveSettings({ goal: null }); toast("Objectif retiré."); } });
}

/* ---------- réglages des alertes ---------- */
function renderAlertCfg() {
  const el = $("alertBody"); if (!el) return;
  const st = S.settings(), c = F.alertCfg(st);
  const rows = [
    ["big", `Dépense de plus de ${eur0(st.bigSpend || 150)} (réglable plus bas)`],
    ["unusual", "Prélèvement plus cher que d'habitude"],
    ["newPrlv", "Nouveau prélèvement"],
    ["cap", "Plafond de catégorie dépassé"],
    ["late", "Note de frais envoyée il y a plus de 30 jours et pas remboursée"],
  ];
  el.innerHTML = `<p class="muted">Elles s'affichent en haut de Ce mois quand tu ouvres l'appli et après chaque synchro.</p>
    <div class="field"><label for="alLow">Prévenir si le solde prévu passe sous (€)</label><input id="alLow" inputmode="decimal" placeholder="${esc(String(st.cushion ?? 100))} (ton coussin)" value="${c.low == null || c.low === "" ? "" : String(c.low).replace(".", ",")}"></div>
    ${rows.map(([k, t]) => `<label class="check"><input type="checkbox" data-al="${k}" ${c[k] ? "checked" : ""}> ${esc(t)}</label>`).join("")}
    ${(st.alertsSeen || []).length ? `<button class="linkbtn" type="button" id="alReset">Réafficher les alertes masquées</button>` : ""}`;
  $("alLow").onchange = e => { const v = num(e.target.value); S.saveSettings({ alerts: { ...F.alertCfg(S.settings()), low: e.target.value.trim() === "" || isNaN(v) ? null : v } }); };
  for (const cb of el.querySelectorAll("[data-al]")) cb.onchange = () => S.saveSettings({ alerts: { ...F.alertCfg(S.settings()), [cb.dataset.al]: cb.checked } });
  $("alReset")?.addEventListener("click", () => S.saveSettings({ alertsSeen: [] }));
}

/* ---------- compte joint à deux ---------- */
let jointMonth = "";
const firstName = s => s ? s.charAt(0) + s.slice(1).toLowerCase() : "";
function jointPeople(txs) {
  const names = new Map();
  for (const t of txs) {
    const m = L.normLabel(t.label + " " + (t.detail || "")).match(/ (?:VIR(?:EMENT)?(?: SEPA)?(?: DE)?|DE) (?:M|MR|MME|MLLE|MADAME|MONSIEUR) ([A-Z]+) /);
    if (m && t.amount > 0) names.set(m[1], (names.get(m[1]) || 0) + 1);
  }
  return [...names.keys()];
}
function renderJoint() {
  const card = $("jointCard"); if (!card) return;
  const acc = S.list("accounts").find(L.isJointAcc);
  const all = acc ? S.list("txs").filter(t => t.accountId === acc.id) : [];
  card.hidden = !all.length;
  if (!all.length) return;
  if (!jointMonth) jointMonth = L.ym(L.todayStr());
  const cfg = S.settings().joint || {};
  const people = jointPeople(all);
  const meKey = (cfg.meKey || (people.includes("EDDY") ? "EDDY" : people[0] || "")).toUpperCase();
  const otherKey = (cfg.otherKey || people.find(p => p !== meKey) || "").toUpperCase();
  const me = cfg.me || firstName(meKey) || "Moi", other = cfg.other || firstName(otherKey) || "L'autre titulaire";
  const share = cfg.share ?? 50;
  const txs = all.filter(t => L.ym(t.date) === jointMonth);
  const who = t => { const n = L.normLabel(t.label + " " + (t.detail || "")); return meKey && n.includes(" " + meKey + " ") ? "me" : otherKey && n.includes(" " + otherKey + " ") ? "other" : ""; };
  const ins = txs.filter(t => t.amount > 0);
  const paidMe = ins.filter(t => who(t) === "me").reduce((a, t) => a + t.amount, 0);
  const paidOther = ins.filter(t => who(t) === "other").reduce((a, t) => a + t.amount, 0);
  const otherIn = ins.filter(t => !who(t)).reduce((a, t) => a + t.amount, 0);
  const outs = txs.filter(t => t.amount < 0 && L.catType(t.cat) !== "int");
  const byCat = new Map();
  for (const t of outs) byCat.set(t.cat, (byCat.get(t.cat) || 0) - t.amount);
  const spent = outs.reduce((a, t) => a - t.amount, 0);
  const dueMe = spent * share / 100;
  const diff = paidMe - dueMe;
  const verdict = !spent ? "" : Math.abs(diff) < 30 ? `C'est équilibré à ${eur0(Math.abs(diff))} près ce mois-ci.`
    : diff > 0 ? `${esc(me)} a versé ${eur0(diff)} de plus que sa part.` : `Il manque ${eur0(-diff)} de la part de ${esc(me)}.`;
  card.innerHTML = `<div class="row between"><h2>${esc(acc.name)} à deux</h2><button class="linkbtn" type="button" id="jCfg">Répartition</button></div>
    <div class="row between monthnav"><button class="btn ghost" type="button" id="jPrev" aria-label="Mois précédent">‹</button><b>${esc(mLong(jointMonth).replace(/^./, c => c.toUpperCase()))}</b><button class="btn ghost" type="button" id="jNext" aria-label="Mois suivant">›</button></div>
    <div class="grid2"><div class="who"><span class="muted">${esc(me)} a versé</span><b>${eur0(paidMe)}</b></div><div class="who"><span class="muted">${esc(other)} a versé</span><b>${eur0(paidOther)}</b></div></div>
    <div class="lines">${[...byCat].sort((a, b) => b[1] - a[1]).map(([c, v]) => `<div class="line withico">${ico(c)}<span>${esc(catName(c) || c)}</span><span class="money">${eur0(v)}</span></div>`).join("")}
      <div class="line"><span><b>Dépenses communes</b></span><span class="money"><b>${eur0(spent)}</b></span>${otherIn ? `<span class="sub">Autres rentrées sur le compte : ${eur0(otherIn)}</span>` : ""}</div></div>
    ${spent ? `<p class="note"><b>Répartition : ${esc(me)} ${share} %, ${esc(other)} ${100 - share} %.</b> ${verdict}</p>` : `<p class="muted">Pas de dépense ce mois-ci.</p>`}`;
  const move = k => { const [y, m] = jointMonth.split("-").map(Number); const d = new Date(y, m - 1 + k, 1); jointMonth = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; renderJoint(); };
  $("jPrev").onclick = () => move(-1); $("jNext").onclick = () => move(1);
  $("jCfg").onclick = () => openDialog(`<h2>Répartition du compte joint</h2>
    <p class="muted">Les virements sont reconnus grâce au prénom dans le libellé de la banque.</p>
    <div class="grid2"><div class="field"><label for="jMe">Toi</label><input id="jMe" name="me" value="${esc(me)}"></div><div class="field"><label for="jOther">L'autre titulaire</label><input id="jOther" name="other" value="${esc(other)}"></div></div>
    <div class="field"><label for="jShare">Ta part des dépenses (%)</label><input id="jShare" name="share" inputmode="numeric" value="${share}"></div>
    ${dlgButtons("")}`, fd => {
      const sh = Math.max(0, Math.min(100, Math.round(num(fd.get("share")))));
      const meN = fd.get("me").trim(), otN = fd.get("other").trim();
      const key = n => L.deaccent(n).toUpperCase().split(/\s+/)[0];
      S.saveSettings({ joint: { me: meN, other: otN, meKey: key(meN), otherKey: key(otN), share: isNaN(sh) ? 50 : sh } });
    });
}

/* ---------- code à l'ouverture (propre à chaque appareil) ---------- */
const PIN = "regie_pin", UNLOCK = "regie_unlock";
const pinGet = () => { try { return JSON.parse(localStorage.getItem(PIN) || "null"); } catch { return null; } };
async function pinHash(code, salt) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(salt + ":" + code));
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");
}
function lockNow() {
  const p = pinGet(); if (!p) return;
  const el = $("lock"); let typed = "";
  el.hidden = false; document.body.classList.add("locked");
  const paint = (msg = "") => {
    el.innerHTML = `<div class="lockbox"><h2>Code de Régie</h2>
      <div class="pin" aria-label="${typed.length} chiffres tapés sur 4">${[0, 1, 2, 3].map(i => `<span class="${i < typed.length ? "f" : ""}"></span>`).join("")}</div>
      <p class="status" role="status">${esc(msg)}</p>
      <div class="keys">${[1, 2, 3, 4, 5, 6, 7, 8, 9, "", 0, "⌫"].map(k => k === "" ? "<span></span>" : `<button type="button" data-k="${k}">${k}</button>`).join("")}</div>
      <button class="linkbtn" type="button" id="pinForgot">Code oublié ?</button></div>`;
    for (const b of el.querySelectorAll("[data-k]")) b.onclick = () => key(b.dataset.k);
    $("pinForgot").onclick = () => paint("Efface les données du site dans les réglages du navigateur, puis reconnecte Dropbox : tout revient, sans code.");
  };
  const key = async k => {
    if (k === "⌫") typed = typed.slice(0, -1); else if (typed.length < 4) typed += k;
    paint();
    if (typed.length === 4) {
      if (await pinHash(typed, p.salt) === p.hash) { try { sessionStorage.setItem(UNLOCK, String(Date.now())); } catch {} el.hidden = true; el.innerHTML = ""; document.body.classList.remove("locked"); document.removeEventListener("keydown", onKey); }
      else { typed = ""; paint("Ce n'est pas le bon code."); }
    }
  };
  const onKey = e => { if (/^\d$/.test(e.key)) key(e.key); else if (e.key === "Backspace") key("⌫"); };
  document.addEventListener("keydown", onKey);
  paint();
}
function needLock() {
  if (!pinGet()) return false;
  let u = 0; try { u = Number(sessionStorage.getItem(UNLOCK) || 0); } catch {}
  return !u;
}
let hiddenAt = 0;
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") hiddenAt = Date.now();
  else if (pinGet() && hiddenAt && Date.now() - hiddenAt > 5 * 60e3 && $("lock").hidden) { try { sessionStorage.removeItem(UNLOCK); } catch {} lockNow(); }
});
function renderPinCfg() {
  const el = $("pinBody"); if (!el) return;
  const on = !!pinGet();
  el.innerHTML = `<p class="muted">${on ? "Un code est demandé à l'ouverture sur cet appareil, et après 5 minutes en arrière-plan." : "Demande un code à 4 chiffres à l'ouverture de l'appli. Il est propre à chaque appareil (ordi, téléphone)."}</p>
    <div class="row"><button class="btn" type="button" id="pinSet">${on ? "Changer le code" : "Mettre un code"}</button>${on ? `<button class="btn ghost" type="button" id="pinOff">Retirer le code</button>` : ""}</div>`;
  $("pinSet").onclick = () => openDialog(`<h2>${on ? "Nouveau code" : "Code à l'ouverture"}</h2>
    <div class="grid2"><div class="field"><label for="pin1">4 chiffres</label><input id="pin1" name="a" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" required autocomplete="off"></div>
    <div class="field"><label for="pin2">Encore une fois</label><input id="pin2" name="b" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" required autocomplete="off"></div></div>
    <p class="muted">Si tu l'oublies : efface les données du site dans le navigateur et reconnecte Dropbox, tes données reviennent.</p>
    ${dlgButtons("")}`, fd => {
      const a = fd.get("a"), b = fd.get("b");
      if (!/^\d{4}$/.test(a) || a !== b) { $("pin2").setCustomValidity("Les deux codes ne sont pas identiques."); $("pin2").reportValidity(); $("pin2").setCustomValidity(""); return false; }
      const salt = S.uid();
      pinHash(a, salt).then(hash => { try { localStorage.setItem(PIN, JSON.stringify({ salt, hash })); sessionStorage.setItem(UNLOCK, String(Date.now())); } catch {} renderPinCfg(); toast("Code enregistré."); });
    });
  $("pinOff")?.addEventListener("click", () => { try { localStorage.removeItem(PIN); } catch {} renderPinCfg(); toast("Code retiré."); });
}

/* ---------- Opérations ---------- */
const OPS0 = { cat: "", q: "", per: "month", from: "", to: "", sens: "", min: "", max: "" };
const opsFilter = { acc: "", ...OPS0 };
function resetOpsFilter() { Object.assign(opsFilter, OPS0); syncOpsInputs(); }
function syncOpsInputs() {
  $("fSearch").value = opsFilter.q; $("fFrom").value = opsFilter.from; $("fTo").value = opsFilter.to;
  $("fMin").value = opsFilter.min; $("fMax").value = opsFilter.max;
  for (const r of document.querySelectorAll("input[name=per]")) r.checked = r.value === opsFilter.per;
  for (const r of document.querySelectorAll("input[name=sens]")) r.checked = r.value === opsFilter.sens;
}
$("mPrev").onclick = () => { opsMonth = L.prevMonths(opsMonth, 1)[0]; renderOps(); };
$("mNext").onclick = () => { const [y, m] = opsMonth.split("-").map(Number); opsMonth = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`; renderOps(); };
$("fAcc").onchange = e => { opsFilter.acc = e.target.value; renderOps(); };
$("fCat").onchange = e => { opsFilter.cat = e.target.value; renderOps(); };
$("fSearch").oninput = e => { opsFilter.q = e.target.value; renderOps(); };
for (const id of ["fFrom", "fTo", "fMin", "fMax"]) $(id).oninput = e => { opsFilter[{ fFrom: "from", fTo: "to", fMin: "min", fMax: "max" }[id]] = e.target.value; renderOps(); };
for (const r of document.querySelectorAll("input[name=per]")) r.onchange = () => {
  opsFilter.per = r.value;
  if (r.value === "range" && !opsFilter.from) { opsFilter.from = opsMonth + "-01"; opsFilter.to = L.todayStr(); syncOpsInputs(); }
  renderOps();
};
for (const r of document.querySelectorAll("input[name=sens]")) r.onchange = () => { opsFilter.sens = r.value; renderOps(); };
$("fToggle").onclick = () => { const o = $("fToggle").getAttribute("aria-expanded") !== "true"; $("fToggle").setAttribute("aria-expanded", String(o)); $("fMore").classList.toggle("open", o); };
$("fChips").onclick = e => {
  const b = e.target.closest("[data-clear]"); if (!b) return;
  const k = b.dataset.clear;
  if (k === "all") { const acc = opsFilter.acc; resetOpsFilter(); opsFilter.acc = acc; }
  else if (k === "amt") opsFilter.min = opsFilter.max = "";
  else if (k === "per") opsFilter.per = "month";
  else opsFilter[k] = "";
  syncOpsInputs(); renderOps();
};

function renderOps() {
  const accs = S.list("accounts").filter(a => a.kind !== "credit");
  if (!opsFilter.acc || !accs.some(a => a.id === opsFilter.acc)) opsFilter.acc = mainAcc()?.id || "";
  $("fAcc").innerHTML = accs.map(a => `<option value="${a.id}"${a.id === opsFilter.acc ? " selected" : ""}>${esc(a.name)}</option>`).join("");
  $("fCat").innerHTML = `<option value="">Toutes les catégories</option>` + catOptions(opsFilter.cat);
  $("fCat").value = opsFilter.cat;
  const F = opsFilter, per = F.per;
  $("mLabel").textContent = mLong(opsMonth);
  $("monthNav").hidden = per !== "month";
  $("rangeBox").hidden = per !== "range";
  const lo = F.min === "" ? null : Math.abs(num(F.min)), hi = F.max === "" ? null : Math.abs(num(F.max));
  // pastilles des filtres actifs (le compte n'en est pas un : il y en a toujours un)
  const chips = [];
  if (per === "all") chips.push(["per", "Toutes les dates"]);
  if (per === "range") chips.push(["per", `Du ${F.from ? dShort(F.from) : "début"} au ${F.to ? dShort(F.to) : "aujourd'hui"}`]);
  if (F.sens) chips.push(["sens", F.sens === "out" ? "Débits" : "Crédits"]);
  if (F.cat) chips.push(["cat", catName(F.cat)]);
  if (lo != null || hi != null) chips.push(["amt", lo != null && hi != null ? `${eur0(lo)} à ${eur0(hi)}` : lo != null ? `${eur0(lo)} et plus` : `Jusqu'à ${eur0(hi)}`]);
  if (F.q.trim()) chips.push(["q", `« ${F.q.trim()} »`]);
  const nMore = [F.sens, F.cat, lo ?? hi].filter(v => v != null && v !== "").length;
  $("fCount").hidden = !nMore; $("fCount").textContent = nMore;
  $("fChips").hidden = !chips.length;
  $("fChips").innerHTML = chips.map(([k, l]) => `<button type="button" class="fchip" data-clear="${k}" aria-label="Retirer le filtre ${esc(l)}">${esc(l)}<span aria-hidden="true">×</span></button>`).join("")
    + (chips.length > 1 ? `<button type="button" class="linkbtn" data-clear="all">Effacer</button>` : "");
  const q = L.normLabel(F.q).trim();
  const inPeriod = d => per === "all" ? true : per === "range" ? (!F.from || d >= F.from) && (!F.to || d <= F.to) : L.ym(d) === opsMonth;
  const txs = S.list("txs").filter(t => t.accountId === F.acc && inPeriod(t.date) && (!F.cat || t.cat === F.cat)
    && (!F.sens || (F.sens === "out" ? t.amount < 0 : t.amount > 0))
    && (lo == null || Math.abs(t.amount) >= lo) && (hi == null || Math.abs(t.amount) <= hi)
    && (!q || L.normLabel(t.label + " " + (t.detail || "") + " " + (t.note || "")).includes(q))).sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt || "").localeCompare(a.createdAt || ""));
  renderBalChart(F, per, inPeriod);
  const dep = -txs.filter(t => L.catType(t.cat) === "dep").reduce((s, t) => s + t.amount, 0);
  const rev = txs.filter(t => L.catType(t.cat) === "rev").reduce((s, t) => s + t.amount, 0);
  const isSav = S.list("accounts").find(a => a.id === opsFilter.acc)?.kind === "epargne";
  const inn = txs.filter(t => t.amount > 0).reduce((s, t) => s + t.amount, 0), out = -txs.filter(t => t.amount < 0).reduce((s, t) => s + t.amount, 0);
  $("opsTotals").textContent = !txs.length ? "" : `${txs.length} opération${txs.length > 1 ? "s" : ""}. ` + (isSav ? `Versé ${eur(inn)}, retiré ${eur(out)}.` : `Dépensé ${eur(dep)}, rentré ${eur(rev)}.`);
  if (!txs.length) { $("opsList").innerHTML = `<p class="empty">Aucune opération${per === "month" ? " ce mois-ci" : " sur cette période"}${chips.some(c => c[0] !== "per") ? " avec ces filtres" : ""}.</p>`; return; }
  const linkedIds = new Set(fraisData().exp.filter(x => x.txId).map(x => x.txId));
  const days = new Map();
  for (const t of txs) days.set(t.date, (days.get(t.date) || []).concat(t));
  let lastM = "";
  $("opsList").innerHTML = [...days].map(([d, ts]) => `${per !== "month" && L.ym(d) !== lastM ? `<h2 class="mhead">${esc(mLong(lastM = L.ym(d)).replace(/^./, c => c.toUpperCase()))}</h2>` : ""}<div class="day"><h3>${esc(dLong(d))}</h3><div class="card">${ts.map(t => {
    const ty = L.catType(t.cat);
    return `<button type="button" class="op${ty === "int" || ty === "epa" ? " ignored" : ""}" data-id="${t.id}">
      ${ico(t.cat)}<span class="lab">${esc(L.displayName(t))}${t.manual ? `<span class="tag">à la main</span>` : ""}${linkedIds.has(t.id) ? `<span class="tag pro">Frais pro</span>` : ""}</span>
      <span class="money${t.amount > 0 ? " pos" : ""}">${signed(t.amount)}</span>
      <span class="cat">${esc(txSub(t))}</span></button>`;
  }).join("")}</div></div>`).join("");
  for (const b of $("opsList").querySelectorAll(".op")) b.onclick = () => editTx(S.list("txs").find(t => t.id === b.dataset.id));
}

/* ---------- courbe du solde (compte choisi, période choisie) ---------- */
function renderBalChart(F, per, inPeriod) {
  const box = $("balChart"), acc = S.list("accounts").find(a => a.id === F.acc), all = S.list("txs").filter(t => t.accountId === F.acc);
  const now = acc ? L.balanceOf(acc, all) : null;
  if (now == null || !all.length) { box.hidden = true; return; }
  const today = L.todayStr();
  let from = per === "month" ? opsMonth + "-01" : per === "range" ? (F.from || "") : "";
  let to = per === "month" ? `${opsMonth}-${String(L.lastDayOfMonth(opsMonth)).padStart(2, "0")}` : per === "range" ? (F.to || today) : today;
  const first = all.reduce((m, t) => t.date < m ? t.date : m, today);
  if (!from || from < first) from = first;
  if (to > today) to = today;
  if (from > to) { box.hidden = true; return; }
  // solde en fin de journée = solde actuel − ce qui est passé après ce jour
  const byDay = new Map(); for (const t of all) byDay.set(t.date, (byDay.get(t.date) || 0) + t.amount);
  const days = []; for (let d = new Date(from + "T12:00"); ; d.setDate(d.getDate() + 1)) { const k = d.toISOString().slice(0, 10); if (k > to) break; days.push(k); }
  let after = [...byDay].filter(([d]) => d > to).reduce((a, [, v]) => a + v, 0);
  const pts = new Array(days.length);
  for (let i = days.length - 1; i >= 0; i--) { pts[i] = { d: days[i], v: Math.round((now - after) * 100) / 100 }; after += byDay.get(days[i]) || 0; }
  const step = Math.ceil(pts.length / 240), P = pts.filter((_, i) => i % step === 0 || i === pts.length - 1);
  if (P.length < 2) { box.hidden = true; return; }
  const W = 640, H = 150, pl = 6, pr = 6, pt = 14, pb = 22;
  const vs = P.map(p => p.v), lo = Math.min(0, ...vs), hi = Math.max(0, ...vs), span = hi - lo || 1;
  const x = i => pl + i / (P.length - 1) * (W - pl - pr), y = v => pt + (hi - v) / span * (H - pt - pb);
  const path = P.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.v).toFixed(1)}`).join("");
  const minI = vs.indexOf(Math.min(...vs)), last = P[P.length - 1];
  const fmtD = d => per === "month" ? dShort(d) : new Date(d + "T12:00").toLocaleDateString("fr-FR", { month: "short", year: "numeric" });
  box.hidden = false;
  box.innerHTML = `<figcaption><span>${esc(acc.name.toLowerCase().startsWith("compte") ? "Solde du " + acc.name.toLowerCase() : "Solde : " + acc.name)}</span><span class="money" id="balVal">${eur(last.v)}</span></figcaption>
    <div class="balplot"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Solde du ${esc(acc.name)} du ${esc(dShort(P[0].d))} au ${esc(dShort(last.d))} : de ${eur0(P[0].v)} à ${eur0(last.v)}, au plus bas ${eur0(vs[minI])}">
      <line class="zero" x1="0" x2="${W}" y1="${y(0).toFixed(1)}" y2="${y(0).toFixed(1)}"/>
      <path class="area" d="${path}L${x(P.length - 1).toFixed(1)},${y(0).toFixed(1)}L${x(0).toFixed(1)},${y(0).toFixed(1)}Z"/>
      <path class="ln" d="${path}" vector-effect="non-scaling-stroke"/>
      <line class="cross" id="balCross" x1="0" x2="0" y1="${pt}" y2="${H - pb}" vector-effect="non-scaling-stroke" visibility="hidden"/>
    </svg><span class="dot" id="balDot" hidden></span><span class="lowlab" style="left:${(x(minI) / W * 100).toFixed(1)}%;top:${(y(vs[minI]) / H * 100).toFixed(1)}%">${eur0(vs[minI])}</span></div>
    <div class="balaxis"><span>${esc(fmtD(P[0].d))}</span><span>Pointillés : 0 €</span><span>${esc(fmtD(last.d))}</span></div>`;
  const plot = box.querySelector(".balplot"), cross = $("balCross"), dot = $("balDot"), val = $("balVal");
  const at = e => {
    const r = plot.getBoundingClientRect(), i = Math.max(0, Math.min(P.length - 1, Math.round(((e.clientX - r.left) / r.width * W - pl) / (W - pl - pr) * (P.length - 1))));
    const p = P[i]; cross.setAttribute("x1", x(i)); cross.setAttribute("x2", x(i)); cross.setAttribute("visibility", "visible");
    dot.hidden = false; dot.style.left = (x(i) / W * 100) + "%"; dot.style.top = (y(p.v) / H * 100) + "%";
    val.textContent = `${dShort(p.d)} : ${eur(p.v)}`;
  };
  plot.onpointermove = at; plot.onpointerdown = at;
  plot.onpointerleave = () => { cross.setAttribute("visibility", "hidden"); dot.hidden = true; val.textContent = eur(last.v); };
}

$("fab").onclick = () => openDialog(`
  <h2>Ajouter</h2>
  <button type="button" class="bigchoice" id="chAdd"><span class="ico" style="--h:210" aria-hidden="true">✍️</span><span><b>Ajouter une dépense</b><span class="muted">Une dépense ou une rentrée pas encore sur le relevé</span></span></button>
  <button type="button" class="bigchoice" id="chImp"><span class="ico" style="--h:150" aria-hidden="true">📥</span><span><b>Importer un relevé</b><span class="muted">Fichier CSV ou OFX de la Banque Populaire</span></span></button>
  <div class="row"><button type="button" class="btn ghost" data-act="cancel">Annuler</button></div>`, () => {}, {
  onOpen: () => {
    $("chAdd").onclick = () => { dlg.close(); setTimeout(() => editTx(null), 0); };
    $("chImp").onclick = () => { dlg.close(); show("import"); };
  },
});

/* ---------- fenêtre d'édition ---------- */
const dlg = $("dlg"), dlgForm = $("dlgForm");
function openDialog(html, onSubmit, extra) {
  dlgForm.innerHTML = html;
  dlgForm.onsubmit = e => {
    const r = onSubmit(new FormData(dlgForm));
    if (r === false) e.preventDefault();
  };
  // Boutons secondaires : gérés au clic (sans fenêtre de confirmation du navigateur, peu fiable dans une appli installée).
  // Une action irréversible demande un 2e appui : le bouton change de texte pour confirmer.
  for (const b of dlgForm.querySelectorAll("button[data-act]")) b.onclick = () => {
    const act = b.dataset.act;
    if (act === "cancel") { dlg.close(); return; }
    if (b.dataset.confirm && b.dataset.armed !== "1") { b.dataset.armed = "1"; b.textContent = b.dataset.confirm; return; }
    dlg.close();
    (act === "delete" ? extra?.onDelete : extra?.onClear)?.();
  };
  extra?.onOpen?.();
  dlg.showModal();
}
const dlgButtons = (del) => `<div class="row between dlgbar">${del ? `<button type="button" class="btn danger" data-act="delete" data-confirm="Appuie encore pour confirmer">${del}</button>` : "<span></span>"}
  <div class="row"><button type="button" class="btn ghost" data-act="cancel">Annuler</button><button type="submit" class="btn primary">Enregistrer</button></div></div>`;

function editTx(tx) {
  const isNew = !tx;
  const t = tx || { date: L.todayStr(), amount: 0, label: "", cat: "autre", accountId: opsFilter.acc || mainAcc()?.id, manual: true };
  const key = L.keyOf(t.label);
  const accs = S.list("accounts").filter(a => a.kind !== "credit");
  const imported = !t.manual;
  // lien avec un ticket de frais pro (dépense importée uniquement)
  const fr = fraisData();
  const linked = imported && t.amount < 0 ? fr.exp.find(x => x.txId === t.id) : null;
  const cands = imported && t.amount < 0 && !linked ? fr.exp.filter(x => !x.txId && x.status !== "remboursee" && Math.abs((Number(x.amount) || 0) + t.amount) < 0.011 && dayDiff(x.date, t.date) <= 10) : [];
  const STAT = { a_envoyer: "à envoyer", envoyee: "envoyé", remboursee: "remboursé" };
  const proBox = !imported || t.amount >= 0 ? "" : linked
    ? `<div class="pro"><b>Frais pro</b><p>Lié au ticket « ${esc(linked.merchant || "sans nom")} », ${esc(empNameOf(fr, linked.employerId))}, ${STAT[linked.status] || ""}.</p>
        <div class="row"><button type="button" class="btn" id="proOpen">Voir le ticket</button><button type="button" class="btn ghost" id="proUnlink">Délier</button></div></div>`
    : `<div class="pro"><b>C'est un frais pro ?</b>${cands.length ? `<p>${cands.length > 1 ? "Ces tickets ont" : "Ce ticket a"} le même montant à quelques jours près :</p>` : ""}
        ${cands.map(x => `<button type="button" class="match" data-link="${x.id}"><span class="ico" style="--h:210" aria-hidden="true">🧾</span><span><b>${esc(x.merchant || "Sans nom")}</b><span class="muted">${esc(dShort(x.date))}, ${esc(empNameOf(fr, x.employerId))}, ${STAT[x.status] || ""}</span></span><span class="money">${eur(x.amount)}</span></button>`).join("")}
        <button type="button" class="match" id="proNew"><span class="ico" style="--h:150" aria-hidden="true">＋</span><span><b>Créer un ticket</b><span class="muted">Pré-rempli avec cette opération</span></span></button></div>`;
  openDialog(`
    <div class="sheet-head">${imported ? ico(t.cat) : ""}<div><h2>${isNew ? "Ajouter une dépense" : esc(L.displayName(t))}</h2>
      ${imported ? `<p class="sheet-amt${t.amount > 0 ? " pos" : ""}">${signed(t.amount)}</p><p class="muted">${esc(dLong(t.date))}, ${esc(accName(t.accountId))}</p>` : ""}</div></div>
    ${imported ? `<details class="how"><summary>Libellé de la banque</summary><p class="muted">${esc(t.label)}${t.detail ? "<br>" + esc(t.detail) : ""}${t.bankCat ? `<br>Catégorie banque : ${esc(t.bankCat)}` : ""}</p></details>${proBox}` : `
    <div class="seg" role="radiogroup" aria-label="Sens"><label><input type="radio" name="sign" value="-" ${t.amount <= 0 ? "checked" : ""}><span>Dépense</span></label><label><input type="radio" name="sign" value="+" ${t.amount > 0 ? "checked" : ""}><span>Rentrée</span></label></div>
    <div class="grid2">
      <div class="field"><label for="eAmt">Montant (€)</label><input id="eAmt" name="amount" inputmode="decimal" required value="${isNew ? "" : String(Math.abs(t.amount)).replace(".", ",")}" placeholder="0,00"></div>
      <div class="field"><label for="eDate">Date</label><input type="date" id="eDate" name="date" value="${t.date}" required></div>
    </div>`}
    <div class="field"><label for="eLab">${imported ? "Nom affiché" : "Libellé"}</label><input id="eLab" name="label" value="${esc(imported ? t.note || "" : t.label)}" placeholder="${esc(imported ? L.displayName({ ...t, note: "" }) : "Boulangerie, cadeau…")}" ${imported ? "" : "required"}></div>
    <fieldset class="chips"><legend>Catégorie</legend>${catChips(t.cat, imported ? (t.amount < 0 ? "dep" : "rev") : "")}</fieldset>
    ${imported ? "" : `<div class="field"><label for="eAcc">Compte</label><select id="eAcc" name="acc">${accs.map(a => `<option value="${a.id}"${a.id === t.accountId ? " selected" : ""}>${esc(a.name)}</option>`).join("")}</select></div>`}
    ${S.list("accounts").find(a => a.id === t.accountId)?.pots ? `<div class="field"><label for="ePot">Enveloppe</label><select id="ePot" name="pot"><option value="">Automatique : ${esc(L.POTS[L.autoPot(t)])}</option>${Object.entries(L.POTS).map(([k, v]) => `<option value="${k}"${t.pot === k ? " selected" : ""}>${v}</option>`).join("")}</select></div>` : ""}
    ${imported && key ? `<label class="check"><input type="checkbox" name="rule" checked> Ranger aussi les autres opérations « ${esc(L.cleanLabel(t.label))} » dans cette catégorie, et les prochaines</label>` : ""}
    ${isNew ? "" : `<div class="docbox" id="docBox"></div>`}
    ${dlgButtons(isNew ? "" : "Supprimer")}`,
  fd => {
    const cat = fd.get("cat");
    if (t.manual) {
      const amt = Math.abs(num(fd.get("amount")));
      if (!amt) { $("eAmt").setCustomValidity("Montant ?"); $("eAmt").reportValidity(); $("eAmt").setCustomValidity(""); return false; }
      S.save("txs", { ...t, date: fd.get("date"), amount: fd.get("sign") === "+" ? amt : -amt, label: fd.get("label").trim(), cat, catManual: true, accountId: fd.get("acc"), createdAt: t.createdAt || new Date().toISOString() });
    } else {
      const pot = fd.has("pot") ? fd.get("pot") || undefined : t.pot;
      S.save("txs", { ...t, cat, catManual: cat !== t.cat ? true : t.catManual, note: fd.get("label").trim(), pot });
      if (fd.get("rule") && key) applyRule(key, cat, t.id);
    }
    toast(isNew ? "Opération ajoutée." : "Enregistré.");
  }, {
    onDelete: () => { S.remove("txs", t); toast("Supprimée."); },
    onOpen: () => {
      if (!isNew) docBox(t);
      for (const b of dlgForm.querySelectorAll("[data-link]")) b.onclick = () => {
        const a = fapi(); if (!a) return needFrais();
        const x = a.expenses().find(e => e.id === b.dataset.link); if (!x) return;
        a.save({ ...x, txId: t.id }); dlg.close(); toast(`Lié au ticket « ${x.merchant || "sans nom"} ».`);
      };
      const nw = $("proNew"); if (nw) nw.onclick = () => {
        const a = fapi(); if (!a) return needFrais();
        dlg.close(); show("frais"); a.openNew({ date: t.date, amount: -t.amount, merchant: L.displayName(t), txId: t.id });
      };
      const op = $("proOpen"); if (op) op.onclick = () => { const a = fapi(); if (!a) return needFrais(); dlg.close(); show("frais"); a.open(linked.id); };
      const ul = $("proUnlink"); if (ul) ul.onclick = () => { const a = fapi(); if (!a) return needFrais(); a.save({ ...linked, txId: null }); dlg.close(); toast("Lien retiré."); };
    },
  });
}
/* ---------- justificatif joint à une opération (photo ou PDF dans Dropbox) ---------- */
function docBox(t0) {
  const box = $("docBox"); if (!box) return;
  const t = S.list("txs").find(x => x.id === t0.id) || t0;
  const doc = t.doc;
  box.innerHTML = doc
    ? `<b>Justificatif</b><div class="docrow"><span class="docico" aria-hidden="true">${/pdf/i.test(doc.type || doc.name) ? "PDF" : "IMG"}</span><span class="grow">${esc(doc.name)}<span class="muted"> · Dropbox, ${esc(doc.path.split("/").slice(0, -1).join("/"))}</span></span></div>
       <div class="row"><button type="button" class="btn" id="docOpen">Ouvrir</button><button type="button" class="btn ghost" id="docDel" data-confirm="Appuie encore pour retirer">Retirer</button></div>`
    : `<b>Justificatif</b><p class="muted">${S.isConnected() ? "Une photo ou un PDF (facture, garantie…), rangé dans ton Dropbox." : "Connecte Dropbox pour joindre une photo ou un PDF."}</p>
       ${S.isConnected() ? `<label class="btn filebtn">Ajouter une photo ou un PDF<input type="file" id="docFile" accept="image/*,application/pdf" hidden></label>` : ""}`;
  $("docFile")?.addEventListener("change", async e => {
    const f = e.target.files[0]; if (!f) return;
    box.innerHTML = `<b>Justificatif</b><p class="muted">Envoi vers Dropbox…</p>`;
    try { const d = await S.uploadDoc(t.id, t.date, f); S.save("txs", { ...S.list("txs").find(x => x.id === t.id), doc: d }); toast("Justificatif ajouté."); }
    catch { toast("L'envoi vers Dropbox n'a pas marché. Réessaie."); }
    docBox(t);
  });
  $("docOpen")?.addEventListener("click", async () => {
    const w = window.open("about:blank", "_blank");
    try { const u = await S.docLink(doc.path); if (w) w.location = u; else location.href = u; }
    catch { w?.close(); toast("Impossible d'ouvrir le justificatif. Vérifie la connexion."); }
  });
  $("docDel")?.addEventListener("click", async e => {
    const b = e.currentTarget;
    if (b.dataset.armed !== "1") { b.dataset.armed = "1"; b.textContent = b.dataset.confirm; return; }
    try { await S.deleteDoc(doc.path); } catch {}
    const cur = S.list("txs").find(x => x.id === t.id); const { doc: _, ...rest } = cur; S.save("txs", { ...rest, doc: null });
    toast("Justificatif retiré."); docBox(t);
  });
}

function applyRule(key, cat, exceptId) {
  const old = S.list("rules").find(r => r.key === key);
  S.save("rules", { ...(old || {}), key, cat });
  const ty = L.catType(cat);
  const fits = t => ty === "epa" || ty === "int" || (ty === "dep") === (t.amount < 0);
  const upd = S.list("txs").filter(t => t.id !== exceptId && !t.manual && t.cat !== cat && fits(t) && L.keyOf(t.label) === key).map(t => ({ ...t, cat }));
  if (upd.length) S.save("txs", upd);
}

/* ---------- Import ---------- */
let pendingImport = null;
function renderImportForm() {
  const accs = S.list("accounts").filter(a => a.kind !== "credit");
  const cur = $("iAcc").value || mainAcc()?.id;
  $("iAcc").innerHTML = accs.map(a => `<option value="${a.id}"${a.id === cur ? " selected" : ""}>${esc(a.name)}</option>`).join("");
  renderSuggest($("iSuggest"));
}
$("iFile").onchange = async e => {
  const f = e.target.files[0];
  $("iErr").hidden = true; $("iPreview").hidden = true;
  if (!f) return;
  try {
    const parsed = L.parseStatement(L.decodeBytes(await f.arrayBuffer()));
    if (!parsed.txs.length) throw new Error("Aucune opération trouvée dans ce fichier.");
    preview(parsed);
  } catch (x) { $("iErr").textContent = x.message; $("iErr").hidden = false; }
};
$("iAcc").onchange = () => { if (pendingImport) preview(pendingImport.parsed); };
function preview(parsed) {
  const accId = $("iAcc").value, acc = S.list("accounts").find(a => a.id === accId);
  const plan = L.planImport(parsed.txs, accId, S.list("txs"), S.list("rules"));
  pendingImport = { parsed, plan, accId };
  const dates = parsed.txs.map(t => t.date).sort();
  // solde proposé : celui du fichier (OFX), sinon le solde calculé après import
  let bal = parsed.balance?.amount, balDate = parsed.balance?.date || L.todayStr();
  if (bal == null && acc.ref) {
    const after = [...S.list("txs").filter(t => !plan.replaced.some(r => r.id === t.id)), ...plan.add.map(t => ({ ...t, accountId: accId }))];
    bal = L.balanceOf(acc, after);
  }
  const box = $("iPreview");
  box.hidden = false;
  box.innerHTML = `
    <h2>${plan.add.length ? `${plan.add.length} nouvelle${plan.add.length > 1 ? "s" : ""} opération${plan.add.length > 1 ? "s" : ""}` : "Rien de nouveau"}</h2>
    <p class="muted">Fichier ${parsed.format} du ${esc(dShort(dates[0]))} au ${esc(dShort(dates.at(-1)))}.${plan.dup ? ` ${plan.dup} en double ou déjà importée${plan.dup > 1 ? "s" : ""}, ignorée${plan.dup > 1 ? "s" : ""}.` : ""}${plan.replaced.length ? ` ${plan.replaced.length} saisie${plan.replaced.length > 1 ? "s" : ""} à la main remplacée${plan.replaced.length > 1 ? "s" : ""} par la banque.` : ""}</p>
    ${plan.add.length ? `<table class="prev"><tbody>${plan.add.slice().sort((a, b) => b.date.localeCompare(a.date)).slice(0, 8).map(t =>
      `<tr><td>${esc(dShort(t.date))}</td><td>${esc(t.label)}<br><span class="muted">${esc(L.CAT[t.cat]?.name)}</span></td><td class="${t.amount > 0 ? "pos" : ""}">${signed(t.amount)}</td></tr>`).join("")}</tbody></table>
      ${plan.add.length > 8 ? `<p class="muted">… et ${plan.add.length - 8} autres. Tu pourras corriger les catégories dans Opérations.</p>` : ""}` : ""}
    <div class="grid2">
      <div class="field"><label for="iBal">Solde affiché par la banque (€)</label><input id="iBal" inputmode="decimal" value="${bal != null ? String(bal).replace(".", ",") : ""}" placeholder="Par ex. 1 234,56"></div>
      <div class="field"><label for="iBalDate">Solde au</label><input id="iBalDate" type="date" value="${balDate}"></div>
    </div>
    <p class="muted">${parsed.balance ? "Solde lu dans le fichier." : acc.ref ? "Solde calculé avec ce relevé : compare-le à celui de ta banque et corrige-le s'il diffère." : "Recopie le solde que ta banque affiche, c'est la base du calcul."}</p>
    <div class="row"><button class="btn primary" type="button" id="btnDoImport">Importer</button><button class="btn ghost" type="button" id="btnCancelImport">Annuler</button></div>`;
  $("btnCancelImport").onclick = () => { box.hidden = true; pendingImport = null; $("iFile").value = ""; };
  $("btnDoImport").onclick = doImport;
}
function doImport() {
  const { plan, accId } = pendingImport;
  const now = new Date().toISOString();
  if (plan.replaced.length) S.remove("txs", plan.replaced);
  if (plan.add.length) S.save("txs", plan.add.map(t => ({ ...t, createdAt: now })));
  const bal = num($("iBal").value);
  if (!isNaN(bal)) {
    const acc = S.list("accounts").find(a => a.id === accId);
    S.save("accounts", { ...acc, ref: { amount: bal, date: $("iBalDate").value || L.todayStr(), at: new Date().toISOString() } });
  }
  fixCats();
  pendingImport = null; $("iFile").value = "";
  $("iPreview").innerHTML = `<h2>Import terminé</h2><p class="muted">${plan.add.length} opération${plan.add.length > 1 ? "s" : ""} ajoutée${plan.add.length > 1 ? "s" : ""}.</p><div class="row"><button class="btn primary" type="button" data-go="mois">Voir ce qu'il me reste</button></div>`;
  renderSuggest($("iSuggest"));
}

/* ---------- prélèvements repérés ---------- */
function renderSuggest(el) {
  const d = data();
  const sug = L.detectRecurring(d.txs, d.accounts, d.charges, d.settings.dismissed || []);
  if (!sug.length) { el.innerHTML = ""; return; }
  const wasOpen = el.querySelector("details")?.open;
  el.innerHTML = `<details class="sug"${el.id === "iSuggest" ? " open" : ""}><summary>${sug.length} prélèvement${sug.length > 1 ? "s reviennent" : " revient"} chaque mois. Les vérifier</summary>
    <p class="muted">Ajoute-les aux charges fixes pour qu'ils soient retirés de ce qu'il te reste tant qu'ils ne sont pas passés.</p>
    <div class="lines">${sug.slice(0, 12).map(g => `<div class="line"><span>${esc(g.name)}</span><span class="money">${eur(g.amount)}</span>
      <span class="sub">vers le ${g.day}, vu ${g.months} mois, ${esc(accName(g.accountId))}</span>
      <div class="acts"><button class="btn" type="button" data-add="${esc(g.id)}">Ajouter</button><button class="btn ghost" type="button" data-skip="${esc(g.id)}">Pas une charge fixe</button></div></div>`).join("")}</div></details>`;
  if (wasOpen) el.querySelector("details").open = true;
  for (const b of el.querySelectorAll("[data-add]")) b.onclick = () => {
    const g = sug.find(x => x.id === b.dataset.add);
    S.save("charges", { name: g.name, amount: g.amount, day: g.day, accountId: g.accountId, keyword: g.keyword });
    toast(`${g.name} ajouté aux charges fixes.`);
  };
  for (const b of el.querySelectorAll("[data-skip]")) b.onclick = () => S.saveSettings({ dismissed: [...(S.settings().dismissed || []), b.dataset.skip] });
}

/* ---------- Comptes ---------- */
function renderComptes() {
  const d = data();
  $("accList").innerHTML = d.accounts.map(a => {
    const b = L.balanceOf(a, d.txs);
    return `<button type="button" class="acc" data-id="${a.id}"><span class="n">${esc(a.name)}</span><span class="money">${b == null ? `<span class="muted">Solde ?</span>` : eur(a.kind === "credit" ? -Math.abs(b) : b)}</span>
      <span class="k">${KIND[a.kind]}${a.main ? ", sert au calcul du reste" : ""}${a.matelas ? ", épargne de secours" : ""}${a.ref?.date && a.kind === "credit" ? `, mis à jour le ${esc(dShort(a.ref.date))}` : ""}</span></button>`;
  }).join("");
  for (const b of $("accList").querySelectorAll(".acc")) b.onclick = () => editAccount(S.list("accounts").find(a => a.id === b.dataset.id));
  const month = L.ym(L.todayStr());
  $("chargeList").innerHTML = d.charges.length ? `<div class="lines">${d.charges.slice().sort((a, b) => a.day - b.day).map(c => {
    const paid = L.chargeMatch(c, d.txs, month);
    return `<button type="button" class="acc" data-ch="${c.id}"><span class="n">${esc(c.name)}</span><span class="money">${eur(c.amount)}</span>
      <span class="k">Vers le ${c.day}, ${esc(accName(c.accountId))}. ${paid ? `Passé le ${esc(dShort(paid.date))}.` : "À venir ce mois-ci."}</span></button>`;
  }).join("")}</div>` : `<p class="empty">Pas encore de charge fixe.</p>`;
  for (const b of $("chargeList").querySelectorAll("[data-ch]")) b.onclick = () => editCharge(S.list("charges").find(c => c.id === b.dataset.ch));
  renderSuggest($("chargeSuggest"));
  renderBank();
  renderAlertCfg();
  renderJoint();
  renderPinCfg();
  const st = S.settings();
  if (document.activeElement !== $("sCushion")) $("sCushion").value = String(st.cushion).replace(".", ",");
  if (document.activeElement !== $("sBig")) $("sBig").value = String(st.bigSpend).replace(".", ",");
  const con = S.isConnected();
  $("dbxText").textContent = con ? "Connecté. Tes données sont rangées dans Dropbox, dossier Applications › Frais de regie Eddy › budget, et partagées entre ton ordi et ton téléphone."
    : "Pas connecté sur cet appareil. Si Frais de régie est déjà connecté ici, ouvre-le une fois puis reviens. Sinon, ouvre Dropbox, autorise l'appli, puis colle le code affiché.";
  $("dbxConnect").hidden = con;
  if (!con) $("settingsFold").open = true;
}
$("sCushion").onchange = e => { const v = num(e.target.value); if (!isNaN(v)) S.saveSettings({ cushion: v }); };
$("sBig").onchange = e => { const v = num(e.target.value); if (!isNaN(v)) S.saveSettings({ bigSpend: v }); };
$("btnAddAcc").onclick = () => editAccount(null);
$("btnAddCharge").onclick = () => editCharge(null);
$("btnDbxOpen").onclick = () => S.openCodePage();
$("btnDbxOk").onclick = async () => {
  $("dbxErr").textContent = "";
  try { await S.finishWithCode($("dbxCode").value); $("dbxCode").value = ""; toast("Dropbox connecté."); }
  catch (e) { $("dbxErr").textContent = e.code === "no_pkce" ? "Clique d'abord sur « Ouvrir Dropbox »." : "Le code n'a pas marché. Recommence depuis « Ouvrir Dropbox »."; }
};
$("btnRestore").onclick = () => $("restoreFile").click();
$("restoreFile").onchange = async e => {
  const f = e.target.files[0]; e.target.value = "";
  if (!f) return;
  try { S.restoreData(JSON.parse(await f.text())); toast("Sauvegarde restaurée."); show("mois"); }
  catch { toast("Ce fichier n'est pas une sauvegarde de Reste à vivre."); }
};
$("btnBackup").onclick = () => {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([S.exportData()], { type: "application/json" }));
  a.download = `budget-sauvegarde-${L.todayStr()}.json`; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
};

function editAccount(acc) {
  const isNew = !acc;
  const a = acc || { name: "", kind: "courant" };
  const txs = S.list("txs");
  const bal = isNew ? null : L.balanceOf(a, txs);
  const nTx = txs.filter(t => t.accountId === a.id).length;
  openDialog(`
    <h2>${isNew ? "Nouveau compte" : esc(a.name)}</h2>
    <div class="grid2">
      <div class="field"><label for="aName">Nom</label><input id="aName" name="name" value="${esc(a.name)}" required placeholder="Compte beatmaking"></div>
      <div class="field"><label for="aKind">Type</label><select id="aKind" name="kind">${Object.entries(KIND).map(([k, v]) => `<option value="${k}"${k === a.kind ? " selected" : ""}>${v}</option>`).join("")}</select></div>
      <div class="field"><label for="aBal">${a.kind === "credit" ? "Capital restant dû (€)" : "Solde (€)"}</label><input id="aBal" name="bal" inputmode="decimal" value="${bal != null ? String(a.kind === "credit" ? Math.abs(bal) : bal).replace(".", ",") : ""}" placeholder="Celui affiché par la banque"></div>
      <div class="field"><label for="aDate">Au</label><input id="aDate" name="date" type="date" value="${L.todayStr()}"></div>
    </div>
    <label class="check"><input type="checkbox" name="main" ${a.main ? "checked" : ""}> Compte principal : c'est sur lui que je calcule ce qu'il te reste</label>
    <label class="check"><input type="checkbox" name="matelas" ${a.matelas ? "checked" : ""}> Épargne de secours (dispo tout de suite si les contrats s'arrêtent)</label>
    ${a.kind === "epargne" ? `<div class="block stack">
      <label class="check"><input type="checkbox" name="pots" id="aPots" ${a.pots ? "checked" : ""}> Suivre les avances au compte courant et les congés spectacles sur ce livret</label>
      <div class="grid2" id="aPotsFields" ${a.pots ? "" : "hidden"}>
        <div class="field"><label for="pStart">Point de départ</label><input id="pStart" name="pStart" type="date" value="${a.pots?.start || L.todayStr()}"></div>
        <div class="field"><label for="pDebt">Avance due ce jour-là (€)</label><input id="pDebt" name="pDebt" inputmode="decimal" value="${String(a.pots?.debt ?? 0).replace(".", ",")}"></div>
        <div class="field"><label for="pConges">Congés dispo ce jour-là (€)</label><input id="pConges" name="pConges" inputmode="decimal" value="${String(a.pots?.conges ?? 0).replace(".", ",")}"></div>
      </div>
      <p class="muted">Ensuite, chaque virement est rangé tout seul d'après son motif : « avance » ou « remboursement avance », « congés » ou « vacances », sinon épargne. Un versement rembourse l'avance en premier. Tu peux changer l'enveloppe d'une opération dans sa fiche.</p>
    </div>` : ""}
    ${nTx ? `<div class="block stack"><p class="muted">${nTx} opérations importées. En cas d'import raté (doublons…), efface-les puis réimporte le relevé.</p><button type="button" class="btn danger" data-act="clear" data-confirm="Appuie encore pour effacer les ${nTx} opérations" style="align-self:flex-start">Effacer les opérations de ce compte</button></div>` : ""}
    ${dlgButtons(isNew ? "" : "Supprimer le compte")}`,
  fd => {
    const v = { ...a, name: fd.get("name").trim(), kind: fd.get("kind"), main: !!fd.get("main"), matelas: !!fd.get("matelas") };
    if (fd.get("pots")) {
      const start = fd.get("pStart") || L.todayStr(), debt = num(fd.get("pDebt")) || 0, conges = num(fd.get("pConges")) || 0;
      const same = a.pots && a.pots.start === start && a.pots.debt === debt && a.pots.conges === conges;
      v.pots = same ? a.pots : { start, debt, conges, moves: [] };
    } else if (a.kind === "epargne") v.pots = null;
    const b = num(fd.get("bal"));
    const changed = !isNaN(b) && (bal == null || Math.abs(b - (a.kind === "credit" ? Math.abs(bal) : bal)) > 0.004);
    if (changed) v.ref = { amount: v.kind === "credit" ? Math.abs(b) : b, date: fd.get("date") || L.todayStr(), at: new Date().toISOString() };
    if (v.main) { const others = S.list("accounts").filter(x => x.main && x.id !== a.id).map(x => ({ ...x, main: false })); if (others.length) S.save("accounts", others); }
    S.save("accounts", v);
  }, {
    onOpen: () => { const c = $("aPots"); if (c) c.onchange = () => { $("aPotsFields").hidden = !c.checked; }; },
    onClear: () => {
      S.remove("txs", txs.filter(t => t.accountId === a.id));
      S.save("accounts", { ...a, ref: null });
      toast("Opérations effacées. Réimporte le relevé.");
    },
    onDelete: () => {
      S.remove("txs", txs.filter(t => t.accountId === a.id));
      S.remove("charges", S.list("charges").filter(c => c.accountId === a.id));
      S.remove("accounts", a);
    },
  });
}
function editCharge(ch) {
  const isNew = !ch;
  const c = ch || { name: "", amount: "", day: 5, accountId: mainAcc()?.id, keyword: "" };
  const accs = S.list("accounts").filter(a => a.kind === "courant");
  openDialog(`
    <h2>${isNew ? "Nouvelle charge fixe" : esc(c.name)}</h2>
    <div class="grid2">
      <div class="field"><label for="cName">Nom</label><input id="cName" name="name" value="${esc(c.name)}" required placeholder="Prêt immo"></div>
      <div class="field"><label for="cAmt">Montant (€)</label><input id="cAmt" name="amount" inputmode="decimal" required value="${c.amount === "" ? "" : String(c.amount).replace(".", ",")}"></div>
      <div class="field"><label for="cDay">Jour du mois</label><input id="cDay" name="day" type="number" min="1" max="31" value="${c.day}"></div>
      <div class="field"><label for="cAcc">Compte</label><select id="cAcc" name="acc">${accs.map(a => `<option value="${a.id}"${a.id === c.accountId ? " selected" : ""}>${esc(a.name)}</option>`).join("")}</select></div>
    </div>
    <div class="field"><label for="cKey">Mot repéré dans le libellé de la banque</label><input id="cKey" name="keyword" value="${esc(c.keyword)}" placeholder="FREE MOBILE"></div>
    <p class="muted">La charge compte comme payée dès qu'une opération du mois contient ce mot ou a exactement ce montant.</p>
    ${dlgButtons(isNew ? "" : "Supprimer")}`,
  fd => {
    const amt = Math.abs(num(fd.get("amount")));
    if (!amt) return false;
    S.save("charges", { ...c, name: fd.get("name").trim(), amount: amt, day: Math.min(31, Math.max(1, +fd.get("day") || 1)), accountId: fd.get("acc"), keyword: L.deaccent(fd.get("keyword")).toUpperCase().replace(/[^A-Z0-9 ]+/g, " ").replace(/\s+/g, " ").trim() });
  }, { onDelete: () => S.remove("charges", c) });
}

/* ---------- petits messages ---------- */
let toastT;
function toast(msg) {
  let t = $("toast");
  if (!t) { t = document.createElement("div"); t.id = "toast"; t.className = "note"; t.setAttribute("role", "status"); t.style.cssText = "position:fixed;left:50%;transform:translateX(-50%);bottom:calc(84px + env(safe-area-inset-bottom,0px));z-index:40;box-shadow:0 6px 18px rgba(0,0,0,.2)"; document.body.append(t); }
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 2600);
}

/* ---------- synchro ---------- */
const SYNC_TXT = { local: "Sur cet appareil", sync: "Synchronisation…", ok: "Dans Dropbox", offline: "Hors ligne, envoi plus tard", full: "Dropbox plein" };
function renderSync() {
  const s = S.getStatus();
  $("syncChip").dataset.s = s.status;
  $("syncText").textContent = SYNC_TXT[s.status] || s.status;
  $("syncChip").title = s.lastError || "";
}
$("syncChip").onclick = () => { if (!S.isConnected()) show("comptes"); else S.sync(); };

let raf = 0;
function queueRender() { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { if (!dlg.open) render(); else renderSync(); }); }
S.onChange(queueRender);
dlg.addEventListener("close", () => render());

/* ---------- synchro avec la banque (Enable Banking) ---------- */
const bankCfg = () => S.settings().bank || {};
const saveBank = patch => S.saveSettings({ bank: { ...bankCfg(), ...patch } });
const daysLeft = iso => iso ? Math.floor((Date.parse(iso) - Date.now()) / 864e5) : null;
const BANK_ERR = {
  offline: "Le serveur ne répond pas. Vérifie l'adresse et ta connexion.",
  code: "Le code secret ne correspond pas à celui du serveur.",
  config: "Le serveur n'a pas encore sa clé : ajoute EB_APP_ID et EB_PRIVATE_KEY dans Cloudflare.",
  key: "La clé privée collée dans Cloudflare n'est pas lisible. Recolle tout le fichier .pem.",
  expired: "L'accès à la banque a expiré. Reconnecte ta banque.",
  http: "La banque ou Enable Banking a refusé la demande.",
};
let bankMsg = "", bankBusy = false, bankBanks = null, bankDraft = {};
let bankBals = {}, bankPeeked = false;
// solde actuel de chaque compte de la banque, pour les reconnaître
async function bankPeek() {
  const c = bankCfg(), ses = c.session;
  if (bankPeeked || !ses || !(daysLeft(ses.validUntil) >= 0)) return;
  bankPeeked = true;
  const got = await Promise.all(ses.accounts.map(a => B.fetchBalance(c, a.uid).then(b => [a.uid, b], () => [a.uid, null])));
  bankBals = Object.fromEntries(got.filter(([, b]) => b && !isNaN(b.amount)));
  if (tab === "comptes") renderBank();
}
function renderBank() {
  const c = bankCfg(), el = $("bankBody");
  const ses = c.session, left = daysLeft(ses?.validUntil), ok = ses && left != null && left >= 0;
  $("btnBankSync").hidden = !ok || !Object.values(c.map || {}).some(Boolean);
  $("btnBankSync").disabled = bankBusy;
  $("btnBankSync").textContent = bankBusy ? "Synchronisation…" : "Synchroniser";
  const msg = bankMsg ? `<p class="status${/^!/.test(bankMsg) ? " err" : ""}">${esc(bankMsg.replace(/^!/, ""))}</p>` : "";
  if (!c.url || !c.code) {
    el.innerHTML = `<p class="muted">Tes opérations arrivent toutes seules, sans importer de relevé. Il faut d'abord installer le petit serveur (voir le guide), puis coller ici son adresse et ton code secret.</p>
      <div class="grid2"><div class="field"><label for="bkUrl">Adresse du serveur</label><input id="bkUrl" type="url" placeholder="https://regie-banque.….workers.dev" value="${esc(bankDraft.url ?? c.url ?? "")}"></div>
      <div class="field"><label for="bkCode">Code secret</label><input id="bkCode" type="password" autocomplete="off" value="${esc(bankDraft.code ?? c.code ?? "")}"></div></div>
      <div class="row"><button class="btn primary" id="bkSave" type="button">Enregistrer et tester</button></div>${msg}`;
    $("bkSave").onclick = async () => {
      const cfg = { url: $("bkUrl").value.trim(), code: $("bkCode").value.trim() };
      bankDraft = { ...cfg };
      if (!/^https:\/\//.test(cfg.url) || !cfg.code) { bankMsg = "!Il faut l'adresse (https://…) et le code."; return renderBank(); }
      try { await B.api(cfg, "GET", "/ping"); saveBank(cfg); bankDraft = {}; bankMsg = "Serveur trouvé. Tu peux connecter ta banque."; }
      catch (e) { bankMsg = "!" + (BANK_ERR[e.code] || BANK_ERR.http); }
      renderBank();
    };
    return;
  }
  if (!ok) {
    const opts = bankBanks ? bankBanks.map(n => `<option${n === c.bankName ? " selected" : ""}>${esc(n)}</option>`).join("") : "";
    el.innerHTML = `<p class="muted">${ses ? "L'accès à ta banque a expiré. Reconnecte-la pour reprendre la synchro." : "Serveur prêt. Choisis ta Banque Populaire, puis valide dans l'appli de la banque."}</p>
      ${bankBanks ? (bankBanks.length ? `<div class="field"><label for="bkBank">Ta banque</label><select id="bkBank">${opts}</select></div>
        <div class="row"><button class="btn primary" id="bkGo" type="button">Connecter ma banque</button></div>`
        : `<p class="note">Enable Banking ne propose pas la Banque Populaire pour l'instant. Garde l'import des relevés.</p>`)
      : `<div class="row"><button class="btn primary" id="bkList" type="button">Choisir ma banque</button></div>`}
      ${msg}<button class="linkbtn" type="button" id="bkReset">Changer l'adresse ou le code du serveur</button>`;
    $("bkReset").onclick = () => { saveBank({ url: "", code: "" }); bankMsg = ""; renderBank(); };
    $("bkList")?.addEventListener("click", async () => {
      try { bankBanks = await B.listBanks(c); bankMsg = ""; } catch (e) { bankMsg = "!" + (BANK_ERR[e.code] || BANK_ERR.http); }
      renderBank();
    });
    $("bkGo")?.addEventListener("click", async () => {
      const name = $("bkBank").value;
      try {
        saveBank({ bankName: name });
        location.href = await B.startAuth(c, name, location.origin + location.pathname);
      } catch (e) { bankMsg = "!" + (BANK_ERR[e.code] || BANK_ERR.http); renderBank(); }
    });
    return;
  }
  const accs = S.list("accounts").filter(a => a.kind !== "credit");
  const map = c.map || {};
  el.innerHTML = `<p class="muted">Reliée à ${esc(ses.bank || c.bankName || "ta banque")} jusqu'au ${esc(dShort(ses.validUntil.slice(0, 10)))}.${c.lastSync ? ` Dernière synchro : ${esc(new Date(c.lastSync).toLocaleString("fr-FR", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }))}.` : ""}</p>
    ${left <= 14 ? `<p class="note">L'accès expire dans ${left} jour${left > 1 ? "s" : ""}. <button class="linkbtn" type="button" id="bkRenew">Le renouveler</button></p>` : ""}
    <div class="lines">${ses.accounts.map(a => `<div class="line"><span>${esc(B.kindLabel(a.product) || "Compte")}${/\bou (m|mme|madame|monsieur)\b/i.test(a.name || "") ? " joint" : ""}<span class="sub bkname">${esc(a.name || "")}</span></span><span class="sub">${esc(a.iban ? "…" + a.iban.slice(-4) : "")}${bankBals[a.uid] ? ` · solde ${esc(eur(bankBals[a.uid].amount))}` : ""}</span>
      <div class="acts"><select data-bk="${esc(a.uid)}" aria-label="Compte Régie pour ${esc(a.name)}"><option value="">Ne pas synchroniser</option>${accs.map(x => `<option value="${x.id}"${map[a.uid] === x.id ? " selected" : ""}>${esc(x.name)}</option>`).join("")}</select></div></div>`).join("")}</div>
    ${msg}<button class="linkbtn" type="button" id="bkOff">Déconnecter la banque</button>`;
  bankPeek();
  for (const sel of el.querySelectorAll("[data-bk]")) sel.onchange = () => saveBank({ map: { ...bankCfg().map, [sel.dataset.bk]: sel.value } });
  $("bkRenew")?.addEventListener("click", () => { saveBank({ session: { ...ses, validUntil: "" } }); renderBank(); });
  $("bkOff").onclick = () => {
    const b = $("bkOff");
    if (b.dataset.armed !== "1") { b.dataset.armed = "1"; b.textContent = "Appuie encore pour déconnecter"; return; }
    saveBank({ session: null, map: {}, lastSync: "", from: {} }); bankMsg = ""; renderBank();
  };
}
$("btnBankSync").onclick = () => bankSync(true);

async function bankSync(manual) {
  const c = bankCfg(), ses = c.session;
  if (bankBusy || !c.url || !ses || !(daysLeft(ses.validUntil) >= 0)) return;
  const pairs = Object.entries(c.map || {}).filter(([uid, acc]) => acc && S.list("accounts").some(a => a.id === acc) && ses.accounts.some(a => a.uid === uid));
  if (!pairs.length) return;
  bankBusy = true; bankMsg = ""; if (tab === "comptes") renderBank();
  let added = 0;
  const from = { ...(c.from || {}) };
  try {
    for (const [uid, accId] of pairs) {
      const start = from[uid] ? new Date(Date.parse(from[uid]) - 7 * 864e5).toISOString().slice(0, 10) : new Date(Date.now() - 90 * 864e5).toISOString().slice(0, 10);
      const raw = await B.fetchTxs(c, uid, start);
      const parsed = B.dropKnown(raw.map(B.toParsed).filter(Boolean), accId, S.list("txs"));
      const plan = L.planImport(parsed, accId, S.list("txs"), S.list("rules"));
      const now = new Date().toISOString();
      if (plan.replaced.length) S.remove("txs", plan.replaced);
      if (plan.add.length) S.save("txs", plan.add.map(t => ({ ...t, createdAt: now })));
      added += plan.add.length;
      const bal = await B.fetchBalance(c, uid).catch(() => null);
      if (bal && !isNaN(bal.amount)) {
        const acc = S.list("accounts").find(a => a.id === accId);
        S.save("accounts", { ...acc, ref: { amount: bal.amount, date: bal.date || L.todayStr(), at: now } });
      }
      from[uid] = L.todayStr();
    }
    fixCats();
    saveBank({ lastSync: new Date().toISOString(), from });
    bankMsg = added ? `${added} nouvelle${added > 1 ? "s" : ""} opération${added > 1 ? "s" : ""}.` : "Tout est à jour.";
    if (manual || added) toast(bankMsg);
  } catch (e) {
    if (e.code === "expired") saveBank({ session: { ...ses, validUntil: "" } });
    bankMsg = "!" + (BANK_ERR[e.code] || BANK_ERR.http);
    if (manual) toast(bankMsg.slice(1));
  }
  bankBusy = false; render();
}

// retour de la page de la banque : ?code=…&state=regie-banque
async function bankReturn() {
  const q = new URLSearchParams(location.search);
  if (q.get("state") !== B.STATE) return false;
  history.replaceState(null, "", location.pathname + "#comptes");
  const c = bankCfg();
  if (q.get("error") || !q.get("code")) { bankMsg = "!La connexion à la banque a été annulée."; return true; }
  try {
    const ses = await B.finishAuth(c, q.get("code"));
    const accs = S.list("accounts");
    const map = Object.fromEntries(ses.accounts.map(a => [a.uid, B.guessAccount(a, accs)]));
    saveBank({ session: ses, map: { ...map, ...(c.map || {}) }, from: c.from || {} });
    bankMsg = "Banque reliée. Vérifie à quel compte correspond chacun, puis synchronise.";
  } catch (e) { bankMsg = "!" + (BANK_ERR[e.code] || BANK_ERR.http); }
  return true;
}

/* ---------- démarrage ---------- */
// correctif ponctuel (05/12/2026) : la 1re synchro bancaire a rangé des opérations du compte joint dans le compte perso
function fixBank1205() {
  if (S.settings().fixBank1205) return;
  const DUP = new Set(["mxai1loqchqldr", "mxai1loqmxwrs4", "mxai1loq3mk4lu", "mxai1loqx7d6ng", "mxai1loqv92vqp", "mxai1loq6x63ue", "mxai1loqy022n8", "mxai1loqmvsu0v", "mxai1loqnueraf", "mxai1loqa2kroh", "mxai1loq051uym", "mxai1loqa017lx", "mxai1loqnspsmb", "mxai1loq2q8ifz", "mxai1loqitensp", "mxai1loq8kjq1t", "mxai1loqnlvnoe", "mxai1loqct4xew", "mxai1loq28m7a0", "mxai1loqx5xl2h", "mxai1loq1fzsnw", "mxai1loqxq4lr6", "mxai1loqpi1eov", "mxai1loqxmqvrh", "mxai1loq4gedbl", "mxai1loqaaw97o", "mxai1loqcjiipv", "mxai1loq4qfnm8", "mxai1loqfa6whw", "mxai1loqyv80cm", "mxai1loq5fys9l", "mxai1loqz1ylci", "mxai1loqqm06j0"]), MOVE = new Set(["mxai1i2eyb60pv", "mxai1i2eh51s7u", "mxai1loq38dgmh"]);
  const txs = S.list("txs");
  const del = txs.filter(t => DUP.has(t.id) && t.accountId === "acc-perso");
  const mov = txs.filter(t => MOVE.has(t.id) && t.accountId === "acc-perso");
  if (del.length) S.remove("txs", del);
  if (mov.length) S.save("txs", mov.map(t => ({ ...t, accountId: "acc-joint", key: t.key.replace(/^acc-perso\|/, "acc-joint|") })));
  if (del.length || mov.length) S.saveSettings({ fixBank1205: true });
}

// nom des paiements par carte arrivés par la synchro bancaire avant le correctif du 08/12/2026
function fixCardLabels() {
  const upd = S.list("txs").map(B.repairCardLabel).filter(Boolean);
  if (upd.length) S.save("txs", upd);
}

function fixCats() {
  const upd = L.fixCats(S.list("txs"), S.list("accounts"));
  if (upd.length) S.save("txs", upd);
}
async function boot() {
  if (needLock()) lockNow();
  if (S.isConnected()) await S.sync();
  if (S.isEmpty()) S.seed("accounts", L.defaultAccounts());
  fixCats();
  fixBank1205();
  fixCardLabels();
  const fromBank = await bankReturn();
  const h = fromBank ? "comptes" : location.hash.slice(1);
  if (["ops", "frais", "comptes", "import"].includes(h)) show(h); else render();
  // synchro automatique à l'ouverture, au plus toutes les 4 heures
  const lb = bankCfg().lastSync;
  // (pas juste après avoir relié la banque : il faut d'abord vérifier les comptes)
  if (!fromBank && lb && Date.now() - Date.parse(lb) > 4 * 3600e3) bankSync(false);
}
boot();

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js").then(reg => {
    const onWaiting = w => { if (!w) return; $("updateBar").hidden = false; $("btnReload").onclick = () => w.postMessage("skipWaiting"); };
    if (reg.waiting && navigator.serviceWorker.controller) onWaiting(reg.waiting);
    reg.addEventListener("updatefound", () => {
      const w = reg.installing;
      w?.addEventListener("statechange", () => { if (w.state === "installed" && navigator.serviceWorker.controller) onWaiting(w); });
    });
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") reg.update().catch(() => {}); });
  }).catch(() => {});
  let reloading = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => { if (!reloading) { reloading = true; location.reload(); } });
}
