(() => {
  const { parseCard, itemId } = globalThis.VDHParser;
  const results = new Map(); // id -> évaluation
  const sent = new Map();    // id -> signature envoyée
  let timer = null;

  function cardRoot(link, id) {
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
      const priceText = [...root.querySelectorAll('[data-testid*="price"]:not([data-testid*="price"] *)')]
        .map((e) => e.textContent).join(" ");
      const clone = root.cloneNode(true);
      clone.querySelector(".vdh-badge")?.remove();
      const item = parseCard({
        href: link.href.split("?")[0], priceText, text: clone.textContent, image: img?.src,
        label: labels.sort((a, b) => b.length - a.length)[0] || "",
      });
      if (item) cards.set(id, { item, root });
    }
    return cards;
  }

  function paint(root, r) {
    let badge = root.querySelector(".vdh-badge");
    if (!badge) {
      badge = document.createElement("div");
      root.classList.add("vdh-card");
      root.appendChild(badge);
    }
    const label = r.verdict === "deal" ? `🔥 ${r.score} · +${Math.round(r.profit)}`
      : r.verdict === "suspect" ? `⚠️ ${r.score} · à vérifier`
      : r.verdict === "rejected" ? "⛔ écarté"
      : r.verdict === "unknown" ? `… ${r.comparables}`
      : `${r.score}`;
    const cls = `vdh-badge vdh-${r.verdict}`;
    if (badge.textContent !== label) badge.textContent = label;
    if (badge.className !== cls) badge.className = cls;
    badge.title = r.reasons.join("\n");
  }

  async function scan() {
    if (document.querySelector('iframe[src*="captcha-delivery"]')) {
      chrome.runtime.sendMessage({ type: "blocked" }).catch(() => {});
      return;
    }
    const cards = collect();
    const fresh = [];
    for (const [id, { item }] of cards) {
      const sig = `${item.price}|${item.title}`;
      if (sent.get(id) !== sig) { sent.set(id, sig); fresh.push(item); }
    }
    if (fresh.length) {
      try {
        const reply = await chrome.runtime.sendMessage({ type: "observe", items: fresh });
        for (const [id, r] of Object.entries(reply || {})) results.set(id, r);
      } catch (e) {
        fresh.forEach((i) => sent.delete(i.id));
        console.warn("[Deal Hunter]", e);
      }
    }
    for (const [id, { root }] of cards) if (results.has(id)) paint(root, results.get(id));
  }

  const schedule = () => { clearTimeout(timer); timer = setTimeout(scan, 700); };
  new MutationObserver((mutations) => {
    if (mutations.some((m) => !m.target.closest?.(".vdh-badge"))) schedule();
  }).observe(document.body, { childList: true, subtree: true });
  schedule();
})();
