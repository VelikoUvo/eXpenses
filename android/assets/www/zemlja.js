'use strict';
// ------------------------------------------------------------------ moja zemlja: osnovna valuta i jezik
// kv „country“ = RS | ME | AL (ulazi u bekap). Iznosi se u bazi i dalje čuvaju u dinarima (m.totalNum = RSD,
// kurs NBS na dan računa), a za prikaz i zbirove se preračunavaju u osnovnu valutu zemlje po kursu tog dana.
// Tako promena zemlje ne menja sačuvane podatke.

const HOMES = {
  RS: { cur: 'RSD', lang: 'sr', flag: '🇷🇸' },
  ME: { cur: 'EUR', lang: 'sr', flag: '🇲🇪' },
  AL: { cur: 'ALL', lang: 'sq', flag: '🇦🇱' },
};
const Home = {
  get cc() { const c = (A.kvGet('country') || 'RS').toUpperCase(); return HOMES[c] ? c : 'RS'; },
  get cur() { return HOMES[this.cc].cur; },
};
const CUR = () => Home.cur;
const FX_APPROX = { EUR: 117.2, ALL: 1.3 };   // samo dok kurs još nije preuzet (bez interneta)

// dinari → osnovna valuta, po kursu NBS na dan (ili najbliži raniji poznati)
function toBase(rsd, date) {
  const c = Home.cur;
  if (c === 'RSD' || !rsd) return rsd || 0;
  const r = Fx.sync(c, date) || Fx.last(c) || FX_APPROX[c];
  return rsd / r;
}
// iznos u bilo kojoj valuti → osnovna valuta (danas, ili na dan)
function curToBase(amount, cur, date) {
  cur = cur || 'RSD';
  if (cur === Home.cur) return amount;
  const rsd = cur === 'RSD' ? amount : amount * (Fx.sync(cur, date) || Fx.last(cur) || FX_APPROX[cur] || 0);
  return toBase(rsd, date);
}
// iznos računa u osnovnoj valuti (strani račun u domaćoj valuti: tačno originalni iznos)
function receiptBase(m, t) {
  if (m.nonFiscal) return 0;
  if (m.origTotal != null && m.currency && m.currency === Home.cur && Home.cur !== 'RSD') return m.refund ? -Math.abs(m.origTotal) : m.origTotal;
  return toBase(m.totalNum || 0, t);
}

// kursevi osnovne valute za sve dane sa računima (jednom; posle je sve u kešu)
let fxPreloading = null;
function preloadBaseRates() {
  if (Home.cur === 'RSD' || fxPreloading) return fxPreloading;
  fxPreloading = (async () => {
    loadRows();
    const days = [...new Set(allRows.map(r => { const d = rowTime(r); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); }))]
      .filter(t => !Fx.sync(Home.cur, new Date(t)));
    days.push(Date.now());
    let n = 0;
    for (const t of days) { try { if (await Fx.rate(Home.cur, new Date(t))) n++; } catch (e) { } }
    fxPreloading = null;
    return n;
  })();
  return fxPreloading;
}

// promena zemlje: budžeti i plan se preračunaju po današnjem kursu
async function setCountry(cc) {
  const old = Home.cur;
  A.kvSet('country', cc);
  if (typeof I18n !== 'undefined') I18n.set(HOMES[cc].lang, true);   // jezik odmah; kursevi mogu da potraju
  const neu = Home.cur;
  if (old !== neu) {
    await Fx.rate(old, Date.now()); await Fx.rate(neu, Date.now());
    const k = curToBase(1, old);   // 1 stara → nova
    const b = +(A.kvGet('monthBudget') || 0); if (b) A.kvSet('monthBudget', String(Math.round(b * k)));
    Budget.cats().forEach(c => { if (c.budget) Budget.setCatBudget(c.id, Math.round(c.budget * k)); });
    Plans.scale(k);
    await preloadBaseRates();
  }
}
