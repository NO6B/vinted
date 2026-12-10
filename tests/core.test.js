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
  const s = { references: "iphone 13 = 250" };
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
