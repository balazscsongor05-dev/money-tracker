'use strict';
/* Money Tracker – live bank connection (Revolut), through Enable Banking and your own server (push-server/src/bank.js).
   Every time the app opens or comes back to the screen it asks the bank for the balance and the newest transactions.
   They go straight through the server to this phone and are only kept here. Read-only: nothing can be paid with it.
   state.bank = { id, token, on, until, wait, at (last update), last (its day), since (nothing older is added), problem }
   Transactions from the bank: src 'eb', id 'eb|…', pending: true until booked. One that a statement already brought
   isn't added again: the statement's transaction gets its bank id (ebId). */

const BANK_TTL = 60e3, BANK_POLL = 120e3, BANK_FIRST_DAYS = 89, BANK_OVERLAP = 10;
let bankBusy = null;
const bankWaiting = () => !!state.bank && Date.now() < (state.bank.wait || 0); // you're approving it at the bank (kept, as the iPhone may close the app meanwhile)
const bankOn = () => !!(state.bank && state.bank.on);
const uiIdle = () => $('#sheet').hidden && !document.querySelector('input:focus, select:focus, textarea:focus');
// Redraw when nothing is being typed or chosen.
function renderWhenIdle() { if (uiIdle()) render(); else setTimeout(renderWhenIdle, 1500); }

/* ---------- Bank data -> transactions ---------- */
const BANK_TYPES = [[/CARD_?REFUND|\bREFUND/i, 'CARD_REFUND'], [/(^|[^A-Z])ATM([^A-Z]|$)|CASH_? ?WITHDRAW/i, 'ATM'], [/EXCHANGE/i, 'EXCHANGE'], [/TOP_?-?UP/i, 'TOPUP'],
  [/(^|[^A-Z])FEE|\bCHARGE/i, 'FEE'], [/INTEREST/i, 'INTEREST'], [/CARD|MERCHANT|POS\b/i, 'CARD_PAYMENT'], [/TRANSFER|PAYMENT|CREDIT|DEBIT/i, 'TRANSFER']];
function bankTx(x, cur) {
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
  if (status !== 'BOOK') t.pending = true;
  if (x.ref) t.id = 'eb|' + x.ref;
  return t;
}
// The balance to show: what you can spend (card payments under way already taken off), as in the bank's app.
const BAL_ORDER = ['ITAV', 'CLAV', 'XPCD', 'ITBD', 'CLBD'];
const bankBalance = list => { const b = [...list].sort((a, c) => (BAL_ORDER.indexOf(a.type) + 99) % 99 - (BAL_ORDER.indexOf(c.type) + 99) % 99)[0]; return b && isFinite(Number(b.amount)) && b.amount !== '' ? Number(b.amount) : null; };

// Put what the bank sent into the app's data. Returns the newly added transactions.
function applyBankData(data, today = todayISO()) {
  const ok = data.accounts.filter(a => !a.error), failed = new Set(data.accounts.filter(a => a.error).map(a => a.cur)), since = state.bank.since || '';
  const incoming = [], count = {};
  for (const a of ok) for (const x of a.txs) {
    const t = bankTx(x, a.cur);
    if (!t || t.date < since) continue;
    if (!t.id) { const k = ['eb', t.date, t.amount, t.currency, t.desc].join('|'); count[k] = (count[k] || 0) + 1; t.id = k + '|' + count[k]; }
    if (!incoming.some(y => y.id === t.id)) incoming.push(t);
  }
  const ids = new Map(); state.txs.forEach(t => { ids.set(t.id, t); if (t.ebId) ids.set(t.ebId, t); });
  const here = new Set(), added = [], rest = [], days = (a, b) => Math.abs(dayNum(a) - dayNum(b));
  const settle = (p, t) => { // the same payment, now with its final details; category, loan, receipt… stay
    if (p.src === 'eb' && p.pending) { p.amount = t.amount; p.date = t.date; if (t.type) p.type = t.type; if (!t.pending) { p.desc = t.desc; delete p.pending; } }
  };
  for (const t of incoming) { const p = ids.get(t.id); if (p) { here.add(p); settle(p, t); } else rest.push(t); }
  for (const t of rest) {
    const near = (list, n) => list.filter(x => x.currency === t.currency && !here.has(x) && days(x.date, t.date) <= n).sort((a, b) => days(a.date, t.date) - days(b.date, t.date));
    if (!t.pending) { // a pending payment that got a new id when it was booked (the amount can change: tips, exchange rates)
      const open = near(state.txs.filter(x => x.src === 'eb' && x.pending), 10);
      const p = open.find(x => Math.abs(x.amount - t.amount) < 0.005) || open.find(x => norm(x.desc) === norm(t.desc) && x.amount * t.amount > 0 && Math.abs(x.amount - t.amount) <= Math.abs(x.amount) * 0.25);
      if (p) { settle(p, t); p.ebId = t.id; here.add(p); continue; }
    }
    const twin = near(state.txs.filter(x => !x.manual && !x.acct && x.src !== 'eb' && !x.ebId && Math.abs(x.amount - t.amount) < 0.005), 3)[0];
    if (twin) { here.add(twin); if (!t.pending) twin.ebId = t.id; continue; }
    here.add(t); added.push(t); state.txs.push(t);
  }
  // Pending ones the bank no longer shows were released (a hotel deposit, say), unless a statement has them.
  state.txs = state.txs.filter(t => {
    if (t.src !== 'eb' || !t.pending || here.has(t) || failed.has(t.currency) || !ok.some(a => a.cur === t.currency)) return true;
    if (t.bal != null || t.loan) { delete t.pending; return true; }
    return false;
  });
  const bal = {};
  for (const a of ok) { const v = bankBalance(a.balances); if (v == null) failed.add(a.cur); else bal[a.cur] = round2((bal[a.cur] || 0) + v); }
  for (const [cur, amount] of Object.entries(bal)) {
    if (failed.has(cur)) continue;
    // Only the newest live balance is kept: past days are worked out from the statements and the transactions.
    state.bankSnaps = state.bankSnaps.filter(s => !(s.src === 'live' && s.cur === cur && !s.acct) && !(s.src === 'manual' && !s.acct && s.cur === cur && s.date === today));
    state.bankSnaps.push({ date: today, cur, amount, src: 'live' });
  }
  state.txs.sort((a, b) => a.date.localeCompare(b.date));
  Object.assign(state.bank, { on: true, until: data.until || null, at: Date.now(), last: today, problem: failed.size ? 'part' : null });
  linkReceipts();
  return added;
}

/* ---------- Asking the bank ---------- */
function bankFrom() {
  const today = todayISO(), min = shiftDay(today, -BANK_FIRST_DAYS), b = state.bank;
  // The first time: from a week before the last statement's end (older days are already in), or the last 3 months.
  const lastTx = state.txs.filter(t => !t.manual && !t.acct && t.src !== 'eb').map(t => t.date).sort().pop();
  let from = b.last ? shiftDay(b.last, -BANK_OVERLAP) : lastTx ? shiftDay(lastTx, -7) : min;
  if (b.since && from < b.since) from = b.since;
  return from < min ? min : from > today ? today : from;
}
async function refreshBank(force) {
  const waiting = bankWaiting();
  if (!state.bank || !(bankOn() || waiting) || !navigator.onLine) { if (force && bankOn()) toast(L('You\'re offline.'), true); return; }
  if (state.bank.problem === 'expired' && !waiting) return;
  if (!force && !waiting && state.bank.at && Date.now() - state.bank.at < BANK_TTL) return;
  if (bankBusy) return bankBusy;
  bankBusy = (async () => {
    paintBankStatus();
    const asked = state;
    try {
      const data = await pushCall('/bank/sync', { id: state.bank.id, token: state.bank.token, from: bankFrom() });
      if (asked !== state || !state.bank) return; // a backup was restored, or the bank disconnected, meanwhile
      const first = !state.bank.at; delete state.bank.wait;
      const added = applyBankData(data);
      save(); ensureRates(); renderWhenIdle();
      if (first) toast(Ln(added.length, 'Revolut is connected: {n} new transaction.', 'Revolut is connected: {n} new transactions.'));
      else if (added.length) toast(added.length === 1 ? `<b>${esc(added[0].desc)}</b> ${esc(fmt(added[0].amount, added[0].currency))}` : L('{n} new transactions from Revolut.', { n: added.length }));
      else if (force) toast(L('Up to date.'));
    } catch (e) {
      if (asked !== state || !state.bank) return;
      if (waiting && ['not connected', 'expired'].includes(e.message)) return; // not approved at the bank yet
      state.bank.problem = ['expired', 'not connected', 'unknown phone'].includes(e.message) ? 'expired' : e.message === 'limit' ? 'limit' : 'failed';
      save(); renderWhenIdle();
      if (force) toast(bankProblemText(), true);
    }
  })();
  try { return await bankBusy; } finally { bankBusy = null; paintBankStatus(); }
}
const bankProblemText = () => ({ expired: L('The connection has ended. Connect again to keep it up to date.'), limit: L('The bank allows no more checks for now. It should work again later.'), part: L('One of your Revolut accounts couldn\'t be read this time.') }[state.bank.problem] || L('Couldn\'t reach the bank. The numbers are from the last update.'));
function bankStatusText() {
  if (bankBusy) return L('Updating…');
  const b = state.bank; if (!b.at) return '';
  const min = Math.floor((Date.now() - b.at) / 60e3);
  return min < 1 ? L('Updated just now') : min < 60 ? L('Updated {n} min ago', { n: min }) : L('Updated {when}', { when: new Date(b.at).toLocaleString(LOC(), { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) });
}
function paintBankStatus() { document.querySelectorAll('[data-bankstatus]').forEach(el => { if (state.bank) el.textContent = bankStatusText(); }); document.querySelectorAll('[data-bank=refresh]').forEach(b => { b.disabled = !!bankBusy; }); }

/* ---------- Connecting ---------- */
function openBankConnect() {
  const known = !!(state.bank && state.bank.known);
  sheet.show(`
    <h2>${L('Connect Revolut')}</h2>
    <p class="small">${L('Your balance, income and spending update every time you open the app. You approve it in Revolut, for about 180 days. The app can only read, never pay.')}</p>
    <p class="muted small">${L('Your Revolut account data passes through Enable Banking (a Finnish company) and your own server to this phone. Your server keeps only the connection, not your transactions.')}</p>
    ${known ? '' : `<label class="small">${L('One-time code')}<input type="text" id="bankCode" class="field" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="XXXX-XXXX-XXXX"></label>`}
    <div id="bankGo"><div class="row2"><button id="bankCancel">${L('Cancel')}</button><button class="primary" id="bankNext">${L('Next')}</button></div></div>`);
  $('#bankCancel').onclick = () => sheet.hide();
  $('#bankNext').onclick = async () => {
    const code = known ? '' : $('#bankCode').value;
    if (!known && code.replace(/[^a-z0-9]/gi, '').length < 12) { toast(L('Enter the one-time code.'), true); return; }
    const btn = $('#bankNext'); btn.disabled = true;
    if (!state.bank) { state.bank = { id: crypto.randomUUID(), token: randomId(24) }; save(); }
    try {
      const { url } = await pushCall('/bank/start', { id: state.bank.id, token: state.bank.token, bank: 'revolut', lang: LANG, code });
      state.bank.known = true; save();
      if (!$('#bankGo')) return;
      // A link you tap yourself: iPhone blocks windows opened by the app after waiting.
      $('#bankGo').innerHTML = `<p class="small">${L('Check that the page asking for your Revolut login really is Revolut (revolut.com) before you enter anything. When it\'s done, come back here.')}</p>
        <a class="btnlink bankopen" id="bankOpen" target="_blank" rel="noopener" href="${esc(/^https:\/\//.test(url) ? url : '#')}">${L('Open Revolut')}</a>`;
      $('#bankOpen').onclick = () => { state.bank.wait = Date.now() + 15 * 60e3; delete state.bank.problem; save(); setTimeout(() => { sheet.hide(); render(); }, 400); };
    } catch (e) {
      if ($('#bankNext')) $('#bankNext').disabled = false;
      toast(e.message === 'code' ? L('That code isn\'t valid. Each code works once, for 24 hours.') : L('Couldn\'t start the connection:') + ' ' + esc(e.message || e), true);
    }
  };
}
async function disconnectBank() {
  if (!confirm(L('Disconnect Revolut? Transactions already here stay.'))) return;
  try { await pushCall('/bank/remove', { id: state.bank.id, token: state.bank.token }); }
  catch (e) { toast(L('Couldn\'t disconnect: are you online?'), true); return; }
  state.bank = { id: state.bank.id, token: state.bank.token, known: true }; save(); render(); toast(L('Revolut is disconnected.'));
}

/* ---------- Cards ---------- */
function bankCardHtml() { // Overview
  const b = state.bank;
  if (bankWaiting()) return `<section class="card"><h2>Revolut</h2><p class="small">${L('Waiting for your approval in Revolut. Your transactions load here when it\'s done.')}</p><button data-bank="connect">${L('Start again')}</button></section>`;
  if (!bankOn()) return `<section class="card ask"><h2>${L('See your money live')}</h2><p class="small">${L('Connect Revolut and your balance, income and spending update every time you open the app.')}</p><button class="primary" style="width:100%" data-bank="connect">${L('Connect Revolut')}</button></section>`;
  const now = bankAt(todayISO(), 'revolut');
  const left = b.until ? daysUntil(b.until.slice(0, 10)) : null, soon = left != null && left <= 10 && b.problem !== 'expired';
  return `<section class="card bankcard"><div class="bankrow"><div><div class="label">${L('Revolut balance')}</div><div class="bankbal">${now && now.v != null ? esc(fmt(now.v)) : '–'}</div>
      <small class="muted" data-bankstatus>${esc(bankStatusText())}</small></div><button data-bank="refresh" aria-label="${esc(L('Update now'))}" ${bankBusy ? 'disabled' : ''}>↻</button></div>
    ${b.problem ? `<p class="small bankwarn">${bankProblemText()}</p>` : soon ? `<p class="small bankwarn">${Ln(Math.max(0, left), 'The connection ends in {n} day.', 'The connection ends in {n} days.')}</p>` : ''}
    ${b.problem === 'expired' || soon ? `<button class="primary" style="width:100%" data-bank="connect">${L('Connect again')}</button>` : ''}</section>`;
}
function bankSettingsHtml() {
  return `<section class="card"><h2>${L('Live connection')}</h2>${bankOn()
    ? `<p class="check ok small">✓ ${L('Revolut is connected.')} <span data-bankstatus>${esc(bankStatusText())}</span></p><p class="muted small">${L('New card payments can take a moment to show up, depending on the bank.')}</p><div class="row2"><button data-bank="refresh">${L('Update now')}</button><button data-bank="off">${L('Disconnect')}</button></div>`
    : `<p class="muted small">${L('Connect Revolut and your balance, income and spending update every time you open the app.')}</p><button class="primary" style="width:100%" data-bank="connect">${L('Connect Revolut')}</button>`}</section>`;
}
function wireBank(root) {
  root.querySelectorAll('[data-bank]').forEach(b => b.onclick = () => (b.dataset.bank === 'connect' ? openBankConnect() : b.dataset.bank === 'off' ? disconnectBank() : refreshBank(true)));
}
function startBank() {
  refreshBank();
  addEventListener('online', () => refreshBank());
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') refreshBank(); });
  setInterval(() => { if (document.visibilityState === 'visible') { paintBankStatus(); if (!state.bank || !state.bank.at || Date.now() - state.bank.at >= BANK_POLL) refreshBank(); } }, 20e3);
  setInterval(() => { if (document.visibilityState === 'visible' && bankWaiting()) refreshBank(); }, 5e3);
}
