const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};

async function render() {
  const { searches, watching, deals, db, feed } = await chrome.storage.local.get({ searches: [], watching: false, deals: {}, db: {}, feed: {} });
  $("toggle").textContent = watching ? "⏸ Pause" : "▶ Surveiller";
  $("status").textContent = `${Object.keys(db).length} annonces en mémoire · ${searches.filter((q) => q.lastAt).length}/${searches.length} recherches explorées · surveillance ${watching ? "active" : "arrêtée"}`;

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
  )) : [el("div", { className: "muted", textContent: "Aucune recherche." })]));

  renderList(deals, feed);
}

async function showProgress() {
  const { progress } = await chrome.storage.session.get("progress");
  $("progress").textContent = progress || "";
}

const refresh = () => chrome.runtime.sendMessage({ type: "refresh" });

async function addSearches(queries, max) {
  const { searches, settings } = await chrome.storage.local.get({ searches: [], settings: {} });
  const domain = settings.domain || "www.vinted.fr";
  for (const query of queries) {
    const url = new URL(`https://${domain}/catalog`);
    url.searchParams.set("search_text", query);
    if (max) url.searchParams.set("price_to", max);
    if (!searches.some((q) => q.url === url.href)) searches.push({ name: max ? `${query} (≤ ${max})` : query, url: url.href, minutes: 10 });
  }
  await chrome.storage.local.set({ searches });
  await render();
  refresh();
}

$("new").onsubmit = (e) => {
  e.preventDefault();
  const query = $("query").value.trim();
  if (!query) return;
  addSearches([query], $("max").value);
  $("new").reset();
};
$("refresh").onclick = refresh;
chrome.storage.onChanged.addListener((changes, area) => { if (area === "session" && changes.progress) showProgress(); });

const LABELS = { deal: "🔥", suspect: "⚠️ à vérifier", rejected: "⛔ écarté", unknown: "… cote en cours", sold: "✓ vendu", normal: "" };
const outputs = new Map(); // analyses IA déjà demandées

function card(d, isDeal) {
  const label = d.verdict === "normal" ? `${d.score}/100` : d.verdict === "deal" ? `🔥 ${d.score}/100` : LABELS[d.verdict];
  const info = el("div", {},
    el("a", { href: d.url, target: "_blank", textContent: d.title }),
    el("div", {}, el("span", { className: `pill pill-${d.verdict}`, textContent: label }),
      ` ${d.price} ${d.currency}${d.size ? ` · ${d.size}` : ""}`),
    el("div", { className: "muted", textContent: [d.brand, d.market ? `cote ${d.market}` : "", d.profit != null ? `gain ≈ ${d.profit}` : ""].filter(Boolean).join(" · ") }));
  if (d.sell) {
    info.append(el("div", { className: "sell" }, el("b", { textContent: `Revends ≈ ${d.sell.target} ${d.currency}` }),
      ` · rapide ${d.sell.quick} · à afficher ${d.sell.list}`));
  }
  if (isDeal) {
    const out = el("div", { className: "ai", hidden: !outputs.has(d.id), textContent: outputs.get(d.id) || "" });
    info.append(
      el("div", { textContent: `Max conseillé ${d.maxOffer}${d.low ? ` · marché ${d.low}–${d.high}` : ""}${d.previousPrice > d.price ? " · ↓ prix en baisse" : ""}` }),
      el("div", { className: "muted", textContent: `${d.comparables} comparables (${d.sold || 0} vendus) · confiance ${Math.round(d.confidence * 100)} %` }),
      el("button", { textContent: "Analyse IA", onclick: async () => {
        out.hidden = false;
        out.textContent = "Analyse…";
        const r = await chrome.runtime.sendMessage({ type: "analyse", id: d.id });
        outputs.set(d.id, r.text || r.error);
        out.textContent = r.text || r.error;
      } }),
      el("button", { textContent: "Ignorer", onclick: () => chrome.runtime.sendMessage({ type: "ignore", id: d.id }) }),
      out);
  }
  return el("div", { className: "deal" }, el("img", { src: d.image || "icons/128.png", loading: "lazy" }), info);
}

let tab = "deals";
function renderList(deals, feed) {
  const word = $("filter").value.trim().toLowerCase();
  const match = (d) => `${d.brand} ${d.title} ${d.size}`.toLowerCase().includes(word);
  const all = Object.values(feed).sort((a, b) => b.at - a.at);
  const order = {
    gain: (a, b) => b.profit * b.confidence - a.profit * a.confidence, // gain pondéré par la confiance
    score: (a, b) => b.score - a.score,
    recent: (a, b) => b.foundAt - a.foundAt,
  }[$("sort").value];
  const good = Object.values(deals).sort((a, b) => (a.verdict === "suspect") - (b.verdict === "suspect") || order(a, b));
  $("sort").hidden = tab !== "deals";
  $("tab-feed").textContent = `Articles vus (${all.length})`;
  $("tab-deals").textContent = `Affaires (${good.length})`;
  for (const name of ["feed", "deals"]) $(`tab-${name}`).classList.toggle("active", tab === name);
  const list = (tab === "feed" ? all : good).filter(match).slice(0, 100);
  $("list").replaceChildren(...(list.length ? list.map((d) => card(d, tab === "deals")) : [el("div", { className: "muted",
    textContent: word ? "Aucun article ne correspond." : tab === "feed" ? "Recherche en cours : les articles arrivent ici tout seuls."
      : "Pas encore d'affaire. Les articles lus sont dans « Articles vus »." })]));
}

for (const name of ["feed", "deals"]) $(`tab-${name}`).onclick = () => { tab = name; render(); };
$("filter").oninput = () => render();
$("sort").onchange = () => render();

// Le panneau latéral reste ouvert pendant la navigation.
const inPanel = location.search.includes("panel");
document.body.classList.toggle("popup", !inPanel);
$("side").hidden = inPanel;
let windowId;
chrome.windows.getCurrent().then((w) => { windowId = w.id; });
$("side").onclick = () => chrome.sidePanel.open({ windowId }).then(() => window.close())
  .catch((e) => { $("status").textContent = `Panneau latéral indisponible : ${e.message}`; });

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
  const keys = ["score", "title", "brand", "price", "currency", "market", "resale", "profit", "maxOffer", "url"];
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
chrome.storage.onChanged.addListener((changes) => { if (changes.feed || changes.deals || changes.watching || changes.searches) render(); });
render();
showProgress();
refresh(); // ouvrir l'extension suffit à chercher les offres
// Panneau latéral laissé ouvert : les offres se renouvellent seules.
if (inPanel) setInterval(refresh, 5 * 60e3);
