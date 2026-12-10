const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};
const row = (cells, tag = "td") => el("tr", {}, ...cells.map((c) => el(tag, {}, c ?? "")));
const table = (id, heads, rows) => $(id).replaceChildren(row(heads, "th"), ...rows);
const link = (url, title) => el("a", { href: /^https:\/\/www\.vinted\./.test(url) ? url : "#", target: "_blank", textContent: title });
const KEYS = { db: {}, deals: {}, journal: {}, lookups: {}, settings: {}, searches: [], ignored: [] };

async function render() {
  const data = await chrome.storage.local.get(KEYS);
  const { vectors } = await chrome.storage.local.get({ vectors: {} });
  const items = Object.values(data.db).map((i) => (vectors[i.id] ? { ...i, vector: vectors[i.id] } : i));
  const sales = Object.values(data.journal).filter((j) => j.soldFor > 0);
  const profit = sales.reduce((n, j) => n + j.soldFor - j.cost, 0);
  const test = VDHEngine.backtest(items, data.settings);
  $("stats").replaceChildren(...[
    `${items.length} annonces en mémoire, dont ${items.filter((i) => i.sold).length} ventes observées.`,
    test.n < 20 ? `Fiabilité : pas encore mesurable (${test.n}/20 ventes comparables). Visite des dressings de vendeurs.`
      : `Fiabilité mesurée sur ${test.n} ventes : écart médian de ${Math.round(test.medianError * 100)} % entre cote et prix de vente.`,
    `${sales.length} reventes notées, bénéfice ${profit.toFixed(2)}. Calibration ×${VDHEngine.calibration(data.journal)} (active à partir de 5 reventes).`,
  ].map((t) => el("div", { textContent: t })));

  const word = $("filter").value.toLowerCase(), min = Number($("min").value) || 0;
  table("deals", ["Score", "Annonce", "Prix", "Revendre à", "Gain", "Max conseillé"], Object.values(data.deals)
    .filter((d) => d.score >= min && `${d.brand} ${d.title}`.toLowerCase().includes(word))
    .sort((a, b) => b.score - a.score)
    .map((d) => row([`${d.verdict === "suspect" ? "⚠️" : "🔥"} ${d.score}`, link(d.url, d.title), `${d.price} ${d.currency}`, d.sell?.target, d.profit, d.maxOffer])));

  table("journal", ["Article", "Coût", "Revente estimée", "Vendu à", ""], Object.values(data.journal)
    .sort((a, b) => b.boughtAt - a.boughtAt)
    .map((j) => row([link(j.url, j.title), j.cost, j.estimate,
      el("input", { type: "number", step: "any", value: j.soldFor ?? "", onchange: async (e) => {
        data.journal[j.id].soldFor = Number(e.target.value) || null;
        await chrome.storage.local.set({ journal: data.journal });
        render();
      } }),
      el("button", { textContent: "✕", onclick: async () => {
        delete data.journal[j.id];
        await chrome.storage.local.set({ journal: data.journal });
        render();
      } })])));

  table("lookups", ["Recherche", "Médiane", "Ventes", "Date", ""], Object.entries(data.lookups).map(([key, l]) =>
    row([l.query, `${l.median} ${l.currency}`, l.n, new Date(l.date).toLocaleDateString("fr-FR"),
      el("button", { textContent: "✕", onclick: async () => {
        delete data.lookups[key];
        await chrome.storage.local.set({ lookups: data.lookups });
        render();
      } })])));
}

const SECRETS = ["anthropicKey", "discordWebhook", "telegramToken", "telegramChat"];
$("export").onclick = async () => {
  const data = await chrome.storage.local.get(KEYS);
  for (const key of SECRETS) delete data.settings[key];
  const url = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: "application/json" }));
  el("a", { href: url, download: "deal-hunter-sauvegarde.json" }).click();
};
$("import").onclick = () => $("file").click();
$("file").onchange = async () => {
  try {
    const saved = JSON.parse(await $("file").files[0].text());
    const current = await chrome.storage.local.get(KEYS);
    // Les réglages et secrets actuels sont conservés ; seules les données sont fusionnées.
    const merged = {};
    for (const key of ["db", "journal", "lookups"]) merged[key] = { ...saved[key], ...current[key] };
    await chrome.storage.local.set(merged);
    $("status").textContent = "Sauvegarde fusionnée.";
    render();
  } catch {
    $("status").textContent = "Fichier illisible.";
  }
};
$("filter").oninput = $("min").oninput = render;
render();
