'use strict';
/* Money Tracker – phone app (Phase 1) */
const APP_VERSION = '1.1';
const IGN = 'Internal (ignored)';
const BASE = 'HUF'; // all totals are shown in forints

// Kinds: expense = spending, income, invest = money put into (or taken out of) investments, ignore = own money moving.
const KIND_LABEL = { expense: 'Spending', income: 'Income', invest: 'Investing', ignore: 'Not counted' };
const DEFAULT_CATEGORIES = [
  ['Groceries', 'expense'], ['Eating out', 'expense'], ['Transport', 'expense'], ['Shopping', 'expense'],
  ['Bills & utilities', 'expense'], ['Subscriptions', 'expense'], ['Health & beauty', 'expense'],
  ['Travel', 'expense'], ['Entertainment', 'expense'], ['Cash', 'expense'], ['Transfers out', 'expense'], ['Other', 'expense'],
  ['Salary', 'income'], ['Transfers in', 'income'], ['Refunds', 'income'], ['Other income', 'income'],
  ['Investments', 'invest'],
  ['Top-ups', 'ignore'], [IGN, 'ignore']
].map(([name, kind]) => ({ name, kind }));

// First match wins. Keywords match whole words in the description, case-insensitive.
const DEFAULT_RULES = [
  ['pocket', IGN], ['savings vault', IGN], ['to savings', IGN], ['from savings', IGN],
  ['lightyear', 'Investments'], ['invest', 'Investments'], ['investment', 'Investments'], ['investments', 'Investments'],
  ['brokerage', 'Investments'],
  ['salary', 'Salary'], ['payroll', 'Salary'], ['munkabér', 'Salary'], ['bér', 'Salary'],
  ['bolt food', 'Eating out'], ['uber eats', 'Eating out'], ['wolt', 'Eating out'], ['foodora', 'Eating out'],
  ['foodpanda', 'Eating out'], ['mcdonalds', 'Eating out'], ['mcdonald\'s', 'Eating out'], ['burger king', 'Eating out'],
  ['kfc', 'Eating out'], ['starbucks', 'Eating out'], ['costa coffee', 'Eating out'], ['restaurant', 'Eating out'],
  ['étterem', 'Eating out'], ['cafe', 'Eating out'], ['kávézó', 'Eating out'], ['pizza', 'Eating out'],
  ['tesco', 'Groceries'], ['lidl', 'Groceries'], ['aldi', 'Groceries'], ['spar', 'Groceries'], ['auchan', 'Groceries'],
  ['penny', 'Groceries'], ['coop', 'Groceries'], ['cba', 'Groceries'], ['príma', 'Groceries'], ['kaufland', 'Groceries'],
  ['uber', 'Transport'], ['bolt', 'Transport'], ['shell', 'Transport'], ['omv', 'Transport'], ['mol', 'Transport'],
  ['bkk', 'Transport'], ['máv', 'Transport'], ['mav', 'Transport'], ['volán', 'Transport'], ['parking', 'Transport'],
  ['parkolás', 'Transport'], ['taxi', 'Transport'],
  ['netflix', 'Subscriptions'], ['spotify', 'Subscriptions'], ['youtube', 'Subscriptions'], ['disney', 'Subscriptions'],
  ['hbo', 'Subscriptions'], ['icloud', 'Subscriptions'], ['apple.com', 'Subscriptions'], ['google one', 'Subscriptions'], ['google storage', 'Subscriptions'],
  ['amazon prime', 'Subscriptions'], ['chatgpt', 'Subscriptions'], ['openai', 'Subscriptions'],
  ['claude.ai', 'Subscriptions'], ['anthropic', 'Subscriptions'],
  ['amazon', 'Shopping'], ['zara', 'Shopping'], ['h&m', 'Shopping'], ['ikea', 'Shopping'], ['decathlon', 'Shopping'],
  ['emag', 'Shopping'], ['alza', 'Shopping'], ['aliexpress', 'Shopping'], ['temu', 'Shopping'], ['shein', 'Shopping'],
  ['vodafone', 'Bills & utilities'], ['telekom', 'Bills & utilities'], ['yettel', 'Bills & utilities'], ['digi', 'Bills & utilities'],
  ['e.on', 'Bills & utilities'], ['eon', 'Bills & utilities'], ['mvm', 'Bills & utilities'], ['főgáz', 'Bills & utilities'],
  ['rent', 'Bills & utilities'], ['albérlet', 'Bills & utilities'], ['insurance', 'Bills & utilities'], ['biztosítás', 'Bills & utilities'],
  ['pharmacy', 'Health & beauty'], ['patika', 'Health & beauty'], ['gyógyszertár', 'Health & beauty'],
  ['dm', 'Health & beauty'], ['rossmann', 'Health & beauty'], ['müller', 'Health & beauty'], ['gym', 'Health & beauty'],
  ['airbnb', 'Travel'], ['booking.com', 'Travel'], ['ryanair', 'Travel'], ['wizz', 'Travel'], ['hotel', 'Travel'],
  ['cinema', 'Entertainment'], ['mozi', 'Entertainment'], ['steam', 'Entertainment'], ['playstation', 'Entertainment'], ['jegy.hu', 'Entertainment'], ['tixa', 'Entertainment'], ['eventim', 'Entertainment']
].map(([kw, cat]) => ({ kw, cat }));
// Default rules from version 1.0 that matched too much; removed from saved rule lists on upgrade.
const RETIRED_RULES = [['google', 'Subscriptions'], ['costa', 'Eating out'], ['ticket', 'Entertainment']];

/* ---------- Storage (IndexedDB on the phone) ---------- */
const idb = (() => {
  let dbp;
  const open = () => dbp || (dbp = new Promise((res, rej) => {
    const r = indexedDB.open('money-tracker', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  }));
  const run = (mode, fn) => open().then(db => new Promise((res, rej) => {
    const t = db.transaction('kv', mode), req = fn(t.objectStore('kv'));
    t.oncomplete = () => res(req.result);
    t.onerror = () => rej(t.error);
  }));
  return { get: k => run('readonly', s => s.get(k)), set: (k, v) => run('readwrite', s => s.put(v, k)) };
})();

function freshState() {
  return { version: 3, txs: [], rules: DEFAULT_RULES.map(r => ({ ...r })), categories: DEFAULT_CATEGORIES.map(c => ({ ...c })), fx: {} };
}
function migrate(s) {
  if (!s || !Array.isArray(s.txs)) return freshState();
  if (!Array.isArray(s.rules)) s.rules = DEFAULT_RULES.map(r => ({ ...r }));
  if (!Array.isArray(s.categories)) s.categories = DEFAULT_CATEGORIES.map(c => ({ ...c }));
  if (!s.fx || typeof s.fx !== 'object') s.fx = {};
  if ((s.version || 1) < 3) {
    // 1.1: Investing type, top-ups no longer count as income, narrower default rules.
    for (const c of DEFAULT_CATEGORIES) if (!s.categories.some(x => x.name === c.name)) s.categories.push({ ...c });
    const top = s.categories.find(c => c.name === 'Top-ups');
    if (top && top.kind === 'income') top.kind = 'ignore';
    s.rules = s.rules.filter(r => !RETIRED_RULES.some(([kw, cat]) => r.kw === kw && r.cat === cat));
    for (const r of DEFAULT_RULES) if (!s.rules.some(x => x.kw === r.kw)) s.rules.push({ ...r });
    delete s.currency;
  }
  s.version = 3;
  return s;
}
let state = freshState();
let saveTimer = null;
const writeNow = () => { saveTimer = null; idb.set('state', state).catch(e => toast('Could not save: ' + esc(e.message), true)); };
function save() { clearTimeout(saveTimer); saveTimer = setTimeout(writeNow, 100); }
// Don't lose the last change if the app is closed right after it.
const flushSave = () => { if (saveTimer) { clearTimeout(saveTimer); writeNow(); } };
addEventListener('pagehide', flushSave);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushSave(); });

const ui = { month: null, catFilter: null, search: '', lastTab: null };

/* ---------- Helpers ---------- */
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const round2 = n => Math.round(n * 100) / 100;
const WORD = /[a-z0-9À-ɏ]/i;

function kwMatch(desc, kw) {
  const d = ' ' + desc.toLowerCase() + ' ', k = kw.toLowerCase().trim();
  if (!k) return false;
  for (let i = d.indexOf(k); i !== -1; i = d.indexOf(k, i + 1)) {
    if (!WORD.test(d[i - 1]) && !WORD.test(d[i + k.length] || ' ')) return true;
  }
  return false;
}
const kindOf = c => { const m = state.categories.find(x => x.name === c); return m ? m.kind : null; };
function catOf(t) {
  if (t.cat && kindOf(t.cat)) return t.cat;
  if (t.type === 'EXCHANGE' && kindOf(IGN)) return IGN;
  for (const r of state.rules) if (kwMatch(t.desc, r.kw) && kindOf(r.cat)) return r.cat;
  const pick = (...names) => names.find(kindOf) || (t.amount > 0 ? 'Other income' : 'Other');
  switch (t.type) {
    case 'ATM': return pick('Cash');
    case 'REFUND': case 'CARD_REFUND': return pick('Refunds');
    case 'TOPUP': return pick('Top-ups');
    case 'TRANSFER': return t.amount > 0 ? pick('Transfers in') : pick('Transfers out');
  }
  return t.amount > 0 ? 'Other income' : 'Other';
}
const ZERO_DEC = ['HUF', 'JPY', 'KRW', 'ISK', 'CLP', 'VND'];
function fmt(v, cur = BASE) {
  const z = ZERO_DEC.includes(cur);
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency: cur, minimumFractionDigits: z ? 0 : 2, maximumFractionDigits: z ? 0 : 2 }).format(v);
  } catch (e) { return v.toFixed(z ? 0 : 2) + ' ' + cur; }
}
const fmtCompact = v => new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(v);
const pct = v => (v * 100).toFixed(Math.abs(v) < 0.1 ? 1 : 0) + '%';
function monthLabel(m, style = 'long') {
  const [y, mo] = m.split('-').map(Number);
  return new Date(y, mo - 1, 1).toLocaleDateString(undefined, style === 'long' ? { month: 'long', year: 'numeric' } : { month: 'short' });
}
function dayLabel(d, withWeekday) {
  const [y, m, dd] = d.split('-').map(Number);
  return new Date(y, m - 1, dd).toLocaleDateString(undefined, withWeekday ? { weekday: 'long', day: 'numeric', month: 'long' } : { day: 'numeric', month: 'short' });
}
function addMonths(m, n) {
  const [y, mo] = m.split('-').map(Number);
  const d = new Date(y, mo - 1 + n, 1);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
}
function shiftDay(d, n) {
  const [y, m, dd] = d.split('-').map(Number), x = new Date(Date.UTC(y, m - 1, dd + n));
  return x.toISOString().slice(0, 10);
}
const todayISO = () => { const n = new Date(); return n.getFullYear() + '-' + String(n.getMonth() + 1).padStart(2, '0') + '-' + String(n.getDate()).padStart(2, '0'); };

/* ---------- Exchange rates (ECB daily rates via frankfurter.dev; only currency codes and dates are sent) ---------- */
let fxDates = {}; // currency -> sorted list of dates with a rate (rebuilt when rates change)
function rateOn(cur, date) {
  const f = state.fx[cur]; if (!f) return null;
  const ds = fxDates[cur] || (fxDates[cur] = Object.keys(f.rates).sort());
  if (!ds.length) return null;
  let lo = 0, hi = ds.length - 1, best = 0; // latest rate on or before the date (weekends use Friday's)
  while (lo <= hi) { const mid = (lo + hi) >> 1; if (ds[mid] <= date) { best = mid; lo = mid + 1; } else hi = mid - 1; }
  return f.rates[ds[best]];
}
// Amount in HUF, or null if the rate isn't known yet (e.g. offline right after importing).
function hufOf(t) {
  if (t.currency === BASE) return t.amount;
  const r = rateOn(t.currency, t.date);
  return r == null ? null : Math.round(t.amount * r);
}
const fxFailed = new Set();
async function ensureRates() {
  const need = {};
  for (const t of state.txs) {
    if (t.currency === BASE || fxFailed.has(t.currency)) continue;
    const n = need[t.currency] || (need[t.currency] = { min: t.date, max: t.date });
    if (t.date < n.min) n.min = t.date; if (t.date > n.max) n.max = t.date;
  }
  let changed = false;
  for (const [cur, { min, max }] of Object.entries(need)) {
    const f = state.fx[cur];
    if (f && f.from <= min && f.to >= max) continue;
    const from = shiftDay(f && f.from < min ? f.from : min, -7), today = todayISO();
    const hi = f && f.to > max ? f.to : max, to = hi > today ? today : hi;
    try {
      const r = await fetch(`https://api.frankfurter.dev/v2/rates?base=${encodeURIComponent(cur)}&quotes=${BASE}&from=${from}&to=${to}`);
      if (!r.ok) throw new Error(r.status);
      const rows = await r.json();
      if (!Array.isArray(rows) || !rows.length) throw new Error('no rates');
      const rates = f ? f.rates : {};
      rows.forEach(x => { if (x.date && x.rate > 0) rates[x.date] = x.rate; });
      state.fx[cur] = { from, to, rates }; delete fxDates[cur]; changed = true;
    } catch (e) { fxFailed.add(cur); }
  }
  if (changed) { save(); render(); }
}

function toast(html, isError) {
  const n = $('#toast');
  n.innerHTML = html; n.className = isError ? 'error' : ''; n.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => (n.hidden = true), isError ? 9000 : 5000);
}
$('#toast').onclick = () => ($('#toast').hidden = true);

/* ---------- Revolut CSV import ---------- */
function parseCSV(text) {
  text = text.replace(/^﻿/, '');
  const first = text.split(/\r?\n/, 1)[0];
  const delim = [',', ';', '\t'].sort((a, b) => first.split(b).length - first.split(a).length)[0];
  const rows = []; let row = [], field = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else q = false; }
      else field += c;
    } else if (c === '"') q = true;
    else if (c === delim) { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows.filter(r => r.some(f => f.trim() !== ''));
}
function parseNum(s) {
  s = (s || '').replace(/[\s ']/g, '');
  if (!s) return NaN;
  if (/,\d{1,2}$/.test(s) && !s.includes('.')) s = s.replace(',', '.');
  else s = s.replace(/,/g, '');
  return Number(s.replace(/[^0-9.\-]/g, ''));
}
function parseDate(s) {
  s = (s || '').trim();
  let m = s.match(/^(\d{4})[-./]\s?(\d{1,2})[-./]\s?(\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = s.match(/^(\d{1,2})[-./](\d{1,2})[-./](\d{4})/);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return null;
}
// Reads one Revolut CSV and returns the new transactions. `seen` holds ids already imported (or earlier in this batch).
function parseRevolut(text, stats, seen) {
  const rows = parseCSV(text);
  if (rows.length < 2) throw new Error('The file is empty.');
  const h = rows[0].map(x => x.trim().toLowerCase());
  const col = n => h.indexOf(n);
  const iType = col('type'), iProd = col('product'), iStart = col('started date'), iDone = col('completed date'),
        iDesc = col('description'), iAmt = col('amount'), iFee = col('fee'), iCur = col('currency'), iState = col('state');
  const iDate = iStart >= 0 ? iStart : iDone;
  if (iDate < 0 || iDesc < 0 || iAmt < 0) {
    throw new Error('This doesn\'t look like a Revolut account statement (CSV from the "Excel" option).');
  }
  const out = [];
  for (const r of rows.slice(1)) {
    const g = i => (i >= 0 && r[i] != null ? r[i].trim() : '');
    const st = g(iState).toUpperCase();
    if (st && st !== 'COMPLETED') { stats.notDone++; continue; }
    const prod = g(iProd).toLowerCase();
    if (prod && prod !== 'current') { stats.otherProduct++; continue; }
    const date = parseDate(g(iDate) || g(iDone));
    const amt = parseNum(g(iAmt)), fee = parseNum(g(iFee)) || 0;
    if (!date || isNaN(amt)) { stats.bad++; continue; }
    const t = { date, desc: g(iDesc) || '(no description)', amount: round2(amt - fee), currency: (g(iCur) || 'HUF').toUpperCase(), type: g(iType).toUpperCase() };
    t.id = [g(iDate), t.desc, g(iAmt), t.currency, t.type].join('|');
    if (seen.has(t.id)) { stats.dup++; continue; }
    seen.add(t.id); out.push(t); stats.added++;
  }
  return out;
}
const newStats = () => ({ added: 0, dup: 0, notDone: 0, otherProduct: 0, bad: 0 });
// All or nothing: if any file can't be read, nothing is added.
async function importFiles(files) {
  const stats = newStats(), seen = new Set(state.txs.map(t => t.id)), batch = [];
  for (const f of files) {
    try {
      if (/\.pdf$/i.test(f.name)) throw new Error('That\'s a PDF. For your Revolut account, export the statement in the "Excel" format (a .csv file). Investment PDFs come in a later version.');
      batch.push(...parseRevolut(await f.text(), stats, seen));
    } catch (e) {
      toast(`${files.length > 1 ? `<b>${esc(f.name)}</b>: ` : ''}${esc(e.message)}${files.length > 1 ? ' Nothing was imported.' : ''}`, true);
      return;
    }
  }
  afterImport(batch, stats);
}
function afterImport(batch, stats) {
  state.txs.push(...batch);
  state.txs.sort((a, b) => a.date.localeCompare(b.date));
  ui.month = months()[0] || null;
  save();
  ensureRates();
  const extra = [];
  if (stats.dup) extra.push(`${stats.dup} already imported`);
  if (stats.notDone) extra.push(`${stats.notDone} pending or declined`);
  if (stats.otherProduct) extra.push(`${stats.otherProduct} from savings`);
  if (stats.bad) extra.push(`${stats.bad} unreadable`);
  toast(`Imported <b>${stats.added}</b> new transaction${stats.added === 1 ? '' : 's'}.` + (extra.length ? ` Skipped ${extra.join(', ')}.` : ''));
  location.hash = '#overview';
  render();
}

/* ---------- Data views ---------- */
function currencies() {
  const c = {};
  state.txs.forEach(t => (c[t.currency] = (c[t.currency] || 0) + 1));
  return Object.keys(c).sort((a, b) => c[b] - c[a]);
}
function months() {
  return [...new Set(state.txs.map(t => t.date.slice(0, 7)))].sort().reverse();
}
// Totals in HUF. Net = income − spending; money moved into investments is part of what you kept (shown as `inv`).
function monthStats(m) {
  const txs = state.txs.filter(t => t.date.startsWith(m));
  let inc = 0, sp = 0, inv = 0, unconv = 0; const byCat = {}, counts = {};
  for (const t of txs) {
    const c = catOf(t), k = kindOf(c);
    if (k === 'ignore' || !k) continue;
    const v = hufOf(t);
    if (v == null) { unconv++; continue; }
    if (k === 'income') inc += v;
    else if (k === 'invest') inv -= v;
    else { sp -= v; byCat[c] = (byCat[c] || 0) - v; counts[c] = (counts[c] || 0) + 1; }
  }
  return { txs, inc: round2(inc), sp: round2(sp), inv: round2(inv), net: round2(inc - sp), byCat, counts, unconv, has: txs.length > 0 };
}

/* ---------- Chart geometry ---------- */
function hbar(x, y, w, h, r = 4) {
  r = Math.min(r, w, h / 2);
  return `M${x},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h - r}Q${x + w},${y + h} ${x + w - r},${y + h}H${x}Z`;
}
function vbar(x, y, w, h, r = 4) {
  r = Math.min(r, h, w / 2);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}
function niceStep(v) {
  if (v <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v))), n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
}

/* ---------- Charts ---------- */
function categoryChart(el, s) {
  const data = Object.entries(s.byCat).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  if (!data.length) { el.innerHTML = '<p class="muted">No spending this month.</p>'; return; }
  const W = el.clientWidth || 340, labelW = Math.min(130, W * 0.36), valW = 84, rowH = 34, barH = 16;
  const plotW = Math.max(30, W - labelW - valW), max = data[0][1], H = data.length * rowH;
  let svg = `<svg viewBox="0 0 ${W} ${H}" height="${H}" role="img" aria-label="Spending by category">`;
  data.forEach(([c, v], i) => {
    const y = i * rowH, w = Math.max(2, (v / max) * plotW);
    svg += `<text x="${labelW - 8}" y="${y + rowH / 2 + 4}" text-anchor="end">${esc(c.length > 18 ? c.slice(0, 17) + '…' : c)}</text>`;
    svg += `<path d="${hbar(labelW, y + (rowH - barH) / 2, w, barH)}" fill="var(--series-1)"/>`;
    svg += `<text x="${labelW + w + 6}" y="${y + rowH / 2 + 4}" class="tick">${esc(fmt(v))}</text>`;
    svg += `<rect class="hit" data-i="${i}" x="0" y="${y}" width="${W}" height="${rowH}" rx="8"><title>${esc(c)}: ${esc(fmt(v))}, ${pct(v / s.sp)} of spending, ${s.counts[c]} transactions</title></rect>`;
  });
  el.innerHTML = svg + '</svg>';
  el.querySelectorAll('[data-i]').forEach(r => r.addEventListener('click', () => {
    ui.catFilter = data[+r.dataset.i][0]; ui.search = ''; location.hash = '#transactions';
  }));
}

function trendChart(el, detailEl, tableEl) {
  const W = el.clientWidth || 340, n = W < 520 ? 6 : 12;
  const ms = []; for (let i = n - 1; i >= 0; i--) ms.push(addMonths(ui.month, -i));
  const stats = ms.map(monthStats);
  const H = 210, mL = 40, mB = 28, mT = 8, plotW = W - mL, plotH = H - mB - mT;
  const top = Math.max(...stats.map(s => Math.max(s.inc, s.sp)), 0);
  const step = niceStep(top / 4), nT = Math.max(1, Math.ceil(top / step)), max = step * nT;
  const y = v => mT + plotH - (Math.max(0, v) / max) * plotH;
  const gW = plotW / n, bW = Math.max(3, Math.min(20, (gW * 0.7 - 2) / 2));
  let svg = `<svg viewBox="0 0 ${W} ${H}" height="${H}" role="img" aria-label="Income and spending by month">`;
  for (let k = 0; k <= nT; k++) {
    const v = step * k, yy = y(v);
    svg += `<line x1="${mL}" x2="${W}" y1="${yy}" y2="${yy}" stroke="${k ? 'var(--grid)' : 'var(--axis)'}" stroke-width="1"/>`;
    svg += `<text x="${mL - 6}" y="${yy + 4}" text-anchor="end" class="muted tick">${fmtCompact(v)}</text>`;
  }
  ms.forEach((m, i) => {
    const s = stats[i], cx = mL + gW * i + gW / 2, sel = m === ui.month;
    svg += `<rect class="hit${sel ? ' sel' : ''}" data-i="${i}" x="${mL + gW * i + 1}" y="0" width="${gW - 2}" height="${H - 4}" rx="8"/>`;
    if (s.inc > 0) svg += `<path d="${vbar(cx - bW - 1, y(s.inc), bW, y(0) - y(s.inc))}" fill="var(--series-1)" pointer-events="none"/>`;
    if (s.sp > 0) svg += `<path d="${vbar(cx + 1, y(s.sp), bW, y(0) - y(s.sp))}" fill="var(--series-2)" pointer-events="none"/>`;
    svg += `<text x="${cx}" y="${H - 10}" text-anchor="middle" class="${sel ? '' : 'muted'}" ${sel ? 'font-weight="700"' : ''} pointer-events="none">${esc(monthLabel(m, 'short'))}</text>`;
  });
  el.innerHTML = svg + '</svg>';
  el.querySelectorAll('[data-i]').forEach(r => r.addEventListener('click', () => {
    const i = +r.dataset.i;
    if (stats[i].has) { ui.month = ms[i]; render(); } else toast(`No transactions in ${esc(monthLabel(ms[i]))}.`);
  }));
  const s = stats[n - 1];
  detailEl.innerHTML = `<div><span class="muted">Income</span><b>${esc(fmt(s.inc))}</b></div><div><span class="muted">Spending</span><b>${esc(fmt(s.sp))}</b></div><div><span class="muted">Net</span><b>${esc(fmt(s.net))}</b></div>`;
  const all = []; for (let i = 11; i >= 0; i--) all.push(addMonths(ui.month, -i));
  tableEl.innerHTML = `<table><thead><tr><th>Month</th><th class="num">Income</th><th class="num">Spending</th><th class="num">Net</th></tr></thead><tbody>` +
    all.reverse().map(m => { const x = monthStats(m); return `<tr><td>${esc(monthLabel(m, 'short'))} ’${m.slice(2, 4)}</td><td class="num">${esc(fmtCompact(x.inc))}</td><td class="num">${esc(fmtCompact(x.sp))}</td><td class="num">${esc(fmtCompact(x.net))}</td></tr>`; }).join('') +
    '</tbody></table>';
}

/* ---------- Views ---------- */
const TABS = { overview: 'Overview', transactions: 'Transactions', investments: 'Investments', settings: 'Settings' };
const currentTab = () => { const h = location.hash.slice(1); return TABS[h] ? h : 'overview'; };

function render() {
  const tab = currentTab();
  $('#title').textContent = TABS[tab];
  document.querySelectorAll('.tabs a').forEach(a => a.classList.toggle('active', a.dataset.tab === tab));
  if (ui.lastTab !== tab) { window.scrollTo(0, 0); ui.lastTab = tab; }
  const ms = months();
  if (ms.length && !ms.includes(ui.month)) ui.month = ms[0];
  renderMonthNav(tab, ms);
  const view = $('#view');
  if (tab === 'overview') renderOverview(view);
  else if (tab === 'transactions') renderTransactions(view);
  else if (tab === 'investments') renderInvestments(view);
  else renderSettings(view);
}

function renderMonthNav(tab, ms) {
  const nav = $('#monthNav');
  if (!ms.length || !(tab === 'overview' || tab === 'transactions')) { nav.innerHTML = ''; return; }
  const i = ms.indexOf(ui.month);
  nav.innerHTML = `<button id="prevM" aria-label="Previous month" ${i >= ms.length - 1 ? 'disabled' : ''}>‹</button>
    <select id="monthSel" aria-label="Month">${ms.map(m => `<option value="${m}" ${m === ui.month ? 'selected' : ''}>${esc(monthLabel(m))}</option>`).join('')}</select>
    <button id="nextM" aria-label="Next month" ${i <= 0 ? 'disabled' : ''}>›</button>`;
  $('#monthSel').onchange = e => { ui.month = e.target.value; render(); };
  $('#prevM').onclick = () => { ui.month = ms[i + 1]; render(); };
  $('#nextM').onclick = () => { ui.month = ms[i - 1]; render(); };
}

function emptyState() {
  return `<div class="card">
    <h2>Welcome</h2>
    <p>Import a statement from your Revolut account to see where your money goes. Everything stays on this phone.</p>
    <div class="stack">
      <button class="primary" data-action="import">Import Revolut statement</button>
      <button data-action="demo">Try it with demo data</button>
    </div>
    <p class="hint">Not sure how to export it? See the steps in Settings.</p>
  </div>`;
}

function deltaHtml(cur, prev, upIsGood, prevLabel, asPoints) {
  if (prev == null || !isFinite(prev) || (!asPoints && prev === 0)) return '<div class="delta">&nbsp;</div>';
  const d = asPoints ? cur - prev : (cur - prev) / Math.abs(prev);
  if (Math.abs(d) < 0.005) return `<div class="delta">● same as ${esc(prevLabel)}</div>`;
  const up = d > 0, good = up === upIsGood;
  const txt = asPoints ? `${(Math.abs(d) * 100).toFixed(1)} pts` : pct(Math.abs(d));
  return `<div class="delta ${good ? 'good' : 'bad'}">${up ? '▲' : '▼'} ${txt} vs ${esc(prevLabel)}</div>`;
}

function renderOverview(view) {
  if (!state.txs.length) { view.innerHTML = emptyState(); wireActions(view); return; }
  const s = monthStats(ui.month), pm = addMonths(ui.month, -1), p = monthStats(pm), prevLabel = monthLabel(pm, 'short');
  const rate = s.inc > 0 ? s.net / s.inc : null, prate = p.has && p.inc > 0 ? p.net / p.inc : null;
  const cats = Object.entries(s.byCat).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);

  let sum = `You received <b>${esc(fmt(s.inc))}</b> and spent <b>${esc(fmt(s.sp))}</b>, `;
  sum += s.net >= 0 ? `keeping <b>${esc(fmt(s.net))}</b>${rate != null ? ` (${pct(rate)} of income)` : ''}.` : `which is <b>${esc(fmt(-s.net))}</b> more than came in.`;
  if (s.inv > 0) sum += s.net >= 0 ? ` Of that, <b>${esc(fmt(s.inv))}</b> went into investments.` : ` You also put <b>${esc(fmt(s.inv))}</b> into investments.`;
  else if (s.inv < 0) sum += ` You also took <b>${esc(fmt(-s.inv))}</b> out of investments.`;
  if (cats.length) sum += ` Biggest category: <b>${esc(cats[0][0])}</b>, ${esc(fmt(cats[0][1]))} (${pct(cats[0][1] / s.sp)}).`;
  if (p.has && p.sp > 0) {
    const d = (s.sp - p.sp) / p.sp;
    sum += Math.abs(d) < 0.005 ? ` Spending was about the same as in ${esc(monthLabel(pm))}.` : ` Spending was ${pct(Math.abs(d))} ${d > 0 ? 'higher' : 'lower'} than in ${esc(monthLabel(pm))}.`;
  }
  const now = new Date(), curM = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0');
  if (ui.month === curM) sum += ' <span class="muted">This month isn\'t over yet.</span>';
  if (s.unconv) sum += ` <span class="muted">${s.unconv} transaction${s.unconv === 1 ? '' : 's'} in other currencies ${s.unconv === 1 ? 'isn\'t' : 'aren\'t'} counted yet: exchange rates need an internet connection.</span>`;
  const top = s.txs.filter(t => kindOf(catOf(t)) === 'expense' && hufOf(t) < 0).sort((a, b) => hufOf(a) - hufOf(b)).slice(0, 5);

  view.innerHTML = `
    <p class="summary">${sum}</p>
    <div class="tiles">
      <div class="tile"><div class="label">Income</div><div class="value">${esc(fmt(s.inc))}</div>${deltaHtml(s.inc, p.has ? p.inc : null, true, prevLabel)}</div>
      <div class="tile"><div class="label">Spending</div><div class="value">${esc(fmt(s.sp))}</div>${deltaHtml(s.sp, p.has ? p.sp : null, false, prevLabel)}</div>
      <div class="tile"><div class="label">Net (kept)</div><div class="value">${esc(fmt(s.net))}</div>${deltaHtml(s.net, p.has ? p.net : null, true, prevLabel)}${s.inv > 0 ? `<div class="delta">incl. ${esc(fmt(s.inv))} invested</div>` : ''}</div>
      <div class="tile"><div class="label">Savings rate</div><div class="value">${rate != null ? pct(rate) : '–'}</div>${rate != null ? deltaHtml(rate, prate, true, prevLabel, true) : '<div class="delta">No income</div>'}</div>
    </div>
    <section class="card"><h2>Spending by category</h2><div class="chart" id="catChart"></div><p class="hint">Tap a category to see its transactions.</p></section>
    <section class="card">
      <h2>Income vs spending</h2>
      <div class="legend"><span style="--c:var(--series-1)">Income</span><span style="--c:var(--series-2)">Spending</span></div>
      <div class="chart" id="trendChart"></div>
      <div class="detail" id="trendDetail"></div>
      <details><summary>Last 12 months as a table</summary><div id="trendTable"></div></details>
    </section>
    <section class="card"><h2>Biggest expenses</h2>${top.length ? '<ul class="list">' + top.map(t => `<li><div><div class="desc">${esc(t.desc)}</div><div class="meta">${esc(dayLabel(t.date))} · ${esc(catOf(t))}${t.currency !== BASE ? ` · ${esc(fmt(-t.amount, t.currency))}` : ''}</div></div><span class="amt">${esc(fmt(-hufOf(t)))}</span></li>`).join('') + '</ul>' : '<p class="muted">None.</p>'}</section>`;
  categoryChart($('#catChart'), s);
  trendChart($('#trendChart'), $('#trendDetail'), $('#trendTable'));
}

function catSelect(value, attrs = '', cls = 'catsel') {
  const grp = k => state.categories.filter(c => c.kind === k).map(c => `<option ${c.name === value ? 'selected' : ''}>${esc(c.name)}</option>`).join('');
  return `<select class="${cls}" ${attrs}>${Object.entries(KIND_LABEL).map(([k, label]) => `<optgroup label="${label}">${grp(k)}</optgroup>`).join('')}</select>`;
}

function renderTransactions(view) {
  if (!state.txs.length) { view.innerHTML = emptyState(); wireActions(view); return; }
  view.innerHTML = `
    ${ui.catFilter ? `<span class="chip">${esc(ui.catFilter)}<button id="clearCat" aria-label="Show all categories">✕</button></span>` : ''}
    <input type="search" id="search" placeholder="Search this month" value="${esc(ui.search)}">
    <div class="card" style="margin-top:.75rem;padding-top:.2rem" id="txList"></div>`;
  if ($('#clearCat')) $('#clearCat').onclick = () => { ui.catFilter = null; render(); };
  $('#search').oninput = e => { ui.search = e.target.value; renderTxList(); };
  renderTxList();
}
function renderTxList() {
  const q = ui.search.toLowerCase();
  const rows = monthStats(ui.month).txs
    .filter(t => (!ui.catFilter || catOf(t) === ui.catFilter) && (!q || t.desc.toLowerCase().includes(q)))
    .sort((a, b) => b.date.localeCompare(a.date));
  let html = '', lastDate = '';
  for (const t of rows) {
    if (t.date !== lastDate) { if (lastDate) html += '</ul>'; html += `<div class="daterow">${esc(dayLabel(t.date, true))}</div><ul class="list">`; lastDate = t.date; }
    const c = catOf(t);
    const foreign = t.currency !== BASE, huf = hufOf(t);
    html += `<li class="${kindOf(c) === 'ignore' ? 'ignored' : ''}"><div><div class="desc">${esc(t.desc)}</div><div class="meta">${catSelect(c, `data-id="${esc(t.id)}" aria-label="Category"`)}${foreign && huf != null ? `<span>≈ ${esc(fmt(huf))}</span>` : ''}</div></div>
      <span class="amt ${t.amount > 0 ? 'pos' : ''}">${t.amount > 0 ? '+' : ''}${esc(fmt(t.amount, t.currency))}</span></li>`;
  }
  if (lastDate) html += '</ul>';
  const total = rows.reduce((a, t) => a + (kindOf(catOf(t)) === 'ignore' ? 0 : (hufOf(t) || 0)), 0);
  $('#txList').innerHTML = rows.length
    ? html + `<p class="hint">${rows.length} transaction${rows.length === 1 ? '' : 's'} · total ${esc(fmt(total))}</p>`
    : '<p class="muted" style="margin-top:.8rem">No matching transactions.</p>';
  $('#txList').querySelectorAll('select[data-id]').forEach(sel => sel.addEventListener('change', () => {
    const t = state.txs.find(x => x.id === sel.dataset.id); if (!t) return;
    const same = state.txs.filter(x => x.desc.toLowerCase() === t.desc.toLowerCase());
    if (confirm(`Always put "${t.desc}" in ${sel.value}?\n\nOK: this one${same.length > 1 ? ` and the other ${same.length - 1}` : ''}, plus future imports.\nCancel: only this transaction.`)) {
      state.rules = state.rules.filter(r => r.kw !== t.desc.toLowerCase());
      state.rules.unshift({ kw: t.desc.toLowerCase(), cat: sel.value });
      same.forEach(x => delete x.cat);
    } else t.cat = sel.value;
    save(); renderTxList();
  }));
}

function renderInvestments(view) {
  view.innerHTML = `<div class="card">
    <h2>Coming soon</h2>
    <p>This is where your Revolut Invest and Lightyear portfolios will appear:</p>
    <ul>
      <li>import of their PDF statements</li>
      <li>every holding with quantity, price, value and gain</li>
      <li>live prices, with the statement price as a fallback</li>
      <li>your total net worth in HUF over time</li>
    </ul>
  </div>`;
}

function renderSettings(view) {
  const standalone = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
  const curs = currencies();
  view.innerHTML = `
    <section class="card">
      <h2>Import from Revolut</h2>
      <ol class="steps">
        <li>In the Revolut app, open your account and tap <b>…</b> → <b>Statement</b> (names can vary slightly between app versions).</li>
        <li>Choose <b>Excel</b>, pick the period, and tap <b>Generate</b>.</li>
        <li>In the share sheet, choose <b>Save to Files</b>.</li>
        <li>Come back here, tap the button below and pick the file. Already imported transactions are skipped, so overlapping periods are fine.</li>
      </ol>
      <button class="primary" style="width:100%" data-action="import">Import statement</button>
    </section>
    ${curs.some(c => c !== BASE) ? `<section class="card"><h2>Other currencies</h2><p class="muted small">You have transactions in ${esc(curs.filter(c => c !== BASE).join(', '))}. They're converted to forints with the European Central Bank's rate for that day, fetched from frankfurter.dev (only currency codes and dates are sent). Currency exchanges inside Revolut are not counted.</p></section>` : ''}
    <section class="card">
      <h2>Your data</h2>
      <p class="muted small">${state.txs.length} transactions, stored only on this phone. Back up now and then (for example to iCloud Drive) so you don't lose them if you lose or replace your phone.</p>
      <div class="stack">
        <div class="row2"><button id="backupBtn">Back up</button><button id="restoreBtn">Restore</button></div>
        <button data-action="demo">Load demo data</button>
        <button class="danger" id="clearBtn">Delete all transactions</button>
      </div>
    </section>
    <section class="card rules">
      <h2>Category rules</h2>
      <p class="muted small">A transaction goes into the category of the first rule whose keyword is in its description. Changing a category in Transactions adds a rule for you. Managing your own categories comes in the next update.</p>
      <form id="ruleForm" class="stack">
        <input type="text" id="ruleKw" placeholder="Keyword, e.g. lidl" autocomplete="off" autocapitalize="none" required>
        ${catSelect('Groceries', 'id="ruleCat"', 'field')}
        <button class="primary">Add rule</button>
      </form>
      <ul class="list rulelist">${state.rules.map((r, i) => `<li><span><b>${esc(r.kw)}</b> → ${esc(r.cat)}</span><button data-del="${i}" aria-label="Delete rule">✕</button></li>`).join('')}</ul>
      <button style="width:100%;margin-top:.75rem" id="resetRules">Reset rules to defaults</button>
    </section>
    ${standalone ? '' : `<section class="card"><h2>Install on your iPhone</h2><ol class="steps"><li>Open this page in <b>Safari</b>.</li><li>Tap the <b>Share</b> button, then <b>Add to Home Screen</b>.</li><li>Open Money from your home screen. It works offline too.</li></ol></section>`}
    <p class="muted small center">Money Tracker ${APP_VERSION}</p>`;
  wireActions(view);
  $('#backupBtn').onclick = backup;
  $('#restoreBtn').onclick = () => $('#restoreFile').click();
  $('#clearBtn').onclick = () => {
    if (!state.txs.length) return toast('There are no transactions to delete.');
    if (!confirm(`Delete all ${state.txs.length} transactions from this phone? Your category rules are kept.`)) return;
    state.txs = []; ui.month = null; ui.catFilter = null; save(); render(); toast('All transactions deleted.');
  };
  $('#ruleForm').onsubmit = e => {
    e.preventDefault();
    const kw = $('#ruleKw').value.trim().toLowerCase();
    if (!kw) return;
    const replaced = state.rules.some(r => r.kw === kw);
    state.rules = state.rules.filter(r => r.kw !== kw); // one rule per keyword; the new one wins
    state.rules.unshift({ kw, cat: $('#ruleCat').value });
    save(); render(); toast(replaced ? 'Rule updated.' : 'Rule added.');
  };
  $('#resetRules').onclick = () => { if (confirm('Replace your rules with the default list?')) { state.rules = DEFAULT_RULES.map(r => ({ ...r })); save(); render(); } };
  view.querySelectorAll('[data-del]').forEach(b => b.onclick = () => { state.rules.splice(+b.dataset.del, 1); save(); render(); });
}

function wireActions(root) {
  root.querySelectorAll('[data-action=import]').forEach(b => b.onclick = () => $('#file').click());
  root.querySelectorAll('[data-action=demo]').forEach(b => b.onclick = () => {
    if (state.txs.length && !confirm('Add demo transactions to your data? You can delete everything later in Settings.')) return;
    loadDemo();
  });
}

/* ---------- Backup ---------- */
async function backup() {
  const name = `money-backup-${new Date().toISOString().slice(0, 10)}.json`;
  const file = new File([JSON.stringify(state)], name, { type: 'application/json' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: 'Money Tracker backup' }); return; }
    catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
$('#restoreFile').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try {
    const s = JSON.parse(await f.text());
    if (!Array.isArray(s.txs)) throw new Error();
    if (!confirm(`Replace everything in the app with this backup (${s.txs.length} transactions)?`)) return;
    state = migrate(s); fxDates = {}; ui.month = null; save(); render(); ensureRates(); toast(`Restored ${s.txs.length} transactions.`);
  } catch (err) { toast('That file is not a Money Tracker backup.', true); }
};
$('#file').onchange = e => { const files = [...e.target.files]; e.target.value = ''; if (files.length) importFiles(files); };

/* ---------- Demo data (made up, in Revolut's CSV format) ---------- */
function loadDemo() {
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const pick = a => a[Math.floor(rnd() * a.length)], amt = (a, b) => String(Math.round(a + rnd() * (b - a)));
  const lines = ['Type,Product,Started Date,Completed Date,Description,Amount,Fee,Currency,State,Balance'];
  const now = new Date();
  for (let k = 5; k >= 0; k--) {
    const d0 = new Date(now.getFullYear(), now.getMonth() - k, 1);
    const ym = d0.getFullYear() + '-' + String(d0.getMonth() + 1).padStart(2, '0');
    const last = k === 0 ? now.getDate() : new Date(d0.getFullYear(), d0.getMonth() + 1, 0).getDate();
    const add = (day, type, desc, a, cur = 'HUF', st = 'COMPLETED') => {
      if (day > last) return;
      const ts = `${ym}-${String(day).padStart(2, '0')} ${String(8 + Math.floor(rnd() * 12)).padStart(2, '0')}:${String(Math.floor(rnd() * 60)).padStart(2, '0')}:00`;
      lines.push([type, 'Current', ts, ts, desc, a, '0', cur, st, ''].join(','));
    };
    add(1, 'TRANSFER', 'Salary ACME Kft', String(650000 + (k === 2 ? 90000 : 0)));
    add(2, 'TRANSFER', 'To Landlord - Rent', '-220000');
    add(3, 'TRANSFER', 'To pocket HUF Holiday', '-50000');
    add(5, 'CARD_PAYMENT', 'Netflix', '-4990');
    add(6, 'CARD_PAYMENT', 'Spotify', '-2690');
    add(12, 'CARD_PAYMENT', 'Yettel', '-8990');
    for (let i = 0; i < 8; i++) add(1 + Math.floor(rnd() * 28), 'CARD_PAYMENT', pick(['Lidl', 'Tesco', 'Spar', 'Aldi']), '-' + amt(3000, 25000));
    for (let i = 0; i < 5; i++) add(1 + Math.floor(rnd() * 28), 'CARD_PAYMENT', pick(['Wolt', 'Starbucks', 'Pizza Me', 'Bolt Food']), '-' + amt(2000, 12000));
    for (let i = 0; i < 3; i++) add(1 + Math.floor(rnd() * 28), 'CARD_PAYMENT', 'Bolt', '-' + amt(1500, 5000));
    add(14, 'CARD_PAYMENT', 'MOL', '-' + amt(18000, 28000));
    add(9 + Math.floor(rnd() * 10), 'CARD_PAYMENT', pick(['eMAG', 'Zara', 'Decathlon', 'IKEA']), '-' + amt(8000, 45000));
    add(18, 'CARD_PAYMENT', 'dm', '-' + amt(2000, 9000));
    add(20, 'ATM', 'Cash withdrawal at ATM', '-30000');
    add(22, 'CARD_PAYMENT', 'Cinema City', '-' + amt(2500, 6000));
    add(24, 'TOPUP', 'Top-Up by *4821', '40000');
    add(4, 'TRANSFER', 'To Lightyear', '-40000');
    if (k === 1) { add(10, 'CARD_PAYMENT', 'Wizz Air', '-45000'); add(11, 'CARD_PAYMENT', 'Airbnb', '-110000'); add(13, 'CARD_PAYMENT', 'Hotel Sacher Wien', '-180.00', 'EUR'); }
    if (k === 3) add(16, 'REFUND', 'eMAG', '8000');
    add(26, 'EXCHANGE', 'Exchanged to EUR', '-20000');
    add(26, 'EXCHANGE', 'Exchanged from HUF', '50.00', 'EUR');
    if (k === 0) add(last, 'CARD_PAYMENT', 'Lidl', '-6400', 'HUF', 'PENDING');
  }
  const stats = newStats();
  afterImport(parseRevolut(lines.join('\n'), stats, new Set(state.txs.map(t => t.id))), stats);
}

/* ---------- Start ---------- */
addEventListener('hashchange', render);
let resizeT; addEventListener('resize', () => { clearTimeout(resizeT); resizeT = setTimeout(() => { if (currentTab() === 'overview') render(); }, 150); });

(async function start() {
  const timeout = new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 4000));
  try { state = migrate(await Promise.race([idb.get('state'), timeout])); }
  catch (e) { toast('Storage is unavailable, so data won\'t be kept after closing. (Private browsing?)', true); }
  render();
  ensureRates();
  addEventListener('online', () => { fxFailed.clear(); ensureRates(); });
  window.appReady = true;
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
