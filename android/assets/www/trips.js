'use strict';
// ------------------------------------------------------------------ putovanja
// kv 'trips' = [{ id, name, from:'YYYY-MM-DD', to:'YYYY-MM-DD', budget (RSD, opciono), foreignOnly }]
// Račun pripada putovanju:  m.trip = id (ručno)  ·  m.tripOff = true (ručno isključen)  ·  inače po datumu (automatski)
// Uzeto iz ušteđevine može ručno da se veže za putovanje (s.trip).

const Trips = (() => {
  let cache = null;
  const list = () => {
    if (!cache) { try { cache = JSON.parse(A.kvGet('trips') || '[]'); } catch (e) { cache = []; } }
    return cache;
  };
  const save = () => A.kvSet('trips', JSON.stringify(cache));
  const get = id => list().find(t => t.id === id) || null;
  const sorted = () => list().slice().sort((a, b) => (b.from || '').localeCompare(a.from || ''));
  const dayOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  function auto(r) {
    const day = dayOf(rowTime(r));
    return sorted().find(t => t.from && t.to && day >= t.from && day <= t.to && (!t.foreignOnly || r.m.foreign)) || null;
  }
  function of(r) {
    if (!r || !r.m || r.m.nonFiscal) return null;
    if (r.m.trip) return get(r.m.trip) || auto(r);
    if (r.m.tripOff) return null;
    return auto(r);
  }
  const isAuto = r => !r.m.trip && !r.m.tripOff && !!auto(r);
  function upsert(t) {
    list();
    if (!t.id) { t.id = 't' + Date.now().toString(36); cache.push(t); }
    else { const i = cache.findIndex(x => x.id === t.id); if (i >= 0) cache[i] = t; else cache.push(t); }
    save(); return t;
  }
  function remove(id) {
    list(); cache = cache.filter(t => t.id !== id); save();
    loadRows();
    for (const r of allRows) if (r.m.trip === id) { r.m.trip = ''; A.dbSave(r.url, '', JSON.stringify(r.m)); }
    let ch = false; for (const s of Budget.savings()) if (s.trip === id) { s.trip = ''; ch = true; }
    if (ch) Budget.savings().length && Budget.saveSaving(Budget.savings()[0]);
  }
  // računi i podizanja iz ušteđevine jednog putovanja
  function items(t) {
    loadRows();
    const rows = allRows.filter(r => { const x = of(r); return x && x.id === t.id; });
    const sv = Budget.savings().filter(s => s.amount < 0 && s.trip === t.id);
    return { rows, sv };
  }
  function total(t) {
    const { rows, sv } = items(t);
    return rows.reduce((a, r) => a + rowAmount(r), 0) + sv.reduce((a, s) => a - rsdOf(s), 0);
  }
  return { list, sorted, get, of, isAuto, upsert, remove, items, total, dayOf };
})();

const tripDates = t => {
  const f = s => { const [y, m, d] = s.split('-'); return `${+d}.${+m}.${y === String(new Date().getFullYear()) ? '' : y}`; };
  return t.from && t.to ? (t.from === t.to ? f(t.from) : `${f(t.from)} – ${f(t.to)}`) : '';
};
const tripDays = t => t.from && t.to ? Math.round((new Date(t.to) - new Date(t.from)) / 864e5) + 1 : 0;

// izmena / novo putovanje
async function editTrip(t) {
  const today = Trips.dayOf(new Date());
  t = Object.assign({ name: '', from: today, to: today, budget: null, foreignOnly: false }, t || {});
  const html = `<h3>${t.id ? 'Izmeni putovanje' : 'Novo putovanje'}</h3>
    <label class="fld">Naziv<input id="tp-name" maxlength="50" value="${esc(t.name)}" placeholder="npr. Temišvar, novembar"></label>
    <div class="fld-row">
      <label class="fld">Od<input id="tp-from" type="date" value="${t.from}"></label>
      <label class="fld">Do<input id="tp-to" type="date" value="${t.to}"></label>
    </div>
    <label class="fld">Budžet u ${CUR()} (nije obavezno)<input id="tp-budget" inputmode="decimal" value="${t.budget ? String(t.budget).replace('.', ',') : ''}" placeholder="npr. 60.000"></label>
    <label class="chk"><input type="checkbox" id="tp-foreign"${t.foreignOnly ? ' checked' : ''}> Sam dodaj samo račune iz inostranstva</label>
    <p class="hint">Računi u ovom periodu se sami dodaju putovanju. Na svakom računu možeš ručno da ga dodaš ili skloniš.</p>
    <div class="sheet-btns">${t.id ? '<button class="btn danger" id="tp-del">Obriši</button>' : '<span></span>'}
      <button class="btn" id="tp-cancel">Otkaži</button><button class="btn primary" id="tp-ok">Sačuvaj</button></div>`;
  const res = await openSheet(html, e => {
    const id = e.target.closest('button') && e.target.closest('button').id;
    if (id === 'tp-cancel') closeSheet(null);
    else if (id === 'tp-del') closeSheet('delete');
    else if (id === 'tp-ok') {
      const name = $('#tp-name').value.trim(); if (!name) { toast('Upiši naziv putovanja'); return; }
      let from = $('#tp-from').value, to = $('#tp-to').value;
      if (!from || !to) { toast('Upiši datume'); return; }
      if (to < from) [from, to] = [to, from];
      const b = parseMoney($('#tp-budget').value);
      closeSheet(Object.assign({}, t, { name, from, to, budget: b > 0 ? b : null, foreignOnly: $('#tp-foreign').checked }));
    }
  });
  if (res === 'delete') {
    if (await dialog({ title: `Obriši putovanje „${t.name}”?`, text: 'Računi ostaju, samo se više ne vode pod ovim putovanjem.', ok: 'Obriši', danger: true })) {
      Trips.remove(t.id); toast('Putovanje je obrisano'); return 'deleted';
    }
    return null;
  }
  if (res) { const s = Trips.upsert(res); toast('Putovanje je sačuvano'); return s; }
  return null;
}

// izbor putovanja za račun
function pickTrip(currentId) {
  const ts = Trips.sorted();
  const html = `<h3>Putovanje</h3>
    <div class="opts">${ts.map(t => `<button class="opt${t.id === currentId ? ' sel' : ''}" data-trip="${t.id}">✈ ${esc(t.name)} <small class="muted">&nbsp;${tripDates(t)}</small></button>`).join('')}
      <button class="opt${!currentId ? ' sel' : ''}" data-trip="">Nije sa putovanja</button></div>
    <div class="sheet-btns"><span></span><button class="btn" id="pt-cancel">Otkaži</button><button class="btn primary" id="pt-new">+ Novo putovanje</button></div>`;
  return openSheet(html, e => {
    const b = e.target.closest('[data-trip]');
    if (b) { closeSheet(b.dataset.trip); return; }
    const id = e.target.closest('button') && e.target.closest('button').id;
    if (id === 'pt-cancel') closeSheet(undefined);
    else if (id === 'pt-new') closeSheet('__new');
  });
}

async function setReceiptTrip(id) {
  const r = JSON.parse(A.dbGet(id)); let m = {}; try { m = JSON.parse(r.meta); } catch (e) { }
  const cur = Trips.of({ m, created: r.created });
  let v = await pickTrip(cur && cur.id);
  if (v === undefined || v === null) return;
  if (v === '__new') {
    const d = new Date(m.time || r.created), day = Trips.dayOf(d);
    const t = await editTrip({ from: day, to: day, name: m.foreign && m.country ? m.country : '' });
    if (!t || t === 'deleted') return;
    v = t.id;
  }
  if (v) { m.trip = v; m.tripOff = false; } else { m.trip = ''; m.tripOff = true; }
  A.dbSave(r.url, '', JSON.stringify(m));
}

// komentar na računu
async function editReceiptNote(id) {
  const r = JSON.parse(A.dbGet(id)); let m = {}; try { m = JSON.parse(r.meta); } catch (e) { }
  const html = `<h3>Komentar</h3>
    <label class="fld"><textarea id="rn-text" rows="4" maxlength="1000" placeholder="npr. poklon, garancija 2 godine, deli se sa…">${esc(m.note || '')}</textarea></label>
    <div class="sheet-btns">${m.note ? '<button class="btn danger" id="rn-del">Obriši</button>' : '<span></span>'}
      <button class="btn" id="rn-cancel">Otkaži</button><button class="btn primary" id="rn-ok">Sačuvaj</button></div>`;
  setTimeout(() => { const t = $('#rn-text'); if (t) t.focus(); }, 80);
  const res = await openSheet(html, e => {
    const id = e.target.closest('button') && e.target.closest('button').id;
    if (id === 'rn-cancel') closeSheet(null);
    else if (id === 'rn-del') closeSheet('');
    else if (id === 'rn-ok') closeSheet($('#rn-text').value.trim());
  });
  if (res === null || res === undefined) return;
  m.note = res;
  A.dbSave(r.url, '', JSON.stringify(m));
}

// ------------------------------------------------------------------ analiza: kartica sa listom putovanja
function tripsCard() {
  const ts = Trips.sorted();
  const today = Trips.dayOf(new Date());
  const rows = ts.map(t => {
    const sum = Trips.total(t), n = Trips.items(t).rows.length + Trips.items(t).sv.length;
    const now = t.from <= today && today <= t.to;
    const pct = t.budget ? Math.min(100, sum / t.budget * 100) : 0;
    return `<div class="cat-row trip-row" data-trip="${t.id}">
      <div class="cr-top"><span class="cr-name">✈ ${esc(t.name)}${now ? ' <span class="tag-now">u toku</span>' : ''}</span><span class="cr-amt">${money0(sum)}</span></div>
      ${t.budget ? `<div class="cr-bar"><span style="width:${pct}%;background:${sum > t.budget ? '#e5484d' : 'var(--brand)'}"></span></div>` : ''}
      <div class="cr-sub"><span>${tripDates(t)} · ${tripDays(t)} ${tripDays(t) === 1 ? 'dan' : 'dana'} · ${n} ${n === 1 ? 'stavka' : 'stavki'}</span><span>${t.budget ? `budžet ${money0(t.budget)}` : ''}</span></div>
    </div>`;
  }).join('');
  return `<div class="card" id="trips-card">
    <div class="card-head"><h2>Putovanja</h2><button class="mini" id="trip-add">+ Novo</button></div>
    ${rows || '<p class="muted small">Dodaj putovanje (naziv i datumi) i svi računi iz tog perioda će se sami sabrati, po kategorijama, zemljama i danima.</p>'}
  </div>`;
}
function bindTripsCard(rerender) {
  const add = $('#trip-add'); if (add) add.onclick = async () => { const t = await editTrip(); if (t && t.id) { An.trip = t.id; } rerender(); };
  document.querySelectorAll('#trips-card .trip-row').forEach(el => el.onclick = () => { An.trip = el.dataset.trip; rerender(); $('#an-body').scrollTop = 0; });
}

// ------------------------------------------------------------------ analiza jednog putovanja
function renderTrip() {
  const t = Trips.get(An.trip);
  if (!t) { An.trip = null; return renderAnalysis(); }
  const { rows, sv } = Trips.items(t);
  const svRsd = sv.reduce((a, s) => a - rsdOf(s), 0);
  const total = rows.reduce((a, r) => a + rowAmount(r), 0) + svRsd;
  const days = tripDays(t), perDay = days ? total / days : 0;

  // po kategorijama
  const cats = {};
  for (const r of rows) for (const [c0, a] of catShares(r)) { const c = c0 && Budget.cat(c0) ? c0 : ''; cats[c] = (cats[c] || 0) + a; }
  for (const s of sv) { const c = s.cat && Budget.cat(s.cat) ? s.cat : ''; cats[c] = (cats[c] || 0) - rsdOf(s); }
  const catList = Object.entries(cats).filter(([, v]) => v).sort((a, b) => b[1] - a[1]);
  const cmax = Math.max(1, ...catList.map(x => x[1]));
  const catHtml = catList.map(([id, v]) => `<div class="cat-row static">
      <div class="cr-top"><span class="cr-name"><i style="background:${Budget.catColor(id)}"></i>${esc(id ? Budget.catName(id) : 'Bez kategorije')}</span><span class="cr-amt">${money0(v)}</span></div>
      <div class="cr-bar"><span style="width:${v / cmax * 100}%;background:${Budget.catColor(id)}"></span></div>
      <div class="cr-sub"><span>${total > 0 ? Math.round(v / total * 100) + '%' : ''}</span><span></span></div></div>`).join('');

  // po zemljama (sa originalnom valutom)
  const ctry = {};
  for (const r of rows) {
    const k = r.m.foreign ? (r.m.country || 'Inostranstvo') : 'Srbija', cc = r.m.foreign ? r.m.cc : 'RS';
    const o = ctry[k] || (ctry[k] = { rsd: 0, cur: {}, n: 0, flag: (COUNTRIES[cc] || {}).flag || '🌍' });
    o.rsd += rowAmount(r); o.n++;
    const cu = r.m.foreign ? r.m.currency : 'RSD', ov = r.m.foreign ? (r.m.origTotal || 0) : rowAmount(r);
    o.cur[cu] = (o.cur[cu] || 0) + ov;
  }
  if (svRsd) { const o = ctry['Iz ušteđevine'] = { rsd: svRsd, cur: {}, n: sv.length, flag: '🐷' }; for (const s of sv) o.cur[s.currency || 'RSD'] = (o.cur[s.currency || 'RSD'] || 0) - s.amount; }
  const ctryHtml = Object.entries(ctry).sort((a, b) => b[1].rsd - a[1].rsd).map(([k, o]) => `<div class="trip-ctry">
      <span>${o.flag} ${esc(k)} <small class="muted">${o.n}×</small></span>
      <span><b>${money0(o.rsd)}</b> ${CUR()}${Object.keys(o.cur).some(c => c !== CUR()) ? `<br><small class="muted">${Object.entries(o.cur).map(([c, v]) => `${money(v)} ${c}`).join(' · ')}</small>` : ''}</span></div>`).join('');

  // po danima
  const byDay = {};
  for (const r of rows) { const d = Trips.dayOf(rowTime(r)); byDay[d] = (byDay[d] || 0) + rowAmount(r); }
  for (const s of sv) { const d = Trips.dayOf(new Date(s.date)); byDay[d] = (byDay[d] || 0) - rsdOf(s); }
  const dayKeys = [];
  if (days && days <= 62) { for (let i = 0; i < days; i++) { const d = new Date(t.from + 'T12:00'); d.setDate(d.getDate() + i); dayKeys.push(Trips.dayOf(d)); } }
  Object.keys(byDay).forEach(k => { if (!dayKeys.includes(k)) dayKeys.push(k); });
  dayKeys.sort();
  const dmax = Math.max(1, ...dayKeys.map(k => byDay[k] || 0));
  const dayHtml = dayKeys.length ? `<div class="trip-days">${dayKeys.map(k => { const [, m, d] = k.split('-'); const v = byDay[k] || 0;
      return `<div class="td"><b>${v ? kfmt(v) : ''}</b><i style="height:${Math.max(v ? 4 : 1, v / dmax * 100)}%"></i><span>${+d}.${+m}.</span></div>`; }).join('')}</div>` : '';

  // spisak
  const list = rows.slice().sort((a, b) => rowTime(a) - rowTime(b)).map(r => `<div class="trip-rc" data-id="${r.id}">
      <span><b>${esc(rowName(r))}</b><br><small class="muted">${fmtDate(rowTime(r).toISOString())}${Trips.isAuto(r) ? '' : ' · ručno'}${r.m.note ? ' · 💬 ' + esc(r.m.note.slice(0, 40)) : ''}</small></span>
      <span class="amt">${money(rowAmount(r))}${r.m.foreign ? `<br><small class="muted">${money(r.m.origTotal)} ${esc(r.m.currency)}</small>` : ''}</span></div>`).join('')
    + sv.map(s => `<div class="trip-rc sv" data-sid="${s.id}"><span><b>🐷 Iz ušteđevine</b><br><small class="muted">${fmtDate(s.date, false)}${s.note ? ' · ' + esc(s.note.slice(0, 40)) : ''}</small></span><span class="amt">${money(-rsdOf(s))}</span></div>`).join('');

  const over = t.budget && total > t.budget;
  $('#an-body').innerHTML = `
    <div class="mnav"><button class="icon-btn" id="tp-back">‹</button><b>✈ ${esc(t.name)}</b><button class="icon-btn" id="tp-edit" title="Izmeni">✎</button></div>
    <p class="muted center small">${tripDates(t)} · ${days} ${days === 1 ? 'dan' : 'dana'}${t.foreignOnly ? ' · samo računi iz inostranstva' : ''}</p>
    <div class="kpis">
      <div class="kpi"><small>Ukupno</small><b>${money0(total)}</b><span>${CUR()}</span></div>
      <div class="kpi"><small>Po danu</small><b>${money0(perDay)}</b><span>prosek</span></div>
      <div class="kpi${over ? ' red' : t.budget ? ' green' : ''}"><small>${t.budget ? (over ? 'Preko budžeta' : 'Ostalo od budžeta') : 'Računa'}</small><b>${t.budget ? money0(Math.abs(t.budget - total)) : rows.length}</b><span>${t.budget ? 'od ' + money0(t.budget) : '&nbsp;'}</span></div>
    </div>
    ${t.budget ? `<div class="trip-budget"><span style="width:${Math.min(100, total / t.budget * 100)}%;${over ? 'background:#e5484d' : ''}"></span></div>` : ''}
    ${dayHtml ? `<div class="card"><h2>Po danima</h2>${dayHtml}</div>` : ''}
    <div class="card"><h2>Po kategorijama</h2>${catHtml || '<p class="muted small">Nema računa u ovom putovanju.</p>'}</div>
    ${foodTripCard(rows)}
    ${ctryHtml ? `<div class="card"><h2>Po zemljama i valutama</h2>${ctryHtml}</div>` : ''}
    <div class="card"><h2>Računi (${rows.length + sv.length})</h2>${list || '<p class="muted small">Računi iz ovog perioda će se pojaviti ovde sami. Račun van perioda dodaješ sa stranice računa → „✈ Putovanje”.</p>'}</div>`;
  $('#tp-back').onclick = () => { An.trip = null; renderAnalysis(); };
  $('#tp-edit').onclick = async () => { const r = await editTrip(t); if (r === 'deleted') An.trip = null; renderAnalysis(); };
  $('#an-body').querySelectorAll('.trip-rc[data-id]').forEach(el => el.onclick = () => openReceipt(+el.dataset.id));
  $('#an-body').querySelectorAll('.trip-rc[data-sid]').forEach(el => el.onclick = () => editSaving(Budget.savings().find(s => s.id === el.dataset.sid)));
}
