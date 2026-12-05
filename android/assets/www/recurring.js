'use strict';
// ------------------------------------------------------------------ ponavljajući troškovi
// kv 'recurring' = [{ id, name, amount, currency, cat, day (1–28), from:'YYYY-MM', active, note, skip:['YYYY-MM'], src (id računa) }]
// Svakog meseca (od dana „day”) upisuje se unos sa url-om  rec:<id>:<YYYY-MM>  — isti url znači da se nikad ne dupla.
// Isključeno pravilo više ne pravi nove unose; stari ostaju. Obrisan mesečni unos se pamti u „skip” i ne vraća se.

const Recurring = (() => {
  let cache = null;
  const list = () => { if (!cache) { try { cache = JSON.parse(A.kvGet('recurring') || '[]'); } catch (e) { cache = []; } } return cache; };
  const save = () => A.kvSet('recurring', JSON.stringify(cache));
  const get = id => list().find(r => r.id === id) || null;
  const ym = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
  const ymNext = s => { const [y, m] = s.split('-').map(Number); return ym(new Date(y, m, 1)); };
  function upsert(r) {
    list();
    if (!r.id) { r.id = 'r' + Date.now().toString(36); cache.push(r); }
    else { const i = cache.findIndex(x => x.id === r.id); if (i >= 0) cache[i] = r; else cache.push(r); }
    save(); return r;
  }
  function remove(id) { list(); cache = cache.filter(r => r.id !== id); save(); }
  const urlOf = (r, m) => `rec:${r.id}:${m}`;

  // napravi sve unose koji nedostaju, do danas
  async function generate() {
    const now = new Date(), cur = ym(now); let n = 0;
    for (const r of list()) {
      if (!r.active || !r.from || !(r.amount > 0)) continue;
      for (let m = r.from, guard = 0; m <= cur && guard < 240; m = ymNext(m), guard++) {
        const [y, mo] = m.split('-').map(Number), day = Math.min(28, Math.max(1, r.day || 1));
        const t = new Date(y, mo - 1, day, 8, 0);
        if (t > now) break;
        if ((r.skip || []).includes(m) || A.dbFindByUrl(urlOf(r, m)) >= 0) continue;
        const meta = { shop: r.name, time: t.toISOString(), recurring: r.id, recMonth: m, manual: true, pending: false,
          cat: r.cat || '', catManual: !!r.cat, note: r.note || '' };
        if (!r.currency || r.currency === 'RSD') meta.totalNum = r.amount;
        else {
          meta.origTotal = r.amount; meta.currency = r.currency;
          const fx = await Fx.rate(r.currency, t); meta.totalNum = fx ? Math.round(r.amount * fx.rate * 100) / 100 : null;
          if (fx) { meta.fxRate = fx.rate; meta.fxDate = fx.date; } else meta.fxPending = true;
        }
        A.dbSave(urlOf(r, m), '', JSON.stringify(meta)); n++;
      }
    }
    return n;
  }
  // obrisan mesečni unos ne sme da se vrati
  function onDeleted(m) {
    if (!m || !m.recurring || !m.recMonth) return;
    const r = get(m.recurring); if (!r) return;
    r.skip = (r.skip || []).concat([m.recMonth]); save();
  }
  return { list, get, upsert, remove, generate, onDeleted, ym, ymNext, urlOf };
})();

const recAmount = r => `${money(r.amount)} ${r.currency || 'RSD'}`;

// izmena / novo pravilo
async function editRecurring(r) {
  const now = new Date();
  r = Object.assign({ name: '', amount: null, currency: CUR(), cat: '', day: 1, from: Recurring.ym(now), active: true, note: '' }, r || {});
  const html = `<h3>${r.id ? 'Ponavljajući trošak' : 'Novi ponavljajući trošak'}</h3>
    <label class="fld">Naziv<input id="rc-name" maxlength="60" value="${esc(r.name)}" placeholder="npr. Kirija, Internet, Teretana, Netflix"></label>
    <div class="fld-row">
      <label class="fld" style="flex:2">Iznos mesečno<input id="rc-amount" inputmode="decimal" value="${r.amount ? String(r.amount).replace('.', ',') : ''}" placeholder="0,00"></label>
      <label class="fld" style="flex:1">Valuta<select id="rc-cur">${CURRENCIES.map(c => `<option${c === (r.currency || 'RSD') ? ' selected' : ''}>${c}</option>`).join('')}</select></label>
    </div>
    <label class="fld">Kategorija<select id="rc-cat"><option value="">— bez kategorije —</option>${Budget.cats().map(c => `<option value="${c.id}"${c.id === r.cat ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
    <div class="fld-row">
      <label class="fld">Dan u mesecu<select id="rc-day">${Array.from({ length: 28 }, (_, i) => i + 1).map(d => `<option value="${d}"${d === (r.day || 1) ? ' selected' : ''}>${d}.</option>`).join('')}</select></label>
      <label class="fld">Prvi mesec<input id="rc-from" type="month" value="${r.from}"></label>
    </div>
    <label class="fld">Komentar (nije obavezno)<input id="rc-note" maxlength="200" value="${esc(r.note || '')}" placeholder="npr. ugovor do 2027."></label>
    ${r.id ? `<label class="chk"><input type="checkbox" id="rc-active"${r.active ? ' checked' : ''}> Ponavlja se svakog meseca</label>` : ''}
    <p class="hint">Trošak se sam upisuje ${r.day ? r.day + '.' : '1.'} u mesecu. Promena iznosa važi za naredne mesece; već upisani ostaju kakvi jesu.</p>
    <div class="sheet-btns">${r.id ? '<button class="btn danger" id="rc-del">Obriši</button>' : '<span></span>'}
      <button class="btn" id="rc-cancel">Otkaži</button><button class="btn primary" id="rc-ok">Sačuvaj</button></div>`;
  const res = await openSheet(html, e => {
    const id = e.target.closest('button') && e.target.closest('button').id;
    if (id === 'rc-cancel') closeSheet(null);
    else if (id === 'rc-del') closeSheet('delete');
    else if (id === 'rc-ok') {
      const name = $('#rc-name').value.trim(), amount = parseMoney($('#rc-amount').value);
      if (!name) { toast('Upiši naziv'); return; }
      if (!(amount > 0)) { toast('Upiši iznos'); return; }
      closeSheet(Object.assign({}, r, { name, amount, currency: $('#rc-cur').value, cat: $('#rc-cat').value, day: +$('#rc-day').value,
        from: $('#rc-from').value || r.from, note: $('#rc-note').value.trim(), active: $('#rc-active') ? $('#rc-active').checked : true }));
    }
  });
  if (res === 'delete') {
    if (await dialog({ title: `Obriši „${r.name}”?`, text: 'Prestaje ponavljanje. Već upisani meseci ostaju među računima (možeš ih obrisati pojedinačno).', ok: 'Obriši', danger: true })) {
      Recurring.remove(r.id); toast('Ponavljanje je obrisano'); return 'deleted';
    }
    return null;
  }
  if (!res) return null;
  const saved = Recurring.upsert(res);
  const n = await Recurring.generate();
  toast(saved.active ? (n ? `Sačuvano · upisano ${n} ${n === 1 ? 'mesec' : 'meseca'}` : 'Sačuvano · sledeći upis ' + nextRun(saved)) : 'Sačuvano · ponavljanje je isključeno', 3500);
  return saved;
}

function nextRun(r) {
  const now = new Date(); let m = Recurring.ym(now);
  for (let i = 0; i < 24; i++, m = Recurring.ymNext(m)) {
    const [y, mo] = m.split('-').map(Number), t = new Date(y, mo - 1, r.day || 1, 8);
    if (m >= r.from && t > now && !(r.skip || []).includes(m)) return `${t.getDate()}.${t.getMonth() + 1}.`;
  }
  return '—';
}

// sa stranice računa: „ponavljaj ovaj trošak”
async function makeRecurringFromReceipt(id) {
  const rec = JSON.parse(A.dbGet(id)); let m = {}; try { m = JSON.parse(rec.meta); } catch (e) { }
  if (m.recurring) { const r = Recurring.get(m.recurring); if (r) return editRecurring(r); }
  const t = new Date(m.time || rec.created);
  const name = toLatin(String(m.shop || m.company || 'Trošak').replace(/^\d{5,8}-\s*/, '').replace(/ · .*/, ''));
  const foreign = m.foreign && m.currency && m.currency !== 'RSD';
  const r = await editRecurring({ name, amount: foreign ? m.origTotal : Math.abs(m.totalNum || 0), currency: foreign ? m.currency : 'RSD',
    cat: m.cat || '', day: Math.min(28, t.getDate()), from: Recurring.ymNext(Recurring.ym(t)), src: id });
  if (r && r.id) { m.recurringSrc = r.id; A.dbSave(rec.url, '', JSON.stringify(m)); }
  return r;
}

// kartica u Podešavanjima
function renderRecurringSettings() {
  const box = $('#rec-list'); if (!box) return;
  const ls = Recurring.list().slice().sort((a, b) => (b.active - a.active) || a.name.localeCompare(b.name));
  const monthly = ls.filter(r => r.active).reduce((a, r) => a + curToBase(r.amount, r.currency || 'RSD'), 0);
  box.innerHTML = ls.length ? ls.map(r => `<div class="rec-row${r.active ? '' : ' off'}" data-rid="${r.id}">
      <div class="rr-main"><b>🔁 ${esc(r.name)}</b><small>${recAmount(r)} · ${r.day || 1}. u mesecu${r.cat ? ' · ' + esc(Budget.catName(r.cat)) : ''}${r.active ? ' · sledeći ' + nextRun(r) : ' · isključeno'}</small></div>
      <label class="switch" onclick="event.stopPropagation()"><input type="checkbox" data-toggle="${r.id}"${r.active ? ' checked' : ''}><span></span></label>
    </div>`).join('') + `<p class="muted small">Ukupno mesečno (uključeni): <b>${money0(monthly)} ${CUR()}</b></p>`
    : '<p class="muted small">Nema ponavljajućih troškova. Dodaj kiriju, internet, pretplate… ili na stranici računa izaberi „🔁 Ponavljaj mesečno”.</p>';
  box.querySelectorAll('.rec-row').forEach(el => el.onclick = async () => { await editRecurring(Recurring.get(el.dataset.rid)); renderRecurringSettings(); });
  box.querySelectorAll('[data-toggle]').forEach(cb => cb.onchange = async () => {
    const r = Recurring.get(cb.dataset.toggle); if (!r) return;
    r.active = cb.checked;
    if (r.active) {   // ponovo uključeno: nastavlja od tekućeg meseca (preskočeni meseci se ne dopunjuju)
      const cur = Recurring.ym(new Date());
      if (r.from < cur) { for (let m = r.from; m < cur; m = Recurring.ymNext(m)) if (A.dbFindByUrl(Recurring.urlOf(r, m)) < 0 && !(r.skip || []).includes(m)) r.skip = (r.skip || []).concat([m]); }
    }
    Recurring.upsert(r);
    const n = r.active ? await Recurring.generate() : 0;
    toast(r.active ? `„${r.name}” se ponovo ponavlja${n ? ' · upisan tekući mesec' : ' · sledeći ' + nextRun(r)}` : `„${r.name}” se više ne ponavlja`, 3000);
    renderRecurringSettings();
  });
}

// prikaz upisanog mesečnog unosa (umesto papirnog računa)
function recurringPaper(rec, m) {
  const r = m.recurring ? Recurring.get(m.recurring) : null;
  return `<div class="nj-paper">
    <div class="rec-badge">🔁 Ponavljajući trošak</div>
    <div class="nj-shop">${esc(m.shop || 'Trošak')}</div>
    <div class="nj-sub">${fmtDate(m.time, false)}${r ? ` · ${r.active ? 'ponavlja se ' + (r.day || 1) + '. u mesecu' : 'ponavljanje isključeno'}` : ' · pravilo je obrisano'}</div>
    ${m.currency && m.origTotal != null ? `<div class="nj-sub">${money(m.origTotal)} ${esc(m.currency)}${m.fxRate ? ` · kurs NBS ${String(m.fxRate).replace('.', ',')}` : ''}</div>` : ''}
    <div class="nj-total"><span>Iznos</span><b>${m.totalNum != null ? money(receiptBase(m, new Date(m.time))) + ' ' + CUR() : 'čeka kurs'}</b></div>
    <div class="fp-btns">${r ? `<button class="btn" id="rc-edit">Izmeni ponavljanje</button><button class="btn" id="rc-toggle">${r.active ? 'Isključi ponavljanje' : 'Uključi ponavljanje'}</button>` : ''}<button class="btn" id="rc-amt">Promeni iznos ovog meseca</button></div>
  </div>`;
}
function bindRecurringPaper(id, m) {
  const r = m.recurring ? Recurring.get(m.recurring) : null;
  const e = $('#rc-edit'); if (e) e.onclick = async () => { await editRecurring(r); renderReceipt(id); };
  const t = $('#rc-toggle'); if (t) t.onclick = async () => {
    r.active = !r.active; Recurring.upsert(r); if (r.active) await Recurring.generate();
    toast(r.active ? 'Ponavljanje je uključeno' : 'Ponavljanje je isključeno — ovaj i raniji unosi ostaju', 3000); renderReceipt(id);
  };
  const a = $('#rc-amt'); if (a) a.onclick = async () => {
    const cur = m.origTotal != null ? m.origTotal : m.totalNum;
    const v = await dialog({ title: 'Iznos za ovaj mesec', text: 'Menja samo ovaj unos (npr. račun za struju je ovog meseca drugačiji).', input: true, value: String(cur).replace('.', ','), placeholder: '0,00', ok: 'Sačuvaj' });
    const n = parseMoney(v); if (!(n > 0)) return;
    const rec = JSON.parse(A.dbGet(id)), mm = JSON.parse(rec.meta);
    if (mm.origTotal != null && mm.currency) { mm.origTotal = n; mm.totalNum = mm.fxRate ? Math.round(n * mm.fxRate * 100) / 100 : mm.totalNum; } else mm.totalNum = n;
    A.dbSave(rec.url, '', JSON.stringify(mm)); toast('Iznos je promenjen'); renderReceipt(id);
  };
}
