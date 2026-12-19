// Blip — panneau admin.
// La sécurité est côté serveur : chaque fonction admin_* vérifie dans Supabase que le compte est admin
// ET connecté avec le code à 6 chiffres (aal2). Cette page n'est qu'un écran : sans ça, elle ne reçoit rien.
import { createClient } from "./vendor/supabase-js-2.120.0.mjs";

if (window.top !== window.self) { document.documentElement.innerHTML = ""; window.top.location = window.self.location.href; }

const sb = createClient("https://afhdqtedjdghizlhsiqi.supabase.co", "sb_publishable_2vUVs48hitSvKTjEs5eMVw_dSw9ni1N", { auth: { persistSession: true, autoRefreshToken: true } });
const $ = (id) => document.getElementById(id);
const el = (t, c, txt) => { const e = document.createElement(t); if (c) e.className = c; if (txt != null) e.textContent = txt; return e; };
const show = (id) => ["gLoad", "gLogin", "gCode", "gEnroll", "gDenied"].forEach((x) => $(x).classList.toggle("hide", x !== id));
let toastT;
const toast = (m) => { const t = $("toast"); t.textContent = m; t.classList.remove("hide"); clearTimeout(toastT); toastT = setTimeout(() => t.classList.add("hide"), 3200); };
const frErr = (e) => {
  const m = (e && (e.message || e.error_description)) || String(e || "");
  if (/invalid login/i.test(m)) return "E-mail ou mot de passe incorrect";
  if (/invalid.*code|totp|verification/i.test(m)) return "Code incorrect, réessaie avec le code affiché maintenant";
  if (/double verification/i.test(m)) return "Session expirée : recharge la page et retape ton code";
  if (/acces refuse/i.test(m)) return "Accès refusé";
  if (/stripe/i.test(m)) return "Abonnement payé : à gérer dans Stripe, pas ici";
  if (/admin/i.test(m)) return "Impossible sur un compte admin";
  if (/fetch|network/i.test(m)) return "Pas de réseau, réessaie";
  return m.slice(0, 140) || "Erreur";
};
const fmtD = (d) => d ? new Date(d).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" }) : "—";
const ago = (d) => {
  if (!d) return "jamais";
  const s = (Date.now() - new Date(d)) / 1000;
  if (s < 0) { const m = -s / 60; return m < 60 ? "dans " + Math.round(m) + " min" : m < 1440 ? "dans " + Math.round(m / 60) + " h" : "jusqu'au " + fmtD(d); }
  if (s < 60) return "à l'instant"; if (s < 3600) return "il y a " + Math.floor(s / 60) + " min";
  if (s < 86400) return "il y a " + Math.floor(s / 3600) + " h"; if (s < 86400 * 30) return "il y a " + Math.floor(s / 86400) + " j";
  return fmtD(d);
};
const nf = (n) => (n ?? 0).toLocaleString("fr-FR");
async function call(fn, args) {
  const { data, error } = await sb.rpc(fn, args || {});
  if (error) { if (/double verification|acces refuse/i.test(error.message)) boot(); throw error; }
  return data;
}

// ---------- Entrée : connexion, puis code à 6 chiffres ----------
async function boot() {
  $("app").classList.add("hide"); $("gate").classList.remove("hide"); show("gLoad");
  const { data: { session } } = await sb.auth.getSession();
  if (!session || session.user?.is_anonymous) return show("gLogin");
  const { data: ok, error } = await sb.rpc("admin_am_i");
  if (error || ok !== true) return show("gDenied");
  const { data: aal } = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
  if (aal?.currentLevel === "aal2") return start();
  const { data: fl } = await sb.auth.mfa.listFactors();
  const f = (fl?.totp || []).find((x) => x.status === "verified");
  if (f) { factorId = f.id; show("gCode"); $("cOtp").value = ""; return setTimeout(() => $("cOtp").focus(), 50); }
  enroll(fl);
}
let factorId = null;
$("gLogin").onsubmit = async (e) => {
  e.preventDefault(); $("lErr").textContent = "";
  const { error } = await sb.auth.signInWithPassword({ email: $("lEmail").value.trim(), password: $("lPass").value });
  $("lPass").value = "";
  if (error) return ($("lErr").textContent = frErr(error));
  boot();
};
$("gCode").onsubmit = async (e) => {
  e.preventDefault(); $("cErr").textContent = "";
  const { error } = await sb.auth.mfa.challengeAndVerify({ factorId, code: $("cOtp").value.replace(/\D/g, "") });
  if (error) { $("cOtp").value = ""; return ($("cErr").textContent = frErr(error)); }
  boot();
};
// La clé reste la même tant qu'elle n'est pas validée : sur iPhone, la page se recharge souvent
// en revenant de l'app Mots de passe, et une nouvelle clé rendrait faux le code déjà enregistré.
const PEND = "blip-admin-enroll";
async function enroll(fl, fresh) {
  let p = null; try { p = JSON.parse(localStorage.getItem(PEND) || "null"); } catch (e) {}
  const unv = (fl?.all || []).filter((f) => f.status !== "verified");
  if (!fresh && p && unv.some((f) => f.id === p.id)) {
    for (const f of unv) if (f.id !== p.id) await sb.auth.mfa.unenroll({ factorId: f.id });
    return showEnroll(p);
  }
  for (const f of unv) await sb.auth.mfa.unenroll({ factorId: f.id });
  localStorage.removeItem(PEND);
  const { data, error } = await sb.auth.mfa.enroll({ factorType: "totp", friendlyName: "Blip admin " + new Date().toISOString().slice(0, 16), issuer: "Blip" });
  if (error) { show("gEnroll"); return ($("eErr").textContent = frErr(error)); }
  p = { id: data.id, qr: data.totp.qr_code, secret: data.totp.secret, uri: data.totp.uri };
  localStorage.setItem(PEND, JSON.stringify(p));
  showEnroll(p);
}
function showEnroll(p) {
  factorId = p.id; $("eQr").src = p.qr; $("eSec").textContent = p.secret; $("eLink").href = p.uri; $("eOtp").value = "";
  show("gEnroll");
}
$("eNew").onclick = async () => { if (!confirm("Créer une nouvelle clé ? Supprime l'ancienne entrée « Blip » de ton app de codes ensuite.")) return; const { data: fl } = await sb.auth.mfa.listFactors(); enroll(fl, true); };
$("gEnroll").onsubmit = async (e) => {
  e.preventDefault(); $("eErr").textContent = "";
  const { error } = await sb.auth.mfa.challengeAndVerify({ factorId, code: $("eOtp").value.replace(/\D/g, "") });
  if (error) { $("eOtp").value = ""; return ($("eErr").textContent = frErr(error)); }
  localStorage.removeItem(PEND); toast("Admin protégé ✔"); boot();
};

// ---------- Navigation ----------
const VIEWS = { home: ["Bonjour", "Tout Blip en un coup d'œil"], users: ["Membres", ""], convoys: ["Convois", ""], reports: ["Signalements", ""], log: ["Journal", "Chaque action admin, qui et quand"] };
let view = "home";
document.querySelectorAll("#nav button").forEach((b) => (b.onclick = () => go(b.dataset.v)));
function go(v) {
  view = v;
  document.querySelectorAll("#nav button").forEach((b) => b.classList.toggle("on", b.dataset.v === v));
  for (const k of Object.keys(VIEWS)) $("v" + k[0].toUpperCase() + k.slice(1)).classList.toggle("hide", k !== v);
  $("vTitle").textContent = VIEWS[v][0]; $("vSub").textContent = VIEWS[v][1];
  scrollTo(0, 0); load();
}
$("bRefresh").onclick = () => load();
async function load() {
  const b = $("bRefresh"); b.classList.add("spin");
  try { await { home: loadHome, users: loadUsers, convoys: loadConvoys, reports: loadReports, log: loadLog }[view](); }
  catch (e) { toast(frErr(e)); }
  b.classList.remove("spin");
}
function start() { $("gate").classList.add("hide"); $("app").classList.remove("hide"); go(view); }
setInterval(() => { if (!document.hidden && !$("app").classList.contains("hide") && view === "home") load(); }, 60000);

// ---------- Accueil (chiffres clés, graphiques, carte) ----------
const KINDS = { accident: ["Accident", "💥", "#ff4d6d"], bouchon: ["Bouchon", "🚗", "#ff9d3c"], danger: ["Danger", "⚠️", "#ffc83d"], travaux: ["Travaux", "🚧", "#ffb020"], objet: ["Objet", "📦", "#c9a7ff"], fermee: ["Route fermée", "⛔", "#ff3fb4"], vehicule: ["Véhicule arrêté", "🚙", "#8b5cff"], meteo: ["Météo", "🌧️", "#22f2ff"], zone: ["Zone de contrôle", "👮", "#4da3ff"] };
let map = null;
async function loadHome() {
  const [stats, reps, cvs] = await Promise.all([call("admin_stats"), call("admin_reports"), call("admin_convoys")]);
  const home = $("vHome"); home.textContent = "";
  const hr = new Date().getHours(); $("vTitle").textContent = hr < 5 || hr >= 18 ? "Bonsoir" : "Bonjour";
  const kpiRow = el("div", "kpis");
  const kpi = (ic, lab, val, sub, g) => { const c = el("div", "kpi glass"); c.style.setProperty("--g", g); const sm = el("small"); sm.append(el("i", null, ic), lab); c.append(sm, el("b", null, nf(val))); const sp = el("span"); if (sub) sp.append(...sub); c.append(sp); kpiRow.append(c); };
  const em = (t) => el("em", null, t);
  kpi("👤", "Membres", stats.users, [stats.guests + (stats.guests > 1 ? " invités" : " invité") + " sans compte"], "#8b5cff");
  kpi("⚡", "Actifs 7 jours", stats.active7, [em("+" + stats.new7), " nouveaux cette semaine"], "#22f2ff");
  kpi("🚗", "Convois en cours", stats.convoys_live, [stats.convoy_members + " voitures · " + stats.convoys_total + " au total"], "#ff3fb4");
  kpi("⭐", "Premium", stats.premium, [stats.banned ? stats.banned + " compte(s) bloqué(s)" : "aucun compte bloqué"], "#ffc83d");
  home.append(kpiRow);
  const row = el("div", "row2"); row.style.marginTop = "12px";
  // Inscriptions sur 30 jours
  const cardSignups = el("div", "card glass"); cardSignups.append(el("h3", null, "Inscriptions"), el("div", "sub", "30 derniers jours"));
  const bars = el("div", "bars"), mx = Math.max(1, ...stats.signups.map((x) => x.n));
  stats.signups.forEach((x) => { const d = el("div", x.n ? "" : "z"); d.style.height = Math.max(2, (x.n / mx) * 100) + "%"; d.dataset.t = new Date(x.d).toLocaleDateString("fr-FR", { day: "numeric", month: "short" }) + " : " + x.n; bars.append(d); });
  const ax = el("div", "axis"); ax.append(el("span", null, fmtD(stats.signups[0]?.d).replace(/ \d{4}$/, "")), el("span", null, "aujourd'hui"));
  cardSignups.append(bars, ax);
  // Signalements par type
  const cardReports = el("div", "card glass"); cardReports.append(el("h3", null, "Signalements"), el("div", "sub", stats.reports_live + " en cours · " + stats.reports_total + " au total"));
  const ent = Object.entries(stats.report_kinds || {}).sort((a, b) => b[1] - a[1]), tot = ent.reduce((a, b) => a + b[1], 0);
  const dn = el("div", "donut"), NS = "http://www.w3.org/2000/svg", svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 42 42");
  const ring = (col, len, off) => { const c = document.createElementNS(NS, "circle"); Object.entries({ cx: 21, cy: 21, r: 15.9, fill: "none", stroke: col, "stroke-width": 5, "stroke-dasharray": len + " " + (100 - len), "stroke-dashoffset": 25 - off, "stroke-linecap": "butt" }).forEach(([k, v]) => c.setAttribute(k, v)); svg.append(c); };
  ring("rgba(255,255,255,.07)", 100, 0);
  let off = 0; ent.forEach(([k, n]) => { const l = (n / tot) * 100; ring((KINDS[k] || [, , "#888"])[2], Math.max(0, l - 0.6), off); off += l; });
  const t = document.createElementNS(NS, "text"); Object.entries({ x: 21, y: 23.5, "text-anchor": "middle", fill: "#fff", "font-size": 8, "font-family": "Space Grotesk", "font-weight": 700 }).forEach(([k, v]) => t.setAttribute(k, v)); t.textContent = tot; svg.append(t);
  const leg = el("div", "leg");
  ent.slice(0, 6).forEach(([k, n]) => { const d = el("div"), i = el("i"); i.style.background = (KINDS[k] || [, , "#888"])[2]; d.append(i, el("span", null, (KINDS[k] || [k])[0]), el("b", null, n)); leg.append(d); });
  if (!ent.length) leg.append(el("span", null, "Aucun signalement"));
  dn.append(svg, leg); cardReports.append(dn);
  row.append(cardSignups, cardReports); home.append(row);
  // Carte : signalements en cours + convois
  const cardMap = el("div", "card glass"); cardMap.style.marginTop = "12px";
  cardMap.append(el("h3", null, "Sur la carte"), el("div", "sub", "Signalements en cours (orange) et convois en cours (rose)"));
  const m = el("div"); m.id = "map"; cardMap.append(m);
  const mini = el("div", "mini");
  [["Messages", stats.messages7, "7 jours"], ["Amitiés", stats.friendships, "acceptées"], ["Trajets", stats.trips_live, "partagés"], ["Convois", stats.convoys_total, "créés"]].forEach(([a, b, c]) => { const d = el("div"); d.append(el("b", null, nf(b)), el("span", null, a + " · " + c)); mini.append(d); });
  cardMap.append(mini); home.append(cardMap);
  drawMap(reps.filter((r) => r.live), cvs.filter((c) => c.live && c.lng != null));
}
function drawMap(reps, cvs) {
  if (map) { map.remove(); map = null; }
  if (!window.maplibregl) return;
  map = new maplibregl.Map({ container: "map", style: "https://tiles.openfreemap.org/styles/dark", center: [2.5, 46.6], zoom: 4.6, attributionControl: { compact: true } });
  const pts = [];
  const pin = (lng, lat, col, label) => {
    const d = el("div"); d.style.cssText = `width:14px;height:14px;border-radius:50%;background:${col};border:2px solid #fff;box-shadow:0 0 12px ${col}`;
    new maplibregl.Marker({ element: d }).setLngLat([lng, lat]).setPopup(new maplibregl.Popup({ offset: 10, closeButton: false }).setText(label)).addTo(map);
    pts.push([lng, lat]);
  };
  reps.forEach((r) => pin(r.lng, r.lat, "#ff9d3c", (KINDS[r.kind] || [r.kind])[0] + " · " + ago(r.created_at)));
  cvs.forEach((c) => pin(c.lng, c.lat, "#ff3fb4", "Convoi " + c.name + " · " + c.members + " voiture(s)"));
  if (pts.length) { const b = pts.reduce((b, p) => b.extend(p), new maplibregl.LngLatBounds(pts[0], pts[0])); map.fitBounds(b, { padding: 50, maxZoom: 12, duration: 0 }); }
}

// ---------- Membres ----------
let users = [], uFilter = "all", uT;
const UF = [["all", "Tous"], ["members", "Avec compte"], ["guests", "Invités"], ["premium", "Premium"], ["banned", "Bloqués"]];
UF.forEach(([k, l]) => { const b = el("button", k === "all" ? "on" : "", l); b.onclick = () => { uFilter = k; [...$("uF").children].forEach((x) => x.classList.toggle("on", x === b)); renderUsers(); }; $("uF").append(b); });
$("uQ").oninput = () => { clearTimeout(uT); uT = setTimeout(loadUsers, 300); };
async function loadUsers() { users = await call("admin_users", { p_search: $("uQ").value.trim(), p_limit: 300 }); renderUsers(); }
const isPrem = (u) => u.premium_until && new Date(u.premium_until) > Date.now();
const isBan = (u) => u.banned_until && new Date(u.banned_until) > Date.now();
function renderUsers() {
  const L = $("uList"); L.textContent = "";
  const list = users.filter((u) => uFilter === "all" || (uFilter === "members" && !u.guest) || (uFilter === "guests" && u.guest) || (uFilter === "premium" && isPrem(u)) || (uFilter === "banned" && isBan(u)));
  $("vSub").textContent = list.length + " membre" + (list.length > 1 ? "s" : "");
  if (!list.length) return L.append(el("div", "empty", "Personne ici"));
  list.forEach((u) => {
    const r = el("button", "it"), nm = u.pseudo || (u.guest ? "Invité" : "Sans pseudo");
    const av = el("div", "av" + (u.guest ? " g" : ""), nm[0].toUpperCase());
    const mn = el("div", "mn"), b = el("b", null, nm);
    if (u.admin) b.append(el("span", "tag ad", "ADMIN")); if (isPrem(u)) b.append(el("span", "tag pm", "PREMIUM"));
    if (isBan(u)) b.append(el("span", "tag bn", "BLOQUÉ")); if (u.guest) b.append(el("span", "tag gs", "INVITÉ"));
    mn.append(b, el("span", null, u.email || "Sans e-mail"));
    const rt = el("div", "rt"); rt.append(el("div", null, "vu " + ago(u.last_sign_in_at)), el("div", null, u.friends + " ami" + (u.friends > 1 ? "s" : "")));
    r.append(av, mn, rt); r.onclick = () => userSheet(u); L.append(r);
  });
}
function sheet(build) { const B = $("sheetBox"); B.textContent = ""; const x = el("button", "x", "✕"); x.setAttribute("aria-label", "Fermer"); x.onclick = closeSheet; B.append(x); build(B); $("sheet").classList.remove("hide"); }
function closeSheet() { $("sheet").classList.add("hide"); }
$("sheet").onclick = (e) => { if (e.target === $("sheet")) closeSheet(); };
async function act(fn, args, msg, after) { try { await call(fn, args); toast(msg); closeSheet(); await (after || load)(); } catch (e) { toast(frErr(e)); } }
function userSheet(u) {
  sheet((B) => {
    const nm = u.pseudo || (u.guest ? "Invité" : "Sans pseudo");
    const top = el("div", "top"), av = el("div", "av" + (u.guest ? " g" : ""), nm[0].toUpperCase()), tx = el("div");
    tx.append(el("h3", null, nm), el("span", null, u.email || "Compte invité, sans e-mail")); top.append(av, tx); B.append(top);
    const dl = el("dl");
    [["Inscrit", fmtD(u.created_at)], ["Dernière connexion", ago(u.last_sign_in_at)], ["Amis", u.friends], ["Signalements", u.nb_reports], ["Points", u.points],
      ["Premium", isPrem(u) ? (u.premium_source === "admin" ? "admin, illimité" : "jusqu'au " + fmtD(u.premium_until) + (u.premium_source === "gift" ? " (offert)" : " (payé)")) : "non"],
      ["Statut", isBan(u) ? "bloqué " + ago(u.banned_until) : "actif"]].forEach(([a, b]) => dl.append(el("dt", null, a), el("dd", null, String(b))));
    B.append(dl);
    if (u.admin) return B.append(el("p", "sub", "C'est un compte admin : rien à modifier ici."));
    const g1 = el("div", "grp"); g1.append(el("small", null, "Premium offert")); const b1 = el("div", "btns");
    const paid = u.premium_source && !["admin", "gift"].includes(u.premium_source);
    if (paid) g1.append(el("p", "sub", "Abonnement payé : il se gère dans Stripe."));
    else {
      [["+ 1 mois", 30], ["+ 1 an", 365]].forEach(([l, d]) => { const b = el("button", "btn okb", l); b.onclick = () => act("admin_set_premium", { p_user: u.id, p_days: d }, "Premium offert à " + nm, loadUsers); b1.append(b); });
      if (isPrem(u)) { const b = el("button", "btn", "Retirer le Premium"); b.style.gridColumn = "1 / -1"; b.onclick = () => confirm("Retirer le Premium de " + nm + " ?") && act("admin_set_premium", { p_user: u.id, p_days: null }, "Premium retiré", loadUsers); b1.append(b); }
      g1.append(b1);
    }
    const g2 = el("div", "grp"); g2.append(el("small", null, "Sécurité")); const b2 = el("div", "btns");
    if (isBan(u)) { const b = el("button", "btn okb", "Débloquer le compte"); b.style.gridColumn = "1 / -1"; b.onclick = () => act("admin_ban", { p_user: u.id, p_hours: null }, nm + " est débloqué", loadUsers); b2.append(b); }
    else [["Bloquer 24 h", 24], ["Bloquer 7 jours", 168], ["Bloquer pour toujours", 876000]].forEach(([l, h], i) => {
      const b = el("button", "btn dng", l); if (i === 2) b.style.gridColumn = "1 / -1";
      b.onclick = () => { const why = prompt("Bloquer " + nm + " (" + l.replace("Bloquer ", "") + ").\nRaison (gardée dans le journal) :", ""); if (why !== null) act("admin_ban", { p_user: u.id, p_hours: h, p_reason: why }, nm + " est bloqué", loadUsers); };
      b2.append(b);
    });
    g2.append(b2, el("p", "sub", "Bloquer coupe sa connexion (moins d'1 h), arrête ses convois et l'empêche de se reconnecter."));
    B.append(g1, g2);
  });
}

// ---------- Convois ----------
async function loadConvoys() {
  const cv = await call("admin_convoys"), L = $("cList"); L.textContent = "";
  const live = cv.filter((c) => c.live).length; $("vSub").textContent = live + " en cours · " + cv.length + " récents";
  if (!cv.length) return L.append(el("div", "empty", "Aucun convoi pour l'instant"));
  cv.forEach((c) => {
    const r = el("div", "it"), mn = el("div", "mn"), b = el("b", null, c.name);
    if (c.live) b.append(el("span", "tag lv", "EN COURS")); if (c.is_public) b.append(el("span", "tag ad", "PUBLIC"));
    mn.append(b, el("span", null, "Chef : " + (c.leader || "?") + " · " + c.members + "/" + c.max_members + " voitures" + (c.dest_name ? " · → " + c.dest_name : "")));
    const rt = el("div", "rt"); rt.append(el("div", null, ago(c.created_at)), el("div", null, c.code));
    r.append(el("div", "av k", "🚗"), mn, rt);
    if (c.live) { const e = el("button", "btn dng", "Arrêter"); e.style.cssText = "height:36px;font-size:12.5px;padding:0 12px;flex:none"; e.onclick = () => confirm("Arrêter le convoi « " + c.name + " » pour tout le monde ?") && act("admin_end_convoy", { p_id: c.id }, "Convoi arrêté"); r.append(e); }
    L.append(r);
  });
}

// ---------- Signalements ----------
async function loadReports() {
  const rs = await call("admin_reports"), L = $("rList"); L.textContent = "";
  $("vSub").textContent = rs.filter((r) => r.live).length + " en cours · " + rs.length + " récents";
  if (!rs.length) return L.append(el("div", "empty", "Aucun signalement"));
  rs.forEach((x) => {
    const k = KINDS[x.kind] || [x.kind, "📍"], r = el("div", "it"), mn = el("div", "mn"), b = el("b", null, k[0]);
    if (x.live) b.append(el("span", "tag lv", "EN COURS"));
    mn.append(b, el("span", null, "par " + (x.author || "inconnu") + " · 👍 " + x.ups + " · 👎 " + x.downs + " · " + x.lat.toFixed(4) + ", " + x.lng.toFixed(4)));
    const rt = el("div", "rt", ago(x.created_at));
    const d = el("button", "btn dng", "Supprimer"); d.style.cssText = "height:36px;font-size:12.5px;padding:0 12px;flex:none";
    d.onclick = () => confirm("Supprimer ce signalement ?") && act("admin_delete_report", { p_id: x.id }, "Signalement supprimé");
    r.append(el("div", "av k", k[1]), mn, rt, d); L.append(r);
  });
}

// ---------- Journal ----------
const ACT = { premium_on: "a offert le Premium à", premium_off: "a retiré le Premium de", ban: "a bloqué", unban: "a débloqué", delete_report: "a supprimé un signalement", end_convoy: "a arrêté un convoi" };
async function loadLog() {
  const lg = await call("admin_log", { p_limit: 200 }), L = $("gList"); L.textContent = "";
  if (!lg.length) return L.append(el("div", "empty", "Aucune action pour l'instant"));
  lg.forEach((x) => {
    const r = el("div", "it"), mn = el("div", "mn");
    let det = ""; if (x.detail?.days) det = " · " + x.detail.days + " j"; if (x.detail?.hours) det = " · " + (x.detail.hours >= 876000 ? "pour toujours" : x.detail.hours + " h"); if (x.detail?.reason) det += " · « " + x.detail.reason + " »";
    mn.append(el("b", null, (x.admin || "admin") + " " + (ACT[x.action] || x.action) + (x.target_pseudo ? " " + x.target_pseudo : "")), el("span", null, new Date(x.at).toLocaleString("fr-FR") + det));
    r.append(el("div", "av k", "🛡️"), mn); L.append(r);
  });
}

sb.auth.onAuthStateChange((ev) => { if (ev === "SIGNED_OUT") boot(); });
boot();
