// Faux Supabase pour les tests : remplace supabase-js dans le navigateur de test.
// Les données vivent dans localStorage ("fakedb"), partagées entre les onglets du même test,
// et le temps réel passe par BroadcastChannel : deux onglets = deux téléphones.
let U = JSON.parse(localStorage.getItem("fake-user") || "null");
let authCb = null;
const blank = { convoys: [], convoy_members: [], profiles: [{ id: "u1", pseudo: "nico02" }, { id: "u2", pseudo: "max" }] };
const db = () => JSON.parse(localStorage.getItem("fakedb") || JSON.stringify(blank));
const save = (d) => localStorage.setItem("fakedb", JSON.stringify(d));
const ping = (name, data) => new BroadcastChannel(name).postMessage(data ?? 1);
const err = (message) => ({ data: null, error: { message } });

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
const code = () => Array.from({ length: 6 }, () => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[Math.floor(Math.random() * 32)]).join("");

const rpc = {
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

export function createClient() {
  return {
    auth: {
      getSession: async () => ({ data: { session: U ? { user: U, access_token: "test" } : null } }),
      onAuthStateChange(cb) { authCb = cb; },
      signOut: async () => { U = null; authCb && authCb("SIGNED_OUT", null); },
      signInAnonymously: async () => {
        U = { id: "g" + Date.now(), is_anonymous: true };
        localStorage.setItem("fake-user", JSON.stringify(U));
        setTimeout(() => authCb && authCb("SIGNED_IN", { user: U }), 10);
        return { data: { user: U }, error: null };
      },
    },
    realtime: { setAuth: async () => {} },
    from: (t) => new Query(t),
    rpc: async (n, a) => (rpc[n] ? rpc[n](a || {}) : { data: null, error: null }),
    channel(name) {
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
    },
    removeChannel(c) { c.bc?.close(); c.b2?.close(); c.b3?.close(); },
  };
}
