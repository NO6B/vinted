// Fiche d'annonce : lit description, vendeur et statut, puis affiche l'avis détaillé.
(() => {
  const { prices, itemId } = globalThis.VDHParser;
  let done = "", panel = null, tries = 0;
  const text = (selector) => document.querySelector(selector)?.textContent.trim() || "";

  function product() {
    for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
      try {
        const data = [JSON.parse(script.textContent)].flat().find((d) => d?.["@type"] === "Product");
        // Après une navigation interne, un ancien bloc peut subsister : on vérifie le titre.
        const heading = `${document.title} ${text("h1")}`.toLowerCase();
        if (data?.name && heading.includes(data.name.toLowerCase().slice(0, 25))) return data;
      } catch { /* bloc illisible */ }
    }
    return null;
  }

  function seller() {
    const stars = [...document.querySelectorAll("[aria-label]")]
      .map((e) => [e, e.getAttribute("aria-label").match(/([\d.,]+)\s*(?:\/|sur|out of)\s*5/i)]).find(([, m]) => m);
    if (!stars) return null;
    const around = stars[0].parentElement?.textContent || "";
    const count = around.match(/(\d+)\s*(?:avis|évaluation|review)/i) || around.match(/\((\d+)\)|^\s*(\d+)\s*$/);
    return { rating: parseFloat(stars[1][1].replace(",", ".")), reviews: count ? Number(count[1] || count[2]) : null };
  }

  function read(id, ld) {
    const offer = [ld.offers].flat()[0] || {};
    const shown = prices(text('[data-testid="item-price"]') || text('[data-testid="item-sidebar-price-container"]'))[0];
    const total = prices(text('[data-testid="total-combined-price"]'))[0];
    const attribute = (name) => text(`[data-testid="item-attributes-${name}"] [itemprop], [data-testid="item-attributes-${name}"] div:last-child`);
    const gallery = [...document.querySelectorAll('[data-testid^="item-photo"] img')].map((i) => i.src);
    const photos = [...new Set([...gallery, ...[ld.image].flat().filter(Boolean)])];
    return {
      id, url: location.origin + location.pathname,
      title: ld.name, description: String(ld.description || ""),
      brand: ld.brand?.name || (typeof ld.brand === "string" ? ld.brand : ""),
      // Le prix affiché prime : le bloc structuré peut être dans la devise du vendeur.
      price: shown?.amount || Number(offer.price) || null,
      currency: shown?.currency || offer.priceCurrency || "",
      total: total?.amount || null,
      condition: attribute("status"), size: attribute("size"),
      sold: /SoldOut|OutOfStock/i.test(offer.availability || "") || /^(vendu|sold|verkauft|vendido|venduto)/i.test(text('[data-testid="item-status"]')),
      seller: seller(), photos, image: photos[0] || "",
    };
  }

  const el = (tag, props = {}, ...children) => {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
  };

  function show(data, r) {
    panel?.remove();
    const { result, inspection } = r;
    const heading = result?.verdict === "other" ? "Marque hors de ta liste" : r.sold ? "✓ Vendu : prix enregistré" : inspection.critical.length ? "⛔ À éviter"
      : !result ? "Prix illisible" : result.verdict === "deal" ? `🔥 Bonne affaire ${result.score}/100`
      : result.verdict === "suspect" ? "⚠️ Trop beau : à vérifier" : result.verdict === "unknown" ? "Pas assez de données"
      : `Pas une affaire (${result.score}/100)`;
    const output = el("div", { className: "vdh-ai", hidden: true });
    panel = el("div", { className: "vdh-panel" },
      el("button", { textContent: "✕", style: "float:right;margin:6px 6px 0 8px;background:#fff", onclick: () => panel.remove() }),
      el("strong", { textContent: heading }),
      ...(result?.sell ? [el("div", { className: "vdh-sell" },
        el("b", { textContent: `Revends-le ≈ ${result.sell.target} ${data.currency}` }),
        el("div", { textContent: `Vente rapide ${result.sell.quick} · à afficher ${result.sell.list}` }),
        el("div", { textContent: r.sold ? "" : `Gain net estimé en l'achetant ${data.price} : ${result.profit} ${data.currency}` }))] : []),
      ...(result?.reasons || []).map((t) => el("div", { textContent: t })),
      ...[...inspection.critical.map((w) => `Signalé dans l'annonce : ${w}`), ...inspection.warnings]
        .map((t) => el("div", { className: "vdh-warn", textContent: `• ${t}` })),
      ...(result?.examples?.length ? [el("div", { className: "vdh-same" }, ...result.examples.map((x) => el("figure", {},
        el("a", { href: x.url, target: "_blank" }, el("img", { src: x.image })),
        el("figcaption", { textContent: `${x.price}${x.sold ? " vendu" : ""}` }),
        el("button", { textContent: "✕", title: "Ce n'est pas le même produit", onclick: async () => {
          await chrome.runtime.sendMessage({ type: "reject", id: data.id, other: x.id });
          done = "";
          run();
        } }))))] : []),
      el("details", {}, el("summary", { textContent: "À vérifier avant d'acheter" }),
        el("ul", {}, ...r.checks.map((t) => el("li", { textContent: t })))),
      el("button", { textContent: "Ventes eBay réelles", title: "Ouvre les objets vendus et les enregistre",
        onclick: () => window.open(r.ebay, "_blank", "noopener") }),
      el("button", { textContent: "Réévaluer", onclick: () => { done = ""; run(); } }));
    if (!r.sold) {
      if (result?.maxOffer > 0 && result.maxOffer < data.price) {
        panel.append(el("button", { textContent: "Copier une offre", onclick: async (e) => {
          await navigator.clipboard.writeText(`Bonjour, seriez-vous d'accord pour ${result.maxOffer} ${data.currency} ? Je peux acheter tout de suite. Merci !`);
          e.target.textContent = "Message copié";
        } }));
      }
      panel.append(el("button", { textContent: r.bought ? "Dans le journal" : "J'ai acheté", disabled: r.bought, onclick: async (e) => {
        await chrome.runtime.sendMessage({ type: "buy", id: data.id });
        e.target.textContent = "Dans le journal";
        e.target.disabled = true;
      } }));
      panel.append(el("button", { textContent: "Analyse IA photos", onclick: async () => {
        output.hidden = false;
        output.textContent = "Analyse…";
        const a = await chrome.runtime.sendMessage({ type: "analyse", id: data.id, photos: data.photos, description: data.description });
        output.textContent = a.text || a.error;
      } }));
    }
    panel.append(output);
    document.body.appendChild(panel);
  }

  async function run() {
    const id = /^\/items\/\d+/.test(location.pathname) ? itemId(location.pathname) : null;
    if (!id) { panel?.remove(); done = ""; return; }
    if (done === id) return;
    const ld = product();
    if (!ld) return;
    done = id;
    const data = read(id, ld);
    const reply = await chrome.runtime.sendMessage({ type: "page", data }).catch(() => null);
    if (reply && !reply.error && itemId(location.pathname) === id) show(data, reply);
  }

  // Vinted change de page sans rechargement : on surveille l'adresse.
  let last = "";
  setInterval(() => {
    if (location.pathname !== last) { last = location.pathname; tries = 0; panel?.remove(); done = ""; }
    if (tries++ < 20) run();
  }, 800);
})();
