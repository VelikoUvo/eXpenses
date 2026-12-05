// Kategorije potrošnje, uštede i analiza troškova.
// Podaci su u SQLite tabeli kv (ulaze u bekap): cats, shopCats, savings.
'use strict';

const PALETTE = ['#2e7d32', '#e65100', '#1565c0', '#6a1b9a', '#c62828', '#00838f', '#ad1457', '#5d4037',
  '#f9a825', '#283593', '#558b2f', '#4e342e', '#00695c', '#d84315', '#37474f', '#7b1fa2'];

const DEFAULT_CATS = [
  ['namirnice', 'Namirnice'],
  ['restorani', 'Restorani i kafići'],
  ['gorivo', 'Gorivo i prevoz'],
  ['kuca', 'Kuća i domaćinstvo'],
  ['higijena', 'Higijena i kozmetika'],
  ['zdravlje', 'Zdravlje i apoteka'],
  ['odeca', 'Odeća i obuća'],
  ['deca', 'Deca i škola'],
  ['tehnika', 'Tehnika'],
  ['slobodno', 'Slobodno vreme i sport'],
  ['ostalo', 'Ostalo']
];

// prepoznavanje poznatih prodavaca (latinica, mala slova) — samo predlog, korisnik ga menja
const GUESS = [
  ['rezije', /\b(epcg|elektroprivreda crne gore|crnogorski telekom|m:tel|oshee|vodafone|albtelecom|one albania|ujesjelles|ukt\b|eps\b|elektroprivreda|elektrodistribucij|infostan|beogradske elektrane|toplan|vodovod|kanalizacij|srbijagas|čistoća|cistoca|telekom|mts\b|yettel|sbb|a1 srbija|orion telekom|supernova|komunaln|stambena zajednica|upravnik|osiguranj)/],
  ['gorivo', /\b(jugopetrol|kastrati|taçi oil|taci oil|gulf|ballkan petroleum|iplus|nis|naftna industrija|ina\b|crodux|tifon|shell|hifa|eni\b|agip|rompetrol|petrom|jet\b|bp\b|turmöl|avanti|bs|coral|nis petrol|petrol|omv|lukoil|mol|eko serbia|gazprom|knez petrol|avia|euro petrol|benzinsk|pumpa|parking|gsp|bus plus|taxi|taksi|auto ?put|putarina)/],
  ['zdravlje', /\b(farmaci|farmacia|apotek|benu|galen|ljekarn|dom zdravlja|optik|stomatol|laborator)/],
  ['higijena', /\b(dm drogerie|dm-drogerie|lilly|drogerie|drogerij|parfimer|kozmeti|frizer)/],
  ['restorani', /\b(restorant|bar kafe|piceri|byrektore|restoran|kafan|caffe|cafe|kafe|kafić|kafic|picerij|pizz|mcdonald|kfc|burger|bistro|grill|macchiato|coffee|kafeterij|rostilj|roštilj|poslastičar|poslasticar|wolt|glovo|bar\b|pub\b)/],
  ['tehnika', /\b(neptun|tehnomax|gigatron|tehnomanij|win ?win|emmi|ctc|comtrade shop|tehnolog|mobilni|xiaomi|samsung shop|istyle)/],
  ['odeca', /\b(zara|h&m|h & m|lc waikiki|deichmann|office shoes|bata|buzz|n ?sport|reserved|c&a|tom tailor|mango|pull ?& ?bear|bershka|obuc|obuća|konfekcij)/],
  ['kuca', /\b(jysk|ikea|mojmaster|moj master|uradi sam|emezeta|home centar|pepco|forma ideale|matis|bauhaus|metalac|gvozdar|elektromaterijal|farbar)/],
  ['deca', /\b(kiddy|kids|dečij|decij|knjižar|knjizar|vulkan|laguna|delfi|dexy|baby center|bebi|igračk|igrack|škol|skol|papirnic)/],
  ['slobodno', /\b(intersport|hervis|cineplexx|bioskop|sport vision|decathlon|teretan|fitness|gym|pozorišt|pozorist|muzej|bazen|aqua)/],
  ['namirnice', /\b(voli|hdl|aroma|conad|big market|euromax|spar|maxi|delhaize|idea|mercator|roda|lidl|univerexport|aman|dis\b|tempo|gomex|peki|merkator|shop ?& ?go|market|marketi|pekar|mesar|mlekar|voće|voce|hleb|supermarket|hipermarket|super vero|vero\b|lilić|cba|konzum|tesco|spar|interspar|eurospar|billa|hofer|aldi|penny|kaufland|auchan|carrefour|mega image|profi|studenac|tommy|plodine|ribola|bingo|robot|amko|tuš|tus\b|engrotuš|voli|laković|rewe|coop|mpreis|unimarkt|lidl|metro|mercator)/]
];

const Budget = (() => {
  const cache = {};
  function load(k, def) {
    if (k in cache) return cache[k];
    let v = def;
    try { const s = A.kvGet(k); if (s) v = JSON.parse(s); } catch (e) { }
    return (cache[k] = v);
  }
  function save(k) { A.kvSet(k, JSON.stringify(cache[k])); }

  function cats() {
    let c = load('cats', null);
    if (!c) {
      c = cache.cats = DEFAULT_CATS.map(([id, name], i) => ({ id, name, color: PALETTE[i % PALETTE.length] }));
      save('cats');
    }
    return c;
  }
  const cat = id => cats().find(c => c.id === id) || null;
  const catName = id => { const c = cat(id); return c ? c.name : 'Bez kategorije'; };
  const catColor = id => { const c = cat(id); return c ? c.color : '#9e9e9e'; };

  function addCat(name) {
    name = String(name || '').trim(); if (!name) return null;
    const list = cats();
    const ex = list.find(c => c.name.toLowerCase() === name.toLowerCase()); if (ex) return ex;
    const used = new Set(list.map(c => c.color));
    const color = PALETTE.find(p => !used.has(p)) || PALETTE[list.length % PALETTE.length];
    const c = { id: 'c' + Date.now().toString(36), name, color };
    list.push(c); save('cats'); return c;
  }
  // kategorija sa tačno određenim id-jem (npr. „rezije” za račune iz IPS QR koda)
  function ensureCatId(id, name) {
    if (cat(id)) return cat(id);
    const list = cats(), used = new Set(list.map(c => c.color));
    const c = { id, name, color: PALETTE.find(p => !used.has(p)) || PALETTE[list.length % PALETTE.length] };
    list.push(c); save('cats'); return c;
  }
  // mesečni budžet kategorije (čuva se u samoj kategoriji, pa ulazi u bekap)
  function setCatBudget(id, n) {
    const c = cat(id); if (!c) return;
    if (n > 0) c.budget = Math.round(n); else delete c.budget;
    save('cats');
  }
  function renameCat(id, name) {
    const c = cat(id); name = String(name || '').trim(); if (!c || !name) return;
    c.name = name; save('cats');
  }
  function deleteCat(id) {
    cache.cats = cats().filter(c => c.id !== id); save('cats');
    const sc = shopCats(); for (const k in sc) if (sc[k] === id) delete sc[k]; save('shopCats');
    loadRows();
    for (const r of allRows) {
      let ch = false;
      if (r.m.cat === id) { r.m.cat = ''; r.m.catAuto = false; ch = true; }
      if (r.m.split && r.m.split.parts && r.m.split.parts.some(p => p.cat === id)) {
        r.m.split.parts = r.m.split.parts.filter(p => p.cat !== id);
        if (r.m.split.items) for (const k in r.m.split.items) if (r.m.split.items[k] === id) delete r.m.split.items[k];
        if (!r.m.split.parts.length) delete r.m.split;
        ch = true;
      }
      if (ch) A.dbSave(r.url, '', JSON.stringify(r.m));
    }
    for (const s of savings()) if (s.cat === id) s.cat = '';
    save('savings');
  }

  // ---- pravila po prodavnici (PIB) i automatski predlog
  const shopCats = () => load('shopCats', {});
  const shopKey = m => m.pib || norm(m.company || m.shop || '');
  const norm = s => String(s || '').replace(/[Ѐ-ӿ]/g, c => TR[c] || c).toLowerCase().replace(/\s+/g, ' ').trim();
  function guess(m) {
    const k = shopKey(m), sc = shopCats();
    if (k && sc[k] && cat(sc[k])) return { cat: sc[k], auto: false };
    const t = norm((m.company || '') + ' ' + (m.shop || ''));
    if (!t) return null;
    for (const [id, re] of GUESS) if (re.test(t) && cat(id)) return { cat: id, auto: true };
    return null;
  }
  // dodeli kategoriju računu koji je još nema (posle preuzimanja ili pri pokretanju)
  function ensureCat(r) {
    if (!r || !r.m || r.m.cat || r.m.pending || r.m.nonFiscal) return false;
    if ('cat' in r.m && r.m.cat === '' && r.m.catManual) return false;   // korisnik je namerno ostavio bez kategorije
    const g = guess(r.m); if (!g) return false;
    r.m.cat = g.cat; r.m.catAuto = g.auto;
    A.dbSave(r.url, '', JSON.stringify(r.m));
    return true;
  }
  function ensureAll() {
    loadRows(); let n = 0;
    for (const r of allRows) if (ensureCat(r)) n++;
    return n;
  }
  // korisnik bira kategoriju: zapamti za prodavnicu i primeni na njene nerazvrstane / automatski razvrstane račune
  function setCat(id, catId) {
    loadRows();
    const r = allRows.find(x => x.id === id); if (!r) return 0;
    r.m.cat = catId; r.m.catAuto = false; r.m.catManual = true;
    A.dbSave(r.url, '', JSON.stringify(r.m));
    const k = shopKey(r.m); let n = 0;
    if (k && catId) {
      shopCats()[k] = catId; save('shopCats');
      for (const o of allRows) {
        if (o.id === id || shopKey(o.m) !== k || o.m.nonFiscal) continue;
        if (!o.m.cat || o.m.catAuto) { o.m.cat = catId; o.m.catAuto = false; A.dbSave(o.url, '', JSON.stringify(o.m)); n++; }
      }
    }
    return n;
  }

  // ---- uštede
  const savings = () => load('savings', []);
  function saveSaving(s) {
    const list = savings();
    if (!s.id) { s.id = 's' + Date.now().toString(36); list.push(s); }
    else { const i = list.findIndex(x => x.id === s.id); if (i >= 0) list[i] = s; else list.push(s); }
    save('savings');
  }
  function deleteSaving(id) { cache.savings = savings().filter(s => s.id !== id); save('savings'); }

  return { cats, cat, catName, catColor, addCat, ensureCatId, setCatBudget, renameCat, deleteCat, guess, ensureCat, ensureAll, setCat, shopKey,
    savings, saveSaving, deleteSaving, norm };
})();

// ------------------------------------------------------------------ pomoćno
const parseMoney = s => {
  s = String(s || '').trim().replace(/\s|rsd|din\.?/gi, '');
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');          // 1.250,50
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');          // 10.000

  const n = parseFloat(s); return isNaN(n) ? NaN : n;
};
const money0 = n => Math.round(n).toLocaleString('sr-RS');
const kfmt = n => Math.abs(n) >= 1e6 ? (n / 1e6).toFixed(1).replace('.', ',') + 'M' : Math.abs(n) >= 1e4 ? Math.round(n / 1e3) + 'k' : Math.abs(n) >= 1e3 ? (n / 1e3).toFixed(1).replace('.', ',') + 'k' : String(Math.round(n));
const MON3 = ['jan', 'feb', 'mar', 'apr', 'maj', 'jun', 'jul', 'avg', 'sep', 'okt', 'nov', 'dec'];
const ymKey = d => d.getFullYear() * 12 + d.getMonth();
const ymDate = k => new Date(Math.floor(k / 12), k % 12, 1);
const rowAmount = r => receiptBase(r.m, rowTime(r));   // u osnovnoj valuti (zemlja.js)

// ------------------------------------------------------------------ donji panel (sheet)
let sheetResolve = null, sheetTimer = 0;
function openSheet(html, onClick) {
  const sh = $('#sheet');
  clearTimeout(sheetTimer);
  $('#sheet-body').innerHTML = html;
  sh.classList.remove('hidden');
  requestAnimationFrame(() => sh.classList.add('open'));
  $('#sheet-body').onclick = e => onClick && onClick(e);
  return new Promise(r => sheetResolve = r);
}
function closeSheet(v) {
  const sh = $('#sheet'); if (sh.classList.contains('hidden')) return false;
  sh.classList.remove('open'); sheetTimer = setTimeout(() => sh.classList.add('hidden'), 180);
  const r = sheetResolve; sheetResolve = null; if (r) r(v);
  return true;
}

// izbor kategorije; vraća id, '' (bez kategorije) ili null (otkazano)
function pickCategory(current, title) {
  const row = c => `<button class="opt${c.id === current ? ' sel' : ''}" data-cat="${c.id}"><i style="background:${c.color}"></i>${esc(c.name)}</button>`;
  const html = `<h3>${esc(title || 'Kategorija')}</h3>
    <div class="opts">${Budget.cats().map(row).join('')}
      <button class="opt${!current ? ' sel' : ''}" data-cat=""><i style="background:#bdbdbd"></i>Bez kategorije</button></div>
    <div class="newcat"><input id="nc-name" placeholder="Nova kategorija…" maxlength="40"><button class="btn primary" id="nc-add">Dodaj</button></div>`;
  return openSheet(html, e => {
    const b = e.target.closest('[data-cat]');
    if (b) { closeSheet(b.dataset.cat); return; }
    if (e.target.id === 'nc-add') {
      const c = Budget.addCat($('#nc-name').value);
      if (c) closeSheet(c.id);
    }
  });
}

// unos/izmena uštede — novac koji je ručno odvojen „sa strane” (ili uzet iz ušteđevine)
async function editSaving(s) {
  s = Object.assign({ date: new Date().toISOString(), amount: 0, note: '', currency: settings.svCur || CUR() }, s || {});
  const out = s.amount < 0;
  if (s.amount === -0.0001) s.amount = 0;
  const d = new Date(s.date), dv = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const html = `<h3>${s.id ? 'Izmeni unos' : 'Ušteđevina'}</h3>
    <div class="seg"><button id="sv-in" class="${out ? '' : 'on'}">+ Odvojio sam</button><button id="sv-out" class="${out ? 'on' : ''}">− Uzeo sam</button></div>
    <div class="fld-row">
      <label class="fld" style="flex:2">Iznos<input id="sv-amount" inputmode="decimal" value="${s.amount ? String(Math.abs(s.amount)).replace('.', ',') : ''}" placeholder="0,00"></label>
      <label class="fld" style="flex:1">Valuta<select id="sv-cur">${CURRENCIES.map(c => `<option${c === s.currency ? ' selected' : ''}>${c}</option>`).join('')}</select></label>
    </div>
    <label class="fld">Datum<input id="sv-date" type="date" value="${dv}"></label>
    <label class="fld${out ? '' : ' hidden'}" id="sv-cat-wrap">Kategorija — na šta je potrošeno<select id="sv-cat"><option value="">— bez kategorije —</option>${Budget.cats().map(c => `<option value="${c.id}"${c.id === s.cat ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
    ${Trips.list().length ? `<label class="fld${out ? '' : ' hidden'}" id="sv-trip-wrap">Putovanje<select id="sv-trip"><option value="">— nije za putovanje —</option>${Trips.sorted().map(t => `<option value="${t.id}"${t.id === s.trip ? ' selected' : ''}>✈ ${esc(t.name)}</option>`).join('')}</select></label>` : ''}
    <label class="fld"><span id="sv-note-lbl">${out ? 'Komentar — za šta si uzeo' : 'Komentar — odakle je novac'}</span>
      <textarea id="sv-note" rows="3" maxlength="500" placeholder="${out ? 'npr. popravka auta, letovanje…' : 'npr. od plate, bonus, prodao bicikl…'}">${esc(s.note || s.place || '')}</textarea></label>
    <div class="sheet-btns">${s.id ? '<button class="btn danger" id="sv-del">Obriši</button>' : '<span></span>'}
      <button class="btn" id="sv-cancel">Otkaži</button><button class="btn primary" id="sv-ok">Sačuvaj</button></div>`;
  let sign = out ? -1 : 1;
  const res = await openSheet(html, e => {
    const bt = e.target.closest('button'); const id = bt && bt.id;
    if (id === 'sv-in' || id === 'sv-out') {
      sign = id === 'sv-in' ? 1 : -1;
      $('#sv-in').classList.toggle('on', sign > 0); $('#sv-out').classList.toggle('on', sign < 0);
      $('#sv-cat-wrap').classList.toggle('hidden', sign > 0);
      if ($('#sv-trip-wrap')) $('#sv-trip-wrap').classList.toggle('hidden', sign > 0);
      $('#sv-note-lbl').textContent = sign < 0 ? 'Komentar — za šta si uzeo' : 'Komentar — odakle je novac';
      $('#sv-note').placeholder = sign < 0 ? 'npr. popravka auta, letovanje…' : 'npr. od plate, bonus, prodao bicikl…';
    }
    else if (id === 'sv-cancel') closeSheet(null);
    else if (id === 'sv-del') closeSheet('delete');
    else if (id === 'sv-ok') {
      const amount = parseMoney($('#sv-amount').value);
      if (!(amount > 0)) { toast('Upiši iznos'); return; }
      const dt = $('#sv-date').value;
      const r = Object.assign({}, s, { amount: sign * amount, note: $('#sv-note').value.trim(), currency: $('#sv-cur').value,
        date: dt ? new Date(dt + 'T12:00').toISOString() : s.date });
      delete r.place; delete r.url;
      if (sign < 0 && $('#sv-cat').value) r.cat = $('#sv-cat').value; else delete r.cat;
      if (sign < 0 && $('#sv-trip') && $('#sv-trip').value) r.trip = $('#sv-trip').value; else delete r.trip;
      closeSheet(r);
    }
  });
  if (res === 'delete') {
    if (await dialog({ title: 'Obriši ovaj unos?', ok: 'Obriši', danger: true })) { Budget.deleteSaving(s.id); toast('Unos je obrisan'); }
  } else if (res) {
    settings.svCur = res.currency; saveSettings();
    if (res.currency !== 'RSD') {   // kurs NBS na dan unosa (za evidenciju) + današnji za zbir
      const r = await Fx.rate(res.currency, res.date); if (r) { res.rate = r.rate; res.rateDate = r.date; }
      await Fx.rate(res.currency, Date.now());
    } else { delete res.rate; delete res.rateDate; }
    Budget.saveSaving(res);
    toast(`Sačuvano. Ukupno sa strane: ${money(savingsTotal())} ${CUR()}`, 3000);
  }
  if (editSaving._done) editSaving._done(res);
}
editSaving._done = () => { if (current === 'analysis') renderAnalysis(); else if (current === 'savings') renderSavings(); else if (current === 'list') renderList(); };
// iznos u RSD po poslednjem poznatom srednjem kursu NBS (ako ga nema — kurs sa dana unosa)
// (ime je ostalo staro: vraća iznos u osnovnoj valuti zemlje)
const rsdOf = s => { const c = s.currency || 'RSD'; if (c === CUR()) return s.amount; if (!Fx.last(c) && s.rate) return toBase(s.amount * s.rate); return curToBase(s.amount, c); };
const savingsTotal = (until) => Budget.savings().filter(s => !until || new Date(s.date) < until).reduce((a, s) => a + rsdOf(s), 0);
function savingsByCur(until) {
  const o = {};
  for (const s of Budget.savings()) if (!until || new Date(s.date) < until) { const c = s.currency || 'RSD'; o[c] = (o[c] || 0) + s.amount; }
  return Object.entries(o).filter(([, v]) => Math.abs(v) > 0.004).sort((a, b) => (a[0] === CUR()) - (b[0] === CUR()));
}

// ------------------------------------------------------------------ dodaci na ekranu računa
function renderReceiptExtras(id) {
  const box = $('#r-extras'); if (!box) return;
  const r = JSON.parse(A.dbGet(id)); if (!r) { box.innerHTML = ''; return; }
  let m = {}; try { m = JSON.parse(r.meta); } catch (e) { }
  const c = m.cat ? Budget.cat(m.cat) : null;
  const trip = Trips.of({ m, created: r.created });
  let sug = null; try { sug = splitSuggestion(r, m); } catch (e) { }
  const v = m.verify;
  const vline = m.foreign ? '' : v ? (v.ok && v.match
      ? `<div class="verify ok">✓ <b>Proveren na PURS-u</b> ${fmtDate(v.at)} · iznos, vreme i broj se slažu sa QR kodom</div>`
      : `<div class="verify bad">⚠ <b>Provera na PURS-u: ${esc(v.ok ? 'neslaganje' : 'nije potvrđen')}</b> (${fmtDate(v.at)})<br>${esc((v.issues || []).join('; '))}<br><small>Ako se razlikuje od papirnog računa, prijavi Poreskoj upravi.</small></div>`)
    : (r.journal ? '<div class="verify">Provera na PURS-u još nije urađena — pritisni „Osveži”.</div>' : '');
  const addr = m.pursAddress || m.address, city = (m.pursCity || m.city || '').replace(/\s*\(.*\)\s*$/, '');
  const shop = String(m.shop || m.company || '').replace(/^\d{5,8}-\s*/, '').replace(/ · .*/, '');
  const mapQ = m.foreign ? (m.address ? [String(m.shop || '').split(' ')[0], m.address, m.city, m.country].filter(Boolean).join(', ') : m.shop && m.shop !== m.country ? m.shop + ', ' + m.country : '') : addr ? [shop, addr, city].filter(Boolean).join(', ') : '';
  box.innerHTML = vline + `<div class="chips">
      <button class="chip" id="x-cat"><i style="background:${c ? c.color : '#bdbdbd'}"></i>${esc(c ? c.name : 'Odredi kategoriju')}${m.catAuto ? ' <small>(predlog)</small>' : ''}${m.split ? ` <small>+${m.split.parts.length}</small>` : ''} ▾</button>
      <button class="chip ghost${sug ? ' sug' : ''}" id="x-split">${m.split ? 'Izmeni podelu' : sug ? `✂ Predlog podele: ${sug.n} ${sug.n === 1 ? 'artikal' : 'artikla'} → ${sug.cats.length === 1 ? esc(Budget.catName(sug.cats[0])) : sug.cats.length + ' kategorije'}` : 'Podeli na kategorije'}</button>
      ${mapQ ? '<button class="chip" id="x-map">📍 Mapa</button>' : ''}
      <button class="chip${trip ? ' trip-on' : ''}" id="x-trip">✈ ${esc(trip ? trip.name : 'Putovanje')}${trip && !m.trip ? ' <small>(po datumu)</small>' : ''} ▾</button>
      ${m.ips ? '' : (() => { const rr = Recurring.get(m.recurring || m.recurringSrc); return `<button class="chip${rr && rr.active ? ' trip-on' : ''}" id="x-rec">🔁 ${rr ? (rr.active ? 'Ponavlja se' : 'Ponavljanje isključeno') : 'Ponavljaj mesečno'}</button>`; })()}
      <button class="chip${m.warranty ? ' trip-on' : ' ghost'}" id="x-war">🛡 ${m.warranty ? esc(Warranty.label(m, r.created)) : 'Garancija'}</button>
      <button class="chip${m.note ? '' : ' ghost'}" id="x-note">💬 ${m.note ? 'Izmeni komentar' : 'Komentar'}</button>
    </div>${m.note ? `<div class="r-note" id="x-note2">${esc(m.note)}</div>` : ''}${m.split ? `<div class="split-lines">${catShares({ m }).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<span><i style="background:${Budget.catColor(k)}"></i>${esc(Budget.catName(k))} <b>${money(v)}</b></span>`).join('')}</div>` : ''}`;
  $('#x-split').onclick = () => editSplit(id);
  $('#x-trip').onclick = async () => { await setReceiptTrip(id); renderReceiptExtras(id); };
  if ($('#x-rec')) $('#x-rec').onclick = async () => { await makeRecurringFromReceipt(id); renderReceipt(id); };
  $('#x-war').onclick = async () => { if (await editWarranty(id)) renderReceiptExtras(id); };
  $('#x-note').onclick = async () => { await editReceiptNote(id); renderReceiptExtras(id); };
  if ($('#x-note2')) $('#x-note2').onclick = () => $('#x-note').click();
  $('#x-cat').onclick = async () => {
    const v = await pickCategory(m.cat, 'Kategorija računa');
    if (v === null || v === undefined) return;
    const n = Budget.setCat(id, v);
    renderReceiptExtras(id);
    if (n) toast(`Ista kategorija dodeljena i za još ${n} ${n === 1 ? 'račun' : 'računa'} iz ove prodavnice`, 3500);
  };
  if (mapQ) $('#x-map').onclick = () => A.openMap(mapQ);
}

// ------------------------------------------------------------------ analiza
const An = { pg: (() => { try { return localStorage.getItem('paceG') || 'dan'; } catch (e) { return 'dan'; } })(), pi: null, month: ymKey(new Date()), sel: null, mode: 'month', tab: (() => { try { return localStorage.getItem('anTab') || 'troskovi'; } catch (e) { return 'troskovi'; } })() };

// izbor ekrana u Analizi: jedan red čipova
const AN_TABS = [['troskovi', '📊', 'Troškovi'], ['artikli', '🛒', 'Artikli'], ['ishrana', '🥗', 'Ishrana'], ['prodavci', '🏪', 'Prodavci'], ['putovanja', '✈', 'Putovanja']];
function anTiles() {
  return `<div class="lchips an-chips">${AN_TABS.map(([id, ic, name]) => `<button class="lchip an-chip${An.tab === id ? ' on' : ''}" data-tab="${id}">${ic} ${name}</button>`).join('')}</div>`;
}
function anHeader(K, total) {
  const d = ymDate(K);
  return anTiles();
}
function bindAnHeader() {
  const pv = $('#an-prev'), nx = $('#an-next');
  if (pv) pv.onclick = () => { An.month--; An.pi = null; renderAnalysis(); };
  if (nx) nx.onclick = () => { if (An.month < ymKey(new Date())) { An.month++; An.pi = null; renderAnalysis(); } };
  document.querySelectorAll(".an-chip").forEach(b => b.onclick = () => {
    An.tab = b.dataset.tab; try { localStorage.setItem('anTab', An.tab); } catch (e) { }
    if (An.food) An.food.open = null;
    renderAnalysis(); $('#an-body').scrollTop = 0;
  });
}

function monthData() {
  loadRows();
  const by = {};   // ymKey -> { total, cats: {catId: sum}, n }
  for (const r of allRows) {
    if (r.m.nonFiscal) continue;
    const k = ymKey(rowTime(r));
    const o = by[k] || (by[k] = { total: 0, cats: {}, n: 0 });
    o.total += rowAmount(r); o.n++;
    for (const [c, a] of catShares(r)) o.cats[c] = (o.cats[c] || 0) + a;
  }
  const sv = {};
  for (const s of Budget.savings()) {
    const k = ymKey(new Date(s.date)), v = rsdOf(s);
    sv[k] = (sv[k] || 0) + v;
    if (v < 0) {   // potrošeno iz ušteđevine je i trošak
      const o = by[k] || (by[k] = { total: 0, cats: {}, n: 0 });
      const c = s.cat && Budget.cat(s.cat) ? s.cat : '';
      o.total += -v; o.fromSv = (o.fromSv || 0) - v; o.cats[c] = (o.cats[c] || 0) - v;
    }
  }
  return { by, sv };
}

// potrošnja prema budžetu po kategoriji za mesec K (samo kategorije koje imaju budžet)
function catBudgets(K) {
  if (K == null) K = ymKey(new Date());
  const cats = (monthData().by[K] || { cats: {} }).cats, mp = Plans.of(K).cats;
  return Budget.cats().filter(c => mp[c.id] > 0).map(c => ({ id: c.id, name: c.name, budget: mp[c.id], spent: cats[c.id] || 0, p: (cats[c.id] || 0) / mp[c.id] * 100 }));
}
const budCls = p => p > 100 ? 'over' : p > 85 ? 'warn' : '';
// zbir budžeta po kategorijama u odnosu na plan meseca (ukupan budžet)
function budSumHtml(sum, plan, cls) {
  if (!(sum > 0) && !(plan > 0)) return '';
  const p = plan > 0 ? sum / plan * 100 : 0, d = plan - sum;
  return `<div class="bsum${plan > 0 && d < 0 ? ' bad' : ''}${cls ? ' ' + cls : ''}">
    <div class="bsum-top"><span>Zbir budžeta svih kategorija</span><b>${money0(sum)}</b></div>
    ${plan > 0 && Math.abs(plan - sum) < 1 ? `<div class="bsum-sub"><span>= plan meseca</span></div>` : plan > 0 ? `<div class="bud-bar"><i class="${p > 100 ? 'over' : ''}" style="width:${Math.min(100, p)}%"></i></div>
    <div class="bsum-sub"><span>${Math.round(p)}% plana meseca od ${money0(plan)}</span><span>${d >= 0 ? `neraspoređeno <b>${money0(d)}</b>` : `<b>${money0(-d)} preko plana</b>`}</span></div>`
    : `<div class="bsum-sub"><span>Plan meseca nije postavljen.</span></div>`}</div>`;
}
const catBudSum = () => Budget.cats().reduce((a, c) => a + (c.budget || 0), 0);
// bez K: podrazumevani budžet (Podešavanja). Sa K (Analiza, izabran mesec): samo plan tog meseca –
// podešavanja ostaju ista, a mesec od tada ima svoj (ručni) plan.
async function askCatBudget(id, K) {
  const c = Budget.cat(id); if (!c) return false;
  const mp = K != null ? Plans.of(K) : null;
  const month = !!mp;
  const curV = month ? mp.cats[id] || 0 : c.budget || 0;
  const v = await dialog({ title: `Budžet: ${c.name}`, text: month ? `Budžet za ${MONTHS[ymDate(K).getMonth()]} ${ymDate(K).getFullYear()}. (${CUR()}). Prazno = bez budžeta.` : `Koliko najviše mesečno za ovu kategoriju (${CUR()})? Prazno = bez budžeta.`, input: true, value: curV ? String(curV) : '', placeholder: '15000', ok: 'Sačuvaj' });
  if (v === null || v === undefined || v === false) return false;
  const n = parseMoney(String(v)) || 0;
  if (month) {
    const sum0 = Object.values(mp.cats).reduce((a, b) => a + b, 0), cats = Object.assign({}, mp.cats, { [id]: n });
    const sum1 = Object.values(cats).reduce((a, b) => a + (b || 0), 0);
    Plans.setMonth(K, Math.abs(mp.total - sum0) < 1 ? sum1 : mp.total, cats);   // plan = zbir ostaje zbir
  } else { Budget.setCatBudget(id, n); PlanAuto.sync(); Plans.touch(); }
  return true;
}

function renderAnalysis() {
  if (An.trip) return renderTrip();
  if (An.tab === 'ishrana') return renderFood();
  if (An.tab === 'artikli') return renderItems();
  const { by, sv } = monthData();
  const K = An.month;
  // Troškovi: brojevi i kategorije prate stubac izabran na grafiku. Mesec → kao do sada (budžeti, prognoza);
  // dan / nedelja / godina → samo taj period, bez budžeta, a crtica = prosek prethodna 3 ista perioda.
  const pg = An.pg || 'dan', per = An.tab === 'troskovi' && pg !== 'mes' ? anPeriod() : null;
  let cur = by[K] || { total: 0, cats: {}, n: 0 }, prevKs = [K - 1, K - 2, K - 3].filter(k => by[k]), prevP = [];
  if (per) { cur = periodSums(per.f, per.t); prevP = per.prev.map(x => periodSums(x.f, x.t)).filter(o => o.total > 0); }   // periodi pre prvog računa ne ulaze u prosek
  const avg = per ? id => prevP.length ? prevP.reduce((s, o) => s + ((id == null ? o.total : o.cats[id]) || 0), 0) / prevP.length : null
    : id => prevKs.length ? prevKs.reduce((s, k) => s + ((id == null ? by[k].total : by[k].cats[id]) || 0), 0) / prevKs.length : null;
  const d = ymDate(K);
  const perL = per ? per.l : MONTHS[d.getMonth()] + (d.getFullYear() !== new Date().getFullYear() ? ' ' + d.getFullYear() : '');
  const PU = { dan: ['dana', 'prethodna', 'd'], ned: ['nedelje', 'prethodne', 'n'], god: ['godine', 'prethodne', 'g'] }[pg];
  const uncat = allRows.filter(r => !r.m.cat && !r.m.nonFiscal && !r.m.pending).length;
  const autoN = allRows.filter(r => r.m.cat && r.m.catAuto && !r.m.nonFiscal).length;

  const delta = (v, a) => {
    if (a == null || a <= 0) return '';
    const p = Math.round((v - a) / Math.abs(a) * 100);
    if (Math.abs(p) < 3) return '<span class="dl eq">≈ prosek</span>';
    return `<span class="dl ${p > 0 ? 'up' : 'down'}">${p > 0 ? '▲' : '▼'} ${Math.abs(p)}%</span>`;
  };

  // kategorije za izabrani mesec, sortirane po iznosu
  const ids = Budget.cats().map(c => c.id).concat(['']);
  const rows = ids.map(id => ({ id, v: cur.cats[id] || 0, a: avg(id), b: per ? 0 : Plans.cat(id, K) })).filter(x => x.v || x.a || x.b)
    .sort((a, b) => b.v - a.v);
  const max = Math.max(1, ...rows.map(x => Math.max(x.v, x.a || 0)));
  const isCur = !per && K === ymKey(new Date()), fc = isCur ? Plan.forecast() : {};
  const total = cur.total, tAvg = avg(null);

  const catRows = rows.map(x => `<div class="cat-row${An.sel === x.id ? ' sel' : ''}" data-cid="${x.id}">
      <div class="cr-top"><span class="cr-name"><i style="background:${Budget.catColor(x.id)}"></i>${esc(x.id ? Budget.catName(x.id) : 'Bez kategorije')}</span>
        <span class="cr-amt">${money0(x.v)}</span></div>
      <div class="cr-bar"><span style="width:${x.v / max * 100}%;background:${Budget.catColor(x.id)}"></span>${x.a ? `<em style="left:${x.a / max * 100}%"></em>` : ''}</div>
      ${x.b ? `<div class="bud-bar cr-bud"><i class="${budCls(x.v / x.b * 100)}" style="width:${Math.min(100, x.v / x.b * 100)}%"></i></div>` : ''}
      ${x.b && isCur ? fcLine(fc[x.id], x.b, fc._, 'cr-fc') : ''}
      <div class="cr-sub"><span>${x.b ? `<b class="bud-p ${budCls(x.v / x.b * 100)}">${Math.round(x.v / x.b * 100)}% budžeta</b> od ${money0(x.b)}` : total > 0 ? Math.round(x.v / total * 100) + (per ? '% perioda' : '% meseca') : ''}</span><span>${x.a != null ? (per ? `prosek ${prevP.length} ${PU[2]}: ` : 'prosek 3 m: ') + money0(x.a) + ' ' : ''}${delta(x.v, x.a)}</span></div>
    </div>${An.sel === x.id ? catBreakdown(x.id, K, per) : ''}`).join('') || `<p class="muted center">${per ? 'Nema računa u ovom periodu.' : 'Nema računa u ovom mesecu.'}</p>`;

  $('#an-body').innerHTML = `
    ${anHeader(K, total)}
    ${An.tab === 'prodavci' ? paceCard(K) + sellerCard(K) : An.tab === 'putovanja' ? tripsCard() : `${paceCard(K)}
    <div class="kpis two">
      <div class="kpi"><small>Potrošeno · <span>${esc(perL)}</span></small><b>${money0(total)}</b><span>${delta(total, tAvg) || '&nbsp;'}</span>${planKpi(total, per, pg, d)}${cur.fromSv ? `<span class="kpi-note">od toga iz ušteđevine ${money0(cur.fromSv)}</span>` : ''}</div>
      <div class="kpi"><small>Računa</small><b>${cur.n}</b><span>&nbsp;</span></div>
    </div>
    ${uncat ? `<button class="banner" id="an-sort"><b>${uncat}</b> ${uncat === 1 ? 'račun nije razvrstan' : 'računa nije razvrstano'} — razvrstaj ›</button>` :
      autoN ? `<button class="banner soft" id="an-sort-auto"><b>${autoN}</b> sa predloženom kategorijom — proveri ›</button>` : ''}
    <div class="card">
      <h2>Po kategorijama · <span>${esc(perL)}</span></h2>
      ${per ? '' : (mp => budSumHtml(Object.values(mp.cats).reduce((a, b) => a + b, 0), mp.total, 'an'))(Plans.of(K))}
      <p class="muted small">Dodirni kategoriju za njen grafik i stavke. ${per ? (prevP.length ? `Crtica na traci = prosek ${PU[1]} ${prevP.length} ${PU[0]}.` : '') + ' Budžeti su mesečni — vidiš ih kad izabereš Mesec.' : `Crtica na traci = prosek prethodna 3 meseca${prevKs.length < 3 ? ` (ima podataka za ${prevKs.length})` : ''}.`}</p>
      ${catRows}
    </div>
    `}`;

  const more = $('#sel-more'); if (more) more.onclick = () => { An.spAll = true; renderAnalysis(); };
  $('#an-body').querySelectorAll('.sel-row').forEach(el => el.onclick = () => {
    goTab('list'); $('#q').value = el.dataset.q; renderList(); toast('Računi ovog prodavca — obriši pretragu za sve račune', 2500);
  });
  bindAnHeader();
  bindTripsCard(renderAnalysis);
  bindPace(K);
  const allLink = $('#an-all'); if (allLink) allLink.onclick = e => { e.preventDefault(); An.sel = null; renderAnalysis(); };
  const sortB = $('#an-sort'); if (sortB) sortB.onclick = () => sortReceipts(false);
  const sortA = $('#an-sort-auto'); if (sortA) sortA.onclick = () => sortReceipts(true);
  $('#an-body').querySelectorAll('.cat-row:not(.sel-row):not(.trip-row)').forEach(el => el.onclick = () => { const c = el.dataset.cid; An.sel = An.sel === c ? null : c; An.cbAll = false; renderAnalysis(); });
  $('#an-body').querySelectorAll('.cb-it[data-key]').forEach(el => el.onclick = e => { e.stopPropagation(); itemDetail(el.dataset.key); });
  $('#an-body').querySelectorAll('.cb-rc[data-id]').forEach(el => el.onclick = e => { e.stopPropagation(); openReceipt(+el.dataset.id); });
  $('#an-body').querySelectorAll('.cb-bud').forEach(el => el.onclick = async e => { e.stopPropagation(); if (await askCatBudget(el.dataset.cid, An.month)) renderAnalysis(); });
  $('#an-body').querySelectorAll('.cb-more').forEach(el => el.onclick = e => { e.stopPropagation(); An.cbAll = true; renderAnalysis(); });
  $('#an-body').querySelectorAll('.cb-sv').forEach(el => el.onclick = e => { e.stopPropagation(); goTab('savings'); });
  $('#an-body').querySelectorAll('[data-mk]').forEach(el => el.onclick = () => { An.month = +el.dataset.mk; renderAnalysis(); });
}


// grafik potrošnje: stubići po danu / nedelji / mesecu / godini; dodir na stubac ispisuje iznos
const PACE_G = [['dan', 'Dan'], ['ned', 'Nedelja'], ['mes', 'Mesec'], ['god', 'Godina']];
function paceData(K, g) {
  loadRows();
  const now = new Date(), end = now;   // grafik uvek ide do danas; mesec ispod bira dodir na stubac
  const day0 = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const dm = d => `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.`;
  // od prvog računa (najmanje jedan ekran perioda), da može da se skroluje unazad
  const times = allRows.filter(r => !r.m.nonFiscal && r.m.totalNum != null).map(r => rowTime(r)).filter(t => t <= end);
  const first = times.length ? new Date(Math.min(...times)) : end;
  const items = [];
  if (g === 'dan') {
    const e = day0(end), MIN = 62, MAX = 731;
    let f = new Date(Math.min(day0(first), new Date(e.getFullYear(), e.getMonth(), e.getDate() - MIN + 1)));
    if ((e - f) / 864e5 > MAX) f = new Date(e.getFullYear(), e.getMonth(), e.getDate() - MAX);
    for (let d = f; d <= e; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1))
      items.push({ f: d, t: new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1), s: d.getDate() === 1 ? MON3[d.getMonth()] : String(d.getDate()), m: d.getDate() === 1 || d.getDate() % 5 === 0, l: `${DANI[d.getDay()]}, ${dm(d)}${d.getFullYear()}.` });
  } else if (g === 'ned') {
    const monOf = d => { const x = day0(d); return new Date(x.getFullYear(), x.getMonth(), x.getDate() - (x.getDay() + 6) % 7); };
    const last = monOf(end), n = Math.min(260, Math.max(26, Math.round((last - monOf(first)) / 6048e5) + 1));
    for (let i = n - 1; i >= 0; i--) {
      const f = new Date(last.getFullYear(), last.getMonth(), last.getDate() - 7 * i), t = new Date(f.getFullYear(), f.getMonth(), f.getDate() + 7), l = new Date(t - 864e5);
      items.push({ f, t, s: dm(f), m: i % 2 === 0, l: `${dm(f)} – ${dm(l)}${l.getFullYear()}.` });
    }
  } else if (g === 'mes') {
    const k1 = ymKey(end), k0 = Math.max(k1 - 119, Math.min(k1 - 23, ymKey(first)));
    for (let k = k0; k <= k1; k++) { const f = ymDate(k); items.push({ f, t: ymDate(k + 1), s: f.getMonth() === 0 ? String(f.getFullYear()) : MON3[f.getMonth()], m: true, l: `${MONTHS[f.getMonth()]} ${f.getFullYear()}` }); }
  } else {
    const y1 = end.getFullYear(), y0 = Math.max(y1 - 30, Math.min(y1 - 7, first.getFullYear()));
    for (let y = y0; y <= y1; y++) items.push({ f: new Date(y, 0, 1), t: new Date(y + 1, 0, 1), s: String(y), m: true, l: `${y}. godina` });
  }
  items.forEach(it => { it.v = 0; it.n = 0; });
  const sel = An.tab === 'troskovi' ? An.sel : null;   // dodirnuta kategorija na Troškovima: grafik samo za nju
  for (const r of allRows) {
    if (r.m.nonFiscal || r.m.totalNum == null) continue;
    const t = rowTime(r);
    if (t < items[0].f || t >= items[items.length - 1].t) continue;
    let lo = 0, hi = items.length - 1;   // binarna pretraga (periodi su poređani)
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (items[mid].f <= t) lo = mid; else hi = mid - 1; }
    const v = sel == null ? rowAmount(r) : (catShares(r).find(([c]) => (c && Budget.cat(c) ? c : '') === sel) || [0, 0])[1];
    if (!v) continue;
    items[lo].v += v; items[lo].n++;
  }
  return items;
}
// izabrani stubac; dok ništa nije dodirnuto: poslednji period u kome ima računa
const paceSel = items => { if (An.pi != null && An.pi < items.length) return An.pi; for (let i = items.length - 1; i >= 0; i--) if (items[i].v > 0) return i; return items.length - 1; };
const PACE_STEP = { dan: 14, ned: 30, mes: 30, god: 60 };   // širina jednog perioda u px
function paceCard(K) {
  const g = An.pg || 'dan', items = paceData(K, g);
  if (!items.some(x => x.v)) return `<div class="card" id="pace-card"><h2>Potrošnja</h2>${paceSeg(g)}<p class="muted small">Nema računa za ovaj period.</p></div>`;
  const sel = paceSel(items), it = items[sel];
  const H = 140, B = 18, T = 8, n = items.length, step = PACE_STEP[g], W = n * step, bw = Math.max(4, step * .62);
  const top = niceCeil(Math.max(1, ...items.map(x => x.v)));
  const cs = An.tab === 'troskovi' ? An.sel : null, col = cs != null ? Budget.catColor(cs) : '';
  const y = v => T + (H - T - B) * (1 - v / top);
  let ax = '', g2 = '';
  for (let i = 0; i <= 2; i++) {
    const v = top * i / 2;
    ax += `<text x="30" y="${y(v) + 3}" class="ax" text-anchor="end">${kfmt(v)}</text>`;
    g2 += `<line x1="0" x2="${W}" y1="${y(v)}" y2="${y(v)}" class="grid"/>`;
  }
  items.forEach((x, i) => {
    const cx = i * step + step / 2;
    if (g === 'dan' && x.f.getDate() === 1 && i) g2 += `<line x1="${i * step}" x2="${i * step}" y1="${T}" y2="${H - B}" class="grid"/>`;
    if (x.v > 0) g2 += `<rect x="${cx - bw / 2}" y="${y(x.v)}" width="${bw}" height="${y(0) - y(x.v)}" rx="2" class="pbar2${i === sel ? ' on' : ''}"${col ? ` style="fill:${col};opacity:${i === sel ? 1 : .4}"` : ''}/>`;
    if (x.m || i === sel) g2 += `<text x="${cx}" y="${H - 4}" class="ax${i === sel ? ' cur' : ''}" text-anchor="middle">${x.s}</text>`;
    g2 += `<rect x="${i * step}" y="0" width="${step}" height="${H}" fill="transparent" data-pi="${i}"/>`;
  });
  const first = items.findIndex(x => x.v > 0), span = items.slice(first), avg = first >= 0 && span.length > 1 ? span.reduce((a, x) => a + x.v, 0) / span.length : 0;   // prosek od prvog perioda sa računima
  const unit = { dan: 'dnevno', ned: 'nedeljno', mes: 'mesečno', god: 'godišnje' }[g];
  return `<div class="card" id="pace-card">
    <h2>Potrošnja</h2>
    ${paceSeg(g)}
    ${cs != null ? `<p class="muted small pace-only"><i style="background:${col}"></i>Samo: <b>${esc(cs ? Budget.catName(cs) : 'Bez kategorije')}</b> · <a href="#" id="an-all">prikaži sve</a></p>` : ''}
    <div class="pace-info"><div><small>${esc(it.l)}</small><b>${money(it.v)} <span>${CUR()}</span></b></div><span class="muted small">${it.n} ${it.n === 1 ? 'račun' : 'računa'}${avg ? `<br>prosek ${unit} ${money0(avg)}` : ''}</span></div>
    <div class="pace-wrap"><svg class="trend pace-ax" width="34" height="${H}" viewBox="0 0 34 ${H}">${ax}</svg>
      <div class="pace-scroll"><svg class="trend pace" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${g2}</svg></div></div>
    <div class="legend"><span>‹ prevuci za ranije</span><span>dodirni stubac za iznos</span></div>
  </div>`;
}
const paceSeg = g => `<div class="seg sm pace-seg">${PACE_G.map(([k, t]) => `<button data-pg="${k}" class="${g === k ? 'on' : ''}">${t}</button>`).join('')}</div>`;
function bindPace(K, keep) {
  const c = $('#pace-card'); if (!c) return;
  const whole = true;   // sve kartice: brojevi i lista ispod prate izabrani stubac
  c.querySelectorAll('[data-pg]').forEach(b => b.onclick = () => { An.pg = b.dataset.pg; An.pi = null; try { localStorage.setItem('paceG', An.pg); } catch (e) { } if (whole) renderAnalysis(); else redraw(); });
  const sc = c.querySelector('.pace-scroll'), al = c.querySelector('#an-all');
  if (al) al.onclick = e => { e.preventDefault(); An.sel = null; renderAnalysis(); };
  c.querySelectorAll('[data-pi]').forEach(el => el.onclick = () => {
    An.pi = +el.dataset.pi;
    const it = paceData(K, An.pg || 'dan')[An.pi], now = new Date();
    const mk = (An.pg || 'dan') === 'god' ? (it.f.getFullYear() === now.getFullYear() ? ymKey(now) : ymKey(new Date(it.f.getFullYear(), 11, 1))) : ymKey(it.f);
    if (mk !== An.month || whole) { An.month = mk; An.psl = sc ? sc.scrollLeft : null; renderAnalysis(); }   // brojevi i kategorije ispod prate izabrani period
    else redraw(true);
  });
  if (keep == null && An.psl != null) { keep = An.psl; An.psl = null; }
  if (sc) sc.scrollLeft = keep != null ? keep : sc.scrollWidth;   // na početku: najnoviji period skroz desno
  function redraw(stay) {
    const left = stay && sc ? sc.scrollLeft : null, t = document.createElement('div'); t.innerHTML = paceCard(K);
    c.replaceWith(t.firstElementChild); bindPace(K, left);
  }
}
// zbir po kategorijama za bilo koji period [f, t) — isto kao monthData za jedan mesec
function periodSums(f, t) {
  const o = { total: 0, cats: {}, n: 0 };
  for (const r of rowsIn(f, t)) { o.total += rowAmount(r); o.n++; for (const [c, a] of catShares(r)) o.cats[c] = (o.cats[c] || 0) + a; }
  for (const s of Budget.savings()) {
    const x = new Date(s.date), v = rsdOf(s);
    if (v < 0 && x >= f && x < t) { const c = s.cat && Budget.cat(s.cat) ? s.cat : ''; o.total += -v; o.fromSv = (o.fromSv || 0) - v; o.cats[c] = (o.cats[c] || 0) - v; }
  }
  return o;
}
// period izabran na grafiku (za Artikle, Ishranu i Prodavce): od-do, naziv i do 3 prethodna perioda
// plan za izabrani period: mesec = plan meseca, dan/nedelja = deo plana po danima tog meseca,
// godina = plan × broj meseci te godine od prvog računa do danas (ne 12 – inače prva godina izgleda prazno)
function planKpi(total, per, pg, d) {
  let pl = Plans.of(per ? ymKey(new Date(per.f)) : An.month).total;
  if (per) {
    const f = new Date(per.f), days = Math.round((new Date(per.t) - f) / 864e5), dim = new Date(f.getFullYear(), f.getMonth() + 1, 0).getDate();
    if (pg === 'god') {
      const y = f.getFullYear(), now = new Date(); loadRows();
      const ts = allRows.filter(r => !r.m.nonFiscal).map(rowTime).filter(t => t.getFullYear() === y);
      const m0 = ts.length ? Math.min(...ts.map(t => t.getMonth())) : 0, m1 = y === now.getFullYear() ? now.getMonth() : 11;
      pl = Plans.sum(y * 12 + m0, y * 12 + Math.max(m0, m1));
    } else pl = pl * days / dim;
  }
  if (!(pl > 0)) return '';
  const p = Math.round(total / pl * 100);
  return `<span class="kpi-plan"><b class="${budCls(p)}">${p}% plana</b> od ${money0(pl)}</span>`;
}
function anPeriod() {
  const items = paceData(An.month, An.pg || 'dan'), i = paceSel(items);
  return { f: items[i].f, t: items[i].t, l: items[i].l, prev: items.slice(Math.max(0, i - 3), i) };
}
const rowsIn = (f, t) => { loadRows(); return allRows.filter(r => { if (r.m.nonFiscal) return false; const x = rowTime(r); return x >= f && x < t; }); };
// „lepa“ gornja granica ose: 1, 2, 5 × 10^n
const niceCeil = v => { if (v <= 0) return 0; const p = Math.pow(10, Math.floor(Math.log10(v))), m = v / p; return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p; };

// kumulativno stanje ušteđevine na kraju svakog od poslednjih 12 meseci
function cumSvg(sv) {
  const end = An.month, ks = []; for (let k = end - 11; k <= end; k++) ks.push(k);
  const vals = ks.map(k => savingsTotal(ymDate(k + 1)));
  if (!vals.some(v => v)) return '';
  const W = 340, H = 120, L = 30, B = 20, T = 10, step = (W - L - 10) / 11;
  const nice = niceCeil(Math.max(0, ...vals)), min = -niceCeil(-Math.min(0, ...vals)) || 0;
  const y = v => T + (H - T - B) * (1 - (v - min) / ((nice - min) || 1));
  const x = i => L + 5 + i * step;
  let g = '';
  for (let i = 0; i <= 2; i++) { const v = min + (nice - min) * i / 2; g += `<line x1="${L}" x2="${W}" y1="${y(v)}" y2="${y(v)}" class="grid"/><text x="${L - 4}" y="${y(v) + 3}" class="ax" text-anchor="end">${kfmt(v)}</text>`; }
  const pts = vals.map((v, i) => `${x(i)},${y(v)}`).join(' ');
  g += `<polygon points="${x(0)},${y(Math.max(0, min))} ${pts} ${x(11)},${y(Math.max(0, min))}" class="cumarea"/>`;
  g += `<polyline points="${pts}" class="cumline"/>`;
  vals.forEach((v, i) => {
    g += `<circle cx="${x(i)}" cy="${y(v)}" r="${i === 11 ? 4 : 2.5}" class="cumdot"/>`;
    g += `<text x="${x(i)}" y="${H - 5}" class="ax${i === 11 ? ' cur' : ''}" text-anchor="middle">${MON3[ymDate(ks[i]).getMonth()]}</text>`;
  });
  return `<svg class="trend" viewBox="0 0 ${W} ${H}">${g}</svg>`;
}

// razvrstavanje redom: jedan po jedan račun bez kategorije (ili sa predlogom)
async function sortReceipts(autoOnly) {
  loadRows();
  const done = new Set();
  for (;;) {
    loadRows();
    const r = allRows.filter(x => !x.m.nonFiscal && !x.m.pending && !done.has(x.id) && (autoOnly ? (x.m.cat && x.m.catAuto) : !x.m.cat))
      .sort((a, b) => rowTime(b) - rowTime(a))[0];
    if (!r) break;
    const left = allRows.filter(x => !x.m.nonFiscal && !x.m.pending && !done.has(x.id) && (autoOnly ? (x.m.cat && x.m.catAuto) : !x.m.cat)).length;
    const v = await pickCategory(r.m.cat || null, `${rowName(r)} · ${money(rowAmount(r))} ${CUR()} · ${fmtDate(r.m.time, false)}  (još ${left})`);
    if (v === null || v === undefined) break;
    Budget.setCat(r.id, v);
    done.add(r.id);
  }
  renderAnalysis();
}

// ------------------------------------------------------------------ upravljanje kategorijama (podešavanja)
function renderCatSettings() {
  const box = $('#cat-list'); if (!box) return;
  loadRows();
  const cnt = {}; allRows.forEach(r => { if (r.m.cat) cnt[r.m.cat] = (cnt[r.m.cat] || 0) + 1; });
  box.innerHTML = Budget.cats().map(c => `<div class="cs-row" data-cid="${c.id}">
      <i style="background:${c.color}"></i><span class="cs-name">${esc(c.name)}</span><small>${cnt[c.id] || 0}</small>
      <button class="cs-bud${c.budget ? ' on' : ''}" data-act="bud">${c.budget ? money0(c.budget) : '+ budžet'}</button>
      <button class="icon-btn sm" data-act="ren" aria-label="Preimenuj">✎</button>
      <button class="icon-btn sm danger" data-act="del" aria-label="Obriši">✕</button></div>`).join('');
  const bs = $('#cat-bsum'); if (bs) bs.innerHTML = budSumHtml(catBudSum(), +(A.kvGet('monthBudget') || 0));
}
async function onCatSettingsClick(e) {
  const b = e.target.closest('[data-act]'); if (!b) return;
  const id = b.closest('.cs-row').dataset.cid, c = Budget.cat(id); if (!c) return;
  if (b.dataset.act === 'bud') { if (await askCatBudget(id)) renderCatSettings(); return; }
  if (b.dataset.act === 'del') {
    if (await dialog({ title: `Obriši kategoriju „${c.name}”?`, text: 'Računi iz nje ostaju sačuvani, samo postaju nerazvrstani.', ok: 'Obriši', danger: true })) {
      Budget.deleteCat(id); renderCatSettings(); toast('Kategorija je obrisana');
    }
  } else {
    const v = await dialog({ title: 'Novi naziv kategorije', input: true, ok: 'Sačuvaj', value: c.name });
    if (v && v.trim()) { Budget.renameCat(id, v); renderCatSettings(); }
  }
}

// ------------------------------------------------------------------ podela jednog računa na više kategorija
// m.split = { items: {indeksArtikla: catId} | null, parts: [{cat, amount}] }
// amount je u valuti računa (RSD, ili originalna valuta za strane račune); ostatak ide u m.cat.
function parseItems(j) {
  if (!j) return [];
  const lines = j.split('\n');
  let i = lines.findIndex(l => /^\s*(Назив|Naziv)\s/.test(l));
  if (i < 0) return [];
  const items = []; let name = [];
  for (i++; i < lines.length; i++) {
    const l = lines[i];
    if (/^\s*-{5,}/.test(l) || /Укупан износ|Ukupan iznos/.test(l)) break;
    // „cena  količina  ukupno” — u svom redu ili na kraju reda sa nazivom
    const num = l.match(/^(.*?)\s*(-?[\d.]+,\d{2})\s+(-?[\d.,]+)\s+(-?[\d.]+,\d{2})\s*$/);
    const disc = !num && l.match(/^\s*(Попуст|Popust|Rabat|Рабат)[^\d-]*(-?[\d.]+,\d{2})\s*$/i);
    if (num) {
      if (num[1].trim()) name.push(num[1].trim());
      const nm = name.join(' ').replace(/\s{2,}/g, ' ').replace(/\s*\([A-ZА-ЯЂЋ]{1,2}\)\s*$/, '').trim();
      items.push({ name: nm || 'Artikal', total: parseAmount(num[4]), price: parseAmount(num[2]), qty: parseFloat(num[3].replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.')) || null });
      name = [];
    } else if (disc) {
      const v = parseAmount(disc[2]);
      items.push({ name: 'Popust', total: v > 0 ? -v : v });
      name = [];
    } else if (l.trim()) name.push(l.trim());
  }
  return items;
}

// udeli kategorija u RSD za jedan red liste (koristi analiza)
function catShares(r) {
  const total = rowAmount(r), main = r.m.cat || '';
  const sp = r.m.split;
  if (!sp || !sp.parts || !sp.parts.length) return [[main, total]];
  const base = r.m.foreign ? r.m.origTotal : r.m.totalNum;
  if (!base) return [[main, total]];
  const out = {}; let used = 0;
  for (const p of sp.parts) {
    if (p.cat && !Budget.cat(p.cat)) continue;
    const v = total * p.amount / base; out[p.cat] = (out[p.cat] || 0) + v; used += v;
  }
  out[main] = (out[main] || 0) + (total - used);
  return Object.entries(out).filter(([, v]) => Math.abs(v) > 0.004);
}

async function editSplit(id) {
  const rec = JSON.parse(A.dbGet(id)); if (!rec) return;
  const m = JSON.parse(rec.meta || '{}');
  const cur = m.foreign ? m.currency : 'RSD';
  const base = m.foreign ? m.origTotal : m.totalNum;
  if (!base) { toast('Račun još nema iznos'); return; }
  const items = rec.journal ? parseItems(rec.journal) : (m.items || []);
  const itemSum = items.reduce((s, x) => s + x.total, 0);
  const sp = m.split || {};
  const mode = editSplit._mode || (items.length && !(sp.parts && sp.parts.length && !sp.items) ? 'items' : 'amounts');
  editSplit._mode = null;
  const useItems = mode === 'items' && items.length > 0;
  const diff = Math.round((Math.abs(base) - itemSum) * 100) / 100;   // npr. zaokruživanje ili nepročitan red
  const cats = Budget.cats();
  const sel = (v, cls, extra) => `<select class="${cls}" ${extra || ''}><option value=""${!v ? ' selected' : ''}>— bez kategorije —</option>${cats.map(c => `<option value="${c.id}"${c.id === v ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select>`;
  const mainCat = m.cat && Budget.cat(m.cat) ? m.cat : '';
  const modeBar = items.length ? `<div class="seg"><button id="sp-m-items" class="${useItems ? 'on' : ''}">Po artiklima (${items.length})</button><button id="sp-m-amt" class="${useItems ? '' : 'on'}">Po iznosima</button></div>` : '';
  let html;
  const guessed = {}; let guessN = 0;
  if (useItems && !(sp.items && Object.keys(sp.items).length)) {
    items.forEach((it, i) => { if (it.total > 0 && it.name !== 'Popust') { const g = ItemCats.guess(it.name, mainCat); if (g && g.cat !== mainCat) { guessed[i] = g.cat; guessN++; } } });
  }
  if (useItems) {
    const imap = sp.items || {};
    html = `<h3>Podeli račun na kategorije</h3>${modeBar}
      <p class="hint">Svakom artiklu izaberi kategoriju. Iznosi se sami saberu.${Math.abs(diff) >= 0.01 ? ` Razlika od ${money(diff)} ${cur} (koju nisam našao među artiklima) ide u kategoriju sa najvećim iznosom.` : ''}</p>
      <div class="fld">Sve artikle stavi u <div class="fld-row" style="margin:4px 0 0">${sel(mainCat, 'sp-all')}<button class="btn sm" id="sp-applyall">Primeni</button></div></div>
      ${guessN ? `<p class="hint sp-guess">💡 Predložio sam kategoriju za ${guessN} ${guessN === 1 ? 'artikal' : 'artikla'} (označeno) — proveri i sačuvaj. Ono što izabereš pamtim za sledeće račune.</p>` : ''}
      <div class="sp-items">${items.map((it, i) => `<div class="sp-item${guessed[i] ? ' guessed' : ''}"><div class="sp-in"><span>${esc(it.name)}${guessed[i] ? ' <small class="sp-g">predlog</small>' : ''}</span><b>${money(it.total)}</b></div>${sel(i in imap ? imap[i] : (guessed[i] ? guessed[i] : mainCat), 'sp-cat', `data-i="${i}"`)}</div>`).join('')}</div>
      <div class="sp-sum" id="sp-sum"></div>
      <div class="sheet-btns"><button class="btn" id="sp-cancel">Otkaži</button><button class="btn primary" id="sp-ok">Sačuvaj</button></div>`;
  } else {
    const parts = (sp.parts || []).filter(p => Budget.cat(p.cat));
    const row = p => `<div class="sp-part">${sel(p.cat, 'sp-pcat')}<input class="sp-amt" inputmode="decimal" value="${p.amount ? String(p.amount).replace('.', ',') : ''}" placeholder="iznos"><button class="icon-btn sm danger sp-del">✕</button></div>`;
    html = `<h3>Podeli račun na kategorije</h3>${modeBar}
      ${items.length ? `<div class="fp-items sp-ro">${items.map(it => `<div><span>${esc(it.name)}</span><b>${money(it.total)}</b></div>`).join('')}</div>` : ''}
      <p class="hint">Ukupno ${money(base)} ${cur}. Upiši koliko ide u koju kategoriju — ostatak ide u glavnu kategoriju.</p>
      <div id="sp-parts">${(parts.length ? parts : [{ cat: cats.find(c => c.id !== mainCat) ? cats.find(c => c.id !== mainCat).id : mainCat, amount: 0 }]).map(row).join('')}</div>
      <button class="chip ghost" id="sp-add">+ Dodaj deo</button>
      <div class="fld" style="margin-top:12px">Ostatak ide u${sel(mainCat, 'sp-main')}</div>
      <div class="sp-sum" id="sp-sum"></div>
      <div class="sheet-btns"><button class="btn" id="sp-cancel">Otkaži</button><button class="btn primary" id="sp-ok">Sačuvaj</button></div>`;
    editSplit._row = row;
  }

  const collect = () => {
    if (useItems) {
      const map = {}, sums = {};
      document.querySelectorAll('.sp-cat').forEach(s => { const i = +s.dataset.i; map[i] = s.value; sums[s.value] = (sums[s.value] || 0) + items[i].total; });
      const ranked = Object.entries(sums).sort((a, b) => b[1] - a[1]);
      // glavna kategorija ostaje ona koju račun već ima, ako u njoj ostane bar jedan artikal; inače najveća
      const main = mainCat && sums[mainCat] > 0 ? mainCat : (ranked.find(([c]) => c) || ranked[0])[0];
      if (Math.abs(diff) >= 0.01) sums[main] = (sums[main] || 0) + diff;
      const parts = Object.entries(sums).filter(([c]) => c !== main).map(([c, v]) => ({ cat: c, amount: Math.round(v * 100) / 100 }));
      return { main, items: map, parts, sums };
    }
    const parts = []; const sums = {};
    document.querySelectorAll('.sp-part').forEach(el => {
      const a = parseMoney(el.querySelector('.sp-amt').value);
      if (a && !isNaN(a)) { const c = el.querySelector('.sp-pcat').value; parts.push({ cat: c, amount: a }); sums[c] = (sums[c] || 0) + a; }
    });
    const main = $('.sp-main').value;
    const used = parts.reduce((s, p) => s + p.amount, 0);
    sums[main] = (sums[main] || 0) + (base - used);
    return { main, items: null, parts: parts.filter(p => p.cat !== main), sums, over: Math.abs(used) > Math.abs(base) + 0.005 };
  };
  const showSum = () => {
    const c = collect();
    $('#sp-sum').innerHTML = (c.over ? '<div class="warn">Delovi su veći od ukupnog iznosa računa</div>' : '') +
      Object.entries(c.sums).filter(([, v]) => Math.abs(v) > 0.004).sort((a, b) => b[1] - a[1])
        .map(([k, v]) => `<div class="sp-srow"><span><i style="background:${Budget.catColor(k)}"></i>${esc(k ? Budget.catName(k) : 'Bez kategorije')}${k && k === c.main ? ' <small>(glavna)</small>' : ''}</span><b>${money(v)} ${cur}</b></div>`).join('');
  };

  const pr = openSheet(html, e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.id === 'sp-cancel') closeSheet(null);
    else if (b.id === 'sp-ok') { const c = collect(); if (c.over) { toast('Delovi su veći od iznosa računa'); return; } closeSheet(c); }
    else if (b.id === 'sp-add') { $('#sp-parts').insertAdjacentHTML('beforeend', editSplit._row({ cat: mainCat, amount: 0 })); }
    else if (b.classList.contains('sp-del')) { b.closest('.sp-part').remove(); showSum(); }
    else if (b.id === 'sp-m-items' || b.id === 'sp-m-amt') { editSplit._mode = b.id === 'sp-m-items' ? 'items' : 'amounts'; editSplit._reopen = true; closeSheet(null); }
    else if (b.id === 'sp-applyall') { const v = $('.sp-all').value; document.querySelectorAll('.sp-cat').forEach(s => s.value = v); showSum(); }
  });
  $('#sheet-body').oninput = showSum; $('#sheet-body').onchange = showSum;
  showSum();
  const res = await pr;
  $('#sheet-body').oninput = null; $('#sheet-body').onchange = null;
  if (editSplit._reopen) { editSplit._reopen = false; return editSplit(id); }
  if (!res) return;
  Budget.setCat(id, res.main);
  if (res.items) ItemCats.learn(Object.entries(res.items).filter(([i]) => items[i] && items[i].name !== 'Popust').map(([i, c]) => [items[i].name, c]));
  const r2 = JSON.parse(A.dbGet(id)), m2 = JSON.parse(r2.meta || '{}');
  if (res.parts.length) m2.split = { items: res.items, parts: res.parts }; else delete m2.split;
  A.dbSave(r2.url, '', JSON.stringify(m2));
  toast(res.parts.length ? `Račun je podeljen na ${res.parts.length + 1} kategorije` : 'Ceo račun je u jednoj kategoriji');
  renderReceiptExtras(id);
}


// ------------------------------------------------------------------ ekran „Ušteđevina”
const Sv = { range: 12 };

function renderSavings() {
  const list = Budget.savings().slice().sort((a, b) => new Date(a.date) - new Date(b.date));
  const now = new Date(), nowK = ymKey(now);
  const total = savingsTotal(), byCur = savingsByCur();
  const multi = byCur.length > 1 || (byCur[0] && byCur[0][0] !== CUR());
  // stanje posle svakog unosa (u RSD po današnjem kursu)
  let run = 0; const bal = {};
  for (const s of list) { run += rsdOf(s); bal[s.id] = run; }
  // po mesecima
  const byM = {};
  for (const s of list) { const k = ymKey(new Date(s.date)); const o = byM[k] || (byM[k] = { inn: 0, out: 0, n: 0 }); const v = rsdOf(s); if (v >= 0) o.inn += v; else o.out += v; o.n++; }
  const firstK = list.length ? ymKey(new Date(list[0].date)) : nowK;
  const monthsSpan = Math.max(1, nowK - firstK + 1);
  const totalIn = list.filter(s => s.amount > 0).reduce((a, s) => a + rsdOf(s), 0);
  const totalOut = list.filter(s => s.amount < 0).reduce((a, s) => a + rsdOf(s), 0);
  const yearIn = list.filter(s => new Date(s.date).getFullYear() === now.getFullYear()).reduce((a, s) => a + rsdOf(s), 0);
  const thisM = byM[nowK] ? byM[nowK].inn + byM[nowK].out : 0;
  const best = Object.entries(byM).sort((a, b) => (b[1].inn + b[1].out) - (a[1].inn + a[1].out))[0];
  const avg = (totalIn + totalOut) / monthsSpan;
  const lastIn = list.slice().reverse().find(s => s.amount > 0);

  const [w, dec] = money(total).split(',');
  let hist = '';
  const ks = Object.keys(byM).map(Number).sort((a, b) => b - a);
  for (const k of ks) {
    const o = byM[k], d = ymDate(k);
    hist += `<section class="slip"><div class="month"><span>${MONTHS[d.getMonth()]} ${d.getFullYear()}</span><i></i><span class="${o.inn + o.out < 0 ? 'neg' : 'posv'}">${o.inn + o.out < 0 ? '−' : '+'}${money(Math.abs(o.inn + o.out))}</span></div>`;
    for (const s of list.filter(x => ymKey(new Date(x.date)) === k).reverse()) {
      const dd = new Date(s.date), cur = s.currency || 'RSD';
      hist += `<div class="sv-row" data-sid="${s.id}">
        <div class="sv-day"><b>${dd.getDate()}.</b><span>${MON3[dd.getMonth()]}</span></div>
        <div class="sv-mid"><div class="sv-what">${s.amount < 0 ? 'Uzeo sam' : 'Odvojio sam'}${s.amount < 0 && s.cat && Budget.cat(s.cat) ? ` <span class="ctag" style="--c:${Budget.catColor(s.cat)}">${esc(Budget.catName(s.cat))}</span>` : ''}</div>${(s.note || s.place) ? `<div class="sv-note">${esc(s.note || s.place)}</div>` : ''}
          <div class="sv-bal">stanje posle: ${money(bal[s.id])} ${CUR()}</div></div>
        <div class="sv-amt ${s.amount < 0 ? 'neg' : 'posv'}">${s.amount < 0 ? '−' : '+'}${money(Math.abs(s.amount))}<small>${cur}</small>${cur !== CUR() ? `<em>≈ ${money0(Math.abs(rsdOf(s)))} RSD</em>` : ''}</div>
      </div>`;
    }
    hist += '</section>';
  }

  $('#sv-body').innerHTML = `
    <div class="sv-head">
      <div class="sum-month">Stanje ušteđevine</div>
      <div class="sum-amt${total < 0 ? ' neg' : ''}">${w}<span class="dec">,${dec || '00'}</span><span class="cur">${CUR()}</span></div>
      ${list.length ? `<div class="sv-expl">${total < 0 ? 'Uzeo si više nego što si odvojio.' : total > 0 ? 'Toliko imaš sa strane.' : 'Koliko si odvojio, toliko si i uzeo.'}</div>` : ''}
      ${multi ? `<div class="sv-curs">${byCur.map(([c, v]) => `<span><b>${money(v)}</b> ${c}</span>`).join('')}<small>${byCur.some(([c]) => c !== CUR()) ? 'Strane valute su preračunate po današnjem srednjem kursu NBS.' : ''}</small></div>` : ''}
      <div class="sv-actions"><button class="btn primary" id="sv-add">+ Odvoji</button><button class="btn" id="sv-take">− Uzmi</button></div>
    </div>
    ${list.length ? `
    <div class="sv-stats two">
      <div><small>Odvojeno</small><b class="posv">${money0(totalIn)}</b><span>${list.filter(s => s.amount > 0).length} puta</span></div>
      <div><small>Uzeto</small><b class="${totalOut ? 'neg' : ''}">${money0(Math.abs(totalOut))}</b><span>${list.filter(s => s.amount < 0).length} puta</span></div>
    </div>
    ${lastIn ? (() => { const dn = Math.round((now - new Date(lastIn.date)) / 864e5); return `<p class="sv-last">Poslednji put si odvojio <b>${money(lastIn.amount)} ${lastIn.currency || 'RSD'}</b> ${dn > 0 ? `pre ${dn} ${dn % 10 === 1 && dn % 100 !== 11 ? 'dan' : 'dana'} (${fmtDate(lastIn.date, false)})` : 'danas'}.</p>`; })() : ''}
    ${monthsSpan < 2 ? '<p class="muted small center sv-wait">Grafikon „Kako raste“ se pojavljuje kad budeš imao unose u bar 2 meseca.</p>' : `<div class="card">
      <div class="h2row"><h2>Kako raste</h2><div class="seg sm">${[6, 12, 0].map(r => `<button data-rng="${r}" class="${Sv.range === r ? 'on' : ''}">${r ? r + ' m' : 'Sve'}</button>`).join('')}</div></div>
      ${svChart(list, byM, Sv.range ? Sv.range : Math.max(2, monthsSpan))}
      <div class="legend"><span><i class="lg-line"></i>stanje na kraju meseca</span><span><i class="lg-bar"></i>odvojeno u mesecu</span></div>
    </div>`}
    ${(() => {
      const outs = list.filter(s => s.amount < 0);
      if (!outs.length) return '';
      const by = {};
      for (const s of outs) { const c = s.cat && Budget.cat(s.cat) ? s.cat : ''; by[c] = (by[c] || 0) + Math.abs(rsdOf(s)); }
      const rows = Object.entries(by).sort((a, b) => b[1] - a[1]); const mx = rows[0][1];
      return `<div class="card"><h2>Za šta sam uzimao</h2>
        ${rows.map(([c, v]) => `<div class="cat-row" style="cursor:default"><div class="cr-top"><span class="cr-name"><i style="background:${Budget.catColor(c)}"></i>${esc(c ? Budget.catName(c) : 'Bez kategorije')}</span><span class="cr-amt">${money0(v)}</span></div>
          <div class="cr-bar"><span style="width:${v / mx * 100}%;background:${Budget.catColor(c)}"></span></div></div>`).join('')}</div>`;
    })()}
    <h2 class="sv-h">Kad sam i koliko</h2>
    ${hist}` : `<div class="sv-empty"><p>Još nema unosa.</p><p>Kad nešto odvojiš sa strane, upiši to ovde. Aplikacija sabira sve unose i pokazuje kako ušteđevina raste iz meseca u mesec.</p></div>`}`;

  $('#sv-add').onclick = () => editSaving();
  $('#sv-take').onclick = () => editSaving({ amount: -0.0001 });
  $('#sv-body').querySelectorAll('[data-rng]').forEach(b => b.onclick = () => { Sv.range = +b.dataset.rng; renderSavings(); });
  $('#sv-body').querySelectorAll('.sv-row').forEach(el => el.onclick = () => editSaving(Budget.savings().find(s => s.id === el.dataset.sid)));
}

// stubići: neto po mesecu; linija: stanje na kraju meseca
function svChart(list, byM, n) {
  const end = ymKey(new Date()), ks = []; for (let k = end - n + 1; k <= end; k++) ks.push(k);
  const cum = ks.map(k => savingsTotal(ymDate(k + 1)));
  const net = ks.map(k => byM[k] ? byM[k].inn + byM[k].out : 0);
  const W = 340, H = 160, L = 34, B = 20, T = 10, step = (W - L - 8) / ks.length;
  const nice = niceCeil(Math.max(0, ...cum)), min = -niceCeil(-Math.min(0, ...cum)) || 0;
  const nmax = Math.max(1, ...net.map(Math.abs));
  const y = v => T + (H - T - B) * (1 - (v - min) / ((nice - min) || 1));
  let g = '';
  for (let i = 0; i <= 4; i++) { const v = min + (nice - min) * i / 4; g += `<line x1="${L}" x2="${W}" y1="${y(v)}" y2="${y(v)}" class="grid"/><text x="${L - 4}" y="${y(v) + 3}" class="ax" text-anchor="end">${kfmt(v)}</text>`; }
  const every = Math.ceil(ks.length / 12);
  ks.forEach((k, i) => {
    const x = L + i * step, bw = Math.max(2, step * .55), v = net[i];
    const bh = Math.abs(v) / nmax * (H - T - B) * 0.38, base = H - B;   // stubići imaju svoju razmeru (donja trećina)
    if (v) g += `<rect x="${x + (step - bw) / 2}" y="${base - bh}" width="${bw}" height="${bh}" class="${v < 0 ? 'nbar' : 'pbar'}" rx="1.5"/>`;
    if (i % every === 0 || i === ks.length - 1) g += `<text x="${x + step / 2}" y="${H - 5}" class="ax${k === end ? ' cur' : ''}" text-anchor="middle">${MON3[ymDate(k).getMonth()]}</text>`;
  });
  const pts = cum.map((v, i) => `${L + i * step + step / 2},${y(v)}`).join(' ');
  g += `<polyline points="${pts}" class="cumline"/>`;
  g += `<circle cx="${L + (ks.length - 1) * step + step / 2}" cy="${y(cum[cum.length - 1])}" r="4" class="cumdot"/>`;
  return `<svg class="trend" viewBox="0 0 ${W} ${H}">${g}</svg>`;
}


// ------------------------------------------------------------------ analiza po prodavcima
// Prodavac = firma (PIB); više prodavnica iste firme (npr. svi Maxi objekti) sabira se zajedno.
function sellerKey(m) { return m.pib ? 'pib:' + m.pib : 'n:' + Budget.norm(String(m.shop || m.company || '').replace(/ · .*/, '')); }
function sellerCard(K) {
  loadRows();
  const P = anPeriod(), nPrev = P.prev.length;
  const inP = d => d >= P.f && d < P.t, inPrev = d => nPrev && d >= P.prev[0].f && d < P.f;
  const map = {};
  for (const r of allRows) {
    if (r.m.nonFiscal || r.m.totalNum == null) continue;
    const d = rowTime(r);
    const k = sellerKey(r.m);
    const o = map[k] || (map[k] = { sum: 0, n: 0, shops: {}, name: '', cats: {}, prev: 0, q: r.m.pib || '' });
    const shop = toLatin(String(r.m.shop || r.m.company || '').replace(/ · .*/, ''));
    if (inP(d)) {
      o.sum += rowAmount(r); o.n++;
      o.shops[shop] = (o.shops[shop] || 0) + 1;
      if (r.m.cat) o.cats[r.m.cat] = (o.cats[r.m.cat] || 0) + rowAmount(r);
      o.name = toLatin(r.m.company || shop);
      if (!o.q) o.q = shop;
    }
    if (inPrev(d)) o.prev += rowAmount(r) / nPrev;   // prosek do 3 prethodna perioda
  }
  const rows = Object.values(map).filter(o => o.n).sort((a, b) => b.sum - a.sum);
  const total = rows.reduce((a, o) => a + o.sum, 0);
  const shown = An.spAll ? rows : rows.slice(0, 8);
  const mx = Math.max(1, ...rows.map(o => o.sum));
  const label = P.l;
  const body = rows.length ? shown.map(o => {
    const shops = Object.entries(o.shops).sort((a, b) => b[1] - a[1]);
    const topCat = Object.entries(o.cats).sort((a, b) => b[1] - a[1])[0];
    const col = topCat ? Budget.catColor(topCat[0]) : 'var(--muted)';
    const sub = [`${o.n} ${o.n === 1 ? 'kupovina' : o.n < 5 ? 'kupovine' : 'kupovina'}`, `prosek ${money0(o.sum / o.n)}`,
      shops.length > 1 ? `${shops.length} prodavnice` : (shops[0] && shops[0][0] !== o.name ? shops[0][0] : '')].filter(Boolean).join(', ');
    const pct = total ? Math.round(o.sum / total * 100) : 0;
    const dl = o.prev > 0 ? (() => { const p = Math.round((o.sum - o.prev) / o.prev * 100); return Math.abs(p) < 3 ? '' : `<span class="dl ${p > 0 ? 'up' : 'down'}">${p > 0 ? '▲' : '▼'} ${Math.abs(p)}%</span>`; })() : '';
    return `<div class="cat-row sel-row" data-q="${esc(o.q)}"><div class="cr-top"><span class="cr-name"><i style="background:${col}"></i>${esc(o.name)}</span><span class="cr-amt">${money0(o.sum)}</span></div>
      <div class="cr-bar"><span style="width:${o.sum / mx * 100}%;background:${col}"></span></div>
      <div class="cr-sub"><span>${esc(sub)}</span><span>${pct}% ${dl}</span></div></div>`;
  }).join('') : '<p class="muted small">Nema računa u ovom periodu.</p>';
  return `<div class="card">
    <h2>Po prodavcima</h2>
    <p class="muted small">${label}: ${rows.length} ${rows.length === 1 ? 'prodavac' : 'prodavaca'}. Prodavnice iste firme se sabiraju. Dodirni prodavca za njegove račune.</p>
    ${body}
    ${!An.spAll && rows.length > 8 ? `<button class="linkbtn" id="sel-more">Prikaži sve (${rows.length})</button>` : ''}
  </div>`;
}


// ------------------------------------------------------------------ kategorija razložena na stavke sa računa (izabrani mesec)
// Stavka ide u kategoriju koju joj je dodelila podela računa (po stavkama); inače u glavnu kategoriju računa.
function receiptLines(r) {
  let raw = [];
  if (r.m.items && r.m.items.length) raw = r.m.items;
  else if (r.hasJournal) { try { raw = parseItems(JSON.parse(A.dbGet(r.id)).journal); } catch (e) { raw = []; } }
  if (!raw.length) return null;
  const goods = raw.map((it, i) => ({ it, i })).filter(x => x.it.name !== 'Popust' && x.it.total > 0);
  const gsum = goods.reduce((a, x) => a + (+x.it.total || 0), 0), total = rowAmount(r);
  const k = gsum > 0 && total ? total / gsum : 0;
  const sp = r.m.split, main = r.m.cat || '';
  return goods.map(({ it, i }) => {
    let c = main;
    if (sp && sp.items && sp.items[i] != null) c = sp.items[i];
    if (c && !Budget.cat(c)) c = '';
    return { name: it.name, rsd: it.total * k, cat: c };
  });
}

function catBreakdown(cid, K, P) {
  loadRows();
  const inP = t => P ? t >= P.f && t < P.t : ymKey(t) === K;   // izabrani period (dan/nedelja/godina) ili mesec
  const byItem = new Map(), whole = [];
  let itemsSum = 0;
  for (const r of allRows) {
    if (r.m.nonFiscal || !inP(rowTime(r))) continue;
    const share = (catShares(r).find(([c]) => (c && Budget.cat(c) ? c : '') === cid) || [0, 0])[1];
    if (!share) continue;
    const lines = receiptLines(r);
    const sp = r.m.split;
    if (lines && (!sp || !sp.parts || !sp.parts.length || sp.items)) {
      // stavke ove kategorije; ostatak (npr. zaokruživanje) se zanemaruje
      for (const l of lines) {
        if (l.cat !== cid) continue;
        const key = itemKey(l.name); if (!key) continue;
        const o = byItem.get(key) || { key, name: l.name, rsd: 0, n: 0 };
        o.rsd += l.rsd; o.n++; byItem.set(key, o); itemsSum += l.rsd;
      }
    } else {
      // račun bez stavki ili podeljen po iznosu: ceo deo računa kao jedan red
      whole.push({ id: r.id, name: rowName(r), rsd: share, t: rowTime(r), why: lines ? 'deo računa (podela po iznosu)' : r.m.recurring ? 'ponavljajući trošak' : r.m.foreign ? 'strani račun bez stavki' : r.m.pending ? 'račun još nije preuzet' : 'račun bez stavki' });
    }
  }
  // povučeno iz ušteđevine u ovoj kategoriji
  const sv = Budget.savings().filter(s => s.amount < 0 && inP(new Date(s.date)) && ((s.cat && Budget.cat(s.cat) ? s.cat : '') === cid));
  const items = [...byItem.values()].sort((a, b) => b.rsd - a.rsd);
  const lim = An.cbAll ? 300 : 12, shown = items.slice(0, lim);
  const c = Budget.cat(cid), cb = c && !P ? Plans.cat(cid, K) : c && c.budget;
  const budBtn = c ? `<button class="mini cb-bud" data-cid="${cid}">${cb ? `Mesečni budžet ${money0(cb)} · promeni` : '+ Postavi mesečni budžet'}</button>` : '';
  if (!items.length && !whole.length && !sv.length) return budBtn ? `<div class="cat-break">${budBtn}</div>` : '';
  return `<div class="cat-break">${budBtn}
    ${items.length ? `<div class="cb-head"><span>Stavke sa računa</span><span>${items.length} ${items.length === 1 ? 'artikal' : 'artikala'} · ${money0(itemsSum)}</span></div>
      ${shown.map(o => `<div class="cb-it" data-key="${esc(o.key)}"><span>${esc(toLatin(o.name))}${o.n > 1 ? ` <small class="muted">${o.n}×</small>` : ''}</span><b>${money(o.rsd)}</b></div>`).join('')}
      ${items.length > shown.length ? `<button class="cb-more">+ još ${items.length - shown.length} (${money0(items.slice(lim).reduce((a, o) => a + o.rsd, 0))})</button>` : ''}` : ''}
    ${whole.length ? `<div class="cb-head"><span>Računi bez stavki</span><span>${whole.length} · ${money0(whole.reduce((a, w) => a + w.rsd, 0))}</span></div>
      ${whole.sort((a, b) => b.rsd - a.rsd).map(w => `<div class="cb-rc" data-id="${w.id}"><span>${esc(w.name)} <small class="muted">${w.t.getDate()}.${w.t.getMonth() + 1}. · ${w.why}</small></span><b>${money(w.rsd)}</b></div>`).join('')}` : ''}
    ${sv.length ? `<div class="cb-head"><span>Iz ušteđevine</span><span>${money0(sv.reduce((a, s) => a - rsdOf(s), 0))}</span></div>
      ${sv.map(s => `<div class="cb-sv"><span>🐷 ${esc(s.note || 'Uzeto iz ušteđevine')} <small class="muted">${new Date(s.date).getDate()}.${new Date(s.date).getMonth() + 1}.</small></span><b>${money(-rsdOf(s))}</b></div>`).join('')}` : ''}
    <p class="muted small">Dodirni artikal za istoriju cene, a račun da ga otvoriš.</p>
  </div>`;
}


// ------------------------------------------------------------------ predlog kategorije za artikal (podela računa po stavkama)
// 1) ono što je korisnik ranije dodelio tom artiklu (kv 'itemCats'), 2) pravila po nazivu, 3) hrana/piće → Namirnice.
const ITEM_CAT_RULES = [
  ['higijena', /(sampon|regenerator|balzam za kos|sapun|tus gel|gel za tus|pasta za zub|cetkic(a|e) za zub|zubni konac|vodica za usta|dezodor|antiperspir|parfem|krema za|losion|mleko za telo|brijac|pena za brij|zilet|ulosc|tampon|vlazne maramic|papirne maramic|maramice|toalet papir|wc papir|vata|stapic(i)? za usi|kozmet|sminka|maskara|lak za nokte|farba za kos|nivea|dove\b|colgate|signal\b|gillette|always\b|garnier|loreal|head ?& ?shoulders|palmolive|rexona|axe\b)/],
  ['kuca', /(deterdz|omeksiv|sredstvo za|cistac|\bcif\b|domestos|ariel|persil|lenor|fairy|finish\b|sunder|\bkrpa|kese za smec|vrece za smec|folij|papir za pecen|ubrus|salvet|sijalic|baterij|osvezivac|tablete za sud|so za masin|sjaj za|wc blok|metla|dzoger|kanta|tanjir|\bcase\b|escajg|lonac|tiganj|svec|sibic|upaljac|lepak|izolir|\bsraf|tipl|ekser|zavrtanj|boja za zid|cetka za|rukavice za|mamac|insekticid|osvezivac)/],
  ['zdravlje', /(\blek\b|tablet|kapsul|sirup|vitamin|magnezijum|kalcijum|cink\b|probiot|brufen|ibuprofen|paracetamol|aspirin|kafetin|panadol|febricet|flaster|zavoj|gaza|toplomer|kapi za|sprej za nos|suplement|omega 3|apotek|test za trudn|maska za lice)/],
  ['deca', /(pelen|pampers|huggies|\bbebi|decij|igrack|\blego\b|sveska|svesk|olovk|bojic|flomaster|gumica za bris|ranac|skolsk|papir a4|hamer|blok za crt|vodene boje|tempera|plastelin|sok za bebe|kasica)/],
  ['odeca', /(carap|majic|pantalon|jakna|patik|cipel|obuc|odec|gace|bokser|helanke|duks|\bkapa\b|salo?\b|kupac|pidzam|haljin|sukn|kosulj)/],
  ['tehnika', /(kabl|punjac|slusalic|\busb\b|hdmi|adapter|\bmis\b|tastatur|memorij|sd kartic|power ?bank|zvucnik|maska za telefon|zastitno staklo)/],
  ['gorivo', /(benzin|dizel|eurodizel|\bbmb\b|\btng\b|\blpg\b|gorivo|ad ?blue|motorno ulje|tecnost za (staklo|brisac)|antifriz|parking|putarin|autoput)/],
];
const ItemCats = (() => {
  let map = null;
  const load = () => { if (!map) { try { map = JSON.parse(A.kvGet('itemCats') || '{}'); } catch (e) { map = {}; } } return map; };
  function guess(name, mainCat) {
    const key = itemKey(name), n = foodNorm(name);
    const learned = load()[key]; if (learned !== undefined && (!learned || Budget.cat(learned))) return { cat: learned, why: 'ranije' };
    for (const [c, re] of ITEM_CAT_RULES) if (re.test(n) && Budget.cat(c)) return { cat: c, why: 'pravilo' };
    const g = Food.classify(name);
    if (g !== NONFOOD && g !== FOOD_OTHER[0] && Budget.cat('namirnice') && !['namirnice', 'restorani'].includes(mainCat)) return { cat: 'namirnice', why: 'hrana' };
    return null;
  }
  function learn(pairs) { load(); pairs.forEach(([name, cat]) => { const k = itemKey(name); if (k) map[k] = cat; }); A.kvSet('itemCats', JSON.stringify(map)); }
  return { guess, learn };
})();

// koliko artikala bi po predlogu išlo u drugu kategoriju (za oznaku na računu)
function splitSuggestion(rec, m) {
  if (m.split || m.nonFiscal) return null;
  const items = rec.journal ? parseItems(rec.journal) : (m.items || []);
  if (items.length < 2) return null;
  const main = m.cat && Budget.cat(m.cat) ? m.cat : '';
  const diff = items.filter(it => it.total > 0 && it.name !== 'Popust').map(it => ItemCats.guess(it.name, main)).filter(g => g && g.cat !== main);
  if (!diff.length) return null;
  const cats = [...new Set(diff.map(g => g.cat))];
  return { n: diff.length, cats };
}
