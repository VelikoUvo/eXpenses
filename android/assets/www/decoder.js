// Dekoder QR koda: zxing-cpp (WebAssembly) kao glavni, jsQR kao rezerva.
// Za izbledele i izgužvane račune slika se pre dekodiranja popravlja:
//  - "stretch": razvlačenje kontrasta (izbledela termo štampa),
//  - "flat": izravnavanje osvetljenja (senke i pregibi izgužvanog papira).
'use strict';

const QRDecoder = (() => {
  let zxReady = null, zxOk = false;

  function init() {
    if (zxReady) return zxReady;
    if (!window.ZXingWASM) return (zxReady = Promise.resolve(false));
    zxReady = ZXingWASM.prepareZXingModule({
      overrides: { locateFile: (p, prefix) => p.endsWith('.wasm') ? 'zxing_reader.wasm' : prefix + p },
      fireImmediately: true
    }).then(() => (zxOk = true), e => { console.error('zxing', e); return false; });
    return zxReady;
  }

  // ---- obrada slike (radi nad kopijom ImageData)
  function luminance(img) {
    const d = img.data, n = img.width * img.height, L = new Uint8ClampedArray(n);
    for (let i = 0, j = 0; i < n; i++, j += 4) L[i] = (d[j] * 77 + d[j + 1] * 150 + d[j + 2] * 29) >> 8;
    return L;
  }
  function toImageData(L, w, h) {
    const out = new ImageData(w, h), d = out.data;
    for (let i = 0, j = 0; i < L.length; i++, j += 4) { d[j] = d[j + 1] = d[j + 2] = L[i]; d[j + 3] = 255; }
    return out;
  }
  function stretchL(L, loP, hiP) {
    const hist = new Uint32Array(256);
    for (let i = 0; i < L.length; i++) hist[L[i]]++;
    const n = L.length; let lo = 0, hi = 255, acc = 0;
    for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= n * loP) { lo = v; break; } }
    acc = 0;
    for (let v = 255; v >= 0; v--) { acc += hist[v]; if (acc >= n * (1 - hiP)) { hi = v; break; } }
    if (hi - lo < 8) hi = Math.min(255, lo + 8);
    const lut = new Uint8ClampedArray(256), k = 255 / (hi - lo);
    for (let v = 0; v < 256; v++) lut[v] = (v - lo) * k;
    const o = new Uint8ClampedArray(L.length);
    for (let i = 0; i < L.length; i++) o[i] = lut[L[i]];
    return o;
  }
  function stretch(img) {
    return toImageData(stretchL(luminance(img), 0.01, 0.97), img.width, img.height);
  }
  // deljenje sa lokalnim prosekom (veliki prozor) -> uklanja senke, pregibe i odsjaj
  function flat(img) {
    const w = img.width, h = img.height, L = luminance(img);
    const W1 = w + 1, I = new Float64Array(W1 * (h + 1));
    for (let y = 0; y < h; y++) {
      let row = 0;
      for (let x = 0; x < w; x++) { row += L[y * w + x]; I[(y + 1) * W1 + x + 1] = I[y * W1 + x + 1] + row; }
    }
    const r = Math.max(8, Math.round(Math.min(w, h) / 14)), o = new Uint8ClampedArray(w * h);
    for (let y = 0; y < h; y++) {
      const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
      for (let x = 0; x < w; x++) {
        const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1);
        const s = I[y1 * W1 + x1] - I[y0 * W1 + x1] - I[y1 * W1 + x0] + I[y0 * W1 + x0];
        const mean = s / ((x1 - x0) * (y1 - y0)) + 1;
        o[y * w + x] = Math.min(255, (L[y * w + x] + 1) / mean * 200);
      }
    }
    return toImageData(stretchL(o, 0.02, 0.9), w, h);
  }

  // ---- dekodiranje
  async function zx(img, opts) {
    const r = await ZXingWASM.readBarcodesFromImageData(img, Object.assign({
      formats: ['QRCode'], maxNumberOfSymbols: 1, tryHarder: true, tryRotate: true,
      tryInvert: false, tryDownscale: true, tryDenoise: false
    }, opts || {}));
    for (const b of r) if (b.isValid && b.text) return b.text;
    return null;
  }
  function js(img, inv) {
    const c = jsQR(img.data, img.width, img.height, { inversionAttempts: inv || 'dontInvert' });
    return c && c.data ? c.data : null;
  }

  // Strategije za kameru — svaki kadar proba jednu, pa sledeći kadar sledeću.
  const LIVE_ZX = [
    img => zx(img),
    img => zx(flat(img), { tryDenoise: true }),
    img => zx(stretch(img), { binarizer: 'GlobalHistogram' }),
    img => zx(img, { binarizer: 'GlobalHistogram' }),
    img => zx(flat(img), { binarizer: 'GlobalHistogram' }),
    img => js(stretch(img))
  ];
  const LIVE_JS = [
    img => js(img),
    img => js(stretch(img)),
    img => js(flat(img)),
    img => js(img, 'attemptBoth')
  ];
  let step = 0;
  async function decodeFrame(img) {
    const list = zxOk ? LIVE_ZX : LIVE_JS;
    const f = list[step++ % list.length];
    try { return await f(img); } catch (e) { console.error(e); return null; }
  }

  // Za sliku iz galerije: probaj sve redom dok nešto ne uspe.
  async function decodeAll(img) {
    await init();
    const list = zxOk ? LIVE_ZX.concat([img => zx(flat(img), { tryDenoise: true, binarizer: 'GlobalHistogram' }), img => js(img, 'attemptBoth')]) : LIVE_JS;
    for (const f of list) {
      try { const t = await f(img); if (t) return t; } catch (e) { console.error(e); }
    }
    return null;
  }

  return { init, decodeFrame, decodeAll, stretch, flat, get zxOk() { return zxOk; } };
})();
