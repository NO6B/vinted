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
      el("div", { textContent: `Max conseillé ${d.maxOffer}${d.low ? ` · marché ${d.low}–${d.high}` : ""}${d.previousPrice > d.price ? " · ↓ prix en baisse" : ""}` }),
      el("div", { className: "muted", textContent: `${d.comparables} comparables (${d.sold || 0} vendus) · confiance ${Math.round(d.confidence * 100)} %` }),
      el("button", { textContent: "Analyse IA", onclick: async () => {
        out.hidden = false;
        out.textContent = "Analyse…";
        const r = await chrome.runtime.sendMessage({ type: "analyse", id: d.id });
        out.textContent = r.text || r.error;
      } }),
      el("button", { textContent: "Ignorer", onclick: () => chrome.runtime.sendMessage({ type: "ignore", id: d.id }) }),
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
  for (const p of ["page", "time", "search_id"]) url.searchParams.delete(p);
  if (!searches.some((q) => q.url === url.href)) searches.push({ name, url: url.href, minutes: 5 });
  await chrome.storage.local.set({ searches });
  render();
};
$("toggle").onclick = async () => {
  const { watching } = await chrome.storage.local.get({ watching: false });
  await chrome.storage.local.set({ watching: !watching });
  render();
};
$("csv").onclick = async () => {
  const { deals } = await chrome.storage.local.get({ deals: {} });
  const keys = ["score", "title", "brand", "price", "currency", "market", "profit", "maxOffer", "url"];
  // Une apostrophe neutralise les formules qu'un titre pourrait contenir.
  const cell = (v) => `"${String(v ?? "").replace(/^([=+@\t\r]|-(?!\d))/, "'$1").replace(/"/g, '""')}"`;
  const rows = [keys, ...Object.values(deals).sort((a, b) => b.score - a.score).map((d) => keys.map((k) => d[k]))];
  const blob = new Blob(["\ufeff" + rows.map((r) => r.map(cell).join(";")).join("\n")], { type: "text/csv" });
  el("a", { href: URL.createObjectURL(blob), download: "vinted-affaires.csv" }).click();
};
$("diag").onclick = async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  try {
    const report = await chrome.tabs.sendMessage(tab.id, { type: "diagnose" });
    await navigator.clipboard.writeText(JSON.stringify(report, null, 2));
    $("status").textContent = `${report.lues} annonces lues, ${report.avecMarque} avec marque, ${report.avecEtat} avec état. Rapport copié.`;
  } catch {
    $("status").textContent = "Ouvre (ou recharge) une page Vinted avant le diagnostic.";
  }
};
$("board").onclick = () => chrome.tabs.create({ url: "dashboard.html" });
$("options").onclick = () => chrome.runtime.openOptionsPage();
chrome.storage.onChanged.addListener((changes) => { if (changes.deals || changes.watching) render(); });
render();
