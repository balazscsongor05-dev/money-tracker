'use strict';
/* Money Tracker – phone app (Phase 1) */
const APP_VERSION = '1.45';
const IGN = 'Internal (ignored)';
const BASE = 'HUF'; // all totals are shown in forints
const CASH = 'Cash'; // category of ATM withdrawals
const VIA = 'Income via my bank'; // money moved in from your own other bank account, when your income arrives there

// Kinds: expense = spending, income, invest = money put into (or taken out of) investments, ignore = own money moving.
// Shown in the chosen language (i18n.js)
const KIND_LABEL = new Proxy({ expense: 'Spending', income: 'Income', invest: 'Investing', ignore: 'Not counted' }, { get: (o, k) => (k in o ? L(o[k]) : undefined) });
const DEFAULT_CATEGORIES = [
  ['Groceries', 'expense'], ['Eating out', 'expense'], ['Transport', 'expense'], ['Shopping', 'expense'],
  ['Bills & utilities', 'expense'], ['Subscriptions', 'expense'], ['Health & beauty', 'expense'],
  ['Travel', 'expense'], ['Entertainment', 'expense'], ['Bank fees', 'expense'], ['Cash', 'expense'], ['Transfers out', 'expense'], ['Other', 'expense'],
  ['Salary', 'income'], [VIA, 'income'], ['Interest', 'income'], ['Transfers in', 'income'], ['Refunds', 'income'], ['Other income', 'income'],
  ['Investments', 'invest'],
  ['Savings', 'ignore'], ['Top-ups', 'ignore'], [IGN, 'ignore']
].map(([name, kind]) => ({ name, kind }));

// First match wins. Keywords match whole words in the description, case-insensitive.
const DEFAULT_RULES = [
  ['pocket', 'Savings'], ['savings vault', 'Savings'], ['to savings', 'Savings'], ['from savings', 'Savings'], ['megtakarítási számla', 'Savings'],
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
  return { version: 7, txs: [], rules: DEFAULT_RULES.map(r => ({ ...r })), categories: DEFAULT_CATEGORIES.map(c => ({ ...c, role: c.name })), fx: {}, receipts: [], productRules: {}, loans: [],
    savings: [], wallet: [], items: [], bankSnaps: [], owner: null, incomeVia: null, khPeriods: [] };
}
function migrate(s) {
  if (!s || !Array.isArray(s.txs)) return freshState();
  if (!Array.isArray(s.receipts)) s.receipts = [];
  if (!Array.isArray(s.loans)) s.loans = [];
  for (const k of ['savings', 'wallet', 'items', 'bankSnaps']) if (!Array.isArray(s[k])) s[k] = [];
  if (!s.productRules || typeof s.productRules !== 'object') s.productRules = {};
  if (!Array.isArray(s.rules)) s.rules = DEFAULT_RULES.map(r => ({ ...r }));
  if (!Array.isArray(s.categories)) s.categories = DEFAULT_CATEGORIES.map(c => ({ ...c }));
  if (!s.fx || typeof s.fx !== 'object') s.fx = {};
  if (!s.version) s.version = 1;
  if (s.version < 3) {
    // 1.1: Investing type, top-ups no longer count as income, narrower default rules.
    for (const c of DEFAULT_CATEGORIES) if (!s.categories.some(x => x.name === c.name)) s.categories.push({ ...c });
    const top = s.categories.find(c => c.name === 'Top-ups');
    if (top && top.kind === 'income') top.kind = 'ignore';
    s.rules = s.rules.filter(r => !RETIRED_RULES.some(([kw, cat]) => r.kw === kw && r.cat === cat));
    for (const r of DEFAULT_RULES) if (!s.rules.some(x => x.kw === r.kw)) s.rules.push({ ...r });
    delete s.currency;
  }
  if (s.version < 4) {
    // 1.6: transfers to and from savings vaults get their own category (still not spending or income); interest is income.
    for (const c of DEFAULT_CATEGORIES) if (!s.categories.some(x => x.name === c.name)) s.categories.push({ ...c });
    for (const r of s.rules) if (r.cat === IGN && ['pocket', 'savings vault', 'to savings', 'from savings'].includes(r.kw)) r.cat = 'Savings';
    for (const r of DEFAULT_RULES) if (!s.rules.some(x => x.kw === r.kw)) s.rules.push({ ...r });
  }
  if (s.version < 5) { // 1.7: income that arrives at another bank and is moved to Revolut
    for (const c of DEFAULT_CATEGORIES) if (!s.categories.some(x => x.name === c.name)) s.categories.push({ ...c });
    if (!('incomeVia' in s)) s.incomeVia = null;
  }
  if (s.version < 6) { // 1.8: K&H account
    for (const c of DEFAULT_CATEGORIES) if (!s.categories.some(x => x.name === c.name)) s.categories.push({ ...c });
  }
  if (!Array.isArray(s.khPeriods)) s.khPeriods = [];
  if (s.version < 7) { // 1.21: built-in categories keep their job in the app when renamed
    for (const c of s.categories) if (!c.role && DEFAULT_CATEGORIES.some(d => d.name === c.name)) c.role = c.name;
  }
  if (!s.budgets || typeof s.budgets !== 'object' || Array.isArray(s.budgets)) s.budgets = {};
  migrateBank(s);
  s.version = 7;
  return s;
}
let state = freshState();
let saveTimer = null;
const writeNow = () => { saveTimer = null; idb.set('state', state).catch(e => toast(L('Could not save: {e}', { e: esc(e.message) }), true)); };
function save() { cashMemo = null; clearTimeout(saveTimer); saveTimer = setTimeout(writeNow, 100); if (state.push && state.push.on) scheduleReminderSync(); }
// Don't lose the last change if the app is closed right after it.
const flushSave = () => { if (saveTimer) { clearTimeout(saveTimer); writeNow(); } };
addEventListener('pagehide', flushSave);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushSave(); });

const ui = { month: null, catFilter: null, search: '', lastTab: null, prodGroup: null, openReceipt: null };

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
// Your own name in a transfer ("Ferenc C Balazs", "BALÁZS FERENC CSONGOR"): at least two parts of it.
function ownName(desc) {
  if (!state.owner) return false;
  const d = ' ' + norm(desc).replace(/[^a-z0-9]+/g, ' ') + ' ', parts = norm(state.owner).split(/[^a-z0-9]+/).filter(p => p.length >= 2);
  return parts.filter(p => d.includes(' ' + p + ' ')).length >= Math.min(2, parts.length);
}
// Your own money moving: the other side of the payment has your name. Only who it's from or to counts, never the note:
// a university or an employer writes your name in its note ("ösztöndíj – Balázs …"), and that's income.
// t.who: the bank's name for the other side (live data); otherwise the description up to the note (" · " or " – ").
const whoOf = t => t.who || String(t.desc || '').split(/ · | – /)[0];
const isOwn = t => !!t.own || ownName(whoOf(t));
const khCovers = d => state.khPeriods.some(p => p.from <= d && d <= p.to);
function catOf(t) {
  if (t.loan) return LOAN_CAT; // lent / borrowed / repaid: not spending or income
  if (t.shareOf) { const e = shareTarget(t); if (e) return catOf(e); } // a friend's share of a bill you paid: money back, not income
  if (t.cat && kindOf(t.cat)) return t.cat;
  if (t.acct === 'savings') return kindOf(R('Interest')) ? R('Interest') : 'Other income'; // interest paid into a vault
  if ((t.type === 'EXCHANGE' || t.pair) && kindOf(IGN)) return IGN; // pair: K&H <-> Revolut, seen on both sides
  // Money moving between your own accounts (top-ups, transfers in your own name). If your income arrives at your
  // other bank and you move it here, money in from there is your income (and money sent back takes it off).
  // Once K&H statements cover a day, your income is counted where it arrives (at K&H) and moving it is just moving.
  const own = isOwn(t);
  if ((own || t.type === 'TOPUP') && t.acct !== 'kh' && state.incomeVia && kindOf(VIA) && !khCovers(t.date)) return VIA;
  if (own && kindOf(IGN)) return IGN;
  for (const r of state.rules) if (kwMatch(t.desc, r.kw) && kindOf(r.cat)) return r.cat;
  const pick = (...names) => names.map(R).find(kindOf) || (t.amount > 0 ? 'Other income' : 'Other');
  switch (t.type) {
    case 'ATM': return pick('Cash');
    case 'REFUND': case 'CARD_REFUND': return pick('Refunds');
    case 'TOPUP': return pick('Top-ups');
    case 'PAYROLL': return pick('Salary');
    case 'FEE': return pick('Bank fees');
    case 'INTEREST': return pick('Interest');
    case 'TRANSFER': return t.amount > 0 ? pick('Transfers in') : pick('Transfers out');
  }
  return t.amount > 0 ? 'Other income' : 'Other';
}
const ZERO_DEC = ['HUF', 'JPY', 'KRW', 'ISK', 'CLP', 'VND'];
function fmt(v, cur = BASE) {
  const z = ZERO_DEC.includes(cur);
  try {
    const s = new Intl.NumberFormat(LOC(), { style: 'currency', currency: cur, minimumFractionDigits: z ? 0 : 2, maximumFractionDigits: z ? 0 : 2 }).format(v);
    return cur === 'HUF' ? s.replace('HUF', 'Ft') : s; // German writes "HUF"; forints read best as Ft in every language
  } catch (e) { return v.toFixed(z ? 0 : 2) + ' ' + cur; }
}
const fmtCompact = v => new Intl.NumberFormat(LOC(), { notation: 'compact', maximumFractionDigits: 1 }).format(v);
const pct = v => { const s = (v * 100).toFixed(Math.abs(v) < 0.1 ? 1 : 0); return (LANG === 'en' ? s : s.replace('.', ',')) + (LANG === 'de' ? ' %' : '%'); };
function monthLabel(m, style = 'long') {
  const [y, mo] = m.split('-').map(Number);
  return new Date(y, mo - 1, 1).toLocaleDateString(LOC(), style === 'long' ? { month: 'long', year: 'numeric' } : { month: 'short' });
}
function dayLabel(d, withWeekday) {
  const [y, m, dd] = d.split('-').map(Number);
  return new Date(y, m - 1, dd).toLocaleDateString(LOC(), withWeekday ? { weekday: 'long', day: 'numeric', month: 'long' } : { day: 'numeric', month: 'short' });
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
  const need = {}, today0 = todayISO();
  const want = (cur, date) => {
    if (cur === BASE || fxFailed.has(cur)) return;
    const n = need[cur] || (need[cur] = { min: date, max: date });
    if (date < n.min) n.min = date; if (date > n.max) n.max = date;
  };
  for (const t of state.txs) want(t.currency, t.date);
  // Balance-sheet values in other currencies are shown at today's rate (and at month ends in between).
  for (const i of state.items) for (const x of i.snaps) { want(i.cur, x.date); want(i.cur, today0); }
  for (const i of state.items) if (i.holdings) for (const h of i.holdings.list) { want(h.cur, i.holdings.date); want(h.cur, today0); }
  for (const p of Object.values(state.prices || {})) want(p.cur, today0);
  for (const x of [...state.savings, ...state.bankSnaps]) if (x.amount) { want(x.cur, x.date); want(x.cur, today0); }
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
  if (rows.length < 2) throw new Error(L('The file is empty.'));
  const h = rows[0].map(x => x.trim().toLowerCase());
  const col = n => h.indexOf(n);
  const iType = col('type'), iProd = col('product'), iStart = col('started date'), iDone = col('completed date'),
        iDesc = col('description'), iAmt = col('amount'), iFee = col('fee'), iCur = col('currency'), iState = col('state'), iBal = col('balance');
  const iDate = iStart >= 0 ? iStart : iDone;
  if (iDate < 0 || iDesc < 0 || iAmt < 0) {
    throw new Error(L('This doesn\'t look like a Revolut account statement (CSV from the "Excel" option).'));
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
    const t = { date, desc: g(iDesc) || '(no description)', amount: round2(amt - fee), currency: (g(iCur) || 'HUF').toUpperCase(), type: g(iType).toUpperCase(), src: 'csv' };
    const bal = parseNum(g(iBal)); if (!isNaN(bal)) t.bal = bal;
    t.id = [g(iDate), t.desc, g(iAmt), t.currency, t.type].join('|');
    if (seen.has(t.id)) { stats.dup++; fillBalance(stats.byId && stats.byId.get(t.id), t); continue; }
    const tw = twinOf(t, out, stats.used);
    if (tw) { stats.dup++; fillBalance(tw, t); continue; }
    seen.add(t.id); out.push(t); stats.added++;
  }
  return out;
}
const newStats = () => ({ added: 0, dup: 0, notDone: 0, otherProduct: 0, bad: 0, used: new Set(), byId: new Map(state.txs.map(t => [t.id, t])) });
// A statement imported earlier without balances gets them from a newer import of the same transactions.
function fillBalance(old, t) { if (old && old.bal == null && t.bal != null) old.bal = t.bal; }
// The same Revolut transaction from a CSV and from a PDF: same currency and amount, and the same balance after it
// (or, if one of them has no balance, dates at most 3 days apart). Each one is matched once.
function twinOf(t, batch, used) {
  const dn = d => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 864e5;
  const src = x => x.src || 'csv';
  const hit = [...state.txs, ...batch].find(x => !x.manual && !x.acct && !t.acct && !used.has(x) && src(x) !== src(t) && x.currency === t.currency &&
    Math.abs(x.amount - t.amount) < 0.005 && (x.bal != null && t.bal != null ? Math.abs(x.bal - t.bal) < 0.005 : Math.abs(dn(x.date) - dn(t.date)) <= 3));
  if (hit) used.add(hit);
  return hit;
}
// Transactions from a K&H statement (a separate account: never matched with Revolut ones).
function khTransactions(res, stats, seen) {
  const out = [];
  for (const x of res.txs) {
    const t = { ...x, amount: round2(x.amount), acct: 'kh', src: 'kh' };
    if (!t.own) delete t.own;
    t.id = ['kh', t.bdate, t.ref || t.desc, t.amount].join('|');
    if (seen.has(t.id)) { stats.dup++; continue; }
    // Already here from the live K&H connection: keep that one, with the statement's balance.
    const dd = (a, b) => (a && b ? Math.abs(dayNum(a) - dayNum(b)) : Infinity), far = x => Math.min(dd(x.date, t.date), dd(x.bdate, t.bdate));
    const live = state.txs.filter(x => x.acct === 'kh' && x.src === 'eb' && !stats.used.has(x) && x.currency === t.currency && Math.abs(x.amount - t.amount) < 0.005 && far(x) <= 3).sort((a, b) => far(a) - far(b))[0];
    if (live) { stats.used.add(live); stats.dup++; fillBalance(live, t); live.bdate = t.bdate; if (t.type) live.type = t.type; if (t.own) live.own = true; if (t.cardCur) live.cardCur = t.cardCur; delete live.pending; continue; }
    seen.add(t.id); out.push(t); stats.added++;
  }
  return out;
}
// Transactions from a Revolut PDF statement.
function pdfTransactions(res, stats, seen, batch) {
  const out = [];
  for (const x of res.txs) {
    const t = { ...x, amount: round2(x.amount), src: 'pdf' };
    t.id = ['pdf', t.date, t.amount, t.bal, t.currency].join('|');
    if (seen.has(t.id)) { stats.dup++; continue; }
    const tw = twinOf(t, [...batch, ...out], stats.used);
    if (tw) { stats.dup++; fillBalance(tw, t); continue; }
    seen.add(t.id); out.push(t); stats.added++;
  }
  return out;
}
// All or nothing: if any file can't be read, nothing is added.
async function importFiles(files) {
  const stats = newStats(), seen = new Set(state.txs.map(t => t.id)), batch = [], pdfs = [];
  for (const f of files) {
    try {
      if (/\.pdf$/i.test(f.name) || f.type === 'application/pdf') {
        sheet.show(`<h2>${L('Reading {name}…', { name: esc(f.name) })}</h2><p class="hint">${L('The first time, the PDF reader (about 2 MB) is downloaded once. Your statement never leaves the phone.')}</p>`);
        let lines;
        try { lines = await pdfToLines(new Uint8Array(await f.arrayBuffer())); }
        catch (e) { throw new Error(navigator.onLine === false ? L('The PDF reader isn\'t downloaded yet. Connect to the internet once and try again.') : L('Couldn\'t open this PDF.')); }
        const res = parseStatementPdf(lines);
        if (res.kind === 'bank') batch.push(...pdfTransactions(res, stats, seen, batch));
        if (res.kind === 'kh') batch.push(...khTransactions(res, stats, seen));
        pdfs.push(res);
      } else batch.push(...parseRevolut(await f.text(), stats, seen));
    } catch (e) {
      sheet.hide();
      toast(`${files.length > 1 ? `<b>${esc(f.name)}</b>: ` : ''}${esc(e.message)}${files.length > 1 ? ' ' + L('Nothing was imported.') : ''}`, true);
      return;
    }
  }
  sheet.hide();
  const notes = pdfs.flatMap(r => r.kind === 'bank' ? applyBankPdf(r) : r.kind === 'kh' ? applyKhPdf(r) : applyInvestPdf(r));
  const onlyInvest = pdfs.length && pdfs.every(r => r.kind === 'invest');
  afterImport(batch, stats, notes, onlyInvest ? '#wealth' : '#overview');
}
function afterImport(batch, stats, notes = [], go = '#overview') {
  state.txs.push(...batch);
  state.txs.sort((a, b) => a.date.localeCompare(b.date));
  linkReceipts();
  ui.month = months()[0] || null;
  save();
  ensureRates();
  const extra = [];
  if (stats.dup) extra.push(L('{n} already imported', { n: stats.dup }));
  if (stats.notDone) extra.push(L('{n} pending or declined', { n: stats.notDone }));
  if (stats.otherProduct) extra.push(L('{n} from savings', { n: stats.otherProduct }));
  if (stats.bad) extra.push(L('{n} unreadable', { n: stats.bad }));
  const msg = go === '#wealth' && !stats.added && !stats.dup ? '' : Ln(stats.added, 'Imported <b>{n}</b> new transaction.', 'Imported <b>{n}</b> new transactions.') + (extra.length ? ' ' + L('Skipped {list}.', { list: extra.join(', ') }) : '');
  toast([msg, notes.length ? L('Balance sheet: {notes}.', { notes: esc(notes.join(', ').replace(/\.$/, '')) }) : ''].filter(Boolean).join(' '));
  location.hash = go;
  render();
}

/* ---------- Data views ---------- */
function currencies() {
  const c = {};
  state.txs.forEach(t => (c[t.currency] = (c[t.currency] || 0) + 1));
  return Object.keys(c).sort((a, b) => c[b] - c[a]);
}
function months() {
  return [...new Set([...state.txs, ...state.receipts].map(t => t.date.slice(0, 7)))].sort().reverse();
}
// Cash as a wallet: each cash expense entered by hand is paid from the most recent ATM withdrawal made on or
// before that day (even in an earlier month) that still has money left. Covered amounts stop counting as "Cash",
// so every forint is counted once, in the month it was spent. Cash beyond all withdrawals counts in full.
let cashMemo = null; // recomputed after every change (save() clears it)
function cashAllocation() {
  if (cashMemo) return cashMemo;
  const wds = [], entries = [];
  for (const t of state.txs) {
    const v = hufOf(t);
    if (v == null || !v || t.excluded) continue;
    if (t.manual && t.pay === 'cash') {
      // Cash lent / paid back to someone leaves the wallet; cash borrowed / repaid to you comes into it.
      if (t.loan) { if (v < 0) entries.push({ t, amt: -v, loan: true }); else wds.push({ t, left: v, inflow: true }); }
      else if (v < 0 && kindOf(catOf(t)) === 'expense') entries.push({ t, amt: -v });
    } else if (!t.manual && v < 0 && catOf(t) === CASH && kindOf(CASH) === 'expense') wds.push({ t, left: -v });
  }
  wds.sort((a, b) => a.t.date.localeCompare(b.t.date));
  entries.sort((a, b) => a.t.date.localeCompare(b.t.date));
  const covered = {}, spentLater = {}, fromEarlier = {};
  for (const e of entries) {
    let need = e.amt;
    for (let i = wds.length - 1; i >= 0 && need > 0; i--) {
      const w = wds[i];
      if (w.left <= 0 || w.t.date > e.t.date) continue;
      const take = Math.min(need, w.left);
      w.left -= take; need -= take;
      if (w.inflow) continue; // cash that came in from a loan was never counted as spending
      covered[w.t.id] = (covered[w.t.id] || 0) + take;
      if (w.t.date.slice(0, 7) !== e.t.date.slice(0, 7)) {
        spentLater[w.t.id] = (spentLater[w.t.id] || 0) + take;
        if (!e.loan) fromEarlier[e.t.id] = (fromEarlier[e.t.id] || 0) + take;
      }
    }
  }
  return (cashMemo = { covered, spentLater, fromEarlier });
}

// Totals in HUF. Net = income − spending; money moved into investments is part of what you kept (shown as `inv`).
function monthStats(m) {
  const all = state.txs.filter(t => t.date.startsWith(m)), txs = all.filter(t => !t.excluded);
  const counted = txs.filter(t => !t.spread).map(t => ({ t, v: hufOf(t) })).concat(spreadIn(m));
  const alloc = cashAllocation();
  let inc = 0, sp = 0, inv = 0, unconv = 0, withdrawn = 0, itemised = 0, covered = 0, fromEarlier = 0, spentLater = 0;
  const byCat = {}, counts = {}, incByCat = {}, bySub = {}; // byCat, incByCat: per main category; bySub: per subcategory
  for (const { t, v } of counted) {
    const c = catOf(t), k = kindOf(c), top = topOf(c);
    if (k === 'ignore' || !k) continue;
    if (v == null) { unconv++; continue; }
    if (top !== c) bySub[c] = (bySub[c] || 0) + Math.abs(v) * (k === 'income' ? Math.sign(v) : -Math.sign(v));
    if (k === 'income') { inc += v; incByCat[top] = (incByCat[top] || 0) + v; }
    else if (k === 'invest') inv -= v;
    else {
      sp -= v; byCat[top] = (byCat[top] || 0) - v; counts[top] = (counts[top] || 0) + 1;
      if (t.manual && t.pay === 'cash') { itemised -= v; fromEarlier += alloc.fromEarlier[t.id] || 0; }
      else if (c === CASH && !t.manual) { withdrawn -= v; covered += alloc.covered[t.id] || 0; spentLater += alloc.spentLater[t.id] || 0; }
    }
  }
  // The part of this month's withdrawals that cash expenses (this month or later) account for is no longer
  // "Cash": those expenses count in their own categories, in the month they were spent.
  if (covered) { sp -= covered; byCat[CASH] -= covered; if (byCat[CASH] <= 0.5) delete byCat[CASH]; }
  const fg = forgivenIn(m);
  if (fg.sp) { sp += fg.sp; byCat.Other = (byCat.Other || 0) + fg.sp; }
  if (fg.inc) { inc += fg.inc; incByCat['Other income'] = (incByCat['Other income'] || 0) + fg.inc; }
  const cash = { withdrawn: round2(withdrawn), itemised: round2(itemised), rest: round2(withdrawn - covered),
    fromEarlier: round2(fromEarlier), spentLater: round2(spentLater) };
  return { txs, counted, deleted: all.filter(t => t.excluded), inc: round2(inc), sp: round2(sp), inv: round2(inv), net: round2(inc - sp), byCat, incByCat, bySub, counts, unconv, cash, has: txs.length > 0 || counted.length > 0 };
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
  if (!data.length) { el.innerHTML = `<p class="muted">${L('No spending this month.')}</p>`; return; }
  const max = data[0][1];
  el.innerHTML = '<ul class="catbars">' + data.map(([c, v], i) => {
    const lbl = c === CASH && s.cash.itemised > 0 ? L('Cash, not itemised') : cn(c);
    return `<li><button class="catbar" data-i="${i}" aria-label="${esc(L('{name}: {amount}, {pct} of spending', { name: lbl, amount: fmt(v), pct: pct(v / s.sp) }))}">${catIcon(c)}
      <span class="cb-main"><span class="cb-top"><span class="cb-name">${esc(lbl)}</span><span class="cb-amt">${esc(fmt(v))}</span></span>
      <span class="cb-track"><i style="width:${Math.max(2, Math.round(v / max * 100))}%;background:${catColor(c)}"></i></span></span></button></li>`;
  }).join('') + '</ul>';
  el.querySelectorAll('[data-i]').forEach(r => r.addEventListener('click', () => {
    const c = data[+r.dataset.i][0];
    if (childrenOf(c).some(x => s.bySub[x.name])) return openSplit(c, s);
    ui.catFilter = c; ui.search = ''; location.hash = '#transactions';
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
  let svg = `<svg viewBox="0 0 ${W} ${H}" height="${H}" role="img" aria-label="${esc(L('Income and spending by month'))}">`;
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
    if (stats[i].has) { ui.month = ms[i]; render(); } else toast(L('No transactions in {month}.', { month: esc(monthLabel(ms[i])) }));
  }));
  const s = stats[n - 1];
  detailEl.innerHTML = `<div><span class="muted">${L('Income')}</span><b>${esc(fmt(s.inc))}</b></div><div><span class="muted">${L('Spending')}</span><b>${esc(fmt(s.sp))}</b></div><div><span class="muted">${L('Net')}</span><b>${esc(fmt(s.net))}</b></div>`;
  const all = []; for (let i = 11; i >= 0; i--) all.push(addMonths(ui.month, -i));
  tableEl.innerHTML = `<table><thead><tr><th>${L('Month')}</th><th class="num">${L('Income')}</th><th class="num">${L('Spending')}</th><th class="num">${L('Net')}</th></tr></thead><tbody>` +
    all.reverse().map(m => { const x = monthStats(m); return `<tr><td>${esc(monthLabel(m, 'short'))} ’${m.slice(2, 4)}</td><td class="num">${esc(fmtCompact(x.inc))}</td><td class="num">${esc(fmtCompact(x.sp))}</td><td class="num">${esc(fmtCompact(x.net))}</td></tr>`; }).join('') +
    '</tbody></table>';
}

/* ---------- Views ---------- */
const TABS = new Proxy({ overview: 'Overview', transactions: 'Transactions', wealth: 'Wealth', settings: 'Settings' }, { get: (o, k) => (k in o ? L(o[k]) : undefined) });
const currentTab = () => { const h = location.hash.slice(1) === 'investments' ? 'wealth' : location.hash.slice(1); return TABS[h] ? h : 'overview'; };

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
  else if (tab === 'wealth') renderWealth(view);
  else renderSettings(view);
  checkBudgetAlerts();
}

function renderMonthNav(tab, ms) {
  const nav = $('#monthNav');
  if (!ms.length || !(tab === 'overview' || tab === 'transactions')) { nav.innerHTML = ''; return; }
  if (tab === 'overview' && ui.ov === 'pl') { // the statement shows a whole year
    const ys = plYears(), y = ui.plYear || ui.month.slice(0, 4), j = ys.indexOf(y);
    nav.innerHTML = `<button id="prevM" aria-label="${L('Previous year')}" ${j >= ys.length - 1 ? 'disabled' : ''}>‹</button>
      <select id="monthSel" aria-label="${L('Year')}">${ys.map(x => `<option ${x === y ? 'selected' : ''}>${x}</option>`).join('')}</select>
      <button id="nextM" aria-label="${L('Next year')}" ${j <= 0 ? 'disabled' : ''}>›</button>`;
    $('#monthSel').onchange = e => { ui.plYear = e.target.value; render(); };
    $('#prevM').onclick = () => { ui.plYear = ys[j + 1]; render(); };
    $('#nextM').onclick = () => { ui.plYear = ys[j - 1]; render(); };
    return;
  }
  const i = ms.indexOf(ui.month);
  nav.innerHTML = `<button id="prevM" aria-label="${L('Previous month')}" ${i >= ms.length - 1 ? 'disabled' : ''}>‹</button>
    <select id="monthSel" aria-label="${L('Month')}">${ms.map(m => `<option value="${m}" ${m === ui.month ? 'selected' : ''}>${esc(monthLabel(m))}</option>`).join('')}</select>
    <button id="nextM" aria-label="${L('Next month')}" ${i <= 0 ? 'disabled' : ''}>›</button>`;
  $('#monthSel').onchange = e => { ui.month = e.target.value; render(); };
  $('#prevM').onclick = () => { ui.month = ms[i + 1]; render(); };
  $('#nextM').onclick = () => { ui.month = ms[i - 1]; render(); };
}

function emptyState() {
  return `<div class="card">
    <h2>${L('Welcome')}</h2>
    <p>${L('Import a statement from your Revolut account to see where your money goes. Everything stays on this phone.')}</p>
    <div class="stack">
      <button class="primary" data-action="import">${L('Import Revolut statement')}</button>
      <button data-action="expense">💵 ${L('Add a cash expense')}</button>
      <button data-action="demo">${L('Try it with demo data')}</button>
    </div>
    <p class="hint">${L('Not sure how to export it? See the steps in Settings.')}</p>
  </div>`;
}

function deltaHtml(cur, prev, upIsGood, prevLabel, asPoints) {
  if (prev == null || !isFinite(prev) || (!asPoints && prev === 0)) return '<div class="delta">&nbsp;</div>';
  const d = asPoints ? cur - prev : (cur - prev) / Math.abs(prev);
  if (Math.abs(d) < 0.005) return `<div class="delta">● ${L('same as {prev}', { prev: esc(prevLabel) })}</div>`;
  const up = d > 0, good = up === upIsGood;
  const txt = asPoints ? L('{n} pts', { n: (Math.abs(d) * 100).toLocaleString(LOC(), { minimumFractionDigits: 1, maximumFractionDigits: 1 }) }) : pct(Math.abs(d));
  return `<div class="delta ${good ? 'good' : 'bad'}">${up ? '▲' : '▼'} ${L('{change} vs {prev}', { change: txt, prev: esc(prevLabel) })}</div>`;
}

// Asked once, when there are top-ups or transfers from your own name: is that where your income comes from?
const ownMoves = () => state.txs.filter(t => !t.manual && !t.excluded && t.acct !== 'kh' && t.acct !== 'savings' && (t.type === 'TOPUP' || isOwn(t)));
function viaQuestionHtml() {
  if (state.incomeVia != null || bankOn('kh')) return ''; // with K&H live, income counts where it arrives
  const n = ownMoves().filter(t => t.amount > 0).length;
  if (!n) return '';
  return `<section class="card ask"><h2>${L('Where does your income arrive?')}</h2>
    <p class="small">${Ln(n, 'You have {n} top-up or transfer from your own account. If your salary arrives at another bank and you move it to Revolut, the app can count that money as your income (and money you send back takes it off).', 'You have {n} top-ups or transfers from your own account. If your salary arrives at another bank and you move it to Revolut, the app can count that money as your income (and money you send back takes it off).')}</p>
    <div class="row2"><button data-via="no">${L('No, ignore them')}</button><button class="primary" data-via="yes">${L('Yes, count as income')}</button></div></section>`;
}
function setIncomeVia(on) {
  state.incomeVia = on; save(); render();
  toast(on ? L('Money from your own bank now counts as income (category “{cat}”). You can change this in Settings.', { cat: esc(cn(VIA)) }) : L('Top-ups and your own transfers stay not counted. You can change this in Settings.'));
}

function renderOverview(view) {
  if (!state.txs.length && !state.receipts.length) { view.innerHTML = emptyState(); wireActions(view); return; }
  if (ui.ov === 'pl') { renderPL(view); return; }
  const s = monthStats(ui.month), pm = addMonths(ui.month, -1), p = monthStats(pm), prevLabel = monthLabel(pm, 'short');
  const rate = s.inc > 0 ? s.net / s.inc : null, prate = p.has && p.inc > 0 ? p.net / p.inc : null;
  const cats = Object.entries(s.byCat).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);

  const B = v => `<b>${esc(fmt(v))}</b>`;
  let sum = s.net >= 0
    ? (rate != null ? L('You received {inc} and spent {sp}, keeping {net} ({pct} of income).', { inc: B(s.inc), sp: B(s.sp), net: B(s.net), pct: pct(rate) })
      : L('You received {inc} and spent {sp}, keeping {net}.', { inc: B(s.inc), sp: B(s.sp), net: B(s.net) }))
    : L('You received {inc} and spent {sp}, which is {over} more than came in.', { inc: B(s.inc), sp: B(s.sp), over: B(-s.net) });
  if (s.inv > 0) sum += ' ' + (s.net >= 0 ? L('Of that, {inv} went into investments.', { inv: B(s.inv) }) : L('You also put {inv} into investments.', { inv: B(s.inv) }));
  else if (s.inv < 0) sum += ' ' + L('You also took {inv} out of investments.', { inv: B(-s.inv) });
  if (cats.length) sum += ' ' + L('Biggest category: {cat}, {amount} ({pct}).', { cat: `<b>${esc(cn(cats[0][0]))}</b>`, amount: esc(fmt(cats[0][1])), pct: pct(cats[0][1] / s.sp) });
  if (p.has && p.sp > 0) {
    const d = (s.sp - p.sp) / p.sp, month = esc(monthLabel(pm));
    sum += ' ' + (Math.abs(d) < 0.005 ? L('Spending was about the same as in {month}.', { month }) : d > 0 ? L('Spending was {pct} higher than in {month}.', { pct: pct(d), month }) : L('Spending was {pct} lower than in {month}.', { pct: pct(-d), month }));
  }
  const now = new Date(), curM = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0');
  if (ui.month === curM) sum += ` <span class="muted">${L('This month isn\'t over yet.')}</span>`;
  if (s.unconv) sum += ` <span class="muted">${Ln(s.unconv, '{n} transaction in other currencies isn\'t counted yet: exchange rates need an internet connection.', '{n} transactions in other currencies aren\'t counted yet: exchange rates need an internet connection.')}</span>`;
  // A bill friends paid part of counts with your part only.
  const top = s.counted.filter(({ t, v }) => !t.loan && kindOf(catOf(t)) === 'expense' && v < 0).map(({ t, v }) => ({ t, v: t.spread ? v : v + sharedBack(t) })).filter(x => x.v < 0).sort((a, b) => a.v - b.v).slice(0, 5);
  const topIn = s.counted.filter(({ t, v }) => !t.loan && kindOf(catOf(t)) === 'income' && v > 0).sort((a, b) => b.v - a.v).slice(0, 5);
  const ovRow = ({ t, v }) => `<li>${catIcon(catOf(t))}<div><div class="desc">${esc(t.desc)}</div>${t.note ? `<div class="notetxt">📝 ${esc(t.note)}</div>` : ''}<div class="meta"><span>${t.spread ? L('share of {amount} paid {day}', { amount: esc(fmt(-hufOf(t))), day: esc(dayText(t.date)) }) : esc(dayLabel(t.date))} · ${esc(catLabel(catOf(t)))}${t.currency !== BASE && !t.spread ? ` · ${esc(fmt(Math.abs(t.amount), t.currency))}` : ''}</span>${t.spread ? spreadBtn(t) : delBtn(t)}</div></div><span class="amt ${v > 0 ? 'pos' : ''}">${v > 0 ? '+' : ''}${esc(fmt(Math.abs(v)))}</span></li>`;

  const live = ui.month === curM ? bankTotalNow() : null; // this month, with a live bank: what you have comes first
  view.innerHTML = `
    ${ovSwitch()}
    ${reportButtonsHtml(ui.month, ui.month.slice(0, 4))}
    ${viaQuestionHtml()}
    ${shareSuggestHtml()}
    ${backupCardHtml()}
    ${bankCardHtml()}
    ${comingUpHtml()}
    <section class="card hero">
      <p class="hero-label">${live != null ? L('In your banks now') : L(s.net >= 0 ? 'Kept in {month}' : 'Overspent in {month}', { month: esc(monthLabel(ui.month)) })}</p>
      <p class="hero-big">${esc(fmt(live != null ? live : Math.abs(s.net)))}</p>
      ${s.inc > 0 ? `<div class="hero-bar"><i style="width:${Math.min(100, Math.round(s.sp / s.inc * 100))}%"></i></div>` : ''}
      <div class="hero-row"><span>${L('Spent {amount}', { amount: esc(fmt(s.sp)) })}</span><span>${L('Income {amount}', { amount: esc(fmt(s.inc)) })}</span></div>
      ${live != null ? `<button class="herolink" data-bank="path">${L('Income minus spending this month: {amount}. Where did it go?', { amount: esc(fmt(s.net)) })}</button>` : ''}
    </section>
    <p class="summary">${sum}</p>
    <div class="tiles">
      <div class="tile"><div class="label">${L('Income')}</div><div class="value">${esc(fmt(s.inc))}</div>${deltaHtml(s.inc, p.has ? p.inc : null, true, prevLabel)}</div>
      <div class="tile"><div class="label">${L('Spending')}</div><div class="value">${esc(fmt(s.sp))}</div>${deltaHtml(s.sp, p.has ? p.sp : null, false, prevLabel)}</div>
      <div class="tile"><div class="label">${L('Net (kept)')}</div><div class="value">${esc(fmt(s.net))}</div>${deltaHtml(s.net, p.has ? p.net : null, true, prevLabel)}${s.inv > 0 ? `<div class="delta">${L('incl. {amount} invested', { amount: esc(fmt(s.inv)) })}</div>` : ''}</div>
      <div class="tile"><div class="label">${L('Savings rate')}</div><div class="value">${rate != null ? pct(rate) : '–'}</div>${rate != null ? deltaHtml(rate, prate, true, prevLabel, true) : `<div class="delta">${L('No income')}</div>`}</div>
    </div>
    ${budgetsCardHtml(ui.month)}
    ${byAccountHtml(s)}
    ${sortCardHtml(ui.month)}
    <section class="card"><h2>${L('Spending by category')}</h2><div class="chart" id="catChart"></div><p class="hint">${L('Tap a category to see its transactions.')}</p></section>
    ${loansCardHtml()}
    ${s.cash.withdrawn > 0 || s.cash.itemised > 0 ? cashCardHtml(s.cash) : ''}
    <section class="card" id="groceries"></section>
    <section class="card">
      <h2>${L('Income vs spending')}</h2>
      <div class="legend"><span style="--c:var(--series-1)">${L('Income')}</span><span style="--c:var(--series-2)">${L('Spending')}</span></div>
      <div class="chart" id="trendChart"></div>
      <div class="detail" id="trendDetail"></div>
      <details><summary>${L('Last 12 months as a table')}</summary><div id="trendTable"></div></details>
    </section>
    <section class="card"><h2>${L('Biggest expenses')}</h2>${top.length ? '<ul class="list">' + top.map(ovRow).join('') + '</ul>' : `<p class="muted">${L('None.')}</p>`}
      <p class="hint">${L('Something that wasn\'t really your spending? Tap Delete: it stops counting everywhere.')}</p></section>
    ${topIn.length ? `<section class="card"><h2>${L('Biggest income')}</h2><ul class="list">${topIn.map(ovRow).join('')}</ul></section>` : ''}
    ${deletedHtml(s.deleted)}`;
  categoryChart($('#catChart'), s);
  wireOvSwitch(view);
  wireReportButtons(view);
  wireBackupCard(view);
  wireShareSuggest(view);
  wireBank(view);
  view.querySelectorAll('[data-via]').forEach(b => b.onclick = () => setIncomeVia(b.dataset.via === 'yes'));
  wireLoanRows(view);
  wireDeleteButtons(view);
  wireSpreadButtons(view);
  wireSortButtons(view);
  wireBudgetCard(view);
  view.querySelectorAll('[data-acctgo]').forEach(r => r.onclick = () => { ui.acctFilter = r.dataset.acctgo; ui.catFilter = null; ui.search = ''; location.hash = '#transactions'; });
  renderGroceries($('#groceries'));
  trendChart($('#trendChart'), $('#trendDetail'), $('#trendTable'));
}

/* ---------- Deleting a transaction by hand ----------
   An imported transaction is kept but marked `excluded`, so importing the same statement again doesn't bring it
   back. It stops counting in income, spending, Profit & loss and reports – on every tab at once, since they all
   use monthStats. Account balances stay as the bank shows them. Your own entries (cash expenses) are removed. */
const delBtn = t => (t.loan ? '' : `<button class="rbtn delbtn" data-del="${esc(t.id)}" aria-label="${esc(L('Delete {name}', { name: t.desc }))}">${L('Delete')}</button>`);
function deletedHtml(list, inTx) {
  if (!list.length) return '';
  const rows = list.map(t => `<li><div><div class="desc">${esc(t.desc)}</div><div class="meta"><span>${esc(dayLabel(t.date))}</span><button class="rbtn" data-restore="${esc(t.id)}">↩ ${L('Restore')}</button></div></div><span class="amt muted">${t.amount > 0 ? '+' : ''}${esc(fmt(t.amount, t.currency))}</span></li>`).join('');
  return `<${inTx ? 'details class="deleted"' : 'section class="card deleted"'}>${inTx ? `<summary>${L('Deleted this month ({n})', { n: list.length })}</summary>` : `<h2>${L('Deleted this month')}</h2><p class="muted small">${L('Not counted anywhere. Restore one to count it again.')}</p>`}<ul class="list">${rows}</ul></${inTx ? 'details' : 'section'}>`;
}
function wireDeleteButtons(root) {
  root.querySelectorAll('[data-del]').forEach(b => b.onclick = () => {
    const t = state.txs.find(x => x.id === b.dataset.del); if (!t) return;
    const amt = `${t.amount > 0 ? '+' : ''}${fmt(t.amount, t.currency)}`.replace(/[\u00a0\u202f]/g, ' ');
    if (t.manual) {
      if (!confirm(L('Delete "{name}" ({amount})?', { name: t.desc, amount: amt }))) return;
      state.txs = state.txs.filter(x => x !== t); linkReceipts();
    } else {
      if (!confirm(L('Delete "{name}" ({amount})?', { name: t.desc, amount: amt }) + '\n\n' + L('It won\'t count as income or spending anywhere: Overview, Transactions, Profit & loss and reports. Your account balance stays as the bank shows it. You can restore it at the bottom of the month.'))) return;
      t.excluded = true;
    }
    save(); render(); toast(L('Deleted “{name}”.', { name: esc(t.desc) }));
  });
  root.querySelectorAll('[data-restore]').forEach(b => b.onclick = () => {
    const t = state.txs.find(x => x.id === b.dataset.restore); if (!t) return;
    delete t.excluded; save(); render(); toast(L('Restored “{name}”: it counts again.', { name: esc(t.desc) }));
  });
}

/* ---------- Accounts side by side ----------
   Revolut and K&H (and cash you log) are counted together everywhere; these show what came from where.
   Money moved between your own accounts isn't income or spending, so it isn't in any of the totals. */
const SRC_LABEL = new Proxy({ revolut: 'Revolut', kh: 'K&H', cash: 'Cash', other: 'Paid another way' }, { get: (o, k) => (k in o ? L(o[k]) : undefined) });
const srcOf = t => (t.manual ? (t.pay === 'cash' ? 'cash' : 'other') : t.acct === 'kh' ? 'kh' : 'revolut');
function byAccountHtml(s) {
  const by = {}, alloc = cashAllocation();
  for (const { t, v } of s.counted) {
    const k = kindOf(catOf(t)); if (v == null || t.loan || (k !== 'income' && k !== 'expense')) continue;
    const a = by[srcOf(t)] || (by[srcOf(t)] = { in: 0, out: 0, n: 0 });
    // Cash taken out counts as "Cash" on its account until you log what you spent it on (then it counts under Cash).
    if (k === 'income') a.in += v; else a.out -= v + (!t.manual && catOf(t) === CASH ? alloc.covered[t.id] || 0 : 0); a.n++;
  }
  const rows = Object.keys(SRC_LABEL).filter(k => by[k]);
  if (rows.length < 2) return '';
  const tin = rows.reduce((x, k) => x + by[k].in, 0), tout = rows.reduce((x, k) => x + by[k].out, 0);
  return `<section class="card"><h2>${L('By account')}</h2>
    <table class="acctable"><thead><tr><th></th><th class="num">${L('Money in')}</th><th class="num">${L('Spent')}</th></tr></thead><tbody>
    ${rows.map(k => `<tr data-acctgo="${k}"><td>${esc(SRC_LABEL[k])} <span class="muted small">›</span></td><td class="num pos">${by[k].in ? '+' + esc(fmt(by[k].in)) : '–'}</td><td class="num">${by[k].out ? esc(fmt(by[k].out)) : '–'}</td></tr>`).join('')}
    <tr class="tot"><td>${L('Together')}</td><td class="num pos">+${esc(fmt(tin))}</td><td class="num">${esc(fmt(tout))}</td></tr></tbody></table>
    <p class="hint">${L('Moving money between your own accounts isn\'t counted. Tap an account to see its transactions.')}</p></section>`;
}
function acctChipsHtml() {
  const here = new Set(monthStats(ui.month).txs.map(srcOf));
  if (ui.acctFilter && !here.has(ui.acctFilter)) ui.acctFilter = null;
  if (here.size < 2) return '';
  return `<div class="chips small-chips acctchips"><button class="chipbtn${ui.acctFilter ? '' : ' on'}" data-acctf="">${L('All')}</button>${Object.keys(SRC_LABEL).filter(k => here.has(k)).map(k => `<button class="chipbtn${ui.acctFilter === k ? ' on' : ''}" data-acctf="${k}">${esc(SRC_LABEL[k])}</button>`).join('')}</div>`;
}

/* ---------- Spreading a cost over months ----------
   A payment that covers many months (a yearly gym pass) counts an equal share in each month you pick, in its
   category. It only changes how spending is counted: Wealth shows the money as gone on the day you paid. */
const spreadMonths = sp => { const out = []; for (let m = sp.from; m <= sp.to && out.length < 120; m = addMonths(m, 1)) out.push(m); return out; };
const canSpread = t => !t.loan && !t.excluded && !(t.manual && t.pay === 'cash') && catOf(t) !== CASH && kindOf(catOf(t)) === 'expense' && t.amount < 0;
function spreadIn(m) {
  const out = [];
  for (const t of state.txs) {
    if (!t.spread || t.excluded || m < t.spread.from || m > t.spread.to) continue;
    const v = hufOf(t);
    out.push({ t, v: v == null ? null : round2(v / spreadMonths(t.spread).length) });
  }
  return out;
}
const spreadBtn = t => {
  if (t.spread) { const n = spreadMonths(t.spread).length, v = hufOf(t); return `<button class="rbtn spreadbtn on" data-spread="${esc(t.id)}">↔ ${L('{n} months', { n })}${v != null ? ` · ${L('{amount}/month', { amount: esc(fmt(-v / n)) })}` : ''}</button>`; }
  return canSpread(t) && -(hufOf(t) || 0) >= 10000 ? `<button class="rbtn spreadbtn" data-spread="${esc(t.id)}" aria-label="${esc(L('Spread {name} over months', { name: t.desc }))}">↔ ${L('Spread')}</button>` : '';
};
function wireSpreadButtons(root) {
  root.querySelectorAll('[data-spread]').forEach(b => b.onclick = () => openSpreadForm(state.txs.find(x => x.id === b.dataset.spread)));
}
function openSpreadForm(t) {
  if (!t) return;
  const m0 = t.date.slice(0, 7), cur = t.spread || { from: m0, to: addMonths(m0, 11) }, total = -(hufOf(t) || 0);
  sheet.show(`
    <h2>${L('Spread this cost')}</h2>
    <p class="small"><b>${esc(t.desc)}</b> · ${esc(fmt(total))} · ${L('paid {day}', { day: esc(dayText(t.date)) })}</p>
    <p class="muted small">${L('For something that covers many months, like a yearly pass. Each month gets an equal share in {cat}. Pick the last month it covers: a pass valid until 1 December 2027 covers up to November 2027.', { cat: esc(cn(catOf(t))) })}</p>
    <div class="row2">
      <label class="small">${L('First month')}<input type="month" id="spFrom" class="field" value="${esc(cur.from)}"></label>
      <label class="small">${L('Last month')}<input type="month" id="spTo" class="field" value="${esc(cur.to)}"></label>
    </div>
    <p class="summary" id="spPreview" style="margin:.8rem 0"></p>
    <div class="row2 sticky-actions"><button id="spCancel">${t.spread ? L('Stop spreading') : L('Cancel')}</button><button class="primary" id="spSave">${L('Save')}</button></div>`);
  const read = () => ({ from: $('#spFrom').value, to: $('#spTo').value });
  const preview = () => {
    const sp = read(), ok = /^\d{4}-\d{2}$/.test(sp.from) && /^\d{4}-\d{2}$/.test(sp.to) && sp.to >= sp.from;
    $('#spPreview').innerHTML = ok ? (() => { const ms = spreadMonths(sp); return L('<b>{n} months</b> × <b>{amount}</b>, from {from} to {to}.', { n: ms.length, amount: esc(fmt(total / ms.length)), from: esc(monthLabel(sp.from)), to: esc(monthLabel(sp.to)) }); })() : `<span class="muted">${L('The last month must be the same as or after the first.')}</span>`;
    return ok;
  };
  $('#spFrom').oninput = $('#spTo').oninput = preview; preview();
  $('#spCancel').onclick = () => {
    if (t.spread) { delete t.spread; save(); render(); toast(L('“{name}” counts in full in {month} again.', { name: esc(t.desc), month: esc(monthLabel(m0)) })); }
    sheet.hide();
  };
  $('#spSave').onclick = () => {
    if (!preview()) return;
    const sp = read();
    if (sp.from === sp.to && sp.from === m0) delete t.spread; else t.spread = sp;
    save(); sheet.hide(); render();
    const n = spreadMonths(sp).length;
    toast(n > 1 ? L('Spread over {n} months: {amount} a month in {cat}.', { n, amount: esc(fmt(total / n)), cat: esc(cn(catOf(t))) }) : L('Saved.'));
  };
}

/* ---------- Groceries by product (from Lidl receipts) ---------- */
const itemCost = it => it.price + (it.discount || 0);
function groceryStats(m) {
  const rs = state.receipts.filter(r => r.date.startsWith(m));
  const groups = {}, products = {};
  for (const r of rs) for (const it of r.items) {
    const v = itemCost(it), g = groupOf(it.product);
    groups[g] = (groups[g] || 0) + v;
    const p = products[it.product] || (products[it.product] = { product: it.product, group: g, amount: 0, qty: 0, kg: 0, n: 0 });
    p.amount += v; p.n++;
    if (it.unit === 'kg') p.kg += it.qty; else p.qty += it.qty;
  }
  return { receipts: rs, total: rs.reduce((a, r) => a + r.total, 0), groups, products: Object.values(products).sort((a, b) => b.amount - a.amount) };
}
const qtyLabel = p => [p.qty ? L('{n} pc', { n: p.qty }) : '', p.kg ? `${(Math.round(p.kg * 1000) / 1000).toLocaleString(LOC())} kg` : ''].filter(Boolean).join(' + ');

function renderGroceries(el) {
  const g = groceryStats(ui.month);
  if (!g.receipts.length) {
    el.innerHTML = `<h2>${L('Groceries by product')}</h2><p class="muted small">${L('Add your Lidl receipts to see what you spend on milk, chicken, fruit and so on.')}</p>
      <button style="width:100%" data-action="receipt">🧾 ${L('Add Lidl receipt')}</button>`;
    wireActions(el); return;
  }
  const data = GROUPS.map(x => [x, g.groups[x] || 0]).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  const sel = ui.prodGroup && g.groups[ui.prodGroup] ? ui.prodGroup : null;
  const list = g.products.filter(p => !sel || p.group === sel);
  el.innerHTML = `<h2>${L('Groceries by product')}</h2>
    <p class="muted small">${Ln(g.receipts.length, '{n} Lidl receipt, {amount}. Tap a group to see its products.', '{n} Lidl receipts, {amount}. Tap a group to see its products.', { amount: esc(fmt(g.total)) })}</p>
    <div class="chart" id="groupChart"></div>
    ${sel ? `<span class="chip">${esc(pn(sel))}<button id="clearGroup" aria-label="${esc(L('Show all groups'))}">✕</button></span>` : ''}
    <ul class="list products">${(sel ? list : list.slice(0, 10)).map(p => `<li><div><div class="desc">${esc(pn(p.product))}</div><div class="meta">${esc(qtyLabel(p))}${sel ? '' : ` · ${esc(pn(p.group))}`}</div></div><span class="amt">${esc(fmt(p.amount))}</span></li>`).join('')}</ul>
    ${!sel && list.length > 10 ? `<p class="hint">${L('Top 10 of {n} products.', { n: list.length })}</p>` : ''}
    <button style="width:100%;margin-top:.75rem" data-action="receipt">🧾 ${L('Add Lidl receipt')}</button>`;
  barChart($('#groupChart'), data, x => x === sel, x => { ui.prodGroup = x === sel ? null : x; renderGroceries(el); }, L('Groceries by product group'), pn);
  if ($('#clearGroup')) $('#clearGroup').onclick = () => { ui.prodGroup = null; renderGroceries(el); };
  wireActions(el);
}
// Horizontal bars: data = [[label, value], …] sorted by value.
function barChart(el, data, isSel, onTap, aria, label = x => x) {
  const W = el.clientWidth || 340, labelW = Math.min(130, W * 0.36), valW = 84, rowH = 34, barH = 16;
  const plotW = Math.max(30, W - labelW - valW), max = data[0][1], H = data.length * rowH;
  let svg = `<svg viewBox="0 0 ${W} ${H}" height="${H}" role="img" aria-label="${esc(aria)}">`;
  data.forEach(([c0, v], i) => {
    const c = label(c0), y = i * rowH, w = Math.max(2, (v / max) * plotW), on = isSel(c0);
    svg += `<text x="${labelW - 8}" y="${y + rowH / 2 + 4}" text-anchor="end" ${on ? 'font-weight="700"' : ''}>${esc(c.length > 18 ? c.slice(0, 17) + '…' : c)}</text>`;
    svg += `<path d="${hbar(labelW, y + (rowH - barH) / 2, w, barH)}" fill="var(--series-1)"/>`;
    svg += `<text x="${labelW + w + 6}" y="${y + rowH / 2 + 4}" class="tick">${esc(fmt(v))}</text>`;
    svg += `<rect class="hit${on ? ' sel' : ''}" data-i="${i}" x="0" y="${y}" width="${W}" height="${rowH}" rx="8"><title>${esc(c)}: ${esc(fmt(v))}</title></rect>`;
  });
  el.innerHTML = svg + '</svg>';
  el.querySelectorAll('[data-i]').forEach(r => r.addEventListener('click', () => onTap(data[+r.dataset.i][0])));
}

function catSelect(value, attrs = '', cls = 'catsel', withLoan = false, withShare = false) {
  const opt = (c, lbl) => `<option value="${esc(c.name)}" ${c.name === value ? 'selected' : ''}>${esc(lbl)}</option>`;
  const grp = k => catTree(k).map(({ c, sub }) => opt(c, sub ? `${cn(c.parent)} › ${cn(c.name)}` : cn(c.name))).join('');
  return `<select class="${cls}" ${attrs}>${Object.entries(KIND_LABEL).map(([k, label]) => `<optgroup label="${esc(label)}">${grp(k)}</optgroup>`).join('')}${withLoan ? `<optgroup label="${esc(L('Loans'))}"><option value="__loan">🤝 ${L('Loan or repayment…')}</option>${withShare ? `<option value="__share">👥 ${L('Share of a cost I paid…')}</option>` : ''}</optgroup>` : ''}</select>`;
}

function renderTransactions(view) {
  if (!state.txs.length && !state.receipts.length) { view.innerHTML = emptyState(); wireActions(view); return; }
  view.innerHTML = `
    ${ui.catFilter ? `<span class="chip">${esc(cn(ui.catFilter))}<button id="clearCat" aria-label="${esc(L('Show all categories'))}">✕</button></span>` : ''}
    <div class="row2 addrow"><button data-action="expense">💵 ${L('Cash expense')}</button><button data-action="receipt">🧾 ${L('Lidl receipt')}</button></div>
    ${acctChipsHtml()}
    ${(n => (n ? `<button class="sortbtn" data-sortgo="${esc(ui.month)}">🗂 ${L('Sort {n} without a category', { n })}</button>` : ''))(unsortedIn(ui.month).length)}
    <input type="search" id="search" placeholder="${esc(L('Search this month'))}" value="${esc(ui.search)}">
    <div class="card" style="margin-top:.75rem;padding-top:.2rem" id="txList"></div>`;
  if ($('#clearCat')) $('#clearCat').onclick = () => { ui.catFilter = null; render(); };
  $('#search').oninput = e => { ui.search = e.target.value; renderTxList(); };
  wireSortButtons(view);
  view.querySelectorAll('[data-acctf]').forEach(b => b.onclick = () => { ui.acctFilter = b.dataset.acctf || null; render(); });
  wireActions(view);
  renderTxList();
}
// Items of a receipt, with a product picker per item (changing one is remembered for that item name).
function receiptItemsHtml(r) {
  return `<div class="receipt" data-rid="${esc(r.id)}">
    <div class="rhead">🧾 ${esc(r.store || 'Lidl')} · ${Ln(r.items.length, '{n} item', '{n} items')}</div>
    <ul class="list ritems">${r.items.map((it, i) => `<li><div><div class="desc">${esc(it.name)}</div><div class="meta">${productSelect(it.product, `data-item="${i}" aria-label="${esc(L('Product'))}"`)}${it.qty !== 1 || it.unit === 'kg' ? `<span>${esc(String(it.qty).replace('.', ','))} ${esc(it.unit)}</span>` : ''}${it.discount ? `<span class="pos">${L('{amount} discount', { amount: esc(fmt(it.discount)) })}</span>` : ''}</div></div><span class="amt">${esc(fmt(itemCost(it)))} <button class="rmx" data-rmitem="${i}" aria-label="${esc(L('Remove {name}', { name: it.name }))}">✕</button></span></li>`).join('')}</ul>
    ${(() => { const sum = r.items.reduce((a, it) => a + itemCost(it), 0); return sum === r.total ? '' : `<p class="check warn small">⚠ ${sum < r.total ? L('The items add up to {sum}, the receipt total is {total}: {gap} is missing.', { sum: esc(fmt(sum)), total: esc(fmt(r.total)), gap: esc(fmt(r.total - sum)) }) : L('The items add up to {sum}, the receipt total is {total}.', { sum: esc(fmt(sum)), total: esc(fmt(r.total)) })}</p>`; })()}
    <button class="addmissed" data-additem="${esc(r.id)}">+ ${L('Add a missed item')}</button>
    <button class="linkbtn danger" data-delreceipt="${esc(r.id)}">${L('Delete this receipt')}</button>
  </div>`;
}
// Add an item the receipt reader missed to a saved receipt; the price starts at what's missing.
function openMissedItemForm(r) {
  if (!r) return;
  const gap = r.total - r.items.reduce((a, it) => a + itemCost(it), 0);
  sheet.show(`<h2>${L('Add a missed item')}</h2>
    <p class="muted small">${L('Lidl receipt, {day}, total {total}.', { day: esc(dayLabel(r.date)), total: esc(fmt(r.total)) })}${gap > 0 ? ' ' + L('The items add up to {sum}, so {gap} is missing.', { sum: esc(fmt(r.total - gap)), gap: esc(fmt(gap)) }) : ''}</p>
    <label class="small">${L('Name, as on the receipt')}<input class="field" id="miName" placeholder="${esc(L('e.g. FOKHAGYMA DB'))}"></label>
    <label class="small">${L('Price (Ft)')}<input class="field" id="miPrice" type="number" inputmode="numeric" value="${gap > 0 ? gap : ''}"></label>
    <label class="small">${L('Product')}<span id="miProd">${productSelect('Other', `id="miProduct" aria-label="${esc(L('Product'))}"`)}</span></label>
    <div class="row2 sticky-actions"><button id="miCancel">${L('Cancel')}</button><button class="primary" id="miSave">${L('Add')}</button></div>`);
  let picked = false;
  $('#miName').focus();
  $('#miName').oninput = () => { if (!picked) $('#miProduct').value = productOf($('#miName').value, state.productRules); };
  $('#miProduct').onchange = () => { picked = true; };
  $('#miCancel').onclick = () => sheet.hide();
  $('#miSave').onclick = () => {
    const price = Math.round(Number($('#miPrice').value) || 0), name = $('#miName').value.trim() || L('Missed item');
    if (!(price > 0)) { toast(L('Enter the price.'), true); return; }
    const product = $('#miProduct').value;
    if (picked) setProduct(name, product);
    r.items.push({ name, price, discount: 0, qty: 1, unit: 'db', product });
    save(); sheet.hide(); ui.openReceipt = r.id; render();
    const left = r.total - r.items.reduce((a, it) => a + itemCost(it), 0);
    toast(L('Added “{name}”.', { name: esc(name) }) + (left === 0 ? ' ' + L('The receipt adds up now ✓') : ''));
  };
}
function renderTxList() {
  const q = ui.search.toLowerCase(), nq = norm(ui.search);
  const recOf = {}; state.receipts.forEach(r => { if (r.txId) recOf[r.txId] = r; });
  const itemHit = r => r && nq && r.items.some(it => norm(it.name).includes(nq) || norm(it.product).includes(nq));
  const rows = monthStats(ui.month).txs
    .filter(t => (!ui.catFilter || inCat(t, ui.catFilter)) && (!ui.acctFilter || srcOf(t) === ui.acctFilter) && (!q || t.desc.toLowerCase().includes(q) || (t.note || '').toLowerCase().includes(q) || itemHit(recOf[t.id])))
    .map(t => ({ t, r: recOf[t.id], date: t.date }));
  // Receipts whose Revolut payment isn't imported yet (or that were paid in cash) are listed on their own.
  const txIds = new Set(state.txs.map(t => t.id));
  state.receipts.filter(r => r.date.startsWith(ui.month) && !(r.txId && txIds.has(r.txId)))
    .filter(r => !ui.acctFilter && (!ui.catFilter || ui.catFilter === R('Groceries') || ui.catFilter === topOf(R('Groceries'))) && (!q || 'lidl'.includes(q) || itemHit(r)))
    .forEach(r => rows.push({ r, date: r.date }));
  rows.sort((a, b) => b.date.localeCompare(a.date));
  // Costs paid in another month and spread over this one: their share for this month, listed first.
  const shares = spreadIn(ui.month).filter(({ t }) => !t.date.startsWith(ui.month))
    .filter(({ t }) => (!ui.catFilter || inCat(t, ui.catFilter)) && (!ui.acctFilter || srcOf(t) === ui.acctFilter) && (!q || t.desc.toLowerCase().includes(q)));
  let html = shares.length ? `<div class="daterow">↔ ${L('Spread from other months')}</div><ul class="list">${shares.map(({ t, v }) => {
    const ms = spreadMonths(t.spread), k = ms.indexOf(ui.month) + 1;
    return `<li class="sharerow"><div><div class="desc">${esc(t.desc)}</div><div class="meta"><span>${esc(catLabel(catOf(t)))}</span><span>${L('share {k} of {n} of {amount}, paid {day}', { k, n: ms.length, amount: esc(fmt(-(hufOf(t) || 0))), day: esc(dayText(t.date)) })}</span>${spreadBtn(t)}</div></div><span class="amt">${v == null ? '–' : esc(fmt(v))}</span></li>`;
  }).join('')}</ul>` : '', lastDate = '';
  for (const { t, r, date } of rows) {
    if (date !== lastDate) { if (lastDate) html += '</ul>'; html += `<div class="daterow">${esc(dayLabel(date, true))}</div><ul class="list">`; lastDate = date; }
    const open = r && (ui.openReceipt === r.id || itemHit(r));
    const rBtn = r ? `<button class="rbtn" data-toggle="${esc(r.id)}" aria-expanded="${open}">🧾 ${Ln(r.items.length, '{n} item', '{n} items')}</button>` : '';
    if (!t) {
      html += `<li class="rrow"><div><div class="desc">${L('Lidl receipt')}</div><div class="meta">${rBtn}<span>${L('Revolut payment not imported yet')}</span><button class="rbtn" data-cashreceipt="${esc(r.id)}">💵 ${L('Paid in cash')}</button></div></div><span class="amt muted">${esc(fmt(-r.total))}</span></li>`;
    } else {
      const c = catOf(t), foreign = t.currency !== BASE, huf = hufOf(t);
      const mark = t.manual ? `<span>${t.pay === 'cash' ? '💵 ' + L('cash') : L('paid another way')}</span>` : t.acct === 'kh' ? '<span class="acctbadge">K&amp;H</span>' : hasAcct('kh') ? '<span class="acctbadge rev">Revolut</span>' : '';
      const ln = t.loan && loanById(t.loan);
      const loanChip = ln ? `<button class="rbtn" data-openloan="${esc(ln.id)}">🤝 ${L(t.loanPay ? (isLent(ln) ? '{name} paid back' : 'paid back {name}') : (isLent(ln) ? 'lent to {name}' : 'borrowed from {name}'), { name: esc(ln.person) })}</button>` : '';
      html += `<li class="${kindOf(c) === 'ignore' || ln ? 'ignored' : ''}">${catIcon(ln ? LOAN_CAT : c)}<div>${t.manual && !ln ? `<button class="desc editlink" data-edit="${esc(t.id)}">${esc(t.desc)} <span class="muted">✎</span></button>` : `<div class="desc">${esc(t.desc)}</div>`}${noteLine(t)}<div class="meta">${ln ? loanChip : shareTarget(t) ? '' : catSelect(c, `data-id="${esc(t.id)}" aria-label="${esc(L('Category'))}"`, 'catsel', true, canBeShare(t))}${ln ? '' : shareChip(t)}${mark}${t.pending ? `<span>⏳ ${L('pending')}</span>` : ''}${rBtn}${foreign && huf != null ? `<span>≈ ${esc(fmt(huf))}</span>` : ''}${spreadBtn(t)}${noteBtn(t)}${delBtn(t)}</div></div>
        <span class="amt ${t.amount > 0 ? 'pos' : ''}">${t.amount > 0 ? '+' : ''}${esc(fmt(t.amount, t.currency))}</span></li>`;
    }
    if (open) html += `<li class="rdetail">${receiptItemsHtml(r)}</li>`;
  }
  if (lastDate) html += '</ul>';
  const txRows = rows.filter(x => x.t);
  const counted = t => { const k = kindOf(catOf(t)); return k && k !== 'ignore'; };
  // As Overview counts it: a spread cost only with this month's share.
  const shareOf = t => { if (!t.spread) return hufOf(t) || 0; const s = spreadIn(ui.month).find(x => x.t === t); return s ? s.v || 0 : 0; };
  const total = txRows.reduce((a, { t }) => a + (counted(t) ? shareOf(t) : 0), 0) + shares.reduce((a, { v }) => a + (v || 0), 0);
  const nShown = txRows.length + shares.length;
  const del = monthStats(ui.month).deleted.filter(t => (!q || t.desc.toLowerCase().includes(q)) && (!ui.acctFilter || srcOf(t) === ui.acctFilter));
  $('#txList').innerHTML = (rows.length || shares.length
    ? html + `<p class="hint">${Ln(nShown, '{n} transaction', '{n} transactions')}${shares.length ? ' ' + L('({n} spread from other months)', { n: shares.length }) : ''} · ${L('total {amount}', { amount: esc(fmt(total)) })}${txRows.some(({ t }) => t.spread) || shares.length ? L(', counting spread costs with this month’s share') : ''}</p>`
    : `<p class="muted" style="margin-top:.8rem">${L('No matching transactions.')}</p>`) + deletedHtml(del, true);
  wireDeleteButtons($('#txList'));
  wireSpreadButtons($('#txList'));
  wireShareChips($('#txList'));
  $('#txList').querySelectorAll('[data-note]').forEach(b => b.onclick = () => openNoteForm(state.txs.find(x => x.id === b.dataset.note)));
  $('#txList').querySelectorAll('[data-toggle]').forEach(b => b.onclick = () => {
    ui.openReceipt = ui.openReceipt === b.dataset.toggle ? null : b.dataset.toggle; renderTxList();
  });
  $('#txList').querySelectorAll('[data-openloan]').forEach(b => b.onclick = () => openLoanDetail(loanById(b.dataset.openloan)));
  $('#txList').querySelectorAll('[data-edit]').forEach(b => b.onclick = () => openExpenseForm(state.txs.find(t => t.id === b.dataset.edit)));
  $('#txList').querySelectorAll('[data-cashreceipt]').forEach(b => b.onclick = () => {
    const r = state.receipts.find(x => x.id === b.dataset.cashreceipt); if (!r) return;
    payReceiptInCash(r); save(); render(); toast(L('Added as a cash expense of {amount} in {cat}.', { amount: esc(fmt(r.total)), cat: esc(cn(R('Groceries'))) }));
  });
  $('#txList').querySelectorAll('[data-additem]').forEach(b => b.onclick = () => openMissedItemForm(state.receipts.find(r => r.id === b.dataset.additem)));
  $('#txList').querySelectorAll('[data-rmitem]').forEach(b => b.onclick = () => {
    const r = state.receipts.find(x => x.id === b.closest('.receipt').dataset.rid), it = r && r.items[+b.dataset.rmitem];
    if (!it || !confirm(L('Remove "{name}" ({amount}) from this receipt?', { name: it.name, amount: fmt(itemCost(it)).replace(/[\u00a0\u202f]/g, ' ') }))) return;
    r.items.splice(+b.dataset.rmitem, 1); save(); renderTxList(); toast(L('Removed “{name}”.', { name: esc(it.name) }));
  });
  $('#txList').querySelectorAll('[data-delreceipt]').forEach(b => b.onclick = () => {
    if (!confirm(L('Delete this receipt? The payment itself stays.'))) return;
    state.receipts = state.receipts.filter(r => r.id !== b.dataset.delreceipt); save(); renderTxList(); toast(L('Receipt deleted.'));
  });
  $('#txList').querySelectorAll('.receipt select[data-item]').forEach(sel => sel.addEventListener('change', () => {
    const r = state.receipts.find(x => x.id === sel.closest('.receipt').dataset.rid), it = r && r.items[+sel.dataset.item];
    if (!it) return;
    setProduct(it.name, sel.value); save(); renderTxList();
    toast(L('"{name}" is now {product}, here and on every receipt.', { name: esc(it.name), product: esc(pn(sel.value)) }));
  }));
  $('#txList').querySelectorAll('select[data-id]').forEach(sel => sel.addEventListener('change', () => {
    const t = state.txs.find(x => x.id === sel.dataset.id); if (!t) return;
    if (sel.value === '__loan') { sel.value = catOf(t); openLoanForm({ tx: t }); return; }
    if (sel.value === '__share') { sel.value = catOf(t); openShareForm(t); return; }
    if (t.manual) { t.cat = sel.value; save(); renderTxList(); return; } // own entries: no rule needed
    openMoveChoice(t, sel.value);
  }));
}
// A short note to yourself on any transaction: shown under it, found by search.
const noteLine = t => (t.note ? `<button class="notetxt editlink" data-note="${esc(t.id)}">📝 ${esc(t.note)}</button>` : '');
const noteBtn = t => (t.note ? '' : `<button class="rbtn" data-note="${esc(t.id)}" aria-label="${esc(L('Add a note to {name}', { name: t.desc }))}">📝 ${L('Note')}</button>`);
function openNoteForm(t) {
  if (!t) return;
  sheet.show(`
    <h2>📝 ${L('Note')}</h2>
    <p class="small"><b>${esc(t.desc)}</b> · ${esc(fmt(t.amount, t.currency))} · ${esc(dayText(t.date))}</p>
    <input id="nText" class="field" maxlength="140" enterkeyhint="done" value="${esc(t.note || '')}" placeholder="${esc(L('e.g. dinner with Anna and Peter'))}">
    <p class="hint">${L('Only for you. It shows under the transaction, and search finds it.')}</p>
    <div class="row2 sticky-actions"><button id="nDel">${t.note ? L('Remove') : L('Cancel')}</button><button class="primary" id="nSave">${L('Save')}</button></div>`);
  const inp = $('#nText'); inp.focus();
  const done = note => { if (note) t.note = note; else delete t.note; save(); sheet.hide(); render(); };
  $('#nSave').onclick = () => done(inp.value.replace(/\s+/g, ' ').trim().slice(0, 140));
  inp.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); $('#nSave').click(); } };
  $('#nDel').onclick = () => (t.note ? done('') : sheet.hide());
}
// Moving a transaction to another category: only this one, all from the same place (a rule, also for future
// imports), or cancel. Same keyword as quick sort, so "Lidl 1234 Budapest" and "Lidl 5678" count as one place.
function openMoveChoice(t, cat) {
  const k0 = ruleKey(t), kw = kwMatch(t.desc, k0) ? k0 : t.desc.toLowerCase(), same = state.txs.filter(x => !x.manual && !x.loan && kwMatch(x.desc, kw)), shop = tidyName(t.desc) || t.desc;
  sheet.show(`
    <h2>${L('Move to {cat}?', { cat: esc(cn(cat)) })}</h2>
    <p class="small"><b>${esc(t.desc)}</b> · ${esc(fmt(Math.abs(t.amount), t.currency))} · ${esc(dayText(t.date))}</p>
    <div class="stack" style="margin:1rem 0">
      <button class="primary" id="mvOne">${L('Only this one')}</button>
      <button class="primary" id="mvAll">${same.length > 1 ? L('Move all {n} from {shop}', { n: same.length, shop: esc(shop) }) : L('Move all from {shop}', { shop: esc(shop) })}</button>
      <button id="mvCancel">${L('Cancel')}</button>
    </div>
    <p class="hint">${L('“Move all” also puts future {shop} payments in {cat}.', { shop: esc(shop), cat: esc(cn(cat)) })}</p>`);
  const done = msg => { save(); sheet.hide(); render(); toast(msg); };
  $('#mvOne').onclick = () => { t.cat = cat; done(L('Moved to {cat}: only this one.', { cat: esc(cn(cat)) })); };
  $('#mvAll').onclick = () => {
    state.rules = state.rules.filter(r => r.kw !== kw && r.kw !== t.desc.toLowerCase());
    state.rules.unshift({ kw, cat });
    same.forEach(x => delete x.cat);
    done(same.length > 1 ? L('All {n} {shop} payments are now in {cat}.', { n: same.length, shop: esc(shop), cat: esc(cn(cat)) }) : L('This and future {shop} payments are now in {cat}.', { shop: esc(shop), cat: esc(cn(cat)) }));
  };
  $('#mvCancel').onclick = () => { sheet.hide(); render(); };
}

/* Night / daylight mode: kept in localStorage so index.html can apply it before the page is drawn */
function setTheme(t) {
  try { if (t) localStorage.setItem('mt-theme', t); else localStorage.removeItem('mt-theme'); } catch (e) {}
  applyTheme();
}
function wireThemeSwitch() {
  const sw = $('#themeSw');
  sw.onchange = () => { setTheme(sw.checked ? 'dark' : 'light'); setTimeout(render, 250); }; // let the knob finish sliding
  // Swipe the switch: right = night, left = daylight
  let x0 = null;
  const track = sw.nextElementSibling;
  track.addEventListener('touchstart', e => { x0 = e.touches[0].clientX; }, { passive: true });
  track.addEventListener('touchend', e => {
    if (x0 == null) return;
    const dx = e.changedTouches[0].clientX - x0; x0 = null;
    if (Math.abs(dx) > 12 && (dx > 0) !== sw.checked) { e.preventDefault(); sw.checked = dx > 0; sw.onchange(); }
  });
  const auto = $('#themeAuto');
  if (auto) auto.onclick = () => { setTheme(null); render(); };
}

function renderSettings(view) {
  const standalone = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
  const curs = currencies();
  const themeSet = (() => { try { return localStorage.getItem('mt-theme'); } catch (e) { return null; } })();
  const dark = document.documentElement.dataset.theme === 'dark';
  view.innerHTML = `
    <section class="card">
      <h2>${L('Appearance')}</h2>
      <label class="toggle"><span class="toggle-text"><b id="themeName">${dark ? '🌙 ' + L('Night mode') : '☀️ ' + L('Daylight mode')}</b>
        <small class="muted">${themeSet ? L('Your choice') : L('Follows your phone')}</small></span>
        <input type="checkbox" role="switch" id="themeSw" ${dark ? 'checked' : ''} aria-label="${esc(L('Night mode'))}"><span class="track"><span class="knob"></span></span></label>
      ${themeSet ? `<button class="linkbtn" id="themeAuto">${L('Follow my phone\'s setting instead')}</button>` : ''}
      <h3 class="small muted cathead" style="margin-top:1.1rem">${L('Language')}</h3>
      <div class="langpick" role="radiogroup" aria-label="${esc(L('Language'))}">${Object.entries({ hu: '🇭🇺', de: '🇩🇪', en: '🇬🇧' }).map(([k, f]) => `<button type="button" role="radio" aria-checked="${LANG === k}" class="chipbtn${LANG === k ? ' on' : ''}" data-lang="${k}">${f} ${LANGS[k]}</button>`).join('')}</div>
    </section>
    ${bankSettingsHtml()}
    <section class="card">
      <h2>${L('Import from Revolut')}</h2>
      <ol class="steps">
        <li>${L('In the Revolut app, open your account and tap <b>…</b> → <b>Statement</b> (names can vary slightly between app versions).')}</li>
        <li>${L('Choose <b>PDF</b> (it also has your savings vaults and their interest) or <b>Excel</b>, pick the period, and tap <b>Generate</b>.')}</li>
        <li>${L('In the share sheet, choose <b>Save to Files</b>.')}</li>
        <li>${L('Come back here, tap the button below and pick the file. Already imported transactions are skipped, so overlapping periods and mixing PDF and Excel are fine.')}</li>
        <li>${L('Lightyear and Revolut Invest statements (PDF) update your investments in Wealth.')}</li>
        <li>${L('<b>K&amp;H:</b> in K&amp;H mobilbank, download your monthly account statement (bankszámlakivonat, PDF) and import it here the same way.')}</li>
      </ol>
      <button class="primary" style="width:100%" data-action="import">${L('Import statement')}</button>
    </section>
    <section class="card">
      <h2>${L('Lidl receipts')}</h2>
      <ol class="steps">
        <li>${L('In Lidl Plus, open a receipt and tap the <b>share</b> button, then <b>Save Image</b>.')}</li>
        <li>${L('Here, tap the button below (or <b>🧾 Add</b> in Transactions) and pick the picture. You can pick several at once.')}</li>
        <li>${L('Check what was read and tap <b>Save</b>. The app matches it to your Revolut payment and shows your spending per product in Overview.')}</li>
      </ol>
      <p class="muted small">${Ln(state.receipts.length, '{n} receipt saved. Pictures are read on this phone and are not kept.', '{n} receipts saved. Pictures are read on this phone and are not kept.')}</p>
      <button class="primary" style="width:100%" data-action="receipt">${L('Add Lidl receipt')}</button>
    </section>
    ${budgetSettingsHtml()}
    ${remindersCardHtml()}
    <section class="card">
      <h2>${L('Essential costs')}</h2>
      <p class="muted small">${L('Reports never suggest cutting these (rent, bills, tuition…). Tap to switch.')}</p>
      <div class="chips" id="essChips">${state.categories.filter(c => c.kind === 'expense' && !parentOf(c.name)).map(c => `<button type="button" class="chipbtn${isEssential(c.name) ? ' on' : ''}" data-ess="${esc(c.name)}">${esc(cn(c.name))}</button>`).join('')}</div>
    </section>
    <section class="card">
      <h2>${L('Your income')}</h2>
      <label class="switchrow"><input type="checkbox" id="viaBox" ${state.incomeVia ? 'checked' : ''}><span>${L('My income arrives at another bank (e.g. K&amp;H) and I move it to Revolut')}</span></label>
      <p class="muted small">${L('When on, top-ups and transfers from your own name count as income (“{cat}”), and money you send back to yourself takes it off. When off, they\'re not counted.', { cat: esc(cn(VIA)) })}</p>
    </section>
    ${curs.some(c => c !== BASE) ? `<section class="card"><h2>${L('Other currencies')}</h2><p class="muted small">${L('You have transactions in {list}. They\'re converted to forints with the European Central Bank\'s rate for that day, fetched from frankfurter.dev (only currency codes and dates are sent). Currency exchanges inside Revolut are not counted.', { list: esc(curs.filter(c => c !== BASE).join(', ')) })}</p></section>` : ''}
    <section class="card">
      <h2>${L('Your data')}</h2>
      <p class="muted small">${state.receipts.length ? L('{n} transactions and {r} receipts, stored only on this phone.', { n: state.txs.length, r: state.receipts.length }) : L('{n} transactions, stored only on this phone.', { n: state.txs.length })} ${L('Back up now and then (for example to iCloud Drive) so you don\'t lose them if you lose or replace your phone.')}</p>
      <p class="small"><b>${backupAgeText()}</b></p>
      <div class="stack">
        <div class="row2"><button id="backupBtn">${L('Back up')}</button><button id="restoreBtn">${L('Restore')}</button></div>
        <button data-action="demo">${L('Load demo data')}</button>
        <button class="danger" id="clearBtn">${state.receipts.length ? L('Delete all transactions and receipts') : L('Delete all transactions')}</button>
      </div>
    </section>
    ${categoriesCardHtml()}
    <section class="card rules">
      <h2>${L('Category rules')}</h2>
      <p class="muted small">${L('A transaction goes into the category of the first rule whose keyword is in its description. Changing a category in Transactions, or sorting with “Sort them”, adds a rule for you. Each category\'s rules are also under Categories above.')}</p>
      <form id="ruleForm" class="stack">
        <input type="text" id="ruleKw" placeholder="${esc(L('Keyword, e.g. lidl'))}" autocomplete="off" autocapitalize="none" required>
        ${catSelect(R('Groceries'), 'id="ruleCat"', 'field')}
        <button class="primary">${L('Add rule')}</button>
      </form>
      <ul class="list rulelist">${state.rules.map((r, i) => `<li><span><b>${esc(r.kw)}</b> → ${esc(catLabel(r.cat))}</span><button data-del="${i}" aria-label="${esc(L('Delete rule'))}">✕</button></li>`).join('')}</ul>
      <button style="width:100%;margin-top:.75rem" id="resetRules">${L('Reset rules to defaults')}</button>
    </section>
    ${standalone ? '' : `<section class="card"><h2>${L('Install on your iPhone')}</h2><ol class="steps"><li>${L('Open this page in <b>Safari</b>.')}</li><li>${L('Tap the <b>Share</b> button, then <b>Add to Home Screen</b>.')}</li><li>${L('Open Money from your home screen. It works offline too.')}</li></ol></section>`}
    <p class="muted small center">Money Tracker ${APP_VERSION}</p>
    <button id="updBtn" style="width:100%">${L('Check for updates')}</button>`;
  wireActions(view);
  $('#backupBtn').onclick = backup;
  wireBank(view);
  wireThemeSwitch();
  view.querySelectorAll('[data-lang]').forEach(b => b.onclick = () => { if (b.dataset.lang === LANG) return; setLang(b.dataset.lang); render(); if (state.push && state.push.on) scheduleReminderSync(); toast(L('Language: {lang}', { lang: LANGS[LANG] })); });
  $('#viaBox').onchange = e => setIncomeVia(e.target.checked);
  $('#updBtn').onclick = e => checkForUpdate(e.target);
  wireRemindersCard(view);
  wireBudgetCard(view);
  wireCategoriesCard(view);
  view.querySelectorAll('[data-ess]').forEach(b => b.onclick = () => {
    const c = b.dataset.ess, cur = essentials();
    state.essential = cur.includes(c) ? cur.filter(x => x !== c) : [...cur, c];
    b.classList.toggle('on'); save();
  });
  $('#restoreBtn').onclick = () => $('#restoreFile').click();
  $('#clearBtn').onclick = () => {
    if (!state.txs.length && !state.receipts.length) return toast(L('There are no transactions to delete.'));
    if (!confirm(L('Delete all {n} transactions, {r} receipts and {l} loans, and your balance sheet values, from this phone? Your category rules are kept.', { n: state.txs.length, r: state.receipts.length, l: state.loans.length }))) return;
    state.txs = []; state.receipts = []; state.loans = []; state.savings = []; state.wallet = []; state.items = []; state.bankSnaps = []; state.owner = null; state.khPeriods = []; if (state.bank) { state.bank.since = todayISO(); Object.values(state.bank.links).forEach(l => { l.last = null; }); } ui.month = null; ui.catFilter = null; save(); render(); toast(L('All transactions deleted.'));
  };
  $('#ruleForm').onsubmit = e => {
    e.preventDefault();
    const kw = $('#ruleKw').value.trim().toLowerCase();
    if (!kw) return;
    const replaced = state.rules.some(r => r.kw === kw);
    state.rules = state.rules.filter(r => r.kw !== kw); // one rule per keyword; the new one wins
    state.rules.unshift({ kw, cat: $('#ruleCat').value });
    save(); render(); toast(replaced ? L('Rule updated.') : L('Rule added.'));
  };
  $('#resetRules').onclick = () => { if (confirm(L('Replace your rules with the default list?'))) { state.rules = DEFAULT_RULES.map(r => ({ ...r, cat: R(r.cat) })); save(); render(); } };
  view.querySelectorAll('[data-del]').forEach(b => b.onclick = () => { state.rules.splice(+b.dataset.del, 1); save(); render(); });
}

function wireActions(root) {
  root.querySelectorAll('[data-action=import]').forEach(b => b.onclick = () => $('#file').click());
  root.querySelectorAll('[data-action=receipt]').forEach(b => b.onclick = () => $('#receiptFile').click());
  root.querySelectorAll('[data-action=expense]').forEach(b => b.onclick = () => openExpenseForm());
  root.querySelectorAll('[data-action=demo]').forEach(b => b.onclick = () => {
    if (state.txs.length && !confirm(L('Add demo transactions to your data? You can delete everything later in Settings.'))) return;
    loadDemo();
  });
}

/* ---------- Expenses entered by hand (cash, or paid some other way) ---------- */
const newManualId = () => 'm|' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

function cashCardHtml(c) {
  const share = c.withdrawn > 0 ? Math.min(1, c.itemised / c.withdrawn) : 1;
  return `<section class="card"><h2>${L('Cash')}</h2>
    <div class="detail cashstats"><div><span class="muted">${L('Withdrawn')}</span><b>${esc(fmt(c.withdrawn))}</b></div><div><span class="muted">${L('Itemised')}</span><b>${esc(fmt(c.itemised))}</b></div><div><span class="muted">${L('Not itemised')}</span><b>${esc(fmt(c.rest))}</b></div></div>
    ${c.withdrawn > 0 ? `<div class="meter" role="img" aria-label="${esc(L('{pct} of withdrawn cash itemised', { pct: pct(share) }))}"><span style="width:${(share * 100).toFixed(1)}%"></span></div>` : ''}
    <p class="hint">${c.withdrawn > 0 ? L('Cash you itemise moves from "Cash" into its real category, so nothing is counted twice.') : L('No ATM withdrawals this month.')}${c.fromEarlier > 0 ? ' ' + L('{amount} of the cash you itemised came from earlier withdrawals.', { amount: esc(fmt(c.fromEarlier)) }) : ''}${c.spentLater > 0 ? ' ' + L('{amount} of this month\'s withdrawals was spent in a later month.', { amount: esc(fmt(c.spentLater)) }) : ''}</p>
    <button style="width:100%;margin-top:.75rem" data-action="expense">💵 ${L('Add cash expense')}</button></section>`;
}

// Categories for the form: spending ones you use most first ("Cash" itself makes no sense here).
function expenseCategories() {
  const use = {};
  state.txs.forEach(t => { if (t.manual) use[t.cat] = (use[t.cat] || 0) + 1; });
  const cats = state.categories.filter(c => c.kind === 'expense' && c.name !== CASH).map(c => c.name);
  return cats.map((c, i) => [c, i]).sort((a, b) => (use[b[0]] || 0) - (use[a[0]] || 0) || a[1] - b[1]).map(x => x[0]);
}

function openExpenseForm(t) {
  const editing = !!t, cats = expenseCategories();
  let cat = editing ? t.cat : cats[0], pay = editing ? t.pay : 'cash';
  const s = sheet.show(`
    <h2>${editing ? L('Edit expense') : L('Add cash expense')}</h2>
    <label class="amountbox"><span>${L('Amount')}</span><input id="eAmount" type="text" inputmode="numeric" autocomplete="off" placeholder="0" value="${editing ? -t.amount : ''}"><span>Ft</span></label>
    <div class="chips" id="eCats">${cats.map(c => `<button type="button" class="chipbtn${c === cat ? ' on' : ''}" data-cat="${esc(c)}">${esc(cn(c))}</button>`).join('')}</div>
    <input type="text" id="eNote" class="field" placeholder="${esc(L('Note (optional), e.g. piac'))}" value="${editing && t.desc !== t.cat ? esc(t.desc) : ''}" autocomplete="off">
    <div class="row2 small" style="margin-top:.6rem">
      <label>${L('Date')}<input type="date" id="eDate" class="field" value="${esc(editing ? t.date : todayISO())}"></label>
      <label>${L('Paid with')}<select id="ePay" class="field"><option value="cash" ${pay === 'cash' ? 'selected' : ''}>💵 ${L('Cash')}</option><option value="other" ${pay === 'other' ? 'selected' : ''}>${L('Another way')}</option></select></label>
    </div>
    <p class="hint" id="ePayHint"></p>
    ${editing ? `<button class="linkbtn danger" id="eDelete">${L('Delete this expense')}</button>` : ''}
    <div class="row2 sticky-actions"><button id="eCancel">${L('Cancel')}</button><button class="primary" id="eSave">${L('Save')}</button></div>`);
  const amount = $('#eAmount');
  amount.focus(); // opens the number keypad straight away (we're still inside the tap)
  amount.oninput = () => { amount.value = amount.value.replace(/[^\d]/g, '').replace(/\B(?=(\d{3})+(?!\d))/g, ' '); };
  amount.oninput();
  const payHint = () => { $('#ePayHint').textContent = $('#ePay').value === 'cash' ? L('Comes out of the cash you withdrew, so it isn\'t counted twice.') : L('For money that never shows in Revolut, e.g. a friend paid and you paid them back in cash. Counted in full.'); };
  payHint(); $('#ePay').onchange = payHint;
  s.querySelectorAll('[data-cat]').forEach(b => b.onclick = () => {
    cat = b.dataset.cat; s.querySelectorAll('[data-cat]').forEach(x => x.classList.toggle('on', x === b));
  });
  $('#eCancel').onclick = () => sheet.hide();
  if (editing) $('#eDelete').onclick = () => {
    if (!confirm(L('Delete "{name}"?', { name: t.desc }))) return;
    state.txs = state.txs.filter(x => x.id !== t.id); linkReceipts(); save(); sheet.hide(); render(); toast(L('Expense deleted.'));
  };
  $('#eSave').onclick = () => {
    const v = Number(amount.value.replace(/\D/g, '')), date = $('#eDate').value, note = $('#eNote').value.trim();
    if (!(v > 0)) { toast(L('Enter the amount.'), true); amount.focus(); return; }
    if (!date) { toast(L('Pick a date.'), true); return; }
    const x = editing ? t : { id: newManualId(), type: 'MANUAL', manual: true, currency: BASE };
    Object.assign(x, { date, amount: -v, cat, desc: note || cn(cat), pay: $('#ePay').value });
    if (!editing) state.txs.push(x);
    state.txs.sort((a, b) => a.date.localeCompare(b.date));
    ui.month = date.slice(0, 7);
    save(); sheet.hide(); render();
    toast(L(editing ? 'Saved: {amount} in {cat}.' : 'Added: {amount} in {cat}.', { amount: esc(fmt(v)), cat: esc(cn(cat)) }));
  };
}

// A receipt with no Revolut payment that was paid in cash becomes a cash expense (and is linked to it).
function payReceiptInCash(r) {
  const t = { id: newManualId(), type: 'MANUAL', manual: true, currency: BASE, pay: 'cash', date: r.date, amount: -r.total,
    desc: 'Lidl', cat: kindOf(R('Groceries')) === 'expense' ? R('Groceries') : 'Other' };
  state.txs.push(t); state.txs.sort((a, b) => a.date.localeCompare(b.date));
  r.txId = t.id;
}

/* ---------- Lidl receipts: picture → text (on the phone) → items ---------- */
function productSelect(value, attrs = '', cls = 'catsel') {
  const extra = [...new Set(Object.values(state.productRules))];
  return `<select class="${cls}" ${attrs}>${productList(extra).map(([g, ps]) => `<optgroup label="${esc(pn(g))}">${ps.map(p => `<option value="${esc(p)}" ${p === value ? 'selected' : ''}>${esc(pn(p))}</option>`).join('')}</optgroup>`).join('')}</select>`;
}
// Remember the product for this item name, and apply it to every saved receipt.
function setProduct(name, product) {
  const n = norm(name);
  if (productOf(name) === product) delete state.productRules[n]; else state.productRules[n] = product;
  state.receipts.forEach(r => r.items.forEach(it => { if (norm(it.name) === n) it.product = product; }));
}

// Pair receipts with their Revolut card payment: a "Lidl" payment of exactly the receipt total within a few days.
function linkReceipts() {
  const ids = new Set(state.txs.map(t => t.id)), used = new Set();
  state.receipts.forEach(r => { if (r.txId && ids.has(r.txId)) used.add(r.txId); else delete r.txId; });
  for (const r of state.receipts) {
    if (r.txId) continue;
    const from = shiftDay(r.date, -1), to = shiftDay(r.date, 3);
    const t = state.txs.find(t => !used.has(t.id) && t.date >= from && t.date <= to && hufOf(t) === -r.total && kwMatch(t.desc, 'lidl'));
    if (t) { r.txId = t.id; used.add(t.id); }
  }
}

let ocrWorker = null, ocrProgress = null;
const loadScript = src => new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('Could not load ' + src)); document.head.append(s); });
async function getOcr() {
  if (!window.Tesseract) await loadScript('ocr/tesseract.min.js');
  if (!ocrWorker) {
    const base = new URL('ocr/', location.href).href;
    ocrWorker = await Tesseract.createWorker('hun', 1 /* LSTM only */, {
      workerPath: base + 'worker.min.js', corePath: base + 'core/', langPath: base + 'lang',
      workerBlobURL: false, // a same-origin worker goes through the offline cache
      logger: m => ocrProgress && ocrProgress(m),
    });
    await ocrWorker.setParameters({ tessedit_pageseg_mode: '6', preserve_interword_spaces: '1' });
  }
  return ocrWorker;
}
// Small receipt pictures (the Lidl Plus share is ~330 px wide) are read far better when enlarged to ~1000 px,
// in grey with full contrast.
async function prepImage(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image(); img.src = url; await img.decode();
    const w = img.naturalWidth, h = img.naturalHeight;
    let scale = w < 1000 ? Math.min(4, 1000 / w) : 1;
    if (w * h * scale * scale > 14e6) scale = Math.sqrt(14e6 / (w * h)); // stay within iPhone canvas limits
    const c = document.createElement('canvas');
    c.width = Math.round(w * scale); c.height = Math.round(h * scale);
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, c.width, c.height);
    const d = ctx.getImageData(0, 0, c.width, c.height), px = d.data, hist = new Uint32Array(256);
    for (let i = 0; i < px.length; i += 4) { const g = (px[i] * 299 + px[i + 1] * 587 + px[i + 2] * 114) / 1000 | 0; px[i] = g; hist[g]++; }
    let lo = 0, hi = 255, acc = 0; const cut = c.width * c.height * 0.01;
    for (; lo < 255 && (acc += hist[lo]) < cut; lo++);
    acc = 0; for (; hi > 0 && (acc += hist[hi]) < cut; hi--);
    const span = Math.max(1, hi - lo);
    for (let i = 0; i < px.length; i += 4) { const g = Math.max(0, Math.min(255, (px[i] - lo) * 255 / span)); px[i] = px[i + 1] = px[i + 2] = g; }
    ctx.putImageData(d, 0, 0);
    return c;
  } finally { URL.revokeObjectURL(url); }
}

const sheet = {
  show(html) { const s = $('#sheet'); s.innerHTML = `<div class="sheet-card">${html}</div>`; s.hidden = false; document.body.classList.add('noscroll'); return s; },
  hide() { const s = $('#sheet'); s.hidden = true; s.innerHTML = ''; document.body.classList.remove('noscroll'); },
};

async function addReceipts(files) {
  let added = 0;
  for (let k = 0; k < files.length; k++) {
    const of = files.length > 1 ? ' ' + L('({k} of {n})', { k: k + 1, n: files.length }) : '';
    const progress = sheet.show(`<h2>${L('Reading receipt')}${of}…</h2><p class="muted small" id="ocrStatus">${L('Getting ready')}</p><progress id="ocrBar" max="1" value="0"></progress>
      <p class="hint">${L('The first time, the reader (about 7 MB) is downloaded once. After that it works offline. Your receipt never leaves the phone.')}</p>`);
    const status = (m) => {
      const label = { 'loading tesseract core': 'Loading the reader', 'loading language traineddata': 'Loading Hungarian', 'initializing api': 'Starting', 'recognizing text': 'Reading the text' }[m.status];
      if (!label || !progress.querySelector('#ocrStatus')) return;
      progress.querySelector('#ocrStatus').textContent = L(label) + '…';
      progress.querySelector('#ocrBar').value = m.status === 'recognizing text' ? m.progress : 0;
    };
    let parsed;
    try {
      const canvas = await prepImage(files[k]);
      ocrProgress = status;
      const worker = await getOcr();
      const { data } = await worker.recognize(canvas);
      parsed = parseLidl(data.text);
    } catch (e) {
      sheet.hide(); toast(L('Couldn\'t read {name}: {e}', { name: esc(files[k].name || L('the picture')), e: esc(e.message || e) }), true); continue;
    }
    const pic = URL.createObjectURL(files[k]);
    try { if (await reviewReceipt(parsed, of, pic)) added++; } finally { URL.revokeObjectURL(pic); }
  }
  sheet.hide();
  if (added) { save(); render(); toast(Ln(added, 'Added {n} receipt.', 'Added {n} receipts.')); }
}

// Shows what was read; the user checks it, fixes anything and saves. Resolves to true if saved.
function reviewReceipt(p, of, pic) {
  return new Promise(resolve => {
    const items = p.items.map(it => ({ ...it, product: productOf(it.name, state.productRules) }));
    const s = sheet.show(`
      <h2>${L('Lidl receipt')}${of}</h2>
      <div class="row2 small"><label>${L('Date')}<input type="date" id="rDate" class="field" value="${esc(p.date || todayISO())}"></label>
        <label>${L('Total (Ft)')}<input type="number" inputmode="numeric" id="rTotal" class="field" value="${p.total ?? ''}"></label></div>
      <p class="muted small">${esc(p.store || '')}</p>
      <div id="rCheck"></div>
      <label class="cashpay" id="rCashBox" hidden><input type="checkbox" id="rCash"> 💵 ${L('I paid this in cash')}</label>
      ${pic ? `<details class="rpicbox"><summary>${L('Compare with the receipt picture')}</summary><img class="rpic" src="${pic}" alt="${esc(L('Receipt picture'))}"></details>` : ''}
      <ul class="list ritems">${items.map((it, i) => `<li><div><div class="desc">${esc(it.name)}</div><div class="meta">${productSelect(it.product, `data-i="${i}" aria-label="${esc(L('Product'))}"`)}${it.qty !== 1 || it.unit === 'kg' ? `<span>${esc(String(it.qty).replace('.', ','))} ${esc(it.unit)}</span>` : ''}${it.discounts ? `<label class="disc">${L('discount')} <input class="price" type="number" inputmode="numeric" data-d="${i}" value="${it.discount}" aria-label="${esc(L('Discount on {name}', { name: it.name }))}"></label>` : ''}</div></div>
        <input class="price" type="number" inputmode="numeric" data-i="${i}" value="${it.price}" aria-label="${esc(L('Price of {name}', { name: it.name }))}"></li>`).join('')}</ul>
      ${items.length ? '' : `<p class="muted">${L('No items could be read from this picture.')}</p>`}
      <button class="addmissed" id="rAdd">+ ${L('Add a missed item')}</button>
      <div class="row2 sticky-actions"><button id="rCancel">${L('Skip')}</button><button class="primary" id="rSave" ${items.length ? '' : 'disabled'}>${L('Save receipt')}</button></div>`);
    const total = () => Math.round(Number($('#rTotal').value) || 0);
    const check = () => {
      const sum = items.reduce((a, it) => a + itemCost(it), 0), t = total(), date = $('#rDate').value;
      const msgs = [];
      if (sum === t && t > 0) msgs.push(`<p class="check ok">✓ ${Ln(items.length, '{n} item adds up to the total.', '{n} items add up to the total.')}${p.fixed ? ' ' + L('One discount was misread and has been corrected.') : ''}${p.recovered ? ' ' + Ln(p.recovered, 'One item line was hard to read and found by checking the total: compare with the picture.', '{n} item lines were hard to read and found by checking the total: compare with the picture.') : ''}</p>`);
      else {
        msgs.push(sum < t
          ? `<p class="check warn">⚠ ${L('{gap} is missing: the items add up to {sum}, the total is {total}. Probably an item wasn\'t read. Compare with the receipt picture and tap <b>+ Add a missed item</b>, or fix a wrong price.', { gap: esc(fmt(t - sum)), sum: esc(fmt(sum)), total: esc(fmt(t)) })}</p>`
          : `<p class="check warn">⚠ ${L('The items add up to {sum}, {over} more than the total of {total}. Compare with the receipt picture and fix the wrong price or discount.', { sum: esc(fmt(sum)), over: esc(fmt(sum - t)), total: esc(fmt(t)) })}</p>`);
        const sg = p.suggest, it = sg && items[sg.index], fix = it && it.discount + (t - sum);
        if (it && fix < 0 && -fix <= it.price) msgs.push(`<button class="suggest" id="rSuggest">${L('Maybe the discount on {name} is {amount}? Tap to use that.', { name: esc(it.name), amount: esc(fmt(fix)) })}</button>`);
      }
      const pay = date && state.txs.find(x => hufOf(x) === -t && x.date >= shiftDay(date, -1) && x.date <= shiftDay(date, 3) && kwMatch(x.desc, 'lidl'));
      msgs.push(pay ? `<p class="check ok">✓ ${L('Matches your Revolut payment "{name}" on {day}.', { name: esc(pay.desc), day: esc(dayLabel(pay.date)) })}</p>`
                    : `<p class="check muted">${L('The Revolut payment for this receipt isn\'t imported yet. It will be linked automatically when you import a statement that includes this day. Paid in cash? Tick the box below.')}</p>`);
      s.querySelector('#rCheck').innerHTML = msgs.join('');
      s.querySelector('#rCashBox').hidden = !!pay;
      const sb = s.querySelector('#rSuggest');
      if (sb) sb.onclick = () => {
        const it = items[p.suggest.index]; it.discount += total() - items.reduce((a, x) => a + itemCost(x), 0);
        s.querySelector(`input[data-d="${p.suggest.index}"]`).value = it.discount; check();
      };
    };
    check();
    const wirePrice = inp => (inp.oninput = () => { items[+inp.dataset.i].price = Math.round(Number(inp.value) || 0); check(); });
    s.querySelectorAll('input.price[data-i]').forEach(wirePrice);
    $('#rAdd').onclick = () => {
      const gap = total() - items.reduce((a, x) => a + itemCost(x), 0), i = items.length;
      items.push({ name: '', price: gap > 0 ? gap : 0, discount: 0, qty: 1, unit: 'db', product: 'Other', added: true });
      const li = document.createElement('li');
      li.innerHTML = `<div><input class="field rname" data-n="${i}" placeholder="${esc(L('Name, as on the receipt'))}" aria-label="${esc(L('Name of the missed item'))}"></div><input class="price" type="number" inputmode="numeric" data-i="${i}" value="${items[i].price}" aria-label="${esc(L('Price of the missed item'))}">`;
      s.querySelector('.ritems').appendChild(li);
      wirePrice(li.querySelector('input.price'));
      li.querySelector('.rname').oninput = e => { items[i].name = e.target.value.trim(); };
      li.querySelector('.rname').focus();
      $('#rSave').disabled = false; check();
    };
    s.querySelectorAll('input.price[data-d]').forEach(inp => inp.oninput = () => { items[+inp.dataset.d].discount = -Math.abs(Math.round(Number(inp.value) || 0)); check(); });
    s.querySelectorAll('select[data-i]').forEach(sel => sel.onchange = () => { items[+sel.dataset.i].product = sel.value; items[+sel.dataset.i].changed = true; });
    $('#rTotal').oninput = check; $('#rDate').oninput = check;
    $('#rCancel').onclick = () => resolve(false);
    $('#rSave').onclick = () => {
      const date = $('#rDate').value, t = total();
      if (!date || !(t > 0)) { toast(L('Please fill in the date and the total.'), true); return; }
      const id = `lidl|${date}|${t}|${items.length}`;
      if (state.receipts.some(r => r.id === id)) { toast(L('This receipt was already added.')); resolve(false); return; }
      items.forEach(it => { if (it.added) { it.name = it.name || L('Missed item'); it.product = productOf(it.name, state.productRules); } });
      items.filter(it => it.changed).forEach(it => setProduct(it.name, it.product));
      const rec = { id, date, total: t, store: p.store || '', items: items.map(({ name, price, discount, qty, unit, product }) => ({ name, price, discount: discount || 0, qty, unit, product })) };
      state.receipts.push(rec);
      state.receipts.sort((a, b) => a.date.localeCompare(b.date));
      linkReceipts();
      if (!rec.txId && $('#rCash').checked) payReceiptInCash(rec);
      resolve(true);
    };
  });
}

/* ---------- Backup ---------- */
$('#restoreFile').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try {
    const s = JSON.parse(await f.text());
    if (!Array.isArray(s.txs)) throw new Error();
    if (!confirm(L('Replace everything in the app with this backup ({n} transactions)?', { n: s.txs.length }))) return;
    if (!s.lastBackup) s.lastBackup = (f.name.match(/\d{4}-\d{2}-\d{2}/) || [null])[0]; // backups made before 1.30: the day is in the file name
    const bank = state.bank; delete s.bank; // the bank connection belongs to this phone, not to the backup
    state = migrate(s); if (bank) { state.bank = bank; Object.values(bank.links).forEach(l => { l.last = null; }); } fxDates = {}; linkReceipts(); ui.month = null; save(); render(); ensureRates(); toast(L('Restored {n} transactions.', { n: s.txs.length }));
  } catch (err) { toast(L('That file is not a Money Tracker backup.'), true); }
};
$('#receiptFile').onchange = e => { const files = [...e.target.files]; e.target.value = ''; if (files.length) addReceipts(files); };
$('#file').onchange = e => { const files = [...e.target.files]; e.target.value = ''; if (files.length) importFiles(files); };

/* ---------- Demo data (made up, in Revolut's CSV format) ---------- */
function loadDemo() {
  if (!state.txs.length) state.backupLater = shiftDay(todayISO(), BACKUP_SNOOZE); // no backup reminder while just trying it out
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
  // Balance after each transaction, as in a real statement
  const head = lines.shift(), bal = { HUF: 180000, EUR: 0 };
  lines.sort((a, b) => a.split(',')[2].localeCompare(b.split(',')[2]));
  const withBal = lines.map(l => { const c = l.split(','); if (c[8] !== 'COMPLETED') return l; bal[c[7]] = round2(bal[c[7]] + Number(c[5])); c[9] = String(bal[c[7]]); return c.join(','); });
  const stats = newStats();
  afterImport(parseRevolut([head, ...withBal].join('\n'), stats, new Set(state.txs.map(t => t.id))), stats);
}

/* ---------- Start ---------- */
addEventListener('hashchange', render);
let resizeT; addEventListener('resize', () => { clearTimeout(resizeT); resizeT = setTimeout(() => { if (currentTab() === 'overview') render(); }, 150); });

(async function start() {
  const timeout = new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 4000));
  try { state = migrate(await Promise.race([idb.get('state'), timeout])); }
  catch (e) { toast(L('Storage is unavailable, so data won\'t be kept after closing. (Private browsing?)'), true); }
  applyStaticText();
  render();
  ensureRates();
  refreshPrices();
  if (banksOn().length > 1) { pairOwnMoves(); render(); }
  startBank();
  addEventListener('online', () => { fxFailed.clear(); ensureRates(); refreshPrices(); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') refreshPrices(); });
  window.appReady = true;
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) { setupUpdates(); if (state.push && state.push.on) syncReminders().catch(() => {}); }
})();

/* ---------- Updates ----------
   Look for a new version on start and every time the app comes back to the screen. When one is installed, reload
   (straight away if nothing is open, otherwise the next time the app is in the background). */
let updReg = null, updPending = false;
function setupUpdates() {
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(r => { updReg = r; }).catch(() => {});
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController) return; // first install: this page is already the newest
    updPending = true; if ($('#updBtn') && $('#updBtn').disabled) location.reload(); else reloadIfIdle();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') { if (updPending) location.reload(); }
    else if (updReg) updReg.update().catch(() => {});
  });
}
const reloadIfIdle = () => { if ($('#sheet').hidden && !document.querySelector('input:focus, select:focus')) location.reload(); };
// Settings → "Check for updates": ask the server directly, past every cache.
async function checkForUpdate(btn) {
  btn.disabled = true; btn.textContent = L('Checking…');
  try {
    const txt = await (await fetch('app.js?v=' + Date.now(), { cache: 'no-store' })).text();
    const v = (txt.match(/APP_VERSION = '([^']+)'/) || [])[1];
    if (v && v !== APP_VERSION) {
      btn.textContent = L('Updating to {v}…', { v });
      // The new version installs, takes over and the page reloads (controllerchange); if that doesn't come, reload anyway.
      if (updReg) await updReg.update().catch(() => {});
      setTimeout(() => location.reload(), 5000);
      return;
    }
    toast(v ? L('You have the newest version ({v}).', { v: esc(APP_VERSION) }) : L('Couldn\'t check: are you online?'), !v);
  } catch (e) { toast(L('Couldn\'t check: are you online?'), true); }
  btn.disabled = false; btn.textContent = L('Check for updates');
}
