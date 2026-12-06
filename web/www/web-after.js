// posle učitavanja: podaci o bekapu i automatsko osvežavanje kad telefon pošalje novi
(function () {
  const I = window.__webInfo || {};
  const when = I.exported ? fmtDate(new Date(I.exported).toISOString()) : 'nepoznato';
  const head = document.querySelector('.home-head');
  if (head) head.insertAdjacentHTML('afterend', `<div class="web-info">Podaci sa telefona: <b>${when}</b> · ${I.count} računa</div>`);
  const t = document.getElementById('web-card-text');
  if (t) t.innerHTML = `Ovo je pregled podataka iz bekapa koji telefon šalje na server. Poslednji bekap: <b>${when}</b>, računa: <b>${I.count}</b>.<br>Stranica se sama osvežava kad stigne novi bekap. Skeniranje i izmene radiš na telefonu.`;
  let mt = I.mtime;
  setInterval(() => {
    fetch('api/mtime', { cache: 'no-store' }).then(r => r.json()).then(j => {
      if (mt && j.mtime && j.mtime !== mt && !document.querySelector('.sheet:not(.hidden)')) location.reload();
      mt = mt || j.mtime;
    }).catch(() => { });
  }, 30000);
})();
