/* eXpenses — logika aplikacije (WebView + Android most) */
'use strict';

// ------------------------------------------------------------------ Android most (sa zamenom za test u pregledaču)
const A = window.Android || (function mock() {
  let rows = JSON.parse(localStorage.getItem('mockdb') || '[]'), seq = rows.reduce((m, r) => Math.max(m, r.id), 0);
  const persist = () => localStorage.setItem('mockdb', JSON.stringify(rows));
  return {
    fetchUrl(url, cb) { fetch(url).then(r => r.text()).then(t => App.onFetched(cb, true, t)).catch(e => App.onFetched(cb, false, String(e))); },
    dbList() { return JSON.stringify(rows.map(r => ({ id: r.id, url: r.url, meta: r.meta, created: r.created, hasJournal: !!r.journal })).sort((a, b) => b.created - a.created)); },
    dbGet(id) { return JSON.stringify(rows.find(r => r.id == id) || null); },
    dbFindByUrl(url) { const r = rows.find(r => r.url === url); return r ? r.id : -1; },
    dbSearch(q) { q = q.toLowerCase(); return JSON.stringify(rows.filter(r => (r.journal + r.meta).toLowerCase().includes(q)).map(r => r.id)); },
    dbSave(url, journal, meta) { let r = rows.find(r => r.url === url); if (!r) { r = { id: ++seq, url, created: Date.now() }; rows.push(r); } if (journal) r.journal = journal; r.meta = meta; persist(); return r.id; },
    dbDelete(id) { rows = rows.filter(r => r.id != id); persist(); },
    exportBackup() { toast('(test) bekap'); }, importBackup() {}, shareBackup() {},
    shareFile(name, mime, b64) { const b = Uint8Array.from(atob(b64), c => c.charCodeAt(0)), a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([b], { type: mime })); a.download = name; document.body.appendChild(a); a.click(); a.remove(); },
    shareText(t, x) { console.log(x); }, openExternal(u) { window.open(u); }, toast(m) { toast(m); }, vibrate() {},
    openMap(q) { window.open('https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(q)); },
    sftpInfo() { return localStorage.getItem('mocksf') || '{}'; },
    sftpSave(j) { const c = JSON.parse(j); c.hasPassword = !!c.password; delete c.password; localStorage.setItem('mocksf', JSON.stringify(Object.assign(JSON.parse(localStorage.getItem('mocksf') || '{}'), c, { ok: Date.now(), hostkey: 'ecdsa-sha2-nistp256 SHA256:AbC…' }))); return ''; },
    sftpGenKey() { const s = JSON.parse(localStorage.getItem('mocksf') || '{}'); s.pubkey = 'ecdsa-sha2-nistp256 AAAAE2VjZHNh… fiskalni-racuni-android'; s.auth = 'key'; localStorage.setItem('mocksf', JSON.stringify(s)); return s.pubkey; },
    sftpBackupNow() { }, sftpRestore() { }, sftpForgetHostKey() { }, copyText() { },
    sendInitialBackup() { toast('(test) podeli'); }, pickExistingBackup() { },
    backupInfo() { return localStorage.getItem('mockbk') || '{}'; }, backupNow() { }, chooseBackupLocation(n) { localStorage.setItem('mockbk', JSON.stringify({ set: true, name: n, gdrive: true, file: n, ok: Date.now() })); renderSettings(); },
    kvGet(k) { return localStorage.getItem('kv:' + k) || ''; }, kvSet(k, v) { localStorage.setItem('kv:' + k, v); }
  };
})();

const $ = s => document.querySelector(s);
const MONTHS = ['januar', 'februar', 'mart', 'april', 'maj', 'jun', 'jul', 'avgust', 'septembar', 'oktobar', 'novembar', 'decembar'];
const PURS_RE = /^https:\/\/suf\.purs\.gov\.rs\/v\/?\?(.*&)?vl=/i;
const settings = Object.assign({ latin: true, lastBackup: 0 }, JSON.parse(localStorage.getItem('settings') || '{}'));
const saveSettings = () => localStorage.setItem('settings', JSON.stringify(settings));

// ------------------------------------------------------------------ tema: svetla / tamna / kao sistem
function applyTheme() {
  const t = settings.theme || 'system';
  const sys = window.Android && Android.isSystemDark ? Android.isSystemDark() : matchMedia('(prefers-color-scheme: dark)').matches;
  const dark = t === 'dark' || (t === 'system' && sys);
  document.documentElement.classList.toggle('dark', dark);
  if (window.Android && Android.setBars) Android.setBars(dark ? '#0e1016' : '#e7eae8', dark ? '#181b24' : '#ffffff', dark);
  document.querySelectorAll('#theme-seg button').forEach(b => b.classList.toggle('on', b.dataset.th === t));
}
applyTheme();

// ------------------------------------------------------------------ pomoćne funkcije
function toast(msg, ms = 2200) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), ms);
}
const money = n => (n == null || isNaN(n)) ? '—' : n.toLocaleString('sr-RS', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const pad = n => String(n).padStart(2, '0');

// ---- polje za datum: tekst dd.mm.yyyy. + dugme 📅 (providno type="date" preko njega otvara kalendar)
const datumTekst = d => `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}.`;
const datumIso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
function procitajDatum(t) {   // „2.10.26“, „02.10.2026.“, „2.10“ → Date ili null
  const m = String(t || '').trim().match(/^(\d{1,2})[.\/-](\d{1,2})(?:[.\/-](\d{2}|\d{4}))?\.?$/);
  if (!m) return null;
  const g = m[3] ? (m[3].length === 2 ? 2000 + +m[3] : +m[3]) : new Date().getFullYear();
  const d = new Date(g, m[2] - 1, m[1]);
  return d.getDate() === +m[1] && d.getMonth() === m[2] - 1 ? d : null;
}
function datumPolje(id, d) {
  return `<span class="datum-okvir"><input id="${id}" class="datum" inputmode="numeric" placeholder="dd.mm.gggg." value="${d ? datumTekst(d) : ''}"><span class="datum-dugme">📅<input type="date" class="datum-kalendar" tabindex="-1" aria-hidden="true"></span></span>`;
}
const citajDatum = id => { const d = procitajDatum($('#' + id).value); return d ? datumIso(d) : null; };
document.addEventListener('pointerdown', e => {   // kalendar se otvara na izabranom datumu
  const k = e.target.closest && e.target.closest('.datum-kalendar'); if (!k) return;
  const d = procitajDatum(k.closest('.datum-okvir').querySelector('.datum').value); k.value = d ? datumIso(d) : '';
}, true);
document.addEventListener('change', e => {
  const k = e.target; if (!k.classList || !k.classList.contains('datum-kalendar') || !k.value) return;
  const [g, m, d] = k.value.split('-').map(Number), polje = k.closest('.datum-okvir').querySelector('.datum');
  polje.value = datumTekst(new Date(g, m - 1, d)); polje.classList.remove('fld-warn');
});
document.addEventListener('focusout', e => {   // na izlasku dopuni kraći unos: „2.10“ → „02.10.2026.“
  const p = e.target; if (!p.classList || !p.classList.contains('datum') || !p.value.trim()) return;
  const d = procitajDatum(p.value); if (d) p.value = datumTekst(d);
  p.classList.toggle('fld-warn', !d);
});
function fmtDate(iso, withTime = true) {
  if (!iso) return '';
  const d = new Date(iso); if (isNaN(d)) return '';
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}.` + (withTime ? ` ${pad(d.getHours())}:${pad(d.getMinutes())}` : '');
}

const CYR = 'А Б В Г Д Ђ Е Ж З И Ј К Л Љ М Н Њ О П Р С Т Ћ У Ф Х Ц Ч Џ Ш'.split(' ');
const LAT = 'A B V G D Đ E Ž Z I J K L Lj M N Nj O P R S T Ć U F H C Č Dž Š'.split(' ');
const TR = {};
CYR.forEach((c, i) => { TR[c] = LAT[i]; TR[c.toLowerCase()] = LAT[i].toLowerCase(); });
const toLatin = s => settings.latin ? String(s || '').replace(/[Ѐ-ӿ]/g, c => TR[c] || c).replace(/(Lj|Nj|Dž)(?=[A-ZČĆŠŽĐ])|(?<=[A-ZČĆŠŽĐ])(Lj|Nj|Dž)/g, m => m.toUpperCase()) : (s || '');

// ------------------------------------------------------------------ dekodiranje "vl" parametra iz QR koda (offline podaci)
function decodeVl(url) {
  try {
    const mm = url.match(/[?&]vl=([^&#]+)/); if (!mm) return {};
    const vl = decodeURIComponent(mm[1]);   // ne koristi URLSearchParams: on '+' pretvara u razmak
    let b = vl.replace(/-/g, '+').replace(/_/g, '/').replace(/\s/g, '');
    while (b.length % 4) b += '=';
    const bin = atob(b), u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    const dv = new DataView(u.buffer);
    const ascii = (a, z) => String.fromCharCode(...u.slice(a, z));
    const out = {};
    const req = ascii(1, 9), sig = ascii(9, 17), cnt = dv.getUint32(17, true);
    if (/^[A-Z0-9]{8}$/.test(req) && /^[A-Z0-9]{8}$/.test(sig)) out.number = `${req}-${sig}-${cnt}`;
    const amount = Number(dv.getBigUint64(25, true)) / 10000;
    if (amount > 0 && amount < 1e9) out.totalNum = amount;
    const now = Date.now(), lo = Date.UTC(2021, 0, 1);
    for (const le of [false, true]) {
      const ms = Number(dv.getBigUint64(33, le));
      if (ms > lo && ms < now + 2 * 864e5) { out.time = new Date(ms).toISOString(); break; }
    }
    return out;
  } catch (e) { return {}; }
}

// ------------------------------------------------------------------ izdvajanje žurnala sa PURS stranice
const QR_MARK = '\u0000QR\u0000';
const START = 'ФИСКАЛНИ РАЧУН', END = 'КРАЈ ФИСКАЛНОГ РАЧУНА';
const START_RE = /=+\s*(?:ФИСКАЛНИ РАЧУН|FISKALNI RA[ČC]UN)\s*=+/i;
const END_RE = /КРАЈ ФИСКАЛНОГ РАЧУНА|KRAJ FISKALNOG RA[ČC]UNA/i;   // "====== ФИСКАЛНИ РАЧУН ======" (ne naslov u modalu)

function extractJournal(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  let best = null;
  doc.querySelectorAll('pre, div, td, span, p, section, article').forEach(el => {
    const t = el.textContent;
    if (START_RE.test(t) && (!best || t.length < best.textContent.length)) best = el;
  });
  let text;
  if (best) {
    const c = best.cloneNode(true);
    c.querySelectorAll('img').forEach(img => img.replaceWith(doc.createTextNode(QR_MARK)));   // slika se NE čuva
    c.querySelectorAll('br').forEach(br => br.replaceWith(doc.createTextNode('\n')));
    c.querySelectorAll('script, style').forEach(x => x.remove());
    text = c.textContent;
  } else {
    // rezervna varijanta: sirovi HTML
    const mi = html.match(START_RE); if (!mi) return null;
    const i = mi.index;
    text = html.slice(i).replace(/<img[^>]*>/gi, QR_MARK).replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '');
    const ta = document.createElement('textarea'); ta.innerHTML = text; text = ta.value;
  }
  text = text.replace(/\r\n?/g, '\n').replace(/ /g, ' ');
  const ms = text.match(START_RE); if (!ms) return null;
  let s = ms.index;
  s = text.lastIndexOf('\n', s) + 1;
  const em = END_RE.exec(text.slice(s));
  let e = em ? s + em.index : -1;
  e = e < 0 ? text.length : (text.indexOf('\n', e) < 0 ? text.length : text.indexOf('\n', e));
  let j = text.slice(s, e).replace(/[ \t]+$/gm, '');
  // ukloni prazne redove koji nastaju iz HTML formatiranja oko QR slike
  j = j.replace(/\n\s*\u0000QR\u0000\s*\n/g, '\n' + QR_MARK + '\n');
  return j.trim().length > 40 ? j : null;
}

function parseAmount(s) {
  if (!s) return null;
  s = s.trim();
  if (/,\d{1,2}$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
  else s = s.replace(/,/g, '');
  const n = parseFloat(s); return isNaN(n) ? null : n;
}

function parseJournal(j) {
  const m = {};
  const g = re => { const r = j.match(re); return r ? r[1].trim() : ''; };
  // zaglavlje: PIB, preduzeće, [ID-prodajno mesto], adresa, grad — redovi do "Касир:"
  const lines = j.split('\n').map(l => l.trim());
  let k = lines.findIndex(l => START_RE.test(l)) + 1;
  const head = [];
  for (; k < lines.length; k++) {
    const l = lines[k];
    if (!l) continue;
    if (/^(Касир|ЕСИР|Kasir|ESIR|ИД купца)/i.test(l) || /^[-=]{5,}/.test(l)) break;
    head.push(l);
  }
  if (head.length && /^(ПИБ:\s*)?\d{8,13}$/.test(head[0])) m.pib = head.shift().replace(/\D/g, '');
  if (head.length >= 3) {
    m.city = head.pop();
    m.address = head.pop();
    const si = head.findIndex(l => /^\d{5,8}-/.test(l));
    if (si >= 0) {
      m.company = head.slice(0, si).join(' ');
      m.shop = head.slice(si).join(' ').replace(/^\d{5,8}-\s*/, '');
    } else {
      m.company = head.join(' ');
    }
  } else if (head.length) m.company = head.join(' ');
  // ako je naziv prodajnog mesta generički ("Prodavnica br. 0103"), dodaj naziv firme
  if (m.shop && m.company && /^(prodavnica|продавница|filijala|филијала|maloprodaja|малопродаја|објекат|objekat|бс|bs|бензинска|benzinska|trgovina|трговина)(?=[\s.,:-]|$)|^\d|^[A-Z]{2}\d/i.test(m.shop)) m.shop = m.company + ' · ' + m.shop;
  if (!m.shop) m.shop = m.company;
  m.cashier = g(/Касир:\s*(.+)/);
  m.total = g(/(?:Укупан износ|Укупна рефундација|Укупна продаја):\s*(-?[\d.,]+)/);
  m.totalNum = parseAmount(m.total);
  const t = j.match(/ПФР време:\s*(\d{1,2})\.(\d{1,2})\.(\d{4})\.?\s+(\d{1,2}):(\d{2}):(\d{2})/);
  if (t) m.time = new Date(+t[3], +t[2] - 1, +t[1], +t[4], +t[5], +t[6]).toISOString();
  const nm = j.match(/ПФР број рачуна:\s*([A-Z0-9-]+)(?:[ \t]*\n[ \t]*(\d+)[ \t]*(?=\n))?/);   // dug broj se prelama u novi red
  m.number = nm ? nm[1] + (nm[2] || '') : '';
  m.counter = g(/Бројач рачуна:\s*(\S+)/);
  const ty = j.match(/(ПРОМЕТ|ПРЕДРАЧУН|КОПИЈА|ОБУКА|АВАНС)\s+(ПРОДАЈА|РЕФУНДАЦИЈА)/);
  m.kind = ty ? ty[0] : '';
  m.refund = /РЕФУНДАЦИЈА/.test(m.kind);
  if (m.refund && m.totalNum > 0) m.totalNum = -m.totalNum;
  m.nonFiscal = /КОПИЈА|ПРЕДРАЧУН|ОБУКА/.test(m.kind);
  m.pending = false;
  return m;
}

// ------------------------------------------------------------------ provera na PURS-u
// Stranica PURS-a ima „Статус рачуна” i podatke koje je zabeležila Poreska uprava.
// Upoređujemo ih sa podacima iz QR koda (broj, iznos, vreme) i sa računom.
function pursFields(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('script,style,pre').forEach(e => e.remove());
  const lines = [];
  if (doc.body) {
    const w = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) n.nodeValue.split('\n').forEach(s => { s = s.trim(); if (s) lines.push(s); });
  }
  const after = label => { const i = lines.findIndex(l => l === label || l.startsWith(label)); return i >= 0 && lines[i + 1] ? lines[i + 1] : ''; };
  return {
    status: after('Статус рачуна'),
    address: after('Адреса'),
    city: after('Град'),
    total: parseAmount(after('Укупан износ')),
    time: after('ПФР време'),
    number: after('Затражио - Потписао - Бројач'),
    pib: after('ПИБ'),
    shop: after('Име продајног места'),
    company: after('Назив продавца') || after('Пословно име')
  };
}
function pursVerify(html, url, meta) {
  const f = pursFields(html), q = decodeVl(url), issues = [];
  const ok = /проверен|verified/i.test(f.status);
  if (!ok) issues.push(f.status ? 'PURS kaže: ' + f.status : 'PURS nije potvrdio račun');
  const num = (meta.number || '').replace(/\s/g, '');
  if (q.number && num && !num.startsWith(q.number.split('-').slice(0, 2).join('-'))) issues.push('broj računa se ne slaže sa QR kodom');
  if (q.totalNum != null && meta.totalNum != null && Math.abs(Math.abs(q.totalNum) - Math.abs(meta.totalNum)) > 0.005)
    issues.push(`iznos u QR kodu (${money(q.totalNum)}) ≠ iznos na PURS-u (${money(Math.abs(meta.totalNum))})`);
  if (q.time && meta.time && Math.abs(new Date(q.time) - new Date(meta.time)) > 2000) issues.push('vreme u QR kodu se ne slaže sa PURS-om');
  if (!isNaN(f.total) && f.total != null && meta.totalNum != null && Math.abs(f.total - Math.abs(meta.totalNum)) > 0.005) issues.push('iznos u žurnalu ≠ iznos na PURS-u');
  meta.verify = { at: new Date().toISOString(), ok, match: issues.length === 0, status: f.status, issues };
  if (f.address) meta.pursAddress = f.address;
  if (f.city) meta.pursCity = f.city;
  return meta;
}

// ------------------------------------------------------------------ preuzimanje sa PURS-a
const fetchCbs = {};
let fetchSeq = 0;
function fetchPage(url) {
  return new Promise(res => { const id = 'f' + (++fetchSeq); fetchCbs[id] = res; A.fetchUrl(url, id); });
}
// stranica otvorena u skrivenom pregledaču (izvršava JavaScript kao Chrome)
function fetchRendered(url) {
  return new Promise(res => { const id = 'f' + (++fetchSeq); fetchCbs[id] = res; A.fetchRendered(url, id); });
}
// kratak opis šta je stranica stvarno vratila (za poruku o grešci)
function pageHint(html) {
  try {
    const d = new DOMParser().parseFromString(html, 'text/html'); d.querySelectorAll('script,style').forEach(e => e.remove());
    const t = (d.title || '').trim(), b = (d.body ? d.body.textContent : '').replace(/\s+/g, ' ').trim().slice(0, 90);
    return (t ? t + ' — ' : '') + b || `${html.length} znakova`;
  } catch (e) { return ''; }
}
// stavke iz „Спецификација рачуна” (PURS ih daje posebno, kad žurnala nema)
async function pursSpecItems(html) {
  const tok = (html.match(/viewModel\.Token\('([^']+)'\)/) || [])[1], inv = (html.match(/viewModel\.InvoiceNumber\('([^']+)'\)/) || [])[1];
  if (!tok || !inv) return null;
  const r = await postForm('https://suf.purs.gov.rs/specifications', 'invoiceNumber=' + encodeURIComponent(inv) + '&token=' + encodeURIComponent(tok));
  if (!r.ok) return null;
  try {
    const j = JSON.parse(r.body); if (!j.success || !Array.isArray(j.items)) return null;
    return j.items.map(it => ({ name: it.name, total: +it.total, qty: +it.quantity, price: +it.unitPrice }));
  } catch (e) { return null; }
}
function postForm(url, body) {
  return new Promise(res => {
    const id = 'f' + (++fetchSeq); fetchCbs[id] = res;
    if (A.fetchPost) A.fetchPost(url, body, 'application/x-www-form-urlencoded; charset=UTF-8', id);
    else fetch(url, { method: 'POST', body, headers: { 'Content-Type': 'application/x-www-form-urlencoded' } })
      .then(r => r.text().then(t => App.onFetched(id, r.ok, r.ok ? t : 'HTTP ' + r.status))).catch(e => App.onFetched(id, false, String(e)));
  });
}

async function refresh(id, quiet) {
  const rec = JSON.parse(A.dbGet(id)); if (!rec) return { ok: false };
  if (!/^https:/.test(rec.url)) return { ok: false, msg: 'Ovaj račun je unet ručno; za ponovnu proveru unesi podatke ponovo.' };
  let r = await fetchPage(rec.url);
  const notFoundRe = /није пронађен|nije pronađen|not found|не постоји/i;
  let j = r.ok ? extractJournal(r.body) : null;
  // 2. pokušaj: skriveni pregledač (stranice koje sadržaj učitavaju JavaScript-om ili odbijaju „robote”)
  if (!j && A.fetchRendered && !(r.ok && notFoundRe.test(r.body))) {
    const r2 = await fetchRendered(rec.url);
    if (r2.ok && r2.body) { const j2 = extractJournal(r2.body); if (j2 || !r.ok || !pursFields(r.body).status) r = r2; if (j2) j = j2; }
  }
  if (!r.ok) return { ok: false, msg: 'Nema veze sa sajtom Poreske uprave (' + r.body.slice(0, 80) + '). Račun je sačuvan i biće preuzet kasnije.' };
  if (!j) {
    if (notFoundRe.test(r.body)) return { ok: false, msg: 'PURS još nema ovaj račun (ponekad kasni nekoliko sati). Pokušaj „Osveži” kasnije.' };
    // 3. stranica bez žurnala, ali račun je proveren → sačuvaj podatke sa stranice + stavke iz specifikacije
    const f = pursFields(r.body);
    if (f.status) {
      const meta = JSON.parse(rec.meta || '{}'), q = decodeVl(rec.url);
      if (f.shop) meta.shop = f.shop.replace(/^\d{5,8}-\s*/, '');
      if (f.pib) meta.pib = f.pib;
      if (f.company) meta.company = f.company;
      if (meta.totalNum == null && q.totalNum != null) meta.totalNum = q.totalNum;
      if (!meta.time && q.time) meta.time = q.time;
      if (!meta.number && q.number) meta.number = q.number;
      const items = await pursSpecItems(r.body); if (items && items.length) meta.items = items;
      meta.pending = false; meta.noJournal = true;
      pursVerify(r.body, rec.url, meta);
      A.dbSave(rec.url, '', JSON.stringify(meta));
      try { const r3 = JSON.parse(A.dbGet(id)); r3.m = JSON.parse(r3.meta); Budget.ensureCat(r3); } catch (e) { }
      return { ok: true, partial: true, msg: items && items.length ? `Preuzeti podaci i ${items.length} ${items.length % 10 === 1 && items.length % 100 !== 11 ? 'stavka' : [2, 3, 4].includes(items.length % 10) && ![12, 13, 14].includes(items.length % 100) ? 'stavke' : 'stavki'} (PURS nije poslao žurnal)` : 'Preuzeti podaci sa PURS-a, ali bez žurnala i stavki' };
    }
    return { ok: false, msg: 'Stranica PURS-a nema očekivani sadržaj računa. PURS je vratio: „' + pageHint(r.body) + '”' };
  }
  const meta = pursVerify(r.body, rec.url, parseJournal(j));
  A.dbSave(rec.url, j, JSON.stringify(meta));
  try { const r2 = JSON.parse(A.dbGet(id)); r2.m = JSON.parse(r2.meta); Budget.ensureCat(r2); } catch (e) { }
  return { ok: true };
}

// ------------------------------------------------------------------ navigacija
let current = 'list';
const stack = [];
function show(name, push = true) {
  if (push && current !== name) stack.push(current);
  document.querySelectorAll('.view').forEach(v => v.classList.toggle('active', v.id === 'v-' + name));
  if (current === 'scan' && name !== 'scan') Scanner.stop();
  current = name;
  const tabbed = ['list', 'analysis', 'savings', 'settings'].includes(name);
  document.body.classList.toggle('tabs-on', tabbed);
  if (tabbed) document.querySelectorAll('#tabbar > button').forEach(b => b.classList.toggle('on',
    (b.id === 'tab-list' && name === 'list') || (b.id === 'btn-analysis' && name === 'analysis') ||
    (b.id === 'tab-savings' && name === 'savings') || (b.id === 'btn-settings' && name === 'settings')));
}
function back() {
  if (!$('#dlg').classList.contains('hidden')) { closeDlg(false); return true; }
  if (closeSheet(null)) return true;
  if (!stack.length) return false;
  const prev = stack.pop();
  show(prev, false);
  if (prev === 'list') renderList();
  else if (prev === 'analysis') renderAnalysis();
  return true;
}

// ------------------------------------------------------------------ dijalog
let dlgResolve = null;
function dialog({ title, text = '', input = false, ok = 'U redu', cancel = 'Otkaži', danger = false, value = '', placeholder = '' }) {
  $('#dlg-title').textContent = title;
  $('#dlg-text').textContent = text;
  $('#dlg-input').classList.toggle('hidden', !input);
  $('#dlg-input').value = value;
  $('#dlg-input').placeholder = placeholder || (value ? '' : 'https://suf.purs.gov.rs/v/?vl=…');
  $('#dlg-input').rows = value ? 2 : 4;
  $('#dlg-ok').textContent = ok;
  $('#dlg-ok').classList.toggle('danger', danger);
  $('#dlg-cancel').textContent = cancel;
  $('#dlg').classList.remove('hidden');
  if (input) setTimeout(() => $('#dlg-input').focus(), 50);
  return new Promise(r => dlgResolve = r);
}
function closeDlg(v) {
  $('#dlg').classList.add('hidden');
  const r = dlgResolve; dlgResolve = null;
  if (r) r(v ? ($('#dlg-input').classList.contains('hidden') ? true : $('#dlg-input').value) : false);
}

// ------------------------------------------------------------------ lista
let allRows = [];
function loadRows() {
  allRows = JSON.parse(A.dbList()).map(r => { try { r.m = JSON.parse(r.meta); } catch (e) { r.m = {}; } return r; });
}
const rowTime = r => new Date(r.m.time || r.created);
const rowName = r => toLatin(r.m.shop || r.m.company || (r.m.pending ? 'Račun (nije preuzet)' : 'Račun'));

let listCat = null;   // izabrani čip kategorije (null = sve, '' = bez kategorije)
const DANI = ['Nedelja', 'Ponedeljak', 'Utorak', 'Sreda', 'Četvrtak', 'Petak', 'Subota'];
const CAT_IC = { namirnice: '🛒', restorani: '🍽️', gorivo: '⛽', kuca: '🏠', higijena: '🧴', zdravlje: '💊', odeca: '👕', deca: '🎒', tehnika: '💻', slobodno: '⚽', ostalo: '📦', rezije: '💡' };
// sopstvene kategorije: ikonica po imenu (bez obzira na ćirilicu/kvačice i jezik), inače prvo slovo
const CAT_IC_IME = [[/^(poklon|gift|present|dhurat)/, '🎁']];
const catIcon = id => {
  if (CAT_IC[id]) return CAT_IC[id];
  const ime = (Budget.catName(id) || '?').trim(), n = foodNorm(ime);
  const f = CAT_IC_IME.find(([re]) => re.test(n));
  return f ? f[1] : esc(ime.charAt(0).toUpperCase());
};

function renderList() {
  PlanAuto.sync();   // plan = zbir budžeta kategorija dok nije upisan ručno
  loadRows();
  const q = $('#q').value.trim();
  let rows = allRows;
  const hits = new Map(), itemHits = new Map();
  if (q) {
    // artikli, prodavnica, adresa, komentar… — bez obzira na ćirilicu/latinicu i kvačice; više reči = sve moraju da postoje
    try { if (A.dbSearchHits) JSON.parse(A.dbSearchHits(q)).forEach(h => hits.set(h.id, h.hit)); else JSON.parse(A.dbSearch(q)).forEach(id => hits.set(id, '')); } catch (e) { }
    const words = foodNorm(q).split(' ').filter(Boolean);
    const qd = q.replace(/\D/g, ''), numeric = /^[\d.,\s]+$/.test(q) && qd.length >= 2;
    rows = rows.filter(r => {
      if (hits.has(r.id)) return true;
      const t = r.m.totalNum;
      if (numeric && t != null && (String(Math.round(Math.abs(t))).includes(qd) || Math.abs(t).toFixed(2).replace('.', '').includes(qd) || money(t).includes(q.trim()))) return true;
      const tr = Trips.of(r), d = rowTime(r);
      const extra = foodNorm([rowName(r), r.m.company, r.m.cat ? Budget.catName(r.m.cat) : '', tr ? tr.name : '', r.m.country, r.m.note, r.m.city, MONTHS[d.getMonth()] + ' ' + d.getFullYear(), r.m.currency].filter(Boolean).join(' '));
      return words.length && words.every(w => extra.includes(w));
    });
    // pronađeni artikli i njihova vrednost: reči kojih nema u nazivu prodavnice/komentaru/kategoriji moraju biti u nazivu artikla
    for (const r of rows) {
      const tr = Trips.of(r);
      const head = foodNorm([rowName(r), r.m.company, r.m.note, r.m.cat ? Budget.catName(r.m.cat) : '', tr ? tr.name : '', r.m.country, r.m.city].filter(Boolean).join(' '));
      const need = words.filter(w => !head.includes(w));
      if (!need.length) continue;
      const its = Food.items(r).filter(it => { const n = foodNorm(it.name); return need.every(w => n.includes(w)); });
      if (its.length) itemHits.set(r.id, its);
    }
  }
  // brzi filter po kategoriji (čipovi ispod pretrage)
  const catCount = {};
  rows.forEach(r => { const c = r.m.cat && Budget.cat(r.m.cat) ? r.m.cat : ''; catCount[c] = (catCount[c] || 0) + 1; });
  const nWar = rows.filter(r => Warranty.until(r.m, r.created)).length;
  if (listCat !== null && listCat !== '#g' && !catCount[listCat]) listCat = null;
  if (listCat === '#g' && !nWar) listCat = null;
  const chipIds = Object.keys(catCount).sort((a, b) => catCount[b] - catCount[a]);
  const chips = chipIds.length > 1 || nWar ? `<div class="lchips">${[null, ...chipIds].map(c => `<button class="lchip${listCat === c ? ' on' : ''}" data-lc="${c === null ? '*' : c}">${c === null ? 'Sve' : c ? `${catIcon(c)} ${esc(Budget.catName(c))}` : 'Bez kategorije'}</button>`).join('')}${nWar ? `<button class="lchip${listCat === '#g' ? ' on' : ''}" data-lc="#g">🛡 Garancije ${nWar}</button>` : ''}</div>` : '';
  if (listCat === '#g') rows = rows.filter(r => Warranty.until(r.m, r.created));
  else if (listCat !== null) rows = rows.filter(r => (r.m.cat && Budget.cat(r.m.cat) ? r.m.cat : '') === listCat);
  // zbir za tekući mesec
  const now = new Date();
  const thisMonth = allRows.filter(r => { const d = rowTime(r); return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear() && !r.m.nonFiscal; });
  const sum = thisMonth.reduce((s, r) => s + rowAmount(r), 0);
  // poređenje: prosek prethodna 3 meseca do istog dana u mesecu
  const day = now.getDate(), prevSums = [];
  for (let i = 1; i <= 3; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1), last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    const lim = new Date(d.getFullYear(), d.getMonth(), Math.min(day, last), 23, 59, 59);
    const inM = allRows.filter(r => { const t = rowTime(r); return t.getMonth() === d.getMonth() && t.getFullYear() === d.getFullYear() && !r.m.nonFiscal; });
    if (inM.length) prevSums.push(inM.filter(r => rowTime(r) <= lim).reduce((a, r) => a + rowAmount(r), 0));
  }
  const avgPrev = prevSums.length ? prevSums.reduce((a, b) => a + b, 0) / prevSums.length : 0;
  const pctVs = avgPrev > 0 ? Math.round((sum - avgPrev) / avgPrev * 100) : null;
  const cmp = pctVs == null ? '' : Math.abs(pctVs) < 3 ? `<div class="sum-cmp eq">≈ kao obično do ${day}. u mesecu</div>`
    : `<div class="sum-cmp ${pctVs > 0 ? 'up' : 'down'}">${pctVs > 0 ? '▲' : '▼'} ${Math.abs(pctVs)}% ${pctVs > 0 ? 'više' : 'manje'} nego obično do ${day}. u mesecu</div>`;
  // plan tekućeg meseca (kv „plans“; podrazumevano iz podešavanja – ulazi u bekap)
  const bud = Plans.of().total;
  const daysLeft = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate() - day + 1;
  const fc = Plan.forecast();
  const budHtml = bud > 0 ? (() => {
    const p = sum / bud * 100, left = bud - sum;
    return `<div class="bud" id="bud-set"><div class="bud-bar"><i class="${p > 100 ? 'over' : p > 85 ? 'warn' : ''}" style="width:${Math.min(100, p)}%"></i></div>
      <div class="bud-txt">${Math.round(p)}% plana od ${money0(bud)} · ${left >= 0 ? `ostalo <b>${money0(left)}</b> za ${daysLeft} ${daysLeft % 10 === 1 && daysLeft % 100 !== 11 ? 'dan' : 'dana'}` : `prekoračeno <b>${money0(-left)}</b>`}</div>${fcLine(fc['*'], bud, fc._)}</div>`;
  })() : '<button class="mini bud-add" id="bud-set">+ Napravi plan meseca</button>';
  // kategorije blizu ili preko svog budžeta
  const hot = catBudgets().filter(b => b.p > 85).sort((a, b) => b.p - a.p);
  const ws = Warranty.soon();
  const warHtml = ws.length ? `<div class="war-soon" data-id="${ws[0].r.id}">🛡 Garancija ističe za ${danaTxt(ws[0].left)}: <b>${esc(rowName(ws[0].r))}</b>${ws.length > 1 ? ` <small>i još ${ws.length - 1}</small>` : ''}</div>` : '';
  const hotHtml = hot.length ? `<div class="bud-cats" id="bud-cats">${hot.map(b => `<span class="${budCls(b.p)}">${b.p > 100 ? '⚠' : '•'} ${esc(b.name)} ${Math.round(b.p)}%</span>`).join('')}</div>` : '';
  const [whole, dec] = money(sum).split(',');
  $('#summary').innerHTML = `<div class="sum-month">${MONTHS[now.getMonth()]} ${now.getFullYear()}</div>
    <div class="sum-amt">${whole}<span class="dec">,${dec || '00'}</span><span class="cur">${CUR()}</span></div>
    <div class="sum-meta"><span>${thisMonth.length} ${thisMonth.length === 1 ? 'račun' : thisMonth.length < 5 && thisMonth.length > 1 ? 'računa' : 'računa'} ovog meseca</span></div>
    ${cmp}
    ${budHtml}
    ${hotHtml}
    ${warHtml}
    <div class="side" id="sum-side"><span>Sa strane</span><b>${money(savingsTotal())} ${CUR()}</b><button class="mini" id="btn-odvoji">+ Odvoji</button></div>`;
  $('#btn-odvoji').onclick = e => { e.stopPropagation(); editSaving(); };
  $('#sum-side').onclick = e => { if (!e.target.closest('#btn-odvoji')) goTab('savings'); };
  if ($('.war-soon')) $('.war-soon').onclick = e => { e.stopPropagation(); if (ws.length > 1) { listCat = '#g'; renderList(); } else openReceipt(+e.currentTarget.dataset.id); };
  if ($('#bud-cats')) $('#bud-cats').onclick = e => { e.stopPropagation(); An.tab = 'troskovi'; An.month = ymKey(new Date()); An.pi = null; goTab('analysis'); };
  $('#bud-set').onclick = async e => {
    e.stopPropagation();
    if (await openPlan()) renderList();
  };

  try { checkBudgetAlerts(sum, bud); syncReminders(); syncWidget(); } catch (e) { }
  $('#empty').classList.toggle('hidden', allRows.length > 0);
  rows = rows.slice().sort((a, b) => rowTime(b) - rowTime(a));
  let html = chips, lastKey = '', lastDay = '', open = false;
  if (q) {
    const sum = rows.reduce((a, r) => a + rowAmount(r), 0);
    const its = [...itemHits.values()].flat(), isum = its.reduce((a, it) => a + it.rsd, 0);
    html += `<div class="search-sum">${!rows.length ? `Nema računa za „${esc(q)}”. Pokušaj deo reči, npr. „bojl” ili „zar”.`
      : its.length ? `<div class="ss-big">Pronađeni artikli: <b>${money(isum)}</b> ${CUR()}</div><small>${its.length} ${its.length % 10 === 1 && its.length % 100 !== 11 ? 'stavka' : [2, 3, 4].includes(its.length % 10) && ![12, 13, 14].includes(its.length % 100) ? 'stavke' : 'stavki'} na ${itemHits.size} ${itemHits.size === 1 ? 'računu' : 'računa'}${rows.length > itemHits.size ? ` · još ${rows.length - itemHits.size} ${rows.length - itemHits.size === 1 ? 'račun' : 'računa'} bez te stavke` : ''} · računi ukupno ${money(sum)} RSD</small>`
      : `Pronađeno <b>${rows.length}</b> ${rows.length === 1 ? 'račun' : 'računa'} · ukupno <b>${money(sum)}</b> ${CUR()}`}</div>`;
  }
  const groups = {}, days = {};
  const dayKey = d => d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate();
  rows.forEach(r => { const d = rowTime(r), v = rowAmount(r); const k = d.getFullYear() + '-' + d.getMonth(); groups[k] = (groups[k] || 0) + v; days[dayKey(d)] = (days[dayKey(d)] || 0) + v; });
  const today = dayKey(now), yest = dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
  const dayName = d => { const k = dayKey(d); return k === today ? 'Danas' : k === yest ? 'Juče' : `${DANI[d.getDay()]}, ${pad(d.getDate())}.${pad(d.getMonth() + 1)}.`; };
  for (const r of rows) {
    const d = rowTime(r), key = d.getFullYear() + '-' + d.getMonth();
    if (key !== lastKey) {
      if (open) html += '</section>';
      html += `<section class="slip"><div class="month"><span>${MONTHS[d.getMonth()]} ${d.getFullYear()}</span><i></i><span>${money(groups[key])}</span></div>`;
      lastKey = key; open = true; lastDay = '';
    }
    if (dayKey(d) !== lastDay) { lastDay = dayKey(d); html += `<div class="lday"><span>${dayName(d)}</span><span>${money(days[lastDay])}</span></div>`; }
    const name = rowName(r);
    const vb = r.m.verify && !(r.m.verify.ok && r.m.verify.match) ? '<span class="badge red">proveri</span>' : '';
    const badge = vb + (r.m.pending ? '<span class="badge">na čekanju</span>' : r.m.refund ? '<span class="badge red">refundacija</span>' : r.m.nonFiscal ? '<span class="badge">nije fiskalni</span>' : '');
    const sub = [`${pad(d.getHours())}:${pad(d.getMinutes())}`, r.m.foreign ? (COUNTRIES[r.m.cc] || COUNTRIES.XX).flag + ' ' + money(r.m.origTotal) + ' ' + r.m.currency : toLatin(r.m.city || '')].filter(Boolean).join(', ');
    const hasCat = r.m.cat && Budget.cat(r.m.cat);
    const catTag = hasCat ? `<span class="ctag" style="--c:${Budget.catColor(r.m.cat)}">${esc(Budget.catName(r.m.cat))}${r.m.split && r.m.split.parts ? ' +' + r.m.split.parts.length : ''}</span>` : '';
    html += `<div class="item" data-id="${r.id}">
      <i class="cic" style="--c:${hasCat ? Budget.catColor(r.m.cat) : 'var(--muted)'}">${hasCat ? catIcon(r.m.cat) : '?'}</i>
      <div class="mid"><div class="name">${esc(name)}</div><div class="sub">${badge}<span>${esc(sub)}</span>${catTag}${(() => { const t = Trips.of(r); return t ? `<span class="ttag">✈ ${esc(t.name)}</span>` : ''; })()}${r.m.recurring ? '<span class="ntag" title="ponavljajući trošak">🔁</span>' : ''}${r.m.note ? '<span class="ntag" title="komentar">💬</span>' : ''}${r.m.warranty ? `<span class="ttag wtag${Warranty.daysLeft(Warranty.until(r.m, r.created)) < 0 ? ' old' : ''}">🛡 ${esc(Warranty.label(r.m, r.created).replace('garancija ', ''))}</span>` : ''}</div>${r.m.note ? `<div class="inote">${esc(r.m.note)}</div>` : ''}${q && itemHits.has(r.id) ? itemHits.get(r.id).slice(0, 3).map(it => `<div class="ihit"><span>🔎 ${esc(toLatin(it.name))}</span><b>${money(it.rsd)}</b></div>`).join('') + (itemHits.get(r.id).length > 3 ? `<div class="ihit"><span>+ još ${itemHits.get(r.id).length - 3}</span><b>${money(itemHits.get(r.id).slice(3).reduce((a, it) => a + it.rsd, 0))}</b></div>` : '')
      : q && hits.get(r.id) && foodNorm(hits.get(r.id)) !== foodNorm(name) ? `<div class="ihit"><span>🔎 ${esc(toLatin(hits.get(r.id)))}</span></div>` : ''}</div>
      <div class="sum${r.m.totalNum < 0 ? ' neg' : ''}">${r.m.totalNum == null ? '<small>čeka kurs</small>' : money(rowAmount(r))}</div></div>`;
  }
  if (open) html += '</section>';
  if (q && !rows.length) html = '<p class="empty" style="position:static">Nema rezultata</p>';
  $('#list').innerHTML = html;
  $('#list').querySelectorAll('.lchip').forEach(b => b.onclick = e => { e.stopPropagation(); listCat = b.dataset.lc === '*' ? null : b.dataset.lc; renderList(); });
}

// widget na početnom ekranu telefona (šalje se samo kad se nešto promeni)
// Kategorije sa najvećom potrošnjom (do 10; veliki widget prikaže onoliko koliko stane po visini):
// % ispunjenja budžeta, iznos (a) i budžet (bt) – iznose crta samo veliki widget – i tok potrošnje kroz mesec
// (zbirno do svakog dana, svedeno na 0–1 za tu kategoriju).
let lastWidget = '';
function syncWidget() {
  if (!A.setWidget) return;
  loadRows();
  const now = new Date(), ym = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
  const next = new Date(now.getFullYear(), now.getMonth() + 1, 1, 0, 0, 1);
  // uz tekući mesec i podaci za 1. dan sledećeg: widget sam pređe na novi mesec i kad aplikacija nije otvorena
  const o = Object.assign(widgetData(now), { ym: ym(now), next: Object.assign(widgetData(next), { ym: ym(next) }) });
  const j = JSON.stringify(o);
  if (j !== lastWidget) { lastWidget = j; A.setWidget(j); }
}
function widgetData(now) {
  const day = now.getDate(), dim = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const m0 = new Date(now.getFullYear(), now.getMonth(), 1), daily = {};   // kategorija → potrošnja po danu
  for (const r of allRows) {
    if (r.m.nonFiscal) continue;
    const t = rowTime(r); if (t < m0 || t > now) continue;
    for (const [c, a] of catShares(r)) (daily[c] || (daily[c] = new Array(day).fill(0)))[t.getDate() - 1] += a;
  }
  // procenat = ispunjenje budžeta kategorije; kategorije bez budžeta: udeo u potrošnji meseca (b: false, prikaz bledi)
  const tot = Object.values(daily).reduce((a, d) => a + d.reduce((x, y) => x + Math.max(0, y), 0), 0);
  const mp = Plans.of(ymKey(now));
  const all = Object.keys(daily).concat(Object.keys(mp.cats).filter(id => Budget.cat(id) && !daily[id]));
  const list = all.map(id => {
    const c = Budget.cat(id), d = daily[id] || new Array(day).fill(0);
    let s = 0; const cum = [0, ...d.map(y => (s += Math.max(0, y)))];
    const bud = c && mp.cats[id] > 0 ? mp.cats[id] : 0;
    return { id, c, cum, v: s, bud, pct: bud ? s / bud * 100 : tot ? s / tot * 100 : 0 };
  }).filter(x => x.bud || x.v > 0);
  const rows = list.sort((a, b) => b.v - a.v || b.bud - a.bud).slice(0, 10);
  const planBud = mp.total;
  return {
    month: (NAMES[I18n.lang] || NAMES.sr).m[now.getMonth()], day, dim, sub: (planBud > 0 ? tx(`plan ${Math.round(tot / planBud * 100)}%`) + ' · ' : '') + tx(`${day}. dan od ${dim}`),
    plan: planBud > 0 ? { p: Math.round(tot / planBud * 100), el: Math.round(day / dim * 1000) / 1000 } : undefined,
    tA: money0(tot), pA: planBud > 0 ? money0(planBud) : '',   // zbir i plan (samo veliki widget)
    rest: planBud > 0 ? tx(tot <= planBud ? `ostalo ${money0(planBud - tot)}` : `preko plana ${money0(tot - planBud)}`) : '', over: planBud > 0 && tot > planBud,
    cats: rows.map(x => {
      const sc = Math.max(x.bud, x.v) || 1;   // linija: do budžeta (isprekidana crta), a preko nje ako je prekoračen
      return Object.assign({ n: tx(x.c ? x.c.name : 'Bez kategorije'), p: Math.round(x.pct), b: !!x.bud, a: money0(x.v), bt: x.bud ? money0(x.bud) : '', d: x.cum.map(y => Math.round(y / sc * 1000) / 1000) },
        x.bud ? { lim: Math.round(x.bud / sc * 1000) / 1000 } : {});
    }),
  };
}

// ------------------------------------------------------------------ prikaz računa
let openId = null;
function fitPaper() {
  const pre = document.querySelectorAll('#paper pre'); if (!pre.length) return;
  let maxLen = 40;
  pre.forEach(p => p.textContent.split('\n').forEach(l => { maxLen = Math.max(maxLen, l.length); }));
  const w = $('#paper').clientWidth - 24;
  const probe = document.createElement('span'); probe.textContent = 'M'.repeat(40);
  probe.style.cssText = 'font-family:' + getComputedStyle(pre[0]).fontFamily + ';font-size:20px;position:absolute;visibility:hidden;white-space:pre';
  document.body.appendChild(probe);
  const cw = probe.getBoundingClientRect().width / 40; probe.remove();
  const fs = Math.min(15, Math.floor((w / maxLen / cw) * 20 * 10) / 10);
  pre.forEach(p => p.style.fontSize = fs + 'px');
}

function qrSvg(url) {
  const qr = qrcode(0, 'L'); qr.addData(url); qr.make();
  return qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
}

function renderReceipt(id, status) {
  const rec = JSON.parse(A.dbGet(id));
  if (!rec) { back(); return; }
  openId = id;
  let m = {}; try { m = JSON.parse(rec.meta); } catch (e) { }
  $('#r-title').textContent = toLatin(m.shop || m.company || 'Račun');
  const st = $('#r-status');
  if (status) { st.className = 'status' + (status.err ? ' err' : ''); st.textContent = status.text; }
  else st.className = 'status hidden';

  const paper = $('#paper');
  $('#a-purs').classList.toggle('hidden', !!m.foreign && !m.verifyUrl);
  $('#a-purs').lastChild.textContent = m.foreign ? 'Provera' : 'PURS';
  if (m.noReceipt) {   // trošak bez računa
    $('#a-purs').classList.add('hidden');
    paper.innerHTML = `<div class="nj-paper">
      <div class="rec-badge">${tx('✍ Trošak bez računa')}</div>
      <div class="nj-shop">${esc(m.shop || 'Trošak')}</div>
      <div class="nj-sub">${fmtDate(m.time, false)}</div>
      ${m.currency && m.origTotal != null ? `<div class="nj-sub">${money(m.origTotal)} ${esc(m.currency)}${m.rate ? ` · kurs NBS ${String(m.rate).replace('.', ',')}` : ''}</div>` : ''}
      <div class="nj-total"><span>${tx('Iznos')}</span><b>${m.totalNum != null ? money(receiptBase(m, new Date(m.time))) + ' ' + CUR() : tx('čeka kurs')}</b></div>
      <div class="fp-btns"><button class="btn" id="ex-edit">${tx('Izmeni')}</button></div></div>`;
    $('#ex-edit').onclick = async () => { if (await editExpense(rec.url, m) != null) { renderReceipt(id); renderList(); } };
    renderReceiptExtras(id);
    return;
  }
  if (m.recurring) {
    $('#a-purs').classList.add('hidden');
    paper.innerHTML = recurringPaper(rec, m);
    bindRecurringPaper(id, m);
    renderReceiptExtras(id);
    return;
  }
  if (m.ips) {
    $('#a-purs').classList.add('hidden');
    paper.innerHTML = ipsPaper(rec, m);
    $('#ip-copy').onclick = () => {
      const p = m.ips;
      A.copyText([`Primalac: ${m.shop}${p.payeeAddr ? ', ' + p.payeeAddr : ''}`, `Račun: ${p.accountFmt}`, `Iznos: ${money(m.origTotal != null ? m.origTotal : m.totalNum)} ${m.currency || 'RSD'}`,
        p.code && `Šifra plaćanja: ${p.code}`, p.purpose && `Svrha: ${p.purpose}`, p.ref && `Poziv na broj: ${p.ref}`].filter(Boolean).join('\n'));
      toast('Podaci za uplatu su kopirani');
    };
    renderReceiptExtras(id);
    return;
  }
  if (m.foreign) {
    paper.innerHTML = foreignPaper(rec, m);
    const vb = $('#fp-verify'); if (vb) vb.onclick = () => A.openExternal(m.verifyUrl);
    const ib = $('#fp-ibon'); if (ib) ib.onclick = () => { A.copyText(m.number); toast('ID je kopiran — u aplikaciji ANAF iBon izaberi ručni unos i nalepi ga', 4000); };
    $('#fp-edit').onclick = async () => { const nid = await editForeign({ cc: m.cc, currency: m.currency, total: m.origTotal, time: m.time, shop: m.shop, id: m.number }, id); if (nid != null) renderReceipt(id); };
    renderReceiptExtras(id);
    return;
  }
  if (rec.journal) {
    let j = rec.journal;
    if (!j.includes(QR_MARK)) {         // ako na stranici nije bilo slike, QR ide pre kraja računa
      const k = j.lastIndexOf('\n', j.indexOf(END));
      j = k > 0 ? j.slice(0, k) + '\n' + QR_MARK + j.slice(k) : j + '\n' + QR_MARK;
    }
    const parts = j.split(QR_MARK);
    paper.innerHTML = parts.map(p => `<pre>${esc(p.replace(/^\n+|\n+$/g, ''))}</pre>`).join(`<div class="qr">${qrSvg(rec.url)}</div>`);
    requestAnimationFrame(fitPaper);
    renderReceiptExtras(id);
  } else if (m.noJournal) {
    // PURS je potvrdio račun, ali nije poslao žurnal — prikaz iz podataka sa stranice i specifikacije
    renderReceiptExtras(id);
    const its = m.items || [];
    paper.innerHTML = `<div class="nj-paper">
      <div class="nj-shop">${esc(toLatin(m.shop || m.company || 'Račun'))}</div>
      ${m.company && m.company !== m.shop ? `<div class="nj-sub">${esc(toLatin(m.company))}</div>` : ''}
      <div class="nj-sub">${esc(toLatin([m.pursAddress, m.pursCity].filter(Boolean).join(', ')))}${m.pib ? ' · PIB ' + esc(m.pib) : ''}</div>
      <div class="nj-sub">${m.time ? fmtDate(m.time) : ''}${m.number ? ' · ' + esc(m.number) : ''}</div>
      ${its.length ? `<div class="fp-items">${its.map(it => `<div><span>${esc(toLatin(it.name))}${it.qty && it.qty !== 1 ? ` <small class="muted">${String(it.qty).replace('.', ',')} × ${money(it.price)}</small>` : ''}</span><b>${money(it.total)}</b></div>`).join('')}</div>` : ''}
      <div class="nj-total"><span>Ukupno</span><b>${money(m.totalNum)} RSD</b></div>${CUR() !== 'RSD' && m.totalNum ? `<div class="nj-total"><span></span><b>≈ ${money(receiptBase(m, new Date(m.time || Date.now())))} ${CUR()}</b></div>` : ''}
      <p class="muted small">PURS je potvrdio račun, ali nije poslao njegov žurnal${its.length ? '; stavke su iz specifikacije računa' : ''}. „Osveži” pokušava ponovo.</p>
    </div><div class="qr">${qrSvg(rec.url)}</div>`;
  } else {
    renderReceiptExtras(id);
    paper.innerHTML = `<div class="placeholder">${status && status.loading ? '<div class="spinner"></div>Preuzimam račun sa sajta Poreske uprave…' :
      `<b>Račun još nije preuzet</b><br><br>${m.number ? 'Broj: ' + esc(m.number) + '<br>' : ''}${m.totalNum ? 'Iznos (iz QR koda): ' + money(m.totalNum) + ' RSD<br>' : ''}${m.time ? 'Vreme: ' + fmtDate(m.time) + '<br>' : ''}<br>Pritisni „Osveži” kada imaš internet.`}</div>
      <div class="qr">${qrSvg(rec.url)}</div>`;
  }
}

// Štampa / PDF: račun kao zaseban dokument (A4, uska kolona kao na papirnom računu)
function printReceipt(id) {
  const r = JSON.parse(A.dbGet(id)); if (!r) return;
  let m = {}; try { m = JSON.parse(r.meta); } catch (e) { }
  const body = $('#paper').cloneNode(true);
  body.querySelectorAll('pre').forEach(p => p.removeAttribute('style'));
  const shop = String(m.shop || m.company || 'racun').replace(/[Ѐ-ӿ]/g, c => TR[c] || c);
  const day = m.time ? new Date(m.time).toISOString().slice(0, 10) : '';
  const name = ('Racun ' + shop + (day ? ' ' + day : '')).normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, c => c === 'đ' ? 'dj' : 'Dj').replace(/[^\w .-]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(name)}</title><style>
    @page { size: A4; margin: 14mm; }
    body { margin: 0; font-family: sans-serif; color: #000; }
    .paper { width: max-content; max-width: 100%; margin: 0 auto; }
    pre { margin: 0; font-family: "Droid Sans Mono", "Roboto Mono", monospace; font-size: 9.5pt; line-height: 1.25; white-space: pre; }
    .qr { display: flex; justify-content: center; padding: 8pt 0; page-break-inside: avoid; }
    .qr svg { width: 42mm; height: 42mm; }
    .placeholder { text-align: center; padding: 20pt; }
    .spinner { display: none; }
  </style></head><body><div class="paper">${body.innerHTML}</div></body></html>`;
  if (A.printHtml) A.printHtml(html, name);
  else { const w = window.open('', '_blank'); if (w) { w.document.write(html); w.document.close(); w.print(); } }
}

async function openReceipt(id, push = true) {
  show('receipt', push);
  renderReceipt(id);
}

async function doRefresh(id) {
  try {
    const m0 = JSON.parse(JSON.parse(A.dbGet(id)).meta || '{}');
    if (m0.noReceipt) { const ok = !m0.fxPending || await convertReceipt(id); renderReceipt(id); if (m0.fxPending) toast(ok ? 'Kurs NBS je preuzet' : 'Kurs nije preuzet — proveri internet', 3000); return; }
    if (m0.foreign) { if (canFetchDetails(m0)) await fetchForeignDetails(id, true); const ok = await convertReceipt(id); renderReceipt(id); toast(ok ? 'Kurs NBS je preuzet' : 'Kurs nije preuzet — proveri internet', 3000); return; }
  } catch (e) { }
  renderReceipt(id, { loading: true, text: 'Preuzimam…' });
  const r = await refresh(id);
  if (openId !== id || current !== 'receipt') return;
  renderReceipt(id, r.ok ? null : { err: true, text: r.msg });
  if (r.ok) toast(r.partial ? r.msg : 'Račun je ažuriran', r.partial ? 4000 : 2200);
}

// ------------------------------------------------------------------ obrada skeniranog linka
async function handleScanned(raw) {
  let url = String(raw || '').trim();
  const mm = url.match(/https:\/\/suf\.purs\.gov\.rs\/v\/?\?\S+/i);
  if (mm) url = mm[0];
  const ips = parseIps(raw);
  if (ips) { A.vibrate(); await handleIps(ips); return true; }
  if (!PURS_RE.test(url)) {
    const f = parseForeign(String(raw || '').trim());
    if (!f) { toast('Ovo nije QR kod fiskalnog računa', 3000); return false; }
    A.vibrate();
    const fx = A.dbFindByUrl(`foreign:${f.cc}:${f.id}`);
    if (f.id && fx >= 0) {
      toast('Ovaj račun je već sačuvan');
      if (current === 'scan') show('list', false);
      stack.length = 0; stack.push('list'); openReceipt(fx, false); return true;
    }
    if (current === 'scan') { Scanner.stop(); show('list', false); renderList(); }
    if (f.cc === 'SK' && isNaN(f.total)) {   // eKasa: iznos, datum i prodavca daje servis finansijske uprave
      toast('Preuzimam račun iz eKase…', 2500);
      try { const x = await ekasaFind(f.id); Object.assign(f, { total: x.total, time: x.time || f.time, shop: x.shop, skOk: true }); }
      catch (e) { f.skErr = e.message || String(e); }
    }
    const id = await editForeign(f);
    if (id == null) return true;
    stack.length = 0; stack.push('list'); openReceipt(id, false);
    toast('Račun je sačuvan');
    return true;
  }
  A.vibrate();
  const existing = A.dbFindByUrl(url);
  if (existing >= 0) {
    toast('Ovaj račun je već sačuvan');
    if (current === 'scan') show('list', false);
    stack.length = 0; stack.push('list');
    openReceipt(existing, false);
    return true;
  }
  const pre = Object.assign(decodeVl(url), { pending: true });
  const id = A.dbSave(url, '', JSON.stringify(pre));
  stack.length = 0; stack.push('list');
  show('receipt', false);
  renderReceipt(id, { loading: true, text: 'Preuzimam…' });
  const r = await refresh(id);
  if (openId === id && current === 'receipt') {
    renderReceipt(id, r.ok ? null : { err: true, text: r.msg });
    if (r.ok) toast('Račun je sačuvan');
  }
  return true;
}

// pokušaj da preuzme sve račune "na čekanju" (npr. skenirane bez interneta)
let retrying = false;
async function retryPending() {
  if (retrying) return; retrying = true;
  try {
    loadRows();
    for (const r of allRows.filter(r => (r.m.foreign || r.m.noReceipt) && r.m.fxPending)) await convertReceipt(r.id);
    for (const r of allRows.filter(r => r.m.foreign && canFetchDetails(r.m) && (!r.m.detailsAt || (r.m.detailsErr && Date.now() - new Date(r.m.detailsAt) > 6 * 3600e3)))) await fetchForeignDetails(r.id);
    const pend = allRows.filter(r => !r.m.foreign && /^https:/.test(r.url) && (!r.hasJournal || !r.m.verify));
    let n = 0;
    for (const r of pend) { const x = await refresh(r.id, true); if (x.ok) n++; }
    if (n) { toast(`Provereno na PURS-u: ${n} ${n === 1 ? 'račun' : 'računa'}`); if (current === 'list') renderList(); }
  } finally { retrying = false; }
}

// ------------------------------------------------------------------ skener
// Android aplikacija skenira samo makro kamerom; web i iPhone imaju i dugme za promenu kamere.
const ONLY_MACRO = A.platform !== 'ios' && !document.documentElement.classList.contains('web');
const Scanner = {
  stream: null, running: false, canvas: document.createElement('canvas'), track: null, torch: false,
  async start() {
    show('scan');
    $('#scan-hint').textContent = 'Usmeri kameru na QR kod računa';
    $('.scan-frame').classList.remove('hit');
    const res = { width: { ideal: 1920 }, height: { ideal: 1080 } };
    const open = id => navigator.mediaDevices.getUserMedia({ audio: false, video: id ? { ...res, deviceId: { exact: id } } : { ...res, facingMode: { ideal: 'environment' } } });
    try {
      // uvek ista (makro) kamera: zapamćena po id-u, a ako se id promeni — po nazivu
      if (ONLY_MACRO) this.stream = await this.openMacro();
      let id = !this.stream && settings.camChecked ? settings.camId : '';   // posle nadogradnje jednom ponovo potraži makro
      if (id) {
        try { this.stream = await open(id); } catch (e) {
          id = ''; settings.camChecked = false;
          const byLabel = settings.camLabel && (await navigator.mediaDevices.enumerateDevices()).find(d => d.kind === 'videoinput' && d.label === settings.camLabel);
          if (byLabel) { try { this.stream = await open(byLabel.deviceId); id = byLabel.deviceId; settings.camId = id; settings.camChecked = true; saveSettings(); } catch (e2) { } }
        }
      }
      if (!this.stream) {
        this.stream = await open('');   // prvo otvaranje: daje dozvolu i nazive kamera
        if (!settings.camChecked) {
          settings.camChecked = true; saveSettings();
          const m = await this.findMacro();
          if (m) {
            this.stream.getTracks().forEach(t => t.stop()); this.stream = null;
            try { this.stream = await open(m.deviceId); settings.camId = m.deviceId; settings.camLabel = m.label; saveSettings(); toast('Koristim makro kameru' + (m.label ? ` (${m.label})` : ''), 2500); }
            catch (e) { this.stream = await open(''); }
          }
        }
      }
    } catch (e) {
      $('#scan-hint').textContent = 'Kamera nije dostupna. Dozvoli pristup kameri ili koristi „Iz slike”.';
      return;
    }
    if (current !== 'scan') { this.stop(); return; }
    const v = $('#video'); v.srcObject = this.stream; await v.play().catch(() => { });
    if (!this.stream) return;   // skener je u međuvremenu zatvoren
    this.track = this.stream.getVideoTracks()[0];
    const caps = this.track.getCapabilities ? this.track.getCapabilities() : {};
    try { if (caps.focusMode && caps.focusMode.includes('continuous')) await this.track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }); } catch (e) { }
    if (!ONLY_MACRO) this.listCameras();
    $('#btn-torch').classList.toggle('hidden', !caps.torch);
    $('#btn-torch').classList.remove('on'); this.torch = false;
    const z = $('#zoom');
    if (caps.zoom && caps.zoom.max > 1) {
      z.min = caps.zoom.min || 1; z.max = Math.min(caps.zoom.max, 5); z.step = caps.zoom.step || 0.1; z.value = z.min;
      z.classList.remove('hidden');
    } else z.classList.add('hidden');
    await QRDecoder.init();
    if (current !== 'scan' || !this.stream) return;
    this.running = true; this.frame = 0;
    this.loop();
  },
  async loop() {
    if (!this.running) return;
    const v = $('#video');
    if (v.readyState >= 2 && v.videoWidth) {
      const vw = v.videoWidth, vh = v.videoHeight, side = Math.min(vw, vh) * 0.85;
      const size = Math.round(Math.min(1080, side));
      const c = this.canvas; c.width = c.height = size;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(v, (vw - side) / 2, (vh - side) / 2, side, side, 0, 0, size, size);
      const text = await QRDecoder.decodeFrame(ctx.getImageData(0, 0, size, size));
      if (!this.running) return;
      if (text) { this.found(text); return; }
      if (++this.frame === 60) $('#scan-hint').textContent = 'Ne čita? Probaj „Fotografiši” — koristi pravu kameru telefona i makro';
    }
    setTimeout(() => requestAnimationFrame(() => this.loop()), 30);
  },
  async found(text) {
    if (!PURS_RE.test(text) && !/suf\.purs\.gov\.rs/i.test(text) && !parseForeign(text) && !parseIps(text)) {
      $('#scan-hint').textContent = 'Taj QR kod nije sa fiskalnog računa';
      setTimeout(() => this.loop(), 900);
      return;
    }
    $('.scan-frame').classList.add('hit');
    this.stop();
    await handleScanned(text);
  },
  stop() {
    this.running = false;
    if (this.stream) { this.stream.getTracks().forEach(t => t.stop()); this.stream = null; }
    $('#video').srcObject = null;
  },
  // Skenira se uvek makro kamerom, bez biranja. Nađe se jednom i zapamti (po id-u, a ako se id promeni — po nazivu).
  // Telefon koji nema izdvojenu makro kameru koristi podrazumevanu zadnju.
  async openMacro() {
    const res = { width: { ideal: 1920 }, height: { ideal: 1080 } };
    const open = id => navigator.mediaDevices.getUserMedia({ audio: false, video: id ? { ...res, deviceId: { exact: id } } : { ...res, facingMode: { ideal: 'environment' } } });
    if (settings.camMacro) {
      if (!settings.camId) return open('');
      try { return await open(settings.camId); } catch (e) { }
      const same = settings.camLabel && (await navigator.mediaDevices.enumerateDevices()).find(d => d.kind === 'videoinput' && d.label === settings.camLabel);
      if (same) { try { const st = await open(same.deviceId); settings.camId = same.deviceId; saveSettings(); return st; } catch (e) { } }
    }
    const first = await open('');   // daje dozvolu i nazive kamera
    const main = first.getVideoTracks()[0].getSettings().deviceId;
    first.getTracks().forEach(t => t.stop());   // mnogi telefoni ne daju dve kamere istovremeno
    const m = await this.findMacro(main);
    let st = null;
    if (m) { try { st = await open(m.deviceId); } catch (e) { } }
    if (st || !m) { settings.camMacro = true; settings.camId = m ? m.deviceId : ''; settings.camLabel = m ? m.label : ''; saveSettings(); }
    return st || open('');
  },
  // makro kamera: naziv sa „macro“, inače zadnja kamera bez autofokusa sa najmanjom rezolucijom (makro je obično 2 MP, fiksni fokus)
  // main = id glavne kamere (Android): ona se preskače, a kamera ranije izabrana umesto nje ima prednost
  async findMacro(main) {
    try {
      const all = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput' && !/front|user|prednj/i.test(d.label));
      const named = all.find(d => /macro|makro/i.test(d.label)); if (named) return named;
      if (all.length < 2) return null;
      const chosen = main && settings.camId && settings.camId !== main && all.find(d => d.deviceId === settings.camId); if (chosen) return chosen;
      const cur = this.stream && this.stream.getVideoTracks()[0].getSettings().deviceId;
      const cand = [];
      for (const d of all) {
        if (d.deviceId === main) continue;
        let caps = null;
        if (d.deviceId === cur) caps = this.stream.getVideoTracks()[0].getCapabilities();
        else { let st = null; try { st = await navigator.mediaDevices.getUserMedia({ audio: false, video: { deviceId: { exact: d.deviceId } } }); caps = st.getVideoTracks()[0].getCapabilities(); } catch (e) { } if (st) st.getTracks().forEach(t => t.stop()); }
        if (!caps) continue;
        const af = caps.focusMode && caps.focusMode.some(f => f === 'continuous' || f === 'single-shot');
        const w = caps.width && caps.width.max || 0;
        if (!af && w && w <= 2600) cand.push({ d, w });
      }
      cand.sort((a, b) => a.w - b.w);
      return cand.length ? cand[0].d : null;
    } catch (e) { return null; }
  },
  // sve zadnje kamere (glavna, ultra-wide/makro, tele...) — dugme ih menja redom
  async listCameras() {
    try {
      const all = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput');
      const back = all.filter(d => !/front|user|prednj/i.test(d.label));
      this.cams = back.length ? back : all;
    } catch (e) { this.cams = []; }
    $('#btn-cam').classList.toggle('hidden', this.cams.length < 2);
  },
  async switchCamera() {
    if (!this.cams || this.cams.length < 2) return;
    const curId = this.track && this.track.getSettings ? this.track.getSettings().deviceId : settings.camId;
    let i = this.cams.findIndex(c => c.deviceId === curId);
    i = (i + 1) % this.cams.length;
    settings.camId = this.cams[i].deviceId; settings.camLabel = this.cams[i].label || ''; settings.camChecked = true; saveSettings();
    this.stop();
    await this.start();
    toast(`Kamera ${i + 1} od ${this.cams.length}` + (this.cams[i].label ? ` (${this.cams[i].label})` : '') + ' — od sada se uvek koristi ova', 3000);
  },
  async focus() {   // dodir na sliku = ponovo izoštri
    if (!this.track) return;
    const caps = this.track.getCapabilities ? this.track.getCapabilities() : {};
    if (!caps.focusMode) return;
    try {
      if (caps.focusMode.includes('single-shot')) await this.track.applyConstraints({ advanced: [{ focusMode: 'single-shot' }] });
      if (caps.focusMode.includes('continuous')) setTimeout(() => this.track && this.track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => { }), 1500);
    } catch (e) { }
  },
  async toggleTorch() {
    if (!this.track) return;
    this.torch = !this.torch;
    try { await this.track.applyConstraints({ advanced: [{ torch: this.torch }] }); } catch (e) { this.torch = false; }
    $('#btn-torch').classList.toggle('on', this.torch);
  }
};

// QR iz slike (snimak ekrana, fotografija računa)
async function scanImageFile(file) {
  if (!file) return;
  const img = new Image();
  const url = URL.createObjectURL(file);
  img.src = url;
  try { await img.decode(); } catch (e) { toast('Ne mogu da otvorim sliku'); return; }
  toast('Tražim QR kod na slici…', 2500);
  const c = document.createElement('canvas'), ctx = c.getContext('2d', { willReadFrequently: true });
  let found = null;
  for (const max of [1200, 1800, 800, 2600]) {
    const k = Math.min(1, max / Math.max(img.width, img.height));
    c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    found = await QRDecoder.decodeAll(ctx.getImageData(0, 0, c.width, c.height));
    if (found) break;
    if (k === 1) break;
  }
  // QR je često mali deo fotografije: probaj i isečke iz sredine u punoj rezoluciji
  for (const part of [0.6, 0.4]) {
    if (found) break;
    const sw = img.width * part, sh = img.height * part, k = Math.min(1, 2000 / Math.max(sw, sh));
    c.width = Math.round(sw * k); c.height = Math.round(sh * k);
    ctx.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, 0, 0, c.width, c.height);
    found = await QRDecoder.decodeAll(ctx.getImageData(0, 0, c.width, c.height));
  }
  URL.revokeObjectURL(url);
  if (!found) {
    // QR nečitljiv → ponudi čitanje podataka za proveru (OCR) sa iste slike
    if (await dialog({ title: 'QR kod nije pročitan', text: 'Da pokušam da pročitam podatke sa dna računa (ПФР време, број рачуна, бројач, iznos) i proverim račun na PURS-u?', ok: 'Pročitaj podatke', cancel: 'Ne' })) {
      Scanner.stop(); show('list', false); renderList(); manualPurs(file);
    }
    return;
  }
  Scanner.stop();
  await handleScanned(found);
}

// ------------------------------------------------------------------ podešavanja / bekap
function renderSettings() {
  loadRows();
  let bi = {}; try { bi = JSON.parse(A.backupInfo ? A.backupInfo() : '{}'); } catch (e) { }
  if (document.activeElement !== $('#b-name')) $('#b-name').value = bi.name || 'fiskalni-racuni-bekap.json';
  const last = bi.ok ? fmtDate(new Date(bi.ok).toISOString()) : 'još nije urađen';
  $('#backup-info').innerHTML = `Sačuvanih računa: <b>${allRows.length}</b><br>` + (bi.set
    ? `Lokacija: <b>${esc(bi.gdrive ? 'Google Drive' : bi.local ? 'memorija telefona' : (bi.provider || 'izabrana'))}</b>${bi.file ? ' · ' + esc(bi.file) : ''}<br>
       Poslednji bekap: <b>${last}</b>${bi.dirty && !bi.err ? (A.isRoaming && A.isRoaming() ? ' · <span class="warn">čeka (roaming)</span>' : ' · čeka izmene…') : ''}${bi.err ? `<br><span class="warn">⚠ ${esc(bi.err)}</span>` : ''}`
    : '<span class="warn">Lokacija za bekap još nije izabrana.</span>');
  $('#b-loc').textContent = bi.set ? 'Promeni lokaciju / ime fajla…' : A.platform === 'ios' ? 'Izaberi folder za bekap…' : 'Izaberi lokaciju na Google Drive-u…';
  $('#b-now').classList.toggle('hidden', !bi.set);
  $('#s-latin').checked = !!settings.latin;
  markCountryLang();
  renderCatSettings();
  renderRecurringSettings();
  renderSftp();
}

// ---- SFTP (Linux server)
let sfAuth = 'password';
function renderSftp(keepInputs) {
  let s = {}; try { s = JSON.parse(A.sftpInfo ? A.sftpInfo() : '{}'); } catch (e) { }
  if (!keepInputs) {
    $('#sf-on').checked = !!s.on;
    $('#sf-host').value = s.host || ''; $('#sf-port').value = s.port || 22; $('#sf-user').value = s.user || '';
    $('#sf-path').value = s.path || 'bekap/fiskalni-racuni-bekap.json';
    $('#sf-pw').value = ''; $('#sf-pw').placeholder = s.hasPassword ? '•••••• (sačuvana — upiši samo za promenu)' : '';
    sfAuth = s.auth || 'password';
  }
  $('#sf-form').classList.toggle('hidden', !$('#sf-on').checked);
  $('#sf-auth-pw').classList.toggle('on', sfAuth === 'password'); $('#sf-auth-key').classList.toggle('on', sfAuth === 'key');
  $('#sf-pw-wrap').classList.toggle('hidden', sfAuth !== 'password'); $('#sf-key-wrap').classList.toggle('hidden', sfAuth !== 'key');
  $('#sf-pub').textContent = s.pubkey || '(ključ još nije napravljen)';
  $('#sf-genkey').textContent = s.pubkey ? 'Novi ključ' : 'Napravi ključ';
  $('#sf-copy').classList.toggle('hidden', !s.pubkey); $('#sf-sendkey').classList.toggle('hidden', !s.pubkey);
  $('#sf-forget').classList.toggle('hidden', !s.hostkey);
  const last = s.ok ? fmtDate(new Date(s.ok).toISOString()) : 'još nije urađen';
  $('#sftp-info').innerHTML = !s.on || !s.host ? 'Isključeno.' :
    `Server: <b>${esc(s.user)}@${esc(s.host)}</b>${s.port && s.port != 22 ? ':' + s.port : ''}<br>Poslednji bekap: <b>${last}</b>${s.dirty && !s.err ? ' · čeka izmene…' : ''}` +
    (s.hostkey ? `<br><small>Ključ servera: ${esc(s.hostkey)}</small>` : '') +
    (s.err ? `<br><span class="warn">⚠ ${esc(s.err)}</span>` : '');
}
function sftpCfg() {
  return { on: $('#sf-on').checked, host: $('#sf-host').value.trim(), port: parseInt($('#sf-port').value) || 22,
    user: $('#sf-user').value.trim(), path: $('#sf-path').value.trim(), auth: sfAuth, password: $('#sf-pw').value };
}
const authCmd = pub => `mkdir -p ~/.ssh && chmod 700 ~/.ssh && echo '${pub}' >> ~/.ssh/authorized_keys && chmod 600 ~/.ssh/authorized_keys`;

// ------------------------------------------------------------------ javni API za Android stranu
window.App = {
  back,
  handleScanned,
  scan() { if (current !== 'scan') Scanner.start(); },
  onFetched(id, ok, body) { const cb = fetchCbs[id]; delete fetchCbs[id]; if (cb) cb({ ok, body }); },
  onPause() { if (current === 'scan') { Scanner.stop(); show('list', false); stack.length = 0; renderList(); } },
  onSystemTheme() { applyTheme(); },
  onPursPage(u, h) { onPursPage(u, h); },
  onPursClosed() { },
  async askRoamingBackup(kb) {
    const yes = await dialog({ title: 'U roamingu si', text: `Ima novih podataka za bekap (oko ${kb} KB). Da li da napravim bekap sada preko mobilnog interneta u roamingu?\n\nAko izabereš „Kasnije”, bekap će se napraviti sam kad budeš na Wi-Fi-ju ili domaćoj mreži. Pitaću ponovo najranije za 2 sata.`, ok: 'Napravi bekap', cancel: 'Kasnije' });
    A.roamingAnswer(!!yes);
    if (yes) toast('Pravim bekap…');
  },
  onAutoBackup() { if (current === 'settings') renderSettings(); },
  onSftpDone(ok, msg) { toast(msg, ok ? 2500 : 5000); if (current === 'settings') renderSettings(); },
  onBackupDone(ok, msg) { toast(msg, 3000); if (ok) { settings.lastBackup = Date.now(); saveSettings(); renderSettings(); } },
  onImportDone(ok, msg) { toast(msg, 3500); renderSettings(); retryPending(); }
};

// ------------------------------------------------------------------ događaji
$('#btn-scan').onclick = () => Scanner.start();
$('#btn-scan-close').onclick = () => back();
$('#btn-torch').onclick = () => Scanner.toggleTorch();
$('#zoom').oninput = e => { try { Scanner.track.applyConstraints({ advanced: [{ zoom: +e.target.value }] }); } catch (x) { } };
$('#file').onchange = e => { scanImageFile(e.target.files[0]); e.target.value = ''; };
$('#photo').onchange = e => { scanImageFile(e.target.files[0]); e.target.value = ''; };
$('#btn-cam').onclick = () => Scanner.switchCamera();
$('#video').onclick = () => Scanner.focus();
$('#btn-nopurs').onclick = () => { Scanner.stop(); show('list', false); renderList(); manualPurs(); };
$('#btn-foreign').onclick = async () => {
  Scanner.stop(); show('list', false); renderList();
  // zemlja iz mobilne mreže (u romingu), inače poslednja birana
  let cc = 'HU'; try { cc = localStorage.getItem('lastForeignCc') || 'HU'; } catch (e) {}
  try { const n = A.networkCountry ? A.networkCountry() : ''; if (n && n !== 'RS' && COUNTRIES[n]) cc = n; } catch (e) {}
  const id = await editForeign({ cc, currency: (COUNTRIES[cc] || COUNTRIES.XX).cur });
  if (id != null) { stack.length = 0; stack.push('list'); openReceipt(id, false); if (!editForeign.dup) toast('Račun je sačuvan'); }
};
// trošak za koji nema fiskalnog računa: ručno unet „račun“ (url manual:…, bez stavki)
// url + m0: izmena postojećeg (kategorija, putovanje i ostalo što je kasnije dodato ostaje)
async function editExpense(url, m0) {
  const e0 = m0 || {}, cur0 = e0.currency || CUR(), amt0 = e0.origTotal != null ? e0.origTotal : e0.totalNum;
  const sel = (a, b) => a === b ? ' selected' : '';
  const html = `<h3>Trošak bez računa</h3>
    <label class="fld">Naziv — šta je plaćeno<input id="ex-shop" maxlength="80" value="${esc(e0.shop || '')}" placeholder="npr. pijaca, frizer, majstor…" autocomplete="off"></label>
    <div class="fld-row">
      <label class="fld" style="flex:2">Iznos<input id="ex-amt" inputmode="decimal" value="${amt0 ? String(amt0).replace('.', ',') : ''}" placeholder="0,00" autocomplete="off"></label>
      <label class="fld" style="flex:1">Valuta<select id="ex-cur">${[cur0].concat(CURRENCIES.filter(c => c !== cur0)).map(c => `<option>${c}</option>`).join('')}</select></label>
    </div>
    <label class="fld">Datum${datumPolje('ex-date', e0.time ? new Date(e0.time) : new Date())}</label>
    <label class="fld">Kategorija<select id="ex-cat"><option value="">— bez kategorije —</option>${Budget.cats().map(c => `<option value="${c.id}"${sel(c.id, e0.cat)}>${esc(c.name)}</option>`).join('')}</select></label>
    ${Trips.list().length ? `<label class="fld">Putovanje<select id="ex-trip"><option value="">— nije za putovanje —</option>${Trips.sorted().map(t => `<option value="${t.id}"${sel(t.id, e0.trip)}>✈ ${esc(t.name)}</option>`).join('')}</select></label>` : ''}
    <label class="fld">Komentar<textarea id="ex-note" rows="2" maxlength="500">${esc(e0.note || '')}</textarea></label>
    <div class="sheet-btns"><span></span><button class="btn" id="ex-cancel">Otkaži</button><button class="btn primary" id="ex-ok">Sačuvaj</button></div>`;
  const res = await openSheet(html, e => {
    const id = e.target.closest('button') && e.target.closest('button').id;
    if (id === 'ex-cancel') closeSheet(null);
    else if (id === 'ex-ok') {
      const amt = parseMoney($('#ex-amt').value);
      if (!(amt > 0)) { toast('Upiši iznos'); $('#ex-amt').focus(); return; }
      const date = citajDatum('ex-date');
      if (!date) { $('#ex-date').classList.add('fld-warn'); toast('Upiši datum kao dd.mm.gggg., npr. 02.10.2026.'); return; }
      closeSheet({ amt, date, cur: $('#ex-cur').value, shop: $('#ex-shop').value.trim(), cat: $('#ex-cat').value,
        trip: $('#ex-trip') ? $('#ex-trip').value : '', note: $('#ex-note').value.trim() });
    }
  });
  if (!res) return null;
  const now = new Date(), t = new Date(res.date + 'T12:00');
  if (e0.time && datumIso(new Date(e0.time)) === res.date) t.setTime(new Date(e0.time));   // isti dan: isto vreme
  else if (datumIso(now) === res.date) t.setHours(now.getHours(), now.getMinutes());   // danas: sadašnje vreme
  const meta = Object.assign({}, e0, { shop: res.shop || 'Trošak bez računa', time: t.toISOString(), manual: true, noReceipt: true, pending: false,
    cat: res.cat, catManual: !!res.cat, catAuto: false, note: res.note });
  if (res.trip) meta.trip = res.trip; else delete meta.trip;
  ['origTotal', 'currency', 'fxPending', 'rate', 'rateDate', 'rateVia'].forEach(k => delete meta[k]);
  if (res.cur === 'RSD') meta.totalNum = res.amt;
  else Object.assign(meta, { origTotal: res.amt, currency: res.cur, fxPending: true, totalNum: null });   // u dinare po kursu NBS tog dana
  const id = A.dbSave(url || 'manual:' + Date.now().toString(36), '', JSON.stringify(meta));
  if (meta.fxPending) { try { await convertReceipt(id); } catch (e) { } }
  return id;
}
$('#btn-expense').onclick = async () => {
  Scanner.stop(); show('list', false); renderList();
  const id = await editExpense();
  if (id != null) { stack.length = 0; stack.push('list'); openReceipt(id, false); toast('Trošak je sačuvan'); }
};
$('#btn-manual').onclick = async () => {
  Scanner.stop();
  const v = await dialog({ title: 'Unesi link sa računa', text: 'Nalepi link koji počinje sa https://suf.purs.gov.rs/v/?vl=', input: true, ok: 'Sačuvaj' });
  if (v) { if (!(await handleScanned(v))) Scanner.start(); }
  else if (current === 'scan') Scanner.start();
};
$('#btn-back').onclick = () => back();
$('#btn-back2').onclick = () => back();
function goTab(name) {
  stack.length = 0; if (name !== 'list') stack.push('list');
  if (name === 'list') { show('list', false); renderList(); }
  else if (name === 'settings') { show('settings', false); renderSettings(); $('.settings').scrollTop = 0; }
  else if (name === 'savings') { show('savings', false); renderSavings(); $('#sv-body').scrollTop = 0; }
  else { An.month = ymKey(new Date()); An.pi = null; An.sel = null; An.trip = null; An.food = null; show('analysis', false); renderAnalysis(); $('#an-body').scrollTop = 0; }
}
$('#tab-list').onclick = () => goTab('list');
$('#btn-settings').onclick = () => goTab('settings');
$('#x-xlsx').onclick = () => { try { const n = exportXlsx(); toast(`Izvezeno: ${n.racuni} računa, ${n.stavke} stavki`, 2500); } catch (e) { toast('Greška pri izvozu: ' + e.message, 4000); } };
$('#btn-analysis').onclick = () => goTab('analysis');
$('#tab-savings').onclick = () => goTab('savings');
$('#summary').onclick = e => { if (e.target.closest('.sum-amt, .sum-cmp')) goTab('analysis'); };
$('#btn-back3').onclick = () => back();
$('#sheet').onclick = e => { if (e.target.id === 'sheet') closeSheet(null); };
$('#cat-list').onclick = onCatSettingsClick;
$('#cat-add').onclick = () => { const c = Budget.addCat($('#cat-new').value); if (c) { $('#cat-new').value = ''; renderCatSettings(); toast('Dodata kategorija „' + c.name + '”'); } };
$('#list').onclick = e => { const it = e.target.closest('.item'); if (it) openReceipt(+it.dataset.id); };
let qTimer = 0;
$('#q').oninput = () => { clearTimeout(qTimer); qTimer = setTimeout(renderList, 180); };

$('#a-purs').onclick = () => { const r = JSON.parse(A.dbGet(openId)); if (!r) return; const m = JSON.parse(r.meta || '{}'); A.openExternal(m.foreign ? m.verifyUrl : r.url); };
$('#a-refresh').onclick = () => doRefresh(openId);
$('#a-print').onclick = () => printReceipt(openId);
$('#a-share').onclick = () => {
  const r = JSON.parse(A.dbGet(openId)); if (!r) return;
  const m = JSON.parse(r.meta || '{}');
  const body = r.journal ? r.journal.replace(QR_MARK, '[QR] ' + r.url) : r.url;
  A.shareText('Fiskalni račun ' + (m.number || ''), body + (r.journal ? '' : ''));
};
$('#a-delete').onclick = async () => {
  if (await dialog({ title: 'Obriši račun?', text: 'Račun će biti uklonjen sa telefona. (Ostaje u ranijim bekapima.)', ok: 'Obriši', danger: true })) {
    try { Recurring.onDeleted(JSON.parse(JSON.parse(A.dbGet(openId)).meta || '{}')); } catch (e) { }
    A.dbDelete(openId); toast('Račun je obrisan'); back();
  }
};
$('#sf-on').onchange = () => {
  renderSftp(true);
  if (!$('#sf-on').checked) { A.sftpSave(JSON.stringify(sftpCfg())); renderSftp(); }
};
$('#sf-auth-pw').onclick = () => { sfAuth = 'password'; renderSftp(true); };
$('#sf-auth-key').onclick = () => { sfAuth = 'key'; renderSftp(true); };
$('#sf-genkey').onclick = async () => {
  let s = {}; try { s = JSON.parse(A.sftpInfo()); } catch (e) { }
  if (s.pubkey && !(await dialog({ title: 'Napraviti novi ključ?', text: 'Stari ključ više neće raditi — novi javni ključ moraš ponovo da dodaš na server.', ok: 'Napravi' }))) return;
  const pub = A.sftpGenKey();
  if (pub.startsWith('ERR:')) { toast(pub.slice(4), 4000); return; }
  sfAuth = 'key'; renderSftp(true); toast('Ključ je napravljen — dodaj ga na server');
};
$('#sf-copy').onclick = () => { const s = JSON.parse(A.sftpInfo()); A.copyText(authCmd(s.pubkey)); toast('Komanda je kopirana — nalepi je u terminal na serveru', 3500); };
$('#sf-sendkey').onclick = () => { const s = JSON.parse(A.sftpInfo()); A.shareText('Javni ključ za Fiskalne račune', 'Na serveru pokreni:\n\n' + authCmd(s.pubkey) + '\n'); };
$('#sf-save').onclick = () => {
  const c = sftpCfg();
  if (!c.host || !c.user || !c.path) { toast('Upiši adresu servera, korisničko ime i putanju'); return; }
  const err = A.sftpSave(JSON.stringify(c));
  if (err) { toast('Greška: ' + err, 4000); return; }
  toast('Povezujem se sa serverom…'); renderSftp();
};
$('#sf-now').onclick = () => { A.sftpBackupNow(); toast('Šaljem bekap na server…'); };
$('#sf-restore').onclick = async () => {
  if (await dialog({ title: 'Vrati bekap sa servera?', text: 'Računi, kategorije i ušteđevina iz bekapa se dodaju postojećim; ništa se ne briše.', ok: 'Vrati' })) { A.sftpRestore(); toast('Preuzimam bekap sa servera…'); }
};
$('#sf-forget').onclick = async () => {
  if (await dialog({ title: 'Zaboraviti ključ servera?', text: 'Uradi ovo samo ako si reinstalirao server ili promenio adresu. Pri sledećem povezivanju upamtiće se novi ključ.', ok: 'Zaboravi', danger: true })) { A.sftpForgetHostKey(); renderSftp(true); renderSettings(); }
};
$('#b-loc').onclick = () => A.chooseBackupLocation($('#b-name').value);
$('#b-now').onclick = () => { A.backupNow(); toast('Pravim bekap…'); setTimeout(renderSettings, 2500); };
$('#b-import').onclick = () => A.importBackup();
$('#rec-add').onclick = async () => { await editRecurring(); renderRecurringSettings(); };
// zemlja (valuta) i jezik: u Podešavanjima i na prvom ekranu
function markCountryLang() {
  document.querySelectorAll('.cc-seg [data-cc]').forEach(b => b.classList.toggle('on', b.dataset.cc === Home.cc));
  document.querySelectorAll('.lang-seg [data-lang]').forEach(b => b.classList.toggle('on', b.dataset.lang === I18n.lang));
}
document.addEventListener('click', async e => {
  const c = e.target.closest('.cc-seg [data-cc]'), l = e.target.closest('.lang-seg [data-lang]');
  if (c && c.dataset.cc !== Home.cc) {
    await setCountry(c.dataset.cc); markCountryLang();
    toast(`${HOMES[Home.cc].flag} ${Home.cur}`); if (current === 'list') renderList(); else if (current === 'settings') renderSettings();
  } else if (l) { I18n.set(l.dataset.lang); markCountryLang(); }
});
$('#theme-seg').onclick = e => { const b = e.target.closest('[data-th]'); if (!b) return; settings.theme = b.dataset.th; saveSettings(); applyTheme(); };
$('#s-latin').onchange = e => { settings.latin = e.target.checked; saveSettings(); };
$('#dlg-ok').onclick = () => closeDlg(true);
$('#dlg-cancel').onclick = () => closeDlg(false);
window.addEventListener('resize', () => { if (current === 'receipt') fitPaper(); });

document.body.classList.add('tabs-on');
try { Budget.ensureAll(); } catch (e) { console.error(e); }
renderList();
// ponavljajući troškovi: upiši mesece koji su stigli (pri pokretanju i kad se aplikacija vrati u prvi plan)
const runRecurring = async () => { try { const n = await Recurring.generate(); if (n) { if (current === 'list') renderList(); toast(`Upisano ponavljajućih troškova: ${n}`, 3000); } } catch (e) { console.error(e); } };
setTimeout(runRecurring, 600);
// povratak u aplikaciju posle ponoći (npr. ostala otvorena od prošlog meseca): ponovo iscrtaj za današnji dan
let shownDay = new Date().toDateString();
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  runRecurring();
  const now = new Date(), d = now.toDateString(); if (d === shownDay) return;
  const oldK = ymKey(new Date(shownDay)); shownDay = d;
  try {
    if (current === 'list') renderList(); else syncWidget();
    if (current === 'analysis') { if (An.month === oldK) An.month = ymKey(now); renderAnalysis(); }
    else if (current === 'savings') renderSavings();
  } catch (e) { }
});
setTimeout(retryPending, 800);
// osnovna valuta nije dinar: kursevi za sve dane sa računima (jednom), pa ponovo nacrtaj
setTimeout(async () => { try { if (await preloadBaseRates() && current === 'list') renderList(); } catch (e) { } }, 1000);
setTimeout(async () => { try { if (await Fx.refreshLatest(Budget.savings().map(s => s.currency || 'RSD')) && current === 'list') renderList(); } catch (e) { } }, 1500);

// ako je aplikacija prošli put pala, prikaži zapis da može da se pošalje
setTimeout(async () => {
  const c = A.lastCrash ? A.lastCrash() : '';
  if (!c) return;
  if (await dialog({ title: 'Aplikacija je prošli put pala', text: 'Pošalji ovaj zapis da bi greška mogla da se ispravi:\n\n' + c.slice(0, 600) + '…', ok: 'Pošalji zapis', cancel: 'Zatvori' }))
    A.shareText('eXpenses – zapis o padu', c);
}, 1200);
