const test = require("node:test");
const assert = require("node:assert");
const { parseCard } = require("../extension/lib/parser.js");
const E = require("../extension/lib/engine.js");

const mk = (id, title, price, extra = {}) =>
  ({ id: String(id), title, price, brand: "Nike", condition: "Très bon état", currency: "EUR", ...extra });
const market = Array.from({ length: 15 }, (_, i) => mk(i, `Veste coupe vent ${i}x`.replace(/ \d+x$/, ` modèle${"abcdefghijklmno"[i]}`), 36 + (i % 5) * 2));
const run = (item, db = market) => E.evaluate(item, E.buildIndex(db));

test("lit une carte Vinted", () => {
  const c = parseCard({ href: "https://www.vinted.fr/items/123-veste",
    label: "Veste neuve 120€ en boutique, marque: Nike, état: Très bon état, taille: M, 12,00 €, 13,30 € incl." });
  assert.deepStrictEqual([c.id, c.price, c.total, c.brand, c.size], ["123", 12, 13.3, "Nike", "M"]);
  assert.strictEqual(c.title, "Veste neuve 120€ en boutique");
});
test("lit les milliers et ignore une carte sans prix", () => {
  assert.strictEqual(parseCard({ href: "/items/1", label: "Sac", text: "1 250,00 €" }).price, 1250);
  assert.strictEqual(parseCard({ href: "/items/1", label: "Sac", text: "rien" }), null);
});
test("détecte une bonne affaire", () => {
  const r = run(mk(99, "Veste coupe vent", 12));
  assert.strictEqual(r.verdict, "deal");
  assert.ok(r.profit > 15 && r.score > 60, JSON.stringify(r));
});
test("prix normal = pas d'affaire", () => assert.strictEqual(run(mk(99, "Veste coupe vent", 40)).verdict, "normal"));
test("prix trop beau = suspect", () => assert.strictEqual(run(mk(99, "Veste coupe vent", 3)).verdict, "suspect"));
test("mots à risque écartés", () => assert.strictEqual(run(mk(99, "Veste réplique", 5)).verdict, "rejected"));
test("pas assez de données", () => assert.strictEqual(run(mk(99, "Veste coupe vent", 5), market.slice(0, 2)).verdict, "unknown"));
test("ne compare pas des produits différents", () => {
  const sim = (a, b) => E.similarity(E.features(mk(1, a, 1)), E.features(mk(2, b, 1)));
  assert.strictEqual(sim("iPhone 13", "iPhone 14"), 0);
  assert.strictEqual(sim("iPhone 13", "iPhone 13 Pro"), 0);
  assert.strictEqual(sim("iPhone 13", "Coque iPhone 13"), 0);
  assert.strictEqual(sim("Veste running", "Short running"), 0);
});

test("lit les grands nombres dans tous les formats", () => {
  const { prices } = require("../extension/lib/parser.js");
  for (const t of ["1.250,00 €", "£1,250.00", "1 250 €", "1250.00 €"]) assert.strictEqual(prices(t)[0].amount, 1250, t);
});
test("taille décimale, total et statut vendu", () => {
  const c = parseCard({ href: "/items/5", priceText: "20,00 €", status: "Vendu",
    label: "Basket, marque : Nike, état : Bon état, taille : 36,5, 20.00 €, 21.70 €" });
  assert.deepStrictEqual([c.size, c.total, c.sold, c.condition], ["36,5", 21.7, true, "Bon état"]);
});
test("les nombres parasites ne bloquent pas les comparaisons", () => {
  const f = (t) => E.features(mk(1, t, 1, { size: "M" }));
  for (const [a, b] of [["Pull 100% coton", "Pull coton"], ["Pull jamais porté plus", "Pull jamais porté"], ["Jean W32 L34", "Jean"]])
    assert.ok(E.similarity(f(a), f(b)) > 0, a);
  assert.strictEqual(E.similarity(f("Lot de tshirt"), f("Tshirt")), 0);
});
test("les ventes réelles priment sur les prix demandés", () => {
  const sold = market.slice(0, 10).map((m, i) => ({ ...m, id: `s${i}`, price: 25, sold: true }));
  const r = run(mk(99, "Veste coupe vent", 12), [...market, ...sold]);
  assert.ok(r.market < 30 && r.sold === 10, JSON.stringify(r));
});
test("référence utilisateur sans comparables, variantes respectées", () => {
  const s = { references: "iphone 13 = 250", onlyBrands: "" };
  const phone = (t) => E.evaluate(mk(1, t, 100, { brand: "Apple" }), E.buildIndex([]), s);
  assert.strictEqual(phone("iPhone 13 128 Go").verdict, "deal");
  assert.strictEqual(phone("iPhone 13 Pro").verdict, "unknown");
  assert.strictEqual(phone("Coque iPhone 13").verdict, "unknown");
});
test("le prix maximal conseillé respecte la marge", () => {
  const r = run(mk(99, "Veste coupe vent", 12));
  assert.strictEqual(run(mk(99, "Veste coupe vent", r.maxOffer)).verdict, "deal");
  assert.strictEqual(run(mk(99, "Veste coupe vent", r.maxOffer + 2)).verdict, "normal");
});

test("lit défauts, négations et arnaques dans la description", () => {
  const ok = E.inspect({ description: "Très belle veste, aucune tache, pas de trou, jamais portée dehors." });
  assert.deepStrictEqual([ok.defects, ok.critical, ok.warnings], [[], [], []]);
  const bad = E.inspect({ description: "Petite tache et un trou. Paiement par paypal svp, c'est une réplique." });
  assert.deepStrictEqual(bad.defects, ["tache", "trou"]);
  assert.ok(bad.critical.includes("replique") && bad.warnings.length === 1);
});
test("un défaut baisse la revente estimée", () => {
  assert.ok(run(mk(99, "Veste coupe vent", 12, { defects: ["tache"] })).resale < run(mk(99, "Veste coupe vent", 12)).resale);
});
test("ventes eBay : filtre les variantes et accessoires", () => {
  const rows = (title, price, n) => Array.from({ length: n }, (_, i) => ({ title, price: price + i, currency: "EUR" }));
  const s = E.summarizeSold("apple iphone 13", [...rows("Apple iPhone 13 128 Go noir", 250, 7),
    ...rows("Apple iPhone 13 Pro", 400, 7), ...rows("Coque Apple iPhone 13", 5, 7)]);
  assert.deepStrictEqual([s.n, s.median], [7, 253]);
  assert.strictEqual(E.summarizeSold("nike", rows("Nike", 10, 20)), null);
  const phone = mk(1, "iPhone 13 128 Go", 100, { brand: "Apple" });
  const r = E.evaluate(phone, E.buildIndex([]), { onlyBrands: "" }, { lookups: { a: s } });
  assert.strictEqual(r.verdict, "deal", JSON.stringify(r));
  const pro = E.evaluate({ ...phone, title: "iPhone 13 Pro" }, E.buildIndex([]), { onlyBrands: "" }, { lookups: { a: s } });
  assert.strictEqual(pro.verdict, "unknown");
});
test("reconnaît les écritures différentes", () => {
  const f = (t, brand = "Nike") => E.features({ title: t, brand, size: "" });
  assert.ok(E.similarity(f("AF1 blanche"), f("Air Force 1")) > 0.5);
  assert.strictEqual(f("Sweat Carhartt gris", "").brand, "carhartt");
});
test("calibration et mesure de fiabilité", () => {
  const journal = Object.fromEntries([1, 2, 3, 4, 5].map((i) => [i, { soldFor: 40, estimate: 50 }]));
  assert.strictEqual(E.calibration(journal), 0.8);
  assert.strictEqual(E.calibration({}), 1);
  const test20 = E.backtest(market.map((m) => ({ ...m, sold: true })));
  assert.ok(test20.n === 15 && test20.medianError < 0.15, JSON.stringify(test20));
});
test("la négation ne déborde pas sur la proposition suivante", () => {
  assert.deepStrictEqual(E.inspect({ description: "Jamais porté, petite tache. Il ne manque rien, easy to use." }).defects, ["tache"]);
});

const V = require("../extension/lib/vision.js");
const vec = (...v) => V.pack(v);
test("empreintes visuelles", () => {
  assert.ok(V.cosine(vec(1, 2, -3), vec(2, 4, -6)) > 0.99);
  assert.ok(Math.abs(V.cosine(vec(1, 0), vec(0, 1))) < 0.01);
});
test("les photos écartent un autre produit et rattrapent un titre vague", () => {
  const cheap = market.map((m) => ({ ...m, price: 10, id: `c${m.id}`, vector: vec(0, 1, 0) }));
  const same = market.map((m) => ({ ...m, vector: vec(1, 0, 0) }));
  const r = run(mk(99, "Veste coupe vent", 12, { vector: vec(1, 0, 0) }), [...cheap, ...same]);
  assert.ok(r.market > 35 && r.verdict === "deal" && r.examples.length === 4, JSON.stringify(r));
  const vague = run(mk(99, "Super article", 12, { vector: vec(1, 0, 0) }), same);
  assert.strictEqual(vague.verdict, "deal");
  assert.strictEqual(run(mk(99, "Super article", 12), same).verdict, "unknown");
});
test("une photo ressemblante ne contourne pas les règles de modèle", () => {
  const db = market.map((m) => ({ ...m, title: "iPhone 14", vector: vec(1, 0) }));
  assert.strictEqual(run(mk(99, "iPhone 13", 12, { vector: vec(1, 0) }), db).verdict, "unknown");
});
test("« pas le même produit » retire le comparable", () => {
  const r = run(mk(99, "Veste coupe vent", 12, { excluded: market.slice(0, 12).map((m) => m.id) }));
  assert.strictEqual(r.verdict, "unknown");
});

test("vêtements : types, matières, marques ignorées, points à vérifier", () => {
  const f = (t) => E.features(mk(1, t, 1));
  assert.strictEqual(E.similarity(f("Pull gris"), f("Sweat gris")), 0);
  assert.strictEqual(E.similarity(f("Veste cuir"), f("Veste simili cuir")), 0);
  assert.strictEqual(E.similarity(f("Veste cuir"), f("Veste")), 0);
  assert.strictEqual(E.evaluate(mk(99, "Veste", 2, { brand: "Shein" }), E.buildIndex([]), { onlyBrands: "" }).verdict, "rejected");
  assert.ok(E.checklist(mk(1, "Jean droit", 1))[0].includes("entrejambe"));
});

test("propose un prix de revente cohérent", () => {
  const r = run(mk(99, "Veste coupe vent", 12));
  const { quick, target, list } = r.sell;
  assert.ok(quick < target && target < list && target > 30 && list <= 42, JSON.stringify(r.sell));
  assert.strictEqual(run(mk(99, "Veste coupe vent", 12), []).sell, undefined);
});

test("seules les marques choisies sont évaluées", () => {
  const w = (brand, s) => E.wanted(mk(1, "Veste", 1, { brand }), s);
  for (const brand of ["Nike", "adidas Originals", "Air Jordan", "Polo Ralph Lauren", "Levi's", "Arc'teryx"]) assert.ok(w(brand), brand);
  for (const brand of ["Zara", "H&M", "Shein", ""]) assert.ok(!w(brand), brand);
  assert.ok(w("Zara", { onlyBrands: "" }));
  assert.strictEqual(run(mk(99, "Veste coupe vent", 5, { brand: "Zara" })).verdict, "other");
});

const Plan = require("../extension/lib/plan.js");
test("plan de chasse : combinaisons, rotation et priorité au rendement", () => {
  const list = Plan.searches("www.vinted.fr");
  assert.ok(list.length > 90 && new Set(list.map((q) => q.url)).size === list.length);
  assert.ok(list[1].url.includes("price_to=") && !list[0].url.includes("price_to"));
  const now = 1e9, q = (name, lastAt, hits = 0) => ({ name, lastAt, runs: 5, hits });
  const picked = Plan.pick([q("vide", now - 9e6), q("rentable", now - 6e6, 14), q("neuve"), q("trop tôt", now - 1000, 50)], now, 3, 3);
  assert.deepStrictEqual(picked.map((x) => x.name), ["neuve", "rentable", "vide"]);
});
test("les recherches à prix plafonné ne faussent pas la cote", () => {
  const cheap = market.map((m) => ({ ...m, id: `p${m.id}`, price: 8, capped: true }));
  assert.strictEqual(run(mk(99, "Veste coupe vent", 12), [...market, ...cheap]).market, run(mk(99, "Veste coupe vent", 12)).market);
});
