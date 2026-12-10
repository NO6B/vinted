(() => {
  const { parseCard, itemId } = globalThis.VDHParser;
  const results = new Map(); // id -> évaluation
  const sent = new Map();    // id -> signature envoyée
  let timer = null;

  const PRIVATE = /^\/(inbox|checkout|transaction|settings|wallet|my_orders)/;

  function cardRoot(link, id) {
    const grid = link.closest('[data-testid="grid-item"]');
    if (grid) return grid;
    let node = link;
    // Remonte tant que le parent ne contient qu'une seule annonce.
    for (let i = 0; i < 6 && node.parentElement; i++) {
      const ids = new Set([...node.parentElement.querySelectorAll('a[href*="/items/"]')]
        .map((a) => itemId(a.href)).filter(Boolean));
      if (ids.size > 1 || (ids.size === 1 && !ids.has(id))) break;
      if (node.parentElement === document.body || node.parentElement.tagName === "MAIN") break;
      node = node.parentElement;
    }
    return node;
  }

  function collect() {
    const cards = new Map();
    for (const link of document.querySelectorAll('a[href*="/items/"]')) {
      const id = itemId(link.href);
      if (!id || cards.has(id)) continue;
      const root = cardRoot(link, id);
      const img = root.querySelector("img");
      const labels = [link.title, img?.alt, link.getAttribute("aria-label")].filter(Boolean);
      const read = (selector) => root.querySelector(selector)?.textContent || "";
      const priceText = read('[data-testid$="--price-text"]') || read('[data-testid*="price"]');
      const clone = root.cloneNode(true);
      clone.querySelector(".vdh-badge")?.remove();
      const raw = {
        href: link.href.split("?")[0], priceText, text: clone.textContent, image: img?.src,
        label: labels.sort((a, b) => b.length - a.length)[0] || "",
        brandText: read('[data-testid$="--description-title"]'),
        subtitle: read('[data-testid$="--description-subtitle"]'),
        status: read('[data-testid$="--status-text"]'),
      };
      const item = parseCard(raw);
      if (item) cards.set(id, { item, root, raw });
    }
    return cards;
  }

  function paint(root, r) {
    let badge = root.querySelector(".vdh-badge");
    if (r.verdict === "other") { badge?.remove(); return; } // marque non suivie : aucune pastille
    if (!badge) {
      badge = document.createElement("div");
      root.classList.add("vdh-card");
      root.appendChild(badge);
    }
    const label = r.verdict === "deal" ? `🔥 ${r.score} · revends ${r.sell.target}`
      : r.verdict === "suspect" ? `⚠️ ${r.score} · à vérifier`
      : r.verdict === "sold" ? "✓ vente apprise"
      : r.verdict === "rejected" ? "⛔ écarté"
      : r.verdict === "unknown" ? `… ${r.comparables}`
      : r.sell ? `revends ${r.sell.target}` : `${r.score}`;
    const cls = `vdh-badge vdh-${r.verdict}`;
    if (badge.textContent !== label) badge.textContent = label;
    if (badge.className !== cls) badge.className = cls;
    badge.title = [r.sell ? `Revente : ${r.sell.target} (rapide ${r.sell.quick}, à afficher ${r.sell.list}), gain ≈ ${r.profit}` : "", ...r.reasons].filter(Boolean).join("\n");
  }

  // Barre flottante : n'afficher que les affaires.
  let onlyDeals = false, bar = null;
  function toolbar(cards) {
    if (!location.pathname.startsWith("/catalog")) { bar?.remove(); bar = null; return; }
    if (!bar?.isConnected) {
      bar = Object.assign(document.createElement("button"), { className: "vdh-bar", type: "button" });
      bar.onclick = () => { onlyDeals = !onlyDeals; schedule(); toolbar(collect()); };
      document.body.appendChild(bar);
    }
    let count = 0;
    for (const [id, { root }] of cards) {
      const good = results.get(id)?.verdict === "deal";
      if (good) count++;
      root.classList.toggle("vdh-hidden", onlyDeals && !good);
    }
    const text = onlyDeals ? `Tout afficher (${count} 🔥)` : `Affaires seulement (${count} 🔥)`;
    if (bar.textContent !== text) bar.textContent = text;
  }

  // Second passage : les photos affinent les notes, par lots de 8.
  let comparing = false, waiting = null;
  async function compare(ids) {
    if (comparing) { waiting = ids; return; } // repris à la fin du lot en cours
    comparing = true;
    try {
      for (let reply, i = 0; i < 20; i++) {
        reply = await chrome.runtime.sendMessage({ type: "vision", ids });
        if (!reply || reply.error) break;
        for (const [id, r] of Object.entries(reply.results)) results.set(id, r);
        for (const [id, { root }] of collect()) if (results.has(id)) paint(root, results.get(id));
        if (!reply.remaining) break;
      }
    } catch (e) {
      console.warn("[Deal Hunter]", e);
    }
    comparing = false;
    const next = waiting;
    waiting = null;
    if (next) compare(next);
  }

  async function scan() {
    if (document.querySelector('iframe[src*="captcha-delivery"]')) {
      chrome.runtime.sendMessage({ type: "blocked" }).catch(() => {});
      return;
    }
    if (PRIVATE.test(location.pathname)) return;
    const cards = collect();
    const signature = ({ price, title, sold }) => `${price}|${title}|${sold}`;
    const changed = [...cards].some(([id, { item }]) => sent.get(id) !== signature(item));
    if (changed) {
      // On réévalue toute la page : les nouvelles annonces améliorent la cote des anciennes.
      const items = [...cards.values()].map((c) => c.item);
      try {
        const reply = await chrome.runtime.sendMessage({ type: "observe", items, capped: /[?&]price_(to|from)=/.test(location.search) });
        if (!reply || reply.error) throw new Error(reply?.error || "pas de réponse");
        for (const item of items) sent.set(item.id, signature(item));
        for (const [id, r] of Object.entries(reply)) results.set(id, r);
        compare(items.filter((i) => !i.sold && reply[i.id]?.verdict !== "other").map((i) => i.id));
      } catch (e) {
        console.warn("[Deal Hunter]", e);
      }
    }
    for (const [id, { root }] of cards) if (results.has(id)) paint(root, results.get(id));
    toolbar(cards);
  }

  chrome.runtime.onMessage.addListener((msg, sender, respond) => {
    if (msg.type !== "diagnose") return;
    const cards = [...collect().values()];
    respond({
      page: location.pathname,
      liens: document.querySelectorAll('a[href*="/items/"]').length,
      lues: cards.length,
      avecMarque: cards.filter((c) => c.item.brand).length,
      avecEtat: cards.filter((c) => c.item.condition).length,
      vendues: cards.filter((c) => c.item.sold).length,
      exemples: cards.slice(0, 3).map(({ raw }) => ({ ...raw, image: undefined, text: raw.text.slice(0, 200) })),
    });
  });

  const schedule = () => { timer ??= setTimeout(() => { timer = null; scan(); }, 700); };
  new MutationObserver((mutations) => {
    if (mutations.some((m) => !m.target.closest?.(".vdh-badge, .vdh-bar, .vdh-panel"))) schedule();
  }).observe(document.body, { childList: true, subtree: true });
  schedule();
})();
