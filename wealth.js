'use strict';
/* Money Tracker – balance sheet: what you have and what you owe, today and at the end of each month.
   Every number comes from somewhere you can see:
     Revolut account  balance after each transaction (Balance column of the CSV, or the PDF statement)
     Savings          vault total from a PDF statement (or typed in), moved forward/back by transfers to and from
                      the vaults (category Savings) and by the interest on the statement
     Cash             a wallet count, then + withdrawals − cash spent (only shown once you have counted)
     Investments      value from a Lightyear / Revolut Invest statement (or typed in) + money put in since
     Loans            what is still open on that day (loans.js)
     Other            anything else you own or owe, typed in with the date
   State: state.savings [{ date, cur, amount }], state.wallet [{ date, amount }],
          state.items [{ id, name, type: 'invest'|'asset'|'debt', cur, snaps: [{ date, amount }] }]. */

const SAVINGS = 'Savings';
const ITEM_TYPES = { invest: 'Investment', asset: 'Something you own', debt: 'Something you owe' };
const ITEM_TYPE_BTN = { invest: 'Investment', asset: 'I own', debt: 'I owe' };
const dayNum = d => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 864e5;
const monthEnd = m => shiftDay(addMonths(m, 1) + '-01', -1);
const newItemId = () => 'item|' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const dayText = d => dayLabel(d).replace(/\.$/, ''); // no double full stop after Hungarian dates
const toHuf = (v, cur, d) => { if (cur === BASE) return v; const r = rateOn(cur, d); return r == null ? null : v * r; };

// Value at the end of day d, from known values (snaps, each at the end of its day) and movements (flows) between them.
// Before the first known value it walks back from it (back = true); with no known value at all it adds up the movements.
function anchoredAt(snaps, flows, d, back = true) {
  let prev = null, next = null;
  for (const s of snaps) {
    if (s.date <= d) { if (!prev || s.date >= prev.date) prev = s; }
    else if (!next || s.date < next.date) next = s;
  }
  const sumF = (a, b) => flows.reduce((acc, f) => (f.date > a && f.date <= b ? acc + f.v : acc), 0);
  if (prev) return { v: prev.amount + sumF(prev.date, d), asOf: prev.date, since: sumF(prev.date, d) };
  if (!back) return null;
  if (next) return { v: next.amount - sumF(d, next.date), asOf: next.date, since: 0 };
  if (flows.some(f => f.date <= d)) return { v: sumF('0000', d), est: true, since: 0 };
  return null;
}

/* ---------- Revolut account ---------- */
// Bank accounts: Revolut (no acct) and K&H (acct 'kh'). Balances follow the booking date.
const acctOf = t => t.acct || 'revolut';
const isBankTx = t => !t.manual && t.acct !== 'savings';
const hasAcct = a => state.txs.some(t => isBankTx(t) && acctOf(t) === a) || state.bankSnaps.some(s => (s.acct || 'revolut') === a);
function bankAt(d, acct = 'revolut') {
  const byCur = {};
  // Booked: counts on its booking day. Pending with a later date (K&H): from the day the bank first sent it.
  state.txs.forEach((t0, i) => { if (isBankTx(t0) && acctOf(t0) === acct) { const t = t0.bdate ? { ...t0, date: t0.bdate, day: t0.seen && t0.seen < t0.date ? t0.seen : t0.date } : t0.pending && t0.seen && t0.seen < t0.date ? { ...t0, date: t0.seen, day: t0.seen } : t0; (byCur[t.currency] || (byCur[t.currency] = [])).push({ t, i }); } });
  const snaps = (state.bankSnaps || []).filter(s => (s.acct || 'revolut') === acct);
  for (const s of snaps) (byCur[s.cur] || (byCur[s.cur] = []));
  let total = 0, asOf = null, known = false, missing = false, byHand = false, live = false, baseFrom = null, baseHand = false;
  for (const [cur, list] of Object.entries(byCur)) {
    // Last known balance on or before d. On a day with several transactions, the last one is the one nothing follows.
    const pts = list.filter(({ t }) => t.bal != null && t.date <= d);
    const day = pts.length ? pts[pts.length - 1].t.date : null;
    let best = null;
    if (day) {
      const same = pts.filter(({ t }) => t.date === day);
      best = (same.find(p => !same.some(q => q !== p && Math.abs(q.t.bal - q.t.amount - p.t.bal) < 0.005)) || same[same.length - 1]);
    }
    const snap = snaps.filter(s => s.cur === cur && s.date <= d).sort((a, b) => a.date.localeCompare(b.date)).pop();
    let v, from, fromIdx = -1;
    // A balance you entered yourself counts from its day (also over the bank's figure for the same day); a later
    // statement takes over again.
    if (snap && (!best || snap.date > best.t.date || (snap.src !== 'pdf' && snap.date === best.t.date))) { v = snap.amount; from = snap.date; if (snap.src === 'live' && cur === BASE) live = true; if (snap.src === 'manual' && cur === BASE) byHand = true; }
    else if (best) { v = best.t.bal; from = best.t.date; fromIdx = best.i; }
    else { if (list.some(({ t }) => t.date <= d)) missing = true; continue; }
    // Transactions after that without a balance (older imports) still move it.
    // (A balance you entered already has payments of its day and before in it, also ones the bank books later.)
    const hand = fromIdx < 0 && snap && snap.src === 'manual';
    for (const { t, i } of list) if (t.bal == null && t.date <= d && !(hand && (t.day || t.date) <= from) && (t.date > from || (t.date === from && i > fromIdx && fromIdx >= 0))) v += t.amount;
    if (cur === BASE) { baseFrom = from; baseHand = hand; }
    const h = toHuf(v, cur, d);
    if (h == null) { missing = true; continue; }
    if (Math.abs(v) > 0.5 || cur === BASE) { total += h; known = true; if (!asOf || from > asOf) asOf = from; }
  }
  // Money you said went by Revolut transfer but no statement shows yet moves the balance right away. Once a statement
  // reaches past that day, its balance already has the real transfer in it, so the pending one drops out by itself.
  const pending = baseFrom ? pendingBankAt(d, baseFrom, acct) : 0;
  if (pending) total += pending;
  const onWay = acct === 'kh' && baseFrom ? khOnTheWay(d, baseFrom, baseHand).sum : 0;
  if (onWay) total -= onWay;
  if (known) return { v: total, asOf, missing, byHand, live, pending, onWay };
  // No balance known yet for this account: still show loan transfers, so a loan alone can't make you look richer.
  const only = pendingBankAt(d, '', acct);
  return only ? { v: only, pendingOnly: true, missing } : (missing ? { v: null, missing } : null);
}
// The loan's real transfer is already among the transactions (not linked to it yet): it has moved the balance itself.
function loanTransferIn(l) {
  const want = isLent(l) ? -l.amount : l.amount;
  return state.txs.some(t => isBankTx(t) && !t.loan && acctOf(t) === loanAcct(l) && !(l.dismissed || []).includes(t.id) && hufOf(t) === want && Math.abs(dayNum(t.date) - dayNum(l.date)) <= 7);
}
// Revolut top-ups with your K&H card: Revolut has the money at once, and K&H takes it off what you can spend at once
// too, but it lists the payment (and the bank sends it) only when it's booked, a day or a few later. Until then the
// top-up is counted as already gone from K&H, so it isn't counted twice. Once the K&H side arrives the two are
// paired (pairOwnMoves) and it drops out of here. Only while K&H is followed live, and for 10 days at most.
function khOnTheWay(d, from, hand) {
  const live = state.khPeriods.filter(p => p.live).map(p => p.from).sort()[0];
  if (!live || !bankOn('kh')) return { sum: 0, list: [] };
  const list = state.txs.filter(t => !t.acct && !t.manual && !t.excluded && !t.pair && !t.loan && t.currency === BASE && t.amount > 0 && t.type === 'TOPUP'
    && t.date >= live && t.date <= d && t.date >= shiftDay(d, -10) && (!hand || t.date > from));
  return { sum: round2(list.reduce((a, t) => a + t.amount, 0)), list };
}
function pendingBankAt(d, after, acct) {
  let v = 0;
  for (const l of state.loans) if (l.via === 'bank' && !l.txId && loanAcct(l) === acct && l.date > after && l.date <= d && !loanTransferIn(l)) v += isLent(l) ? -l.amount : l.amount;
  return v;
}

/* ---------- Paid in advance: the not-yet-used part of costs spread over months ---------- */
function prepaidAt(d) {
  const md = d.slice(0, 7); let v = 0;
  for (const t of state.txs) {
    if (!t.spread || t.excluded || t.date > d) continue;
    const ms = spreadMonths(t.spread), h = hufOf(t);
    if (h == null) continue;
    v += -h * ms.filter(m => m > md).length / ms.length;
  }
  return round2(v);
}

/* ---------- Savings vaults ---------- */
function savingsFlows() {
  const out = [];
  for (const t of state.txs) {
    if (t.acct === 'savings') { // interest, per day
      for (const [date, a] of Object.entries(t.days || { [t.date]: t.amount })) { const v = toHuf(a, t.currency, date); if (v != null) out.push({ date, v }); }
    } else if (!t.loan && catOf(t) === R(SAVINGS)) { const v = hufOf(t); if (v != null) out.push({ date: t.date, v: -v }); }
  }
  return out;
}
function savingsSnaps() {
  const byDate = {};
  for (const s of state.savings) { const v = toHuf(s.amount, s.cur, s.date); if (v != null) byDate[s.date] = (byDate[s.date] || 0) + v; }
  return Object.entries(byDate).map(([date, amount]) => ({ date, amount }));
}

/* ---------- Cash wallet ---------- */
function cashFlows() {
  const out = [];
  for (const t of state.txs) {
    const v = hufOf(t);
    if (v == null || t.excluded) continue;
    if (t.manual && t.pay === 'cash' && (t.loan || kindOf(catOf(t)) !== 'ignore')) out.push({ date: t.date, v });
    else if (!t.manual && v < 0 && catOf(t) === CASH) out.push({ date: t.date, v: -v });
  }
  return out;
}

function loanCashAt(d) {
  let v = 0;
  for (const t of state.txs) if (t.loan && t.manual && t.pay === 'cash' && !t.excluded && t.date <= d) v += hufOf(t) || 0;
  return v;
}

/* ---------- Investments and other items ---------- */
// Money put into (or taken out of) investments, given to the investment whose name is in the description,
// or to the only one there is.
function investFlows() {
  const inv = state.items.filter(i => i.type === 'invest'), per = {}, loose = [];
  for (const t of state.txs) {
    if (t.loan || t.excluded || kindOf(catOf(t)) !== 'invest') continue;
    const v = hufOf(t);
    if (v == null) continue;
    const it = inv.find(i => nameIn(t.desc, i.name.replace(/\(.*?\)/g, ''))) || (inv.length === 1 ? inv[0] : null);
    if (it) (per[it.id] || (per[it.id] = [])).push({ date: t.date, huf: -v });
    else loose.push({ date: t.date, v: -v });
  }
  return { per, loose };
}
function itemAt(it, d, flowsHuf) {
  const snaps = it.snaps.map(s => ({ date: s.date, amount: s.amount }));
  if (it.type !== 'invest') {
    const s = snaps.filter(x => x.date <= d).sort((a, b) => a.date.localeCompare(b.date)).pop();
    if (!s) return null;
    const v = toHuf(s.amount, it.cur, d);
    return v == null ? null : { v, asOf: s.date };
  }
  // Money put in, in the investment's own currency
  const flows = (flowsHuf || []).map(f => { const r = it.cur === BASE ? 1 : rateOn(it.cur, f.date); return r ? { date: f.date, v: f.huf / r } : null; }).filter(Boolean);
  // Today, with prices: shares × today's price + cash on the statement + money put in since the statement (prices.js)
  const lv = liveOf(it, d);
  const a = lv ? { ...anchoredAt([{ date: it.holdings.date, amount: lv.amount }], flows, d, true), asOf: it.holdings.date, live: lv } : anchoredAt(snaps, flows, d, true);
  if (!a) return null;
  const v = toHuf(a.v, it.cur, d);
  return v == null ? null : { ...a, v, since: toHuf(a.since, it.cur, d) };
}

/* ---------- Loans on a given day ---------- */
function loansAt(d) {
  let lent = 0, owe = 0;
  for (const l of state.loans) {
    if (l.date > d) continue;
    let left = l.amount - l.payments.filter(p => p.date <= d).reduce((a, p) => a + p.amount, 0);
    if (l.forgiven && l.forgiven.date <= d) left -= l.forgiven.amount;
    left = Math.max(0, left);
    if (isLent(l)) lent += left; else owe += left;
  }
  return { lent, owe };
}

/* ---------- The balance sheet on one day ---------- */
function balanceSheet(d) {
  const rows = [], inv = investFlows();
  if (hasAcct('revolut') || !hasAcct('kh')) rows.push({ key: 'bank', side: 'a', label: L('Revolut account'), ...(bankAt(d) || { v: null }) });
  if (hasAcct('kh') || state.loans.some(l => loanAcct(l) === 'kh')) rows.push({ key: 'bank:kh', side: 'a', label: L('K&H account'), ...(bankAt(d, 'kh') || { v: null }) });
  const sav = anchoredAt(savingsSnaps(), savingsFlows(), d, true);
  if (sav || state.savings.length) rows.push({ key: 'savings', side: 'a', label: L('Savings vaults'), ...(sav || { v: null }) });
  let wal = anchoredAt(state.wallet, cashFlows(), d, false);
  // Wallet never counted: still take off cash you lent (and add cash you borrowed or got back), so a loan alone
  // can't make you look richer.
  if (!wal) { const lv = loanCashAt(d); if (lv) wal = { v: lv, loanOnly: true }; }
  rows.push({ key: 'cash', side: 'a', label: L('Cash'), ...(wal || { v: null }) });
  for (const it of state.items.filter(i => i.type === 'invest')) {
    const x = itemAt(it, d, inv.per[it.id]);
    rows.push({ key: it.id, item: it, side: 'a', label: it.name, ...(x || { v: null }) });
  }
  const loose = anchoredAt([], inv.loose, d, true);
  if (loose && loose.v) rows.push({ key: 'invest', side: 'a', label: state.items.some(i => i.type === 'invest') ? L('Other investments (put in)') : L('Investments (put in)'), ...loose });
  const pre = prepaidAt(d);
  if (pre) rows.push({ key: 'prepaid', side: 'a', label: L('Paid in advance'), v: pre });
  const ln = loansAt(d);
  if (ln.lent || state.loans.some(isLent)) rows.push({ key: 'lent', side: 'a', label: L('Owed to me'), v: ln.lent });
  for (const it of state.items.filter(i => i.type === 'asset')) rows.push({ key: it.id, item: it, side: 'a', label: it.name, ...(itemAt(it, d) || { v: null }) });
  if (ln.owe || state.loans.some(l => !isLent(l))) rows.push({ key: 'owe', side: 'l', label: L('I owe'), v: ln.owe });
  for (const it of state.items.filter(i => i.type === 'debt')) rows.push({ key: it.id, item: it, side: 'l', label: it.name, ...(itemAt(it, d) || { v: null }) });
  const sum = side => rows.filter(r => r.side === side && r.v != null).reduce((a, r) => a + r.v, 0);
  const assets = sum('a'), debts = sum('l');
  return { d, rows, assets, debts, net: assets - debts };
}

/* ---------- Wealth tab ---------- */
function wealthMonths() {
  const ds = [...state.txs.map(t => t.date), ...state.savings.map(s => s.date), ...state.wallet.map(s => s.date),
    ...state.items.flatMap(i => i.snaps.map(s => s.date)), ...state.loans.map(l => l.date)];
  if (!ds.length) return [];
  const first = ds.sort()[0].slice(0, 7), now = todayISO().slice(0, 7), out = [];
  for (let m = first; m <= now && out.length < 60; m = addMonths(m, 1)) out.push(m);
  return out;
}
const asOfText = r => {
  const sgn = v => `${v > 0 ? '+' : '−'}${fmt(Math.abs(v))}`;
  if (r.key.startsWith('bank') && r.pendingOnly) return L(r.v < 0 ? 'loan transfer out; tap to enter the balance, or import a statement' : 'loan transfer in; tap to enter the balance, or import a statement');
  if (r.key.startsWith('bank')) return r.asOf ? L(r.byHand ? 'set by you {day}' : r.live ? 'from the bank, {day}' : 'last balance {day}', { day: dayLabel(r.asOf) }) + (r.pending ? ', ' + L('{amount} loan transfer not on a statement yet', { amount: sgn(r.pending) }) : '') : L('tap to enter, or import a statement');
  if (r.key === 'cash' && r.loanOnly) return L(r.v < 0 ? 'cash lent out; tap to count your wallet' : 'cash from loans; tap to count your wallet');
  if (r.key === 'cash') return r.asOf ? L('counted {day}', { day: dayLabel(r.asOf) }) + (Math.round(r.since) ? ', ' + L('{amount} since', { amount: sgn(r.since) }) : '') : L('tap to count your wallet');
  if (r.key === 'lent' || r.key === 'owe') return L('open loans');
  if (r.key === 'invest') return L('money put in, not its value');
  if (r.key === 'prepaid') return L('spread costs not used up yet');
  if (r.live) return (r.live.partial ? L('today\'s prices (some from the statement)') : L('today\'s prices')) + (r.since && Math.round(r.since) ? ', ' + L('{amount} put in since {day}', { amount: sgn(r.since), day: dayText(r.asOf) }) : '');
  if (r.est) return L('from your transfers; tap to enter the balance');
  if (!r.asOf) return L('tap to enter');
  const s = r.since && Math.round(r.since) ? ', ' + L(r.key === 'savings' ? '{amount} moved since' : '{amount} put in since', { amount: sgn(r.since) }) : '';
  return L(r.asOf > todayISO() ? 'from {day}' : 'as of {day}', { day: dayLabel(r.asOf) }) + s;
};

function renderWealth(view) {
  const today = todayISO(), bs = balanceSheet(today), ms = wealthMonths();
  const prevEnd = ms.length > 1 ? balanceSheet(monthEnd(ms[ms.length - 2])) : null;
  const line = r => `<li class="bsrow" data-bs="${esc(r.key)}"><span class="bslabel">${esc(r.label)}<small class="muted">${esc(asOfText(r))}</small></span><b class="${r.v == null ? 'muted' : ''}">${r.v == null ? '–' : esc(fmt(r.side === 'l' ? -r.v : r.v))}</b></li>`;
  view.innerHTML = (ms.length ? `
    ${piggyCardHtml(bs, prevEnd, ms)}
    <section class="card networth">
      <h2>${L('Net worth, month by month')}</h2>
      <div id="nwChart" class="chart"></div>
    </section>
    <section class="card">
      <h2>${L('What you have')}</h2>
      <ul class="list bslist">${bs.rows.filter(r => r.side === 'a').map(line).join('')}
        <li class="bstotal"><span>${L('Total')}</span><b>${esc(fmt(bs.assets))}</b></li></ul>
      <h2 style="margin-top:1.25rem">${L('What you owe')}</h2>
      <ul class="list bslist">${bs.rows.filter(r => r.side === 'l').map(line).join('') || `<li class="muted small">${L('Nothing. Loans you take and debts you add show here.')}</li>`}
        ${bs.debts ? `<li class="bstotal"><span>${L('Total')}</span><b>${esc(fmt(-bs.debts))}</b></li>` : ''}</ul>
      <div class="bsnet"><span>${L('Net worth')}</span><b>${esc(fmt(bs.net))}</b></div>
      <button style="width:100%;margin-top:.9rem" id="addItem">＋ ${L('Add investment or something else')}</button>
    </section>
    ${holdingsCardHtml()}
    <section class="card plcard"><h2 style="padding:1rem 1rem 0">${L('Month by month')}</h2><div class="plwrap" id="bswrap">${historyTable(ms)}</div></section>
    <p class="hint">${L('Month columns show the last day of each month (this month: today). <b>To keep it up to date</b>, import your Revolut statement as a <b>PDF</b> now and then: it brings your balance, your savings and their interest. Lightyear and Revolut Invest PDFs update your investments.')}</p>
    <button class="primary" style="width:100%;margin:.25rem 0 1rem" data-action="import">${L('Import statement (PDF or CSV)')}</button>` : `
    <section class="card"><h2>${L('Balance sheet')}</h2><p class="muted small">${L('Import a Revolut statement to see what you have and what you owe. A <b>PDF</b> statement also brings your savings vaults.')}</p>
    <button class="primary" style="width:100%" data-action="import">${L('Import statement')}</button></section>`) + '<div id="loans"></div>';
  wireActions(view);
  renderLoansSection($('#loans'));
  if (!ms.length) return;
  netWorthChart($('#nwChart'), ms.slice(-6));
  wirePiggyCard(view, bs, prevEnd);
  wireHoldingsCard();
  refreshPrices();
  const w = $('#bswrap'); w.scrollLeft = w.scrollWidth;
  $('#addItem').onclick = () => openItemForm(null);
  view.querySelectorAll('[data-bs]').forEach(li => li.onclick = () => {
    const k = li.dataset.bs, r = bs.rows.find(x => x.key === k);
    if (k === 'savings') openSnapForm('savings', r);
    else if (k === 'cash') openSnapForm('wallet', r);
    else if (k === 'lent' || k === 'owe') $('#loans').scrollIntoView({ behavior: 'smooth' });
    else if (k === 'bank:kh') openBankForm('kh', r);
    else if (k === 'bank') openBankForm('revolut', r);
    else if (k === 'invest') openItemForm(null, 'invest');
    else if (k === 'prepaid') toast(L('Payments you spread over months ({list}): the part for the months still to come.', { list: state.txs.filter(t => t.spread && !t.excluded).map(t => esc(t.desc)).join(', ') }));
    else if (r && r.item) openItemForm(r.item);
  });
}

/* ---------- Piggy bank card (piggy.js draws the pig) ---------- */
const goalOf = () => (state.goal > 0 ? state.goal : null);
function piggyInfo(bs, prevEnd) {
  const goal = goalOf(), diff = prevEnd ? bs.net - prevEnd.net : null;
  return { goal, diff, f: goal ? Math.max(0, Math.min(1, bs.net / goal)) : 0.5, mood: diff != null && diff < 0 ? 'sad' : 'happy' };
}
function piggyCardHtml(bs, prevEnd, ms) {
  const { goal, diff, f } = piggyInfo(bs, prevEnd), since = ms.length > 1 ? L('the end of {month}', { month: monthLabel(ms[ms.length - 2]) }) : '';
  const msg = goal && bs.net >= goal ? L('You reached your goal! Time to set a new one.')
    : diff == null || Math.round(diff) === 0 ? (goal ? L('Feed your piggy: it gets fatter as you get closer to your goal.') : L('Set a goal and watch your piggy get fatter as you get closer.'))
    : diff > 0 ? L('+{amount} since {when}. You are getting closer to your goal!', { amount: fmt(diff), when: since })
    : L('−{amount} since {when}. Your piggy misses those coins.', { amount: fmt(-diff), when: since });
  return `<section class="card hero piggycard">
    <div class="piggy" id="piggy" role="img" aria-label="${esc(L(diff != null && diff < 0 ? 'Piggy bank, sad. Double tap it.' : 'Piggy bank, happy. Double tap it.'))}"></div>
    <p class="hero-hint">${L('Double tap the piggy')}</p>
    <p class="hero-label">${L('Net worth')}</p>
    <p class="hero-big">${esc(fmt(bs.net))}</p>
    ${goal ? `<div class="hero-bar"><i style="width:${Math.round(f * 100)}%"></i></div>
      <div class="hero-row"><span>${L('<b>{pct}</b> of your goal', { pct: pct(f) })}</span><button class="hero-link" id="goalBtn">${L('Goal {amount}', { amount: esc(fmt(goal)) })} ✎</button></div>`
      : `<button class="hero-btn" id="goalBtn">${L('Set a goal for your piggy')}</button>`}
    <p class="hero-msg ${diff != null && diff < 0 ? 'down' : ''}">${esc(msg)}</p>
  </section>`;
}
function wirePiggyCard(view, bs, prevEnd) {
  const { f, mood } = piggyInfo(bs, prevEnd);
  mountPiggy($('#piggy'), f, mood);
  $('#goalBtn').onclick = openGoalForm;
}
function openGoalForm() {
  const g = goalOf();
  const s = sheet.show(`
    <h2>${L('Your piggy\'s goal')}</h2>
    <p class="muted small">${L('How much do you want your net worth to be? The piggy gets fatter as you get closer, and is at its fattest when you get there.')}</p>
    ${amountInput('gAmount', BASE, g)}
    <div class="row2 sticky-actions"><button id="gCancel">${L('Cancel')}</button><button class="primary" id="gSave">${L('Save')}</button></div>
    ${g ? `<button class="linkbtn danger" id="gRemove">${L('Remove the goal')}</button>` : ''}`);
  const a = $('#gAmount'); a.focus(); wireAmount(a, BASE);
  $('#gCancel').onclick = () => sheet.hide();
  if (g) $('#gRemove').onclick = () => { state.goal = null; save(); sheet.hide(); render(); };
  $('#gSave').onclick = () => {
    const v = readAmount(a, BASE);
    if (!(v > 0)) { toast(L('Enter the goal.'), true); a.focus(); return; }
    state.goal = v; save(); sheet.hide(); render(); toast(L('Goal: {amount}.', { amount: esc(fmt(v)) }));
  };
}

function historyTable(ms) {
  const cols = ms.slice(-24), now = todayISO();
  const sheets = cols.map(m => balanceSheet(m === now.slice(0, 7) ? now : monthEnd(m)));
  const keys = [], label = {}, side = {};
  sheets.forEach(s => s.rows.forEach(r => { if (!keys.includes(r.key)) { keys.push(r.key); label[r.key] = r.label; side[r.key] = r.side; } }));
  const num = v => v == null || Math.round(v) === 0 ? '<span class="muted">–</span>' : Math.round(v).toLocaleString('hu-HU');
  const row = (cls, lbl, vals) => `<tr class="${cls}"><th>${esc(lbl)}</th>${vals.map(v => `<td class="num${v != null && v < -0.5 ? ' negv' : ''}">${num(v)}</td>`).join('')}</tr>`;
  const valsOf = k => sheets.map(s => { const r = s.rows.find(x => x.key === k); return r ? r.v : null; });
  const body = [`<tr class="plhead"><th>${L('What you have')}</th><td colspan="${cols.length}"></td></tr>`,
    ...keys.filter(k => side[k] === 'a' && valsOf(k).some(v => v && Math.round(v))).map(k => row('pl-row', label[k], valsOf(k))),
    row('pl-sum', L('Total'), sheets.map(s => s.assets))];
  const lk = keys.filter(k => side[k] === 'l' && valsOf(k).some(v => v && Math.round(v)));
  if (lk.length) body.push(`<tr class="plhead"><th>${L('What you owe')}</th><td colspan="${cols.length}"></td></tr>`, ...lk.map(k => row('pl-row', label[k], valsOf(k))), row('pl-sum', L('Total'), sheets.map(s => s.debts)));
  body.push(row('pl-result', L('Net worth'), sheets.map(s => s.net)), row('pl-pct', L('Change'), sheets.map((s, i) => i ? s.net - sheets[i - 1].net : null)));
  return `<table class="pl"><thead><tr><th></th>${cols.map(m => `<th class="num">${esc(monthLabel(m, 'short'))}${m.slice(0, 4) !== now.slice(0, 4) ? ' ’' + m.slice(2, 4) : ''}${m === now.slice(0, 7) ? '*' : ''}</th>`).join('')}</tr></thead><tbody>${body.join('')}</tbody></table>`;
}

function netWorthChart(el, ms) {
  const now = todayISO(), data = ms.map(m => ({ m, v: balanceSheet(m === now.slice(0, 7) ? now : monthEnd(m)).net }));
  const W = el.clientWidth || 340, H = 150, mB = 24, mT = 18, n = data.length;
  const lo = Math.min(0, ...data.map(x => x.v)), hi = Math.max(0, ...data.map(x => x.v)) || 1;
  const y = v => mT + (H - mB - mT) * (hi - v) / (hi - lo || 1), gW = W / n, bW = Math.min(36, gW * 0.6);
  let svg = `<svg viewBox="0 0 ${W} ${H}" height="${H}" role="img" aria-label="${esc(L('Net worth at the end of each month'))}">`;
  svg += `<line x1="0" x2="${W}" y1="${y(0)}" y2="${y(0)}" stroke="var(--axis)"/>`;
  data.forEach((x, i) => {
    const cx = gW * i + gW / 2, top = Math.min(y(x.v), y(0)), h = Math.max(1, Math.abs(y(x.v) - y(0))), last = i === n - 1;
    svg += `<path d="${vbar(cx - bW / 2, top, bW, h)}" fill="${x.v < 0 ? 'var(--bad)' : 'var(--series-1)'}" opacity="${last ? 1 : 0.55}"><title>${esc(monthLabel(x.m))}: ${esc(fmt(x.v))}</title></path>`;
    svg += `<text x="${cx}" y="${top - 4}" text-anchor="middle" class="tick">${esc(fmtCompact(x.v))}</text>`;
    svg += `<text x="${cx}" y="${H - 6}" text-anchor="middle" class="${last ? '' : 'muted'}" ${last ? 'font-weight="700"' : ''}>${esc(monthLabel(x.m, 'short'))}</text>`;
  });
  el.innerHTML = svg + '</svg>';
}

/* ---------- Forms ---------- */
const amountInput = (id, cur, v) => `<label class="amountbox"><span>${cur === 'HUF' ? L('Amount') : L('Value')}</span><input id="${id}" type="text" inputmode="${cur === BASE ? 'numeric' : 'decimal'}" autocomplete="off" placeholder="0" value="${v == null ? '' : esc(cur === BASE ? Math.round(v).toLocaleString('hu-HU') : String(v).replace('.', ','))}"><span>${cur === BASE ? 'Ft' : esc(cur)}</span></label>`;
const readAmount = (el, cur) => cur === BASE ? Number(el.value.replace(/[^\d-]/g, '')) : Number(el.value.replace(/[\s ]/g, '').replace(',', '.'));
function wireAmount(el, cur) { if (cur === BASE) { el.oninput = () => { el.value = el.value.replace(/[^\d]/g, '').replace(/\B(?=(\d{3})+(?!\d))/g, ' '); }; el.oninput(); } }

// Savings total or wallet count on a day.
function openSnapForm(kind, r) {
  const sav = kind === 'savings', list = sav ? state.savings : state.wallet;
  const hist = list.filter(s => !sav || s.cur === BASE).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 8);
  const s = sheet.show(`
    <h2>${sav ? L('Savings vaults') : L('Count your wallet')}</h2>
    <p class="muted small">${sav ? L('The total in all your Revolut savings vaults on the day below. Importing a Revolut PDF statement fills this in for you.') : L('How much cash do you have right now? From then on the app adds your withdrawals and takes off the cash you spend, so recount now and then.')}</p>
    ${amountInput('sAmount', BASE, r && r.v != null && !r.est ? r.v : null)}
    <label class="small">${L('Date')}<input type="date" id="sDate" class="field" value="${esc(todayISO())}"></label>
    ${hist.length ? `<details style="margin-top:.75rem"><summary class="small">${sav ? L('Earlier balances') : L('Earlier counts')}</summary><ul class="list">${hist.map(h => `<li class="small"><span>${esc(dayLabel(h.date))}${h.src === 'pdf' ? ' · ' + L('statement') : ''}</span><span>${esc(fmt(h.amount))} <button class="btnlink danger" data-delsnap="${esc(h.date)}">${L('remove')}</button></span></li>`).join('')}</ul></details>` : ''}
    <div class="row2 sticky-actions"><button id="sCancel">${L('Cancel')}</button><button class="primary" id="sSave">${L('Save')}</button></div>`);
  const a = $('#sAmount'); a.focus(); wireAmount(a, BASE);
  $('#sCancel').onclick = () => sheet.hide();
  s.querySelectorAll('[data-delsnap]').forEach(b => b.onclick = () => {
    const d = b.dataset.delsnap;
    if (sav) state.savings = state.savings.filter(x => !(x.date === d && x.cur === BASE)); else state.wallet = state.wallet.filter(x => x.date !== d);
    save(); sheet.hide(); render();
  });
  $('#sSave').onclick = () => {
    const v = readAmount(a, BASE), date = $('#sDate').value;
    if (!(v >= 0) || a.value.trim() === '') { toast(L('Enter the amount.'), true); a.focus(); return; }
    if (!date) { toast(L('Pick a date.'), true); return; }
    if (sav) { state.savings = state.savings.filter(x => !(x.date === date && x.cur === BASE)); state.savings.push({ date, cur: BASE, amount: v, src: 'manual' }); }
    else { state.wallet = state.wallet.filter(x => x.date !== date); state.wallet.push({ date, amount: v }); }
    save(); sheet.hide(); render();
    toast(sav ? L('Savings: {amount} on {day}.', { amount: esc(fmt(v)), day: esc(dayText(date)) }) : L('Wallet: {amount}. Cash you spend from now on comes off it.', { amount: esc(fmt(v)) }));
  };
}

// Correct an account balance by hand: the forint balance on a day. Kept apart from the statements' figures, so it
// can be removed again; a newer statement takes over from it.
function openBankForm(acct, r) {
  const name = acct === 'kh' ? L('K&H account') : L('Revolut account'), mine = s => (s.acct || 'revolut') === acct;
  const hand = state.bankSnaps.filter(s => mine(s) && s.src === 'manual').sort((a, b) => b.date.localeCompare(a.date));
  const now = bankAt(todayISO(), acct), others = Object.keys(Object.fromEntries(state.txs.filter(t => isBankTx(t) && acctOf(t) === acct && t.currency !== BASE).map(t => [t.currency, 1])));
  const sh = sheet.show(`
    <h2>${esc(name)}</h2>
    <p class="muted small">${now && now.v != null ? L('The app has <b>{amount}</b>', { amount: esc(fmt(now.v)) }) + (now.asOf ? ` (${now.byHand ? L('set by you') : now.live ? L('from the bank') : L('from your statement')}, ${esc(dayText(now.asOf))})` : '') + '. ' : ''}${L('If that\'s not right, enter the balance your banking app shows. It counts from that day; transactions you import after it still move it, and a newer statement takes over.')}</p>
    ${acct === 'kh' ? `<p class="small">${L('Use the <b>available</b> balance (“Elérhető egyenleg”) from the K&H app: card payments K&H hasn\'t booked yet are already taken off there, and the app won\'t take them off again when they arrive.')}</p>` : ''}
    ${amountInput('bAmount', BASE, null)}
    <label class="small">${L('On')}<input type="date" id="bDate" class="field" value="${esc(todayISO())}" max="${esc(todayISO())}"></label>
    ${others.length ? `<p class="hint">${L('This is the forint balance. Money in {list} on this account is added separately.', { list: esc(others.join(', ')) })}</p>` : ''}
    ${hand.length ? `<details style="margin-top:.75rem" open><summary class="small">${L('Your corrections')}</summary><ul class="list">${hand.map(h => `<li class="small"><span>${esc(dayLabel(h.date))}</span><span>${esc(fmt(h.amount))} <button class="rmx" data-delbank="${esc(h.date)}" aria-label="${esc(L('Remove the correction of {day}', { day: dayLabel(h.date) }))}">✕</button></span></li>`).join('')}</ul></details>` : ''}
    <div class="row2 sticky-actions"><button id="bCancel">${L('Cancel')}</button><button class="primary" id="bSave">${L('Save')}</button></div>`);
  const a = $('#bAmount'); a.focus(); wireAmount(a, BASE);
  $('#bCancel').onclick = () => sheet.hide();
  sh.querySelectorAll('[data-delbank]').forEach(b => b.onclick = () => {
    state.bankSnaps = state.bankSnaps.filter(s => !(mine(s) && s.src === 'manual' && s.date === b.dataset.delbank));
    save(); sheet.hide(); render(); toast(L('Correction removed.'));
  });
  $('#bSave').onclick = () => {
    const v = readAmount(a, BASE), date = $('#bDate').value;
    if (a.value.trim() === '' || !isFinite(v)) { toast(L('Enter the balance.'), true); a.focus(); return; }
    if (!date || date > todayISO()) { toast(L('Pick a day up to today.'), true); return; }
    state.bankSnaps = state.bankSnaps.filter(s => !(mine(s) && s.src === 'manual' && s.date === date && s.cur === BASE));
    state.bankSnaps.push({ ...(acct === 'kh' ? { acct: 'kh' } : {}), date, cur: BASE, amount: v, src: 'manual' });
    save(); sheet.hide(); render();
    toast(L('{name}: {amount} on {day}.', { name: esc(name), amount: esc(fmt(v)), day: esc(dayText(date)) }));
  };
}

// Add or update an investment, something you own (car, deposit…) or something you owe (credit card, student loan…).
function openItemForm(it, type) {
  const editing = !!it;
  let cur = editing ? it.cur : BASE, typ = editing ? it.type : (type || 'invest');
  const last = editing ? [...it.snaps].sort((a, b) => a.date.localeCompare(b.date)).pop() : null;
  const s = sheet.show(`
    <h2>${editing ? esc(it.name) : L('Add to your balance sheet')}</h2>
    ${editing ? '' : `<div class="seg" id="iType">${Object.keys(ITEM_TYPES).map(k => `<button type="button" data-type="${k}" class="${k === typ ? 'on' : ''}">${esc(L(ITEM_TYPE_BTN[k]))}</button>`).join('')}</div>
    <input type="text" id="iName" class="field" placeholder="${esc(L('Name, e.g. Lightyear'))}" autocomplete="off" style="margin-top:.6rem">`}
    <p class="muted small" id="iHelp"></p>
    <div id="iAmtBox">${amountInput('iAmount', cur, null)}</div>
    <div class="row2 small">
      <label>${editing ? L('Value on') : L('As of')}<input type="date" id="iDate" class="field" value="${esc(todayISO())}"></label>
      <label>${L('Currency')}<select id="iCur" class="field">${['HUF', 'EUR', 'USD', 'GBP'].map(c => `<option ${c === cur ? 'selected' : ''}>${c}</option>`).join('')}</select></label>
    </div>
    ${editing ? `<details style="margin-top:.75rem"><summary class="small">${L('Earlier values')}</summary><ul class="list">${[...it.snaps].sort((a, b) => b.date.localeCompare(a.date)).map(h => `<li class="small"><span>${esc(dayLabel(h.date))}${h.src === 'pdf' ? ' · ' + L('statement') : h.src === 'live' ? ' · ' + L('live prices') : ''}</span><span>${esc(fmt(h.amount, it.cur))} <button class="btnlink danger" data-delsnap="${esc(h.date)}">${L('remove')}</button></span></li>`).join('')}</ul></details>
      <button class="linkbtn danger" id="iDelete">${L('Remove {name}', { name: esc(it.name) })}</button>` : ''}
    <div class="row2 sticky-actions"><button id="iCancel">${L('Cancel')}</button><button class="primary" id="iSave">${editing ? L('Save new value') : L('Add')}</button></div>`);
  const help = () => {
    $('#iHelp').textContent = typ === 'invest' ? (editing ? (last ? L('Last value {amount} on {day}.', { amount: fmt(last.amount, it.cur), day: dayLabel(last.date) }) : L('Last value not set.')) + ' ' + L('Money you put in after that is added until you enter a new value (or import a statement).') : L('Its current value. Money you put in later (category Investments) is added until you update it. Lightyear and Revolut Invest PDFs add themselves when you import them.'))
      : typ === 'asset' ? L('Something you own with a money value, e.g. a deposit or a car. Update it when it changes.') : L('Something you owe, e.g. a credit card balance or student loan. Update it when it changes.');
  };
  help();
  const amt = () => $('#iAmount');
  wireAmount(amt(), cur);
  if (!editing) {
    s.querySelectorAll('[data-type]').forEach(b => b.onclick = () => { typ = b.dataset.type; s.querySelectorAll('[data-type]').forEach(x => x.classList.toggle('on', x === b)); help(); });
    $('#iName').focus();
  } else amt().focus();
  $('#iCur').onchange = () => { const keep = amt().value; cur = $('#iCur').value; $('#iAmtBox').innerHTML = amountInput('iAmount', cur, null); amt().value = keep; wireAmount(amt(), cur); };
  $('#iCancel').onclick = () => sheet.hide();
  if (editing) {
    $('#iDelete').onclick = () => { if (!confirm(L('Remove {name} and its values?', { name: it.name }))) return; state.items = state.items.filter(x => x !== it); save(); sheet.hide(); render(); };
    s.querySelectorAll('[data-delsnap]').forEach(b => b.onclick = () => { it.snaps = it.snaps.filter(x => x.date !== b.dataset.delsnap); save(); sheet.hide(); render(); });
  }
  $('#iSave').onclick = () => {
    const name = editing ? it.name : $('#iName').value.trim(), v = readAmount(amt(), cur), date = $('#iDate').value;
    if (!name) { toast(L('Give it a name.'), true); $('#iName').focus(); return; }
    if (!(v >= 0) || amt().value.trim() === '') { toast(L('Enter the value.'), true); amt().focus(); return; }
    if (!date) { toast(L('Pick a date.'), true); return; }
    const x = editing ? it : { id: newItemId(), name, type: typ, cur, snaps: [] };
    if (editing && cur !== it.cur) { it.cur = cur; it.snaps = []; }
    x.snaps = x.snaps.filter(q => q.date !== date); x.snaps.push({ date, amount: v });
    if (!editing) state.items.push(x);
    save(); sheet.hide(); render(); ensureRates();
    toast(L('{name}: {amount} on {day}.', { name: esc(name), amount: esc(fmt(v, cur)), day: esc(dayText(date)) }));
  };
}

/* ---------- From PDF statements ---------- */
// Applies what a bank statement says besides its transactions. Returns a short summary for the import message.
function applyBankPdf(res) {
  const out = [];
  for (const b of res.balances) {
    const date = b.kind === 'open' ? shiftDay(b.date, -1) : b.date; // opening = end of the day before
    if (!date) continue;
    const list = b.acct === 'savings' ? state.savings : (state.bankSnaps || (state.bankSnaps = []));
    const i = list.findIndex(s => s.date === date && s.cur === b.cur);
    if (i >= 0) list.splice(i, 1);
    list.push({ date, cur: b.cur, amount: b.amount, src: 'pdf' });
    if (b.acct === 'savings' && b.kind === 'close' && b.cur === BASE) out.push(L('savings {amount}', { amount: fmt(b.amount) }));
  }
  // Interest: one entry per vault and month, adding up the days.
  let interest = 0;
  for (const x of res.interest) {
    const id = `int|${x.cur}|${x.vault}|${x.date.slice(0, 7)}`;
    let t = state.txs.find(q => q.id === id);
    if (!t) { t = { id, desc: L('Interest: {vault}', { vault: x.vault }), currency: x.cur, type: 'INTEREST', acct: 'savings', src: 'pdf', days: {}, amount: 0, date: x.date }; state.txs.push(t); }
    if (t.days[x.date] == null) interest += x.amount;
    t.days[x.date] = x.amount;
    t.amount = round2(Object.values(t.days).reduce((a, v) => a + v, 0));
    t.date = Object.keys(t.days).sort().pop();
  }
  if (interest) out.push(L('{amount} interest', { amount: fmt(interest) }));
  // Transfers to and from the vaults are savings, not spending or income.
  for (const v of new Set(res.interest.map(x => x.vault))) {
    const kw = v.toLowerCase();
    if (!state.rules.some(r => r.kw === kw)) state.rules.unshift({ kw, cat: R(SAVINGS) });
  }
  if (res.owner && !state.owner) state.owner = res.owner;
  return out;
}
function applyKhPdf(res) {
  for (const b of res.balances) {
    const date = b.kind === 'open' ? shiftDay(b.date, -1) : b.date;
    if (!date) continue;
    state.bankSnaps = state.bankSnaps.filter(s => !(s.acct === 'kh' && s.date === date && s.cur === b.cur));
    state.bankSnaps.push({ acct: 'kh', date, cur: b.cur, amount: b.amount, src: 'pdf' });
  }
  if (res.from && res.to && !state.khPeriods.some(p => p.from === res.from && p.to === res.to)) state.khPeriods.push({ from: res.from, to: res.to });
  if (res.owner && !state.owner) state.owner = res.owner;
  const close = res.balances.find(b => b.kind === 'close');
  return [close ? L('K&H {amount} on {day}', { amount: fmt(close.amount, close.cur), day: dayText(close.date) }) : L('K&H statement read'), ...(res.checked ? [] : [L('check the K&H transactions: they don\'t add up to the closing balance')])];
}
function applyInvestPdf(res) {
  const out = [];
  for (const v of res.values) {
    let it = state.items.find(i => i.type === 'invest' && i.name === v.name && i.cur === v.cur);
    if (!it) { it = { id: newItemId(), name: v.name, type: 'invest', cur: v.cur, snaps: [] }; state.items.push(it); }
    it.snaps = it.snaps.filter(s => s.date !== v.date);
    it.snaps.push({ date: v.date, amount: v.amount, src: 'pdf' });
    // Each holding, for live prices (prices.js). An older statement doesn't replace newer holdings.
    if (v.holdings && v.holdings.length && (!it.holdings || it.holdings.date <= v.date)) it.holdings = { date: v.date, list: v.holdings, cash: v.cash || 0 };
    out.push(L('{name} {amount} on {day}', { name: v.name, amount: fmt(v.amount, v.cur), day: dayText(v.date) }));
  }
  return out;
}
