const FIELDS = [
  ["minProfit", "Marge nette minimale", "number"],
  ["minRoi", "Rentabilité minimale (0.35 = 35 %)", "number"],
  ["minComparables", "Nombre minimal de comparables", "number"],
  ["minConfidence", "Confiance minimale (0 à 1)", "number"],
  ["negotiation", "Décote à la revente (0.12 = 12 %)", "number"],
  ["shipping", "Frais de port estimés", "number"],
  ["resellCosts", "Frais de revente", "number"],
  ["excludeWords", "Mots à exclure (séparés par des virgules)", "text"],
  ["visionEnabled", "Comparer les photos (modèle local, environ 25 Mo à télécharger une fois)", "checkbox"],
  ["visualMin", "Photos : en dessous, produit différent (0 à 1)", "number"],
  ["visualMatch", "Photos : au-dessus, comparable même si titre vague (0 à 1)", "number"],
  ["domain", "Site Vinted pour les recherches", "text"],
  ["onlyBrands", "Seulement ces marques (séparées par des virgules, vide = toutes)", "textarea"],
  ["ignoredBrands", "Marques à ignorer (séparées par des virgules)", "text"],
  ["references", "Mes cibles, une par ligne : mots = prix de revente (très bon état)", "textarea"],
  ["minAlertScore", "Score minimal pour une alerte", "number"],
  ["pauseHours", "Heures sans surveillance (ex. 23-8)", "text"],
  ["ebayFactor", "Valeur Vinted par rapport à eBay (0.85 = 15 % de moins)", "number"],
  ["telegramToken", "Telegram : token du bot (facultatif)", "password"],
  ["telegramChat", "Telegram : chat ID", "text"],
  ["discordWebhook", "Webhook Discord (facultatif)", "password"],
  ["anthropicKey", "Clé API Anthropic (facultatif, payante)", "password"],
  ["aiModel", "Modèle IA", "text"],
];
const form = document.getElementById("form");
const status = document.getElementById("status");

(async () => {
  const { settings } = await chrome.storage.local.get({ settings: {} });
  const values = { ...VDHEngine.DEFAULTS, ...settings };
  for (const [key, text, type] of FIELDS) {
    const label = document.createElement("label");
    const input = type === "textarea"
      ? Object.assign(document.createElement("textarea"), { name: key, rows: 5, value: values[key] })
      : Object.assign(document.createElement("input"), { name: key, type, value: values[key], step: "any" });
    if (type === "checkbox") input.checked = !!values[key];
    label.append(text, input);
    form.append(label);
  }
})();

document.getElementById("save").onclick = async () => {
  const settings = {};
  for (const [key, , type] of FIELDS) {
    const raw = form.elements[key].value.trim();
    if (type === "checkbox") { settings[key] = form.elements[key].checked; continue; }
    settings[key] = type !== "number" ? raw : raw === "" ? VDHEngine.DEFAULTS[key] : Number(raw);
  }
  await chrome.storage.local.set({ settings });
  status.textContent = "Enregistré.";
  if (!settings.visionEnabled) return;
  status.textContent = "Enregistré. Chargement du modèle de vision…";
  const reply = await chrome.runtime.sendMessage({ type: "loadModel" });
  status.textContent = reply?.vectors ? "Enregistré. Modèle de vision prêt."
    : `Modèle de vision indisponible : ${reply?.error || "pas de réponse"}`;
};
document.getElementById("clear").onclick = async () => {
  await chrome.storage.local.set({ db: {}, vectors: {}, feed: {}, deals: {}, notified: [], ignored: [] });
  status.textContent = "Mémoire vidée.";
};
