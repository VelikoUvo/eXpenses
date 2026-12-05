'use strict';
// ------------------------------------------------------------------ analitika po artiklu
// Isti artikal = isti naziv posle normalizacije (ćirilica/latinica, kvačice, jedinice na kraju naziva).
// Vrednosti su u RSD (strani računi preračunati, popusti raspoređeni srazmerno — isto kao u Ishrani).

const itemKey = name => foodNorm(name).replace(/\b(kom|kg|lit|kut|pak|buc|pce|ko|kd|om)\b/g, ' ').replace(/\s+/g, ' ').trim();
const IT = { sort: 'sum', q: '', more: false };

// sve kupovine po artiklu za dati skup računa
function itemStats(rows) {
  const map = new Map();
  for (const r of rows) {
    const its = Food.items(r); if (!its.length) continue;
    const t = rowTime(r), shop = r.m.noReceipt ? 'bez računa' : String(r.m.shop || r.m.company || '').replace(/^\d{5,8}-\s*/, '').replace(/ · .*/, '');
    for (const it of its) {
      if (it.g === NONFOOD && /kes|sacos|garanti|ambalaz|povratn|ecotax/.test(foodNorm(it.name))) continue;   // kese i kaucija nisu „artikli”
      const k = itemKey(it.name); if (!k) continue;
      const o = map.get(k) || { key: k, name: it.name, lastT: 0, rsd: 0, qty: 0, hasQty: true, recs: new Set(), shops: new Set(), buys: [], g: it.g };
      if (t > o.lastT) { o.lastT = t; o.name = it.name; o.cat = it.cat || ''; o.food = Food.isFoodLine(it); o.g = it.g; }
      o.rsd += it.rsd; if (it.qty) o.qty += it.qty; else o.hasQty = false;
      o.recs.add(r.id); o.shops.add(toLatin(shop));
      o.buys.push({ t, id: r.id, shop: toLatin(shop), qty: it.qty, unit: it.unit, rsd: it.rsd });
      map.set(k, o);
    }
  }
  for (const o of map.values()) {
    o.buys.sort((a, b) => a.t - b.t);
    o.unitName = itemUnit(o.name, o.buys);
    const units = o.buys.filter(b => b.unit);
    o.avg = units.length ? units.reduce((a, b) => a + b.unit, 0) / units.length : null;
    o.min = units.length ? Math.min(...units.map(b => b.unit)) : null;
    o.last = units.length ? units[units.length - 1].unit : null;
    o.first = units.length ? units[0].unit : null;
    o.change = units.length >= 2 && o.first > 0 ? (o.last - o.first) / o.first * 100 : null;
  }
  return [...map.values()];
}


const chg = c => c == null || Math.abs(c) < 0.5 ? '' : `<span class="dl ${c > 0 ? 'up' : 'down'}">${c > 0 ? '▲' : '▼'} ${Math.abs(c) < 10 ? c.toFixed(1).replace('.', ',').replace('-', '') : Math.round(Math.abs(c))}%</span>`;
// jedinica iz naziva: litri (gorivo, pića), kilogrami, inače komadi
function itemUnit(name, buys) {
  const n = foodNorm(name);
  if (/dizel|benzin|\bbmb\b|\btng\b|\blpg\b|gorivo|adblue|ad blue/.test(n) || /\/\s*(L|LIT)\b/i.test(name)) return 'l';   // toči se na litar
  if (/\bkg\b|\/\s*kg/i.test(name) || /\bkg\b/.test(n)) return 'kg';
  return buys.every(b => !b.qty || Number.isInteger(b.qty)) ? 'kom' : 'kg';
}
const catDot = o => o.cat ? Budget.catColor(o.cat) : (o.food ? foodGroup(o.g)[2] : '#9e9e9e');
const qtyTxt = q => (Math.round(q * 1000) / 1000).toLocaleString('sr-RS', { maximumFractionDigits: 3 });

function renderItems() {
  const K = An.month, mTotal = (monthData().by[K] || { total: 0 }).total;
  const P = anPeriod(), all = itemStats(rowsIn(P.f, P.t));
  const words = foodNorm(IT.q).split(' ').filter(Boolean);
  let list = words.length ? all.filter(o => words.every(w => o.key.includes(w) || foodNorm(o.name).includes(w))) : all;
  const sorters = { sum: (a, b) => b.rsd - a.rsd, n: (a, b) => b.buys.length - a.buys.length || b.rsd - a.rsd, up: (a, b) => (b.change == null ? -1e9 : b.change) - (a.change == null ? -1e9 : a.change) };
  list.sort(sorters[IT.sort] || sorters.sum);
  if (IT.sort === 'up') list = list.filter(o => o.change != null);
  const total = list.reduce((a, o) => a + o.rsd, 0), shown = IT.more ? list.slice(0, 400) : list.slice(0, 40);
  const max = Math.max(1, ...shown.map(o => o.rsd));

  $('#an-body').innerHTML = `
    ${anHeader(K, mTotal)}
    ${paceCard(K)}
    <button class="banner soft" id="it-list">🧺 Lista za kupovinu${(n => n ? ` · <b>${n}</b> za kupiti` : '')(ShopList.get().filter(x => !x.done).length)} ›</button>
    <div class="it-search"><input id="it-q" type="search" placeholder="🔎 Nađi artikal (npr. mleko, hleb, kafa)" value="${esc(IT.q)}" autocomplete="off"></div>
    <div class="kpis">
      <div class="kpi"><small>${words.length ? 'Pronađeno' : 'Artikala'}</small><b>${list.length}</b><span>&nbsp;</span></div>
      <div class="kpi"><small>Ukupno</small><b>${money0(total)}</b><span>${CUR()}</span></div>
      <div class="kpi"><small>Kupovina</small><b>${list.reduce((a, o) => a + o.buys.length, 0)}</b><span>stavki</span></div>
    </div>
    <div class="card">
      <div class="seg it-sort"><button data-srt="sum" class="${IT.sort === 'sum' ? 'on' : ''}">Najviše novca</button><button data-srt="n" class="${IT.sort === 'n' ? 'on' : ''}">Najčešće</button><button data-srt="up" class="${IT.sort === 'up' ? 'on' : ''}">Poskupljenja</button></div>
      ${shown.length ? shown.map(o => `<div class="cat-row it-row" data-key="${esc(o.key)}">
        <div class="cr-top"><span class="cr-name"><i style="background:${catDot(o)}"></i>${esc(toLatin(o.name))}</span><span class="cr-amt">${money0(o.rsd)}</span></div>
        <div class="cr-bar"><span style="width:${o.rsd / max * 100}%;background:${catDot(o)}"></span></div>
        <div class="cr-sub"><span>${o.buys.length}× ${o.hasQty && o.qty ? '· ' + qtyTxt(o.qty) + ' ' + o.unitName + ' ' : ''}· ${o.shops.size} ${o.shops.size === 1 ? 'prodavnica' : 'prodavnice'}</span><span>${o.avg ? 'prosek ' + money(o.avg) + ' ' : ''}${chg(o.change)}</span></div>
      </div>`).join('') : `<p class="muted small">${words.length ? `Nema artikla sa tim nazivom za ${esc(P.l)}.` : `Nema stavki sa računa za ${esc(P.l)}. Stavke postoje na računima preuzetim sa PURS-a i na stranim računima pročitanim sa slike.`}</p>`}
      ${list.length > shown.length ? `<button class="btn" id="it-more">Prikaži sve (${list.length})</button>` : ''}
    </div>
    <p class="muted small center">Cena je jedinična (po komadu, kg ili litru), u ${CUR()}. Poskupljenje = poslednja cena u odnosu na prvu u periodu.</p>`;

  bindAnHeader();
  bindPace(K);
  $('#an-body').querySelectorAll('[data-srt]').forEach(b => b.onclick = () => { IT.sort = b.dataset.srt; IT.more = false; renderAnalysis(); });
  $('#it-list').onclick = () => openShopList();
  const more = $('#it-more'); if (more) more.onclick = () => { IT.more = true; renderAnalysis(); };
  let tm = 0;
  $('#it-q').oninput = e => { IT.q = e.target.value; clearTimeout(tm); tm = setTimeout(() => { const pos = e.target.selectionStart; renderAnalysis(); const i = $('#it-q'); i.focus(); try { i.setSelectionRange(pos, pos); } catch (x) { } }, 300); };
  $('#an-body').querySelectorAll('.it-row').forEach(el => el.onclick = () => itemDetail(el.dataset.key));
}

// detalji jednog artikla: cela istorija (svi periodi)
function itemDetail(key) {
  loadRows();
  const o = itemStats(allRows.filter(r => !r.m.nonFiscal)).find(x => x.key === key); if (!o) return;
  const units = o.buys.filter(b => b.unit);
  // najjeftinija prodavnica (prosečna jedinična cena)
  const byShop = {}; units.forEach(b => { const s = byShop[b.shop] || (byShop[b.shop] = { sum: 0, n: 0, min: Infinity }); s.sum += b.unit; s.n++; s.min = Math.min(s.min, b.unit); });
  const shops = Object.entries(byShop).map(([s, v]) => ({ s, avg: v.sum / v.n, n: v.n, min: v.min })).sort((a, b) => a.avg - b.avg);
  // grafikon jedinične cene kroz vreme
  let chart = '';
  if (units.length >= 2) {
    const W = 320, H = 130, P = 26, t0 = units[0].t.getTime(), t1 = units[units.length - 1].t.getTime() || t0 + 1;
    // cene zaokružene na pare: inače šum u decimalama (494,99000000000007) izgleda kao pad cene
    const cu = b => Math.round(b.unit * 100) / 100;
    const lo = Math.min(...units.map(cu)), hi = Math.max(...units.map(cu)), span = hi - lo || hi * 0.1 || 1;
    const x = t => P + (t1 === t0 ? (W - 2 * P) / 2 : (t - t0) / (t1 - t0) * (W - 2 * P)), y = v => H - P + 6 - (v - lo + span * 0.1) / (span * 1.2) * (H - P - 6);
    const pts = units.map(b => `${x(b.t.getTime()).toFixed(1)},${y(cu(b)).toFixed(1)}`).join(' ');
    const fd = d => `${d.getDate()}.${d.getMonth() + 1}.${String(d.getFullYear()).slice(2)}`;
    chart = `<svg class="it-chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">
      <line x1="${P}" y1="${y(lo)}" x2="${W - P}" y2="${y(lo)}" class="gl"/><line x1="${P}" y1="${y(hi)}" x2="${W - P}" y2="${y(hi)}" class="gl"/>
      <text x="${W - P + 2}" y="${y(hi) + 3}" class="tl">${kfmt(hi)}</text><text x="${W - P + 2}" y="${y(lo) + 3}" class="tl">${kfmt(lo)}</text>
      <polyline points="${pts}" class="pl"/>${units.map(b => `<circle cx="${x(b.t.getTime()).toFixed(1)}" cy="${y(cu(b)).toFixed(1)}" r="3" class="pt"/>`).join('')}
      <text x="${P}" y="${H - 4}" class="tl">${fd(units[0].t)}</text><text x="${W - P}" y="${H - 4}" class="tl" text-anchor="end">${fd(units[units.length - 1].t)}</text>
    </svg>`;
  }
  const html = `<h3>${esc(toLatin(o.name))}</h3>
    <p class="muted small"><i class="cdot" style="background:${catDot(o)}"></i>${esc(o.cat ? Budget.catName(o.cat) : 'Bez kategorije')}${o.food && o.g !== FOOD_OTHER[0] ? ` · ${foodGroup(o.g)[3]} ${esc(foodGroup(o.g)[1])}` : ''} · ${o.buys.length}× kupljeno · ukupno <b>${money(o.rsd)}</b> RSD</p>
    ${units.length ? `<div class="kpis it-kpis">
      <div class="kpi"><small>Poslednja / ${o.unitName}</small><b>${money(o.last)}</b><span>${chg(o.change) || '&nbsp;'}</span></div>
      <div class="kpi"><small>Prosek</small><b>${money(o.avg)}</b><span>&nbsp;</span></div>
      <div class="kpi green"><small>Najniža</small><b>${money(o.min)}</b><span>&nbsp;</span></div></div>` : ''}
    ${chart ? `<div class="card it-card"><h2>Cena kroz vreme</h2>${chart}</div>` : ''}
    ${shops.length > 1 ? `<div class="card it-card"><h2>Po prodavnicama</h2>${shops.map((s, i) => `<div class="trip-ctry"><span>${i === 0 ? '🏷 ' : ''}${esc(s.s)} <small class="muted">${s.n}×</small></span><span><b>${money(s.avg)}</b>${i === 0 ? ' <small class="muted">najjeftinije</small>' : ` <small class="muted">+${Math.round((s.avg / shops[0].avg - 1) * 100)}%</small>`}</span></div>`).join('')}</div>` : ''}
    <div class="card it-card"><h2>Kupovine</h2>${o.buys.slice().reverse().map(b => `<div class="trip-rc" data-id="${b.id}"><span><b>${esc(b.shop || 'Račun')}</b><br><small class="muted">${fmtDate(b.t.toISOString())}${b.qty ? ` · ${qtyTxt(b.qty)} ${o.unitName} × ${money(b.unit)}` : ''}</small></span><span class="amt">${money(b.rsd)}</span></div>`).join('')}</div>
    <div class="sheet-btns"><span></span><button class="btn" id="itd-list">🧺 Na listu</button><button class="btn" id="itd-close">Zatvori</button></div>`;
  openSheet(html, e => {
    if (e.target.id === 'itd-close') { closeSheet(null); return; }
    if (e.target.id === 'itd-list') { ShopList.add(o.key, o.name); toast('Dodato na listu za kupovinu'); closeSheet(null); if (An.tab === 'artikli') renderAnalysis(); return; }
    const rc = e.target.closest('.trip-rc[data-id]'); if (rc) { closeSheet(null); openReceipt(+rc.dataset.id); }
  });
}

// ------------------------------------------------------------------ lista za kupovinu
// kv „shopList“ = [{ key, name, done }] (ulazi u bekap). Uz svaki artikal: najjeftinija prodavnica iz istorije.
// Predlozi: artikli koje kupuješ redovno (bar 3 puta), a prošlo je otprilike koliko obično prođe između dve kupovine.
const ShopList = {
  get() { try { return JSON.parse(A.kvGet('shopList') || '[]'); } catch (e) { return []; } },
  save(l) { A.kvSet('shopList', JSON.stringify(l)); },
  add(key, name) { const l = this.get(); if (!l.some(x => x.key === key && !x.done)) { l.unshift({ key, name, done: false }); this.save(l); } },
};
// naziv bez šifre artikla sa kraja („…/KOM/0241362“)
const slName = n => toLatin(String(n || '').replace(/\s*\/\s*(KOM|KG|L|LIT|KD|PCE)?\s*\/?\s*\d{4,}\s*$/i, '').replace(/\s*\/\s*(KOM|KG|LIT|KD)\s*$/i, '').trim());
function shopListInfo() {
  loadRows();
  const stats = itemStats(allRows.filter(r => !r.m.nonFiscal)), by = new Map(stats.map(o => [o.key, o]));
  const best = o => {
    if (!o) return null;
    const s = {}; o.buys.filter(b => b.unit).forEach(b => { const x = s[b.shop] || (s[b.shop] = { sum: 0, n: 0 }); x.sum += b.unit; x.n++; });
    const l = Object.entries(s).map(([shop, v]) => ({ shop, avg: v.sum / v.n })).sort((a, b) => a.avg - b.avg);
    return l.length ? { ...l[0], n: l.length } : null;
  };
  const now = Date.now(), list = ShopList.get(), onList = new Set(list.filter(x => !x.done).map(x => x.key));
  const due = stats.filter(o => o.food && o.buys.length >= 3 && !onList.has(o.key)).map(o => {
    const days = [...new Set(o.buys.map(b => Math.floor(b.t / 864e5)))].sort((a, b) => a - b);
    if (days.length < 3) return null;
    const every = (days[days.length - 1] - days[0]) / (days.length - 1), since = Math.floor(now / 864e5) - days[days.length - 1];
    return every >= 2 && since >= every * 0.9 && since <= every * 4 ? { o, every: Math.round(every), since } : null;
  }).filter(Boolean).sort((a, b) => b.since / b.every - a.since / a.every).slice(0, 12);
  return { by, best, list, due };
}
function openShopList() {
  const draw = () => {
    const { by, best, list, due } = shopListInfo();
    const row = (x, i) => { const o = by.get(x.key), b = best(o);
      return `<div class="sl-row${x.done ? ' done' : ''}" data-i="${i}"><span class="sl-box">${x.done ? '✓' : ''}</span><span class="sl-name">${esc(slName(o ? o.name : x.name))}${b ? `<small>${b.n > 1 ? '🏷 najjeftinije: ' : ''}${esc(b.shop)} · ${money(b.avg)}</small>` : ''}</span><button class="sl-del" data-del="${i}" aria-label="Ukloni">✕</button></div>`; };
    return `<h3>🧺 Lista za kupovinu</h3>
      <div class="newcat"><input id="sl-new" placeholder="Dodaj artikal…" maxlength="60" autocomplete="off"><button class="btn primary" id="sl-add">Dodaj</button></div>
      <div id="sl-hits"></div>
      ${list.length ? list.map(row).join('') : '<p class="muted small">Lista je prazna. Dodaj artikal ili izaberi iz predloga ispod.</p>'}
      ${due.length ? `<div class="cb-head"><span>Vreme je da kupiš?</span><span>obično kupuješ</span></div>${due.map(d => `<button class="sl-sug" data-key="${esc(d.o.key)}"><span>+ ${esc(slName(d.o.name))}</span><small>svakih ~${danaTxt(d.every)}, poslednji put pre ${danaTxt(d.since)}</small></button>`).join('')}` : ''}
      <div class="sheet-btns">${list.some(x => x.done) ? '<button class="btn" id="sl-clear">Ukloni kupljeno</button>' : '<span></span>'}<span></span><button class="btn primary" id="sl-close">Zatvori</button></div>`;
  };
  const redraw = () => { $('#sheet-body').innerHTML = draw(); bindInput(); };
  const addTyped = name => {
    name = name.trim(); if (!name) return;
    const k = itemKey(name), { by } = shopListInfo();
    const hit = by.get(k) || [...by.values()].find(o => o.key.includes(k));
    ShopList.add(hit ? hit.key : k || name, hit ? hit.name : name); redraw();
  };
  function bindInput() {
    const inp = $('#sl-new'); if (!inp) return;
    inp.onkeydown = e => { if (e.key === 'Enter') addTyped(inp.value); };
    inp.oninput = () => {   // predlozi iz istorije dok kucaš
      const w = foodNorm(inp.value).split(' ').filter(Boolean), box = $('#sl-hits');
      if (!w.length) { box.innerHTML = ''; return; }
      const { by } = shopListInfo();
      box.innerHTML = [...by.values()].filter(o => w.every(x => o.key.includes(x))).sort((a, b) => b.buys.length - a.buys.length).slice(0, 5)
        .map(o => `<button class="sl-sug" data-key="${esc(o.key)}"><span>+ ${esc(slName(o.name))}</span><small>${o.buys.length}×</small></button>`).join('');
    };
  }
  openSheet(draw(), e => {
    const t = e.target, l = ShopList.get();
    if (t.closest('#sl-close')) return closeSheet(null);
    if (t.closest('#sl-add')) return addTyped($('#sl-new').value);
    if (t.closest('#sl-clear')) { ShopList.save(l.filter(x => !x.done)); return redraw(); }
    const del = t.closest('[data-del]'); if (del) { l.splice(+del.dataset.del, 1); ShopList.save(l); return redraw(); }
    const sug = t.closest('.sl-sug'); if (sug) { const o = shopListInfo().by.get(sug.dataset.key); ShopList.add(sug.dataset.key, o ? o.name : sug.dataset.key); return redraw(); }
    const rw = t.closest('.sl-row'); if (rw) { l[+rw.dataset.i].done = !l[+rw.dataset.i].done; ShopList.save(l); return redraw(); }
  });
  bindInput();
}
