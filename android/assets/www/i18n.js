'use strict';
// ------------------------------------------------------------------ prevod interfejsa (srpski → engleski / albanski)
// Kod piše tekst na srpskom; ovaj sloj prevodi ono što se pojavi na ekranu (tekst, placeholder, title),
// pa nije trebalo menjati stotine mesta u kodu. Rečnici su u i18n-en.js i i18n-sq.js.
// Ključ rečnika je srpski tekst u kome su brojevi i nazivi meseci/dana zamenjeni sa {0}, {1}…;
// u prevodu se isti {n} vraćaju (redosled sme da se promeni). Šta nije u rečniku ostaje na srpskom.
// Elementi sa klasom „notr“ (i <pre> sa tekstom računa, polja za unos) se ne prevode.

const I18N = { en: {}, sq: {} };   // popunjavaju i18n-en.js / i18n-sq.js
const NAMES = {
  sr: { m: ['januar', 'februar', 'mart', 'april', 'maj', 'jun', 'jul', 'avgust', 'septembar', 'oktobar', 'novembar', 'decembar'],
        s: ['jan', 'feb', 'mar', 'apr', 'maj', 'jun', 'jul', 'avg', 'sep', 'okt', 'nov', 'dec'],
        d: ['Nedelja', 'Ponedeljak', 'Utorak', 'Sreda', 'Četvrtak', 'Petak', 'Subota'] },
  en: { m: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
        s: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
        d: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] },
  sq: { m: ['janar', 'shkurt', 'mars', 'prill', 'maj', 'qershor', 'korrik', 'gusht', 'shtator', 'tetor', 'nëntor', 'dhjetor'],
        s: ['jan', 'shk', 'mar', 'pri', 'maj', 'qer', 'kor', 'gus', 'sht', 'tet', 'nën', 'dhj'],
        d: ['E diel', 'E hënë', 'E martë', 'E mërkurë', 'E enjte', 'E premte', 'E shtunë'] },
};

const I18n = (() => {
  const kv = k => { try { return window.Android ? Android.kvGet(k) : localStorage.getItem('kv:' + k); } catch (e) { return ''; } };
  const kvSet = (k, v) => { try { if (window.Android) Android.kvSet(k, v); else localStorage.setItem('kv:' + k, v); } catch (e) { } };
  let lang = null;
  const get = () => {
    if (lang) return lang;
    const l = kv('lang'), cc = (kv('country') || 'RS').toUpperCase();
    return (lang = ['sr', 'en', 'sq'].includes(l) ? l : cc === 'AL' ? 'sq' : 'sr');
  };

  // srpski tekst → ključ + vrednosti ({0}, {1}…)
  const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const SR = NAMES.sr;
  const capF = s => s[0].toUpperCase() + s.slice(1);
  const nameRe = new RegExp('(?<![\\p{L}])(' + [...SR.m, ...SR.m.map(capF), ...SR.d].map(esc).join('|') + ')(?![\\p{L}])', 'gu');
  const numRe = /[−+-]?\d(?:[\d.,:]*\d)?/g;
  // brojevi, nazivi meseci/dana i oznake valuta postaju {0}, {1}… redom kako se javljaju u tekstu
  const CURS = 'RSD|EUR|ALL|USD|CHF|GBP|BAM|HUF|RON|MKD|CZK|PLN|SEK|NOK|DKK|CAD|AUD|JPY|CNY|TRY|RUB|HRK';
  const tokRe = new RegExp('(' + numRe.source + ')|' + nameRe.source + '|(?<![\\p{L}])(' + CURS + ')(?![\\p{L}])', 'gu');
  function keyOf(s) {
    const vals = []; let n = 0;
    const key = s.replace(tokRe, (x, num, name, cur) => {
      if (num) vals.push({ n: num });
      else if (cur) vals.push({ n: cur });
      else { const lw = x.toLowerCase(), mi = SR.m.indexOf(lw); vals.push(mi >= 0 ? { m: mi, cap: x[0] !== lw[0] } : { d: SR.d.indexOf(x) }); }
      return `{${n++}}`;
    });
    return { key, vals };
  }
  function valText(v, L) {
    if (v.n != null) return v.n;
    const T = NAMES[L] || NAMES.sr;
    if (v.m != null) { const x = T.m[v.m]; return v.cap ? capF(x) : x; }
    return T.d[v.d];
  }
  function tr(s, L) {
    L = L || get();
    if (L === 'sr' || !s) return s;
    const D = I18N[L]; if (!D) return s;
    const m = s.match(/^(\s*)([\s\S]*?)(\s*)$/), core = m[2];
    if (!core || !/\p{L}/u.test(core)) return s;
    if (D[core] != null) return m[1] + D[core] + m[3];
    const T = NAMES[L], si = NAMES.sr.s.indexOf(core);
    if (si >= 0) return m[1] + T.s[si] + m[3];   // kratki mesec na osi grafika
    const one = one1(core, L);
    if (one != null) return m[1] + one + m[3];
    // nema cele rečenice: prvo po rečenicama, pa delovi (posle „·“, „:“, „,“, „—“) — prevede se ono što se nađe
    let hit = false;
    const piece = p => { const x = one1(p, L); if (x != null) { hit = true; return x; }
      const q = splitParts(p);
      return q.length > 1 ? q.map(y => { const z = one1(y, L); if (z != null) { hit = true; return z; } return y; }).join(' ') : p; };
    const out = core.split(/(?<=[.?!])\s+(?=[\p{Lu}„(])/u).map(piece).join(' ');
    return hit ? m[1] + out + m[3] : s;
  }
  // deli na delove posle „·“, „:“, „,“, „;“, „—“ (i pre „ · “), ali ne unutar zagrada
  function splitParts(p) {
    const out = []; let cur = '', depth = 0;
    for (let i = 0; i < p.length; i++) {
      const c = p[i], nx = p[i + 1];
      if (c === '(') depth++; else if (c === ')') depth = Math.max(0, depth - 1);
      if (!depth && c === ' ' && (nx === '·' || nx === '—') && p[i + 2] === ' ' && cur) { out.push(cur); cur = ''; continue; }
      cur += c;
      if (!depth && /[·:,;—]/.test(c) && nx === ' ') { out.push(cur); cur = ''; i++; }
    }
    if (cur) out.push(cur);
    return out;
  }
  // jedan deo: tačno, pa sa {n}, pa bez interpunkcije na kraju
  function one1(p, L) {
    const D = I18N[L];
    if (D[p] != null) return D[p];
    const { key, vals } = keyOf(p);
    let t = D[key];
    if (t == null) {
      const mm = p.match(/^([\s\S]*?)([·:,;—.]+)$/);   // interpunkcija na kraju
      if (mm && mm[1]) { const x = one1(mm[1].trim(), L); return x == null ? null : x + mm[2]; }
      const pre = p.match(/^([^\p{L}\p{N}„(\s]+\s+)(\S[\s\S]*)$/u) || p.match(/^([^\p{L}\d„(]+)(\p{L}[\s\S]*)$/u);   // emoji/znak na početku: „📊 Troškovi“, „· 5 RSD …“
      if (pre) { const x = one1(pre[2], L); return x == null ? null : pre[1] + x; }
      const suf = p.match(/^([\s\S]*?\p{L})(\s*[^\p{L}\d)”]+)$/u);   // znak na kraju: „Detaljno ›“, „Namirnice ▾“
      if (suf) { const x = one1(suf[1], L); return x == null ? null : x + suf[2]; }
      return null;
    }
    return t.replace(/\{(\d+)\}/g, (_, i) => vals[+i] ? valText(vals[+i], L) : '');
  }

  // ---- prevod DOM-a
  const SKIP = 'script,style,pre,textarea,.notr,.paper,.receipt-paper';
  const orig = new WeakMap();   // čvor → srpski original (da promena jezika radi i nazad)
  const ATTRS = ['placeholder', 'title', 'aria-label'];
  function doText(n) {
    const p = n.parentElement; if (!p || p.closest(SKIP)) return;
    const cur = n.nodeValue, o = orig.get(n);
    const src = o && o.out === cur ? o.src : cur;   // ako je kod u međuvremenu upisao novi tekst, on je novi original
    const out = tr(src);
    if (out !== cur) n.nodeValue = out;
    orig.set(n, { src, out });
  }
  function doEl(el) {
    if (el.nodeType !== 1 || el.closest(SKIP)) return;
    for (const a of ATTRS) if (el.hasAttribute(a)) {
      const key = 'i18n' + a.replace(/-/g, ''), cur = el.getAttribute(a);
      const src = el.dataset[key + 'Out'] === cur ? el.dataset[key] : cur;
      const out = tr(src);
      el.dataset[key] = src; el.dataset[key + 'Out'] = out;
      if (out !== cur) el.setAttribute(a, out);
    }
  }
  function walk(root) {
    if (root.nodeType === 3) return doText(root);
    if (root.nodeType !== 1) return;
    if (root.closest(SKIP)) return;
    doEl(root);
    root.querySelectorAll('[placeholder],[title],[aria-label]').forEach(doEl);
    const it = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); let n;
    while ((n = it.nextNode())) doText(n);
  }
  let obs = null;
  function start() {
    if (obs || !document.body) return;
    obs = new MutationObserver(ms => {
      if (get() === 'sr' && !restoring) return;
      for (const m of ms) {
        if (m.type === 'characterData') doText(m.target);
        else if (m.type === 'attributes') doEl(m.target);
        else m.addedNodes.forEach(walk);
      }
    });
    obs.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
    walk(document.body);
  }
  let restoring = false;
  function set(l, fromCountry) {
    if (fromCountry && kv('lang')) return;   // korisnik je jezik već sam izabrao
    if (!fromCountry) kvSet('lang', l);
    lang = l;
    document.documentElement.lang = l;
    restoring = true; walk(document.body); restoring = false;
  }
  return { get lang() { return get(); }, t: (s, L) => tr(s, L), set, start, walk, keyOf };
})();
const tx = s => I18n.t(s);   // za tekst koji ne ide kroz ekran (obaveštenja, widget, Excel)
document.addEventListener('DOMContentLoaded', () => { document.documentElement.lang = I18n.lang; I18n.start(); });
if (document.readyState !== 'loading') { document.documentElement.lang = I18n.lang; I18n.start(); }
