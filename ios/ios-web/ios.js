// eXpenses za iPhone: isti interfejs kao Android aplikacija.
// iPhone (WKWebView) ne dozvoljava da JS sinhrono dobije odgovor od Swift-a, a app.js očekuje
// sinhrone funkcije (dbList, kvGet…). Zato je cela baza ovde u memoriji: pri pokretanju je Swift
// ubaci kao window.__IOS_DB, a svaka izmena se odmah šalje Swift-u koji je upisuje u SQLite.
(function () {
  'use strict';
  const post = (op, o) => { try { webkit.messageHandlers.most.postMessage(Object.assign({ op }, o || {})); } catch (e) { } };
  const D = window.__IOS_DB || { rows: [], kv: {} };
  let rows = D.rows || [];
  const kv = D.kv || {};
  let seq = rows.reduce((m, r) => Math.max(m, r.id), 0);
  const byId = id => rows.find(r => r.id == id);
  const byUrl = url => rows.find(r => r.url === url);
  const app = (f, ...a) => setTimeout(() => { if (window.App && App[f]) App[f](...a); }, 0);
  const lang = () => kv.lang || 'sr';
  const tr = (sr, en, sq) => lang() === 'en' ? en : lang() === 'sq' ? sq : sr;

  // ---------------------------------------------------------------- bekap (fajl u iCloud Drive / Fajlovi)
  const bkLoad = () => { try { return JSON.parse(localStorage.getItem('ios-bk') || '{}'); } catch (e) { return {}; } };
  let bk = bkLoad();
  const bkSave = () => localStorage.setItem('ios-bk', JSON.stringify(bk));
  let bkTimer = 0;
  function markDirty() {
    bk.dirty = true; bkSave();
    clearTimeout(bkTimer); bkTimer = setTimeout(autoBackup, 8000);
  }
  function autoBackup() {
    clearTimeout(bkTimer);
    if (!bk.set || !bk.dirty) return;
    post('writeBackup', { json: exportJson(), name: bk.name || 'fiskalni-racuni-bekap.json' });
  }

  function stamp() {
    const d = new Date(), p = n => String(n).padStart(2, '0');
    return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes());
  }

  function exportJson() {
    const items = rows.slice().sort((a, b) => a.created - b.created).map(r => {
      let m = {}; try { m = JSON.parse(r.meta || '{}'); } catch (e) { }
      return { url: r.url, journal: r.journal || '', meta: m, created: r.created };
    });
    const data = {};
    for (const k in kv) { try { data[k] = JSON.parse(kv[k]); } catch (e) { } }
    const d = new Date(), z = -d.getTimezoneOffset(), p = n => String(n).padStart(2, '0');
    const exported = d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds()) +
      (z >= 0 ? '+' : '-') + p(Math.floor(Math.abs(z) / 60)) + p(Math.abs(z) % 60);
    return JSON.stringify({ app: 'fiskalni-racuni', version: 1, exported, count: items.length, items, data }, null, 1);
  }

  // ---------------------------------------------------------------- baza (ista pravila kao Db u MainActivity.java)
  function putRow(r) { post('put', { row: r }); }

  /** Kategorija koju je korisnik dodelio ne sme da nestane kad se račun ponovo preuzme. */
  function keepUserFields(old, meta) {
    try {
      const nw = JSON.parse(meta || '{}'), o = JSON.parse(old || '{}');
      for (const f of ['cat', 'catAuto', 'catManual', 'split', 'note', 'trip', 'tripOff']) if (!(f in nw) && f in o) nw[f] = o[f];
      return JSON.stringify(nw);
    } catch (e) { return meta; }
  }

  function upsert(url, journal, meta, created, keepExistingJournal, send) {
    let r = byUrl(url);
    if (r) {
      const hasJ = journal != null && journal.length > 0;
      if (!(keepExistingJournal && !hasJ)) r.meta = keepUserFields(r.meta, meta);
      if (hasJ) r.journal = journal;
      if (send) putRow(r);
      return r;
    }
    r = { id: ++seq, url, journal: journal || '', meta: meta || '{}', created: created || Date.now() };
    rows.push(r);
    if (send) putRow(r);
    return r;
  }

  function kvMerge(k, incoming) {
    const cur = kv[k];
    if (!cur) { kv[k] = JSON.stringify(incoming); return; }
    let c; try { c = JSON.parse(cur); } catch (e) { return; }
    if (Array.isArray(c) && Array.isArray(incoming)) {
      const ids = new Set(c.filter(o => o && typeof o === 'object').map(o => String(o.id)));
      incoming.forEach(o => { if (o && typeof o === 'object' && !ids.has(String(o.id))) c.push(o); });
      kv[k] = JSON.stringify(c);
    } else if (c && incoming && typeof c === 'object' && typeof incoming === 'object' && !Array.isArray(c) && !Array.isArray(incoming)) {
      for (const key in incoming) if (!(key in c)) c[key] = incoming[key];
      kv[k] = JSON.stringify(c);
    }
  }

  function importJson(txt) {
    const root = JSON.parse(txt);
    if (root.app !== 'fiskalni-racuni') throw new Error(tr('nije bekap ove aplikacije', 'not a backup of this app', 'nuk është kopje e këtij aplikacioni'));
    let n = 0;
    const changed = new Set();
    for (const o of root.items || []) {
      if (!o || !o.url) continue;
      const meta = o.meta == null ? '{}' : typeof o.meta === 'string' ? o.meta : JSON.stringify(o.meta);
      changed.add(upsert(o.url, o.journal || '', meta, o.created || Date.now(), true, false));
      n++;
    }
    const data = root.data || {};
    for (const k in data) kvMerge(k, data[k]);
    post('bulk', { rows: [...changed], kv });
    return n;
  }

  // ---- pretraga bez obzira na pismo, kvačice i veličinu slova (kao searchHits u Javi)
  const CY = [['љ', 'lj'], ['њ', 'nj'], ['џ', 'dz'], ['ђ', 'dj'], ['ћ', 'c'], ['ч', 'c'], ['ш', 's'], ['ж', 'z'], ['đ', 'dj'],
    ['а', 'a'], ['б', 'b'], ['в', 'v'], ['г', 'g'], ['д', 'd'], ['е', 'e'], ['з', 'z'], ['и', 'i'], ['ј', 'j'], ['к', 'k'], ['л', 'l'], ['м', 'm'],
    ['н', 'n'], ['о', 'o'], ['п', 'p'], ['р', 'r'], ['с', 's'], ['т', 't'], ['у', 'u'], ['ф', 'f'], ['х', 'h'], ['ц', 'c']];
  function norm(s) {
    if (!s) return '';
    let t = String(s).toLowerCase();
    for (const [a, b] of CY) t = t.split(a).join(b);
    t = t.normalize('NFD').replace(/\p{M}+/gu, '');
    return t.replace(/[^a-z0-9]+/g, ' ').trim();
  }
  function metaText(meta) {
    let b = '';
    try {
      const m = JSON.parse(meta || '{}');
      for (const k of ['shop', 'company', 'address', 'city', 'pursAddress', 'pursCity', 'country', 'note', 'number', 'pib'])
        if (k in m) b += String(m[k] == null ? '' : m[k]) + '\n';
      if (Array.isArray(m.items)) m.items.forEach(o => { if (o) b += String(o.name || '') + '\n'; });
    } catch (e) { }
    return b;
  }
  const searchCache = new Map();
  function searchHits(q) {
    const nq = norm(q), out = [];
    if (!nq) return out;
    const words = nq.split(' ');
    for (const r of rows) {
      const j = r.journal || '', mt = metaText(r.meta), sig = j.length + ':' + mt;
      let c = searchCache.get(r.id), all;
      if (c && c[0] === sig) all = c[1];
      else { all = ' ' + norm(mt.replace(/\n/g, ' ')) + ' ' + norm(j) + ' '; searchCache.set(r.id, [sig, all]); }
      if (!words.every(w => all.includes(w))) continue;
      let best = '', bestN = 0;
      for (const line of (mt + '\n' + j).split('\n')) {
        const nl = norm(line); if (!nl) continue;
        const n = words.filter(w => nl.includes(w)).length;
        if (n > bestN) { bestN = n; best = line.trim().replace(/\s{2,}/g, '  '); }
      }
      out.push({ id: r.id, hit: best.length > 90 ? best.slice(0, 90) : best });
    }
    return out;
  }

  // ---------------------------------------------------------------- most: isti nazivi kao window.Android
  const cbFetched = (id, ok, body) => app('onFetched', id, ok, body);
  window.Android = {
    platform: 'ios',
    dbList() {
      return JSON.stringify(rows.map(r => ({ id: r.id, url: r.url, meta: r.meta || '{}', created: r.created, hasJournal: !!r.journal }))
        .sort((a, b) => b.created - a.created));
    },
    dbGet(id) { const r = byId(id); return JSON.stringify(r ? { id: r.id, url: r.url, journal: r.journal || '', meta: r.meta || '{}', created: r.created } : null); },
    dbFindByUrl(url) { const r = byUrl(url); return r ? r.id : -1; },
    dbSearch(q) { return JSON.stringify(searchHits(q).map(h => h.id)); },
    dbSearchHits(q) { return JSON.stringify(searchHits(q)); },
    dbSave(url, journal, meta) { const r = upsert(url, journal, meta, Date.now(), false, true); markDirty(); return r.id; },
    dbDelete(id) { rows = rows.filter(r => r.id != id); searchCache.delete(id); post('del', { id: Number(id) }); markDirty(); },
    kvGet(k) { return kv[k] || ''; },
    kvSet(k, v) { kv[k] = String(v); post('kv', { k, v: String(v) }); markDirty(); },

    fetchUrl(url, id) { post('fetch', { url, id }); },
    fetchPost(url, body, ct, id) { post('fetch', { url, id, body, ct }); },
    fetchRendered(url, id) { post('fetchRendered', { url, id }); },
    pursOverlay(url, fill) { post('purs', { url, fill }); },

    backupInfo() {
      return JSON.stringify({ set: !!bk.set, name: bk.name || 'fiskalni-racuni-bekap.json', ok: bk.ok || 0, err: bk.err || '',
        dirty: !!bk.dirty, provider: bk.provider || '', file: bk.file || '' });
    },
    chooseBackupLocation(name) {
      name = String(name || '').trim().replace(/[\\/:*?"<>|]/g, '_') || 'fiskalni-racuni-bekap.json';
      if (!/\.json$/i.test(name)) name += '.json';
      bk.name = name; bkSave();
      post('chooseFolder', {});
    },
    pickExistingBackup() { post('chooseFolder', {}); },
    sendInitialBackup() { Android.shareBackup(); },
    backupNow() { if (bk.set) { bk.dirty = true; autoBackup(); } },
    exportBackup() { post('exportFile', { json: exportJson(), name: 'fiskalni-racuni-' + stamp() + '.json' }); },
    shareBackup() { post('shareFile', { name: 'fiskalni-racuni-' + stamp() + '.json', mime: 'application/json', text: exportJson() }); },
    importBackup() { post('importFile', {}); },
    roamingAnswer() { }, isRoaming() { return false; }, networkCountry() { return ''; },

    // SFTP za sada samo na Androidu (deo je sakriven u ios.css)
    sftpInfo() { return '{}'; }, sftpSave() { return tr('SFTP bekap još ne radi na iPhone-u', 'SFTP backup does not work on iPhone yet', 'Kopja SFTP nuk punon ende në iPhone'); },
    sftpBackupNow() { }, sftpRestore() { }, sftpGenKey() { return 'ERR:iPhone'; }, sftpForgetHostKey() { },

    setWidget() { },
    setReminders(json) { post('reminders', { json }); },
    notifyNow(id, title, text) { post('notify', { id: String(id), title, text }); },
    askNotifications() { post('askNotifications', {}); },

    shareFile(name, mime, b64) { post('shareFile', { name, mime, b64 }); },
    shareText(title, text) { post('shareText', { title, text }); },
    copyText(t) { post('copy', { text: t }); },
    printHtml(html, name) { post('print', { html, name }); },
    openExternal(url) { post('open', { url }); },
    openMap(q) { post('open', { url: 'https://maps.apple.com/?q=' + encodeURIComponent(q) }); },
    toast(m) { if (window.toast) window.toast(m); },
    vibrate() { post('vibrate', {}); },
    setBars(status, nav, dark) { post('bars', { status, nav, dark: !!dark }); },
    lastCrash() { return ''; }
  };

  // ---------------------------------------------------------------- pozivi iz Swift-a
  window.__IOS = {
    fetched: cbFetched,
    pursPage: (u, h) => app('onPursPage', u, h),
    pursClosed: () => app('onPursClosed'),
    scanUrl: u => app('handleScanned', u),
    scan: () => app('scan'),
    back: () => (window.App && App.back ? App.back() : false),
    pause() { if (window.App && App.onPause) App.onPause(); if (bk.dirty) autoBackup(); },
    folderChosen(provider) {   // izabran folder: odmah upiši bekap
      bk.set = true; bk.provider = provider || ''; bk.err = ''; bk.dirty = true; bkSave(); autoBackup();
    },
    backupWritten(ok, err, file) {
      if (ok) { bk.ok = Date.now(); bk.err = ''; bk.dirty = false; bk.file = file || bk.name; }
      else { bk.err = err || tr('greška', 'error', 'gabim'); }
      bkSave(); app('onAutoBackup');
    },
    backupDone: (ok, msg) => app('onBackupDone', ok, msg),
    importText(txt) {
      try { const n = importJson(txt); markDirty(); app('onImportDone', true, tr('Vraćeno računa: ', 'Restored receipts: ', 'Fatura të rikthyera: ') + n); }
      catch (e) { app('onImportDone', false, tr('Neispravan bekap: ', 'Invalid backup: ', 'Kopje e pavlefshme: ') + e.message); }
    }
  };

  // tema telefona se promenila (kao onConfigurationChanged na Androidu)
  try { matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => app('onSystemTheme')); } catch (e) { }

  document.documentElement.classList.add('ios');
  // tekstovi koji na Androidu pominju Google Drive (pre prevoda: i18n kreće na DOMContentLoaded)
  document.addEventListener('DOMContentLoaded', () => {
    const card = document.getElementById('b-loc') && document.getElementById('b-loc').closest('.card');
    if (card) {
      const h = card.querySelector('h2'), hint = card.querySelector('.hint');
      if (h) h.textContent = 'Automatski bekap u iCloud Drive';
      if (hint) hint.textContent = 'Izaberi folder (npr. iCloud Drive → eXpenses). Posle toga se bekap sam ažurira posle svake izmene — uvek u isti fajl u tom folderu.';
    }
    const imp = document.querySelector('#b-import + .hint');
    if (imp) imp.innerHTML = 'Izaberi ranije sačuvan <code>.json</code> bekap (npr. iz iCloud Drive-a ili sa Androida). Postojeći računi ostaju, novi se dodaju.';
    const sum = document.querySelector('#set-adv summary small');
    if (sum) sum.textContent = 'vraćanje iz bekapa';
  }, { once: true });
})();
