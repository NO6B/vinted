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
    references: "",      // une ligne par cible : "air max 90 = 55"
    minAlertScore: 55,
    pauseHours: "",      // ex. "23-8" : pas de surveillance la nuit
    telegramToken: "",
    telegramChat: "",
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
  const LUXURY = new Set(["gucci", "louis vuitton", "prada", "chanel", "dior", "balenciaga", "moncler", "canada goose",
    "hermes", "rolex", "saint laurent", "off white", "stone island", "jordan", "supreme", "ralph lauren"]);

  const TYPES = [
    "veste jacket blouson jacke giacca chaqueta", "manteau coat parka mantel", "doudoune puffer",
    "pull sweater sweat hoodie sweatshirt pullover", "tshirt tee maillot jersey", "chemise shirt hemd",
    "jean jeans", "pantalon pants jogging trousers hose", "short shorts", "robe dress kleid", "jupe skirt",
    "basket baskets sneakers chaussures shoes schuhe", "bottes bottines boots", "sac bag sacoche tasche",
    "casquette cap bonnet", "montre watch", "ceinture belt", "lunettes sunglasses", "portefeuille wallet",
    "echarpe foulard scarf",
  ].map((g) => g.split(" "));

  const RISK = [
    "replica", "replique", "contrefacon", "fake", "dupe", "inspire", "inspiration", "non authentique",
    "pas authentique", "pour pieces", "hs", "casse", "cassee", "ne fonctionne pas", "ne marche pas",
    "defectueux", "boite vide", "boite seule", "bloque icloud", "icloud lock", "for parts", "broken",
    "not working", "empty box", "box only", "defekt", "nachbau", "falso", "roto", "rotto", "recherche",
  ];

  const CONDITIONS = [
    [/neuf avec|new with tags|neu mit|nuovo con|nuevo con|nieuw met|nowy z|novo com/, 1.35],
    [/neuf|new without|neu ohne|nuovo|nuevo|nieuw|nowy|novo/, 1.2],
    [/tres bon|very good|sehr gut|muy bueno|ottime|heel goed|bardzo dobry|muito bom/, 1.0],
    [/satisf|zufrieden|discrete|redelijk|zadowal/, 0.62],
    [/bon|good|gut|bueno|buone|goed|dobry|bom/, 0.82],
  ];
  const conditionFactor = (c) => (CONDITIONS.find(([re]) => re.test(norm(c))) || [null, 0.95])[1];

  // Retire du titre les nombres qui ne sont pas des références produit.
  const clean = (title) => String(title || "").toLowerCase()
    .replace(/\d+\s?%/g, " ")
    .replace(/\d+(?:[.,]\d+)?\s?(?:€|£|\$|euros?\b|eur\b)/g, " ")
    .replace(/\b(?:taille|size|talla|pointure|gr\.)\s*:?\s*(?:\d+(?:[.,]\d)?|x{0,3}[sl]|m)(?![a-z0-9])/g, " ")
    .replace(/\b[wlt]\s?\d{2}\b/g, " ")
    .replace(/\b\d{1,3}\s?(?:ans|mois|years|months|cm)\b/g, " ")
    .replace(/(\d+)\s?(?:go|gb)\b/g, "$1go")
    .replace(/\bt[ -]shirt\b/g, "tshirt");

  function features(item) {
    const brand = norm(item.brand);
    const brandWords = new Set(brand.split(" "));
    const words = norm(clean(item.title)).split(" ").filter((w) => w && !brandWords.has(w));
    const tokens = new Set(words.filter((w) => w.length > 1 && !STOP.has(w)));
    const sizeWords = new Set(norm(item.size).split(" "));
    const models = [...new Set(words.filter((w) => /\d/.test(w) && !sizeWords.has(w)))].sort().join("|");
    // "plus porté" n'est pas une variante : elles ne comptent qu'avec une référence.
    const variants = models ? words.filter((w) => VARIANTS.has(w)).sort().join("|") : "";
    const accessory = words.filter((w) => ACCESSORIES.has(w) && !(w === "boite" && words.includes("avec"))).sort().join("|");
    const type = TYPES.findIndex((g) => g.some((w) => tokens.has(w)));
    const all = norm(`${item.title} ${item.size}`);
    const kids = /\b(enfant|bebe|kids|junior|garcon|\d+ ans|\d+ mois|\d+ years)\b/.test(all);
    const lot = /\b(lot|bundle|pack)\b/.test(all);
    return { brand, tokens, models, variants, accessory, type, kids, lot };
  }

  function similarity(a, b) {
    if (a.brand !== b.brand || a.kids !== b.kids || a.lot !== b.lot) return 0;
    if (a.models !== b.models || a.variants !== b.variants || a.accessory !== b.accessory) return 0;
    if (a.type !== -1 && b.type !== -1 && a.type !== b.type) return 0;
    let common = 0;
    for (const t of a.tokens) if (b.tokens.has(t)) common++;
    const union = a.tokens.size + b.tokens.size - common;
    let sim = union ? common / union : 0;
    // Sans marque, le type seul ne suffit pas.
    if (!a.brand) return sim >= 0.5 ? sim : 0;
    if (a.type !== -1 && a.type === b.type) sim = Math.max(sim, 0.3);
    if (a.models) sim = Math.max(sim, common ? 0.6 : 0);
    return sim;
  }

  // Cible saisie par l'utilisateur ; la plus précise l'emporte.
  function reference(item, f, text) {
    const haystack = ` ${norm(`${item.brand} ${item.title}`)} `;
    let best = null;
    for (const line of String(text || "").split("\n")) {
      const [key, value] = line.split("=");
      const price = parseFloat(String(value || "").replace(",", "."));
      const words = norm(key).split(" ").filter(Boolean);
      if (!words.length || !(price > 0) || !words.every((w) => haystack.includes(` ${w} `))) continue;
      const k = features({ title: key, brand: "", size: "" });
      if (k.accessory !== f.accessory || k.lot !== f.lot || k.kids !== f.kids || (f.models && k.variants !== f.variants)) continue;
      if (!best || words.length > best.words) best = { price, words: words.length, key: key.trim() };
    }
    return best;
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
    const factor = conditionFactor(item.condition);
    const target = reference(item, f, s.references);
    let market, resale, confidence, count = 0, sold = 0, low = null, high = null;

    if (target) {
      market = resale = target.price * factor;
      confidence = 0.9;
    } else {
      const seen = new Set();
      let comps = [];
      for (const c of index.get(`${item.currency}|${f.brand}`) || []) {
        if (c.item.id === item.id) continue;
        const sim = similarity(f, c.f);
        if (sim < 0.25) continue;
        const dup = `${norm(c.item.title)}|${c.item.price}|${norm(c.item.size)}|${!!c.item.sold}`;
        if (seen.has(dup)) continue; // republications
        seen.add(dup);
        const sameSize = item.size && norm(item.size) === norm(c.item.size) ? 1.3 : 1;
        // Toujours en vente après 10 jours : probablement trop cher.
        const stale = !c.item.sold && c.item.seenAt - (c.item.firstSeen || c.item.seenAt) > 10 * 864e5 ? 0.6 : 1;
        comps.push({
          value: c.item.price / conditionFactor(c.item.condition),
          weight: sim * sim * sameSize * stale * Math.pow(0.5, c.age / 21),
          sold: !!c.item.sold,
        });
      }
      if (comps.length) comps = trim(comps);
      count = comps.length;
      if (count < s.minComparables) {
        return { verdict: "unknown", score: 0, comparables: count,
          reasons: [`${count}/${s.minComparables} annonces comparables`] };
      }
      const soldComps = comps.filter((c) => c.sold), asking = comps.filter((c) => !c.sold);
      sold = soldComps.length;
      // Plus il y a de ventes réelles, moins les prix demandés comptent.
      const alpha = !asking.length ? 1 : sold >= 3 ? clamp(sold / 10) : 0;
      const soldBase = alpha ? weightedMedian(soldComps) : 0;
      const askBase = alpha < 1 ? weightedMedian(asking) : 0;
      const base = alpha * soldBase + (1 - alpha) * askBase;
      market = base * factor;
      resale = (alpha * soldBase + (1 - alpha) * askBase * (1 - s.negotiation)) * factor;
      const values = comps.map((c) => c.value).sort((a, b) => a - b);
      low = quantile(values, 0.25) * factor;
      high = quantile(values, 0.75) * factor;
      const dispersion = (high - low) / market;
      confidence = clamp(clamp(count / 20) * 0.5 + clamp(1 - dispersion) * 0.5 + alpha * 0.15);
    }

    const protection = item.total ?? item.price * 1.05 + 0.7;
    const cost = protection + s.shipping;
    const profit = resale - cost - s.resellCosts;
    const roi = profit / cost;
    const discount = 1 - item.price / market;
    // Prix article le plus haut qui respecte marge et rentabilité minimales.
    const maxCost = Math.min(resale - s.resellCosts - s.minProfit, (resale - s.resellCosts) / (1 + s.minRoi));
    const maxOffer = Math.max(0, Math.floor((maxCost - s.shipping - 0.7) / 1.05));

    let score = 100 * (0.4 * clamp(discount / 0.6) + 0.35 * clamp(profit / 30) + 0.25 * confidence);
    if (item.previousPrice > item.price) score = Math.min(100, score + 5);
    if (profit <= 0) score = Math.min(score, 20);
    const suspect = item.price < market * (LUXURY.has(f.brand) ? 0.4 : 0.25);
    if (suspect) score *= 0.55;

    const deal = profit >= s.minProfit && roi >= s.minRoi && confidence >= s.minConfidence;
    const reasons = [
      target ? `Ta référence « ${target.key} » : ${round(market)}`
        : `Cote ≈ ${round(market)} (${count} comparables dont ${sold} vendus)`,
      `Coût total ≈ ${round(cost)}, revente prudente ≈ ${round(resale)}`,
      `Prix article maximal conseillé : ${maxOffer}`,
    ];
    if (item.previousPrice > item.price) reasons.push(`Prix en baisse : ${item.previousPrice} → ${item.price}`);
    if (suspect) reasons.push("Prix anormalement bas : vérifier authenticité et état");

    return {
      verdict: deal ? (suspect ? "suspect" : "deal") : "normal",
      score: Math.round(score), market: round(market), profit: round(profit), roi: round(roi),
      low: low && round(low), high: high && round(high), maxOffer, sold,
      confidence: round(confidence), comparables: count, reasons,
    };
  }

  const api = { DEFAULTS, evaluate, buildIndex, features, similarity, conditionFactor, norm };
  root.VDHEngine = api;
  if (typeof module !== "undefined") module.exports = api;
})(globalThis);
