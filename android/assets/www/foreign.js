// Računi iz drugih zemalja i preračunavanje u RSD po srednjem kursu NBS.
// Kursevi: kurs.resenje.org (podaci NBS), keš u kv('fx') — ulazi i u bekap.
'use strict';

const CURRENCIES = ['RSD', 'EUR', 'USD', 'CHF', 'GBP', 'BAM', 'HUF', 'RON', 'MKD', 'ALL', 'CZK', 'PLN', 'SEK', 'NOK', 'DKK',
  'CAD', 'AUD', 'JPY', 'CNY', 'TRY', 'RUB'];

const COUNTRIES = {
  RS: { name: 'Srbija', flag: '🇷🇸', cur: 'RSD' },
  HR: { name: 'Hrvatska', flag: '🇭🇷', cur: 'EUR' },
  BA: { name: 'Bosna i Hercegovina', flag: '🇧🇦', cur: 'BAM' },
  ME: { name: 'Crna Gora', flag: '🇲🇪', cur: 'EUR' },
  SI: { name: 'Slovenija', flag: '🇸🇮', cur: 'EUR' },
  AT: { name: 'Austrija', flag: '🇦🇹', cur: 'EUR' },
  SK: { name: 'Slovačka', flag: '🇸🇰', cur: 'EUR' },
  HU: { name: 'Mađarska', flag: '🇭🇺', cur: 'HUF' },
  RO: { name: 'Rumunija', flag: '🇷🇴', cur: 'RON' },
  MK: { name: 'Severna Makedonija', flag: '🇲🇰', cur: 'MKD' },
  AL: { name: 'Albanija', flag: '🇦🇱', cur: 'ALL' },
  BG: { name: 'Bugarska', flag: '🇧🇬', cur: 'EUR' },
  US: { name: 'SAD (Amerika)', flag: '🇺🇸', cur: 'USD' },
  XX: { name: 'Druga zemlja', flag: '🌍', cur: 'EUR' }
};

const NO_NBS = ['ALL'];   // nema ih na kursnoj listi NBS
const Fx = (() => {
  let cache = null;
  const load = () => { if (!cache) { try { cache = JSON.parse(A.kvGet('fx') || '{}'); } catch (e) { cache = {}; } } return cache; };
  const save = () => A.kvSet('fx', JSON.stringify(cache));
  const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

  // RSD za 1 jedinicu valute na dan (ako taj dan nema kursne liste — prethodni radni dan)
  async function rate(code, when) {
    code = String(code || 'RSD').toUpperCase();
    if (code === 'RSD') return { rate: 1, date: '' };
    if (NO_NBS.includes(code)) return cross(code, when);
    const c = load();
    let d = new Date(when || Date.now());
    if (d > new Date()) d = new Date();
    for (let i = 0; i < 6; i++, d = new Date(d.getTime() - 864e5)) {
      const key = code + '|' + iso(d);
      if (c[key]) return c[key];
      const r = await fetchPage(`https://kurs.resenje.org/api/v1/currencies/${code.toLowerCase()}/rates/${iso(d)}`);
      if (!r.ok) { if (/HTTP 404/.test(r.body)) continue; return null; }   // nema mreže
      try {
        const j = JSON.parse(r.body);
        const mid = +j.exchange_middle, par = +j.parity || 1;
        if (!(mid > 0)) continue;
        const v = { rate: mid / par, date: j.date || iso(d) };
        c[key] = v; c[code + '|last'] = v; save();
        return v;
      } catch (e) { continue; }
    }
    return null;
  }
  // albanski lek (nema ga na listi NBS): zvanični kurs Banke Albanije za EUR (leka za 1 EUR) i srednji kurs NBS za EUR.
  // Banka Albanije na stranici objavljuje samo važeću listu, pa se za stariji račun uzima prvi kurs koji je preuzet.
  async function cross(code, when) {
    const c = load(), d = new Date(Math.min(+new Date(when || Date.now()), Date.now())), key = code + '|' + iso(d);
    if (c[key]) return c[key];
    const eur = await rate('EUR', d); if (!eur) return null;
    let per = 0, bd = '';
    const r = await fetchPage('https://www.bankofalbania.org/Tregjet/Kursi_zyrtar_i_kembimit/');
    if (r.ok) {
      const m = r.body.match(/>\s*EUR\s*<\/td>\s*<td[^>]*>\s*([\d.,]+)/i), dt = r.body.match(/P[eë&;a-z]*rdit[eë&;a-z]*simi i fundit:[^\d]*(\d{2})\.(\d{2})\.(\d{4})/i);
      if (m) per = parseFloat(m[1].replace(',', '.'));
      if (dt) bd = `${dt[3]}-${dt[2]}-${dt[1]}`;
    }
    if (!(per > 0)) { const l = c[code + '|last']; return l || null; }
    const out = { rate: eur.rate / per, date: bd || eur.date, via: `EUR · Banka Albanije ${per.toLocaleString('sr-RS')} ALL/EUR` };
    c[key] = out; c[code + '|last'] = out; save();
    return out;
  }
  // kurs iz keša bez mreže: na dan ili do 6 dana ranije (vikend, praznik)
  function sync(code, when) {
    code = String(code || 'RSD').toUpperCase(); if (code === 'RSD') return 1;
    const c = load(); let d = new Date(when || Date.now());
    for (let i = 0; i < 7; i++, d = new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1)) { const v = c[code + '|' + iso(d)]; if (v) return v.rate; }
    return null;
  }
  // poslednji poznati kurs (bez mreže) — za zbirove ušteđevine
  const last = code => code === 'RSD' ? 1 : ((load()[String(code).toUpperCase() + '|last'] || {}).rate || null);
  async function refreshLatest(codes) {
    let changed = false;
    for (const c of new Set(codes)) if (c && c !== 'RSD') { const before = last(c); const r = await rate(c, Date.now()); if (r && r.rate !== before) changed = true; }
    return changed;
  }
  return { rate, last, sync, refreshLatest };
})();

// ------------------------------------------------------------------ prepoznavanje QR kodova stranih računa
function parseForeign(raw) {
  const t = String(raw || '').trim();
  let m;
  // Hrvatska: https://porezna.gov.hr/rn?jir=…&datv=20230615_1045&izn=5,00
  if (/porezna\.gov\.hr\/rn/i.test(t)) {
    const q = k => { const x = t.match(new RegExp('[?&]' + k + '=([^&#]+)', 'i')); return x ? decodeURIComponent(x[1]) : ''; };
    const id = q('jir') || q('zki'), dv = q('datv'), izn = q('izn');
    let time = '';
    if ((m = dv.match(/^(\d{4})(\d{2})(\d{2})_?(\d{2})(\d{2})/))) time = new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5]).toISOString();
    let total = NaN;
    if (izn) total = /[.,]/.test(izn) ? parseMoney(izn) : (+izn) / 100;
    return { cc: 'HR', id, time, total, currency: time && new Date(time) < new Date(2023, 0, 1) ? 'HRK' : 'EUR', verifyUrl: t };
  }
  // Crna Gora (EFI): https://mapr.tax.gov.me/ic/#/verify?iic=…&tin=…&crtd=2024-…&prc=12.50
  if (/tax\.gov\.me/i.test(t)) {
    const q = k => { const x = t.match(new RegExp('[?&]' + k + '=([^&#]+)', 'i')); return x ? decodeURIComponent(x[1]) : ''; };
    const crtd = q('crtd');
    return { cc: 'ME', id: q('iic'), time: crtd && !isNaN(new Date(crtd)) ? new Date(crtd).toISOString() : '', total: parseFloat(q('prc')), currency: 'EUR', verifyUrl: t, pib: q('tin') };
  }
  // Albanija (isti sistem kao Crna Gora): https://efiskalizimi-app.tatime.gov.al/invoice-check/#/verify?iic=…&tin=…&crtd=…&prc=…
  if (/tatime\.gov\.al/i.test(t)) {
    const q = k => { const x = t.match(new RegExp('[?&]' + k + '=([^&#]+)', 'i')); return x ? decodeURIComponent(x[1].replace(/\+/g, '%2B')) : ''; };
    const crtd = q('crtd').replace(/ (\d{2}:?\d{2})$/, '+$1');   // „+“ iz vremenske zone često stigne kao razmak
    return { cc: 'AL', id: q('iic'), time: crtd && !isNaN(new Date(crtd)) ? new Date(crtd).toISOString() : '', total: parseFloat(q('prc')), currency: 'ALL', verifyUrl: t, pib: q('tin') };
  }
  // TaxCore van Srbije (npr. Republika Srpska): isti „vl” zapis kao kod nas
  if (/^https?:\/\/[^/]+\/v\/?\?(.*&)?vl=/i.test(t) && !PURS_RE.test(t)) {
    const v = decodeVl(t), host = (t.match(/^https?:\/\/([^/]+)/i) || [])[1] || '';
    const cc = /\.ba$|srpsk|poreskaupravars|\brs\.ba/i.test(host) ? 'BA' : /\.me$/i.test(host) ? 'ME' : /\.mk$/i.test(host) ? 'MK' : 'XX';
    return { cc, id: v.number || t.replace(/^.*vl=/, '').slice(0, 60), time: v.time || '', total: v.totalNum, currency: COUNTRIES[cc].cur, verifyUrl: t };
  }
  // Austrija (RKSV): _R1-AT1_KasaID_BrojRačuna_2024-01-31T12:34:56_Iznos20_Iznos10_Iznos13_Iznos0_IznosPoseban_…
  if (/^_R1-AT\d_/.test(t)) {
    const p = t.split('_');
    const amt = s => parseFloat(String(s || '0').replace(',', '.')) || 0;
    const total = amt(p[5]) + amt(p[6]) + amt(p[7]) + amt(p[8]) + amt(p[9]);
    return { cc: 'AT', id: p[2] + '/' + p[3], time: !isNaN(new Date(p[4])) ? new Date(p[4]).toISOString() : '', total: Math.round(total * 100) / 100, currency: 'EUR', verifyUrl: '' };
  }
  // Slovačka (eKasa): online račun ima samo ID „O-“ + 32 heks. znaka; iznos, datum i stavke daje servis finansijske uprave
  if ((m = t.match(/^O-[0-9A-F]{32}$/i))) {
    const id = t.toUpperCase();
    return { cc: 'SK', id, time: '', total: NaN, currency: 'EUR', verifyUrl: SK_PORTAL + id };
  }
  // Slovačka, offline račun: OKP:kod kase:YYMMDDHHMMSS:broj računa:iznos
  if ((m = t.match(/^([0-9A-F]{8}(?:-[0-9A-F]{8}){4}):(\d{5,20}):(\d{12}):(\d+):(-?\d+(?:\.\d{1,2})?)$/i))) {
    const dt = m[3], time = new Date(2000 + +dt.slice(0, 2), +dt.slice(2, 4) - 1, +dt.slice(4, 6), +dt.slice(6, 8), +dt.slice(8, 10), +dt.slice(10, 12));
    return { cc: 'SK', id: m[1].toUpperCase(), time: isNaN(time) ? '' : time.toISOString(), total: parseFloat(m[5]), currency: 'EUR', verifyUrl: '' };
  }
  // Slovenija (FURS): 60 cifara = ZOI(39) + PIB(8) + datum/vreme YYMMDDHHMMSS(12) + kontrolna(1). Iznos nije u kodu.
  if (/^\d{60}$/.test(t)) {
    const dt = t.slice(47, 59);
    const time = new Date(2000 + +dt.slice(0, 2), +dt.slice(2, 4) - 1, +dt.slice(4, 6), +dt.slice(6, 8), +dt.slice(8, 10), +dt.slice(10, 12));
    return { cc: 'SI', id: t.slice(0, 39), time: isNaN(time) ? '' : time.toISOString(), total: NaN, currency: 'EUR', verifyUrl: '', pib: t.slice(39, 47) };
  }
  return null;
}

// ------------------------------------------------------------------ Slovačka: eKasa
// Javni servis stranice za proveru računa (opd.financnasprava.sk). Zvaničnog API-ja nema, a servis ponekad
// odbija upite (npr. van Slovačke) — tada korisnik upiše iznos sam, a stavke se pokušaju kasnije.
const SK_PORTAL = 'https://opd.financnasprava.sk/#!/check?id=';
const ekasaCache = {};
async function ekasaFind(id) {
  if (ekasaCache[id]) return ekasaCache[id];
  const r = await new Promise(res => {
    const cb = 'f' + (++fetchSeq); fetchCbs[cb] = res;
    const body = JSON.stringify({ receiptId: id }), url = 'https://ekasa.financnasprava.sk/mdu/api/v1/opd/receipt/find';
    if (A.fetchPost) A.fetchPost(url, body, 'application/json', cb);
    else fetch(url, { method: 'POST', body, headers: { 'Content-Type': 'application/json' } })
      .then(x => x.text().then(t => App.onFetched(cb, x.ok, x.ok ? t : 'HTTP ' + x.status))).catch(e => App.onFetched(cb, false, String(e)));
  });
  if (!r.ok) throw new Error(/Request Rejected/i.test(r.body) ? 'servis eKasa je odbio upit' : r.body.slice(0, 120));
  let j; try { j = JSON.parse(r.body); } catch (e) { throw new Error('servis eKasa je odbio upit'); }
  const x = j.receipt || j;
  if (!x || x.totalPrice == null) throw new Error('račun nije pronađen u eKasi');
  const o = x.organization || {}, u = x.unit || {};
  const dm = String(x.issueDate || x.createDate || '').match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  const time = dm ? new Date(+dm[3], dm[2] - 1, +dm[1], +dm[4], +dm[5], +(dm[6] || 0)) : new Date(x.issueDate || x.createDate);
  const street = (u.streetName || o.streetName || '') + (u.buildingNumber || o.buildingNumber ? ' ' + (u.buildingNumber || o.buildingNumber) : '');
  const items = (x.items || []).filter(it => it && it.name).map(it => {
    const q = +it.quantity;
    return Object.assign({ name: String(it.name).trim(), total: Math.round(+it.price * 100) / 100 }, q > 0 ? { qty: q } : {});
  }).filter(it => !isNaN(it.total));
  return (ekasaCache[id] = { total: +x.totalPrice, time: isNaN(time) ? '' : time.toISOString(), shop: o.name || u.name || '',
    address: street.trim(), city: u.municipality || o.municipality || '', ico: x.ico || o.ico || '', items });
}

// ------------------------------------------------------------------ unos/izmena stranog računa
async function editForeign(f, existingId) {
  editForeign.dup = false;
  f = Object.assign({ cc: 'XX', currency: 'EUR', total: NaN, time: new Date().toISOString(), shop: '', id: '' }, f || {});
  const C = COUNTRIES[f.cc] || COUNTRIES.XX;
  const d = new Date(f.time || Date.now()), dv = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const tv = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const html = `<h3>${existingId ? 'Izmeni račun' : f.id ? 'Račun iz inostranstva' : 'Ručni unos računa'}</h3>
    ${f.ocr ? `<p class="muted small">${C.flag} Pročitano sa računa — proveri iznos, datum i vreme pre čuvanja.</p>` : f.id ? `<p class="muted small">${C.flag} Prepoznat QR kod: <b>${esc(C.name)}</b>${f.skErr ? ' — servis eKasa nije dao podatke, upiši iznos sa računa (CELKOM / SPOLU)' : f.skOk ? ' — podaci su preuzeti iz eKase' : isNaN(f.total) ? ' — iznos nije u QR kodu, upiši ga' : ''}</p>` : ''}
    <label class="fld">Zemlja<select id="fr-cc">${Object.entries(COUNTRIES).filter(([k]) => k !== 'RS').map(([k, v]) => `<option value="${k}"${k === f.cc ? ' selected' : ''}>${v.flag} ${v.name}</option>`).join('')}</select></label>
    <label class="fld${f.cc === 'RO' ? '' : ' hidden'}" id="fr-idbf-wrap">ID BF (sa dna rumunskog računa)<input id="fr-idbf" inputmode="numeric" value="${esc(f.cc === 'RO' ? (f.id || '') : '')}" placeholder="32 cifre"></label>
    <div class="ocr-btns${f.cc === 'RO' ? '' : ' hidden'}" id="fr-ocr-wrap">
      <label class="pill accent">📷 Slikaj račun<input type="file" id="fr-ocr" accept="image/*" capture="environment" hidden></label>
      <label class="pill">🖼 Iz galerije<input type="file" id="fr-ocr-g" accept="image/*" hidden></label>
    </div>
    <label class="fld">Prodavnica / mesto<input id="fr-shop" value="${esc(f.shop)}" placeholder="npr. Spar Graz, benzinska pumpa…"></label>
    <div class="fld-row">
      <label class="fld" style="flex:2">Iznos<input id="fr-total" inputmode="decimal" value="${isNaN(f.total) ? '' : String(f.total).replace('.', ',')}" placeholder="0,00"></label>
      <label class="fld" style="flex:1">Valuta<select id="fr-cur">${CURRENCIES.concat(CURRENCIES.includes(f.currency) ? [] : [f.currency]).map(c => `<option${c === f.currency ? ' selected' : ''}>${c}</option>`).join('')}</select></label>
    </div>
    <div class="fld-row">
      <label class="fld">Datum<input id="fr-date" type="date" value="${dv}"></label>
      <label class="fld">Vreme<input id="fr-time" type="time" value="${tv}"></label>
    </div>
    <p class="hint">Iznos se preračunava u ${CUR()} po kursu na dan računa.</p>
    <div class="sheet-btns"><button class="btn" id="fr-cancel">Otkaži</button><button class="btn primary" id="fr-ok">Sačuvaj</button></div>`;
  const pr = openSheet(html, e => {
    const id = e.target.closest('button') && e.target.closest('button').id;
    if (id === 'fr-cancel') closeSheet(null);
    else if (id === 'fr-ok') {
      const total = parseMoney($('#fr-total').value);
      if (!(total !== 0 && !isNaN(total))) { toast('Upiši iznos računa'); return; }
      const dt = $('#fr-date').value, tm = $('#fr-time').value || '12:00';
      const idbf = $('#fr-cc').value === 'RO' ? $('#fr-idbf').value.replace(/\D/g, '') : '';
      closeSheet({ cc: $('#fr-cc').value, shop: $('#fr-shop').value.trim(), total, currency: $('#fr-cur').value,
        time: dt ? new Date(dt + 'T' + tm).toISOString() : f.time, idbf, extra: ocrExtra });
    }
  });
  $('#fr-cc').onchange = () => { const c = COUNTRIES[$('#fr-cc').value]; if (c) $('#fr-cur').value = c.cur; $('#fr-idbf-wrap').classList.toggle('hidden', $('#fr-cc').value !== 'RO'); $('#fr-ocr-wrap').classList.toggle('hidden', $('#fr-cc').value !== 'RO'); };
  let ocrExtra = null;
  $('#fr-ocr').onchange = $('#fr-ocr-g').onchange = async e => {
    const file = e.target.files[0]; e.target.value = ''; if (!file) return;
    const r = await readBonFiscal(file); if (!r) return;
    if (r.idbf) { $('#fr-idbf').value = r.idbf; $('#fr-idbf').oninput(); }
    if (r.date) $('#fr-date').value = r.date;
    if (r.time) $('#fr-time').value = r.time;
    if (r.total != null) $('#fr-total').value = String(r.total).replace('.', ',');
    $('#fr-total').classList.toggle('fld-warn', r.total == null || !r.totalSure);
    const place = r.city ? titleCase(r.city) : '';
    if (r.shop && !$('#fr-shop').value.trim()) $('#fr-shop').value = [titleCase(r.shop), place].filter(Boolean).join(' ').replace(/^(.+) \1$/, '$1');
    ocrExtra = { address: r.address ? titleCase(r.address) : '', city: place, vat: r.vat != null ? +r.vat : null, cif: r.cif || '', items: (r.items || []).map(x => ({ name: titleCase(x.name).slice(0, 60), total: Math.round(x.total * 100) / 100 })) };
  };
  // Rumunija: ID BF = serija kase(10) + datum YYYYMMDD + vreme HHMMSS + broj Z(4) + broj računa(4) → datum i vreme se popune sami
  $('#fr-idbf').oninput = () => {
    const v = $('#fr-idbf').value.replace(/\D/g, '');
    for (let i = 8; i <= 12 && i + 8 <= v.length; i++) {
      const d = v.substr(i, 8).match(/^(20[2-3]\d)(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])$/);
      if (!d) continue;
      $('#fr-date').value = `${d[1]}-${d[2]}-${d[3]}`;
      const t = v.substr(i + 8, 6).match(/^([01]\d|2[0-3])([0-5]\d)([0-5]\d)$/);
      if (t) $('#fr-time').value = `${t[1]}:${t[2]}`;
      break;
    }
  };
  const res = await pr;
  if (!res) return null;
  if (!existingId) try { localStorage.setItem('lastForeignCc', res.cc); } catch (e) {}
  if (res.idbf && !existingId) {
    f.id = res.idbf;
    // poređenje po datumu+vremenu+Z+BF (poslednje 22 cifre) — serija kase se ponekad pogrešno pročita
    let dup = A.dbFindByUrl(`foreign:RO:${res.idbf}`);
    if (dup < 0 && res.idbf.length >= 26) { loadRows(); const o = allRows.find(r => r.url.indexOf('foreign:RO:') === 0 && r.url.slice(-22) === res.idbf.slice(-22)); if (o) dup = o.id; }
    if (dup >= 0) { editForeign.dup = true; toast('Ovaj račun je već sačuvan'); return dup; }
  }
  const meta = existingId ? (JSON.parse(JSON.parse(A.dbGet(existingId)).meta || '{}')) : {};
  Object.assign(meta, {
    foreign: true, cc: res.cc, country: (COUNTRIES[res.cc] || COUNTRIES.XX).name, shop: res.shop || (COUNTRIES[res.cc] || COUNTRIES.XX).name,
    origTotal: res.total, currency: res.currency, time: res.time, number: meta.number || f.id || '', verifyUrl: meta.verifyUrl || f.verifyUrl || '',
    pending: false, nonFiscal: false, fxPending: true, totalNum: meta.totalNum != null && !existingId ? meta.totalNum : null
  });
  if (f.pib && !meta.pib) meta.pib = f.cc + ':' + f.pib;
  if (res.extra) {   // sa fotografije: adresa, mesto, PDV, poreski broj prodavca (za analizu po prodavcima i mapu)
    const x = res.extra;
    if (x.address) meta.address = x.address; if (x.city) meta.city = x.city;
    if (x.vat != null) meta.vat = x.vat;
    if (x.cif) meta.pib = res.cc + ':' + x.cif;
    if (x.items && x.items.length) meta.items = x.items;
  }
  const url = existingId ? JSON.parse(A.dbGet(existingId)).url : (f.id ? `foreign:${res.idbf ? "RO" : f.cc}:${f.id}` : `manual:${Date.now().toString(36)}`);
  const id = A.dbSave(url, '', JSON.stringify(meta));
  await convertReceipt(id);
  if (canFetchDetails(meta)) await fetchForeignDetails(id);
  return id;
}

// ------------------------------------------------------------------ stavke sa poreskih sajtova (Republika Srpska, Crna Gora, Albanija)
const canFetchDetails = m => !!m.verifyUrl && (/\/v\/?\?(.*&)?vl=/i.test(m.verifyUrl) || /tax\.gov\.me|tatime\.gov\.al|financnasprava\.sk/i.test(m.verifyUrl));

async function fetchForeignDetails(id, loud) {
  const rec = JSON.parse(A.dbGet(id)); if (!rec) return false;
  const m = JSON.parse(rec.meta || '{}');
  const defaultShop = !m.shop || m.shop === m.country;
  let journal = '', items = null, info = {}, err = '';
  try {
    if (/financnasprava\.sk/i.test(m.verifyUrl)) {   // Slovačka (eKasa)
      const x = await ekasaFind(m.number);
      items = x.items;
      info = { shop: x.shop, address: x.address, city: x.city, pib: x.ico ? 'SK:' + x.ico : '' };
      if (!items.length) throw new Error('odgovor nema stavke');
    } else if (/tax\.gov\.me|tatime\.gov\.al/i.test(m.verifyUrl)) {   // Crna Gora i Albanija: isti servis za proveru
      const q = k => { const x = m.verifyUrl.match(new RegExp('[?&]' + k + '=([^&#]+)', 'i')); return x ? decodeURIComponent(x[1]) : ''; };
      const body = 'iic=' + encodeURIComponent(q('iic')) + '&dateTimeCreated=' + encodeURIComponent(q('crtd')) + '&tin=' + encodeURIComponent(q('tin'));
      const api = /tatime\.gov\.al/i.test(m.verifyUrl) ? 'https://efiskalizimi-app.tatime.gov.al/invoice-check/api/verifyInvoice' : 'https://mapr.tax.gov.me/ic/api/verifyInvoice';
      const r = await postForm(api, body);
      if (!r.ok) throw new Error(r.body.slice(0, 120));
      const j = JSON.parse(r.body);
      items = meItems(j);
      const seller = j.seller || {};
      info = { shop: seller.name, address: seller.address, city: seller.town };
      if (!items.length) throw new Error('odgovor nema stavke');
    } else {
      const r = await fetchPage(m.verifyUrl);
      if (!r.ok) throw new Error(r.body.slice(0, 120));
      journal = extractJournal(r.body) || '';
      if (!journal) throw new Error('stranica nema tekst računa');
      const jm = parseJournal(journal);
      items = parseItems(journal);
      info = { shop: jm.shop || jm.company, address: jm.address, city: jm.city, pib: jm.pib };
    }
  } catch (e) { err = e.message || String(e); }
  const m2 = JSON.parse(JSON.parse(A.dbGet(id)).meta || '{}');
  m2.detailsAt = new Date().toISOString();
  if (err) { m2.detailsErr = err; A.dbSave(rec.url, '', JSON.stringify(m2)); if (loud) toast('Stavke nisu preuzete: ' + err, 4000); return false; }
  delete m2.detailsErr;
  if (items && items.length) m2.items = items;
  if (info.shop && defaultShop) m2.shop = info.shop;
  if (info.address) m2.address = info.address;
  if (info.city) m2.city = info.city;
  if (info.pib && !m2.pib) m2.pib = /^[A-Z]{2}:/.test(info.pib) ? info.pib : 'BA:' + info.pib;
  A.dbSave(rec.url, journal, JSON.stringify(m2));
  try { const r2 = JSON.parse(A.dbGet(id)); r2.m = JSON.parse(r2.meta); Budget.ensureCat(r2); } catch (e) { }
  if (loud) toast(`Preuzeto stavki: ${(items || []).length}`);
  return true;
}

// Crna Gora: u JSON odgovoru nađi niz stavki (ime + iznos sa PDV-om), bez obzira na tačne nazive polja
function meItems(j) {
  let best = [];
  const num = v => typeof v === 'number' ? v : parseFloat(String(v || '').replace(',', '.'));
  const walk = o => {
    if (Array.isArray(o)) {
      const it = o.filter(x => x && typeof x === 'object' && (x.name || x.n || x.itemName)).map(x => {
        let t = num(x.priceAfterVat ?? x.pa ?? x.totalPrice ?? x.priceTotal ?? x.amount);
        if (isNaN(t)) t = num(x.unitPriceAfterVat ?? x.upa ?? x.unitPrice) * (num(x.quantity ?? x.q) || 1);
        const q = num(x.quantity ?? x.q);
        return Object.assign({ name: String(x.name || x.n || x.itemName).trim(), total: Math.round(t * 100) / 100 }, q > 0 ? { qty: q } : {});
      }).filter(x => !isNaN(x.total));
      if (it.length > best.length) best = it;
      o.forEach(walk);
    } else if (o && typeof o === 'object') Object.values(o).forEach(walk);
  };
  walk(j);
  return best;
}

// preračun u RSD; vraća true ako je uspelo
async function convertReceipt(id) {
  const rec = JSON.parse(A.dbGet(id)); if (!rec) return false;
  const m = JSON.parse(rec.meta || '{}');
  if (!m.foreign && !m.noReceipt) return false;   // strani račun ili trošak bez računa u stranoj valuti
  const r = await Fx.rate(m.currency, m.time);
  if (!r) { m.fxPending = true; if (m.totalNum == null) m.totalNum = null; A.dbSave(rec.url, '', JSON.stringify(m)); return false; }
  m.rate = r.rate; m.rateDate = r.date; m.fxPending = false;
  if (r.via) m.rateVia = r.via; else delete m.rateVia;
  m.totalNum = Math.round(m.origTotal * r.rate * 100) / 100;
  A.dbSave(rec.url, '', JSON.stringify(m));
  try { const r2 = JSON.parse(A.dbGet(id)); r2.m = JSON.parse(r2.meta); Budget.ensureCat(r2); } catch (e) { }
  return true;
}

// prikaz stranog računa (umesto žurnala)
function foreignPaper(rec, m) {
  const C = COUNTRIES[m.cc] || COUNTRIES.XX;
  const rateLine = m.fxPending || m.totalNum == null || !m.rate
    ? '<div class="fp-warn">Kurs NBS još nije preuzet (nema interneta?). Pritisni „Osveži”.</div>'
    : m.currency === CUR() ? '' : `<div class="fp-rate">1 ${esc(m.currency)} = ${m.rate.toLocaleString('sr-RS', { maximumFractionDigits: 4 })} RSD · ${m.rateVia ? `preko evra: srednji kurs NBS i ${esc(m.rateVia.replace(/^EUR · /, ''))}` : 'srednji kurs NBS'} ${m.rateDate ? fmtDate(m.rateDate, false) : ''}</div>`;
  return `<div class="fpaper">
    <div class="fp-flag">${C.flag}</div>
    <div class="fp-country">${esc(C.name)}</div>
    <div class="fp-shop">${esc(m.shop || '')}</div>
    ${m.address || m.city ? `<div class="fp-date">${esc([m.address, m.city].filter(Boolean).join(', '))}</div>` : ''}
    <div class="fp-date">${fmtDate(m.time)}</div>
    <div class="fp-orig">${money(m.origTotal)} <small>${esc(m.currency)}</small></div>
    ${m.totalNum != null && !m.fxPending && m.currency !== CUR() ? `<div class="fp-rsd">= ${money(receiptBase(m, new Date(m.time)))} ${CUR()}</div>` : ''}
    ${rateLine}
    ${m.vat ? `<div class="fp-id">PDV (TVA): ${money(m.vat)} ${esc(m.currency)}</div>` : ''}
    ${m.pib ? `<div class="fp-id">Poreski broj prodavca: ${esc(m.pib.replace(/^RO:/, 'RO '))}</div>` : ''}
    ${m.number ? `<div class="fp-id">Oznaka računa: ${esc(m.number.length > 44 ? m.number.slice(0, 44) + '…' : m.number)}</div>` : ''}
    ${rec.journal ? `<pre class="fp-journal">${esc(rec.journal.replace(QR_MARK, ''))}</pre>` : m.items && m.items.length ? `<div class="fp-items">${m.items.map(it => `<div><span>${esc(it.name)}</span><b>${money(it.total)}</b></div>`).join('')}</div>` : ''}
    ${m.detailsErr && canFetchDetails(m) ? `<div class="fp-warn">Stavke nisu preuzete sa sajta poreske uprave (${esc(m.detailsErr)}). Pritisni „Osveži” da pokušaš ponovo.</div>` : ''}
    <div class="fp-btns">${m.verifyUrl ? '<button class="btn" id="fp-verify">Proveri kod poreske uprave</button>' : ''}${m.cc === 'RO' && /^\d{32}$/.test(m.number || '') ? '<button class="btn" id="fp-ibon">Kopiraj ID za ANAF iBon</button>' : ''}<button class="btn" id="fp-edit">Izmeni podatke</button></div>
  </div>`;
}

// ------------------------------------------------------------------ ručna provera na PURS-u (QR nečitljiv)
// Korisnik prepiše 4 podatka sa dna računa; aplikacija otvara zvaničnu stranicu za proveru,
// popuni formu, a kad se pojavi račun — preuzme ga kao da je QR skeniran.
function pursFillScript(f) {
  return `(function(F){
  function setv(el, v){ try { var d = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value'); if (d && d.set) d.set.call(el, v); else el.value = v; } catch(e){ el.value = v; }
    el.dispatchEvent(new Event('input', {bubbles:true})); el.dispatchEvent(new Event('change', {bubbles:true})); el.dispatchEvent(new Event('blur', {bubbles:true})); }
  var ins = [].slice.call(document.querySelectorAll('input, textarea')).filter(function(i){ return !/hidden|submit|button|checkbox|radio/.test(i.type) && i.offsetParent !== null; });
  function lab(i){ var t = ''; if (i.id) { var l = document.querySelector('label[for="' + i.id + '"]'); if (l) t += l.textContent; }
    var p = i.closest('label'); if (p) t += ' ' + p.textContent;
    t += ' ' + (i.placeholder || '') + ' ' + (i.name || '') + ' ' + (i.id || '') + ' ' + (i.getAttribute('aria-label') || '');
    if (!/[a-zа-я]{3}/i.test(t)) { var e = i, k = 0; while (e && k < 4 && !/[a-zа-я]{3}/i.test(t)) { if (e.previousElementSibling) t += ' ' + e.previousElementSibling.textContent; e = e.parentElement; k++; } }
    return t.toLowerCase(); }
  var used = [];
  function pick(re){ for (var i = 0; i < ins.length; i++) if (used.indexOf(i) < 0 && re.test(lab(ins[i]))) { used.push(i); return ins[i]; } return null; }
  var a = pick(/износ|iznos|amount|total/), t = pick(/време|vreme|time|datum|date/), c = pick(/бројач|brojač|brojac|counter/), n = pick(/број|broj|number|invoice/);
  if (a) setv(a, a.type === 'number' ? F.amountDot : F.amount);
  if (t) setv(t, t.type === 'datetime-local' ? F.iso : t.type === 'date' ? F.isoDate : F.timeText);
  if (n) setv(n, F.number);
  if (c) setv(c, F.counter);
  return [!!a, !!t, !!n, !!c].join(',');
})(${JSON.stringify(f)})`;
}

async function manualPurs(ocrFile) {
  const d = new Date();
  const html = `<h3>Provera računa bez QR koda</h3>
    <p class="hint" style="margin-top:0">Četiri podatka sa dna računa (deo ispod „ПФР време”) — slikaj račun da se pročitaju sami, ili ih prepiši. Aplikacija zatim otvara zvaničnu proveru Poreske uprave i preuzima račun.</p>
    <div class="ocr-btns">
      <label class="pill accent">📷 Slikaj račun<input type="file" id="mp-ocr" accept="image/*" capture="environment" hidden></label>
      <label class="pill">🖼 Iz galerije<input type="file" id="mp-ocr-g" accept="image/*" hidden></label>
    </div>
    <label class="fld">Ukupan iznos<input id="mp-amt" inputmode="decimal" placeholder="npr. 4.699,00"></label>
    <div class="fld-row">
      <label class="fld">ПФР време — datum<input id="mp-date" type="date" value="${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}"></label>
      <label class="fld">vreme<input id="mp-time" type="time" step="1" value="${pad(d.getHours())}:${pad(d.getMinutes())}:00"></label>
    </div>
    <label class="fld">ПФР број рачуна<input id="mp-num" autocapitalize="characters" spellcheck="false" placeholder="npr. VK6R5D5W-VK6R5D5W-23253"></label>
    <label class="fld">Бројач рачуна<input id="mp-cnt" autocapitalize="characters" spellcheck="false" placeholder="npr. 23239/23253ПП"></label>
    <div class="sheet-btns"><button class="btn" id="mp-cancel">Otkaži</button><button class="btn primary" id="mp-ok">Proveri na PURS-u</button></div>`;
  const readOcr = async file => {
    toast('Čitam račun…', 120000);
    try {
      const r = await ocrSerbian(file, (p, k, n) => toast(`Čitam račun… ${p}%${k > 1 ? ` (provera ${k}/${n})` : ''}`, 120000));
      if (!$('#mp-amt')) return;     // prozor je zatvoren u međuvremenu
      if (r.amt) $('#mp-amt').value = money(r.amt);
      if (r.date) $('#mp-date').value = r.date;
      if (r.time) $('#mp-time').value = r.time;
      if (r.num) $('#mp-num').value = r.num;
      if (r.cnt) $('#mp-cnt').value = r.cnt;
      const got = ['amt', 'date', 'num', 'cnt'].filter(k => r[k]).length;
      ['#mp-amt', '#mp-num', '#mp-cnt'].forEach(sel => $(sel).classList.toggle('fld-warn', !r.sure));
      toast(got === 4 ? (r.sure ? 'Podaci pročitani — proveri i pritisni „Proveri na PURS-u”' : 'Pročitano, ali nije sigurno — uporedi označena polja sa računom (Z/2, O/0, B/8)') : got ? 'Delimično pročitano — dopuni ostalo' : 'Nisam uspeo da pročitam — slikaj bliže dno računa, ravno i bez odsjaja', 5000);
    } catch (err) { toast('OCR greška: ' + (err.message || err)); }
  };
  setTimeout(() => {
    ['#mp-ocr', '#mp-ocr-g'].forEach(sel => { const el = $(sel); if (el) el.onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) readOcr(f); }; });
    if (ocrFile) readOcr(ocrFile);
  }, 200);
  const res = await openSheet(html, e => {
    const id = e.target.closest('button') && e.target.closest('button').id;
    if (id === 'mp-cancel') closeSheet(null);
    else if (id === 'mp-ok') {
      const amt = parseMoney($('#mp-amt').value), num = $('#mp-num').value.trim().toUpperCase().replace(/\s+/g, ''), cnt = $('#mp-cnt').value.trim().toUpperCase().replace(/\s+/g, '');
      if (!(amt > 0) || !num || !cnt || !$('#mp-date').value) { toast('Popuni sva četiri podatka'); return; }
      closeSheet({ amt, num, cnt, date: $('#mp-date').value, time: ($('#mp-time').value || '00:00:00').padEnd(8, ':00').slice(0, 8) });
    }
  });
  if (!res) return;
  const [Y, M, D] = res.date.split('-');
  const f = {
    amount: money(res.amt), amountDot: res.amt.toFixed(2), number: res.num, counter: res.cnt.replace(/PP$/, 'ПП'),
    iso: `${res.date}T${res.time}`, isoDate: res.date, timeText: `${D}.${M}.${Y}. ${res.time}`
  };
  manualPurs.pending = { num: res.num, amt: res.amt };
  if (A.pursOverlay) A.pursOverlay('https://suf.purs.gov.rs/verify/', pursFillScript(f));
  else A.openExternal('https://suf.purs.gov.rs/verify/');
}

// stranica sa računom je stigla iz prozora za proveru
async function onPursPage(pageUrl, html) {
  const j = extractJournal(html);
  if (!j) { toast('Račun nije pronađen na stranici'); return; }
  let url = '';
  const m = html.match(/(?:https:\/\/suf\.purs\.gov\.rs)?\/v\/?\?vl=[^"'<>\s]+/i) || (PURS_RE.test(pageUrl) ? [pageUrl] : null);
  if (m) { url = m[0].replace(/&amp;/g, '&'); if (url.startsWith('/')) url = 'https://suf.purs.gov.rs' + url; }
  const meta = parseJournal(j);
  if (!url) url = 'purs-manual:' + (meta.number || (manualPurs.pending && manualPurs.pending.num) || Date.now());
  const ex = A.dbFindByUrl(url);
  pursVerify(html, url, meta);
  meta.manualEntry = true;
  const id = A.dbSave(url, j, JSON.stringify(meta));
  try { const r2 = JSON.parse(A.dbGet(id)); r2.m = JSON.parse(r2.meta); Budget.ensureCat(r2); } catch (e) { }
  stack.length = 0; stack.push('list');
  openReceipt(id, false);
  toast(ex >= 0 ? 'Ovaj račun je već bio sačuvan — ažuriran je' : 'Račun je proveren i sačuvan', 3000);
}

// ------------------------------------------------------------------ NBS IPS QR (uplatnice, računi za struju, Infostan, telefon…)
// Primer: K:PR|V:01|C:1|R:845000000040484987|N:JP EPS BEOGRAD\r\nBALKANSKA 13|I:RSD3596,13|SF:189|S:UPLATA PO RAČUNU|RO:97163220000111111111000
function parseIps(raw) {
  const t = String(raw || '').trim();
  if (!/^K:(PR|PT|PK|EK)\|/.test(t)) return null;
  const tags = {};
  for (const part of t.split('|')) { const i = part.indexOf(':'); if (i > 0) tags[part.slice(0, i).trim()] = part.slice(i + 1); }
  if (!tags.R && !tags.I) return null;
  const nl = s => String(s || '').split(/\r?\n/).map(x => x.trim()).filter(Boolean);
  const name = nl(tags.N), payer = nl(tags.P);
  const im = String(tags.I || '').match(/^([A-Z]{3})(-?[\d.]+(?:,\d{1,2})?)$/);
  const acc = String(tags.R || '').replace(/\D/g, '');
  return {
    kind: tags.K, account: acc, accountFmt: acc.length === 18 ? `${acc.slice(0, 3)}-${acc.slice(3, 16).replace(/^0+/, '') || '0'}-${acc.slice(16)}` : acc,
    payee: name[0] || 'Primalac', payeeAddr: name.slice(1).join(', '),
    currency: im ? im[1] : 'RSD', amount: im ? parseFloat(im[2].replace(/\./g, '').replace(',', '.')) : NaN,
    code: tags.SF || '', purpose: tags.S || '', ref: tags.RO || '', payer: payer.join(', '), mcc: tags.M || '', raw: t
  };
}

async function handleIps(q) {
  if (current === 'scan') { Scanner.stop(); show('list', false); renderList(); }
  const key = `ips:${q.account}:${q.ref || ''}:${q.amount}`;
  const ex = A.dbFindByUrl(key);
  if (ex >= 0) { toast('Ova uplatnica je već sačuvana'); stack.length = 0; stack.push('list'); openReceipt(ex, false); return; }
  const g = Budget.guess({ pib: 'IPS:' + q.account, company: q.payee, shop: q.payee });
  if (!g && /\b(eps\b|elektroprivreda|infostan|elektrane|toplan|vodovod|srbijagas|čistoća|cistoca|telekom|mts\b|yettel|sbb|a1 srbija|komunaln|stambena|osiguranj)/i.test(Budget.norm(q.payee)))
    Budget.ensureCatId('rezije', 'Režije i računi');
  const g2 = g || Budget.guess({ company: q.payee, shop: q.payee });
  const d = new Date();
  const html = `<h3>Uplatnica (NBS IPS QR)</h3>
    <p class="muted small" style="margin:0 0 10px">${esc(q.payee)}${q.payeeAddr ? ', ' + esc(q.payeeAddr) : ''}<br>Račun ${esc(q.accountFmt)}${q.purpose ? ' · ' + esc(q.purpose) : ''}</p>
    <div class="fld-row">
      <label class="fld" style="flex:2">Iznos<input id="ip-amt" inputmode="decimal" value="${isNaN(q.amount) ? '' : String(q.amount).replace('.', ',')}"></label>
      <label class="fld" style="flex:1">Valuta<input id="ip-cur" value="${esc(q.currency)}" readonly></label>
    </div>
    <label class="fld">Datum plaćanja${datumPolje('ip-date', d)}</label>
    <label class="fld">Kategorija<select id="ip-cat"><option value="">— bez kategorije —</option>${Budget.cats().map(c => `<option value="${c.id}"${g2 && g2.cat === c.id ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
    <p class="hint">Uplatnica se beleži kao trošak. Plaćanje radiš u svojoj bankarskoj aplikaciji — QR kod ostaje sačuvan pa ga možeš skenirati i sa ekrana ovog telefona na drugom uređaju.</p>
    <div class="sheet-btns"><button class="btn" id="ip-cancel">Otkaži</button><button class="btn primary" id="ip-ok">Sačuvaj trošak</button></div>`;
  const res = await openSheet(html, e => {
    const id = e.target.closest('button') && e.target.closest('button').id;
    if (id === 'ip-cancel') closeSheet(null);
    else if (id === 'ip-ok') {
      const amt = parseMoney($('#ip-amt').value);
      if (!(amt > 0)) { toast('Upiši iznos'); return; }
      const date = citajDatum('ip-date');
      if (!date) { $('#ip-date').classList.add('fld-warn'); toast('Upiši datum kao dd.mm.gggg., npr. 02.10.2026.'); return; }
      closeSheet({ amt, date, cat: $('#ip-cat').value });
    }
  });
  if (!res) return;
  const time = new Date((res.date || new Date().toISOString().slice(0, 10)) + 'T12:00').toISOString();
  const meta = {
    ips: { account: q.account, accountFmt: q.accountFmt, payeeAddr: q.payeeAddr, code: q.code, purpose: q.purpose, ref: q.ref, payer: q.payer, raw: q.raw },
    shop: q.payee, company: q.payee, pib: 'IPS:' + q.account, time, pending: false, nonFiscal: false, kind: 'IPS'
  };
  if (q.currency === 'RSD') meta.totalNum = res.amt;
  else Object.assign(meta, { foreign: false, origTotal: res.amt, currency: q.currency, fxPending: true, totalNum: null });
  const id = A.dbSave(key, '', JSON.stringify(meta));
  if (res.cat) Budget.setCat(id, res.cat);
  if (q.currency !== 'RSD') {   // npr. uplata u evrima — preračun po kursu NBS
    const r = await Fx.rate(q.currency, time);
    const m2 = JSON.parse(JSON.parse(A.dbGet(id)).meta);
    if (r) { m2.totalNum = Math.round(res.amt * r.rate * 100) / 100; m2.rate = r.rate; m2.rateDate = r.date; m2.fxPending = false; }
    A.dbSave(key, '', JSON.stringify(m2));
  }
  A.vibrate();
  stack.length = 0; stack.push('list'); openReceipt(id, false);
  toast('Uplatnica je sačuvana kao trošak');
}

function ipsPaper(rec, m) {
  const p = m.ips || {};
  const row = (l, v) => v ? `<div class="ip-row"><span>${l}</span><b>${esc(v)}</b></div>` : '';
  let qr = '';
  const prev = qrcode.stringToBytes;
  try {   // IPS QR mora biti UTF-8 (č, ć, ž, đ, š u imenima)
    qrcode.stringToBytes = qrcode.stringToBytesFuncs['UTF-8'];
    const q = qrcode(0, 'M'); q.addData(p.raw, 'Byte'); q.make(); qr = q.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
  } catch (e) { } finally { qrcode.stringToBytes = prev; }
  return `<div class="fpaper">
    <div class="fp-country">Uplatnica · NBS IPS QR</div>
    <div class="fp-shop">${esc(m.shop || '')}</div>
    ${p.payeeAddr ? `<div class="fp-date">${esc(p.payeeAddr)}</div>` : ''}
    <div class="fp-date">${fmtDate(m.time, false)}</div>
    <div class="fp-orig">${money(m.origTotal != null ? m.origTotal : m.totalNum)} <small>${esc(m.currency || 'RSD')}</small></div>
    ${m.currency && m.currency !== CUR() && m.totalNum != null ? `<div class="fp-rsd">= ${money(receiptBase(m, new Date(m.time)))} ${CUR()}</div>` : ''}
    <div class="ip-rows">${row('Račun primaoca', p.accountFmt)}${row('Svrha', p.purpose)}${row('Šifra plaćanja', p.code)}${row('Poziv na broj', p.ref)}${row('Uplatilac', p.payer)}</div>
    ${qr ? `<div class="qr ip-qr">${qr}</div><div class="fp-rate">Ovaj QR kod možeš skenirati bankarskom aplikacijom za plaćanje</div>` : ''}
    <div class="fp-btns"><button class="btn" id="ip-copy">Kopiraj podatke za uplatu</button></div>
  </div>`;
}

// ------------------------------------------------------------------ rumunski bon fiscal (nema QR) — OCR
const titleCase = s => s.toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
async function readBonFiscal(file) {
  toast('Čitam račun…', 120000);
  try {
    const r = await ocrAll(file, (p, k, n) => toast(`Čitam račun… ${p}%${k > 1 ? ` (provera ${k}/${n})` : ''}`, 120000));
    const got = ['idbf', 'total', 'date'].filter(k => r[k] != null).length;
    if (r.notFiscal) toast('Ovo je „Notă de informare” — nije fiskalni račun. Sačekaj bon fiscal ili proveri podatke.', 6000);
    else toast(got === 3 && !r.totalSure ? 'Iznos nije sigurno pročitan — proveri ga' : got === 3 ? 'Račun pročitan — proveri podatke' : got ? 'Delimično pročitano — dopuni ostalo' : 'Nisam uspeo da pročitam — slikaj bliže, ravnije i bez odsjaja', 4000);
    return got ? r : null;
  } catch (err) { toast('OCR greška: ' + (err.message || err)); return null; }
}
