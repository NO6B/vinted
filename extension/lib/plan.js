// Plan de chasse : quelles recherches créer et laquelle lancer ensuite.
(function (root) {
  const BRANDS = {
    nike: ["veste", "sweat", "jogging", "tshirt", "baskets"],
    adidas: ["veste", "sweat", "jogging", "tshirt", "baskets"],
    jordan: ["baskets", "sweat"],
    carhartt: ["veste", "pantalon", "sweat", "tshirt"],
    "ralph lauren": ["pull", "chemise", "veste", "polo", "sweat"],
    "the north face": ["doudoune", "veste", "sweat"],
    lacoste: ["sweat", "polo", "pull", "veste"],
    "tommy hilfiger": ["pull", "veste", "sweat"],
    "stone island": ["pull", "veste", "sweat"],
    moncler: ["doudoune", "veste"],
    levis: ["jean", "veste"],
    "new balance": ["baskets"],
    asics: ["baskets"],
    salomon: ["baskets", "veste"],
    patagonia: ["polaire", "veste"],
    columbia: ["polaire", "veste"],
    stussy: ["sweat", "tshirt"],
    burberry: ["chemise", "veste"],
  };
  // Prix maximum des recherches « chasse ».
  const CAPS = { veste: 30, doudoune: 50, sweat: 20, pull: 20, jogging: 18, pantalon: 20, jean: 20, chemise: 15,
    polo: 12, tshirt: 10, polaire: 22, baskets: 35 };
  const PREMIUM = { moncler: 4, "stone island": 3, burberry: 2 };

  // Pour chaque combinaison : une recherche « cote » (tous prix) puis une « chasse » (prix plafonné).
  function searches(domain) {
    const list = [];
    const types = Math.max(...Object.values(BRANDS).map((t) => t.length));
    for (let i = 0; i < types; i++) { // toutes les marques passent avant le 2e vêtement
      for (const [brand, wanted] of Object.entries(BRANDS)) {
        if (!wanted[i]) continue;
        const query = `${brand} ${wanted[i]}`;
        const url = new URL(`https://${domain}/catalog`);
        url.searchParams.set("search_text", query);
        list.push({ name: query, url: url.href, minutes: 30 });
        const cap = CAPS[wanted[i]] * (PREMIUM[brand] || 1);
        url.searchParams.set("price_to", cap);
        list.push({ name: `${query} ≤ ${cap}`, url: url.href, minutes: 10 });
      }
    }
    return list;
  }

  // Jamais lancée d'abord ; ensuite, l'attente pondérée par le rendement en affaires.
  function priority(search, now) {
    if (!search.lastAt) return Infinity;
    const yieldRate = (search.hits || 0) / ((search.runs || 0) + 2);
    return (now - search.lastAt) * (1 + Math.min(4, yieldRate));
  }

  function pick(list, now, limit, minMinutes) {
    return list.filter((q) => now - (q.lastAt || 0) > minMinutes * 60e3)
      .map((q, i) => ({ q, i, p: priority(q, now) }))
      .sort((a, b) => (a.p === b.p ? a.i - b.i : b.p - a.p))
      .slice(0, limit).map((x) => x.q);
  }

  const api = { searches, pick, priority };
  root.VDHPlan = api;
  if (typeof module !== "undefined") module.exports = api;
})(globalThis);
