// Moteur d'évaluation : comparables similaires -> médiane pondérée robuste
// -> valeur estimée -> marge nette -> score 0-100.
(function (root) {
  const DEFAULTS = {
    minProfit: 8,        // marge nette minimale
    minRoi: 0.35,        // marge / coût
    minComparables: 6,
    minConfidence: 0.35,
    negotiation: 0.12,   // les prix affichés sont supérieurs aux prix de vente
    shipping: 3,         // port payé à l'achat (estimation)
    resellCosts: 0,      // emballage, nettoyage...
    excludeWords: "",
    discordWebhook: "",
    anthropicKey: "",
    aiModel: "claude-haiku-5-5",
  };

  const norm = (s) => String(s || "").toLowerCase().normalize("NFD")
    .replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9ł]+/g, " ").trim();

  const STOP = new Set(("de la le les un une des du et en a au aux pour avec sans tres bon etat neuf neuve " +
    "taille homme femme enfant garcon fille vintage original authentique the and for with new used size " +
    "marque couleur noir noire blanc blanche bleu bleue rouge vert verte gris grise rose beige marron " +
    "black white blue red green grey pink brown xs s m l xl xxl").split(" "));

  // Variantes qui changent le prix : elles doivent correspondre exactement.
  const VARIANTS = new Set(["pro", "max", "plus", "mini", "ultra", "lite", "oled", "gtx", "premium"]);
  const ACCESSORIES = new Set(["coque", "etui", "housse", "boite", "chargeur", "cable", "lacets", "semelle", "notice", "dustbag"]);

  const TYPES = [
    "veste jacket blouson", "manteau coat parka", "doudoune puffer", "pull sweater sweat hoodie sweatshirt",
    "tshirt tee maillot jersey", "chemise shirt", "jean jeans", "pantalon pants jogging", "short shorts",
    "robe dress", "jupe skirt", "basket baskets sneakers chaussures shoes", "bottes bottines boots",
    "sac bag sacoche", "casquette cap bonnet", "montre watch", "ceinture belt", "lunettes sunglasses",
    "portefeuille wallet", "echarpe foulard scarf",
  ].map((g) => g.split(" "));

  const RISK = [
    "replica", "replique", "contrefacon", "fake", "dupe", "inspire", "inspiration", "non authentique",
    "pas authentique", "pour pieces", "hs", "casse", "cassee", "ne fonctionne pas", "ne marche pas",
    "defectueux", "boite vide", "boite seule", "bloque icloud",
  ];

  const CONDITIONS = [
    [/neuf avec|new with tags|neu mit|nuovo con|nuevo con/, 1.35],
    [/neuf|new without|neu ohne|nuovo|nuevo/, 1.2],
    [/tres bon|very good|sehr gut|muy bueno|ottime/, 1.0],
    [/satisf|zufrieden|discrete/, 0.62],
    [/bon|good|gut|bueno|buone/, 0.82],
  ];
  const conditionFactor = (c) => (CONDITIONS.find(([re]) => re.test(norm(c))) || [null, 0.95])[1];

  function features(item) {
    const brand = norm(item.brand);
    const brandWords = new Set(brand.split(" "));
    const words = norm(item.title).replace(/\bt shirt\b/g, "tshirt").split(" ")
      .filter((w) => w && !brandWords.has(w));
    const tokens = new Set(words.filter((w) => w.length > 1 && !STOP.has(w)));
    // Références (501, 13, 128go...) sans la taille annoncée.
    const sizeWords = new Set(norm(item.size).split(" "));
    const models = words.filter((w) => /\d/.test(w) && !sizeWords.has(w)).sort().join("|");
    const variants = words.filter((w) => VARIANTS.has(w)).sort().join("|");
    const accessory = words.filter((w) => ACCESSORIES.has(w) && !(w === "boite" && words.includes("avec"))).sort().join("|");
    const type = TYPES.findIndex((g) => g.some((w) => tokens.has(w)));
    return { brand, tokens, models, variants, accessory, type };
  }

  function similarity(a, b) {
    if (a.brand !== b.brand) return 0;
    if (a.models !== b.models || a.variants !== b.variants || a.accessory !== b.accessory) return 0;
    if (a.type !== -1 && b.type !== -1 && a.type !== b.type) return 0;
    let common = 0;
    for (const t of a.tokens) if (b.tokens.has(t)) common++;
    const union = a.tokens.size + b.tokens.size - common;
    let sim = union ? common / union : 0;
    if (a.type !== -1 && a.type === b.type) sim = Math.max(sim, 0.3);
    if (a.models) sim = Math.max(sim, common ? 0.6 : 0);
    return sim;
  }

  function quantile(sorted, q) {
    const pos = (sorted.length - 1) * q, lo = Math.floor(pos), hi = Math.ceil(pos);
    return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
  }

  function weightedMedian(list) {
    const s = [...list].sort((x, y) => x.value - y.value);
    const half = s.reduce((n, x) => n + x.weight, 0) / 2;
    let acc = 0;
    for (const x of s) { acc += x.weight; if (acc >= half) return x.value; }
    return s[s.length - 1].value;
  }

  // Supprime les prix aberrants (écart absolu médian).
  function trim(list) {
    const values = list.map((x) => x.value).sort((a, b) => a - b);
    const med = quantile(values, 0.5);
    const mad = quantile(values.map((v) => Math.abs(v - med)).sort((a, b) => a - b), 0.5);
    const limit = Math.max(3 * 1.4826 * mad, med * 0.5);
    return list.filter((x) => Math.abs(x.value - med) <= limit);
  }

  function riskWords(title, extra) {
    const t = ` ${norm(title)} `;
    const custom = String(extra || "").split(",").map(norm).filter(Boolean);
    return [...RISK, ...custom].filter((w) => t.includes(` ${w} `));
  }

  const clamp = (x) => Math.max(0, Math.min(1, x));
  const round = (x) => Math.round(x * 100) / 100;

  // Prépare une fois l'index des comparables (par devise et marque).
  function buildIndex(database, settings = {}, now = Date.now()) {
    const index = new Map();
    for (const item of database) {
      if (riskWords(item.title, settings.excludeWords).length) continue;
      const f = features(item), key = `${item.currency}|${f.brand}`;
      if (!index.has(key)) index.set(key, []);
      index.get(key).push({ item, f, age: (now - (item.seenAt || now)) / 864e5 });
    }
    return index;
  }

  function evaluate(item, index, userSettings = {}) {
    const s = { ...DEFAULTS, ...userSettings };
    const risks = riskWords(item.title, s.excludeWords);
    if (risks.length) return { verdict: "rejected", score: 0, reasons: [`Mots à risque : ${risks.join(", ")}`] };

    const f = features(item);
    const seen = new Set();
    let comps = [];
    for (const c of index.get(`${item.currency}|${f.brand}`) || []) {
      if (c.item.id === item.id) continue;
      const sim = similarity(f, c.f);
      if (sim < 0.25) continue;
      const dup = `${norm(c.item.title)}|${c.item.price}|${norm(c.item.size)}`;
      if (seen.has(dup)) continue; // republications
      seen.add(dup);
      const sameSize = item.size && norm(item.size) === norm(c.item.size) ? 1.3 : 1;
      comps.push({
        value: c.item.price / conditionFactor(c.item.condition),
        weight: sim * sim * sameSize * Math.pow(0.5, c.age / 21),
      });
    }
    if (comps.length) comps = trim(comps);
    if (comps.length < s.minComparables) {
      return { verdict: "unknown", score: 0, comparables: comps.length,
        reasons: [`${comps.length}/${s.minComparables} annonces comparables`] };
    }

    const base = weightedMedian(comps);
    const values = comps.map((c) => c.value).sort((a, b) => a - b);
    const dispersion = (quantile(values, 0.75) - quantile(values, 0.25)) / base;
    const confidence = clamp(comps.length / 20) * 0.5 + clamp(1 - dispersion) * 0.5;

    const market = base * conditionFactor(item.condition);
    const resale = market * (1 - s.negotiation);
    const protection = item.total ?? item.price * 1.05 + 0.7;
    const cost = protection + s.shipping;
    const profit = resale - cost - s.resellCosts;
    const roi = profit / cost;
    const discount = 1 - item.price / market;

    let score = 100 * (0.4 * clamp(discount / 0.6) + 0.35 * clamp(profit / 30) + 0.25 * confidence);
    if (profit <= 0) score = Math.min(score, 20);
    const suspect = item.price < market * 0.25;
    if (suspect) score *= 0.55;

    const deal = profit >= s.minProfit && roi >= s.minRoi && confidence >= s.minConfidence;
    const reasons = [
      `Cote ≈ ${round(market)} (${comps.length} comparables)`,
      `Coût total ≈ ${round(cost)}, revente prudente ≈ ${round(resale)}`,
    ];
    if (suspect) reasons.push("Prix anormalement bas : vérifier authenticité et état");

    return {
      verdict: deal ? (suspect ? "suspect" : "deal") : "normal",
      score: Math.round(score), market: round(market), profit: round(profit), roi: round(roi),
      confidence: round(confidence), comparables: comps.length, reasons,
    };
  }

  const api = { DEFAULTS, evaluate, buildIndex, features, similarity, conditionFactor, norm };
  root.VDHEngine = api;
  if (typeof module !== "undefined") module.exports = api;
})(globalThis);
