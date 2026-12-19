// Faux Supabase pour les tests : remplace supabase-js dans le navigateur de test.
// Les données vivent dans localStorage ("fakedb"), partagées entre les onglets du même test,
// et le temps réel passe par BroadcastChannel : deux onglets = deux téléphones.
// Plan du fichier : 1 données · 2 requêtes · 3 rpc normales · 4 rpc admin · 5 auth/mfa · 6 temps réel.

// ================= 1. Données : utilisateur courant, base locale, journal et comptes de test =================
let U = JSON.parse(localStorage.getItem("fake-user") || "null");
let authCb = null;
const blank = { convoys: [], convoy_members: [], profiles: [{ id: "u1", pseudo: "nico02" }, { id: "u2", pseudo: "max" }] };
const db = () => JSON.parse(localStorage.getItem("fakedb") || JSON.stringify(blank));
const save = (d) => localStorage.setItem("fakedb", JSON.stringify(d));
const ping = (name, data) => new BroadcastChannel(name).postMessage(data ?? 1);
const err = (message) => ({ data: null, error: { message } });

// Admin : "fake-admin" = ce compte est admin ; "fake-aal" = aal2 une fois le code à 6 chiffres validé
const isAdm = () => U && localStorage.getItem("fake-admin") === U.id;
const LOG = () => JSON.parse(localStorage.getItem("fake-log") || "[]");
const guard = (f) => (a) => !isAdm() ? err("acces refuse") : localStorage.getItem("fake-aal") !== "aal2" ? err("double verification requise") : f(a);
const FUSERS = () => JSON.parse(localStorage.getItem("fake-users") || JSON.stringify([
  { id: "u1", pseudo: "nico02", email: "nico@test", created_at: new Date(Date.now() - 864e5 * 3).toISOString(), last_sign_in_at: new Date().toISOString(), guest: false, admin: true, premium_until: "2099-12-31T23:59:59Z", premium_source: "admin", points: 40, nb_reports: 3, friends: 1 },
  { id: "u2", pseudo: "max", email: "max@test", created_at: new Date(Date.now() - 864e5).toISOString(), last_sign_in_at: new Date(Date.now() - 36e5).toISOString(), guest: false, admin: false, points: 0, nb_reports: 0, friends: 1 },
  { id: "g1", pseudo: "Invite42", email: null, created_at: new Date().toISOString(), guest: true, admin: false, points: 0, nb_reports: 0, friends: 0 }]));
const saveU = (u) => localStorage.setItem("fake-users", JSON.stringify(u));
const note = (action, target, detail) => localStorage.setItem("fake-log", JSON.stringify([{ at: new Date().toISOString(), action, target, detail, admin: "nico02", target_pseudo: (FUSERS().find((x) => x.id === target) || {}).pseudo }, ...LOG()]));

// ================= 2. Requêtes : supabase.from(...) sur la base locale =================
class Query {
  constructor(t) { this.t = t; this.f = []; this.one = false; this.row = null; }
  select() { return this; } order() { return this; } limit() { return this; } neq() { return this; }
  ilike() { return this; } gte() { return this; } lte() { return this; }
  update(o) { this.upd = o; return this; } delete() { return this; } upsert() { return this; }
  eq(k, v) { this.f.push((r) => r[k] === v); return this; }
  in(k, v) { this.f.push((r) => v.includes(r[k])); return this; }
  maybeSingle() { this.one = true; return this; } single() { this.one = true; return this; }
  insert(o) { if (this.t === "profiles") { const d = db(); d.profiles.push(o); save(d); this.row = o; } return this; }
  then(res) {
    if (this.row) return res({ data: this.row, error: null });
    const d = db();
    let rows = (d[this.t] || []).filter((r) => this.f.every((f) => f(r)));
    // mêmes droits colonne que la vraie base (grant update (pseudo, avatar))
    const COLS = { profiles: ["pseudo", "avatar"] };
    if (this.upd && COLS[this.t] && Object.keys(this.upd).some((k) => !COLS[this.t].includes(k))) return res({ data: null, error: { code: "42501", message: "permission denied for table " + this.t } });
    if (this.upd) { rows.forEach((r) => Object.assign(r, this.upd)); save(d); }
    if (this.t === "convoys" || this.t === "convoy_members") { // même règle que la RLS : membres seulement
      const mine = U ? d.convoy_members.filter((m) => m.user_id === U.id).map((m) => m.convoy_id) : [];
      rows = rows.filter((r) => mine.includes(r.convoy_id || r.id));
    }
    res({ data: this.one ? rows[0] || null : rows, error: null });
  }
}

// ================= 3. Fonctions rpc normales (convoi, amis, abonnement) =================
const code = () => Array.from({ length: 6 }, () => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[Math.floor(Math.random() * 32)]).join("");
const rpcApp = {
  my_plan: () => ({ data: { premium: false, until: null }, error: null }),
  create_convoy(a) {
    const d = db();
    const c = { id: "c" + Date.now(), code: code(), leader: U.id, name: a.p_name, dest_name: a.p_dest_name, dest_lng: a.p_dest_lng, dest_lat: a.p_dest_lat, max_members: 3, active: true, expires_at: new Date(Date.now() + 4e7).toISOString() };
    d.convoys.push(c);
    d.convoy_members = d.convoy_members.filter((m) => m.user_id !== U.id);
    d.convoy_members.push({ convoy_id: c.id, user_id: U.id });
    save(d); ping("dbchg");
    return { data: { id: c.id, code: c.code, max: 3 }, error: null };
  },
  join_convoy(a) {
    const d = db(), c = d.convoys.find((c) => c.code === a.p_code && c.active);
    if (!c) return err("Code inconnu ou convoi terminé");
    if (d.convoy_members.filter((m) => m.convoy_id === c.id).length >= c.max_members) return err("Convoi complet");
    d.convoy_members = d.convoy_members.filter((m) => m.user_id !== U.id);
    d.convoy_members.push({ convoy_id: c.id, user_id: U.id });
    save(d); ping("dbchg");
    return { data: { id: c.id }, error: null };
  },
  set_convoy_point(a) {
    const d = db(), c = d.convoys.find((c) => c.leader === U.id && c.active);
    if (!c) return err("Seul le chef du convoi peut faire ça");
    if (a.p_kind === "meet") Object.assign(c, { meet_lng: a.p_lng, meet_lat: a.p_lat, meet_name: a.p_name });
    else Object.assign(c, { dest_lng: a.p_lng, dest_lat: a.p_lat, dest_name: a.p_name });
    save(d); ping("cvupd", c);
    return { data: null, error: null };
  },
  set_convoy_public(a) {
    const d = db(), c = d.convoys.find((c) => c.leader === U.id && c.active);
    if (c) { c.is_public = !!a.p_on; save(d); }
    return { data: null, error: null };
  },
  convoy_beacon(a) {
    const d = db(), c = d.convoys.find((c) => c.leader === U.id && c.active && c.is_public);
    if (c) { c.pub_lng = Math.round(a.p_lng / 0.005) * 0.005; c.pub_lat = Math.round(a.p_lat / 0.005) * 0.005; save(d); }
    return { data: null, error: null };
  },
  nearby_convoys() {
    const d = db(), rq = d.convoy_requests || [];
    const out = d.convoys.filter((c) => c.is_public && c.active && c.pub_lng != null && !d.convoy_members.some((m) => m.convoy_id === c.id && m.user_id === U.id))
      .map((c) => ({ id: c.id, name: c.name, lng: c.pub_lng, lat: c.pub_lat, max_members: c.max_members, dist_km: 0.4,
        my_request: (rq.find((q) => q.convoy_id === c.id && q.user_id === U.id) || {}).status || null,
        members: d.convoy_members.filter((m) => m.convoy_id === c.id).map((m) => ({ id: m.user_id, pseudo: (d.profiles.find((p) => p.id === m.user_id) || {}).pseudo || "Pilote", avatar: (d.profiles.find((p) => p.id === m.user_id) || {}).avatar || null, lead: m.user_id === c.leader })) }));
    return { data: out, error: null };
  },
  request_join_convoy(a) {
    const d = db(); d.convoy_requests = d.convoy_requests || [];
    let q = d.convoy_requests.find((q) => q.convoy_id === a.p_convoy && q.user_id === U.id);
    if (!q) { q = { id: "q" + Date.now(), convoy_id: a.p_convoy, user_id: U.id, status: "pending" }; d.convoy_requests.push(q); }
    save(d); return { data: q.status, error: null };
  },
  my_convoy_requests() {
    const d = db(), c = d.convoys.find((c) => c.leader === U.id && c.active);
    const L = c ? (d.convoy_requests || []).filter((q) => q.convoy_id === c.id && q.status === "pending").map((q) => ({ id: q.id, user_id: q.user_id, pseudo: (d.profiles.find((p) => p.id === q.user_id) || {}).pseudo || "Pilote", avatar: null })) : [];
    return { data: L, error: null };
  },
  answer_join_request(a) {
    const d = db(), q = (d.convoy_requests || []).find((q) => q.id === a.p_req);
    if (!q) return err("Demande introuvable");
    q.status = a.p_ok ? "accepted" : "refused";
    if (a.p_ok) { d.convoy_members = d.convoy_members.filter((m) => m.user_id !== q.user_id); d.convoy_members.push({ convoy_id: q.convoy_id, user_id: q.user_id }); }
    save(d); ping("dbchg"); return { data: q.status, error: null };
  },
  my_friend_code(a) {
    const d = db(); d.friend_codes = d.friend_codes || {};
    if (!d.friend_codes[U.id] || a.p_new) d.friend_codes[U.id] = "AMI" + Math.random().toString(36).slice(2, 7).toUpperCase().replace(/[01IO]/g, "Z");
    save(d); return { data: d.friend_codes[U.id], error: null };
  },
  add_friend_by_code(a) {
    const d = db(), codes = d.friend_codes || {}, o = Object.keys(codes).find((k) => codes[k] === a.p_code);
    if (!U || U.is_anonymous) return { data: { status: "account" }, error: null };
    if (!d.profiles.some((p) => p.id === U.id)) return { data: { status: "pseudo" }, error: null };
    if (!o) return { data: { status: "invalid" }, error: null };
    const ps = d.profiles.find((p) => p.id === o)?.pseudo;
    if (o === U.id) return { data: { status: "self", pseudo: ps }, error: null };
    d.friendships = d.friendships || [];
    const f = d.friendships.find((f) => (f.requester === U.id && f.addressee === o) || (f.requester === o && f.addressee === U.id));
    if (f && f.status === "accepted") return { data: { status: "already", pseudo: ps }, error: null };
    if (f) f.status = "accepted"; else d.friendships.push({ id: "f" + Date.now(), requester: o, addressee: U.id, status: "accepted" });
    save(d); return { data: { status: "added", pseudo: ps, id: o }, error: null };
  },
  my_join_status(a) {
    const q = (db().convoy_requests || []).find((q) => q.convoy_id === a.p_convoy && q.user_id === U.id);
    return { data: q ? q.status : null, error: null };
  },
  leave_convoy() {
    const d = db();
    d.convoys.forEach((c) => { if (c.leader === U.id) c.active = false; });
    d.convoy_members = d.convoy_members.filter((m) => m.user_id !== U.id);
    save(d); ping("dbchg");
    return { data: null, error: null };
  },
};

// ================= 4. Fonctions rpc admin (refusent tout sauf admin + code 6 chiffres) =================
const rpcAdmin = {
  admin_am_i: () => ({ data: !!isAdm(), error: null }),
  admin_stats: guard(() => ({ data: { users: 2, guests: 1, new7: 3, active7: 2, premium: 1, banned: FUSERS().filter((u) => u.banned_until).length, convoys_live: 1, convoys_total: 9, convoy_members: 2, reports_live: 1, reports_total: 4, messages7: 30, friendships: 1, trips_live: 0,
    signups: Array.from({ length: 30 }, (_, i) => ({ d: new Date(Date.now() - (29 - i) * 864e5).toISOString(), n: i > 26 ? 1 : 0 })), report_kinds: { bouchon: 2, accident: 1, travaux: 1 } }, error: null })),
  admin_users: guard((a) => ({ data: FUSERS().filter((u) => !a.p_search || (u.pseudo + u.email).includes(a.p_search)), error: null })),
  admin_set_premium: guard((a) => { const us = FUSERS(), u = us.find((x) => x.id === a.p_user); if (u.admin) return err("impossible sur un admin"); u.premium_until = a.p_days ? new Date(Date.now() + a.p_days * 864e5).toISOString() : null; u.premium_source = a.p_days ? "gift" : null; saveU(us); note(a.p_days ? "premium_on" : "premium_off", a.p_user, { days: a.p_days }); return { data: { ok: true }, error: null }; }),
  admin_ban: guard((a) => { const us = FUSERS(), u = us.find((x) => x.id === a.p_user); if (u.admin) return err("impossible sur un admin"); u.banned_until = a.p_hours ? new Date(Date.now() + a.p_hours * 36e5).toISOString() : null; saveU(us); note(a.p_hours ? "ban" : "unban", a.p_user, { hours: a.p_hours, reason: a.p_reason }); return { data: { ok: true }, error: null }; }),
  admin_reports: guard(() => ({ data: [{ id: "r1", kind: "bouchon", lng: 3.63, lat: 49.9, created_at: new Date().toISOString(), expires_at: new Date(Date.now() + 9e5).toISOString(), ups: 2, downs: 0, live: true, author: "max" }], error: null })),
  admin_convoys: guard(() => ({ data: [{ id: "c1", code: "ABCDEF", name: "Sortie du dimanche", dest_name: "Guise", created_at: new Date().toISOString(), live: true, is_public: false, max_members: 3, leader: "nico02", members: 2, lng: 3.63, lat: 49.9 }], error: null })),
  admin_delete_report: guard((a) => { note("delete_report", a.p_id); return { data: { ok: true }, error: null }; }),
  admin_end_convoy: guard((a) => { note("end_convoy", a.p_id); return { data: { ok: true }, error: null }; }),
  admin_log: guard(() => ({ data: LOG(), error: null })),
};
const rpc = { ...rpcApp, ...rpcAdmin };

// ================= 5. Auth et double vérification (mfa) =================
const auth = {
  getSession: async () => ({ data: { session: U ? { user: U, access_token: "test" } : null } }),
  onAuthStateChange(cb) { authCb = cb; },
  signInWithPassword: async ({ email, password }) => {
    if (password !== "bonmdp") return err("Invalid login credentials");
    U = { id: email.split("@")[0], email }; localStorage.setItem("fake-user", JSON.stringify(U)); return { data: { user: U }, error: null };
  },
  mfa: {
    getAuthenticatorAssuranceLevel: async () => ({ data: { currentLevel: localStorage.getItem("fake-aal") || "aal1" }, error: null }),
    listFactors: async () => { const f = JSON.parse(localStorage.getItem("fake-factors") || "[]"); return { data: { all: f, totp: f.filter((x) => x.status === "verified") }, error: null }; },
    unenroll: async () => { localStorage.setItem("fake-factors", "[]"); return { data: {}, error: null }; },
    enroll: async () => { localStorage.setItem("fake-factors", JSON.stringify([{ id: "f1", status: "unverified" }]));
      return { data: { id: "f1", totp: { qr_code: "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 1 1'><rect width='1' height='1'/></svg>", secret: "JBSWY3DPEHPK3PXP", uri: "otpauth://totp/Blip:test?secret=JBSWY3DPEHPK3PXP" } }, error: null }; },
    challengeAndVerify: async ({ code }) => { if (code !== "123456") return err("Invalid TOTP code entered");
      localStorage.setItem("fake-factors", JSON.stringify([{ id: "f1", status: "verified" }])); localStorage.setItem("fake-aal", "aal2"); return { data: {}, error: null }; },
  },
  signOut: async () => { U = null; authCb && authCb("SIGNED_OUT", null); },
  signInAnonymously: async () => {
    U = { id: "g" + Date.now(), is_anonymous: true };
    localStorage.setItem("fake-user", JSON.stringify(U));
    setTimeout(() => authCb && authCb("SIGNED_IN", { user: U }), 10);
    return { data: { user: U }, error: null };
  },
};

// ================= 6. Temps réel : canaux entre onglets via BroadcastChannel =================
function channel(name) {
  const ch = {
    h: [],
    on(type, f, cb) { this.h.push([type, f, cb]); return this; },
    subscribe(cb) {
      const fire = (pred, arg) => this.h.filter(pred).forEach((x) => x[2](arg));
      if (name.startsWith("convoy:")) {
        this.bc = new BroadcastChannel(name);
        this.bc.onmessage = (e) => fire((x) => x[0] === "broadcast" && x[1].event === e.data.event, { payload: e.data.payload });
      }
      if (name.startsWith("cvdb-")) {
        this.b2 = new BroadcastChannel("cvupd");
        this.b2.onmessage = (e) => fire((x) => x[1].table === "convoys", { new: e.data });
        this.b3 = new BroadcastChannel("dbchg");
        this.b3.onmessage = () => fire((x) => x[1].table === "convoy_members", {});
      }
      cb && setTimeout(() => cb("SUBSCRIBED"), 50);
      return this;
    },
    send(m) { this.bc && this.bc.postMessage(m); },
  };
  return ch;
}

// ================= Client : ce que l'app reçoit à la place de supabase-js =================
export function createClient() {
  return {
    auth,
    realtime: { setAuth: async () => {} },
    from: (t) => new Query(t),
    rpc: async (n, a) => (rpc[n] ? rpc[n](a || {}) : { data: null, error: null }),
    channel,
    removeChannel(c) { c.bc?.close(); c.b2?.close(); c.b3?.close(); },
  };
}
