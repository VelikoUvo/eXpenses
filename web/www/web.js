// Web pregled: isti interfejs kao Android aplikacija, podaci iz bekapa koji telefon šalje na server.
// Samo za čitanje — izmene se prave na telefonu.
(function () {
  const B = window.__BACKUP || { items: [], data: {} };
  let seq = 0;
  const rows = (B.items || []).map(it => ({
    id: ++seq, url: it.url, journal: it.journal || '',
    meta: typeof it.meta === 'string' ? it.meta : JSON.stringify(it.meta || {}), created: it.created || 0
  }));
  const kv = {};
  for (const k in (B.data || {})) kv[k] = JSON.stringify(B.data[k]);
  const ro = () => { if (window.toast) toast('Web prikaz je samo za pregled — izmene radi na telefonu', 2800); };
  const cb = (id, ok, body) => setTimeout(() => window.App && App.onFetched(id, ok, body), 0);
  window.Android = {
    shareFile(name, mime, b64) { const b = Uint8Array.from(atob(b64), c => c.charCodeAt(0)), a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([b], { type: mime })); a.download = name; document.body.appendChild(a); a.click(); a.remove(); },
    dbList() {
      return JSON.stringify(rows.map(r => ({ id: r.id, url: r.url, meta: r.meta, created: r.created, hasJournal: !!r.journal }))
        .sort((a, b) => b.created - a.created));
    },
    dbGet(id) { const r = rows.find(x => x.id == id); return JSON.stringify(r || null); },
    dbFindByUrl(url) { const r = rows.find(x => x.url === url); return r ? r.id : -1; },
    dbSearch(q) {
      const l = q.toLowerCase(), c = (window.Budget ? q : q);
      return JSON.stringify(rows.filter(r => (r.journal + r.meta).toLowerCase().includes(l)).map(r => r.id));
    },
    // automatske dopune (npr. predlog kategorije) žive samo u memoriji stranice
    dbSave(url, journal, meta) {
      let r = rows.find(x => x.url === url);
      if (!r) { r = { id: ++seq, url, journal: '', meta: '{}', created: Date.now() }; rows.push(r); }
      if (journal) r.journal = journal; r.meta = meta; return r.id;
    },
    dbDelete() { ro(); },
    kvGet(k) { return kv[k] || ''; },
    kvSet(k, v) { kv[k] = v; },
    fetchUrl(url, id) { cb(id, false, 'web'); },
    fetchPost(u, b, c, id) { cb(id, false, 'web'); },
    openExternal(u) { window.open(u, '_blank', 'noopener'); },
    openMap(q) { window.open('https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(q), '_blank', 'noopener'); },
    shareText(t, x) { if (navigator.share) navigator.share({ title: t, text: x }).catch(() => { }); else { navigator.clipboard && navigator.clipboard.writeText(x); window.toast && toast('Kopirano'); } },
    copyText(t) { navigator.clipboard && navigator.clipboard.writeText(t); },
    printHtml(html, name) { const w = window.open('', '_blank'); if (w) { w.document.write(html); w.document.close(); w.document.title = name; setTimeout(() => w.print(), 400); } },
    vibrate() { }, toast(m) { window.toast && toast(m); },
    lastCrash() { return ''; }, isRoaming() { return false; },
    backupInfo() { return '{}'; }, sftpInfo() { return '{}'; }, backupNow: ro, sftpBackupNow: ro, sftpSave() { ro(); return ''; },
    sftpRestore: ro, sftpGenKey() { return 'ERR:samo na telefonu'; }, sftpForgetHostKey: ro, roamingAnswer() { },
    importBackup: ro, chooseBackupLocation: ro, pursOverlay: ro
  };
  window.__webInfo = { exported: B.exported, count: (B.items || []).length, mtime: window.__BACKUP_MTIME || 0 };
  document.documentElement.classList.add('web');
})();
