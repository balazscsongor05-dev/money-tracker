'use strict';
/* Money Tracker – live bank connections (Revolut and K&H), through Enable Banking and your own server (push-server/src/bank.js).
   Every time the app opens or comes back to the screen it asks the bank for the balance and the newest transactions.
   They go straight through the server to this phone and are only kept here. Read-only: nothing can be paid with it.
   state.bank = { id, token, known, since (nothing older is added), links: { revolut: { on, until, wait, at (last update), last (its day), problem }, kh: … } }
   Transactions from the bank: src 'eb', id 'eb|…', pending: true until booked. One that a statement already brought
   isn't added again: the statement's transaction gets its bank id (ebId). */

const BANK_TTL = 60e3, BANK_POLL = 120e3, BANK_FIRST_DAYS = 89, BANK_OVERLAP = 10;
const BANK_INFO = { revolut: { name: 'Revolut', site: 'revolut.com' }, kh: { name: 'K&H', site: 'kh.hu', acct: 'kh' } };
let bankBusy = null;
const bankName = b => BANK_INFO[b].name;
const linkOf = b => (state.bank && state.bank.links && state.bank.links[b]) || null;
const bankOn = b => !!(linkOf(b) && linkOf(b).on);
const bankWaiting = b => !!linkOf(b) && Date.now() < (linkOf(b).wait || 0); // you're approving it at the bank (kept, as the iPhone may close the app meanwhile)
const banksOn = () => Object.keys(BANK_INFO).filter(bankOn);
// 1.31 had one bank (Revolut) written straight into state.bank.
function migrateBank(s) {
  const b = s.bank;
  if (!b || typeof b !== 'object' || b.links) return;
  const link = {};
  for (const k of ['on', 'until', 'wait', 'at', 'last', 'problem']) { if (b[k] != null) link[k] = b[k]; delete b[k]; }
  b.links = Object.keys(link).length ? { revolut: link } : {};
}
const uiIdle = () => $('#sheet').hidden && !document.querySelector('input:focus, select:focus, textarea:focus');
// Redraw when nothing is being typed or chosen.
function renderWhenIdle() { if (uiIdle()) render(); else setTimeout(renderWhenIdle, 1500); }

/* ---------- Bank data -> transactions ---------- */
const BANK_TYPES = [[/CARD_?REFUND|\bREFUND/i, 'CARD_REFUND'], [/(^|[^A-Z])ATM([^A-Z]|$)|CASH_? ?WITHDRAW/i, 'ATM'], [/EXCHANGE/i, 'EXCHANGE'], [/TOP_?-?UP/i, 'TOPUP'],
  [/(^|[^A-Z])FEE|\bCHARGE/i, 'FEE'], [/INTEREST/i, 'INTEREST'], [/CARD|MERCHANT|POS\b/i, 'CARD_PAYMENT'], [/TRANSFER|PAYMENT|CREDIT|DEBIT/i, 'TRANSFER']];
function bankTx(x, cur, bank = 'revolut') {
  const n = Number(x.amount), status = x.status || 'BOOK';
  if (!isFinite(n) || !n || ['RJCT', 'CNCL', 'SCHD'].includes(status)) return null;
  const date = String(x.date || x.booked || todayISO()).slice(0, 10);
  if (!isDay(date)) return null;
  const type = (BANK_TYPES.find(([re]) => re.test(x.code || '')) || [, ''])[1];
  const name = (x.name || '').trim(), info = (x.info || '').trim();
  // For transfers the note matters too (a vault's name, for example); for card payments the shop is enough.
  const extra = name && info && type !== 'CARD_PAYMENT' && !norm(info).includes(norm(name)) && !norm(name).includes(norm(info));
  const desc = ((name && info && norm(info).includes(norm(name)) && type !== 'CARD_PAYMENT' ? info : name || info) + (extra ? ' · ' + info : '')).replace(/\s+/g, ' ').slice(0, 140) || '(no description)';
  const t = { date, desc, amount: round2(x.dir === 'DBIT' ? -Math.abs(n) : x.dir === 'CRDT' ? Math.abs(n) : n), currency: (x.cur || cur || BASE).toUpperCase(), type, src: 'eb' };
  if (bank === 'kh') khDetails(t, x, name, info);
  if (status !== 'BOOK') t.pending = true;
  if (x.ref) t.id = (bank === 'kh' ? 'ebkh|' : 'eb|') + x.ref;
  return t;
}
// K&H writes its transactions in Hungarian; shown the same way as the ones from its PDF statements.
function khDetails(t, x, name, info) {
  const all = [x.code, info].filter(Boolean).join(' ');
  t.acct = 'kh';
  if (isDay(String(x.booked || ''))) t.bdate = x.booked;
  const hu = [[/csoportos.*jóváírás|munkabér|salary|payroll/i, 'PAYROLL'], [/vásárlás|kártyás/i, 'CARD_PAYMENT'], [/készpénz|\bATM\b/i, 'ATM'], [/díj|költség|mobilinfo/i, 'FEE'], [/^kamat|kamatjóváírás/i, 'INTEREST'], [/átutalás|pénzküldés/i, 'TRANSFER']].find(([re]) => re.test(all));
  if (hu && !(hu[1] === 'FEE' && t.amount > 0)) t.type = hu[1];
  // Card payments: "… 2026/12/05 LIDL 123 BUDAPEST,HUF…" – the day it happened and the shop.
  const card = info.match(/(\d{4})[/.](\d{2})[/.](\d{2})\.?\s+(.+?)(?:,[A-Z]{3}\b.*)?$/);
  if (card && t.type === 'CARD_PAYMENT') { const d = `${card[1]}-${card[2]}-${card[3]}`; if (Math.abs(dayNum(d) - dayNum(t.date)) <= 15) t.date = d; if (!name) t.desc = card[4].trim(); }
  // Money sent to your own Revolut with the card: just moving, not spending.
  if (t.type !== 'FEE' && t.amount < 0 && /^revolut\b/i.test(t.desc)) t.own = true;
  // Someone who paid you a salary before (known from a statement) is paying a salary again.
  if (t.type !== 'PAYROLL' && t.amount > 0 && name && state.txs.some(p => p.acct === 'kh' && p.type === 'PAYROLL' && norm(p.desc).startsWith(norm(name)))) t.type = 'PAYROLL';
}
// The balance to show. Banks send several for one account (booked, available, last closing…). Unless you picked one
// (Overview → "Doesn't match?"): what you can spend, with card payments under way already taken off. The newest of its kind.
const BAL_ORDER = ['ITAV', 'CLAV', 'XPCD', 'ITBD', 'CLBD'];
const balKey = b => b.type + '|' + (b.name || '');
function bankBalance(list, pick) {
  const rank = b => (balKey(b) === pick ? -1 : (BAL_ORDER.indexOf(b.type) + 99) % 99);
  const b = list.filter(x => x.amount != null && x.amount !== '' && isFinite(Number(x.amount))).sort((a, c) => rank(a) - rank(c) || String(c.date || '').localeCompare(String(a.date || '')))[0];
  return b ? Number(b.amount) : null;
}
// Puts the balances the bank sent last (link.bals) on the balance sheet. Returns the currencies without one.
function setLiveBalances(bank, day, failed = new Set()) {
  const link = linkOf(bank), acct = BANK_INFO[bank].acct || '', mine = x => (x.acct || '') === acct, sum = {}, bad = new Set(failed);
  for (const a of link.bals) { const v = bankBalance(a.balances, link.pick); if (v == null) bad.add(a.cur); else sum[a.cur] = round2((sum[a.cur] || 0) + v); }
  for (const [cur, amount] of Object.entries(sum)) {
    if (bad.has(cur)) continue;
    // Only the newest live balance is kept: past days are worked out from the statements and the transactions.
    state.bankSnaps = state.bankSnaps.filter(s => !(s.src === 'live' && s.cur === cur && mine(s)) && !(s.src === 'manual' && mine(s) && s.cur === cur && s.date === day));
    state.bankSnaps.push({ ...(acct ? { acct } : {}), date: day, cur, amount, src: 'live' });
  }
  return bad;
}

// Put what the bank sent into the app's data. Returns the newly added transactions.
function applyBankData(data, bank = 'revolut', from = todayISO(), today = todayISO()) {
  const acct = BANK_INFO[bank].acct || '', mine = x => (x.acct || '') === acct, link = linkOf(bank);
  const ok = data.accounts.filter(a => !a.error), failed = new Set(data.accounts.filter(a => a.error).map(a => a.cur)), since = state.bank.since || '';
  const incoming = [], count = {};
  for (const a of ok) for (const x of a.txs) {
    const t = bankTx(x, a.cur, bank);
    if (!t || t.date < since) continue;
    if (!t.id) { const k = [acct ? 'eb' + acct : 'eb', t.date, t.amount, t.currency, t.desc].join('|'); count[k] = (count[k] || 0) + 1; t.id = k + '|' + count[k]; }
    if (!incoming.some(y => y.id === t.id)) incoming.push(t);
  }
  const ids = new Map(); state.txs.forEach(t => { ids.set(t.id, t); if (t.ebId) ids.set(t.ebId, t); });
  const here = new Set(), added = [], rest = [], 
    days = (a, b) => Math.min(Math.abs(dayNum(a.date) - dayNum(b.date)), a.bdate && b.bdate ? Math.abs(dayNum(a.bdate) - dayNum(b.bdate)) : Infinity);
  const settle = (p, t) => { // the same payment, now with its final details; category, loan, receipt… stay
    if (p.src === 'eb' && p.pending) { p.amount = t.amount; p.date = t.date; if (t.type) p.type = t.type; if (t.bdate) p.bdate = t.bdate; if (t.own) p.own = true; if (!t.pending) { p.desc = t.desc; delete p.pending; } }
  };
  for (const t of incoming) { const p = ids.get(t.id); if (p) { here.add(p); settle(p, t); } else rest.push(t); }
  for (const t of rest) {
    const near = (list, n) => list.filter(x => mine(x) && x.currency === t.currency && !here.has(x) && days(x, t) <= n).sort((a, b) => days(a, t) - days(b, t));
    if (!t.pending) { // a pending payment that got a new id when it was booked (the amount can change: tips, exchange rates)
      const open = near(state.txs.filter(x => x.src === 'eb' && x.pending), 10);
      const p = open.find(x => Math.abs(x.amount - t.amount) < 0.005) || open.find(x => norm(x.desc) === norm(t.desc) && x.amount * t.amount > 0 && Math.abs(x.amount - t.amount) <= Math.abs(x.amount) * 0.25);
      if (p) { settle(p, t); p.ebId = t.id; here.add(p); continue; }
    }
    const twin = near(state.txs.filter(x => !x.manual && x.src !== 'eb' && !x.ebId && Math.abs(x.amount - t.amount) < 0.005), 3)[0];
    if (twin) { here.add(twin); if (!t.pending) twin.ebId = t.id; continue; }
    here.add(t); added.push(t); state.txs.push(t);
  }
  // Pending ones the bank no longer shows were released (a hotel deposit, say), unless a statement has them.
  state.txs = state.txs.filter(t => {
    if (t.src !== 'eb' || !mine(t) || !t.pending || here.has(t) || failed.has(t.currency) || !ok.some(a => a.cur === t.currency)) return true;
    if (t.bal != null || t.loan) { delete t.pending; return true; }
    return false;
  });
  link.bals = ok.map(a => ({ cur: a.cur, balances: a.balances || [] })); link.other = data.other || [];
  setLiveBalances(bank, today, failed).forEach(c => failed.add(c));
  // Days K&H is followed live: income counts where it arrives (at K&H), moving it to Revolut doesn't (as with its statements).
  // Where nothing older covers it, only from the first day the bank sent something for.
  if (bank === 'kh' && !failed.size) {
    const reach = state.khPeriods.some(p => p.to >= shiftDay(from, -1) && p.from <= from), start = reach ? from : incoming.map(t => t.date).sort()[0] || today;
    const p = state.khPeriods.find(p => p.live && p.to >= shiftDay(start, -1));
    if (p) { p.to = today; if (start < p.from) p.from = start; } else state.khPeriods.push({ from: start, to: today, live: true });
  }
  state.txs.sort((a, b) => a.date.localeCompare(b.date));
  Object.assign(link, { on: true, until: data.until || null, at: Date.now(), last: today, problem: failed.size ? 'part' : null });
  linkReceipts();
  return added;
}

/* ---------- Asking the bank ---------- */
function bankFrom(bank) {
  const today = todayISO(), min = shiftDay(today, -BANK_FIRST_DAYS), link = linkOf(bank) || {}, acct = BANK_INFO[bank].acct || '', since = state.bank.since;
  // The first time: from a week before the last statement's end (older days are already in), or the last 3 months.
  const lastTx = state.txs.filter(t => !t.manual && (t.acct || '') === acct && t.src !== 'eb').map(t => t.date).sort().pop();
  let from = link.last ? shiftDay(link.last, -BANK_OVERLAP) : lastTx ? shiftDay(lastTx, -7) : min;
  if (since && from < since) from = since;
  return from < min ? min : from > today ? today : from;
}
// One bank. Returns { bank, first, added } or { bank, problem }, or null when there was nothing to do.
async function askBank(bank, force) {
  const link = linkOf(bank), waiting = bankWaiting(bank), asked = state;
  if (!link || !(link.on || waiting) || (link.problem === 'expired' && !waiting)) return null;
  if (!force && !waiting && link.at && Date.now() - link.at < BANK_TTL) return null;
  const gone = () => asked !== state || linkOf(bank) !== link; // a backup was restored, or the bank disconnected, meanwhile
  try {
    const from = bankFrom(bank), data = await pushCall('/bank/sync', { id: state.bank.id, token: state.bank.token, bank, from });
    if (gone()) return null;
    const first = !link.at; delete link.wait;
    return { bank, first, added: applyBankData(data, bank, from) };
  } catch (e) {
    if (gone() || (waiting && ['not connected', 'expired'].includes(e.message))) return null; // not approved at the bank yet
    link.problem = ['expired', 'not connected', 'unknown phone'].includes(e.message) ? 'expired' : e.message === 'limit' ? 'limit' : 'failed';
    return { bank, problem: link.problem };
  }
}
async function refreshBank(force) {
  const banks = Object.keys(BANK_INFO).filter(b => bankOn(b) || bankWaiting(b));
  if (!banks.length) return;
  if (!navigator.onLine) { if (force) toast(L('You\'re offline.'), true); return; }
  if (bankBusy) return bankBusy;
  bankBusy = (async () => {
    const res = (await Promise.all(banks.map(b => askBank(b, force)))).filter(Boolean);
    const stuck = banks.find(b => linkOf(b) && linkOf(b).problem);
    if (!res.length) { if (force && stuck) toast(bankProblemText(stuck), true); return; }
    save(); ensureRates(); renderWhenIdle();
    const first = res.find(r => r.first), bad = res.find(r => r.problem), added = res.flatMap(r => r.added || []);
    if (first) toast(Ln(first.added.length, '{bank} is connected: {n} new transaction.', '{bank} is connected: {n} new transactions.', { bank: esc(bankName(first.bank)) }));
    else if (force && bad) toast(bankProblemText(bad.bank), true);
    else if (added.length) toast(added.length === 1 ? `<b>${esc(added[0].desc)}</b> ${esc(fmt(added[0].amount, added[0].currency))}` : L('{n} new transactions from your bank.', { n: added.length }));
    else if (force) toast(L('Up to date.'));
  })();
  paintBankStatus();
  try { return await bankBusy; } finally { bankBusy = null; paintBankStatus(); }
}
const bankProblemText = b => `<b>${esc(bankName(b))}:</b> ` + ({ expired: L('The connection has ended. Connect again to keep it up to date.'), limit: L('The bank allows no more checks for now. It should work again later.'), part: L('One of your accounts couldn\'t be read this time.') }[linkOf(b).problem] || L('Couldn\'t reach the bank. The numbers are from the last update.'));
function bankStatusText(b) {
  if (bankBusy) return L('Updating…');
  const at = (linkOf(b) || {}).at; if (!at) return '';
  const min = Math.floor((Date.now() - at) / 60e3);
  return min < 1 ? L('Updated just now') : min < 60 ? L('Updated {n} min ago', { n: min }) : L('Updated {when}', { when: new Date(at).toLocaleString(LOC(), { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) });
}
function paintBankStatus() { document.querySelectorAll('[data-bankstatus]').forEach(el => { el.textContent = bankStatusText(el.dataset.bankstatus); }); document.querySelectorAll('[data-bank=refresh]').forEach(b => { b.disabled = !!bankBusy; }); }

/* ---------- Connecting ---------- */
function openBankConnect(bank) {
  const known = !!(state.bank && state.bank.known), name = esc(bankName(bank));
  sheet.show(`
    <h2>${L('Connect {bank}', { bank: name })}</h2>
    <p class="small">${L('Your balance, income and spending update every time you open the app. You approve it at {bank}, for about 180 days. The app can only read, never pay.', { bank: name })}</p>
    ${bank === 'kh' ? `<p class="small">${L('Have your IBAN ready (type it without spaces). K&amp;H may not open its app by itself: open K&amp;H mobilbank yourself to approve.')}</p>` : ''}
    <p class="muted small">${L('Your account data passes through Enable Banking (a Finnish company) and your own server to this phone. Your server keeps only the connection, not your transactions.')}</p>
    ${known ? '' : `<label class="small">${L('One-time code')}<input type="text" id="bankCode" class="field" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="XXXX-XXXX-XXXX"></label>`}
    <div id="bankGo"><div class="row2"><button id="bankCancel">${L('Cancel')}</button><button class="primary" id="bankNext">${L('Next')}</button></div></div>`);
  $('#bankCancel').onclick = () => sheet.hide();
  $('#bankNext').onclick = async () => {
    const code = known ? '' : $('#bankCode').value;
    if (!known && code.replace(/[^a-z0-9]/gi, '').length < 12) { toast(L('Enter the one-time code.'), true); return; }
    const btn = $('#bankNext'); btn.disabled = true;
    if (!state.bank) { state.bank = { id: crypto.randomUUID(), token: randomId(24), links: {} }; save(); }
    try {
      const { url } = await pushCall('/bank/start', { id: state.bank.id, token: state.bank.token, bank, lang: LANG, code });
      state.bank.known = true; save();
      if (!$('#bankGo')) return;
      // A link you tap yourself: iPhone blocks windows opened by the app after waiting.
      $('#bankGo').innerHTML = `<p class="small">${L('Check that the page asking for your {bank} login really is {bank} ({site}) before you enter anything. When it\'s done, come back here.', { bank: name, site: BANK_INFO[bank].site })}</p>
        <a class="btnlink bankopen" id="bankOpen" target="_blank" rel="noopener" href="${esc(/^https:\/\//.test(url) ? url : '#')}">${L('Open {bank}', { bank: name })}</a>`;
      $('#bankOpen').onclick = () => {
        const link = state.bank.links[bank] || (state.bank.links[bank] = {});
        link.wait = Date.now() + 15 * 60e3; delete link.problem; save(); setTimeout(() => { sheet.hide(); render(); }, 400);
      };
    } catch (e) {
      if ($('#bankNext')) $('#bankNext').disabled = false;
      toast(e.message === 'code' ? L('That code isn\'t valid. Each code works once, for 24 hours.') : L('Couldn\'t start the connection:') + ' ' + esc(e.message || e), true);
    }
  };
}
async function disconnectBank(bank) {
  if (!confirm(L('Disconnect {bank}? Transactions already here stay.', { bank: bankName(bank) }))) return;
  try { await pushCall('/bank/remove', { id: state.bank.id, token: state.bank.token, bank }); }
  catch (e) { toast(L('Couldn\'t disconnect: are you online?'), true); return; }
  delete state.bank.links[bank]; save(); render(); toast(L('{bank} is disconnected.', { bank: esc(bankName(bank)) }));
}

/* ---------- Cards ---------- */
function bankCardHtml() { // Overview
  const on = banksOn(), all = Object.keys(BANK_INFO), today = todayISO();
  const wait = all.filter(bankWaiting).map(b => `<section class="card"><h2>${esc(bankName(b))}</h2><p class="small">${L('Waiting for your approval at the bank. Your transactions load here when it\'s done.')}</p><button data-bank="connect" data-which="${b}">${L('Start again')}</button></section>`).join('');
  if (!on.length) return wait || `<section class="card ask"><h2>${L('See your money live')}</h2><p class="small">${L('Connect your bank and your balance, income and spending update every time you open the app.')}</p><div class="stack">${all.map(b => `<button class="primary" data-bank="connect" data-which="${b}">${L('Connect {bank}', { bank: esc(bankName(b)) })}</button>`).join('')}</div></section>`;
  const val = {}; on.forEach(b => { const r = bankAt(today, BANK_INFO[b].acct || 'revolut'); val[b] = r && r.v != null ? r.v : null; });
  const rows = on.map((b, i) => `<div class="bankrow"><div><div class="label">${L('{bank} balance', { bank: esc(bankName(b)) })}</div><div class="bankbal">${val[b] != null ? esc(fmt(val[b])) : '–'}</div><small class="muted" data-bankstatus="${b}">${esc(bankStatusText(b))}</small>${linkOf(b).bals ? ` <button class="linkbtn bankfix" data-bank="balance" data-which="${b}">${L('Doesn\'t match?')}</button>` : ''}</div>${i ? '' : `<button data-bank="refresh" aria-label="${esc(L('Update now'))}" ${bankBusy ? 'disabled' : ''}>↻</button>`}</div>`).join('');
  const notes = on.map(b => {
    const l = linkOf(b), left = l.until ? daysUntil(l.until.slice(0, 10)) : null, soon = left != null && left <= 10 && l.problem !== 'expired';
    return (l.problem ? `<p class="small bankwarn">${bankProblemText(b)}</p>` : soon ? `<p class="small bankwarn"><b>${esc(bankName(b))}:</b> ${Ln(Math.max(0, left), 'The connection ends in {n} day.', 'The connection ends in {n} days.')}</p>` : '')
      + ((l.problem === 'expired' || soon) && !bankWaiting(b) ? `<button class="primary" style="width:100%" data-bank="connect" data-which="${b}">${L('Connect {bank} again', { bank: esc(bankName(b)) })}</button>` : '');
  }).join('');
  const sum = on.length > 1 && on.every(b => val[b] != null) ? `<p class="banksum"><span>${L('Together')}</span><b>${esc(fmt(on.reduce((a, b) => a + val[b], 0)))}</b></p>` : '';
  const more = all.filter(b => !bankOn(b) && !bankWaiting(b)).map(b => `<button class="bankmore" data-bank="connect" data-which="${b}">＋ ${L('Connect {bank}', { bank: esc(bankName(b)) })}</button>`).join('');
  return `${wait}<section class="card bankcard">${rows}${sum}${notes}${more}</section>`;
}
// Every figure the bank sent: tap the one that's the same as in the bank's own app.
const BAL_TEXT = () => ({ ITAV: L('Available now'), CLAV: L('Available at the last closing'), XPCD: L('With payments under way'), ITBD: L('Booked so far'), CLBD: L('Booked at the last closing'), OPBD: L('At the start of the day'), OPAV: L('At the start of the day'), PRCD: L('At the previous closing') });
function openBalancePick(bank) {
  const link = linkOf(bank), T = BAL_TEXT(), many = link.bals.length > 1, seen = new Map();
  for (const a of link.bals) for (const b of a.balances) { const k = balKey(b); if (!seen.has(k) || String(b.date || '') > String(seen.get(k).date || '')) seen.set(k, b); }
  const figures = k => link.bals.map(a => { const v = bankBalance(a.balances.filter(b => balKey(b) === k)); return v == null ? null : fmt(v, a.cur); }).filter(Boolean).join(' + ');
  const meta = b => [b.name && b.name !== T[b.type] ? b.name : '', b.date ? dayText(b.date) : ''].filter(Boolean).join(' · ');
  const other = (link.other || []).flatMap(a => { const v = bankBalance(a.balances); return v == null ? [] : [`<li><div><div class="desc">${a.type === 'SVGS' ? L('Savings account') : a.type === 'LOAN' ? L('Loan account') : L('Card account')}</div></div><span class="amt">${esc(fmt(v, a.cur))}</span></li>`]; });
  const now = bankAt(todayISO(), BANK_INFO[bank].acct || 'revolut');
  sheet.show(`
    <h2>${L('{bank} balance', { bank: esc(bankName(bank)) })}</h2>
    <p class="small">${L('The app shows <b>{amount}</b>. Your bank sends these figures. Tap the one that\'s the same as in your bank\'s app, and the app uses that kind from now on.', { amount: now && now.v != null ? esc(fmt(now.v)) : '–' })}</p>
    <div class="stack">${[...seen].map(([k, b]) => `<button class="balpick" data-pick="${esc(k)}"><span>${esc(T[b.type] || b.name || b.type)}<small class="muted">${esc(meta(b))}</small></span><b>${esc(figures(k))}</b></button>`).join('')}</div>
    ${many ? `<p class="hint">${L('{n} accounts are added together.', { n: link.bals.length })}</p>` : ''}
    ${other.length ? `<h3 class="small cathead">${L('Not counted in this balance')}</h3><ul class="list">${other.join('')}</ul>` : ''}
    <p class="hint">${L('None of them? Then the missing money may be on an account that isn\'t connected. Each account has to be linked in the Enable Banking Control Panel and ticked when you approve at the bank.')}</p>
    <button id="balClose" style="width:100%">${L('Close')}</button>`).querySelectorAll('[data-pick]').forEach(b => b.onclick = () => {
    link.pick = b.dataset.pick; setLiveBalances(bank, link.last || todayISO());
    save(); sheet.hide(); render(); toast(L('{bank} balance changed.', { bank: esc(bankName(bank)) }));
  });
  $('#balClose').onclick = () => sheet.hide();
}
function bankSettingsHtml() {
  return `<section class="card"><h2>${L('Live connection')}</h2><p class="muted small">${L('Connect your bank and your balance, income and spending update every time you open the app.')} ${L('New card payments can take a moment to show up, depending on the bank.')}</p>
    ${Object.keys(BANK_INFO).map(b => `<h3 class="small cathead">${esc(bankName(b))}</h3>${bankOn(b)
      ? `<p class="check ok small">✓ ${L('Connected.')} <span data-bankstatus="${b}">${esc(bankStatusText(b))}</span></p><div class="row2"><button data-bank="refresh">${L('Update now')}</button><button data-bank="off" data-which="${b}">${L('Disconnect')}</button></div>`
      : `<button class="primary" style="width:100%" data-bank="connect" data-which="${b}">${L('Connect {bank}', { bank: esc(bankName(b)) })}</button>`}`).join('')}</section>`;
}
function wireBank(root) {
  root.querySelectorAll('[data-bank]').forEach(b => b.onclick = () => (b.dataset.bank === 'connect' ? openBankConnect(b.dataset.which) : b.dataset.bank === 'balance' ? openBalancePick(b.dataset.which) : b.dataset.bank === 'off' ? disconnectBank(b.dataset.which) : refreshBank(true)));
}
function startBank() {
  refreshBank();
  addEventListener('online', () => refreshBank());
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') refreshBank(); });
  setInterval(() => { if (document.visibilityState === 'visible') { paintBankStatus(); if (banksOn().some(b => !linkOf(b).at || Date.now() - linkOf(b).at >= BANK_POLL)) refreshBank(); } }, 20e3);
  setInterval(() => { if (document.visibilityState === 'visible' && Object.keys(BANK_INFO).some(bankWaiting)) refreshBank(); }, 5e3);
}
