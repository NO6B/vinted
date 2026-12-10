// Page invisible qui exécute le modèle de vision, entièrement sur ta machine.
// Version figée du dépôt : le fichier téléchargé ne peut pas changer à ton insu.
const MODEL = "https://huggingface.co/Xenova/dinov2-small/resolve/c2bb04a51fab207c420665f1946016107bffc701/onnx/model_quantized.onnx";
const { SIZE, tensor, pack } = globalThis.VDHVision;
let session = null;

ort.env.wasm.numThreads = 1;
ort.env.wasm.wasmPaths = chrome.runtime.getURL("vendor/");

async function model() {
  const cache = await caches.open("vdh-model");
  let response = await cache.match(MODEL);
  if (!response) {
    response = await fetch(MODEL);
    if (!response.ok) throw new Error(`Téléchargement du modèle impossible (${response.status})`);
    await cache.put(MODEL, response.clone());
  }
  return new Uint8Array(await response.arrayBuffer());
}

function load() {
  session ??= model().then((bytes) => ort.InferenceSession.create(bytes)).catch((e) => { session = null; throw e; });
  return session;
}

async function embed(url) {
  if (!/^https:\/\/[\w.-]+\.vinted\.net\//.test(url)) return null;
  const response = await fetch(url);
  if (!response.ok) return null;
  const image = await createImageBitmap(await response.blob());
  // Petit côté à 256, puis recadrage central 224.
  const scale = 256 / Math.min(image.width, image.height);
  const w = image.width * scale, h = image.height * scale;
  const context = new OffscreenCanvas(SIZE, SIZE).getContext("2d");
  context.drawImage(image, (SIZE - w) / 2, (SIZE - h) / 2, w, h);
  const input = new ort.Tensor("float32", tensor(context.getImageData(0, 0, SIZE, SIZE).data), [1, 3, SIZE, SIZE]);
  const output = (await (await load()).run({ pixel_values: input })).last_hidden_state;
  return pack(output.data.subarray(0, output.dims[2])); // jeton de résumé de l'image
}

chrome.runtime.onMessage.addListener((msg, sender, respond) => {
  if (msg.target !== "offscreen") return;
  (async () => {
    await load();
    const vectors = {};
    for (const { id, url } of msg.images || []) {
      const vector = await embed(url).catch((e) => { console.warn(url, e); return null; });
      vectors[id] = vector || ""; // "" : image illisible, inutile de réessayer
    }
    return { vectors };
  })().then(respond, (e) => respond({ error: e.message }));
  return true;
});
