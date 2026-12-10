// Lecture d'une carte d'annonce. Volontairement tolérant : on ne dépend pas
// des classes CSS de Vinted, seulement du lien /items/<id> et du texte.
(function (root) {
  const LABELS = {
    brand: "marque|brand|marke|marca|merk",
    condition: "état|etat|condition|zustand|estado|condizioni|staat|stan",
    size: "taille|size|größe|talla|taglia|maat|tamanho|rozmiar",
  };
  const ANY_LABEL = Object.values(LABELS).join("|");
  const NUMBER = "\\d{1,3}(?:[ \\u00a0\\u202f.,]\\d{3})+(?:[.,]\\d{1,2})?|\\d+(?:[.,]\\d{1,2})?";
  const PRICE = new RegExp(`([€£$])\\s?(${NUMBER})|(${NUMBER})\\s?(€|£|\\$|zł|EUR|GBP|PLN)`, "g");
  const CURRENCY = { "€": "EUR", "£": "GBP", "$": "USD", "zł": "PLN" };
  const SOLD = /^\s*(vendu|sold|verkauft|vendido|venduto|verkocht|sprzedan)/i;

  // "1.250,00", "1,250.00" et "1 250" valent 1250.
  function number(raw) {
    const s = raw.replace(/\s/g, "");
    const decimals = s.match(/[.,](\d{1,2})$/);
    const whole = (decimals ? s.slice(0, decimals.index) : s).replace(/[.,]/g, "");
    return parseFloat(decimals ? `${whole}.${decimals[1]}` : whole);
  }

  function prices(text) {
    return [...String(text || "").matchAll(PRICE)].map((m) => {
      const symbol = m[1] || m[4];
      return { amount: number(m[2] || m[3]), currency: CURRENCY[symbol] || symbol };
    });
  }

  // La valeur va jusqu'au libellé ou au prix suivant : "36,5" reste entier.
  function field(text, key) {
    const m = String(text || "").match(new RegExp(
      `(?:^|,\\s*)(?:${LABELS[key]})\\s*:\\s*(.+?)(?=,\\s*(?:${ANY_LABEL})\\s*:|,\\s*[€£$]?\\d+(?:[.,]\\d+)?\\s?(?:€|£|\\$|zł)|,\\s*[€£$]\\d|$)`, "i"));
    return m ? m[1].trim() : "";
  }

  function itemId(href) {
    const m = String(href || "").match(/\/items\/(\d+)/);
    return m ? m[1] : null;
  }

  // raw = { href, label, priceText, brandText, subtitle, status, text, image }
  function parseCard(raw) {
    const id = itemId(raw.href);
    if (!id) return null;
    const label = raw.label || "";
    const cut = label.search(new RegExp(`,\\s*(?:${ANY_LABEL})\\s*:`, "i"));
    const firstPrice = label.search(new RegExp(PRICE.source));
    let title = cut >= 0 ? label.slice(0, cut) : firstPrice >= 0 ? label.slice(0, firstPrice) : label;
    title = title.replace(/[\s,;:-]+$/, "").trim();

    // Priorité aux zones de prix : un titre peut contenir "neuf 120€".
    const fromLabel = cut >= 0 ? prices(label.slice(cut)) : [];
    let found = prices(raw.priceText);
    if (!found.length) found = fromLabel;
    if (!found.length) found = prices(raw.text);
    if (!found.length || !(found[0].amount > 0)) return null;

    const price = found[0].amount;
    const total = [...found, ...fromLabel].find((p) => p.amount > price && p.amount <= price * 1.5 + 5);
    const parts = String(raw.subtitle || "").split("·").map((x) => x.trim()).filter(Boolean);
    const brand = field(label, "brand") || (raw.brandText || "").trim();
    if (!title) title = brand;
    if (!title) return null;

    return {
      id, title, brand, price,
      total: total ? total.amount : null,
      currency: found[0].currency,
      condition: field(label, "condition") || (parts.length > 1 ? parts[parts.length - 1] : ""),
      size: field(label, "size") || (parts.length > 1 ? parts[0] : ""),
      sold: SOLD.test(raw.status || ""),
      url: raw.href,
      image: raw.image || "",
    };
  }

  const api = { parseCard, prices, itemId };
  root.VDHParser = api;
  if (typeof module !== "undefined") module.exports = api;
})(globalThis);
