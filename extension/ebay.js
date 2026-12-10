// Lit les ventes conclues sur la page eBay que tu as ouverte.
(() => {
  const { prices } = globalThis.VDHParser;
  const params = new URLSearchParams(location.search);
  if (params.get("LH_Sold") !== "1" || !params.get("_nkw")) return;

  const rows = [];
  for (const card of document.querySelectorAll("li.s-card, li.s-item")) {
    const title = card.querySelector(".s-card__title, .s-item__title")?.textContent.trim();
    const raw = card.querySelector(".s-card__price, .s-item__price")?.textContent || "";
    const found = prices(raw.replace(/(EUR|GBP)\s?([\d.,]+)/g, "$2 $1"));
    // Les fourchettes de prix (plusieurs variantes) sont ignorées.
    if (title && found.length === 1) rows.push({ title, price: found[0].amount, currency: found[0].currency });
  }

  const note = Object.assign(document.createElement("div"), { className: "vdh-panel", textContent: "Deal Hunter : lecture des ventes…" });
  document.body.appendChild(note);
  chrome.runtime.sendMessage({ type: "ebay", query: params.get("_nkw"), rows }).then((r) => {
    note.textContent = r.error ? `Deal Hunter : ${r.error}`
      : `Deal Hunter : ${r.n} ventes retenues, médiane ${r.median} ${r.currency}. Reviens sur Vinted et clique « Réévaluer ».`;
  });
})();
