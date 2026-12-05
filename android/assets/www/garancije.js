'use strict';
// ------------------------------------------------------------------ garancije
// Na računu se označi koliko traje garancija (m.warranty = { months }); ulazi u bekap sa računom.
// Lista: čip „🛡 Garancije“ na Računima. Podsetnik: 30 dana pre isteka (traka na Računima + obaveštenje na telefonu).

const Warranty = (() => {
  const SOON = 30;   // dana pre isteka kad počinje podsetnik
  const until = (m, created) => {
    if (!m || !m.warranty || !(m.warranty.months > 0)) return null;
    const t = new Date(m.time || created);
    return new Date(t.getFullYear(), t.getMonth() + m.warranty.months, t.getDate());
  };
  const daysLeft = d => Math.ceil((d - new Date()) / 864e5);
  // svi računi sa garancijom, prvo oni koji najpre ističu
  function list() {
    loadRows();
    return allRows.map(r => ({ r, d: until(r.m, r.created) })).filter(x => x.d)
      .map(x => ({ ...x, left: daysLeft(x.d) })).sort((a, b) => a.d - b.d);
  }
  const soon = () => list().filter(x => x.left >= 0 && x.left <= SOON);
  const label = (m, created) => {
    const d = until(m, created); if (!d) return '';
    const l = daysLeft(d);
    return l < 0 ? `garancija istekla ${datumTekst(d)}` : `garancija do ${datumTekst(d)}`;
  };
  return { until, list, soon, label, daysLeft, SOON };
})();

const danaTxt = n => `${n} ${n % 10 === 1 && n % 100 !== 11 ? 'dan' : 'dana'}`;

// izbor trajanja garancije za račun
async function editWarranty(id) {
  const r = JSON.parse(A.dbGet(id)); let m = {}; try { m = JSON.parse(r.meta); } catch (e) { }
  const cur = m.warranty ? m.warranty.months : 0;
  const opts = [[12, '1 godina'], [24, '2 godine'], [36, '3 godine'], [60, '5 godina']];
  const html = `<h3>🛡 Garancija</h3>
    <p class="muted small">Koliko traje garancija za ono što je kupljeno ovim računom? Aplikacija te podseti ${Warranty.SOON} dana pre isteka, a račun je uvek pri ruci.</p>
    <div class="opts">${opts.map(([n, t]) => `<button class="opt${cur === n ? ' sel' : ''}" data-m="${n}">${t}</button>`).join('')}
      <button class="opt${cur && !opts.some(o => o[0] === cur) ? ' sel' : ''}" data-m="x">Drugo (meseci)…</button></div>
    <div class="sheet-btns">${cur ? '<button class="btn danger" id="wa-del">Bez garancije</button>' : '<span></span>'}<span></span><button class="btn" id="wa-cancel">Otkaži</button></div>`;
  let res = await openSheet(html, e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.id === 'wa-cancel') closeSheet(null);
    else if (b.id === 'wa-del') closeSheet(0);
    else if (b.dataset.m) closeSheet(b.dataset.m);
  });
  if (res === null || res === undefined) return false;
  if (res === 'x') {
    const v = await dialog({ title: 'Garancija u mesecima', input: true, value: cur ? String(cur) : '', placeholder: '18', ok: 'Sačuvaj' });
    if (!v) return false;
    res = parseInt(v, 10); if (!(res > 0)) return false;
  }
  res = +res;
  if (res > 0) m.warranty = { months: res }; else delete m.warranty;
  A.dbSave(r.url, '', JSON.stringify(m));
  return true;
}

// ------------------------------------------------------------------ obaveštenja na telefonu
// Budući podsetnici idu u Java deo (A.setReminders), koji ih prikaže i kad aplikacija nije otvorena.
let lastReminders = '';
function syncReminders() {
  if (!A.setReminders) return;   // web pregled nema obaveštenja
  const now = Date.now(), out = [];
  // garancije: 30 dana pre isteka, u 10 h
  for (const w of Warranty.list()) {
    const d = new Date(w.d.getFullYear(), w.d.getMonth(), w.d.getDate() - Warranty.SOON, 10, 0);
    if (+d > now) out.push({ id: 'g' + w.r.id, at: +d, title: '🛡 Garancija ističe za 30 dana', text: `${rowName(w.r)} · kupljeno ${datumTekst(rowTime(w.r))}, garancija do ${datumTekst(w.d)}` });
  }
  // ponavljajući troškovi: dan ranije u 18 h
  const t = new Date();
  for (const r of Recurring.list()) {
    if (!r.active || !(r.amount > 0)) continue;
    const day = Math.min(28, Math.max(1, r.day || 1));
    for (const k of [0, 1]) {
      const d = new Date(t.getFullYear(), t.getMonth() + k, day), m = Recurring.ym(d);
      if (r.from && m < r.from || (r.skip || []).includes(m)) continue;
      const at = new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1, 18, 0);
      if (+at > now) { out.push({ id: 'r' + r.id + m, at: +at, title: `🔁 Sutra: ${r.name}`, text: `${money(r.amount)} ${r.currency || 'RSD'} · ponavljajući trošak se upisuje sam` }); break; }
    }
  }
  const wd = weeklyDigest();
  if (wd) out.push(wd);
  out.forEach(o => { o.title = tx(o.title); o.text = tx(o.text); });   // obaveštenja ne idu kroz ekran: prevedi ovde
  const json = JSON.stringify(out);
  if (json === lastReminders) return;
  lastReminders = json;
  A.setReminders(json);
  if (out.length && A.askNotifications) A.askNotifications();
}

// nedeljni pregled plana (ponedeljak 9 h): prošla nedelja + kategorije iznad tempa
function weeklyDigest() {
  const mp = Plans.of(), bud = mp.total; if (!(bud > 0)) return null;
  const now = new Date(), mon = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (now.getDay() + 6) % 7 + 7, 9, 0);
  const from = new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() - 7);
  loadRows();
  const week = allRows.filter(r => !r.m.nonFiscal && rowTime(r) >= from && rowTime(r) < mon).reduce((a, r) => a + rowAmount(r), 0);
  const fc = Plan.forecast(), meta = fc._;
  const hot = Budget.cats().filter(c => mp.cats[c.id] > 0 && fc[c.id] && fc[c.id].fc > mp.cats[c.id] * 1.1).map(c => c.name);
  const tot = fc['*'];
  return { id: 'wk', at: +mon, title: '📋 Nedeljni pregled plana',
    text: `Ove nedelje do sada ${money0(week)} ${CUR()}. Ovim tempom mesec ~${money0(tot.fc)} od plana ${money0(bud)}.${hot.length ? ` Iznad tempa: ${hot.slice(0, 3).join(', ')}${hot.length > 3 ? '…' : ''}.` : ' Sve kategorije su u planu.'}` };
}

// budžet: obaveštenje kad potrošnja pređe 85% i 100% (jednom po mesecu i kategoriji)
function checkBudgetAlerts(sum, bud) {
  const bud0 = bud;
  if (!A.notifyNow) return;
  const K = ymKey(new Date()), items = catBudgets().map(b => ({ id: b.id, name: b.name, p: b.p }));
  if (bud > 0) items.unshift({ id: '*', name: 'Mesečni budžet', p: sum / bud * 100 });
  let st = {}; try { st = JSON.parse(A.kvGet('budAlerts') || '{}'); } catch (e) { }
  if (st.m !== K) st = { m: K };
  let ch = false;
  for (const b of items) {
    const lvl = b.p > 100 ? 2 : b.p > 85 ? 1 : 0, was = st[b.id] || 0;
    if (lvl > was) {
      A.notifyNow('b' + b.id, tx(lvl === 2 ? `⚠ Prekoračen budžet: ${b.name}` : `Budžet skoro potrošen: ${b.name}`), tx(`${Math.round(b.p)}% budžeta za ${MONTHS[new Date().getMonth()]}.`));
      if (A.askNotifications) A.askNotifications();
    }
    if (lvl !== was) { st[b.id] = lvl; ch = true; }
  }
  // unapred: prognoza tempom bar 10% iznad plana, posle prve nedelje, najviše jednom nedeljno po kategoriji
  const fc = Plan.forecast(), meta = fc._, now = new Date();
  const wk = (d => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`)(new Date(now.getFullYear(), now.getMonth(), now.getDate() - (now.getDay() + 6) % 7));
  st.f = st.f || {};
  if (meta.day >= 7 && meta.left > 0) {
    for (const b of items) {
      const f = fc[b.id], bud = b.id === '*' ? bud0 : Plans.cat(b.id), o = Plan.outlook(f, bud, meta);
      if (!o || !o.over || o.ratio <= 1.1 || b.p > 100 || st.f[b.id] === wk) continue;
      A.notifyNow('f' + b.id, tx(`📈 ${b.id === '*' ? 'Plan meseca' : b.name}: ovim tempom ${money0(f.fc)}`),
        tx(`Plan je ${money0(bud)}${o.runOut ? `, potrošiće se oko ${o.runOut}.` : '.'}${o.perDay > 0 ? ` Da stigneš: do ${money0(o.perDay)} dnevno.` : ''}`));
      st.f[b.id] = wk; ch = true;
    }
  }
  if (ch) A.kvSet('budAlerts', JSON.stringify(st));
}
