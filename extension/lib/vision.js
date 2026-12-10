// Empreintes visuelles : préparation de l'image et comparaison (calcul local).
(function (root) {
  const SIZE = 224, MEAN = [0.485, 0.456, 0.406], STD = [0.229, 0.224, 0.225];

  // Pixels RGBA 224×224 -> tenseur 1×3×224×224 normalisé (format DINOv2).
  function tensor(rgba) {
    const out = new Float32Array(3 * SIZE * SIZE);
    for (let i = 0; i < SIZE * SIZE; i++) {
      for (let c = 0; c < 3; c++) out[c * SIZE * SIZE + i] = (rgba[i * 4 + c] / 255 - MEAN[c]) / STD[c];
    }
    return out;
  }

  // Vecteur -> chaîne compacte (normalisé, 8 bits par valeur).
  function pack(vector) {
    const length = Math.hypot(...vector) || 1;
    return btoa(String.fromCharCode(...Array.from(vector, (v) => Math.round((v / length) * 127) & 255)));
  }

  const cache = new Map();
  function unpack(text) {
    let v = cache.get(text);
    if (!v) {
      v = Int8Array.from(atob(text), (c) => c.charCodeAt(0));
      if (cache.size > 10000) cache.clear();
      cache.set(text, v);
    }
    return v;
  }

  function cosine(a, b) {
    const x = unpack(a), y = unpack(b);
    let dot = 0, nx = 0, ny = 0;
    for (let i = 0; i < x.length; i++) { dot += x[i] * y[i]; nx += x[i] * x[i]; ny += y[i] * y[i]; }
    return nx && ny ? dot / Math.sqrt(nx * ny) : 0;
  }

  const api = { SIZE, tensor, pack, cosine };
  root.VDHVision = api;
  if (typeof module !== "undefined") module.exports = api;
})(globalThis);
