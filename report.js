'use strict';
/* Money Tracker – monthly and yearly reports as a PDF, made on the phone.
   The analysis is rule-based (nothing leaves the phone): totals compared with your usual, what drives the biggest
   categories (places and how often), one-off payments kept apart, and up to three suggestions ranked by how much
   they would save. Categories marked essential in Settings (rent, bills…) never get a "cut this" suggestion.
   The PDF is drawn with jsPDF (report/, loaded on first use) and the Inter font, which has ő and ű. */

const ESSENTIAL_DEFAULT = ['Bills & utilities'];
const essentials = () => state.essential || ESSENTIAL_DEFAULT.map(R);
const isEssential = c => essentials().includes(c);
// "Go less often" only makes sense for optional spending: buying food less often doesn't mean eating less.
const NOT_FREQUENCY = new Set(['Groceries', 'Transfers out', 'Other', 'Bank fees', 'Health & beauty']);
const per = (v, n) => (n ? v / n : 0);
const plainFmt = v => fmt(Math.round(v)).replace(/[  ]/g, ' ');
const rPct = v => pct(v).replace(/[  ]/g, ' ');

/* ---------- Places: "Lidl", "LIDL HU 335 Budapest" and "Lidl Plus" are one place ---------- */
const GENERIC_FIRST = new Set(['huf', 'eur', 'simplep', 'smplpay', 'sumup', 'paypal', 'sp', 'the', 'www', 'mc']);
function placeKey(desc) {
  let d = norm(desc).replace(/^(atutalas (neki|tole)|to|from|cimzett|fizetes a kovetkezo szemelytol|transfer to|transfer from|payment from)\b[:\s]*/, '');
  const words = d.replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(w => w && !/\d/.test(w));
  if (!words.length) return norm(desc);
  return GENERIC_FIRST.has(words[0]) || words[0].length < 3 ? words.slice(0, 2).join(' ') : words[0];
}
function places(txs) {
  const m = {};
  for (const { t, v } of txs) {
    const k = placeKey(t.desc), p = m[k] || (m[k] = { key: k, names: {}, n: 0, sum: 0, cat: topOf(catOf(t)) });
    p.n++; p.sum += v; p.names[t.desc] = (p.names[t.desc] || 0) + 1;
  }
  return Object.values(m).map(p => ({ ...p, label: tidyName(Object.entries(p.names).sort((a, b) => b[1] - a[1] || a[0].length - b[0].length)[0][0]), avg: p.sum / p.n })).sort((a, b) => b.sum - a.sum);
}
// "Spotify P49158C3CD" → "Spotify", "NETFLIX.COM" → "Netflix.com"
function tidyName(d) {
  let w = d.trim().split(/\s+/);
  while (w.length > 1 && /\d/.test(w[w.length - 1]) && /[a-z]/i.test(w[w.length - 1])) w.pop();
  const s = w.join(' ').replace(/^(SIMPLEP|SMPLPAY|SUMUP|SP|PAYPAL)(\s*\*\s*|\s+)(?=\S)/i, '');
  return !/\s/.test(s) && s.length > 3 && s === s.toUpperCase() && /[A-Z]{4}/.test(s) ? s.charAt(0) + s.slice(1).toLowerCase() : s;
}
// Charts start at your first month of data, so no made-up history is shown.
function dataMonths(ms) {
  const first = state.txs.reduce((a, t) => (t.date < a ? t.date : a), '9999').slice(0, 7);
  const out = ms.filter(m => m >= first);
  return out.length ? out : ms.slice(-1);
}

/* ---------- Analysis ---------- */
function reportMonths(kind, key) {
  if (kind === 'month') return [key];
  const now = todayISO().slice(0, 7), out = [];
  for (let i = 1; i <= 12; i++) { const m = `${key}-${String(i).padStart(2, '0')}`; if (m <= now) out.push(m); }
  return out;
}
const spendTxs = ms => ms.flatMap(m => monthStats(m).counted).filter(({ t }) => !t.loan && kindOf(catOf(t)) === 'expense').map(({ t, v }) => ({ t, v: -(v || 0) })).filter(x => x.v);

function analyse(kind, key) {
  const ms = reportMonths(kind, key), stats = ms.map(monthStats);
  const active = stats.filter(s => s.has), n = Math.max(1, kind === 'month' ? 1 : active.length);
  const sum = f => stats.reduce((a, s) => a + f(s), 0);
  const inc = sum(s => s.inc), sp = sum(s => s.sp), net = inc - sp, inv = sum(s => s.inv);
  const merge = k => { const o = {}; stats.forEach(s => Object.entries(s[k]).forEach(([c, v]) => { o[c] = (o[c] || 0) + v; })); return o; };
  const byCat = merge('byCat'), incByCat = merge('incByCat');
  const label = kind === 'month' ? monthLabel(key) : key;

  // Your usual: the 3 months before (monthly report) or the year before (yearly report), per month.
  const baseMs = kind === 'month' ? [1, 2, 3].map(i => addMonths(key, -i)) : reportMonths('year', String(+key - 1)).filter(m => m < key);
  const baseStats = baseMs.map(monthStats).filter(s => s.has), bn = baseStats.length;
  const base = bn ? {
    inc: per(baseStats.reduce((a, s) => a + s.inc, 0), bn), sp: per(baseStats.reduce((a, s) => a + s.sp, 0), bn),
    byCat: (() => { const o = {}; baseStats.forEach(s => Object.entries(s.byCat).forEach(([c, v]) => { o[c] = (o[c] || 0) + v / bn; })); return o; })(),
    places: places(spendTxs(baseMs.filter((m, i) => monthStats(m).has))).reduce((o, p) => { o[p.key] = { n: p.n / bn, sum: p.sum / bn }; return o; }, {}),
    label: kind === 'month' ? Ln(bn, 'the month before', 'the {n} months before') : String(+key - 1),
  } : null;
  if (base) base.net = base.inc - base.sp;

  // One-off payments: big, and not a place you pay regularly.
  const txs = spendTxs(ms), allPlaces = places(txs);
  const seenBefore = k => state.txs.some(t => t.date < ms[0] + '-01' && t.date >= shiftDay(ms[0] + '-01', -120) && placeKey(t.desc) === k);
  const oneOffs = txs.filter(({ t, v }) => {
    if (isEssential(topOf(catOf(t)))) return false;
    const k = placeKey(t.desc), p = allPlaces.find(x => x.key === k);
    return kind === 'month' ? v >= 30000 && v >= 0.15 * sp && !seenBefore(k) && p.n === 1
                            : v >= Math.max(50000, 0.05 * sp) && p.n === 1;
  }).sort((a, b) => b.v - a.v);
  const oneSum = oneOffs.reduce((a, x) => a + x.v, 0);
  const oneByCat = {}; oneOffs.forEach(({ t, v }) => { const c = topOf(catOf(t)); oneByCat[c] = (oneByCat[c] || 0) + v; });
  const regTxs = txs.filter(x => !oneOffs.includes(x)), regPlaces = places(regTxs);

  const cats = Object.entries(byCat).filter(([, v]) => v > 0.5).sort((a, b) => b[1] - a[1]).map(([c, v]) => {
    const pl = regPlaces.filter(p => p.cat === c);
    const regPm = per(v - (oneByCat[c] || 0), n), b = base ? base.byCat[c] || 0 : null;
    return { cat: c, v, share: sp ? v / sp : 0, one: oneByCat[c] || 0, essential: isEssential(c), places: pl, perMonth: regPm, base: b, diff: b == null ? null : regPm - b,
      label: c === CASH && stats.some(s => s.cash.itemised > 0) ? L('Cash, not itemised') : cn(c) };
  });

  // What changed against your usual, and the place behind it
  const changes = !base ? [] : cats.filter(c => c.base != null && Math.abs(c.diff) >= 5000 && (c.base === 0 || Math.abs(c.diff) / c.base >= 0.2)).map(c => {
    const drv = c.places.map(p => ({ p, d: per(p.sum, n) - (base.places[p.key] ? base.places[p.key].sum : 0) }))
      .sort((a, b) => Math.sign(c.diff) * (b.d - a.d))[0];
    return { ...c, driver: drv && Math.sign(drv.d) === Math.sign(c.diff) ? drv : null };
  }).sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff));

  // Fees, foreign-currency card payments, subscriptions, cash, groceries
  const feeTxs = txs.filter(({ t }) => inCat(t, R('Bank fees')));
  const fees = feeTxs.reduce((a, x) => a + x.v, 0);
  const transferFees = feeTxs.filter(({ t }) => /átutalás díj|transfer fee/i.test(t.desc)).length;
  const foreign = places(txs.filter(({ t }) => t.cardCur && t.acct === 'kh'));
  const subs = places(txs.filter(({ t }) => inCat(t, R('Subscriptions'))));
  const cashRest = sum(s => s.cash.rest);
  const gro = (() => {
    const products = {}; let total = 0;
    for (const m of ms) { const g = groceryStats(m); total += g.total; g.products.forEach(p => { const q = products[p.product] || (products[p.product] = { product: p.product, amount: 0 }); q.amount += p.amount; }); }
    return { total, products: Object.values(products).sort((a, b) => b.amount - a.amount) };
  })();

  // Net worth from the day before the period to its end (or today)
  const end = ms[ms.length - 1] === todayISO().slice(0, 7) ? todayISO() : monthEnd(ms[ms.length - 1]);
  const nwStart = balanceSheet(shiftDay(ms[0] + '-01', -1)).net, nwEnd = balanceSheet(end).net;

  const r = { kind, key, label, ms, stats, n, inc, sp, net, inv, rate: inc > 0 ? net / inc : null, byCat, incByCat, base, cats, changes,
    oneOffs, oneSum, regular: sp - oneSum, places: regPlaces, fees, transferFees, foreign, subs, cashRest, gro, nwStart, nwEnd, end,
    partial: ms.includes(todayISO().slice(0, 7)) };
  r.budgets = budgetReport(ms, n, byCat, sp);
  r.takeaways = takeaways(r);
  r.suggestions = suggestions(r);
  return r;
}

function takeaways(r) {
  const out = [], n = r.n, pm = r.kind === 'year' ? ' ' + L('a month on average') : '';
  if (!r.sp && !r.inc) return [L('There are no transactions in this period yet.')];
  const baseRate = r.base && r.base.inc > 0 ? r.base.net / r.base.inc : null;
  if (r.net >= 0) out.push(L('You earned {inc} and spent {sp}, keeping {net}', { inc: plainFmt(r.inc), sp: plainFmt(r.sp), net: plainFmt(r.net) }) + (r.rate != null ? ' ' + L('({pct} of your income)', { pct: rPct(r.rate) }) : '') + '.' + (baseRate != null && r.rate != null ? ' ' + L('Usually you keep {pct}.', { pct: rPct(baseRate) }) : ''));
  else out.push(L('You spent {sp}, which is {gap} more than the {inc} that came in.', { sp: plainFmt(r.sp), gap: plainFmt(-r.net), inc: plainFmt(r.inc) }) + (r.oneSum && r.oneSum >= -r.net ? ' ' + L('One-off payments explain the gap.') : ''));
  const top = r.cats[0];
  if (top) {
    const p = top.places[0];
    out.push(L('{cat} was your biggest cost: {amount}, {pct} of your spending.', { cat: top.label, amount: plainFmt(top.v), pct: rPct(top.share) }) + (p && p.sum >= top.v * 0.3 ? ' ' + (p.n === 1 ? L('Most of it was {place} (one payment).', { place: p.label }) : L('Most of it was {place} ({n} payments, {avg} on average).', { place: p.label, n: p.n, avg: plainFmt(p.avg) })) : ''));
  }
  if (r.oneOffs.length) {
    const names = r.oneOffs.slice(0, 2).map(({ t, v }) => `${t.desc} ${plainFmt(v)}`).join(', ');
    out.push(Ln(r.oneOffs.length, 'One payment was a one-off ({list}). Without it, you spent {amount}', '{n} payments were one-offs ({list}). Without them, you spent {amount}', { list: names + (r.oneOffs.length > 2 ? ', …' : ''), amount: plainFmt(per(r.regular, n)) }) + pm + '.');
  }
  const bt = budgetTakeaway(r);
  if (bt) out.push(bt);
  const ch = r.changes[0];
  if (ch) {
    const d = ch.driver;
    out.push(L(ch.diff > 0 ? '{cat} was {amount} higher than usual' : '{cat} was {amount} lower than usual', { cat: ch.label, amount: plainFmt(Math.abs(ch.diff)) }) + pm + (ch.base ? ` (${ch.diff > 0 ? '+' : '−'}${rPct(Math.abs(ch.diff) / ch.base)})` : '') + (d ? ', ' + L('mainly {place}', { place: d.p.label }) + ` (${Ln(Math.round(per(d.p.n, n)), '{n} payment', '{n} payments')}${base0(r, d.p) ? ', ' + L('usually {n}', { n: Math.round(base0(r, d.p).n) }) : ''})` : '') + '.');
  }
  if (r.kind === 'year' && r.stats.filter(s => s.has).length > 1) {
    const act = r.ms.map((m, i) => ({ m, s: r.stats[i] })).filter(x => x.s.has && !(x.m === todayISO().slice(0, 7)));
    if (act.length > 1) {
      const best = act.reduce((a, b) => (b.s.net > a.s.net ? b : a)), worst = act.reduce((a, b) => (b.s.net < a.s.net ? b : a));
      out.push(L('Your best month was {best} (kept {amount}); the toughest was {worst} ({how}).', { best: monthLabel(best.m), amount: plainFmt(best.s.net), worst: monthLabel(worst.m), how: worst.s.net >= 0 ? L('kept {amount}', { amount: plainFmt(worst.s.net) }) : L('{amount} more out than in', { amount: plainFmt(-worst.s.net) }) }));
    }
  }
  const dn = r.nwEnd - r.nwStart;
  if (Math.abs(dn) >= 1000) out.push(L(dn > 0 ? 'Your net worth rose by {amount} to {total}' : 'Your net worth fell by {amount} to {total}', { amount: plainFmt(Math.abs(dn)), total: plainFmt(r.nwEnd) }) + (r.inv > 0 ? '; ' + L('{amount} went into investments', { amount: plainFmt(r.inv) }) : '') + '.');
  return out.slice(0, 5);
}
const base0 = (r, p) => (r.base && r.base.places[p.key]) || null;

function suggestions(r) {
  const n = r.n, out = [], usedCats = new Set();
  if (per(r.fees, n) >= 300) {
    out.push({ title: L('Avoid bank fees'), save: per(r.fees, n), cat: R('Bank fees'),
      text: L('You paid {amount} in bank fees.', { amount: plainFmt(r.fees) }) + (r.transferFees ? ' ' + Ln(r.transferFees, 'One was for instant transfers from K&H; sending money from Revolut costs nothing.', '{n} were for instant transfers from K&H; sending money from Revolut costs nothing.') : '') });
  }
  // A place you go often, in a category you can cut
  for (const c of r.cats.filter(c => !c.essential && c.cat !== CASH && !NOT_FREQUENCY.has(roleOf(c.cat)) && c.perMonth >= 5000)) {
    const p = c.places.find(p => per(p.n, n) >= 4 && per(p.sum, n) >= 4000);
    if (!p || usedCats.size >= 2) continue;
    usedCats.add(c.cat);
    out.push({ title: L(/eating|food|wolt|bolt/i.test(roleOf(c.cat) + c.cat + p.label) ? 'Fewer {place} orders' : 'Fewer {place} visits', { place: p.label }), save: per(p.sum, n) / 2, cat: c.cat,
      text: L(r.kind === 'year' ? '{place}: {n} times a month, {avg} each ({pct} of {cat}). Going half as often would save about {save} a month.' : '{place}: {n} times, {avg} each ({pct} of {cat}). Going half as often would save about {save} a month.', { place: p.label, n: Math.round(per(p.n, n)), avg: plainFmt(p.avg), pct: rPct(p.sum / c.v), cat: c.label, save: plainFmt(per(p.sum, n) / 2) }) });
  }
  // A category well above your usual
  for (const c of r.changes.filter(c => c.diff > 0 && !c.essential && !usedCats.has(c.cat) && c.cat !== CASH)) {
    usedCats.add(c.cat);
    out.push({ title: L('Bring {cat} back to your usual', { cat: c.label }), save: c.diff, cat: c.cat,
      text: L('{cat} was {amount} above your usual {base} a month', { cat: c.label, amount: plainFmt(c.diff), base: plainFmt(c.base) }) + (c.driver ? ', ' + L('mostly {place}', { place: c.driver.p.label }) : '') + '. ' + L('Getting back to your usual saves that much a month.') });
    break;
  }
  if (r.foreign.length) {
    const s = r.foreign.reduce((a, p) => a + p.sum, 0);
    out.push({ title: L('Pay foreign-currency purchases with Revolut'), save: null, weight: s,
      text: L('{list} ({amount}) were charged in a foreign currency to your K&H card, which adds a conversion cost. Revolut converts at close to the market rate.', { list: r.foreign.slice(0, 3).map(p => p.label).join(', '), amount: plainFmt(s) }) });
  }
  if (r.subs.length >= 2 && per(r.subs.reduce((a, p) => a + p.sum, 0), n) >= 3000) {
    const m = per(r.subs.reduce((a, p) => a + p.sum, 0), n);
    out.push({ title: L('Check your subscriptions'), save: null, weight: m,
      text: L('{list}: {month} a month, {year} a year. Cancel any you rarely use.', { list: r.subs.map(p => `${p.label} ${plainFmt(per(p.sum, n))}`).join(', '), month: plainFmt(m), year: plainFmt(m * 12) }) });
  }
  if (per(r.cashRest, n) >= 10000) {
    out.push({ title: L('Log your cash spending'), save: null, weight: per(r.cashRest, n),
      text: L('{amount} of cash you withdrew isn\'t itemised, so it\'s hard to see where it goes. Add cash expenses in Transactions (it takes a few seconds).', { amount: plainFmt(r.cashRest) }) });
  }
  return out.sort((a, b) => (b.save != null) - (a.save != null) || (b.save || b.weight || 0) - (a.save || a.weight || 0)).slice(0, 3);
}

/* ---------- PDF ---------- */
let reportLib = null;
async function loadReportLib() {
  if (reportLib) return reportLib;
  if (!window.jspdf) await new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'report/jspdf.umd.min.js'; s.onload = res; s.onerror = rej; document.head.appendChild(s); });
  const b64 = async f => { const buf = new Uint8Array(await (await fetch(f)).arrayBuffer()); let s = ''; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000)); return btoa(s); };
  const [reg, bold] = await Promise.all([b64('report/Inter-Regular.ttf'), b64('report/Inter-Bold.ttf')]);
  reportLib = { jsPDF: window.jspdf.jsPDF, reg, bold };
  return reportLib;
}

const C = { text: [25, 25, 25], muted: [102, 102, 102], line: [225, 225, 225], s1: [37, 125, 224], s2: [244, 114, 48], good: [0, 108, 16], bad: [220, 60, 61], soft: [244, 247, 252], one: [250, 200, 170] };
async function makeReportPdf(r) {
  const { jsPDF, reg, bold } = await loadReportLib();
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  doc.addFileToVFS('Inter-Regular.ttf', reg); doc.addFont('Inter-Regular.ttf', 'Inter', 'normal');
  doc.addFileToVFS('Inter-Bold.ttf', bold); doc.addFont('Inter-Bold.ttf', 'Inter', 'bold');
  const W = 210, M = 16, CW = W - 2 * M, BOTTOM = 297 - 16;
  let y = M;
  const clean = s => String(s).replace(/[  ]/g, ' ');
  const font = (size, style = 'normal', color = C.text) => { doc.setFont('Inter', style); doc.setFontSize(size); doc.setTextColor(...color); };
  const text = (s, x, yy, o) => doc.text(clean(s), x, yy, o);
  const para = (s, x, w, size = 10, style = 'normal', color = C.text, lh = 1.35) => {
    font(size, style, color);
    const lines = doc.splitTextToSize(clean(s), w), h = lines.length * size * 0.3528 * lh;
    doc.text(lines, x, y + size * 0.3528, { lineHeightFactor: lh }); y += h;
  };
  const ensure = h => { if (y + h > BOTTOM) { doc.addPage(); y = M; } };
  const heading = s => { ensure(18); y += 4; font(13, 'bold'); text(s, M, y + 4.5); y += 9; };
  const fmtK = v => { const a = Math.abs(v); return (v < 0 ? '−' : '') + (a >= 1e6 ? (a / 1e6).toFixed(1).replace('.', ',') + ' M' : a >= 1000 ? Math.round(a / 1000) + 'k' : String(Math.round(a))); };

  // Header
  font(9, 'normal', C.muted); text((L('Money Tracker') + ' · ' + (r.kind === 'month' ? L('Monthly report') : L('Yearly report'))).toLocaleUpperCase(LOC()), M, y + 3);
  text(L('Made on {day}', { day: dayLabel(todayISO()) }), W - M, y + 3, { align: 'right' });
  y += 6; font(22, 'bold'); text(r.kind === 'month' ? r.label.charAt(0).toUpperCase() + r.label.slice(1) : r.label, M, y + 8); y += 12;
  if (r.partial) { para(r.kind === 'month' ? 'This month isn\'t over yet: the numbers are up to today.' : 'The year isn\'t over yet: the numbers are up to today.', M, CW, 9, 'normal', C.muted); }
  y += 2;

  // Key numbers
  const tiles = [['Income', r.inc, r.base ? r.base.inc * (r.kind === 'year' ? r.n : 1) : null, true], ['Spending', r.sp, r.base ? r.base.sp * (r.kind === 'year' ? r.n : 1) : null, false],
    ['Kept', r.net, r.base ? r.base.net * (r.kind === 'year' ? r.n : 1) : null, true], ['Savings rate', r.rate, r.base && r.base.inc > 0 ? r.base.net / r.base.inc : null, true, true]];
  const tw = (CW - 9) / 4;
  tiles.forEach(([lbl, v, b, upGood, isPct], i) => {
    const x = M + i * (tw + 3);
    doc.setFillColor(...C.soft); doc.roundedRect(x, y, tw, 22, 2.5, 2.5, 'F');
    font(8.5, 'normal', C.muted); text(L(lbl), x + 3.5, y + 6);
    font(13, 'bold', lbl === 'Kept' && v < 0 ? C.bad : C.text); text(v == null ? '–' : isPct ? rPct(v) : plainFmt(v), x + 3.5, y + 13.5);
    if (v != null && b != null && (isPct || Math.abs(b) > 0.5)) {
      const d = isPct ? v - b : (v - b) / Math.abs(b), good = upGood ? d >= 0 : d <= 0;
      font(8, 'normal', Math.abs(d) < 0.005 ? C.muted : good ? C.good : C.bad);
      text(L('{diff} vs usual', { diff: `${d >= 0 ? '+' : '−'}${isPct ? L('{n} pts', { n: Math.round(Math.abs(d) * 100) }) : rPct(Math.abs(d))}` }), x + 3.5, y + 19);
    }
  });
  y += 27;
  if (r.base) { para(r.kind === 'month' ? L('"Usual" means your monthly average over {period}.', { period: r.base.label }) : L('"Usual" means {period}.', { period: r.base.label }), M, CW, 8, 'normal', C.muted); }

  // Key takeaways
  heading(L('Key takeaways'));
  for (const s of r.takeaways) { ensure(12); font(10, 'bold', C.s1); text('•', M + 1, y + 3.6); const y0 = y; para(s, M + 6, CW - 6, 10); y += 1.8; if (y < y0) y = y0; }

  // Income and spending chart
  const trendMs = dataMonths(r.kind === 'month' ? [5, 4, 3, 2, 1, 0].map(i => addMonths(r.key, -i)) : r.ms);
  const trend = trendMs.map(m => ({ m, s: monthStats(m) }));
  heading(trendMs.length === 1 ? L('Income and spending') : r.kind === 'month' ? L('Income and spending, last {n} months', { n: trendMs.length }) : L('Income and spending, month by month'));
  {
    ensure(62);
    const H = 48, x0 = M + 14, pw = CW - 14, top = Math.max(1, ...trend.map(x => Math.max(x.s.inc, x.s.sp)));
    const step = niceStep(top / 4), nT = Math.ceil(top / step), max = step * nT, yb = y + H;
    font(7.5, 'normal', C.muted);
    for (let k = 0; k <= nT; k++) { const yy = yb - (k * step / max) * H; doc.setDrawColor(...(k ? C.line : [160, 160, 160])); doc.setLineWidth(0.2); doc.line(x0, yy, x0 + pw, yy); text(fmtK(k * step), x0 - 2, yy + 1, { align: 'right' }); }
    const gw = pw / trend.length, bw = Math.min(7, gw * 0.32);
    trend.forEach((x, i) => {
      const cx = x0 + gw * i + gw / 2, hi = (Math.max(0, x.s.inc) / max) * H, hs = (Math.max(0, x.s.sp) / max) * H, sel = x.m === r.key;
      doc.setFillColor(...C.s1); if (hi > 0) doc.rect(cx - bw - 0.4, yb - hi, bw, hi, 'F');
      doc.setFillColor(...C.s2); if (hs > 0) doc.rect(cx + 0.4, yb - hs, bw, hs, 'F');
      font(7.5, sel ? 'bold' : 'normal', sel ? C.text : C.muted); text(monthLabel(x.m, 'short'), cx, yb + 4.5, { align: 'center' });
    });
    y = yb + 8;
    doc.setFillColor(...C.s1); doc.rect(x0, y, 3, 3, 'F'); font(8, 'normal', C.muted); text(L('Income'), x0 + 4.5, y + 2.6);
    doc.setFillColor(...C.s2); doc.rect(x0 + 24, y, 3, 3, 'F'); text(L('Spending'), x0 + 28.5, y + 2.6);
    y += 7;
  }

  // Spending by category
  if (r.cats.length) {
    const top = r.cats[0];
    heading(L('{cat} was your biggest cost: {pct} of spending', { cat: top.label, pct: rPct(top.share) }));
    const rows = r.cats.slice(0, 10), max = rows[0].v, lw = 44, vw = 26, bwid = CW - lw - vw;
    for (const c of rows) {
      ensure(8);
      font(9, 'normal'); text(c.label.length > 24 ? c.label.slice(0, 23) + '…' : c.label, M + lw - 2, y + 4, { align: 'right' });
      const wReg = ((c.v - c.one) / max) * bwid, wOne = (c.one / max) * bwid;
      doc.setFillColor(...(c.essential ? [140, 170, 205] : C.s1)); if (wReg > 0) doc.rect(M + lw, y + 1, Math.max(0.6, wReg), 4.2, 'F');
      doc.setFillColor(...C.s2); if (wOne > 0) doc.rect(M + lw + wReg, y + 1, wOne, 4.2, 'F');
      font(8.5, 'bold'); text(plainFmt(c.v), M + lw + wReg + wOne + 2, y + 4.2);
      y += 7;
    }
    font(8, 'normal', C.muted);
    doc.setFillColor(...C.s1); doc.rect(M + lw, y, 3, 3, 'F'); text(L('Everyday'), M + lw + 4.5, y + 2.6);
    doc.setFillColor(140, 170, 205); doc.rect(M + lw + 24, y, 3, 3, 'F'); text(L('Essential (Settings)'), M + lw + 28.5, y + 2.6);
    if (r.oneOffs.length) { doc.setFillColor(...C.s2); doc.rect(M + lw + 66, y, 3, 3, 'F'); text(L('One-off'), M + lw + 70.5, y + 2.6); }
    y += 7;
  }

  // Budgets
  if (r.budgets.length) {
    heading(r.kind === 'month' ? L('Your budgets') : Ln(r.n, 'Your budgets over {n} month', 'Your budgets over {n} months'));
    const lw = 44, vw = 58, bwid = CW - lw - vw;
    for (const b of r.budgets) {
      ensure(8);
      const used = b.spent / b.limit, over = b.spent > b.limit;
      font(9, b.cat === '*' ? 'bold' : 'normal'); text(b.label.length > 24 ? b.label.slice(0, 23) + '…' : b.label, M + lw - 2, y + 4, { align: 'right' });
      doc.setFillColor(...C.soft); doc.rect(M + lw, y + 1, bwid, 4.2, 'F');
      doc.setFillColor(...(over ? C.bad : used >= 0.85 ? [200, 130, 20] : C.s1)); if (used > 0) doc.rect(M + lw, y + 1, Math.max(0.6, Math.min(1, used) * bwid), 4.2, 'F');
      font(8.5, 'bold'); text(L('{amount} of {limit}', { amount: plainFmt(b.spent), limit: plainFmt(b.limit) }), M + lw + bwid + 2, y + 4.2);
      if (over || (r.kind === 'year' && b.overMonths)) { font(7.5, 'normal', over ? C.bad : C.muted); text(over ? `+${plainFmt(b.spent - b.limit)}${r.kind === 'year' && b.overMonths ? ', ' + Ln(b.overMonths, 'over in {n} month', 'over in {n} months') : ''}` : Ln(b.overMonths, 'over in {n} month', 'over in {n} months'), M + lw + bwid + 2, y + 7.6); y += 2.5; }
      y += 7;
    }
    y += 2;
  }

  // Where the money went
  if (r.places.length) {
    heading(L('Where your money went'));
    const cols = [M, M + 78, M + 118, M + 136, M + CW];
    font(8, 'bold', C.muted); text(L('Place'), cols[0], y + 3); text(L('Category'), cols[1], y + 3); text(L('Times'), cols[3], y + 3, { align: 'right' }); text(L('Total'), cols[4], y + 3, { align: 'right' });
    y += 5;
    for (const p of r.places.slice(0, 10)) {
      ensure(7); doc.setDrawColor(...C.line); doc.line(M, y, M + CW, y);
      font(9, 'normal'); text(p.label.length > 38 ? p.label.slice(0, 37) + '…' : p.label, cols[0], y + 4.6);
      font(8.5, 'normal', C.muted); const pc = cn(p.cat); text(pc.length > 18 ? pc.slice(0, 17) + '…' : pc, cols[1], y + 4.6);
      font(9, 'normal'); text(String(p.n), cols[3], y + 4.6, { align: 'right' });
      font(9, 'bold'); text(plainFmt(p.sum), cols[4], y + 4.6, { align: 'right' });
      y += 6.5;
    }
    y += 2;
  }

  // What changed
  if (r.changes.length) {
    heading(L('What changed compared with your usual'));
    for (const c of r.changes.slice(0, 5)) {
      ensure(10);
      const up = c.diff > 0;
      font(10, 'bold', up ? C.bad : C.good); text(`${up ? '+' : '−'}${plainFmt(Math.abs(c.diff))}`, M, y + 3.8);
      const y0 = y;
      const d = c.driver;
      font(10, 'normal');
      const s = `${c.label}${r.kind === 'year' ? ' ' + L('(per month)') : ''}: ${L('{amount} instead of {base}', { amount: plainFmt(c.perMonth), base: plainFmt(c.base) })}${d ? '. ' + L('Mainly {place}: {n} times', { place: d.p.label, n: Math.round(per(d.p.n, r.n)) }) + (base0(r, d.p) ? ', ' + L('usually {n}', { n: Math.round(base0(r, d.p).n) }) : '') + '.' : '.'}`;
      y = y0; para(s, M + 30, CW - 30, 10); y += 2;
    }
  }

  // Suggestions
  heading(L('Suggestions'));
  if (!r.suggestions.length) para(L('Nothing stands out: no fees worth avoiding, no category far above your usual and no place you go unusually often. Keep it up.'), M, CW, 10);
  r.suggestions.forEach((s, i) => {
    font(10, 'normal');
    const lines = doc.splitTextToSize(clean(s.text), CW - 12), h = 11 + lines.length * 4.8 + (s.save ? 5.5 : 0);
    ensure(h + 3);
    doc.setFillColor(...C.soft); doc.roundedRect(M, y, CW, h, 2.5, 2.5, 'F');
    font(11, 'bold', C.s1); text(`${i + 1}`, M + 4, y + 7);
    font(11, 'bold'); text(s.title, M + 10, y + 7);
    font(10, 'normal'); doc.text(lines, M + 10, y + 12.5, { lineHeightFactor: 1.35 });
    if (s.save) { font(10, 'bold', C.good); text(L('Saves about {month} a month · {year} a year', { month: plainFmt(s.save), year: plainFmt(s.save * 12) }), M + 10, y + 12.5 + lines.length * 4.8 + 1.5); }
    y += h + 3;
  });

  // Groceries from Lidl receipts
  if (r.gro.products.length >= 3) {
    heading(L('Your groceries (from Lidl receipts)'));
    const top5 = r.gro.products.slice(0, 6), max = top5[0].amount, lw = 44, bwid = CW - lw - 26;
    for (const p of top5) {
      ensure(8); font(9, 'normal'); text(pn(p.product), M + lw - 2, y + 4, { align: 'right' });
      const w = (p.amount / max) * bwid; doc.setFillColor(...C.s1); doc.rect(M + lw, y + 1, Math.max(0.6, w), 4.2, 'F');
      font(8.5, 'bold'); text(plainFmt(p.amount), M + lw + w + 2, y + 4.2); y += 7;
    }
    const share = top5.slice(0, 5).reduce((a, p) => a + p.amount, 0) / (r.gro.total || 1);
    para(L('Your top 5 products were {pct} of the {amount} on your Lidl receipts.', { pct: rPct(share), amount: plainFmt(r.gro.total) }), M, CW, 9, 'normal', C.muted);
  }

  // Net worth
  heading(L('Net worth'));
  {
    const nwMs = dataMonths(r.kind === 'month' ? [5, 4, 3, 2, 1, 0].map(i => addMonths(r.key, -i)) : r.ms);
    if (nwMs.length < 6) nwMs.unshift(addMonths(nwMs[0], -1)); // the starting point: before your first statement
    const pts = nwMs.map(m => ({ m, v: balanceSheet(m === todayISO().slice(0, 7) ? todayISO() : monthEnd(m)).net }));
    ensure(48);
    const H = 32, lo = Math.min(0, ...pts.map(p => p.v)), hi = Math.max(1, ...pts.map(p => p.v)), gw = CW / pts.length, bw = Math.min(14, gw * 0.55);
    const yv = v => y + 6 + H * (hi - v) / (hi - lo || 1);
    doc.setDrawColor(160, 160, 160); doc.line(M, yv(0), M + CW, yv(0));
    pts.forEach((p, i) => {
      const cx = M + gw * i + gw / 2, t = Math.min(yv(p.v), yv(0)), h = Math.max(0.4, Math.abs(yv(p.v) - yv(0))), last = p.m === r.ms[r.ms.length - 1];
      doc.setFillColor(...(p.v < 0 ? C.bad : last ? C.s1 : [150, 190, 235])); doc.rect(cx - bw / 2, t, bw, h, 'F');
      font(7.5, last ? 'bold' : 'normal', last ? C.text : C.muted); text(fmtK(p.v), cx, t - 1.2, { align: 'center' });
      text(monthLabel(p.m, 'short'), cx, y + H + 11, { align: 'center' });
    });
    y += H + 15;
    para(L('Net worth is what you have (accounts, savings, cash you counted, investments, money owed to you) minus what you owe, at the end of each month.'), M, CW, 8, 'normal', C.muted);
  }

  // Footer on every page
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) { doc.setPage(i); font(8, 'normal', C.muted); text(`${r.kind === 'month' ? L('Monthly report') : L('Yearly report')} · ${r.label} · ${L('page {n} of {m}', { n: i, m: pages })}`, W / 2, 297 - 8, { align: 'center' }); }
  return doc.output('blob');
}

/* ---------- From the app ---------- */
async function downloadReport(kind, key) {
  sheet.show(`<h2>${kind === 'month' ? L('Making your monthly report…') : L('Making your yearly report…')}</h2><p class="hint">${L('The first time, the report maker (about 1 MB) is downloaded once. Your data never leaves the phone.')}</p>`);
  let blob;
  try { blob = await makeReportPdf(analyse(kind, key)); }
  catch (e) { sheet.hide(); toast(navigator.onLine === false && !reportLib ? L('The report maker isn\'t downloaded yet. Connect to the internet once and try again.') : L('Couldn\'t make the report:') + ' ' + esc(e.message || e), true); return; }
  sheet.hide();
  const file = new File([blob], `${L('money-report')}-${key}.pdf`, { type: 'application/pdf' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: L('Money report {period}', { period: key }) }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = file.name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
const reportButtonsHtml = (month, year) => `<div class="row2 reportbtns"><button data-report="month" data-key="${esc(month)}">📄 ${L('{period} report', { period: esc(monthLabel(month, 'short')) })}</button><button data-report="year" data-key="${esc(year)}">📄 ${L('{period} report', { period: esc(year) })}</button></div>`;
function wireReportButtons(root) { root.querySelectorAll('[data-report]').forEach(b => b.onclick = () => downloadReport(b.dataset.report, b.dataset.key)); }
