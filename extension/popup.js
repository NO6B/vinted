const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};

async function render() {
  const { searches, watching, deals, db } = await chrome.storage.local.get({ searches: [], watching: false, deals: {}, db: {} });
  $("toggle").textContent = watching ? "⏸ Pause" : "▶ Surveiller";
  $("status").textContent = `${Object.keys(db).length} annonces en mémoire · surveillance ${watching ? "active" : "arrêtée"}`;

  $("searches").replaceChildren(...(searches.length ? searches.map((q, i) => el("div", { className: "row" },
    el("span", { textContent: q.name, title: q.url }),
    el("button", { textContent: `${q.minutes} min`, title: "Changer la fréquence", onclick: async () => {
      const steps = [3, 5, 10, 30];
      q.minutes = steps[(steps.indexOf(q.minutes) + 1) % steps.length];
      await chrome.storage.local.set({ searches });
      render();
    } }),
    el("button", { textContent: "✕", onclick: async () => {
      searches.splice(i, 1);
      await chrome.storage.local.set({ searches });
      render();
    } }),
  )) : [el("div", { className: "muted", textContent: "Aucune. Ouvre une recherche Vinted puis clique sur +." })]));

  const list = Object.values(deals).sort((a, b) => b.score - a.score).slice(0, 25);
  $("deals").replaceChildren(...(list.length ? list.map((d) => {
    const out = el("div", { className: "ai", hidden: true });
    const info = el("div", {},
      el("a", { href: d.url, target: "_blank", textContent: `${d.verdict === "suspect" ? "⚠️" : "🔥"} ${d.score} · ${d.title}` }),
      el("div", { textContent: `${d.price} ${d.currency} · cote ${d.market} · marge ≈ ${d.profit}` }),
      el("div", { className: "muted", textContent: `${d.comparables} comparables · confiance ${Math.round(d.confidence * 100)} %` }),
      el("button", { textContent: "Analyse IA", onclick: async () => {
        out.hidden = false;
        out.textContent = "Analyse…";
        const r = await chrome.runtime.sendMessage({ type: "analyse", id: d.id });
        out.textContent = r.text || r.error;
      } }),
      out);
    return el("div", { className: "deal" }, el("img", { src: d.image || "icons/128.png" }), info);
  }) : [el("div", { className: "muted", textContent: "Rien pour l'instant. Fais défiler des résultats pour nourrir la cote." })]));
}

$("add").onclick = async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  let url;
  try { url = new URL(tab.url); } catch { url = null; }
  if (!url || !/(^|\.)vinted\./.test(url.hostname) || !url.pathname.startsWith("/catalog")) {
    $("status").textContent = "Ouvre d'abord une page de résultats Vinted (/catalog).";
    return;
  }
  const { searches } = await chrome.storage.local.get({ searches: [] });
  const name = url.searchParams.get("search_text") || url.pathname.replace("/catalog", "").replace(/^\//, "") || "Catalogue";
  if (!searches.some((q) => q.url === url.href)) searches.push({ name, url: url.href, minutes: 5 });
  await chrome.storage.local.set({ searches });
  render();
};
$("toggle").onclick = async () => {
  const { watching } = await chrome.storage.local.get({ watching: false });
  await chrome.storage.local.set({ watching: !watching });
  render();
};
$("options").onclick = () => chrome.runtime.openOptionsPage();
chrome.storage.onChanged.addListener((changes) => { if (changes.deals || changes.watching) render(); });
render();
