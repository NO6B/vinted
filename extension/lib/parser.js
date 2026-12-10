// Lecture d'une carte d'annonce. Volontairement tolérant : on ne dépend pas
// des classes CSS de Vinted, seulement du lien /items/<id> et du texte.
(function (root) {
  const LABELS = {
    brand: "marque|brand|marke|marca|merk",
    condition: "état|etat|condition|zustand|estado|condizioni|staat|stan",
    size: "taille|size|größe|talla|taglia|maat|tamanho|rozmiar",
  };
  const ANY_LABEL = Object.values(LABELS).join("|");
  const PRICE = /(?:([€£$])\s?(\d+(?:[.,]\d{1,2})?))|(?:(\d{1,3}(?:[   ]\d{3})+|\d+)([.,]\d{1,2})?\s?(€|£|\$|zł|EUR|GBP|PLN))/g;
  const CURRENCY = { "€": "EUR", "£": "GBP", "$": "USD", "zł": "PLN" };

  function prices(text) {
    return [...String(text || "").matchAll(PRICE)].map((m) => {
      const raw = m[2] || m[3].replace(/\s/g, "") + (m[4] || "");
      const symbol = m[1] || m[5];
      return { amount: parseFloat(raw.replace(",", ".")), currency: CURRENCY[symbol] || symbol };
    });
  }

  function field(text, key) {
    const m = String(text || "").match(new RegExp(`(?:^|,\\s*)(?:${LABELS[key]})\\s*:\\s*([^,]+)`, "i"));
    return m ? m[1].trim() : "";
  }

  function itemId(href) {
    const m = String(href || "").match(/\/items\/(\d+)/);
    return m ? m[1] : null;
  }

  // raw = { href, label (attribut title/alt), priceText, text, image }
  function parseCard(raw) {
    const id = itemId(raw.href);
    if (!id) return null;
    const label = raw.label || "";
    const cut = label.search(new RegExp(`,\\s*(?:${ANY_LABEL})\\s*:`, "i"));
    let title = cut >= 0 ? label.slice(0, cut) : label.split(PRICE)[0] || "";
    title = title.replace(/[\s,;:-]+$/, "").trim();

    // Priorité aux zones de prix : un titre peut contenir "neuf 120€".
    let found = prices(raw.priceText);
    if (!found.length && cut >= 0) found = prices(label.slice(cut));
    if (!found.length) found = prices(raw.text);
    if (!found.length || !(found[0].amount > 0)) return null;

    const price = found[0].amount;
    const total = found.slice(1).find((p) => p.amount > price && p.amount <= price * 1.5 + 5);
    const brand = field(label, "brand");
    if (!title) title = brand;
    if (!title) return null;

    return {
      id, title, brand, price,
      total: total ? total.amount : null,
      currency: found[0].currency,
      condition: field(label, "condition"),
      size: field(label, "size"),
      url: raw.href,
      image: raw.image || "",
    };
  }

  const api = { parseCard, prices, itemId };
  root.VDHParser = api;
  if (typeof module !== "undefined") module.exports = api;
})(globalThis);
