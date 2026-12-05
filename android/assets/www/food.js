'use strict';
// ------------------------------------------------------------------ ishrana: stavke sa računa razvrstane u grupe namirnica
// Računa se udeo NOVCA potrošenog na hranu (ne kalorija). Srpski računi: stavke iz žurnala (PURS);
// strani: m.items (sa poreskog sajta ili pročitane sa fotografije). Ručne dodele: kv 'foodMap' { normalizovan naziv: grupa }.

const FOOD_GROUPS = [
  ['povrce', 'Voće i povrće', '#2f9e44', '🥦'],
  ['meso', 'Meso, riba, jaja', '#c92a2a', '🍗'],
  ['mlecno', 'Mleko, sir, jogurt', '#4dabf7', '🧀'],
  ['hleb', 'Hleb, testenina, žitarice', '#e8a33d', '🍞'],
  ['suho', 'Suhomesnato', '#e8590c', '🥓'],
  ['gotovo', 'Gotova jela i brza hrana', '#9c36b5', '🍔'],
  ['slatko', 'Slatkiši i grickalice', '#f06595', '🍫'],
  ['ulja', 'Ulja, orašasti, začini', '#868e96', '🥜'],
  ['voda', 'Voda, kafa, čaj', '#15aabf', '💧'],
  ['pice', 'Sokovi i zaslađena pića', '#ff8787', '🥤'],
  ['alkohol', 'Alkohol', '#5f3dc4', '🍷'],
];
const FOOD_OTHER = ['ostalo', 'Nerazvrstano', '#ced4da', '❔'];
const NONFOOD = 'nehrana';
const foodGroup = id => FOOD_GROUPS.find(g => g[0] === id) || (id === NONFOOD ? [NONFOOD, 'Nije hrana', '#adb5bd', '🧴'] : FOOD_OTHER);

const FOOD_CYR = { 'а':'a','б':'b','в':'v','г':'g','д':'d','ђ':'dj','е':'e','ж':'z','з':'z','и':'i','ј':'j','к':'k','л':'l','љ':'lj','м':'m','н':'n','њ':'nj','о':'o','п':'p','р':'r','с':'s','т':'t','ћ':'c','у':'u','ф':'f','х':'h','ц':'c','ч':'c','џ':'dz','ш':'s' };
function foodNorm(s) {
  return String(s || '').toLowerCase().replace(/[а-яђјљњћџ]/g, ch => FOOD_CYR[ch] || ch)
    .normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'dj')
    .replace(/[^a-z0-9%]+/g, ' ').replace(/\s+/g, ' ').trim();
}

// pravila po redu — prvo pogađanje pobeđuje (specifično pre opšteg)
const FOOD_RULES = [
  [NONFOOD, /\b(kes[aeiu]|kesica|sacos|punga|ecotax|garanti|ambalaz|povratn|depozit|deterdz|omeksiv|sampon|sapun|tus gel|gel za tus|pasta za zub|cetkic|toalet|papirn|salvet|maramic|pelen|ulosc|brijac|dezodor|perna|jastuk|baterij|sijalic|detergent|hartie|servetel|scutec|odorizant|lavet|sundjer|folij|vrec|cigar|duvan|tigar|marlboro|aluminijum|kozmet|sredstvo za|osvezivac|ces\b|krpa|rukavic|kese)/],
  ['alkohol', /\b(birr|birra|vere|raki|konjak|pivo|piva|beer|bere|vino|vin|wine|rakij|viski|whisk|votk|vodka|dzin|gin|rum|liker|jager|pelinkov|sampanj|prosecco|lav|jelen|zajecar|tuborg|heineken|ursus|ciuc|timisoreana|stella|corona|aperol|martini|tuica|palinc|vinjak|konjak|cognac|niksicko|carlsberg|amstel|staropramen|budweiser|kozel)\b/],
  ['povrce', /((sok|suc|bautur|napitak|juice)\w*\s+(od\s+|de\s+|din\s+)?(paradajz|rosii|tomat|sargarep|morcov|cvekl|povrc|legume)|paradajz sok|sok paradajz|tomato juice)/],
  ['pice', /(ledeni caj|ice ?tea|nestea|fuze ?tea|ceai rece|energ|red bull|monster|guarana|3 ?u ?1|2 ?u ?1|3 ?in ?1)/],
  ['slatko', /(desert|puding|rom sandvis|\brom\b|milk burger|pofticios|ferrero|nutella|kinder|milka|biskrem|oreo|sladoled|inghetat|cokolad|ciocolat|chocolate|plazma|jaffa|munchmallow|eurokrem|bananic|snickers|twix|bounty|kitkat|raffaello|rafaelo|haribo|toblerone|lindt|merci|napolitank|napolitan|wafer|vafl|vafe|gogoas|krofn|\bkrof)/],
  ['gotovo', /(english muffin|chees\.? ?vita|cheeseburger|big ?mac|mcchicken|mcnugget|mcmenu|whopper|tortilla|sand\.? ?curc|hamburger|kroasan sa|pizza)/],
  ['suho', /(sallam|proshut|suxhuk|mesna salata|salata (de )?carne|salata carne|salam|kobasic|virsl|hrenovk|sunk|slanin|bacon|prsut|pecenic|cajna|kulen|pastet|cabanos|kabanos|chorizo|carnat|crenvurst|parizer|babic|mortadel|sunca|\bpate\b|pastrama|kremvursl|cvarc|naresc|antricot|antrerig|kranjsk|leberwurst|pepperoni|dimljen|suvo meso|budjola|pancet|kare\b)/],
  ['gotovo', /(byrek|sufllaq|sendvic|sandvic|sandwich|sandvis|\bsand\b|burger|pizza|\bpica\b|picet|wrap|tortilj|gotovo jelo|obrok|lasagn|musak|sarma|gulas|ciorba|supa|corba|snitel|spaghete cu|risotto|piure|kebab|giros|gyros|hot ?dog|english muffin|kroket|pomfrit|cartofi prajiti|nuggets|bulz|meniu|burek|\bpita\b|pljeskavica u|cevapi u|porcija|tost)/],
  ['voda', /\b(uje|ujë|lajthiza|tepelena|glina|voda|vode|apa|mineraln|kisel|rosa|knjaz|jamnica|aqua|caj|ceai|kafa|kafe|cafea|coffee|espresso|espr|cappuccino|kapucin|matcha|nescafe|jacobs|doncafe|grand kafa|bambi kafa|tea)\w*/],
  ['pice', /\b(sok|sokov|suc|nektar|limunad|limonad|latte|macchiato|coca|cola|pepsi|fanta|sprite|schweppes|cockta|bautur|napitak|aloe|smoothie|tonik|cedevit|cedjen|ceđen|fresh|cips? juice|juice|orangina|next|nectar)\w*/],
  ['mlecno', /(mlijek|qumesht|djath|\bkos\b|gjize|gjalp|ajk|mlek|mleko|jogurt|kefir|\bsir\b|sirni|sirevi|kackav|kajmak|pavlak|mileram|maslac|surutk|actim|activia|\blapte|\blapt\b|iaurt|branz|cascaval|smantan|\bsmant|\bunt\b|burrata|mozzarel|\bfeta\b|babybel|telemea|\bsana\b|mascarpone|ricotta|gauda|gouda|edamer|trapist|emental|parmez|parmig|cheddar|tyro|cheese|cheesupers|zdenka|frisca|smetana|caimac|imlek|hochland|kalinka|artesana|muller|danone|zott|milbona|pilos|ab mleko|moja kravica|meggle|president)/],
  ['meso', /(\bmish|\bpule|\bvic|\bderr|qengj|peshk|\bveze\b|fructe de mare|plodovi mora|piletin|pilec|pilet|\bpui\b|\bpiept|batak|krilc|junet|junec|govedj|goved|svinj|\bporc|\bvita\b|vitel|mleven|carne tocat|cevap|pljeskav|pleskav|snicl|\briba\b|\bribe\b|tuna|\bton\b|losos|somon|oslic|pastrmk|skus|sardin|skamp|kozic|\bpeste|\bcrap|\bjaj|\boua\b|curcan|curcin|cufte|\bmici\b|\bfile\b|filet|biftek|rebar|teletin|jagnjet|\bmeso|\bcarne)/],
  ['ulja', /(\bvaj\b|\bkripe|sheqer|ereza|uthull|\bulje|\bulei|maslinov|\bsirce|\botet|\bsenf|mustar|kecap|ketchup|majonez|maionez|\bso\b|\bsare\b|secer|zahar|zacin|biber|piper|vegeta|bujon|\bmed\b|miere|\borah|orasi|\bnuci\b|badem|migdal|lesnik|alune|kikirik|arahid|indijsk|caju|pistac|semenk|seminte|susam|chia|suvo grozdj|stafide|urme|kokos|brasno|faina|kvasac|drojdie|prasak za|sos\b|\bsos|pesto|kecap)/],
  ['povrce', /(fruta|perime|\bmolle|dardh|portokall|\brrush|domate|kastravec|patate|\bqepe|hudhe|spinaq|karrot|\bspec|\bbostan|jabuk|banan|krusk|grozdj|pomorandz|narandz|mandarin|limun|grejp|kivi|ananas|jagod|malin|borovnic|tresnj|visnj|kajsij|bresk|nektarin|sljiv|lubenic|dinj|smokv|\bnar\b|avokado|avocado|paradajz|krastav|kornison|paprik|\bluk\b|praziluk|krompir|batat|sargarep|cvekl|kupus|kelj|karfiol|brokol|spanac|blitv|zelena salata|tikvic|patlidzan|pecurk|sampinjon|bundev|rotkv|celer|persun|mirodij|bosiljak|grasak|boranij|pasulj|socivo|leblebij|slanutak|\bmere\b|\bmar\b|\bpere\b|strugur|portocal|lamai|rosii|castravet|ardei|ceapa|usturoi|cartof|morcov|varza|conopid|broccoli|dovl|ciuperc|vinete|salata verde|legume|fructe|fasole|mazare|\bnaut\b|linte|zucchini|rucol|rukol|cherry|voce|povrc|salat\b|zelen)/],
  ['hleb', /(hljeb|\bbuke|\boriz|\bmiell|hleb|pecivo|kifl|lepinj|perec|zemick|bagel|baget|\btost|dvopek|kreker|grisin|stapic|\bpaine|chifl|covrig|baghet|testenin|spaget|spaghet|makaron|\bpasta\b|\bpaste\b|fusil|penne|njok|rezanc|pirinac|\borez|ovsen|ovas|musli|muesli|zitaric|cereale|fulgi|kornfleks|corn flakes|palent|kukuruzn|\bgriz|integraln|tortil|lavas|pogac|saratele|clatite|clati|palacink|muffin|kroasan|croissant|lisnat|placint|merdenea|kiflic)/],
  ['slatko', /(cokollat|biskot|embelsir|akullore|keks|biskvit|biscuit|bombon|bomboan|lizalic|zvak|cips|chips|grickal|flips|kokice|popcorn|torta|kolac|prajitur|\bkrem\b|marmelad|dzem|\bgem\b|baton|halva|ratluk|lokum|pufulet|snack|pringles|\blays\b|\bchio\b|\btuc\b|smoki|bananica|negro|bajadera|leibniz|corny|medenjak|vanil|cokoladn)/],
];

const Food = (() => {
  let map = null;
  const userMap = () => {
    if (!map) {
      try { map = JSON.parse(A.kvGet('foodMap') || '{}'); } catch (e) { map = {}; }
      // ranije je postojala jedna grupa „Bezalkoholna pića”; voda, kafa i čaj sada imaju svoju
      if (!map.__v2) { const vre = FOOD_RULES.find(r => r[0] === 'voda')[1]; for (const k in map) if (map[k] === 'pice' && vre.test(k)) map[k] = 'voda'; map.__v2 = 1; try { A.kvSet('foodMap', JSON.stringify(map)); } catch (e) { } }
    }
    return map;
  };
  function classify(name) {
    const n = foodNorm(name);
    if (!n) return FOOD_OTHER[0];
    const u = userMap()[n]; if (u) return u;
    for (const [g, re] of FOOD_RULES) if (re.test(n)) return g;
    return FOOD_OTHER[0];
  }
  function assign(name, g) { userMap()[foodNorm(name)] = g; A.kvSet('foodMap', JSON.stringify(map)); }

  // stavke računa u RSD (srazmerno iznosu računa — tako su uračunati i popusti i kurs)
  const cache = new Map();
  function items(r) {
    if (!r || !r.m || r.m.nonFiscal) return [];
    const key = r.id + ':' + (r.m.totalNum || 0) + ':' + (r.m.noReceipt ? r.m.shop : '') + ':' + (r.hasJournal ? 1 : 0) + ':' + ((r.m.items || []).length) + ':' + (r.m.cat || '') + ':' + JSON.stringify(r.m.split && r.m.split.items || null);
    if (cache.has(key)) return cache.get(key);
    let raw = [];
    if (r.m.items && r.m.items.length) raw = r.m.items;
    else if (r.m.noReceipt && r.m.shop) raw = [{ name: r.m.shop, total: Math.abs(r.m.totalNum || r.m.origTotal || 0) }];   // trošak bez računa: naziv = jedan artikal
    else if (r.hasJournal) { try { raw = parseItems(JSON.parse(A.dbGet(r.id)).journal); } catch (e) { raw = []; } }
    const goods = raw.map((it, i) => ({ it, i })).filter(x => x.it.name !== 'Popust');
    const sum = raw.reduce((a, it) => a + (+it.total || 0), 0), gsum = goods.reduce((a, x) => a + (+x.it.total || 0), 0);
    const total = rowAmount(r), k = sum > 0 && gsum > 0 && total ? (total / gsum) : 0;
    // kategorija stavke: iz podele računa po artiklima, inače glavna kategorija računa
    const sp = r.m.split, main = r.m.cat && Budget.cat(r.m.cat) ? r.m.cat : '';
    const out = goods.filter(x => x.it.total > 0).map(({ it, i }) => {
      const q = +it.qty > 0 ? +it.qty : null;
      let cat = sp && sp.items && sp.items[i] != null ? sp.items[i] : main; if (cat && !Budget.cat(cat)) cat = '';
      let g = classify(it.name);
      if (g === FOOD_OTHER[0] && cat === 'restorani') g = 'gotovo';   // nepoznato jelo iz restorana = gotovo jelo
      return { name: it.name, rsd: it.total * k, g, qty: q, unit: q ? it.total * k / q : null, cat };
    });
    cache.set(key, out); return out;
  }

  // zbir po grupama za skup računa
  // u ishranu ulaze samo stavke iz kategorija Namirnice i Restorani (i nerazvrstane stavke koje su prepoznate kao hrana)
  const FOOD_CATS = ['namirnice', 'restorani'];
  const isFoodLine = it => FOOD_CATS.includes(it.cat) || (!it.cat && it.g !== NONFOOD && it.g !== FOOD_OTHER[0]);
  function stats(rows) {
    const g = {}, names = {}; let food = 0, nonfood = 0, nRec = 0, noItems = 0;
    for (const r of rows) {
      const all = items(r);
      if (!all.length) { if (FOOD_CATS.includes(r.m.cat)) noItems++; continue; }
      const its = all.filter(isFoodLine);
      if (!its.length) continue;
      nRec++;
      for (const it of its) {
        if (it.g === NONFOOD) { nonfood += it.rsd; continue; }
        food += it.rsd; g[it.g] = (g[it.g] || 0) + it.rsd;
        const nm = (names[it.g] || (names[it.g] = {})), key = it.name.replace(/\s+/g, ' ').trim().slice(0, 40);
        const o = nm[key] || (nm[key] = { rsd: 0, n: 0 }); o.rsd += it.rsd; o.n++;
      }
    }
    return { g, names, food, nonfood, nRec, noItems };
  }
  return { classify, assign, items, stats, isFoodLine, clearCache: () => cache.clear() };
})();

// ------------------------------------------------------------------ prikaz
const pct = (v, t) => t > 0 ? v / t * 100 : 0;
const pctTxt = v => (v < 10 ? v.toFixed(1).replace('.', ',') : Math.round(v)) + '%';

function foodBar(st) {
  const ids = FOOD_GROUPS.map(g => g[0]).concat([FOOD_OTHER[0]]).filter(id => st.g[id] > 0);
  return `<div class="food-bar">${ids.map(id => `<span style="width:${pct(st.g[id], st.food)}%;background:${foodGroup(id)[2]}" title="${esc(foodGroup(id)[1])}"></span>`).join('')}</div>`;
}

// kratke ocene: šta raste, šta pada u odnosu na prethodni period
function foodNotes(st, prev, max) {
  const out = [], s = id => pct(st.g[id] || 0, st.food), p = id => prev && prev.food > 0 ? pct(prev.g[id] || 0, prev.food) : null;
  const diff = (id, label, goodUp) => {
    const a = s(id), b = p(id); if (b == null || st.food <= 0) return;
    const d = a - b; if (Math.abs(d) < 3) return;
    out.push([Math.abs(d), `<li class="${(d > 0) === goodUp ? 'ok' : 'warn'}">${label}: <b>${pctTxt(a)}</b> (pre ${pctTxt(b)}) ${d > 0 ? '▲' : '▼'}</li>`]);
  };
  diff('povrce', '🥦 Voće i povrće', true);
  diff('slatko', '🍫 Slatkiši i grickalice', false);
  diff('suho', '🥓 Suhomesnato', false);
  diff('gotovo', '🍔 Gotova jela', false);
  diff('meso', '🍗 Meso, riba, jaja', true);
  diff('pice', '🥤 Zaslađena pića', false);
  if (!out.length && st.food > 0) {
    const v = s('povrce');
    out.push([2, `<li class="${v >= 15 ? 'ok' : 'warn'}">🥦 Voće i povrće čine <b>${pctTxt(v)}</b> novca za hranu</li>`]);
    const sw = s('slatko') + s('suho');
    if (sw >= 25) out.push([1, `<li class="warn">🍫🥓 Slatkiši i suhomesnato zajedno <b>${pctTxt(sw)}</b></li>`]);
  }
  const list = out.sort((a, b) => b[0] - a[0]).slice(0, max || 9).map(x => x[1]);
  return list.length ? `<ul class="food-notes">${list.join('')}</ul>` : '';
}

function foodRows(st, prev) {
  const ids = FOOD_GROUPS.map(g => g[0]).concat([FOOD_OTHER[0]]).filter(id => st.g[id] > 0).sort((a, b) => st.g[b] - st.g[a]);
  const max = Math.max(1, ...ids.map(id => st.g[id]));
  return ids.map(id => {
    const G = foodGroup(id), v = st.g[id], b = prev && prev.food > 0 ? pct(prev.g[id] || 0, prev.food) : null, a = pct(v, st.food);
    const d = b == null ? '' : Math.abs(a - b) < 1 ? '<span class="dl eq">≈</span>' : `<span class="dl ${a > b ? 'up' : 'down'}">${a > b ? '▲' : '▼'} ${Math.abs(Math.round(a - b))} p.p.</span>`;
    return `<div class="cat-row food-row" data-fg="${id}">
      <div class="cr-top"><span class="cr-name">${G[3]} ${esc(G[1])}</span><span class="cr-amt">${money0(v)}</span></div>
      <div class="cr-bar"><span style="width:${v / max * 100}%;background:${G[2]}"></span></div>
      <div class="cr-sub"><span>${pctTxt(a)} hrane</span><span>${b != null ? 'pre: ' + pctTxt(b) + ' ' : ''}${d}</span></div>
    </div>`;
  }).join('');
}

const foodRowsOfMonth = K => { loadRows(); return allRows.filter(r => !r.m.nonFiscal && ymKey(rowTime(r)) === K); };

// kartica u Analizi (izabrani mesec + poređenje sa prosekom 3 prethodna)
function foodCard(K) {
  const st = Food.stats(foodRowsOfMonth(K));
  const prevRows = [1, 2, 3].map(i => foodRowsOfMonth(K - i)).flat(), prev = Food.stats(prevRows);
  if (st.food <= 0) {
    return `<div class="card" id="food-card"><div class="card-head"><h2>Ishrana</h2><button class="mini" id="food-open">Detaljno ›</button></div>
      <p class="muted small">Nema stavki sa računa za ovaj mesec. Ishrana se računa iz artikala na računima (srpski računi sa PURS-a, strani sa slike ili sajta poreske uprave).</p></div>`;
  }
  return `<div class="card" id="food-card">
    <div class="card-head"><h2>Ishrana</h2><button class="mini" id="food-open">Detaljno ›</button></div>
    <p class="muted small">Na šta je otišao novac za hranu · ${money0(st.food)} ${CUR()} iz ${st.nRec} ${st.nRec === 1 ? 'računa' : 'računa'}${prev.food > 0 ? ' · poređenje sa prethodna 3 meseca' : ''}</p>
    ${foodBar(st)}
    ${foodNotes(st, prev.food > 0 ? prev : null, 3)}
    <div class="food-legend">${FOOD_GROUPS.concat([FOOD_OTHER]).filter(g => st.g[g[0]] > 0).sort((a, b) => st.g[b[0]] - st.g[a[0]]).map(g => `<span><i style="background:${g[2]}"></i>${esc(g[1])} <b>${pctTxt(pct(st.g[g[0]], st.food))}</b></span>`).join('')}</div>
  </div>`;
}
function bindFoodCard() {
  const c = $('#food-card'); if (!c) return;
  c.onclick = () => { An.food = {}; renderAnalysis(); $('#an-body').scrollTop = 0; };
}

// blok za analizu putovanja
function foodTripCard(rows) {
  const st = Food.stats(rows);
  if (st.food <= 0) return '';
  return `<div class="card"><h2>Ishrana na putu</h2><p class="muted small">${money0(st.food)} ${CUR()} za hranu iz ${st.nRec} računa sa stavkama</p>${foodBar(st)}${foodRows(st, null)}</div>`;
}

// ------------------------------------------------------------------ detaljni prikaz
function renderFood() {
  const F = An.food || (An.food = {}), K = An.month;
  const mTotal = (monthData().by[K] || { total: 0 }).total;
  // period sa grafika; poređenje sa prethodnim periodom iste dužine (prethodni stubac)
  const P = anPeriod(), pp = P.prev[P.prev.length - 1];
  const st = Food.stats(rowsIn(P.f, P.t)), prev = pp ? Food.stats(rowsIn(pp.f, pp.t)) : Food.stats([]);

  // trend udela po mesecima (12 meseci, složeni stubići)
  const months = Array.from({ length: 12 }, (_, i) => K - 11 + i).map(k => ({ k, st: Food.stats(foodRowsOfMonth(k)) }));
  const trend = `<div class="food-trend">${months.map(({ k, st: s }) => {
    const dd = ymDate(k), ids = FOOD_GROUPS.map(g => g[0]).concat([FOOD_OTHER[0]]).filter(id => s.g[id] > 0);
    return `<div class="ft${k === K ? ' cur' : ''}" data-mk="${k}"><div class="ft-col">${s.food > 0 ? ids.map(id => `<i style="height:${pct(s.g[id], s.food)}%;background:${foodGroup(id)[2]}"></i>`).join('') : '<i class="ft-nema"></i>'}</div><span>${MON3[dd.getMonth()]}</span></div>`;
  }).join('')}</div>`;

  // grupa otvorena → artikli
  const open = F.open;
  const groupItems = id => {
    const nm = st.names[id] || {}, list = Object.entries(nm).sort((a, b) => b[1].rsd - a[1].rsd).slice(0, id === FOOD_OTHER[0] ? 40 : 15);
    return `<div class="food-items">${id === FOOD_OTHER[0] ? `<button class="btn primary fd-sort" id="fd-sort">Razvrstaj ručno (${Object.keys(nm).length}) ›</button>` : ''}${list.map(([name, o]) => `<div class="fi" data-name="${esc(name)}"><span>${esc(name)}${o.n > 1 ? ` <small class="muted">${o.n}×</small>` : ''}</span><span>${money0(o.rsd)} <small class="muted">✎</small></span></div>`).join('')}
      <p class="muted small">Dodirni artikal da ga premestiš u drugu grupu — aplikacija to pamti.${id === FOOD_OTHER[0] ? ' Artikle iz drugih kategorija (gorivo, tehnika…) ovde ne vidiš — Ishrana gleda samo Namirnice i Restorane.' : ''}</p></div>`;
  };
  const groups = FOOD_GROUPS.map(g => g[0]).concat([FOOD_OTHER[0]]).filter(id => st.g[id] > 0).sort((a, b) => st.g[b] - st.g[a]);
  const max = Math.max(1, ...groups.map(id => st.g[id]));
  const list = groups.map(id => {
    const G = foodGroup(id), v = st.g[id], a = pct(v, st.food), b = prev.food > 0 ? pct(prev.g[id] || 0, prev.food) : null;
    return `<div class="cat-row food-row${open === id ? ' sel' : ''}" data-fg="${id}">
      <div class="cr-top"><span class="cr-name">${G[3]} ${esc(G[1])}</span><span class="cr-amt">${money0(v)}</span></div>
      <div class="cr-bar"><span style="width:${v / max * 100}%;background:${G[2]}"></span></div>
      <div class="cr-sub"><span>${pctTxt(a)} hrane</span><span>${b != null ? 'prethodni period ' + pctTxt(b) : ''}</span></div>
    </div>${open === id ? groupItems(id) : ''}`;
  }).join('');

  $('#an-body').innerHTML = `
    ${anHeader(K, mTotal)}
    ${paceCard(K)}
    <div class="kpis">
      <div class="kpi"><small>Hrana i piće</small><b>${money0(st.food)}</b><span>${CUR()}</span></div>
      <div class="kpi green"><small>Voće i povrće</small><b>${pctTxt(pct(st.g.povrce || 0, st.food))}</b><span>${prev.food > 0 ? 'pre ' + pctTxt(pct(prev.g.povrce || 0, prev.food)) : '&nbsp;'}</span></div>
      <div class="kpi"><small>Slatko + suho</small><b>${pctTxt(pct((st.g.slatko || 0) + (st.g.suho || 0), st.food))}</b><span>${prev.food > 0 ? 'pre ' + pctTxt(pct((prev.g.slatko || 0) + (prev.g.suho || 0), prev.food)) : '&nbsp;'}</span></div>
    </div>
    ${st.food > 0 ? `<div class="card">${foodBar(st)}${foodNotes(st, prev.food > 0 ? prev : null)}</div>` : '<div class="card"><p class="muted small">Nema stavki sa računa za ovaj period.</p></div>'}
    <div class="card"><h2>Udeo grupa po mesecima</h2>${trend}
      <div class="food-legend">${FOOD_GROUPS.map(g => `<span><i style="background:${g[2]}"></i>${esc(g[1])}</span>`).join('')}</div></div>
    ${list ? `<div class="card"><h2>Po grupama</h2><p class="muted small">Dodirni grupu da vidiš artikle.</p>${list}</div>` : ''}
    <div class="card"><p class="muted small">Računa se udeo novca, ne kalorija. Uzeti su računi sa stavkama: ${st.nRec}${st.noItems ? ` · ${st.noItems} računa za namirnice nema stavke (npr. nisu preuzeti sa PURS-a ili su uneti ručno)` : ''}${st.nonfood > 0 ? ` · ${money0(st.nonfood)} RSD na istim računima nije hrana (kese, kozmetika, kaucija za ambalažu…)` : ''}.</p></div>`;

  bindAnHeader();
  bindPace(K);
  // dodir na mesec u trendu = taj mesec na grafiku
  $('#an-body').querySelectorAll('.ft[data-mk]').forEach(el => el.onclick = () => {
    const k = +el.dataset.mk; An.pg = 'mes'; try { localStorage.setItem('paceG', 'mes'); } catch (e) { }
    const i = paceData(k, 'mes').findIndex(x => ymKey(x.f) === k); An.pi = i >= 0 ? i : null; An.month = k; F.open = null; renderAnalysis();
  });
  $('#an-body').querySelectorAll('.food-row').forEach(el => el.onclick = () => { F.open = F.open === el.dataset.fg ? null : el.dataset.fg; renderAnalysis(); });
  const sortBtn = $('#fd-sort'); if (sortBtn) sortBtn.onclick = async e => {
    e.stopPropagation();
    const names = Object.entries(st.names[FOOD_OTHER[0]] || {}).sort((a, b) => b[1].rsd - a[1].rsd).map(([n]) => n);
    let done = 0;
    for (let i = 0; i < names.length; i++) {
      const g = await pickFoodGroup(names[i], null, `${i + 1} / ${names.length}`);
      if (g === 'stop' || g === null) break;
      if (g === 'skip') continue;
      Food.assign(names[i], g); done++;
    }
    Food.clearCache(); if (done) toast(`Razvrstano: ${done} — zapamćeno i za buduće račune`, 3000); renderAnalysis();
  };
  $('#an-body').querySelectorAll('.fi[data-name]').forEach(el => el.onclick = async e => {
    e.stopPropagation();
    const g = await pickFoodGroup(el.dataset.name, Food.classify(el.dataset.name));
    if (g) { Food.assign(el.dataset.name, g); Food.clearCache(); toast('Zapamćeno — važi i za buduće račune'); renderAnalysis(); }
  });
}

function pickFoodGroup(name, cur, progress) {
  const opts = FOOD_GROUPS.concat([[NONFOOD, 'Nije hrana', '#adb5bd', '🧴']]);
  const html = `${progress ? `<p class="muted small" style="margin:0">Razvrstavanje ${progress}</p>` : ''}<h3>${esc(toLatin(name))}</h3><p class="muted small">U koju grupu spada?</p>
    <div class="opts">${opts.map(g => `<button class="opt${g[0] === cur ? ' sel' : ''}" data-g="${g[0]}"><i style="background:${g[2]}"></i>${g[3]} ${esc(g[1])}</button>`).join('')}</div>
    <div class="sheet-btns">${progress ? '<button class="btn" id="fg-stop">Završi</button><button class="btn" id="fg-skip">Preskoči ›</button>' : '<span></span><button class="btn" id="fg-cancel">Otkaži</button>'}</div>`;
  return openSheet(html, e => {
    const b = e.target.closest('[data-g]'); if (b) { closeSheet(b.dataset.g); return; }
    const id = e.target.closest('button') && e.target.closest('button').id;
    if (id === 'fg-cancel') closeSheet(null); else if (id === 'fg-skip') closeSheet('skip'); else if (id === 'fg-stop') closeSheet('stop');
  });
}
