// Tests de Blip : à lancer avant chaque mise en ligne.
//   npm install          (une seule fois, installe Playwright)
//   npx playwright install chromium   (une seule fois)
//   npm test
// Le script sert l'app en local, simule le GPS, le serveur d'itinéraire, la recherche et Supabase,
// puis rejoue les parcours importants. Il s'arrête avec une erreur si quelque chose casse.
const { chromium } = require("playwright");
const http = require("http");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const PORT = +process.env.PORT || 8799;
const BASE = `http://localhost:${PORT}/`;
const FAKE_SB = fs.readFileSync(path.join(__dirname, "fake-supabase.mjs"), "utf8");
const OSRM = fs.readFileSync(path.join(__dirname, "fixtures/osrm-guise.json"), "utf8");
const START = { latitude: 49.8986, longitude: 3.6296 }; // Guise
// Ce que renvoient les moteurs quand la voix entend « maquigny » : un faux ami loin, et le vrai village (Macquigny, à 8 km de Guise).
const PHOTON_FAR = JSON.stringify({ features: [{ geometry: { coordinates: [5.15, 46.27] }, properties: { name: "Le Quiny", city: "Saint-Jean-sur-Reyssouze", postcode: "01560", country: "France" } }] });
const GEOPF = JSON.stringify({ features: [{ geometry: { coordinates: [3.5486, 49.8892] }, properties: { name: "Macquigny", postcode: "02120", city: "Macquigny", label: "Macquigny" } }] });
// Destinations lointaines : la carte connaît « de Wallen » (le quartier rouge) et la ville d'Amsterdam,
// mais aucun lieu ne s'appelle « quartier rouge ». Près de Guise, une « Rue Rouge » sert de faux ami.
const photonAms = (q) => JSON.stringify({ features: [
  ...(/red light|wallen/.test(q) ? [{ geometry: { coordinates: [4.8986, 52.3731] }, properties: { name: "de Wallen", city: "Amsterdam", country: "Pays-Bas", osm_value: "neighbourhood" } }] : []),
  ...(q === "amsterdam" ? [{ geometry: { coordinates: [3.55, 49.55] }, properties: { name: "Amsterdam", city: "Laon", postcode: "02000", country: "France", osm_value: "hamlet" } },
    { geometry: { coordinates: [4.8936, 52.3729] }, properties: { name: "Amsterdam", country: "Pays-Bas", osm_value: "city" } }] : []),
  ...(/quartier|rouge/.test(q) ? [{ geometry: { coordinates: [3.64, 49.90] }, properties: { name: "Rue Rouge", city: "Guise", postcode: "02120", country: "France" } }] : []),
] });
const PHOTON = JSON.stringify({ features: [{ geometry: { coordinates: [3.645, 49.906] }, properties: { name: "Mairie de Guise", city: "Guise", postcode: "02120", country: "France" } }] });
// Overpass : le Café de Paris (par son nom), et un autre café plus près (catégorie « café »)
const OVP_PARK = JSON.stringify({ elements: [{ type: "node", lat: 49.9002, lon: 3.6280, tags: { amenity: "parking", fee: "no", capacity: "40", name: "Parking de la Place" } }, { type: "node", lat: 49.8970, lon: 3.6330, tags: { amenity: "parking", fee: "yes", name: "Parking du Château" } }] });
const OVP_NAMED = JSON.stringify({ elements: [{ type: "node", lat: 49.9010, lon: 3.6335, tags: { name: "Café de Paris", amenity: "bar" } }, { type: "node", lat: 49.90, lon: 3.70, tags: { name: "Rue de Paris" } }] });
const OVP_CAFE = JSON.stringify({ elements: [{ type: "node", lat: 49.8990, lon: 3.6300, tags: { name: "Le Balto", amenity: "cafe" } }] });
// « Carrefour » : une rue (à ignorer), le Carrefour Market, et sa station essence
const OVP_CARREFOUR_FUEL = JSON.stringify({ elements: [{ type: "node", lat: 49.9070, lon: 3.6420, tags: { amenity: "fuel", brand: "Carrefour", name: "Station Carrefour" } }] });
const OVP_CARREFOUR = JSON.stringify({ elements: [{ type: "way", center: { lat: 49.8990, lon: 3.6310 }, tags: { highway: "residential", name: "Rue du Carrefour" } }, { type: "node", lat: 49.9065, lon: 3.6410, tags: { shop: "supermarket", brand: "Carrefour Market", name: "Carrefour Market" } }, JSON.parse(OVP_CARREFOUR_FUEL).elements[0]] });
// Lieux-dits autour de Guise (pour la voix qui écorche les petits noms)
const OVP_PLACES = JSON.stringify({ elements: [{ type: "node", lat: 49.9205, lon: 3.6012, tags: { place: "hamlet", name: "Haudreville" } }, { type: "node", lat: 49.885, lon: 3.66, tags: { place: "locality", name: "La Bussière" } }] });
const OVP_COIFF = JSON.stringify({ elements: [{ type: "node", lat: 49.8995, lon: 3.6280, tags: { shop: "hairdresser", name: "Tchip Coiffure" } }] });
const OVP_NORAUTO = JSON.stringify({ elements: [{ type: "node", lat: 49.8800, lon: 3.6500, tags: { shop: "car_repair", brand: "Norauto", name: "Norauto" } }] });
const GL = ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"];
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".txt": "text/plain" };

// ---------- mini serveur statique ----------
const server = http.createServer((req, res) => {
  const p = path.normalize(decodeURIComponent(new URL(req.url, BASE).pathname)).replace(/^[/\\]+/, "") || "index.html";
  const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "Content-Type": TYPES[path.extname(f)] || "application/octet-stream" });
  fs.createReadStream(f).pipe(res);
});

// ---------- outils (partagés par tous les tests) ----------
const results = [];
let browser;
function check(cond, msg) { if (!cond) throw new Error(msg); }
async function test(name, fn) {
  if (process.env.ONLY && !name.includes(process.env.ONLY)) return; // ONLY="Convoi public" npm test
  const t0 = Date.now();
  try { await fn(); results.push([true, name]); console.log(`  ✔ ${name} (${((Date.now() - t0) / 1000).toFixed(1)} s)`); }
  catch (e) { results.push([false, name]); console.log(`  ✘ ${name}\n      ${e.message.split("\n").slice(0, process.env.ONLY ? 6 : 1).join("\n      ")}`); }
}
async function newCtx(opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 780 }, locale: "fr-FR", ...(opts.noGps ? {} : { geolocation: START, permissions: ["geolocation"] }) });
  return ctx;
}
async function open(ctx, opts = {}) {
  const p = await ctx.newPage();
  p.errors = [];
  p.on("pageerror", (e) => p.errors.push(e.message));
  await p.route("**/*", (r) => {
    const u = r.request().url();
    if (/supabase-js/.test(u)) return r.fulfill({ contentType: "text/javascript", headers: { "access-control-allow-origin": "*" }, body: opts.sb ? FAKE_SB.replace('let U = JSON.parse(localStorage.getItem("fake-user") || "null")', opts.sb === "guest" ? "let U = null" : 'let U = JSON.parse(localStorage.getItem("fake-user") || "null")') : "throw 0" });
    if (u.startsWith(BASE)) return r.continue();
    if (/valhalla/.test(u)) { const v = JSON.parse(OSRM); v.routes = v.routes.slice(0, 1); v.routes[0].duration *= 1.3; return opts.valDown ? r.abort() : r.fulfill({ contentType: "application/json", body: JSON.stringify(v) }); }
    if (/project-osrm/.test(u)) return opts.osrmDown ? r.abort() : r.fulfill({ contentType: "application/json", body: OSRM });
    if (/photon\.komoot/.test(u)) { const q = decodeURIComponent((u.match(/[?&]q=([^&]*)/) || [])[1] || "").toLowerCase();
      return r.fulfill({ contentType: "application/json", body: /amsterdam|wallen|quartier|red light/.test(q) ? photonAms(q) : /q=ma/.test(u) ? PHOTON_FAR : PHOTON }); }
    if (/data\.geopf\.fr/.test(u)) return r.fulfill({ contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: /q=ma/.test(u) ? GEOPF : '{"features":[]}' });
    if (opts.ovp && /overpass|osm\/tools/.test(u)) { const q = decodeURIComponent(r.request().postData() || ""); return r.fulfill({ contentType: "application/json", body: /amenity"="parking/.test(q) ? OVP_PARK : /"place"~/.test(q) ? OVP_PLACES : /hairdresser/.test(q) ? OVP_COIFF : /"name"~"n\[/.test(q) ? OVP_NORAUTO : /rr?[^"]*f[^"]*r/.test(q) && /"name"~/.test(q) ? (/fuel/.test(q) ? OVP_CARREFOUR_FUEL : OVP_CARREFOUR) : /"name"~/.test(q) ? OVP_NAMED : OVP_CAFE }); }
    if (opts.nom && /nominatim\.openstreetmap\.org\/search.*amenity=fuel/.test(u)) return r.fulfill({ contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify([
      { osm_type: "node", osm_id: 1, lat: "49.8901", lon: "3.5502", name: "Intermarché", category: "amenity", type: "fuel", extratags: { opening_hours: "24/7" } },
      { osm_type: "node", osm_id: 2, lat: "49.8950", lon: "3.5600", name: "Total", category: "amenity", type: "fuel", extratags: {} },
      { osm_type: "node", osm_id: 3, lat: "49.8800", lon: "3.5400", name: "Carrefour", category: "amenity", type: "fuel", extratags: {} }]) });
    if (opts.nom && /nominatim/.test(u)) return r.fulfill({ contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: "[]" });
    if (/openfreemap/.test(u)) return opts.noTiles ? r.abort() : r.continue();
    return r.abort(); // tout le reste (Overpass, TomTom, Nominatim…) : coupé, l'app doit tenir
  });
  await p.addInitScript(() => { // garde une référence à la carte de l'app dans window.__map
    let ml;
    Object.defineProperty(window, "maplibregl", { configurable: true, get: () => ml, set(v) { const M = v.Map; v.Map = class extends M { constructor(o) { super(o); window.__map = this; } }; ml = v; } });
  });
  await p.addInitScript((o) => {
    localStorage.setItem("blip-cfg", JSON.stringify(Object.assign({ voice: false, mapStyle: "neon" }, o.cfg || {})));
    if (!o.firstRun) localStorage.setItem("blip-onb", "1");
    if (o.user && !sessionStorage.getItem("t-init")) { sessionStorage.setItem("t-init", 1); localStorage.setItem("fake-user", JSON.stringify({ id: o.user, email: o.user + "@test" })); }
  }, { user: opts.user, firstRun: opts.firstRun, cfg: opts.cfg });
  if (opts.said) await p.addInitScript((t) => { // faux micro : il entend la phrase donnée, puis se ferme
    window.webkitSpeechRecognition = class extends EventTarget { start() { setTimeout(() => { this.onresult && this.onresult({ results: [[{ transcript: t }]] }); setTimeout(() => this.onend && this.onend(), 30); }, 300); } stop() {} abort() {} };
    window.SpeechRecognition = undefined;
  }, opts.said);
  if (opts.admin) await p.addInitScript((a) => { if (!sessionStorage.getItem("t-adm")) { sessionStorage.setItem("t-adm", 1); localStorage.setItem("fake-admin", a); } }, opts.admin);
  await p.goto(BASE + (opts.page || "index.html") + (opts.query || ""));
  if (opts.page) { await p.waitForTimeout(600); return p; }
  await p.waitForFunction(() => !document.getElementById("splash"), null, { timeout: 8000 });
  await p.waitForTimeout(800);
  return p;
}
const txt = (p, sel) => p.locator(sel).first().innerText().catch(() => "");
// Écrit une capture dans le dossier SHOTS (s'il est donné) : SHOTS=/tmp/captures npm test
async function shot(p, name) { if (process.env.SHOTS) await p.screenshot({ path: path.join(process.env.SHOTS, name + ".png") }); }
// Échoue si une page a eu une erreur JavaScript (une ou plusieurs pages : noErrors(A, B))
function noErrors(...pages) { const e = pages.flatMap((p) => p.errors); check(!e.length, "erreurs : " + e.join(" ; ")); }
// Tape dans la barre de recherche, comme au clavier
async function typeSearch(p, text) { await p.fill("#q", ""); await p.type("#q", text, { delay: 30 }); }
async function searchAndPick(p) {
  await typeSearch(p, "Mairie");
  await p.locator("#res button").first().waitFor({ timeout: 5000 });
  await p.locator("#res button").first().click();
}
// Cherche « Mairie », la choisit, puis attend que le bouton GO apparaisse (timeout en ms, facultatif)
async function searchAndWaitGo(p, timeout) { await searchAndPick(p); await p.locator("#bGo").waitFor({ state: "visible", timeout }); }
// Ouvre le menu puis clique un de ses boutons (ex. "#bSet")
async function menuClick(p, sel) {
  await p.click("#bMenu").catch(() => {});
  await p.waitForTimeout(250);
  await p.click(sel);
}
async function openSettings(p, wait = 300) { await menuClick(p, "#bSet"); await p.waitForTimeout(wait); }
async function openConvoy(p) { await menuClick(p, "#bCvy"); await p.waitForTimeout(500); }
async function openHub(p) { await menuClick(p, "#bHub"); await p.waitForTimeout(500); }
// Ouvre l'écran Convoi et crée un convoi avec ce nom
async function createConvoy(p, name) {
  await openConvoy(p);
  await p.fill('input[placeholder^="Nom (ex"]', name);
  await p.click('#hub button:text-is("Créer")');
}
// Faux Supabase : vide la base du test, lit une table, appelle une fonction rpc avec le vrai client de l'app
const resetDb = (p) => p.evaluate(() => localStorage.removeItem("fakedb"));
const dbRows = (p, table) => p.evaluate((t) => JSON.parse(localStorage.getItem("fakedb"))[t] || [], table);
const rpcError = (p, fn) => p.evaluate(async (f) => { const m = await import("./vendor/supabase-js-2.120.0.mjs"); return (await m.createClient().rpc(f, {})).error?.message; }, fn);
function along(c, d) {
  let acc = 0;
  for (let i = 0; i < c.length - 1; i++) {
    const a = c[i], b = c[i + 1], k = Math.cos((a[1] * Math.PI) / 180), L = Math.hypot((b[0] - a[0]) * 111320 * k, (b[1] - a[1]) * 110540);
    if (acc + L >= d) { const f = (d - acc) / L; return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]; }
    acc += L;
  }
  return c[c.length - 1];
}

// ---------- scénarios ----------
(async () => {
  await new Promise((r) => server.listen(PORT, r));
  browser = await chromium.launch({ args: [...GL, "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] }); // faux micro pour le talkie
  console.log("Tests Blip\n");

  // ===== Base de l'app : syntaxe, ouverture, carte, accueil =====

  await test("Le code JavaScript se lit sans erreur de syntaxe", async () => {
    const h = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
    new Function(h.split("<script>")[1].split("</script>")[0]);
    const v = fs.readFileSync(path.join(ROOT, "version.txt"), "utf8").trim();
    check(h.includes(`APP_VER="${v}"`), "APP_VER différent de version.txt");
  });

  await test("Ouverture : logo, puis carte sur ma position, sans erreur", async () => {
    const ctx = await newCtx(); const p = await open(ctx);
    const c = await p.evaluate(() => window.__map.getCenter().toArray());
    check(Math.abs(c[0] - START.longitude) < 0.01 && Math.abs(c[1] - START.latitude) < 0.01, "la carte n'est pas centrée sur la position");
    noErrors(p);
    await ctx.close();
  });

  await test("Carte néon par défaut (les anciens réglages « Auto » passent en Néon)", async () => {
    const ctx = await newCtx(); const p = await open(ctx, { cfg: { mapStyle: "auto" } });
    const st = await p.evaluate(() => JSON.parse(localStorage.getItem("blip-cfg")).mapStyle);
    check(st === "neon", "style enregistré : " + st);
    check((await p.evaluate(() => localStorage.getItem("blip-theme"))) !== "jour", "la carte est en Jour");
    await ctx.close();
  });

  await test("Première ouverture : accueil une seule fois", async () => {
    const ctx = await newCtx(); const p = await open(ctx, { firstRun: true });
    await p.locator("#onb").waitFor({ state: "visible", timeout: 4000 });
    await p.click("#onbGo");
    // le tuto : une bulle par bouton, posée à côté du bouton éclairé
    await p.locator("#tour").waitFor({ state: "visible", timeout: 2000 });
    const seen = new Set();
    for (let i = 0; i < 12 && (await p.locator("#tour").isVisible()); i++) {
      await p.waitForTimeout(450);
      const g = await p.evaluate(() => {
        const h = document.querySelector("#tour .hole").getBoundingClientRect(), t = document.querySelector("#tour .tip").getBoundingClientRect();
        if (document.getElementById("tourT").textContent.startsWith("Mets Blip")) {
          const t = document.querySelector("#tour .tip").getBoundingClientRect();
          return { id: "home", inHole: document.querySelectorAll("#tourH .hs").length === 3, onScreen: t.left >= 0 && t.right <= innerWidth && t.top >= 0 && t.bottom <= innerHeight, overlap: false };
        }
        const id = { "Où on va ?": "sbox", "Le menu": "bMenu", "Signaler": "bRep", "Le convoi": "bCvy", "Amis et messages": "bHub", "Parle à Lucia": "bMic", "Tes lieux": "bFav", "Le style de carte": "bTheme", "Ton compte": "bAcc", "Me recentrer": "bMe" }[document.getElementById("tourT").textContent];
        const b = document.getElementById(id).getBoundingClientRect();
        return { id, inHole: b.left >= h.left - 1 && b.right <= h.right + 1 && b.top >= h.top - 1 && b.bottom <= h.bottom + 1 && b.width > 0, onScreen: t.left >= 0 && t.right <= innerWidth && t.top >= 0 && t.bottom <= innerHeight, overlap: !(t.bottom <= b.top || t.top >= b.bottom || t.right <= b.left || t.left >= b.right) };
      });
      check(g.id, "bulle sans bouton"); seen.add(g.id);
      check(g.inHole, "le bouton " + g.id + " n'est pas éclairé");
      check(g.onScreen, "la bulle de " + g.id + " sort de l'écran");
      check(!g.overlap, "la bulle cache le bouton " + g.id);
      await shot(p, "tour-" + i + "-" + g.id);
      await p.click("#tourGo");
    }
    check(!(await p.locator("#tour").isVisible()), "le tuto ne se termine pas");
    check(seen.size === 11, "boutons montrés : " + [...seen].join(", "));
    await p.reload(); await p.waitForTimeout(3500);
    check(!(await p.locator("#onb").isVisible()), "l'accueil revient à chaque ouverture");
    noErrors(p);
    await ctx.close();
  });

  // ===== Recherche et navigation =====

  await test("Recherche → itinéraire → GO → guidage qui avance", async () => {
    const ctx = await newCtx(); const p = await open(ctx);
    await searchAndWaitGo(p, 6000);
    check(/min/.test(await txt(p, "#c1")), "durée absente sur la carte du trajet");
    await p.click("#bGo");
    await p.waitForTimeout(800);
    check(await p.evaluate(() => document.body.classList.contains("nav")), "le mode navigation ne s'est pas lancé");
    const coords = JSON.parse(OSRM).routes[0].geometry.coordinates;
    const left0 = await txt(p, "#etad");
    for (let d = 40; d <= 280; d += 40) { const q = along(coords, d); await ctx.setGeolocation({ latitude: q[1], longitude: q[0], accuracy: 5 }); await p.waitForTimeout(500); }
    const left1 = await txt(p, "#etad");
    check(left0 !== left1, `la distance restante ne bouge pas (${left0})`);
    check((await txt(p, "#itxt")).length > 3, "pas d'instruction affichée");
    noErrors(p);
    await ctx.close();
  });

  await test("Guidage : on peut déplacer la carte, puis Recentrer", async () => {
    const ctx = await newCtx(); const p = await open(ctx);
    await searchAndWaitGo(p, 6000); await p.click("#bGo");
    const coords = JSON.parse(OSRM).routes[0].geometry.coordinates;
    for (let d = 20; d <= 100; d += 20) { const q = along(coords, d); await ctx.setGeolocation({ latitude: q[1], longitude: q[0], accuracy: 5 }); await p.waitForTimeout(300); }
    check(!(await p.locator("#bRec").isVisible()), "Recentrer visible alors qu'on suit déjà");
    await p.mouse.move(195, 420); await p.mouse.down();
    for (let i = 1; i <= 12; i++) { await p.mouse.move(195, 420 + i * 15); await p.waitForTimeout(30); }
    await p.mouse.up(); await p.waitForTimeout(400);
    check(await p.locator("#bRec").isVisible(), "la carte reste collée à la position en guidage (pas de Recentrer)");
    await p.click("#bRec"); await p.waitForTimeout(300);
    check(!(await p.locator("#bRec").isVisible()), "Recentrer ne recentre pas");
    noErrors(p);
    await ctx.close();
  });

  await test("Sortie de route → recalcul en moins de 2 s", async () => {
    const ctx = await newCtx(); const p = await open(ctx);
    await searchAndWaitGo(p); await p.click("#bGo"); await p.waitForTimeout(600);
    const coords = JSON.parse(OSRM).routes[0].geometry.coordinates, q = along(coords, 120);
    await ctx.setGeolocation({ latitude: q[1], longitude: q[0], accuracy: 5 }); await p.waitForTimeout(700);
    await ctx.setGeolocation({ latitude: q[1] + 0.0012, longitude: q[0] + 0.0012, accuracy: 5 }); await p.waitForTimeout(700);
    await ctx.setGeolocation({ latitude: q[1] + 0.0013, longitude: q[0] + 0.0013, accuracy: 5 });
    let ok = false; for (let i = 0; i < 20 && !ok; i++) { ok = /Recalcul|Nouvel/.test(await txt(p, "#toast")); if (!ok) await p.waitForTimeout(100); }
    check(ok, "aucun recalcul déclenché");
    await ctx.close();
  });

  await test("Serveur d'itinéraire en panne → message clair + Réessayer, pas de GO", async () => {
    const ctx = await newCtx(); const p = await open(ctx, { osrmDown: true });
    await searchAndPick(p);
    await p.waitForFunction(() => /Pas de route/i.test(document.getElementById("ct").innerText), null, { timeout: 12000 });
    check(await p.locator("#cs button", { hasText: "Réessayer" }).isVisible(), "pas de bouton Réessayer");
    check(!(await p.locator("#bGo").isVisible()), "le bouton GO est visible sans itinéraire");
    await ctx.close();
  });

  await test("Sans GPS : message utile, la recherche marche quand même", async () => {
    const ctx = await newCtx({ noGps: true }); const p = await open(ctx);
    check(/Localisation refusée/.test(await txt(p, "#toast")), "pas d'explication sur le GPS refusé");
    await typeSearch(p, "Mairie");
    await p.locator("#res button").first().waitFor({ timeout: 5000 });
    noErrors(p);
    await ctx.close();
  });

  await test("Éviter les péages : vrai trajet sans péage proposé et choisi d'office", async () => {
    const ctx = await newCtx();
    const p = await open(ctx, { cfg: { avoidToll: true } });
    await searchAndWaitGo(p, 8000);
    const t = await txt(p, "#opts");
    check(/Sans péages/.test(t), "pas d'option « Sans péages » : " + t.slice(0, 120));
    noErrors(p);
    await ctx.close();
  });

  await test("Recherche : raccourcis, parkings gratuits/payants, historique des trajets", async () => {
    const ctx = await newCtx();
    await ctx.addInitScript(() => localStorage.setItem("blip-hist", JSON.stringify([{ ll: [3.5486, 49.8892], name: "Macquigny", t: Date.now() - 3600e3 }])));
    const p = await open(ctx, { ovp: true });
    await p.click("#q"); await p.waitForTimeout(400);
    check(await p.locator(".qk button").count() >= 5, "pas de raccourcis sous la barre de recherche");
    check(/Macquigny/.test(await txt(p, "#res")), "l'historique des trajets n'apparaît pas");
    await p.click(".qk button:has-text('Parking')"); await p.waitForTimeout(1500);
    const t = await txt(p, "#res");
    check(/Gratuit/.test(t) && /Payant/.test(t), "parkings sans gratuit/payant : " + t.slice(0, 120));
    await shot(p, "parkings");
    noErrors(p);
    await ctx.close();
  });

  await test("Overpass en panne : les raccourcis trouvent quand même de vraies stations (secours Nominatim)", async () => {
    const ctx = await newCtx(); const p = await open(ctx, { nom: true });
    await p.click("#q"); await p.waitForTimeout(400);
    await p.click(".qk button:has-text('Essence')");
    await p.waitForFunction(() => /Intermarché/.test(document.querySelector("#res")?.innerText || ""), null, { timeout: 30000 }).catch(() => {});
    const t = await txt(p, "#res");
    check(/Intermarché/.test(t) && /Total/.test(t), "pas de stations via le secours : " + t.slice(0, 160));
    await p.click("#res button:has-text('Intermarché')"); await p.waitForTimeout(1500);
    check(await p.evaluate(() => !!document.querySelector("#res")?.classList.contains("hide") || /Intermarché/.test(document.body.innerText)), "la station ne devient pas la destination");
    noErrors(p);
    await ctx.close();
  });

  // ===== Voix et raccourci Siri =====

  await test("Voix : « maquigny » mal prononcé → Macquigny, pas un village à 500 km", async () => {
    const ctx = await newCtx(); const p = await open(ctx);
    for (const said of ["maquigny", "ma quiny"]) {
      await p.fill("#q", said); await p.press("#q", "Enter");
      await p.waitForFunction(() => /Macquigny|Introuvable|Quiny/.test(document.getElementById("ct").textContent + document.getElementById("cs").textContent), null, { timeout: 6000 }).catch(() => {});
      const t = (await txt(p, "#ct")) + " " + (await txt(p, "#cs"));
      check(/Macquigny/i.test(t), `« ${said} » donne : ${t}`);
    }
    noErrors(p);
    await ctx.close();
  });

  await test("Voix : destinations lointaines (Amsterdam), pas seulement autour de chez toi", async () => {
    for (const [said, want] of [["emmène-moi au red light district à Amsterdam", /de Wallen/i], ["emmène-moi à Amsterdam", /Amsterdam/i], ["emmène-moi au quartier rouge d'Amsterdam", /Amsterdam/i]]) {
      const ctx = await newCtx(); const p = await open(ctx, { said });
      const urls = []; p.on("request", (r) => urls.push(r.url()));
      await p.click("#bMic");
      // on attend le calcul du trajet (avant, la carte affiche « Recherche… »)
      const isRoute = (u) => /router\.project-osrm|valhalla|routing\.openstreetmap/.test(u);
      for (let i = 0; i < 30 && !urls.some(isRoute); i++) await p.waitForTimeout(500);
      await p.waitForFunction((w) => new RegExp(w, "i").test(document.getElementById("ct").textContent + document.getElementById("cs").textContent), want.source, { timeout: 15000 }).catch(() => {});
      const t = (await txt(p, "#ct")) + " " + (await txt(p, "#cs"));
      check(want.test(t) && !/Rue Rouge|Introuvable/.test(t), `« ${said} » donne : ${t}`);
      // l'itinéraire doit partir vers les Pays-Bas, pas vers le hameau « Amsterdam » à 50 km
      const to = urls.filter(isRoute).map((u) => (u.split("?")[0].match(/;(-?[\d.]+),(-?[\d.]+)$/) || [])[2]).filter(Boolean);
      check(to.length && to.every((lat) => +lat > 52), `« ${said} » : itinéraire vers ${to.join(" ")} `);
      noErrors(p);
      await ctx.close();
    }
  });

  await test("Appli Android : GPS, écoute et voix du téléphone remplacent ceux du navigateur", async () => {
    const ctx = await newCtx();
    await ctx.addInitScript(() => {
      window.__n = { bg: 0, tts: [] };
      // la vue web Android n'a pas de voix : Blip doit prendre celle du téléphone
      Object.defineProperty(window, "speechSynthesis", { value: undefined, configurable: true, writable: true });
      const ok = (v) => Promise.resolve(v);
      window.Capacitor = { isNativePlatform: () => true, Plugins: {
        BackgroundGeolocation: { addWatcher(o, cb) { window.__n.bg++; window.__n.bgMsg = o.backgroundMessage; setTimeout(() => cb({ latitude: 48.8566, longitude: 2.3522, accuracy: 8, speed: 0, bearing: 0, time: Date.now() }), 200); return ok("w1"); }, removeWatcher: () => ok() },
        SpeechRecognition: { requestPermissions: () => ok({}), start: () => new Promise((r) => setTimeout(() => r({ matches: ["emmène-moi à Amsterdam"] }), 300)), stop: () => ok() },
        TextToSpeech: { speak(o) { window.__n.tts.push(o.text); return ok(); }, stop: () => ok() },
      } };
    });
    const p = await open(ctx);
    const urls = []; p.on("request", (r) => urls.push(r.url()));
    check(await p.evaluate(() => window.__n.bg) >= 1 && await p.evaluate(() => !!window.__n.bgMsg), "le GPS en arrière-plan n'est pas lancé");
    await p.click("#bMic");
    const isRoute = (u) => /router\.project-osrm|valhalla|routing\.openstreetmap/.test(u);
    for (let i = 0; i < 30 && !urls.some(isRoute); i++) await p.waitForTimeout(500);
    check(urls.some((u) => /photon\.komoot.*lat=48\.85/.test(u)), "la recherche ne part pas de la position du GPS natif (Paris) : " + urls.filter((u) => /photon|geopf/.test(u)).join(" | ").slice(0, 600));
    const to = urls.filter(isRoute).map((u) => (u.split("?")[0].match(/;(-?[\d.]+),(-?[\d.]+)$/) || [])[2]).filter(Boolean);
    check(to.length && +to[0] > 52, "Lucia n'a pas compris « Amsterdam » par l'écoute du téléphone : " + to.join(" "));
    await p.waitForTimeout(1500);
    const said = await p.evaluate(() => window.__n.tts);
    check(said.length > 0, "aucune phrase dite par la voix du téléphone");
    check(!(await p.evaluate(() => navigator.serviceWorker && navigator.serviceWorker.controller)), "cache hors ligne actif dans l'appli");
    noErrors(p);
    await ctx.close();
  });

  await test("Voix : lieux par nom, enseigne écorchée ou type (Café de Paris, Carrefour, Norauto, coiffeur, lieu-dit)", async () => {
    for (const [said, want] of [["ramène-moi au Café de Paris", /Café de Paris/i], ["emmène moi au café le plus proche", /Balto/i], ["Même moi au café de Paris", /Café de Paris/i], ["vas-y je veux aller à odreville", /Haudreville/i], ["emmène-moi à Carrefour", /Carrefour Market/i], ["emmène-moi chez nauroto", /Norauto/i], ["je veux aller chez le coiffeur", /Tchip/i], ["emmène-moi à la station essence de Carrefour", /Station Carrefour/i]]) {
      const ctx = await newCtx(); const p = await open(ctx, { ovp: true, said });
      await p.click("#bMic");
      await p.waitForFunction((w) => new RegExp(w, "i").test(document.getElementById("ct").textContent + document.getElementById("cs").textContent), want.source, { timeout: 15000 }).catch(() => {});
      const t = (await txt(p, "#ct")) + " " + (await txt(p, "#cs"));
      check(want.test(t), `« ${said} » donne : ${t}`);
      noErrors(p);
      await ctx.close();
    }
  });

  await test("Raccourci Siri : Blip ouvert avec ?dire=maquigny → guidage vers Macquigny", async () => {
    const ctx = await newCtx(); const p = await open(ctx, { query: "?dire=maquigny" });
    await p.waitForFunction(() => document.body.classList.contains("nav"), null, { timeout: 10000 }).catch(() => {});
    check(await p.evaluate(() => document.body.classList.contains("nav")), "le guidage ne démarre pas");
    check(!/dire=/.test(p.url()), "la phrase reste dans l'adresse (elle se relancerait au rechargement)");
    await p.reload(); await p.waitForTimeout(2500);
    check(!(await p.evaluate(() => document.body.classList.contains("nav"))), "la phrase est rejouée après rechargement");
    noErrors(p);
    await ctx.close();
    // un lien piégé ne doit pas pouvoir publier un signalement en ton nom
    const ctx2 = await newCtx(); const p2 = await open(ctx2, { query: "?dire=" + encodeURIComponent("signale police ici") });
    await p2.waitForTimeout(3000);
    check(!/signal|police|prudence/i.test((await txt(p2, "#toast")) + (await txt(p2, "#srLive"))), "un lien ?dire= a déclenché un signalement");
    await ctx2.close();
  });

  // ===== Convoi =====

  await test("Convoi : créer, rejoindre par code, se voir, point de regroupement", async () => {
    const ctx = await newCtx();
    const A = await open(ctx, { sb: true, user: "u1" });
    await resetDb(A);
    await createConvoy(A, "Sortie test");
    await A.locator("#hub .cvcode").waitFor({ timeout: 4000 });
    const code = (await txt(A, "#hub .cvcode")).trim();
    check(/^[A-HJ-NP-Z2-9]{6}$/.test(code), "code invalide : " + code);
    const B = await open(ctx, { sb: true, user: "u2" });
    await openConvoy(B);
    await B.fill('input[placeholder="Code du convoi"]', code);
    await B.click('#hub button:text-is("Rejoindre")');
    await ctx.setGeolocation({ latitude: START.latitude + 0.0005, longitude: START.longitude + 0.0005 });
    await B.waitForTimeout(4000);
    check((await A.locator(".cvmk").count()) === 1, "le chef ne voit pas l'autre voiture");
    check((await B.locator(".cvmk").count()) === 1, "le membre ne voit pas le chef");
    await A.click('#hub button:has-text("Regroupement")');
    await B.waitForTimeout(1500);
    check((await B.locator(".meetmk").count()) === 1, "le point de regroupement n'arrive pas chez le membre");
    check(/Regroupement/.test(await txt(B, "#cvBar")) || !(await B.locator("#cvBar").isVisible()), "pas d'alerte de regroupement");
    noErrors(A, B);
    await ctx.close();
  });

  await test("Talkie : un membre parle, l'autre l'entend (la lecture passe par le lecteur audio)", async () => {
    const ctx = await newCtx();
    // faux « mains libres » : tant qu'il écoute, il garde le micro, qui répond « occupé » au talkie (bug iPhone)
    await ctx.addInitScript(() => {
      window.webkitSpeechRecognition = class extends EventTarget { start() { window.__held = true; } stop() { window.__held = false; setTimeout(() => this.onend && this.onend(), 10); } abort() { window.__held = false; } };
      window.SpeechRecognition = undefined;
      const g = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      // comme Safari iOS : pas de micro tant que l'audio est en mode « annonce » (transient)
      Object.defineProperty(navigator, "audioSession", { value: { type: "auto" } });
      navigator.mediaDevices.getUserMedia = (c) => window.__held || navigator.audioSession.type === "transient" ? Promise.reject(new DOMException("occupé", "NotReadableError")) : g(c);
    });
    const A = await open(ctx, { sb: true, user: "u1" });
    await resetDb(A);
    await createConvoy(A, "Talkie");
    await A.locator("#hub .cvcode").waitFor({ timeout: 4000 });
    const code = (await txt(A, "#hub .cvcode")).trim();
    const B = await open(ctx, { sb: true, user: "u2" });
    check(!(await B.locator("#bTalk").isVisible()), "le talkie s'affiche hors convoi");
    await openConvoy(B);
    await B.fill('input[placeholder="Code du convoi"]', code);
    await B.click('#hub button:text-is("Rejoindre")');
    await B.waitForTimeout(2500);
    // on écoute ce que B joue, sans vrai haut-parleur
    await B.evaluate(() => { HTMLMediaElement.prototype.play = function () { window.__tk = (window.__tk || []).concat(this.src.slice(0, 16)); setTimeout(() => this.dispatchEvent(new Event("ended")), 10); return Promise.resolve(); }; });
    for (const p of [A, B]) if (await p.locator("#hub").isVisible()) await p.keyboard.press("Escape");
    await A.evaluate(() => document.getElementById("hub").classList.add("hide"));
    check(await A.locator("#bTalk").isVisible(), "le talkie ne s'affiche pas dans le convoi");
    await menuClick(A, "#bWake");
    await A.waitForFunction(() => window.__held === true, null, { timeout: 3000 });
    await shot(A, "talkie");
    await A.evaluate(() => { navigator.audioSession.type = "transient"; }); // état normal après une annonce de Lucia
    // on reste appuyé pour parler, on relâche pour envoyer
    const bx = await A.locator("#bTalk").boundingBox();
    await A.mouse.move(bx.x + bx.width / 2, bx.y + bx.height / 2);
    await A.mouse.down();
    check(await A.locator("#bTalk.on").waitFor({ timeout: 3000 }).then(() => true, () => false), "le bouton ne montre pas l'enregistrement : " + await txt(A, "#toast"));
    await A.waitForTimeout(1500);
    check(await A.locator("#bTalk.on").count() === 1, "l'enregistrement s'arrête alors qu'on reste appuyé");
    await A.mouse.up();
    await B.waitForFunction(() => (window.__tk || []).length > 0, null, { timeout: 5000 }).catch(() => {});
    const got = await B.evaluate(() => window.__tk || []);
    check(got.length === 1 && got[0].startsWith("data:audio/"), "B n'a rien entendu : " + JSON.stringify(got));
    check(await A.locator("#bTalk.on").count() === 0, "l'enregistrement ne s'arrête pas");
    check(await A.waitForFunction(() => window.__held === true, null, { timeout: 3000 }).then(() => true, () => false), "le mains libres de Lucia ne reprend pas après le talkie");
    noErrors(A, B);
    await ctx.close();
  });

  await test("Lien d'invitation → mode invité → dans le convoi", async () => {
    const ctx = await newCtx();
    const A = await open(ctx, { sb: true, user: "u1" });
    await resetDb(A);
    await createConvoy(A, "Invitation");
    await A.locator("#hub .cvcode").waitFor();
    const code = (await txt(A, "#hub .cvcode")).trim();
    const B = await open(ctx, { sb: "guest", query: "?convoi=" + code });
    check(await B.locator("#joinSh").isVisible(), "l'écran d'invitation ne s'ouvre pas");
    check(!B.url().includes("convoi="), "le code reste dans l'adresse");
    await B.fill("#joinPseudo", "invite01");
    await B.click("#joinForm button");
    await B.waitForTimeout(2500);
    check(/Invitation/.test(await txt(B, "#cvBar")), "l'invité n'a pas rejoint le convoi");
    await A.waitForTimeout(2500);
    check((await A.locator(".cvrow").allInnerTexts()).some((t) => /invite01/.test(t)), "le chef ne voit pas l'invité dans la liste");
    await ctx.close();
  });

  await test("Lien d'invitation, déjà connecté : rien sans confirmation", async () => {
    const ctx = await newCtx();
    const A = await open(ctx, { sb: true, user: "u1" });
    await resetDb(A);
    await createConvoy(A, "Piège");
    await A.locator("#hub .cvcode").waitFor();
    const code = (await txt(A, "#hub .cvcode")).trim();
    const B = await open(ctx, { sb: true, user: "u2", query: "?convoi=" + code });
    await B.waitForTimeout(2000);
    check(await B.locator("#joinSh").isVisible(), "pas de demande de confirmation");
    let m = await dbRows(B, "convoy_members");
    check(!m.some((x) => x.user_id === "u2"), "rejoint le convoi sans avoir accepté");
    await B.click("#joinGo");
    await B.waitForTimeout(2000);
    m = await dbRows(B, "convoy_members");
    check(m.some((x) => x.user_id === "u2"), "n'a pas rejoint après avoir accepté");
    noErrors(B);
    await ctx.close();
  });

  await test("Convoi sans compte : créer en 1 clic", async () => {
    const ctx = await newCtx();
    const A = await open(ctx, { sb: "guest" });
    await resetDb(A);
    await createConvoy(A, "Rasso du soir");
    await A.locator("#hub .cvcode").waitFor({ timeout: 6000 });
    check(/Rasso du soir/.test(await txt(A, "#hub")), "le convoi invité n'est pas créé");
    noErrors(A);
    await ctx.close();
  });

  await test("Convoi public : vu autour, membres visibles, demande acceptée par le chef", async () => {
    const ctx = await newCtx();
    const A = await open(ctx, { sb: true, user: "u1" });
    await resetDb(A);
    await createConvoy(A, "Balade publique");
    await A.locator("#hub .cvcode").waitFor({ timeout: 4000 });
    await A.click("#hub .cvpub");
    await A.waitForTimeout(800);
    const B = await open(ctx, { sb: true, user: "u2" });
    await B.locator(".ncmk").first().waitFor({ timeout: 8000 });
    await B.locator(".ncmk").first().click();
    await B.waitForTimeout(400);
    const t = await txt(B, "#ncSheet");
    check(/Balade publique/.test(t) && /nico02/.test(t), "la fiche du convoi ne montre pas ses membres : " + t.slice(0, 120));
    check((await B.locator('#ncSheet button:text-is("Ajouter")').count()) === 1, "pas de bouton Ajouter sur les membres");
    await shot(B, "convoi-public");
    await B.click('#ncSheet button:has-text("Demander à rejoindre")');
    await A.waitForTimeout(11000);
    if (!(await A.locator("#hub").isVisible())) await openConvoy(A);
    await A.locator('#hub button:text-is("Accepter")').waitFor({ timeout: 6000 });
    await shot(A, "convoi-demande");
    await A.click('#hub button:text-is("Accepter")');
    await B.waitForTimeout(6500);
    check(/Balade publique/.test(await txt(B, "#cvBar")), "le demandeur n'est pas entré dans le convoi après acceptation");
    noErrors(A, B);
    await ctx.close();
  });

  await test("« Convoi » depuis la carte du trajet : crée le convoi vers la destination", async () => {
    const ctx = await newCtx(); const p = await open(ctx, { sb: true, user: "u1" });
    await resetDb(p);
    await searchAndPick(p); await p.locator("#bConv").waitFor({ state: "visible", timeout: 6000 });
    await p.click("#bConv"); await p.waitForTimeout(1200);
    check(/Vers Mairie de Guise/.test(await txt(p, "#cvTxt")), "le convoi n'a pas été créé avec la destination : " + await txt(p, "#cvTxt"));
    const c = (await dbRows(p, "convoys"))[0];
    check(c && c.dest_lng != null, "destination absente du convoi");
    noErrors(p);
    await ctx.close();
  });

  await test("Fin de sortie : kilomètres, carte à partager, relancer", async () => {
    const ctx = await newCtx();
    const A = await open(ctx, { sb: true, user: "u1" });
    await resetDb(A);
    await createConvoy(A, "Run du samedi");
    await A.locator("#hub .cvcode").waitFor({ timeout: 4000 });
    for (let i = 1; i <= 6; i++) { await ctx.setGeolocation({ latitude: START.latitude + i * 0.0009, longitude: START.longitude }); await A.waitForTimeout(2300); }
    await A.click('#hub button:text-is("Terminer le convoi")');
    await A.locator("#endSh").waitFor({ state: "visible", timeout: 4000 });
    const km = parseFloat((await txt(A, "#endKm")).replace(",", "."));
    check(km >= 0.3 && km < 1.5, "kilomètres de la sortie faux : " + km);
    await shot(A, "fin-sortie");
    if (process.env.SHOTS) { await A.evaluate(() => { navigator.canShare = () => false; }); const [dl] = await Promise.all([A.waitForEvent("download"), A.click("#endShare")]); await dl.saveAs(process.env.SHOTS + "/story.png"); }
    await A.click("#endAgain");
    await A.locator("#hub .cvcode").waitFor({ timeout: 5000 }).catch(() => {});
    check(/Run du samedi/.test(await txt(A, "#cvBar")) || /Run du samedi/.test(await txt(A, "#hub")), "« Relancer » ne recrée pas la sortie");
    noErrors(A);
    await ctx.close();
  });

  // ===== Amis, messages et profil =====

  await test("Menu : Amis, Messages et Convoi bien séparés", async () => {
    const ctx = await newCtx(); const p = await open(ctx, { sb: true, user: "u7" });
    await openHub(p);
    if (await p.locator("#hub input[maxlength='20']").count()) { await p.fill("#hub input[maxlength='20']", "nico27"); await p.press("#hub input[maxlength='20']", "Enter"); await p.waitForTimeout(600); }
    check(await p.locator("#hubTabs").isVisible(), "pas d'onglets Amis / Messages");
    check(!(await p.locator("#hub .cvcode, #hub button:text-is('Créer')").count()), "le convoi est encore mélangé avec les amis");
    await shot(p, "amis");
    await p.click("#hubTabs button[data-t=msg]"); await p.waitForTimeout(300);
    check(/conversation/i.test(await txt(p, "#hubBody")), "onglet Messages vide sans explication");
    await shot(p, "messages");
    await p.click("#hubClose"); await p.waitForTimeout(200);
    await openConvoy(p);
    check(/Convoi/.test(await txt(p, "#hubTitle")) && (await p.locator("#hub button:text-is('Créer')").count()) > 0, "le bouton Convoi n'ouvre pas le convoi");
    check(!(await p.locator("#hubTabs").isVisible()), "les onglets Amis/Messages s'affichent dans le convoi");
    await shot(p, "convoi");
    noErrors(p);
    await ctx.close();
  });

  await test("Lien ami : je partage mon lien, un pote sans compte l'ouvre, s'inscrit et on est amis direct", async () => {
    const ctxA = await newCtx(); const A = await open(ctxA, { sb: true, user: "u1" });
    await A.evaluate(() => { localStorage.removeItem("fakedb"); navigator.share = async (o) => { window.__shared = o; }; });
    await openHub(A);
    check(await A.locator("#amiShare").isVisible(), "pas de bouton « Partager mon lien ami »");
    await shot(A, "ami-share");
    await A.click("#amiShare"); await A.waitForTimeout(400);
    const sh = await A.evaluate(() => window.__shared);
    const m = /[?&]ami=([A-Z2-9]{8})/.exec(sh?.url || "");
    check(!!m, "lien ami mal formé : " + JSON.stringify(sh));
    const fdb = await A.evaluate(() => localStorage.getItem("fakedb"));
    await ctxA.close();
    // le pote : pas de compte, il ouvre le lien
    const ctxB = await newCtx(); await ctxB.addInitScript((d) => { if (!localStorage.getItem("fakedb")) localStorage.setItem("fakedb", d); }, fdb);
    const B = await open(ctxB, { sb: true, query: "?ami=" + m[1] });
    await B.waitForTimeout(2800);
    check(await B.locator("#auth").isVisible(), "le lien ne propose pas de créer un compte");
    check(!/ami=/.test(B.url()), "le code reste dans l'adresse");
    // il crée son compte (pseudo max) : l'amitié se fait toute seule
    await B.evaluate(() => localStorage.setItem("fake-user", JSON.stringify({ id: "u2", email: "u2@test" })));
    await B.reload(); await B.waitForTimeout(2500);
    const fr = await dbRows(B, "friendships");
    check(fr.length === 1 && fr[0].status === "accepted" && fr[0].requester === "u1" && fr[0].addressee === "u2", "amitié pas créée : " + JSON.stringify(fr));
    check(/nico02/.test(await txt(B, "#hubBody")), "le pote n'apparaît pas dans Mes amis");
    await shot(B, "ami-ok");
    noErrors(B);
    await ctxB.close();
  });

  await test("Photo de profil : avatar Blip choisi, visible dans Amis", async () => {
    const ctx = await newCtx(); const p = await open(ctx, { sb: true, user: "u8" });
    await openHub(p);
    if (await p.locator("#hub input[maxlength='20']").count()) { await p.fill("#hub input[maxlength='20']", "pilote8"); await p.press("#hub input[maxlength='20']", "Enter"); await p.waitForTimeout(600); }
    await p.click("#hubClose"); await p.waitForTimeout(200);
    await menuClick(p, "#bAcc"); await p.waitForTimeout(300);
    check(await p.locator("#avMe").isVisible(), "pas de photo de profil dans le compte");
    await p.click("#avMe"); await p.waitForTimeout(300);
    check(await p.locator("#avGrid button").count() >= 40, "pas assez d'avatars Blip");
    await shot(p, "avatars");
    await p.click("#avGrid button[data-k='g:21']"); await p.waitForTimeout(600);
    check(await p.locator("#avCur svg").count() === 1, "l'avatar choisi ne s'affiche pas");
    await p.setInputFiles("#avFile", path.join(__dirname, "fixtures", "photo.jpg")); await p.waitForTimeout(900);
    check(await p.locator("#avCur img").count() === 1, "la photo importée ne s'enregistre pas");
    await p.click("#avX"); await p.click("#aX").catch(() => {});
    await openHub(p);
    check(await p.locator("#hubBody .mecard .av img").count() === 1, "l'avatar n'apparaît pas dans Amis");
    await shot(p, "avatar-amis");
    noErrors(p);
    await ctx.close();
  });

  // ===== Récompenses et Premium =====

  await test("Récompenses : km GPS comptés, palier 250 km, peinture Or, Comète verrouillée", async () => {
    const ctx = await newCtx(); await ctx.addInitScript(() => { if (!sessionStorage.getItem("rw")) { sessionStorage.setItem("rw", 1); localStorage.setItem("blip-km", "249.9"); } });
    const p = await open(ctx);
    // vrais déplacements GPS : 4 pas de 50 m -> passe les 250 km, popup « Légende »
    for (let i = 1; i <= 4; i++) { await ctx.setGeolocation({ latitude: START.latitude + i * 0.00045, longitude: START.longitude }); await p.waitForTimeout(1300); }
    check(await p.locator("#rwPop.on").count() === 1 && /Légende/.test(await p.locator("#rwPop").innerText()), "pas de popup au palier 250 km");
    await shot(p, "rw-pop");
    await openSettings(p, 300);
    await p.click("#setBody button:has-text('Récompenses')"); await p.waitForTimeout(300);
    check(await p.locator(".rwt.ok").count() === 4, "250 km devraient débloquer 4 paliers");
    await shot(p, "rw-page");
    await p.click("#setBody button:has-text('Choisir ma peinture')"); await p.waitForTimeout(300);
    check(await p.locator(".paints button.lk").count() === 1, "seul Arc-en-ciel devrait rester verrouillé");
    check(await p.locator(".vpick button.lk").count() === 1, "la Comète devrait être verrouillée");
    await p.click(".paints button:has-text('Or')"); await p.waitForTimeout(300);
    check(await p.evaluate(() => document.querySelector(".me").className.includes("p-gold")), "peinture or non appliquée");
    await shot(p, "rw-paint");
    await ctx.close();
  });

  await test("Premium : l'écran s'ouvre depuis les réglages, la page légale existe", async () => {
    const ctx = await newCtx(); const p = await open(ctx, { sb: true, user: "u1" });
    await openSettings(p, 300);
    await p.click("#setBody >> text=Blip Premium");
    check(await p.locator("#pay").isVisible(), "l'écran Premium ne s'ouvre pas");
    await p.click("#payX");
    const r = await p.goto(BASE + "legal.html");
    check(r.ok() && /Politique de confidentialit/.test(await p.content()), "legal.html absente");
    await ctx.close();
  });

  // ===== Panneau admin (admin.html) =====

  await test("Admin : sans compte → connexion ; compte normal → refusé", async () => {
    const ctx = await newCtx();
    const p = await open(ctx, { sb: true, page: "admin.html" });
    await p.locator("#gLogin").waitFor({ state: "visible", timeout: 4000 });
    await p.fill("#lEmail", "u2@test"); await p.fill("#lPass", "mauvais"); await p.click("#gLogin button");
    await p.waitForTimeout(300);
    check(/incorrect/.test(await txt(p, "#lErr")), "pas d'erreur sur un mauvais mot de passe");
    await p.fill("#lPass", "bonmdp"); await p.click("#gLogin button");
    await p.locator("#gDenied").waitFor({ state: "visible", timeout: 3000 });
    check(!(await p.locator("#app").isVisible()), "un compte normal voit le panneau");
    // même en forçant l'écran, le serveur ne renvoie rien
    const r = await rpcError(p, "admin_users");
    check(r === "acces refuse", "le serveur répond à un non-admin : " + r);
    noErrors(p);
    await ctx.close();
  });

  await test("Admin : code à 6 chiffres obligatoire, puis tout gérer (Premium, blocage, journal)", async () => {
    const ctx = await newCtx();
    const p = await open(ctx, { sb: true, user: "u1", admin: "u1", page: "admin.html" });
    await p.locator("#gEnroll").waitFor({ state: "visible", timeout: 4000 });
    check((await p.getAttribute("#eLink", "href")).startsWith("otpauth://"), "pas de lien pour ajouter le code sur l'iPhone");
    // sans le code, le serveur refuse
    const r = await rpcError(p, "admin_stats");
    check(r === "double verification requise", "le serveur répond sans le code : " + r);
    // la page se recharge (retour de l'app Mots de passe) : la clé doit rester la même
    const k1 = await txt(p, "#eSec"); await p.reload(); await p.waitForTimeout(600);
    check((await txt(p, "#eSec")) === k1, "la clé change quand la page se recharge");
    await p.fill("#eOtp", "000000"); await p.click("#gEnroll button[type=submit]"); await p.waitForTimeout(300);
    check(/incorrect/i.test(await txt(p, "#eErr")), "un mauvais code passe");
    await p.fill("#eOtp", "123456"); await p.click("#gEnroll button[type=submit]");
    await p.locator("#app").waitFor({ state: "visible", timeout: 3000 });
    await p.waitForTimeout(800);
    check((await p.locator(".kpi").count()) === 4, "les chiffres clés ne s'affichent pas");
    check((await p.locator(".bars div").count()) === 30, "le graphique des inscriptions ne s'affiche pas");
    check(await p.locator("#map").count(), "la carte ne s'affiche pas");
    check(!(await p.locator("#toast").isVisible()) || /protégé/.test(await txt(p, "#toast")), "message d'erreur : " + (await txt(p, "#toast")));
    check(await p.locator('.hd a[href="./"]').isVisible(), "pas de bouton pour revenir à l'app sur téléphone");
    await shot(p, "admin-home");
    await p.click('#nav button[data-v="users"]'); await p.waitForTimeout(500);
    check((await p.locator("#uList .it").count()) === 3, "liste des membres");
    await p.locator("#uList .it", { hasText: "max" }).click();
    await p.locator("#sheet").waitFor({ state: "visible" });
    await shot(p, "admin-user");
    await p.click("#sheet >> text=+ 1 mois"); await p.waitForTimeout(500);
    check(await p.locator("#uList .it", { hasText: "max" }).locator(".tag.pm").count(), "le Premium offert n'apparaît pas");
    p.once("dialog", (d) => d.accept("spam"));
    await p.locator("#uList .it", { hasText: "max" }).click();
    await p.click("#sheet >> text=Bloquer 24 h"); await p.waitForTimeout(500);
    check(await p.locator("#uList .it", { hasText: "max" }).locator(".tag.bn").count(), "le blocage n'apparaît pas");
    await p.locator("#uList .it", { hasText: "nico02" }).click();
    check(!(await p.locator("#sheet >> text=Bloquer 24 h").count()), "on peut bloquer un admin");
    await p.click("#sheet .x");
    await p.click('#nav button[data-v="log"]'); await p.waitForTimeout(400);
    const lg = await txt(p, "#gList");
    check(/a bloqué max/.test(lg) && /spam/.test(lg) && /Premium/.test(lg), "journal incomplet : " + lg);
    await shot(p, "admin-log");
    // la fois suivante : seulement le code, plus le QR
    await p.evaluate(() => localStorage.setItem("fake-aal", "aal1")); await p.reload(); await p.waitForTimeout(600);
    check(await p.locator("#gCode").isVisible(), "le code n'est pas redemandé");
    noErrors(p);
    await ctx.close();
  });

  await test("Admin : le bouton n'apparaît dans Paramètres que pour l'admin", async () => {
    const ctx = await newCtx();
    const a = await open(ctx, { sb: true, user: "u1", admin: "u1" });
    await openSettings(a, 400);
    check(await a.locator("#setBody", { hasText: "Panneau admin" }).count(), "pas de bouton admin pour l'admin");
    const ctx2 = await newCtx();
    const b = await open(ctx2, { sb: true, user: "u2" });
    await openSettings(b, 400);
    check(!(await b.locator("#setBody", { hasText: "Panneau admin" }).count()), "un utilisateur normal voit le bouton admin");
    await ctx.close(); await ctx2.close();
  });

  await browser.close(); server.close();
  const ko = results.filter((r) => !r[0]).length;
  console.log(`\n${results.length - ko}/${results.length} tests OK`);
  process.exit(ko ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
