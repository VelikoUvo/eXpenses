'use strict';
// OCR rumunskog fiskalnog računa (bon fiscal) — Tesseract.js lokalno, bez interneta.
// Vraća {idbf, date, time, total, cif, shop, text}

let _ocrProg = null;
const _ocrWorkers = {};
async function ocrWorker(progress, lang) {
  _ocrProg = progress || null;
  lang = lang || 'eng';
  if (_ocrWorkers[lang]) return _ocrWorkers[lang];
  if (!window.Tesseract) await new Promise((ok, bad) => {
    const s = document.createElement('script'); s.src = 'ocr/tesseract.min.js'; s.onload = ok; s.onerror = () => bad(new Error('OCR modul nije učitan')); document.head.appendChild(s);
  });
  const w = await Tesseract.createWorker(lang.split('+'), 1, {
    workerPath: new URL('ocr/worker.min.js', location.href).href,
    corePath: new URL('ocr/', location.href).href,
    langPath: new URL('ocr/', location.href).href,
    gzip: true, cacheMethod: 'none', workerBlobURL: false,
    logger: m => { if (_ocrProg && m.status === 'recognizing text') _ocrProg(Math.round(m.progress * 100)); }
  });
  await w.setParameters({ tessedit_pageseg_mode: '6', preserve_interword_spaces: '1' });
  return (_ocrWorkers[lang] = w);
}

// slika → siva, razvučen kontrast, max 2200 px po dužoj strani
const OCR_MAXPX = 6e6;   // gornja granica piksela po prolazu (memorija na telefonu)
async function ocrPrep(src, mode, part) {
  const bmp = src instanceof Blob ? await createImageBitmap(src) : src;
  const k = Math.min(1, 2200 / Math.max(bmp.width, bmp.height));
  let w = Math.round(bmp.width * k), h = Math.round(bmp.height * k);
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); g.drawImage(bmp, 0, 0, w, h);
  // isecanje na papir: kolone/redovi čija je prosečna svetlina blizu najsvetlijih
  const full = g.getImageData(0, 0, w, h).data, cm = new Float64Array(w), rm = new Float64Array(h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4, v = full[i] + full[i + 1] + full[i + 2]; cm[x] += v; rm[y] += v; }
  const span = (a, n) => { const mx = Math.max.apply(null, a), t = mx * 0.7; let best = [0, n - 1], bl = 0, s0 = -1;
    for (let i = 0; i <= n; i++) { if (i < n && a[i] >= t) { if (s0 < 0) s0 = i; } else if (s0 >= 0) { if (i - s0 > bl) { bl = i - s0; best = [s0, i - 1]; } s0 = -1; } }
    return bl > n * 0.25 ? best : [0, n - 1]; };
  const [x0, x1] = span(cm, w);
  let [y0, y1] = span(rm, h);
  if (part) y0 = Math.round(y0 + (y1 - y0) * part);      // samo donji deo računa, uvećan (ID, datum, iznos su dole)
  if (part || x1 - x0 < w - 10 || y1 - y0 < h - 10) {
    const cw = x1 - x0 + 1, ch = y1 - y0 + 1, z = Math.min(part ? 3 : 2, (part ? 2100 : 1800) / cw, (part ? 7000 : 6000) / ch, Math.sqrt(OCR_MAXPX / (cw * ch)));
    c.width = Math.round(cw * z); c.height = Math.round(ch * z);
    g.imageSmoothingQuality = 'high'; g.drawImage(bmp, x0 / k, y0 / k, cw / k, ch / k, 0, 0, c.width, c.height); w = c.width; h = c.height;
  }
  const d = g.getImageData(0, 0, w, h), p = d.data, hist = new Uint32Array(256);
  for (let i = 0; i < p.length; i += 4) { const y = (p[i] * 299 + p[i + 1] * 587 + p[i + 2] * 114) / 1000 | 0; p[i] = y; hist[y]++; }
  let lo = 0, hi = 255, n = 0, tot = w * h;
  while (lo < 255 && (n += hist[lo]) < tot * 0.02) lo++;
  n = 0; while (hi > 0 && (n += hist[hi]) < tot * 0.02) hi--;
  const sc = 255 / Math.max(1, hi - lo);
  if (mode === 'flat' || mode === 'bin') {
    // izravnavanje osvetljenja (odsjaj, senke, zgužvan papir): svaki piksel prema proseku svoje okoline
    // prosek okoline računa se na 4× smanjenoj mreži (16× manje memorije), pa se svaki piksel deli sa njim
    const W = w, H = h, F = 4, BW = Math.ceil(W / F), BH = Math.ceil(H / F), I = new Float64Array((BW + 1) * (BH + 1));
    for (let by = 0; by < BH; by++) {
      let row = 0;
      for (let bx = 0; bx < BW; bx++) {
        let sum = 0, cnt = 0;
        for (let y = by * F; y < Math.min(H, by * F + F); y++) for (let x = bx * F; x < Math.min(W, bx * F + F); x++) { sum += p[(y * W + x) * 4]; cnt++; }
        row += sum / cnt; I[(by + 1) * (BW + 1) + bx + 1] = I[by * (BW + 1) + bx + 1] + row;
      }
    }
    const rb = Math.max(3, Math.round(W / (mode === 'bin' ? 40 : 24) / F));
    for (let by = 0; by < BH; by++) {
      const y0 = Math.max(0, by - rb), y1 = Math.min(BH, by + rb + 1);
      for (let bx = 0; bx < BW; bx++) {
        const x0 = Math.max(0, bx - rb), x1 = Math.min(BW, bx + rb + 1);
        const mean = Math.max(1, (I[y1 * (BW + 1) + x1] - I[y0 * (BW + 1) + x1] - I[y1 * (BW + 1) + x0] + I[y0 * (BW + 1) + x0]) / ((x1 - x0) * (y1 - y0)));
        for (let y = by * F; y < Math.min(H, by * F + F); y++) for (let x = bx * F; x < Math.min(W, bx * F + F); x++) {
          const i = (y * W + x) * 4, v = p[i];
          p[i] = p[i + 1] = p[i + 2] = mode === 'bin' ? (v < mean * 0.86 ? 0 : 255) : Math.min(255, v / mean * 235);
        }
      }
    }
  } else
  for (let i = 0; i < p.length; i += 4) { const v = Math.max(0, Math.min(255, (p[i] - lo) * sc)); p[i] = p[i + 1] = p[i + 2] = v; }
  g.putImageData(d, 0, 0);
  return c;
}

const ocrDigits = s => s.replace(/[Oo]/g, '0').replace(/[Il|!]/g, '1').replace(/[Ss]/g, '5').replace(/B/g, '8').replace(/Z/g, '2').replace(/\D/g, '');
const ocrNum = s => { const m = s.replace(/[Oo]/g, '0').replace(/\s/g, '').match(/(\d{1,7})[.,](\d{2})(?!\d)/g); return m ? parseFloat(m[m.length - 1].replace(',', '.')) : null; };
const ID_RE = /(?:\bI?D\s*[B8][FE]\b|\b[I1l]?[D0O]\s*[UV]?N[I1l]C\b|\bID\s*B[O0]N\b|\bB[O0]N\s*ID\b)\s*:?/i;
const BRANDS = [[/\bL[I1l|]D[L1l|)]\b/i, 'Lidl'], [/KAUFLAND/i, 'Kaufland'], [/CARREFOUR/i, 'Carrefour'], [/MEGA\s*IMAGE/i, 'Mega Image'], [/\bPROFI\b/i, 'Profi'],
  [/\bPENNY\b/i, 'Penny'], [/AUCHAN/i, 'Auchan'], [/SELGROS/i, 'Selgros'], [/\bMETRO\b/i, 'Metro'], [/\bDM\s*DROGERIE/i, 'dm'], [/\bOMV\b/i, 'OMV'], [/PETROM/i, 'Petrom'],
  [/ROMPETROL/i, 'Rompetrol'], [/LUKOIL/i, 'Lukoil'], [/\bMOL\b/i, 'MOL'], [/DECATHLON/i, 'Decathlon'], [/\bIKEA\b/i, 'IKEA'], [/DEDEMAN/i, 'Dedeman'], [/INTERSPORT/i, 'Intersport'],
  [/HERVIS/i, 'Hervis'], [/PEPCO/i, 'Pepco'], [/ALTEX/i, 'Altex'], [/FLANCO/i, 'Flanco'], [/\bH\s*&\s*M\b/i, 'H&M'], [/\bZARA\b/i, 'Zara'], [/STARBUCKS/i, 'Starbucks'], [/MC\s*DONALD/i, "McDonald's"], [/\bKFC\b/i, 'KFC']];

// poznati CIF-ovi lanaca (kad se ime ne pročita iz zaglavlja)
const CIF_BRANDS = { '15991149': 'Kaufland', '22891860': 'Lidl', '9010121': 'Intersport' };

function plausibleDate(y, m, d) {
  const t = new Date(+y, +m - 1, +d), now = Date.now();
  return t.getMonth() === +m - 1 && t.getTime() < now + 2 * 864e5 && t.getTime() > now - 3 * 365 * 864e5;
}

function parseBonFiscal(text) {
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean), r = { text };
  const letters = l => (l.match(/[A-Z]/gi) || []).length;
  const valAt = i => { const v = ocrNum(lines[i]); if (v != null) return v; const n = lines[i + 1]; return n && letters(n) <= 3 ? ocrNum(n) : null; };
  for (let i = 0; i < lines.length; i++) {
    const L = lines[i], U = L.toUpperCase();
    if (!r.idbf && ID_RE.test(L)) {
      const rest = L.split(ID_RE).slice(1).join(' ').trim(), tok = (rest.replace(/[ \/\\]/g, '').match(/[0-9OoIlBSZ]{20,40}/) || [''])[0];
      const d = ocrDigits(tok); if (d.length >= 28 && d.length <= 36) r.idbf = d;
    }
    if (!r.cif) { const m = U.replace(/\s/g, '').match(/(?:C[I1]F|F[I1]SCAL[AĂ]?|C\.?U\.?I\.?):?(R[O0])?([0-9O]{4,10})(?![0-9])/); if (m) r.cif = ocrDigits(m[2]).replace(/^0+/, ''); }
    const dm = L.match(/(?<!\d)(\d{2})\s*[-.\/]\s*(\d{2})\s*[-.\/]\s*(20\d{2})(?!\d)/);
    if (dm && !r.date && plausibleDate(dm[3], dm[2], dm[1])) r.date = `${dm[3]}-${dm[2]}-${dm[1]}`;
    if (!r.time && /[O0U]RA|DATA/i.test(L)) {
      const tail = L.split(/[O0U]RA\s*:?/i).pop();
      const tm = tail.match(/(?<!\d)([01]\d|2[0-3])\s*[:.\-]\s*([0-5]\d)\s*[:.\-]\s*([0-5]\d)(?!\d)/);
      if (tm) { r.time = `${tm[1]}:${tm[2]}`; r.secs = tm[3]; }
    }
    if (r.bfNo == null) { const m = U.match(/\bBF\s*[.:]?\s*:?\s*([0-9O]{1,5})\b/); if (m) r.bfNo = ocrDigits(m[1]).padStart(4, '0').slice(-4); }
    if (/N[O0]TA\s*DE\s*[I1]NF[O0]RMARE|PR[O0]F[O0]RMA|NU\s*ESTE\s*B[O0]N/i.test(L)) r.notFiscal = true;
  }
  // serija kase: 10 cifara u redu do 2 reda oko „BON FISCAL” (logo + broj)
  const bfAt = lines.findIndex(l => /B\s*[O0]\s*N\s*F\s*[I1l]\s*S\s*C/i.test(l));
  if (bfAt >= 0) for (const j of [bfAt - 1, bfAt + 1, bfAt - 2, bfAt + 2]) {
    if (!lines[j]) continue;
    const tok = lines[j].split(/\s+/).map(ocrDigits).find(x => x.length === 10); if (tok) { r.serial = tok; break; }
  }
  if (!r.idbf) { const m = text.replace(/[ \t\/]/g, '').match(/\d{30,34}/); if (m) r.idbf = m[0]; }

  // IZNOS: TOTAL (i TOTAL DE PLATA), zbir plaćanja (CARD/NUMERAR…), SUBTOTAL, uz proveru PDV-a; vrednost može biti i u sledećem redu
  const item = l => /PER\s*[X%*]|BUC\s*[X%*]|[X%*]\s*\d+[.,]\d{2}\s*=|=|REDUCERE|DISCOUNT/i.test(l);
  const cands = []; let pay = 0, nPay = 0, tva = null;
  lines.forEach((l, i) => {
    if (item(l)) return;
    const U = l.toUpperCase().replace(/\s+/g, ' ');
    if (/[T\[I]?[O0]TAL\s*T[VUW][AR]\b/.test(U) && tva == null) { tva = valAt(i); return; }
    if (/T[VUW][AR]|%/.test(U)) return;
    if (/S[UV]?B\s*T[O0]TA/.test(U)) { const v = valAt(i); if (v) cands.push({ v, src: 'S' }); }
    else if (/(?:^|\W)[T\[I]?[O0]TAL\b/.test(U)) { const v = valAt(i); if (v) cands.push({ v, src: 'T' }); }
    else if (/(?:^|\W)(C?ARD|NUMERAR|CASH|TICHETE?|VOUCHER)\b/.test(U) && !/REST/.test(U)) { const v = valAt(i); if (v) { pay += v; nPay++; } }
  });
  if (nPay) cands.push({ v: Math.round(pay * 100) / 100, src: 'P' });
  const vatOk = v => tva != null && [21, 19, 11, 9, 5].some(q => Math.abs(v * q / (100 + q) - tva) < 0.03);
  r.totalCands = cands.map(c => ({ v: c.v, w: cands.filter(o => Math.abs(o.v - c.v) < 0.005).length + (vatOk(c.v) ? 1 : 0) + (c.src === 'T' ? 0.2 : c.src === 'P' ? 0.1 : 0) }));
  const best = r.totalCands.slice().sort((a, b) => b.w - a.w)[0];
  if (best) { r.total = best.v; r.totalSure = best.w >= 2; }
  if (tva != null && tva > 0 && (!best || tva < best.v)) r.vat = tva;
  // mesto i adresa iz zaglavlja (redovi pre CIF-a)
  const cifI = lines.findIndex(l => /C[I1]F|C[O0]D\s*[I1]?DENT|C[O0]D\s*F[I1]SCAL/i.test(l)), hdr = lines.slice(0, cifI >= 0 ? cifI : 8);
  for (const l of hdr) {
    const U = l.toUpperCase();
    const cm = U.match(/MUNICIPIUL\s+([A-Z\- ]{3,})|\bORA[SȘ]\s+([A-Z\- ]{3,})|\bSAT\s+([A-Z\- ]{3,}?)(?:[,.]|$)|\bLOC(?:ALITATEA)?\.?\s+([A-Z\- ]{3,})/);
    if (cm && !r.city) r.city = (cm[1] || cm[2] || cm[3] || cm[4]).replace(/[, ]+$/, '').trim();
    const jm = U.match(/\bJUD\.?\s*([A-Z\- ]{3,}?)(?:,|$)/); if (jm && !r.county) r.county = jm[1].trim();
    if (!r.address && /\b(STR(ADA)?|CALEA|BD|BULEVARDUL|SOS(EAUA)?|PIATA|B-DUL|ALEEA)\b\.?/.test(U) && /\d/.test(U)) r.address = l.replace(/\s{2,}/g, ' ').replace(/^[^A-Z0-9]+/i, '');
  }
  if (r.city) { r.city = r.city.split(/\s{2,}|[,.]|\bC[O0]\w{0,3}NA\b|\bJUD\b/)[0].trim().split(/\s+/).slice(-3).join(' '); if (r.city.length < 3) delete r.city; }

  // prodavnica: poznati lanci, inače red iz zaglavlja pre CIF-a
  const br = BRANDS.find(([re]) => re.test(text)) || (r.cif && CIF_BRANDS[r.cif] ? [0, CIF_BRANDS[r.cif]] : null); if (br) r.shop = br[1];
  else {
    const cifAt = lines.findIndex(l => /C[I1]F|C[O0]D\s*F[I1]SCAL/i.test(l));
    const head = lines.slice(0, cifAt >= 0 ? Math.min(cifAt, 6) : 0).filter(l => letters(l) >= l.replace(/\s/g, '').length * 0.7 && l.length >= 4 && !/STR\.|NR\.|SECTOR|PIATA|BD\.|CALEA|SOS\.|JUD\.|N[O0]TA/i.test(l)).map(l => l.replace(/[\[\]|{}]/g, 'I'));
    r.shop = (head.find(l => !/\bS\.?R\.?L\b|\bS\.?A\.?$/i.test(l)) || head[0] || '').replace(/\s{2,}/g, ' ');
  }
  return r;
}

// stavke sa rumunskog računa: „NAZIV   12,49 B” (ili naziv u redu iznad), količina „1,000 BUC x 12,49” se preskače, popust se oduzima
function parseOcrItems(text) {
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean), items = [];
  const amtRe = /(-?\d{1,5}[.,]\d{2})\s*(-?)\s*[A-E8]?\W{0,3}$/;
  const start = Math.max(0, lines.findIndex(l => /C[I1]F|F[I1]SCAL|^\W*LE[I1]\W*$/i.test(l)) + 1);
  let prevName = '';
  for (let i = start; i < lines.length; i++) {
    const L = lines[i], U = L.toUpperCase();
    if (/S[UV]?B\s*T[O0]TA|(?:^|\W)[T\[I]?[O0]TAL\b/.test(U)) break;
    const letters = (L.match(/[A-Z]/gi) || []).length;
    const qty = /\d+[.,]\d{3}\s*(B\w{0,2}|KG|L)\s*[X%*x]|\d+[.,]\d{3}\s*(BUC|BU|KG|BC|L)\b|\bPER\s*[X%*]|\bB[UO][CG]\w?\s*[Xx%*]\s*\d/i.test(L);
    const eq = L.match(/=\s*(\d{1,5}[.,]\d{2})/);
    if (/DISCOUNT|REDUCERE|RED\.|DISC\./i.test(U)) { const m = L.match(/(\d{1,5}[.,]\d{2})/); if (m) items.push({ name: 'Popust', total: -parseFloat(m[1].replace(',', '.')) }); prevName = ''; continue; }
    if (eq) { items.push({ name: prevName || 'Artikal', total: parseFloat(eq[1].replace(',', '.')) }); prevName = ''; continue; }
    if (qty) continue;
    const m = L.match(amtRe);
    const nameHere = m ? L.slice(0, m.index).replace(/[|§¢©®;:_~]+/g, ' ').replace(/\s{2,}/g, ' ').trim() : '';
    if (m && (nameHere.match(/[A-Z]/gi) || []).length >= 3) {
      items.push({ name: nameHere.replace(/^\d{6,}\s*/, '').replace(/^[^A-Za-z]+/, '').replace(/[^A-Za-z0-9%.)]+$/, ''), total: parseFloat(m[1].replace(',', '.')) * (m[2] ? -1 : 1) }); prevName = '';
    } else if (m && prevName) { items.push({ name: prevName, total: parseFloat(m[1].replace(',', '.')) }); prevName = ''; }
    else if (letters >= 3) prevName = L.replace(/^\d{6,}\s*/, '').replace(/[|§¢©®;_~]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
  }
  return items.filter(it => it.total && Math.abs(it.total) < 1e5);
}

// datum/vreme ugrađeni u ID: serija(10) + YYYYMMDD + HHMMSS + Z(4) + BF(4)
function idParts(v) {
  if (!v || v.length !== 32) return null;
  const d = v.substr(10, 8).match(/^(20\d\d)(\d\d)(\d\d)$/), t = v.substr(18, 6).match(/^([01]\d|2[0-3])([0-5]\d)([0-5]\d)$/);
  return { date: d && plausibleDate(d[1], d[2], d[3]) ? `${d[1]}-${d[2]}-${d[3]}` : null, time: t ? `${t[1]}:${t[2]}` : null };
}

async function ocrBonFiscal(src, progress, mode, part) {
  const [w, c] = await Promise.all([ocrWorker(progress), ocrPrep(src, mode, part)]);
  const { data } = await w.recognize(c);
  const r = parseBonFiscal(data.text || '');
  r.mode = (mode || 'plain') + (part ? '@' + part : '');
  if (!part) r.items = parseOcrItems(data.text || '');
  // red sa ID-om ponovo, samo cifre (preciznije za 5/6/8)
  const ln = (data.lines || []).find(l => ID_RE.test(l.text));
  if (ln) {
    const b = ln.bbox, pad = Math.round((b.y1 - b.y0) * 0.25);
    const x0 = Math.max(0, b.x0 + (b.x1 - b.x0) * 0.2 | 0);
    await w.setParameters({ tessedit_pageseg_mode: '7', tessedit_char_whitelist: '0123456789' });
    try {
      const rr = await w.recognize(c, { rectangle: { left: x0, top: Math.max(0, b.y0 - pad), width: b.x1 - x0, height: b.y1 - b.y0 + 2 * pad } });
      const m = (rr.data.text || '').replace(/\s/g, '').match(/\d{30,34}/);
      if (m) r.idbf2 = m[0];
    } finally { await w.setParameters({ tessedit_pageseg_mode: '6', tessedit_char_whitelist: '' }); }
  }
  c.width = c.height = 0;   // oslobodi memoriju
  return r;
}

// Više prolaza (obična slika, izravnato osvetljenje, crno-belo) i glasanje po poljima i po svakoj cifri ID-a.
async function ocrAll(file, progress) {
  // [obrada, deo računa]: ceo račun, pa uvećan donji deo (dugački računi imaju sitna slova)
  const modes = [['plain', 0], ['flat', 0.5], ['bin', 0.5], ['flat', 0]], res = [];
  const bmp = await createImageBitmap(file);     // slika se dekodira samo jednom
  try {
    for (let k = 0; k < modes.length; k++) {
      res.push(await ocrBonFiscal(bmp, p => progress && progress(Math.round((k * 100 + p) / modes.length), k + 1, modes.length), modes[k][0], modes[k][1]));
      const m = mergeOcr(res);
      if (m.idbf && m.idbf.length === 32 && m.idOk && m.totalSure && m.date && (k > 0 || m.idAgree)) return m;   // čist račun — dovoljno
    }
    return mergeOcr(res);
  } finally { if (bmp.close) bmp.close(); }
}

function mergeOcr(res) {
  const vote = arr => { const t = {}; arr.forEach(([v, w]) => { if (v != null && v !== '') t[v] = (t[v] || 0) + (w || 1); }); const e = Object.entries(t).sort((a, b) => b[1] - a[1])[0]; return e ? { v: e[0], w: e[1] } : null; };
  // ID: svi pročitani 32-cifreni + posebno odštampana polja kao glasovi za svoje pozicije
  const ids = []; res.forEach(r => [r.idbf2, r.idbf].forEach((v, i) => { if (v && v.length === 32) ids.push([v, i === 0 ? 1.2 : 1]); }));
  let idbf = null;
  if (ids.length) {
    const pos = Array.from({ length: 32 }, () => ({}));
    const add = (s, at, w) => { for (let i = 0; i < s.length; i++) pos[at + i][s[i]] = (pos[at + i][s[i]] || 0) + w; };
    ids.forEach(([v, w]) => add(v, 0, w));
    res.forEach(r => {
      if (r.serial) add(r.serial, 0, 0.9);
      if (r.date) add(r.date.replace(/-/g, ''), 10, 0.9);
      if (r.time) add(r.time.replace(':', ''), 18, 0.9);
      if (r.secs) add(r.secs, 22, 0.9);
      if (r.bfNo) add(r.bfNo, 28, 0.9);
    });
    idbf = pos.map(t => Object.entries(t).sort((a, b) => b[1] - a[1])[0][0]).join('');
  } else {
    idbf = res.map(r => r.idbf2 || r.idbf).filter(Boolean).sort((a, b) => Math.abs(a.length - 32) - Math.abs(b.length - 32))[0] || null;
  }
  const ip = idParts(idbf) || {};
  const date = vote(res.map(r => [r.date, 1]).concat([[ip.date, 1.5]]));
  const time = vote(res.map(r => [r.time, 1]).concat([[ip.time, 1.5]]));
  const tot = vote([].concat(...res.map(r => (r.totalCands || []).map(c => [c.v, c.w]))));
  const shop = res.map(r => r.shop).find(s => s && BRANDS.some(b => b[1] === s)) || res.map(r => r.shop).find(Boolean) || '';
  return {
    idbf, date: date && date.v, time: time && time.v, total: tot ? +tot.v : null,
    totalSure: !!tot && (tot.w >= 2 * Math.max(1, res.length - 0.5) || (res.length === 1 && tot.w >= 2)),
    idOk: !!(ip.date && date && ip.date === date.v && ip.time && time && ip.time === time.v),
    idAgree: !!idbf && ids.length >= 2 && ids.every(([v]) => v === idbf) && res.every(r => !r.serial || r.serial === idbf.slice(0, 10)) && res.every(r => !r.bfNo || r.bfNo === idbf.slice(28)),
    items: (() => {   // stavke iz prolaza čiji zbir najbolje odgovara iznosu
      const t = tot ? +tot.v : null, cand = res.filter(r => r.items && r.items.length).map(r => ({ it: r.items, d: t ? Math.abs(r.items.reduce((a, x) => a + x.total, 0) - t) : 0 }));
      cand.sort((a, b) => a.d - b.d); return cand.length ? cand[0].it : [];
    })(),
    shop, cif: (vote(res.map(r => [r.cif, 1])) || {}).v || '',
    dbg: res.map(r => ({ m: r.mode, id: r.idbf, id2: r.idbf2, ser: r.serial, d: r.date, t: r.time, bf: r.bfNo, tc: r.totalCands, shop: r.shop })),
    vat: (vote(res.map(r => [r.vat, 1])) || {}).v, city: (vote(res.map(r => [r.city ? r.city.replace(/\b\w/g, x => x).toLowerCase().replace(/(^|[\s-])\w/g, m => m.toUpperCase()) : null, 1])) || {}).v,
    address: res.map(r => r.address).find(Boolean) || '', county: res.map(r => r.county).find(Boolean) || '', notFiscal: res.some(r => r.notFiscal), passes: res.length, text: res[0].text
  };
}


// ------------------------------------------------------------------ srpski fiskalni račun bez čitljivog QR koda
// Čitaju se 4 podatka za proveru na PURS-u: ukupan iznos, ПФР време, ПФР број рачуна, Бројач рачуна.
// Provera: treći deo broja računa = drugi broj u brojaču (npr. …-261780 i 259875/261780ПП).
const CYR2LAT_LOOK = { 'А': 'A', 'В': 'B', 'Е': 'E', 'К': 'K', 'М': 'M', 'Н': 'H', 'О': 'O', 'Р': 'P', 'С': 'C', 'Т': 'T', 'Х': 'X', 'У': 'Y', 'Ј': 'J', 'З': '3', 'Ѕ': 'S' };
const latLook = s => s.toUpperCase().replace(/[АВЕКМНОРСТХУЈЗЅ]/g, c => CYR2LAT_LOOK[c] || c);

function parseSrReceipt(text) {
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean), r = { text };
  const flat = lines.join('\n');
  // ПФР број рачуна: XXXXXXXX-XXXXXXXX-N
  for (const l of lines) {
    const u = latLook(l).replace(/\s+/g, '');
    const m = u.match(/([A-Z0-9]{8})[-–—_~]([A-Z0-9]{8})[-–—_~](\d{1,10})/);
    if (m) { r.num = `${m[1]}-${m[2]}-${m[3]}`; r.numN = m[3]; break; }
  }
  // Бројач рачуна: N/MПП (ili ПР, НП, НР, AП, AP…)
  for (const l of lines) {
    const m = l.replace(/\s+/g, '').match(/(\d{1,10})[\/|\\Il1](\d{1,10})([ПНAАPРNH]{1,2}[ПРPNH]?)/i);
    if (m && /[ПНAАPРNH]/i.test(m[3]) && !/\d{2}[.:]\d{2}/.test(l)) {
      // oznaka: ПП (prodaja), ПР (refundacija), НП/НР (obuka), АП/АР (avans); OCR meša П/N/H i Р/P/R
      const x = latLook(m[3]);
      const s1 = { 'П': 'П', 'H': 'Н', 'N': 'Н', 'A': 'А' }[x[0]] || 'П', s2 = { 'П': 'П', 'P': 'Р', 'R': 'Р' }[x[1]] || 'П';
      const suf = s1 + s2;
      r.cnt = `${m[1]}/${m[2]}${suf}`; r.cntN = m[2]; break;
    }
  }
  // ПФР време: dd.mm.yyyy. hh:mm:ss  (red sa „ПФР” ima prednost)
  const tre = /(\d{2})\s*[.,]\s*(\d{2})\s*[.,]\s*(20\d{2})\.?\s+(\d{2})\s*[:.]\s*(\d{2})\s*[:.]\s*(\d{2})/;
  const tl = lines.find(l => /ПФР|PFR|ПФ|време|vreme/i.test(l) && tre.test(l)) || lines.find(l => tre.test(l));
  if (tl) { const m = tl.match(tre); if (plausibleDate(m[3], m[2], m[1])) { r.date = `${m[3]}-${m[2]}-${m[1]}`; r.time = `${m[4]}:${m[5]}:${m[6]}`; } }
  // Ukupan iznos: „Укупан износ:” (ne „пореза”), pa plaćanje (Готовина, Платна картица, Пренос на рачун, Ваучер, Инстант плаћање…)
  const amt = l => { const m = l.replace(/\s/g, '').match(/(\d{1,3}(?:\.\d{3})*|\d+),(\d{2})(?!\d)/g); return m ? parseFloat(m[m.length - 1].replace(/\./g, '').replace(',', '.')) : null; };
  const valAt = i => { const v = amt(lines[i]); if (v != null) return v; return lines[i + 1] && !/[А-Яа-яA-Za-z]{3}/.test(lines[i + 1]) ? amt(lines[i + 1]) : null; };
  const cands = [];
  lines.forEach((l, i) => {
    const u = l.toUpperCase();
    if (/УКУПАН\s*ИЗНОС|UKUPAN\s*IZNOS|УКУПАН|UKUPAN/.test(u) && !/ПОРЕЗ|POREZ/.test(u)) { const v = valAt(i); if (v) cands.push([v, 2]); }
    else if (/ГОТОВИН|GOTOVIN|КАРТИЦ|KARTIC|ПРЕНОС|PRENOS|ВАУЧЕР|VAUCER|ИНСТАНТ|INSTANT|ЧЕК\b|CEK\b/.test(u)) { const v = valAt(i); if (v) cands.push([v, 1]); }
  });
  const t = {}; cands.forEach(([v, w]) => { t[v] = (t[v] || 0) + w; });
  const best = Object.entries(t).sort((a, b) => b[1] - a[1])[0];
  if (best) { r.amt = +best[0]; r.amtW = best[1]; }
  return r;
}

async function ocrSrText(bmp, progress, mode, part, lang) {
  const [w, c] = await Promise.all([ocrWorker(progress, lang || 'srp+eng'), ocrPrep(bmp, mode, part)]);
  const { data } = await w.recognize(c);
  let text = data.text || '', numLine = '';
  // red sa „ПФР број рачуна” još jednom, samo latinična slova, cifre i crtica (Z/2, O/0, G/6…)
  if (lang === 'eng') {
    const ln = (data.lines || []).find(l => /[A-Z0-9]{5,}\s*-\s*[A-Z0-9]{5,}\s*-\s*\d/.test(latLook(l.text)));
    if (ln) {
      const b = ln.bbox, pad = Math.round((b.y1 - b.y0) * 0.3);
      await w.setParameters({ tessedit_pageseg_mode: '7', tessedit_char_whitelist: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-:/' });
      try {
        const rr = await w.recognize(c, { rectangle: { left: Math.max(0, b.x0 - pad), top: Math.max(0, b.y0 - pad), width: Math.min(c.width - Math.max(0, b.x0 - pad), b.x1 - b.x0 + 2 * pad), height: b.y1 - b.y0 + 2 * pad } });
        numLine = rr.data.text || '';
      } finally { await w.setParameters({ tessedit_pageseg_mode: '6', tessedit_char_whitelist: '' }); }
    }
  }
  c.width = c.height = 0;
  return numLine ? numLine + '\n' + text : text;
}

// glasanje po znaku za nizove iste dužine (većina po poziciji)
function voteChars(list) {
  if (!list.length) return null;
  const lens = {}; list.forEach(s => { lens[s.length] = (lens[s.length] || 0) + 1; });
  const L = +Object.entries(lens).sort((a, b) => b[1] - a[1])[0][0];
  const same = list.filter(s => s.length === L);
  return Array.from({ length: L }, (_, i) => { const t = {}; same.forEach(s => { t[s[i]] = (t[s[i]] || 0) + 1; }); return Object.entries(t).sort((a, b) => b[1] - a[1])[0][0]; }).join('');
}

function mergeSr(res) {
  const nums = res.map(r => r.num).filter(Boolean).map(n => n.split('-'));
  const cnts = res.map(r => r.cnt).filter(Boolean).map(c => { const [a, rest] = c.split('/'); const d = rest.match(/^\d+/)[0]; return [a, d, rest.slice(d.length)]; });
  let num = null, cnt = null;
  if (nums.length) {
    // prva dva dela su na većini kasa ista („zatražio” i „potpisao”) — ako je tako, glasaju zajedno
    const sameHalves = nums.filter(n => n[0] === n[1]).length * 2 >= nums.length;
    const A = voteChars(sameHalves ? nums.flatMap(n => [n[0], n[1]]) : nums.map(n => n[0]));
    const B = sameHalves ? A : voteChars(nums.map(n => n[1]));
    const C = voteChars(nums.map(n => n[2])) || voteChars(cnts.map(c => c[1]));   // završni broj = broj u brojaču (brojač je nepouzdaniji zbog „ПП”)
    num = `${A}-${B}-${C}`;
  }
  if (cnts.length) {
    const first = voteChars(cnts.map(c => c[0]));
    const second = num ? num.split('-')[2] : voteChars(cnts.map(c => c[1]));
    const sufT = {}; cnts.forEach(c => { sufT[c[2]] = (sufT[c[2]] || 0) + 1; });
    cnt = `${first}/${second}${Object.entries(sufT).sort((a, b) => b[1] - a[1])[0][0]}`;
  }
  const dtT = {}; res.forEach(r => { if (r.date) { const k = r.date + 'T' + r.time; dtT[k] = (dtT[k] || 0) + 1; } });
  const dt = Object.entries(dtT).sort((a, b) => b[1] - a[1])[0];
  const aT = {}; res.forEach(r => { if (r.amt) aT[r.amt] = (aT[r.amt] || 0) + (r.amtW || 1); });
  const am = Object.entries(aT).sort((a, b) => b[1] - a[1])[0];
  // „sigurno”: bar dva prolaza daju potpuno iste podatke
  const sig = r => [r.num, r.cnt && r.cnt.split('/')[0], r.date, r.time, r.amt].join('|');
  const sigs = {}; res.forEach(r => { if (r.num && r.date && r.amt) sigs[sig(r)] = (sigs[sig(r)] || 0) + 1; });
  const agree = Object.values(sigs).some(n => n >= 2);
  return { num, cnt, date: dt ? dt[0].split('T')[0] : null, time: dt ? dt[0].split('T')[1] : null, amt: am ? +am[0] : null, sure: agree, passes: res.length };
}

// više prolaza (srpsko i englesko prepoznavanje, razne obrade slike) i glasanje po znaku
async function ocrSerbian(file, progress) {
  const modes = [['plain', 0.35, 'srp+eng'], ['flat', 0.35, 'eng'], ['flat', 0.35, 'srp+eng'], ['plain', 0.35, 'eng'], ['bin', 0.35, 'srp+eng'], ['flat', 0, 'srp+eng']], res = [];
  const bmp = await createImageBitmap(file);
  try {
    for (let k = 0; k < modes.length; k++) {
      const text = await ocrSrText(bmp, p => progress && progress(Math.round((k * 100 + p) / modes.length), k + 1, modes.length), modes[k][0], modes[k][1], modes[k][2]);
      const r = parseSrReceipt(text);
      if (modes[k][2] === 'eng') { delete r.cnt; }        // oznaku brojača (ПП) čita samo srpsko prepoznavanje
      res.push(r);
      const m = mergeSr(res);
      if (m.sure && m.cnt && k >= 2) return m;
    }
    return mergeSr(res);
  } finally { if (bmp.close) bmp.close(); }
}
