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
