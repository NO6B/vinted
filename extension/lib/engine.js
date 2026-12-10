// Moteur d'évaluation : comparables similaires -> médiane pondérée robuste
// -> valeur estimée -> marge nette -> score 0-100.
(function (root) {
  const Vision = root.VDHVision || require("./vision.js");
  const DEFAULTS = {
    visionEnabled: false,
    visualMin: 0.35,     // en dessous : photos de produits différents
    visualMatch: 0.65,   // au-dessus : comparable même si le titre est vague
    minProfit: 8,        // marge nette minimale
    minRoi: 0.35,        // marge / coût
    minComparables: 6,
    minConfidence: 0.35,
    negotiation: 0.12,   // les prix affichés sont supérieurs aux prix de vente
    shipping: 3,         // port payé à l'achat (estimation)
    resellCosts: 0,      // emballage, nettoyage...
    domain: "www.vinted.fr",
    excludeWords: "",
    // Seules ces marques sont évaluées ; vide = toutes les marques.
    onlyBrands: "nike, jordan, adidas, new balance, puma, asics, salomon, the north face, carhartt, ralph lauren, lacoste, " +
      "tommy hilfiger, stone island, moncler, napapijri, columbia, patagonia, arc teryx, levis, dickies, stussy, champion, " +
      "fred perry, burberry, barbour, hugo boss, calvin klein",
    ignoredBrands: "shein, primark, kiabi, in extenso, gemo", // revente rarement rentable
    references: "",      // une ligne par cible : "air max 90 = 55"
    minAlertScore: 55,
    pauseHours: "",      // ex. "23-8" : pas de surveillance la nuit
    ebayFactor: 0.85,    // un prix eBay vaut en général plus qu'un prix Vinted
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

  // L'ordre compte : les expressions les plus précises d'abord.
  const TYPES = [
    "doudoune puffer", "manteau coat parka mantel trench caban", "veste jacket blouson jacke giacca chaqueta bomber windbreaker",
    "gilet vest cardigan", "hoodie sweat sweatshirt", "pull pullover sweater jumper", "polo", "maillot jersey",
    "tshirt tee debardeur", "chemise shirt hemd surchemise blouse", "jean jeans", "jogging survetement joggers",
    "pantalon pants trousers hose chino cargo", "short shorts bermuda", "robe dress kleid", "jupe skirt", "polaire fleece",
    "ensemble tracksuit", "basket baskets sneakers chaussures shoes schuhe", "bottes bottines boots", "sac bag sacoche tasche",
    "casquette cap bonnet", "montre watch", "ceinture belt", "lunettes sunglasses", "portefeuille wallet",
    "echarpe foulard scarf",
  ].map((g) => g.split(" "));

  // Matières qui changent fortement le prix : elles doivent correspondre.
  const MATERIALS = [
    ["simili", /\b(simili|faux cuir|faux leather|synthetique cuir)\b/], ["cuir", /\b(cuir|leather|leder)\b/],
    ["daim", /\b(daim|suede)\b/], ["cachemire", /\b(cachemire|cashmere)\b/], ["soie", /\b(soie|silk)\b/],
    ["goretex", /\b(gore tex|goretex)\b/],
  ];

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

  // Une même référence s'écrit de plusieurs façons.
  const ALIASES = [
    [/\baf ?1\b|\bairforce\b/g, "air force 1"], [/\baj ?(\d{1,2})\b/g, "jordan $1"], [/\bairmax\b/g, "air max"],
    [/\bps([345])\b/g, "playstation $1"], [/\btnf\b/g, "the north face"], [/\blevi ?['’ ] ?s\b/g, "levis"],
    [/\biphone(\d)/g, "iphone $1"], [/\bnb ?(\d{3,4})\b/g, "new balance $1"],
  ];
  const alias = (s) => ALIASES.reduce((out, [re, to]) => out.replace(re, to), String(s || "").toLowerCase());
  const BRANDS = ["nike", "adidas", "jordan", "new balance", "the north face", "carhartt", "levis", "ralph lauren",
    "lacoste", "stone island", "moncler", "apple", "samsung", "sony", "nintendo", "lego", "zara", "asics", "salomon",
    "patagonia", "arc teryx", "stussy", "dickies", "champion", "fred perry", "burberry", "tommy hilfiger", "barbour",
    "sandro", "maje", "diesel", "corteiz", "napapijri", "columbia", "gucci", "louis vuitton", "prada", "dior", "chanel"];

  // Retire du titre les nombres qui ne sont pas des références produit.
  const clean = (title) => alias(title)
    .replace(/\d+\s?%/g, " ")
    .replace(/\d+(?:[.,]\d+)?\s?(?:€|£|\$|euros?\b|eur\b)/g, " ")
    .replace(/\b(?:taille|size|talla|pointure|gr\.)\s*:?\s*(?:\d+(?:[.,]\d)?|x{0,3}[sl]|m)(?![a-z0-9])/g, " ")
    .replace(/\b[wlt]\s?\d{2}\b/g, " ")
    .replace(/\b\d{1,3}\s?(?:ans|mois|years|months|cm)\b/g, " ")
    .replace(/(\d+)\s?(?:go|gb)\b/g, "$1go")
    .replace(/\bt[ -]shirt\b/g, "tshirt");

  // Mémorisé : la même annonce est analysée des milliers de fois.
  const memo = new Map();
  function features(item) {
    const key = `${item.title}\u0000${item.brand}\u0000${item.size}`;
    let f = memo.get(key);
    if (!f) {
      if (memo.size > 40000) memo.clear();
      memo.set(key, (f = analyse(item)));
    }
    return f;
  }

  function analyse(item) {
    // Marque absente : on la cherche dans le titre.
    const brand = norm(item.brand) || BRANDS.find((b) => ` ${norm(clean(item.title))} `.includes(` ${b} `)) || "";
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
    const material = (MATERIALS.find(([, re]) => re.test(all)) || [""])[0];
    return { brand, tokens, models, variants, accessory, type, kids, lot, material };
  }

  // Règles strictes : aucune ressemblance de photo ne les contourne.
  const compatible = (a, b) => a.brand === b.brand && a.kids === b.kids && a.lot === b.lot
    && a.models === b.models && a.variants === b.variants && a.accessory === b.accessory && a.material === b.material
    && (a.type === -1 || b.type === -1 || a.type === b.type);

  function similarity(a, b) {
    if (!compatible(a, b)) return 0;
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
      // Une recherche à prix plafonné ne montre que le bas du marché : elle fausserait la cote.
      if (item.capped && !item.sold) continue;
      if (riskWords(item.title, settings.excludeWords).length) continue;
      const f = features(item), key = `${item.currency}|${f.brand}`;
      if (!index.has(key)) index.set(key, []);
      index.get(key).push({ item, f, age: (now - (item.seenAt || now)) / 864e5 });
    }
    return index;
  }

  // Mots les plus identifiants d'une annonce, pour chercher ses ventes ailleurs.
  function searchQuery(item) {
    const brand = norm(item.brand);
    const words = norm(clean(item.title)).split(" ").filter((w) => w && (/\d/.test(w) || (w.length > 1 && !STOP.has(w))));
    const sizeWords = new Set(norm(item.size).split(" "));
    const kept = words.filter((w) => !sizeWords.has(w) && !brand.split(" ").includes(w));
    return [brand, ...[...new Set(kept)].slice(0, 4)].filter(Boolean).join(" ");
  }

  const contains = (text, words) => words.every((w) => ` ${text} `.includes(` ${w} `));
  const signature = (f) => [f.variants, f.accessory, f.kids, f.lot].join("/");

  // Résume une page « objets vendus » ; null si les données sont trop maigres ou disparates.
  function summarizeSold(query, rows, now = Date.now()) {
    const q = features({ title: query, brand: "", size: "" });
    const words = norm(clean(query)).split(" ").filter(Boolean);
    if (words.length < 2 || (!q.models && words.length < 3)) return null;
    const currency = rows[0]?.currency;
    let kept = rows.filter((r) => {
      if (r.currency !== currency || riskWords(r.title).length) return false;
      const text = norm(clean(r.title));
      const f = features({ title: r.title, brand: "", size: "" });
      const matched = words.filter((w) => contains(text, [w])).length;
      return matched >= Math.ceil(words.length * 0.75) && contains(text, q.models.split("|").filter(Boolean))
        && f.accessory === q.accessory && f.lot === q.lot && f.kids === q.kids
        && contains(text, q.variants.split("|").filter(Boolean))
        && ![...VARIANTS].some((v) => contains(text, [v]) && !words.includes(v));
    }).map((r) => ({ value: r.price, weight: 1 }));
    if (kept.length) kept = trim(kept);
    if (kept.length < 5) return null;
    const values = kept.map((k) => k.value).sort((a, b) => a - b);
    const median = quantile(values, 0.5);
    if ((quantile(values, 0.75) - quantile(values, 0.25)) / median > 0.8) return null;
    return { query: words.join(" "), median: round(median), n: kept.length, currency, date: now };
  }

  function findLookup(item, f, lookups, now = Date.now()) {
    const text = norm(clean(`${item.brand} ${item.title}`));
    return Object.values(lookups || {})
      .filter((l) => l.currency === item.currency && now - l.date < 30 * 864e5)
      .filter((l) => {
        const q = features({ title: l.query, brand: "", size: "" });
        return contains(text, l.query.split(" ")) && signature(q) === signature({ ...f, variants: q.models ? f.variants : q.variants });
      })
      .sort((a, b) => b.query.length - a.query.length)[0] || null;
  }

  const DEFECTS = ["tache", "taches", "tachee", "trou", "trous", "troue", "dechire", "dechirure", "accroc", "bouloche",
    "bouloches", "rayure", "rayures", "raye", "fissure", "fele", "decolore", "jauni", "abime", "abimee", "usure",
    "usee", "retreci", "decousu", "decousue", "aureole", "aureoles", "pilling", "manque", "manquant", "repare", "odeur", "stain", "stains", "hole", "scratch", "scratches", "damaged", "flaw"];
  const SCAM = ["paypal", "virement", "whatsapp", "western union", "hors vinted", "en dehors de vinted",
    "telegram", "snapchat", "mandat", "paiement direct"];
  const NEGATIONS = new Set(["aucun", "aucune", "pas", "sans", "ni", "no", "not", "without", "jamais", "zero"]);

  // Cherche un mot, sauf s'il est nié juste avant (« aucune tache », « pas de trou »).
  function affirmed(text, term) {
    const words = text.split(" "), parts = term.split(" ");
    return words.some((_, i) => parts.every((p, j) => words[i + j] === p)
      && !words.slice(Math.max(0, i - 3), i).some((w) => NEGATIONS.has(w)));
  }

  function inspect({ title = "", description = "", seller = null }) {
    // Par proposition : « pas porté, petite tache » ne doit pas nier la tache.
    const clauses = `${title}. ${description}`.split(/[.,;!?\n]|\bmais\b/i)
      .map((c) => norm(c).replace(/ne manque rien|rien ne manque/g, ""));
    const said = (w) => clauses.some((c) => affirmed(c, w));
    const critical = RISK.filter((w) => w !== "recherche" && said(w));
    const defects = DEFECTS.filter(said);
    const warnings = SCAM.filter(said).map((w) => `Mention « ${w} » : ne paie jamais hors de Vinted`);
    if (seller && seller.reviews === 0) warnings.push("Vendeur sans aucun avis");
    else if (seller && seller.rating && seller.rating < 4.5) warnings.push(`Note vendeur faible : ${seller.rating}/5`);
    if (description.trim().length < 25) warnings.push("Description très courte : demande des photos des défauts et étiquettes");
    return { critical, defects, warnings };
  }

  // Mesure réelle : à quel point la cote retrouve le prix des articles vendus.
  function backtest(database, settings = {}) {
    const index = buildIndex(database, settings);
    const errors = [];
    for (const item of database.filter((i) => i.sold).slice(0, 300)) {
      const r = evaluate(item, index, { ...settings, references: "" });
      if (r.market) errors.push(Math.abs(r.market - item.price) / item.price);
    }
    errors.sort((a, b) => a - b);
    return { n: errors.length, medianError: errors.length ? round(quantile(errors, 0.5)) : null };
  }

  // Corrige les estimations d'après les reventes réellement encaissées.
  function calibration(journal) {
    const ratios = Object.values(journal || {}).filter((j) => j.soldFor > 0 && j.estimate > 0)
      .map((j) => j.soldFor / j.estimate).sort((a, b) => a - b);
    return ratios.length < 5 ? 1 : round(Math.max(0.6, Math.min(1.2, quantile(ratios, 0.5))));
  }

  const CHECKS = {
    default: ["Étiquettes (marque, taille, composition)", "Taches au col, aux poignets et aux aisselles", "Mesures à plat"],
    jacket: ["Fermeture éclair et boutons-pression", "Étiquettes intérieures et logo cousu", "Taches au col et aux poignets", "Doublure"],
    knit: ["Bouloches, trous de mites, mailles tirées", "Composition sur l'étiquette", "Col et poignets non détendus", "Mesures à plat"],
    denim: ["Usure à l'entrejambe", "Ourlet raccourci ou non", "Tour de taille et longueur mesurés", "Étiquette et rivets"],
    shoes: ["Usure des semelles et talons", "Intérieur et étiquette de taille", "Coutures et colle", "Odeur"],
  };
  // Points à contrôler avant d'acheter, selon le vêtement.
  function checklist(item) {
    const words = TYPES[features(item).type] || [];
    const kind = ["doudoune", "manteau", "veste"].includes(words[0]) ? "jacket"
      : ["gilet", "hoodie", "pull"].includes(words[0]) ? "knit"
      : ["jean", "pantalon", "jogging"].includes(words[0]) ? "denim"
      : ["basket", "bottes"].includes(words[0]) ? "shoes" : "default";
    return CHECKS[kind];
  }

  // La marque fait-elle partie de la liste choisie ? (« Adidas Originals » compte pour Adidas.)
  function wanted(item, userSettings = {}) {
    const list = String(userSettings.onlyBrands ?? DEFAULTS.onlyBrands).split(",").map((b) => norm(alias(b))).filter(Boolean);
    if (!list.length) return true;
    const brand = ` ${norm(alias(features(item).brand))} `;
    return list.some((b) => brand.includes(` ${b} `));
  }

  function evaluate(item, index, userSettings = {}, extra = {}) {
    const s = { ...DEFAULTS, ...userSettings };
    if (!wanted(item, s)) return { verdict: "other", score: 0, reasons: [`Hors de tes marques : ${item.brand || "sans marque"}`] };
    const risks = [...new Set([...riskWords(item.title, s.excludeWords), ...(item.critical || [])])];
    if (risks.length) return { verdict: "rejected", score: 0, reasons: [`Mots à risque : ${risks.join(", ")}`] };

    const f = features(item);
    if (String(s.ignoredBrands).split(",").map(norm).filter(Boolean).includes(f.brand)) {
      return { verdict: "rejected", score: 0, reasons: [`Marque ignorée : ${item.brand}`] };
    }
    const factor = conditionFactor(item.condition);
    const target = reference(item, f, s.references);
    let market, resale, confidence, count = 0, sold = 0, low = null, high = null, examples = [], photos = 0;

    const lookup = target ? null : findLookup(item, f, extra.lookups);
    const external = lookup ? lookup.median * s.ebayFactor * factor : 0;

    if (target) {
      market = resale = target.price * factor;
      confidence = 0.9;
    } else {
      const seen = new Set();
      let comps = [];
      for (const c of index.get(`${item.currency}|${f.brand}`) || []) {
        if (c.item.id === item.id) continue;
        if (item.excluded?.includes(c.item.id)) continue; // « pas le même produit »
        let sim = similarity(f, c.f);
        const visual = item.vector && c.item.vector ? Vision.cosine(item.vector, c.item.vector) : null;
        if (visual !== null) {
          if (visual >= s.visualMatch && compatible(f, c.f)) sim = Math.max(sim, 0.35);
          else if (visual < s.visualMin && !f.models) continue;
        }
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
          sold: !!c.item.sold, ref: c.item, visual,
        });
        // La ressemblance des photos pèse sur la médiane (×0,5 à ×2).
        if (visual !== null) comps[comps.length - 1].weight *= 0.5 + 1.5 * clamp((visual - s.visualMin) / (1 - s.visualMin));
      }
      if (comps.length) comps = trim(comps);
      count = comps.length;
      photos = comps.filter((c) => c.visual !== null).length;
      examples = [...comps].sort((a, b) => b.weight - a.weight).slice(0, 4)
        .map(({ ref }) => ({ id: ref.id, url: ref.url, image: ref.image, price: ref.price, sold: !!ref.sold }));
      if (count < s.minComparables && !lookup) {
        return { verdict: "unknown", score: 0, comparables: count,
          reasons: [`${count}/${s.minComparables} annonces comparables`] };
      }
      if (count < s.minComparables) {
        market = resale = external;
        confidence = clamp(0.4 + lookup.n / 100);
      } else {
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
      if (lookup) { // deux sources indépendantes : moyenne, confiance selon leur accord
        const gap = Math.abs(external - market) / market;
        market = (market + external) / 2;
        resale = (resale + external) / 2;
        confidence = clamp(confidence + (gap < 0.2 ? 0.15 : gap > 0.5 ? -0.25 : 0));
      }
      }
    }

    const defects = item.defects || [];
    resale *= (extra.calibration || 1) * (1 - Math.min(0.4, defects.length * 0.12));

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

    // Prix de revente : visé, vente rapide (bas du marché), et à afficher avec marge de négociation.
    const quick = resale * (low && low < market ? Math.max(0.7, Math.min(0.95, low / market)) : 0.85);
    const sell = { quick: Math.floor(quick), target: Math.round(resale), list: Math.ceil(resale / (1 - s.negotiation)) };

    const deal = profit >= s.minProfit && roi >= s.minRoi && confidence >= s.minConfidence;
    const reasons = [
      target ? `Ta référence « ${target.key} » : ${round(market)}`
        : `Cote ≈ ${round(market)} (${count} comparables dont ${sold} vendus)`,
      `Coût total à l'achat ≈ ${round(cost)}`,
      `Prix article maximal conseillé : ${maxOffer}`,
    ];
    if (item.previousPrice > item.price) reasons.push(`Prix en baisse : ${item.previousPrice} → ${item.price}`);
    if (photos) reasons.push(`Photos comparées sur ${photos} annonces`);
    if (lookup) reasons.push(`eBay vendus « ${lookup.query} » : médiane ${lookup.median} sur ${lookup.n} ventes`);
    if (defects.length) reasons.push(`Défauts signalés : ${defects.join(", ")}`);
    if (extra.calibration && extra.calibration !== 1) reasons.push(`Calibré sur tes reventes : ×${extra.calibration}`);
    if (suspect) reasons.push("Prix anormalement bas : vérifier authenticité et état");

    return {
      verdict: deal ? (suspect ? "suspect" : "deal") : "normal",
      score: Math.round(score), market: round(market), profit: round(profit), roi: round(roi),
      low: low && round(low), high: high && round(high), maxOffer, sold,
      sell, resale: round(resale), cost: round(cost), ebay: lookup ? lookup.n : 0,
      confidence: round(confidence), comparables: count, reasons, examples,
    };
  }

  const api = { DEFAULTS, evaluate, wanted, checklist, searchQuery, summarizeSold, inspect, backtest, calibration, buildIndex, features, similarity, conditionFactor, norm };
  root.VDHEngine = api;
  if (typeof module !== "undefined") module.exports = api;
})(globalThis);
