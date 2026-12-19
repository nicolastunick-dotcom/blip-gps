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
    if (U.is_anonymous) return err("Crée un compte (gratuit) pour lancer ton propre convoi");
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
