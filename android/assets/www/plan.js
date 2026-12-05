'use strict';
// ------------------------------------------------------------------ plan meseca: predlog budžeta i prognoza tempom
// Podrazumevano: plan (kv „monthBudget“) + budžeti kategorija (u kategorijama); po mesecima: Plans (kv „plans“).
// Prognoza za tekući mesec, po kategoriji:
//   potrošeno do sada + tempo poslednjih 14 dana × preostali dani + ponavljajući troškovi koji tek dolaze.
// U tempo ne ulaze ponavljajući troškovi (već su posebno) ni računi sa putovanja (iskrivili bi ostatak meseca).

const Plan = (() => {
  const WIN = 14;   // dana za tempo
  const day0 = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const recRsd = r => curToBase(r.amount, r.currency || 'RSD');   // u osnovnoj valuti
  const catOf = c => c && Budget.cat(c) ? c : '';

  // ponavljajući troškovi po kategoriji: ceo mesec i deo koji u ovom mesecu tek dolazi
  function fixed() {
    const now = new Date(), m = Recurring.ym(now), all = {}, rest = {};
    for (const r of Recurring.list()) {
      if (!r.active || !(r.amount > 0)) continue;
      const c = catOf(r.cat), v = recRsd(r) || 0;
      all[c] = (all[c] || 0) + v;
      const day = Math.min(28, Math.max(1, r.day || 1));
      if (day > now.getDate() && (!r.from || r.from <= m) && !(r.skip || []).includes(m)) rest[c] = (rest[c] || 0) + v;
    }
    return { all, rest };
  }
  const isVar = r => !r.m.nonFiscal && !r.m.recurring && !Trips.of(r);

  // prognoza za tekući mesec: { [cat]: { spent, pace (dnevno), fc, rest } } i '*' za ukupno
  function forecast() {
    loadRows();
    const now = new Date(), today = day0(now), K = ymKey(now);
    const dim = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate(), left = dim - now.getDate();
    const cur = (monthData().by[K] || { cats: {}, total: 0 });
    // prozor za tempo: poslednjih 14 dana (uključujući danas), ali ne pre prvog računa
    const times = allRows.filter(r => !r.m.nonFiscal).map(rowTime);
    const first = times.length ? day0(new Date(Math.min(...times))) : today;
    const from = new Date(Math.max(+first, +new Date(today.getFullYear(), today.getMonth(), today.getDate() - WIN + 1)));
    const days = Math.max(1, Math.round((today - from) / 864e5) + 1);
    const win = {};
    for (const r of allRows) {
      if (!isVar(r)) continue;
      const t = rowTime(r); if (t < from || t > now) continue;
      for (const [c, v] of catShares(r)) win[catOf(c)] = (win[catOf(c)] || 0) + v;
    }
    const { rest } = fixed(), out = {}, ids = new Set([...Object.keys(cur.cats), ...Object.keys(win), ...Object.keys(rest)]);
    let tot = { spent: 0, pace: 0, fc: 0, rest: 0 };
    for (const c of ids) {
      const spent = cur.cats[c] || 0, pace = (win[c] || 0) / days, rs = rest[c] || 0;
      const o = out[c] = { spent, pace, rest: rs, fc: spent + pace * left + rs };
      tot.spent += spent; tot.pace += pace; tot.rest += rs; tot.fc += o.fc;
    }
    out['*'] = tot;
    out._ = { day: now.getDate(), dim, left, days };
    return out;
  }
  // kada će se budžet potrošiti ovim tempom (dan u mesecu) i koliko najviše dnevno da bi se stiglo
  function outlook(f, budget, meta) {
    if (!f || !(budget > 0)) return null;
    const free = budget - f.spent - f.rest;
    const perDay = meta.left > 0 ? free / meta.left : free;
    const runOut = f.pace > 0 && free > 0 ? meta.day + Math.ceil(free / f.pace) : null;   // već potrošen plan: nema „oko“
    return { over: f.fc > budget, ratio: f.fc / budget, perDay, runOut: runOut && runOut <= meta.dim ? runOut : null };
  }

  // predlog budžeta po kategorijama za ukupan iznos P
  function suggest(P) {
    const { all: fx } = fixed();
    const K = ymKey(new Date()), by = {};
    // završeni meseci sa podacima (do 6), bez ponavljajućih i putovanja
    loadRows();
    for (const r of allRows) {
      if (!isVar(r)) continue;
      const k = ymKey(rowTime(r)); if (k >= K || k < K - 6) continue;
      const o = by[k] || (by[k] = {});
      for (const [c, v] of catShares(r)) o[catOf(c)] = (o[catOf(c)] || 0) + v;
    }
    let months = Object.keys(by).map(Number), basis;
    const typical = {};
    if (months.length) {
      basis = months.length;
      const ids = new Set(months.flatMap(k => Object.keys(by[k])));
      for (const c of ids) {
        const v = months.map(k => by[k][c] || 0).sort((a, b) => a - b), n = v.length;
        typical[c] = n % 2 ? v[(n - 1) / 2] : (v[n / 2 - 1] + v[n / 2]) / 2;   // medijan
      }
    } else {
      // nema završenog meseca: tekući mesec preračunat na ceo mesec (grubo)
      basis = 0;
      const now = new Date(), dim = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate(), f = dim / Math.max(1, now.getDate());
      for (const r of allRows) {
        if (!isVar(r) || ymKey(rowTime(r)) !== K) continue;
        for (const [c, v] of catShares(r)) typical[catOf(c)] = (typical[catOf(c)] || 0) + v * f;
      }
    }
    const reserve = Math.round(P * 0.05);
    const fixedSum = Object.values(fx).reduce((a, b) => a + b, 0);
    const pool = Math.max(0, P - reserve - fixedSum);
    const ids = Budget.cats().map(c => c.id);
    const tSum = ids.reduce((a, c) => a + (typical[c] || 0), 0);
    const r500 = v => Math.round(v / 500) * 500;
    const rows = ids.map(c => {
      const fix = fx[c] || 0, var_ = tSum > 0 ? pool * (typical[c] || 0) / tSum : 0;
      return { id: c, fix, typ: typical[c] || 0, v: fix + var_ > 0 ? Math.max(r500(fix + var_), Math.ceil(fix / 500) * 500) : 0 };
    });
    return { rows, reserve, fixedSum, short: P - reserve < fixedSum, basis, uncat: typical[''] || 0 };
  }
  return { forecast, outlook, suggest, fixed };
})();

// „ovim tempom ~X do kraja meseca“; prvih dana meseca samo tiho, bez upozorenja
function fcLine(f, budget, meta, cls) {
  if (!f || !meta || meta.left <= 0 || meta.day < 3 || !(f.pace > 0 || f.rest > 0)) return '';
  const o = Plan.outlook(f, budget, meta);
  const warn = o && o.over && o.ratio > 1.1 && meta.day >= 7 && f.spent < budget;   // već prekoračeno piše iznad
  return `<div class="${cls || 'bud-fc'}${warn ? ' over' : ''}">ovim tempom ~<b>${money0(f.fc)}</b> do kraja meseca${warn && o.runOut ? ` · plan se troši oko ${o.runOut}.` : ''}${warn && o.perDay > 0 ? ` · da stigneš: do ${money0(o.perDay)} dnevno` : ''}</div>`;
}

// Plan meseca (ukupno) = zbir budžeta svih kategorija, dok ga korisnik ne promeni ručno (kv „planManual“ = 1).
// Stari bekapi bez oznake: ručni ako se postojeći plan razlikuje od zbira.
const PlanAuto = {
  on() {
    const v = A.kvGet('planManual'); if (v === '1') return false; if (v === '0') return true;
    const b = +(A.kvGet('monthBudget') || 0), auto = !(b > 0) || Math.abs(b - catBudSum()) < 1;
    this.set(auto);   // odluka se pamti odmah – inače bi sledeća promena budžeta kategorije izgledala kao ručni plan
    return auto;
  },
  set(auto) { A.kvSet('planManual', auto ? '0' : '1'); },
  sync() { if (!this.on()) return; const s = catBudSum(), v = s > 0 ? String(Math.round(s)) : ''; if ((A.kvGet('monthBudget') || '') !== v) A.kvSet('monthBudget', v); },
};

// Mesečni planovi (kv „plans“, ulazi u bekap): { 'YYYY-MM': { total, cats: {id: iznos}, auto } }.
// Podrazumevana raspodela = budžeti kategorija iz Podešavanja (+ plan = njihov zbir ili ručni iznos).
// Tekući mesec se upisuje kao snimak podrazumevane raspodele (auto) i prati je dok ga ne promeniš
// u „Planu meseca“; kad mesec prođe, njegov plan ostaje zapamćen i ne menja se sa podešavanjima.
// Mesec bez upisa (pre ove verzije) koristi podrazumevanu raspodelu.
const Plans = {
  all() { try { const o = JSON.parse(A.kvGet('plans') || '{}'); return o && typeof o === 'object' ? o : {}; } catch (e) { return {}; } },
  save(o) { A.kvSet('plans', JSON.stringify(o)); },
  key(K) { const d = ymDate(K); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); },
  def() {
    PlanAuto.sync();
    const cats = {}; Budget.cats().forEach(c => { if (c.budget > 0) cats[c.id] = c.budget; });
    return { total: +(A.kvGet('monthBudget') || 0), cats };
  },
  // plan meseca K (ymKey): { total, cats, auto, own (upisan za taj mesec) }
  of(K) {
    if (K == null) K = ymKey(new Date());
    if (K === ymKey(new Date())) this.touch();
    const p = this.all()[this.key(K)];
    return p ? { total: +p.total || 0, cats: p.cats || {}, auto: !!p.auto, own: true } : Object.assign(this.def(), { auto: true, own: false });
  },
  // tekući mesec: snimak podrazumevane raspodele dok ga korisnik ne promeni
  touch() {
    const all = this.all(), k = this.key(ymKey(new Date())), p = all[k];
    if (p && !p.auto) return;
    const d = this.def(); if (!(d.total > 0) && !Object.keys(d.cats).length && !p) return;
    const n = { total: d.total, cats: d.cats, auto: true };
    if (JSON.stringify(p) !== JSON.stringify(n)) { all[k] = n; this.save(all); }
  },
  setMonth(K, total, cats) {
    const all = this.all(), c = {};
    Object.keys(cats).forEach(id => { if (cats[id] > 0) c[id] = Math.round(cats[id]); });
    all[this.key(K)] = { total: Math.round(total || 0), cats: c, auto: false }; this.save(all);
  },
  reset(K) { const all = this.all(); delete all[this.key(K)]; this.save(all); this.touch(); },
  // budžet kategorije u mesecu K
  cat(id, K) { return this.of(K).cats[id] || 0; },
  // zbir planova za mesece od K0 do K1
  sum(K0, K1) { let s = 0; for (let k = K0; k <= K1; k++) s += this.of(k).total; return s; },
  // preračun svih upisanih planova (promena zemlje / valute)
  scale(f) { const all = this.all(); Object.values(all).forEach(p => { p.total = Math.round((p.total || 0) * f); Object.keys(p.cats || {}).forEach(id => { p.cats[id] = Math.round(p.cats[id] * f); }); }); this.save(all); },
};

// ------------------------------------------------------------------ ekran „Plan meseca“
async function openPlan() {
  const cats = Budget.cats(), K = ymKey(new Date()), mp = Plans.of(K);
  let auto = mp.auto ? PlanAuto.on() : Math.abs(mp.total - Object.values(mp.cats).reduce((a, b) => a + b, 0)) < 1;
  let total = mp.total;
  let vals = {}; cats.forEach(c => { vals[c.id] = mp.cats[c.id] || 0; });
  let asDef = false;
  const vsum = () => cats.reduce((a, c) => a + (vals[c.id] || 0), 0);
  if (auto) total = vsum();
  let sug = total ? Plan.suggest(total) : null;
  const fmt = v => v ? money0(v) : '';
  const body = () => {
    const sum = vsum();
    const info = sug ? sug.rows.reduce((o, r) => (o[r.id] = r, o), {}) : {};
    return `<div class="pl-cats">${cats.map(c => { const s = info[c.id];
        return `<label class="pl-row"><span><i style="background:${c.color}"></i>${esc(c.name)}${s && (s.fix || s.typ) ? `<small>${s.fix ? `fiksno ${money0(s.fix)}` : ''}${s.fix && s.typ ? ' · ' : ''}${s.typ ? `obično ${money0(s.typ)}` : ''}</small>` : ''}</span>
          <input data-pc="${c.id}" inputmode="decimal" value="${fmt(vals[c.id])}" placeholder="—" autocomplete="off"></label>`; }).join('')}</div>
      <div class="pl-sum">${auto ? `<div class="bsum"><div class="bsum-top"><span>Zbir budžeta svih kategorija</span><b>${money0(sum)}</b></div><div class="bsum-sub"><span>= plan meseca</span></div></div>` : budSumHtml(sum, total)}</div>`;
  };
  const html = `<h3>📋 Plan meseca</h3>
    <label class="fld">Planiram da potrošim ovog meseca (${CUR()})<input id="pl-total" inputmode="decimal" value="${fmt(total)}" placeholder="npr. 150.000" autocomplete="off"></label>
    <p class="hint pl-mode" id="pl-mode">${modeTxt()}</p>
    <button class="btn primary" id="pl-sug">Predloži po kategorijama</button>
    <p class="hint" id="pl-note">${planNote(sug)}</p>
    <div id="pl-body">${body()}</div>
    <label class="chk pl-def"><input type="checkbox" id="pl-asdef"> Sačuvaj i kao podrazumevanu raspodelu (Podešavanja → kategorije) za sledeće mesece</label>
    <div class="sheet-btns">${mp.own && !mp.auto ? '<button class="btn" id="pl-del">↺ Podrazumevani</button>' : '<span></span>'}<button class="btn" id="pl-cancel">Otkaži</button><button class="btn primary" id="pl-ok">Sačuvaj</button></div>`;
  function modeTxt() {
    return auto ? 'Plan = zbir budžeta kategorija. Upiši drugi iznos ako želiš ručni plan.'
      : 'Plan je upisan ručno. <button class="mini" id="pl-auto">↺ Plan = zbir kategorija</button>';
  }
  const redraw = () => { $('#pl-body').innerHTML = body(); $('#pl-note').innerHTML = planNote(sug); $('#pl-mode').innerHTML = modeTxt(); };
  const upd = keep => {
    if (auto && !keep) { total = vsum(); $('#pl-total').value = fmt(total); }
    const s = $('.pl-sum'); if (s) { const t = document.createElement('div'); t.innerHTML = body(); s.replaceWith(t.querySelector('.pl-sum')); }
    $('#pl-mode').innerHTML = modeTxt();
  };
  const p = openSheet(html, e => {
    const id = e.target.closest('button') && e.target.closest('button').id;
    if (id === 'pl-cancel') closeSheet(null);
    else if (id === 'pl-del') closeSheet('del');
    else if (id === 'pl-ok') { asDef = !!($('#pl-asdef') && $('#pl-asdef').checked); closeSheet('ok'); }
    else if (id === 'pl-auto') { auto = true; upd(); }
    else if (id === 'pl-sug') {
      total = parseMoney($('#pl-total').value) || 0;
      if (!total) { toast('Prvo upiši koliko planiraš da potrošiš'); $('#pl-total').focus(); return; }
      auto = false; sug = Plan.suggest(total); vals = {}; sug.rows.forEach(r => { vals[r.id] = r.v; }); redraw();
    }
  });
  $('#sheet-body').oninput = e => {
    if (e.target.dataset.pc) { vals[e.target.dataset.pc] = parseMoney(e.target.value) || 0; upd(); }
    else if (e.target.id === 'pl-total') { total = parseMoney($('#pl-total').value) || 0; auto = !total; upd(true); }
  };
  const res = await p;
  if (res === 'del') {   // ovaj mesec ponovo prati podrazumevanu raspodelu iz podešavanja
    Plans.reset(K); toast('Plan meseca = podrazumevana raspodela'); return true;
  }
  if (res !== 'ok') return false;
  if (auto) total = vsum();
  else total = parseMoney($('#pl-total') ? $('#pl-total').value : String(total)) || total;
  A.kvSet('planIncome', '');   // ranije polje za prihod više ne postoji
  if (asDef) {   // podrazumevana raspodela za sledeće mesece, a ovaj mesec je dalje prati
    cats.forEach(c => Budget.setCatBudget(c.id, vals[c.id] || 0));
    const man = !auto && Math.abs(total - vsum()) >= 1;
    PlanAuto.set(!man);
    A.kvSet('monthBudget', total > 0 ? String(Math.round(total)) : '');
    Plans.reset(K);
  } else Plans.setMonth(K, total, vals);   // samo plan ovog meseca
  toast('Plan je sačuvan'); return true;
}
function planNote(sug) {
  if (!sug) return 'Upiši iznos za mesec, pa „Predloži“: prvo se odvoje ponavljajući troškovi (fiksno), 5% ostaje kao rezerva, a ostatak se deli kako inače trošiš. Svaki iznos možeš da promeniš.';
  return `${sug.basis ? `Predlog na osnovu ${sug.basis} ${sug.basis === 1 ? 'meseca' : 'meseci'} (srednja vrednost, bez putovanja).` : '<b>Grub predlog</b>: još nema nijednog završenog meseca, pa je uzet ovaj mesec preračunat na ceo mesec.'} Rezerva ${money0(sug.reserve)}${sug.fixedSum ? `, fiksno ${money0(sug.fixedSum)}` : ''}.${sug.short ? ' <b>Plan je manji od fiksnih troškova!</b>' : ''}${sug.uncat > 0 ? ` Nerazvrstani troškovi (obično ${money0(sug.uncat)}) idu u rezervu.` : ''}`;
}
