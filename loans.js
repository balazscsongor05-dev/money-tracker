'use strict';
/* Money Tracker – money lent and borrowed.
   A loan is neither spending nor income: lending moves money to "Owed to me", a repayment moves it back.
   Loans live in state.loans:
     { id, dir: 'lent' | 'borrowed', person, amount, date, due, note, via: 'cash' | 'bank', txId,
       payments: [{ id, date, amount, via, txId }], forgiven: null | { date, amount }, dismissed: [txId] }
   Every transaction that belongs to a loan carries t.loan (the loan id) and, for a repayment, t.loanPay.
   Cash loans and cash repayments are stored as own (manual) cash transactions, so the cash wallet stays right. */

const LOAN_CAT = 'Loan';
const loanById = id => state.loans.find(l => l.id === id);
const loanPaid = l => l.payments.reduce((a, p) => a + p.amount, 0);
const loanLeft = l => Math.max(0, l.amount - loanPaid(l) - (l.forgiven ? l.forgiven.amount : 0));
const loanOpen = l => loanLeft(l) > 0;
const isLent = l => l.dir === 'lent';
function daysUntil(date) {
  const [y, m, d] = date.split('-').map(Number), [ty, tm, td] = todayISO().split('-').map(Number);
  return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(ty, tm - 1, td)) / 864e5);
}
function dueLabel(l) {
  if (!loanOpen(l)) return l.forgiven ? L('forgiven') : L('paid back');
  if (!l.due) return L('no deadline');
  const n = daysUntil(l.due);
  if (n < 0) return Ln(-n, 'overdue by {n} day', 'overdue by {n} days');
  if (n === 0) return L('due today');
  if (n === 1) return L('due tomorrow');
  return n <= 30 ? L('due in {n} days', { n }) : L('due {day}', { day: dayLabel(l.due) });
}
const isOverdue = l => loanOpen(l) && l.due && daysUntil(l.due) < 0;
const loanTitle = l => L(isLent(l) ? '{name} owes you' : 'You owe {name}', { name: l.person });
const people = () => [...new Set(state.loans.map(l => l.person))].sort((a, b) => a.localeCompare(b));
const loanAcct = l => l.acct || 'revolut';
const acctName = a => a === 'kh' ? 'K&H' : 'Revolut';
const newLoanId = () => 'loan|' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

// The name in a bank transfer ("To KOVÁCS ANNA", "From Anna Kovacs"): every part of the person's name must appear.
function nameIn(desc, person) {
  const d = ' ' + norm(desc).replace(/[^a-z0-9]+/g, ' ') + ' ';
  const parts = norm(person).split(/[^a-z0-9]+/).filter(p => p.length >= 2);
  return parts.length > 0 && parts.every(p => d.includes(' ' + p + ' '));
}

/* ---------- Suggestions after an import: "is this Anna paying back?" ---------- */
function loanSuggestions() {
  const out = [], free = t => !t.manual && !t.loan && !t.excluded;
  for (const l of state.loans) {
    const dismissed = new Set(l.dismissed || []);
    // A loan recorded as "by bank transfer" before the statement was imported: find that transfer.
    if (l.via === 'bank' && !l.txId) {
      const want = isLent(l) ? -l.amount : l.amount;
      const t = state.txs.find(t => free(t) && acctOf(t) === loanAcct(l) && !dismissed.has(t.id) && hufOf(t) === want && Math.abs(daysUntil(t.date) - daysUntil(l.date)) <= 7);
      if (t) out.push({ kind: 'source', l, t });
    }
    if (!loanOpen(l)) continue;
    // Repayments: money coming in from someone who owes you (or going out to someone you owe), with their name.
    for (const t of state.txs) {
      const v = hufOf(t);
      if (!free(t) || dismissed.has(t.id) || v == null || t.date < l.date) continue;
      if ((isLent(l) ? v > 0 : v < 0) && Math.abs(v) <= loanLeft(l) && nameIn(t.desc, l.person)) out.push({ kind: 'payment', l, t });
    }
  }
  return out;
}
function suggestionHtml(s, i) {
  const v = hufOf(s.t), amt = `${v > 0 ? '+' : ''}${fmt(v)}`;
  const v2 = { desc: s.t.desc, amount: amt, day: dayLabel(s.t.date), name: s.l.person };
  const q = s.kind === 'source'
    ? L(isLent(s.l) ? 'Is "{desc}" ({amount}, {day}) the money you lent {name}?' : 'Is "{desc}" ({amount}, {day}) the money {name} lent you?', v2)
    : L(isLent(s.l) ? 'Is "{desc}" ({amount}, {day}) {name} paying you back?' : 'Is "{desc}" ({amount}, {day}) you paying {name} back?', v2);
  return `<li class="suggest-row"><div>${esc(q)}</div><div class="row2"><button data-sno="${i}">${L('No')}</button><button class="primary" data-syes="${i}">${L('Yes')}</button></div></li>`;
}
function wireSuggestions(root, list, after) {
  root.querySelectorAll('[data-syes]').forEach(b => b.onclick = () => {
    const s = list[+b.dataset.syes];
    if (s.kind === 'source') { s.l.txId = s.t.id; s.t.loan = s.l.id; }
    else addPayment(s.l, { date: s.t.date, amount: Math.abs(hufOf(s.t)), via: 'bank', tx: s.t });
    save(); after(); toast(s.kind === 'source' ? L('Linked.') : L('Repayment recorded.') + ' ' + (loanOpen(s.l) ? L('Still open: {amount}.', { amount: esc(fmt(loanLeft(s.l))) }) : L('All paid back. 🎉')));
  });
  root.querySelectorAll('[data-sno]').forEach(b => b.onclick = () => {
    const s = list[+b.dataset.sno]; (s.l.dismissed = s.l.dismissed || []).push(s.t.id); save(); after();
  });
}

/* ---------- Changing loans ---------- */
function cashTx(l, amount, date, desc, extra) {
  const t = { id: newManualId(), type: 'MANUAL', manual: true, pay: 'cash', currency: BASE, date, amount, desc, loan: l.id, ...extra };
  state.txs.push(t); state.txs.sort((a, b) => a.date.localeCompare(b.date));
  return t;
}
function addPayment(l, { date, amount, via, tx }) {
  const p = { id: newManualId(), date, amount, via };
  if (via === 'cash') tx = cashTx(l, isLent(l) ? amount : -amount, date, L(isLent(l) ? '{name} paid back' : 'Paid back {name}', { name: l.person }), { loanPay: p.id });
  if (tx) { p.txId = tx.id; tx.loan = l.id; tx.loanPay = p.id; }
  l.payments.push(p); l.payments.sort((a, b) => a.date.localeCompare(b.date));
  return p;
}
// Own cash transactions of a loan are removed with it; bank transactions just lose the link.
function unlinkTx(id) {
  const t = state.txs.find(x => x.id === id); if (!t) return;
  if (t.manual) state.txs = state.txs.filter(x => x !== t); else { delete t.loan; delete t.loanPay; }
}
function deletePayment(l, p) { if (p.txId) unlinkTx(p.txId); l.payments = l.payments.filter(x => x !== p); }
function deleteLoan(l) {
  l.payments.forEach(p => p.txId && unlinkTx(p.txId));
  if (l.txId) unlinkTx(l.txId);
  state.loans = state.loans.filter(x => x !== l);
}

/* ---------- Forms ---------- */
// Quick deadlines, counted from the loan's date.
function dueChips() {
  return `<div class="chips small-chips">${[['1 week', 7], ['2 weeks', 14], ['1 month', 30], ['3 months', 91]].map(([t, n]) => `<button type="button" class="chipbtn" data-due="${n}">${L(t)}</button>`).join('')}<button type="button" class="chipbtn" data-due="">${L('No deadline')}</button></div>`;
}
function wireDueChips(root) {
  root.querySelectorAll('[data-due]').forEach(b => b.onclick = () => {
    const from = root.querySelector('#lDate').value || todayISO();
    root.querySelector('#lDue').value = b.dataset.due ? shiftDay(from, +b.dataset.due) : '';
  });
}

// New loan (from the ＋ buttons), or a bank transfer turned into a loan / repayment (tx given).
function openLoanForm({ dir, tx, loan } = {}) {
  const editing = !!loan, fromTx = !!tx;
  if (fromTx) dir = hufOf(tx) < 0 ? 'lent' : 'borrowed';
  if (editing) dir = loan.dir;
  const fixedAmount = fromTx || (editing && loan.via === 'bank' && loan.txId);
  const amountVal = fromTx ? Math.abs(hufOf(tx)) : editing ? loan.amount : '';
  // A transfer can also be a repayment of an open loan going the other way.
  const repayOf = fromTx ? state.loans.filter(l => loanOpen(l) && (hufOf(tx) > 0 ? isLent(l) : !isLent(l)) && Math.abs(hufOf(tx)) <= loanLeft(l))
    .sort((a, b) => (nameIn(tx.desc, b.person) ? 1 : 0) - (nameIn(tx.desc, a.person) ? 1 : 0)) : [];
  const guess = fromTx ? (tx.desc.replace(/^(to|from|transfer (to|from)|payment from|money (added|sent) (from|to))\s+/i, '').trim()) : '';
  const s = sheet.show(`
    <h2>${editing ? L('Edit loan') : fromTx ? L('Loan or repayment') : dir === 'lent' ? L('I lent money') : L('I borrowed money')}</h2>
    ${fromTx ? `<p class="muted small">${esc(tx.desc)} · ${esc(fmt(hufOf(tx)))} · ${esc(dayLabel(tx.date))}</p>` : ''}
    ${repayOf.length ? `<p class="small"><b>${L('A repayment?')}</b></p><div class="stack">${repayOf.map((l, i) => `<button data-repay="${i}">${L(isLent(l) ? '{name} paying me back' : 'Me paying {name} back', { name: esc(l.person) })} <span class="muted">${L('({amount} open)', { amount: esc(fmt(loanLeft(l))) })}</span></button>`).join('')}</div><p class="small" style="margin-top:1rem"><b>${L('Or a new loan:')}</b></p>` : ''}
    ${fromTx || editing ? '' : `<div class="seg"><button type="button" data-dir="lent" class="${dir === 'lent' ? 'on' : ''}">${L('I lent')}</button><button type="button" data-dir="borrowed" class="${dir === 'borrowed' ? 'on' : ''}">${L('I borrowed')}</button></div>`}
    <label class="small" id="lPersonLbl">${dir === 'lent' ? L('Who did you lend to?') : L('Who lent you money?')}<input type="text" id="lPerson" class="field" list="lPeople" autocomplete="off" value="${esc(editing ? loan.person : guess)}" placeholder="${esc(L('Name'))}"></label>
    <datalist id="lPeople">${people().map(p => `<option value="${esc(p)}">`).join('')}</datalist>
    <label class="amountbox" style="margin-top:.6rem"><span>${L('Amount')}</span><input id="lAmount" type="text" inputmode="numeric" autocomplete="off" placeholder="0" value="${amountVal}" ${fixedAmount ? 'disabled' : ''}><span>Ft</span></label>
    <div class="row2 small">
      <label>${L('Date')}<input type="date" id="lDate" class="field" value="${esc(fromTx ? tx.date : editing ? loan.date : todayISO())}" ${fromTx || fixedAmount ? 'disabled' : ''}></label>
      <label>${L('How')}<select id="lVia" class="field" ${fromTx || editing ? 'disabled' : ''}><option value="cash" ${!fromTx && (!editing || loan.via === 'cash') ? 'selected' : ''}>💵 ${L('Cash')}</option><option value="bank" ${fromTx || (editing && loan.via === 'bank') ? 'selected' : ''}>🏦 ${L('Bank transfer')}</option></select></label>
    </div>
    ${!fromTx && !editing ? `<label class="small" id="lAcctBox" style="display:none;margin-top:.6rem">${dir === 'lent' ? L('From which account?') : L('Into which account?')}<select id="lAcct" class="field"><option value="revolut">Revolut</option><option value="kh">K&amp;H</option></select></label>` : ''}
    <p class="hint" id="lViaHint"></p>
    <label class="small" style="display:block;margin-top:.6rem">${L('Pay-back deadline')}<input type="date" id="lDue" class="field" value="${esc(editing ? loan.due || '' : '')}"></label>
    ${dueChips()}
    <input type="text" id="lNote" class="field" placeholder="${esc(L('Note (optional)'))}" value="${esc(editing ? loan.note || '' : '')}" autocomplete="off">
    <div class="row2 sticky-actions"><button id="lCancel">${L('Cancel')}</button><button class="primary" id="lSave">${L('Save')}</button></div>`);
  const amount = $('#lAmount');
  amount.oninput = () => { amount.value = amount.value.replace(/[^\d]/g, '').replace(/\B(?=(\d{3})+(?!\d))/g, ' '); };
  amount.oninput();
  const viaHint = () => {
    $('#lViaHint').textContent = fromTx || editing ? '' : $('#lVia').value === 'bank'
      ? L(dir === 'lent' ? 'Comes off your bank balance in Wealth right away. When you import the statement, the app asks you to confirm the transfer.' : 'Goes onto your bank balance in Wealth right away. When you import the statement, the app asks you to confirm the transfer.')
      : (dir === 'lent' ? L('Comes out of your cash, not counted as spending.') : L('Goes into your cash, not counted as income.'));
  };
  const acctBox = $('#lAcctBox');
  const viaChanged = () => { viaHint(); if (acctBox) acctBox.style.display = $('#lVia').value === 'bank' ? 'block' : 'none'; };
  viaChanged(); $('#lVia').onchange = viaChanged;
  s.querySelectorAll('[data-dir]').forEach(b => b.onclick = () => {
    dir = b.dataset.dir; s.querySelectorAll('[data-dir]').forEach(x => x.classList.toggle('on', x === b));
    $('#lPersonLbl').firstChild.textContent = dir === 'lent' ? L('Who did you lend to?') : L('Who lent you money?'); viaHint();
    if (acctBox) acctBox.firstChild.textContent = dir === 'lent' ? L('From which account?') : L('Into which account?');
  });
  s.querySelectorAll('[data-repay]').forEach(b => b.onclick = () => {
    const l = repayOf[+b.dataset.repay];
    addPayment(l, { date: tx.date, amount: Math.abs(hufOf(tx)), via: 'bank', tx });
    save(); sheet.hide(); render(); toast(L('Repayment recorded.') + ' ' + (loanOpen(l) ? L('Still open: {amount}.', { amount: esc(fmt(loanLeft(l))) }) : L('All paid back. 🎉')));
  });
  wireDueChips(s);
  if (!fromTx && !editing) $('#lPerson').focus();
  $('#lCancel').onclick = () => sheet.hide();
  $('#lSave').onclick = () => {
    const person = $('#lPerson').value.trim(), amt = Number(amount.value.replace(/\D/g, '')), date = $('#lDate').value, due = $('#lDue').value || null;
    if (!person) { toast(L('Enter a name.'), true); return; }
    if (!(amt > 0)) { toast(L('Enter the amount.'), true); return; }
    if (due && due < date) { toast(L('The deadline is before the loan date.'), true); return; }
    if (editing) {
      if (!fixedAmount && amt < loanPaid(loan)) { toast(L('{amount} is already paid back; the amount can\'t be less.', { amount: esc(fmt(loanPaid(loan))) }), true); return; }
      Object.assign(loan, { person, due, note: $('#lNote').value.trim() });
      if (!fixedAmount) {
        loan.amount = amt; loan.date = date;
        const t = loan.txId && state.txs.find(x => x.id === loan.txId);
        if (t && t.manual) { t.amount = isLent(loan) ? -amt : amt; t.date = date; t.desc = L(isLent(loan) ? 'Lent to {name}' : 'Borrowed from {name}', { name: person }); }
      }
    } else {
      var l = { id: newLoanId(), dir, person, amount: amt, date, due, note: $('#lNote').value.trim(), via: fromTx ? 'bank' : $('#lVia').value, txId: null, payments: [], forgiven: null, dismissed: [] };
      if (fromTx) { l.txId = tx.id; tx.loan = l.id; if (acctOf(tx) !== 'revolut') l.acct = acctOf(tx); }
      else if (l.via === 'bank' && acctBox && $('#lAcct').value !== 'revolut') l.acct = $('#lAcct').value;
      else if (l.via === 'cash') l.txId = cashTx(l, dir === 'lent' ? -amt : amt, date, L(dir === 'lent' ? 'Lent to {name}' : 'Borrowed from {name}', { name: person })).id;
      state.loans.push(l);
    }
    save(); sheet.hide(); render();
    toast(editing ? L('Saved.') : L(dir === 'lent' ? '{name} owes you {amount}' : 'You owe {name} {amount}', { name: esc(person), amount: esc(fmt(amt)) }) + (due ? `, ${esc(dueLabel(l))}` : '') + '.');
  };
}

function openRepaymentForm(l) {
  const lent = isLent(l);
  // Bank transfers in the right direction that aren't linked to anything yet, names matching first.
  const cands = state.txs.filter(t => !t.manual && !t.loan && t.date >= l.date && (lent ? hufOf(t) > 0 : hufOf(t) < 0) && Math.abs(hufOf(t)) <= loanLeft(l))
    .sort((a, b) => (nameIn(b.desc, l.person) - nameIn(a.desc, l.person)) || b.date.localeCompare(a.date)).slice(0, 30);
  const s = sheet.show(`
    <h2>${L(lent ? '{name} paid back' : 'I paid {name} back', { name: esc(l.person) })}</h2>
    <p class="muted small">${L('Still open: {amount}', { amount: esc(fmt(loanLeft(l))) })}</p>
    <label class="amountbox"><span>${L('Amount')}</span><input id="pAmount" type="text" inputmode="numeric" autocomplete="off" value="${loanLeft(l)}"><span>Ft</span></label>
    <div class="row2 small">
      <label>${L('Date')}<input type="date" id="pDate" class="field" value="${todayISO()}"></label>
      <label>${L('How')}<select id="pVia" class="field"><option value="cash">💵 ${L('Cash')}</option>${cands.map((t, i) => `<option value="${i}">${esc(dayLabel(t.date))} · ${esc(fmt(Math.abs(hufOf(t))))} · ${esc(t.desc.slice(0, 28))}</option>`).join('')}</select></label>
    </div>
    <p class="hint">${cands.length ? L('Pick the bank transfer if it was paid that way.') : L('Paid by bank transfer? Import the statement: the app will spot the transfer by the name and ask you.')}</p>
    <div class="row2 sticky-actions"><button id="pCancel">${L('Cancel')}</button><button class="primary" id="pSave">${L('Save')}</button></div>`);
  const amount = $('#pAmount');
  amount.oninput = () => { amount.value = amount.value.replace(/[^\d]/g, '').replace(/\B(?=(\d{3})+(?!\d))/g, ' '); };
  amount.oninput();
  $('#pVia').onchange = () => {
    const t = cands[+$('#pVia').value];
    $('#pAmount').disabled = $('#pDate').disabled = !!t;
    if (t) { amount.value = Math.abs(hufOf(t)); amount.oninput(); $('#pDate').value = t.date; }
  };
  $('#pCancel').onclick = () => openLoanDetail(l);
  $('#pSave').onclick = () => {
    const t = $('#pVia').value === 'cash' ? null : cands[+$('#pVia').value];
    const amt = Number(amount.value.replace(/\D/g, '')), date = $('#pDate').value;
    if (!(amt > 0)) { toast(L('Enter the amount.'), true); return; }
    if (amt > loanLeft(l)) { toast(L('Only {amount} is still open.', { amount: esc(fmt(loanLeft(l))) }), true); return; }
    addPayment(l, { date, amount: amt, via: t ? 'bank' : 'cash', tx: t || null });
    save(); render(); openLoanDetail(l);
    toast(loanOpen(l) ? L('Recorded. Still open: {amount}.', { amount: esc(fmt(loanLeft(l))) }) : L('All paid back. 🎉'));
  };
}

function openLoanDetail(l) {
  const lent = isLent(l), left = loanLeft(l);
  const s = sheet.show(`
    <h2>${esc(loanTitle(l))} ${esc(fmt(left))}</h2>
    <p class="small ${isOverdue(l) ? 'overdue' : 'muted'}">${esc(dueLabel(l))}${l.due && loanOpen(l) ? ` (${esc(dayLabel(l.due))})` : ''}</p>
    ${l.note ? `<p class="small">${esc(l.note)}</p>` : ''}
    <ul class="list history">
      <li><div><div class="desc">${lent ? L('Lent') : L('Borrowed')}</div><div class="meta">${esc(dayLabel(l.date))} · ${l.via === 'cash' ? '💵 ' + L('cash') : L(l.txId ? '{bank} transfer' : '{bank} transfer, not imported yet', { bank: acctName(loanAcct(l)) })}</div></div><span class="amt">${esc(fmt(l.amount))}</span></li>
      ${l.payments.map((p, i) => `<li><div><div class="desc">${L('Paid back')}</div><div class="meta">${esc(dayLabel(p.date))} · ${p.via === 'cash' ? '💵 ' + L('cash') : L('bank transfer')} <button class="linkbtn danger" data-delpay="${i}">${L('remove')}</button></div></div><span class="amt pos">−${esc(fmt(p.amount))}</span></li>`).join('')}
      ${l.forgiven ? `<li><div><div class="desc">${L('Forgiven')}</div><div class="meta">${esc(dayLabel(l.forgiven.date))} · ${lent ? L('counted as spending (Other)') : L('counted as income (Other income)')} <button class="linkbtn" id="unforgive">${L('undo')}</button></div></div><span class="amt">−${esc(fmt(l.forgiven.amount))}</span></li>` : ''}
    </ul>
    <div class="stack" style="margin-top:.75rem">
      ${loanOpen(l) ? `<button class="primary" id="dPay">${L(lent ? '{name} paid back' : 'I paid {name} back', { name: esc(l.person) })}</button>` : ''}
      ${loanOpen(l) && l.due ? `<button id="dCal">📅 ${L('Add deadline to Calendar')}</button>` : ''}
      ${loanOpen(l) ? `<div class="row2"><button id="dEdit">${L('Edit')}</button><button id="dForgive">${lent ? L('Forgive the rest') : L('They let it go')}</button></div>` : `<button id="dEdit">${L('Edit')}</button>`}
      <button class="linkbtn danger" id="dDelete">${L('Delete this loan')}</button>
    </div>
    <div class="row2 sticky-actions"><span></span><button id="dClose">${L('Close')}</button></div>`);
  $('#dClose').onclick = () => sheet.hide();
  if ($('#dPay')) $('#dPay').onclick = () => openRepaymentForm(l);
  if ($('#dCal')) $('#dCal').onclick = () => addToCalendar(l);
  $('#dEdit').onclick = () => openLoanForm({ loan: l });
  if ($('#dForgive')) $('#dForgive').onclick = () => {
    if (!confirm(lent ? L('Forgive the remaining {amount}? It will count as spending (a gift) today.', { amount: fmt(left) }) : L('{name} lets you keep the remaining {amount}? It will count as income today.', { name: l.person, amount: fmt(left) }))) return;
    l.forgiven = { date: todayISO(), amount: left }; save(); render(); openLoanDetail(l);
  };
  if ($('#unforgive')) $('#unforgive').onclick = () => { l.forgiven = null; save(); render(); openLoanDetail(l); };
  s.querySelectorAll('[data-delpay]').forEach(b => b.onclick = () => {
    if (!confirm(L('Remove this repayment?'))) return;
    deletePayment(l, l.payments[+b.dataset.delpay]); save(); render(); openLoanDetail(l);
  });
  $('#dDelete').onclick = () => {
    if (!confirm(L('Delete the loan with {name} and its repayments? Bank transfers stay; they go back to being normal transactions.', { name: l.person }))) return;
    deleteLoan(l); save(); sheet.hide(); render(); toast(L('Loan deleted.'));
  };
}

/* ---------- Calendar reminder (.ics file → iPhone Calendar) ---------- */
function addToCalendar(l) {
  const d = l.due.replace(/-/g, ''), next = shiftDay(l.due, 1).replace(/-/g, '');
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const icsEsc = s => String(s).replace(/[\\,;]/g, m => '\\' + m).replace(/\n/g, '\\n');
  const what = L(isLent(l) ? '{name} pays back {amount}' : 'Pay back {name}: {amount}', { name: l.person, amount: fmt(loanLeft(l)) });
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Money Tracker//EN', 'BEGIN:VEVENT',
    `UID:${l.id.replace(/\|/g, '-')}@money-tracker`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${d}`, `DTEND;VALUE=DATE:${next}`,
    `SUMMARY:${icsEsc(what)}`, `DESCRIPTION:${icsEsc(L(isLent(l) ? 'Lent on {day}' : 'Borrowed on {day}', { day: l.date }) + (l.note ? '. ' + l.note : ''))}`,
    'BEGIN:VALARM', 'TRIGGER:PT9H', 'ACTION:DISPLAY', `DESCRIPTION:${icsEsc(what)}`, 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
  const file = new File([ics], `loan-${norm(l.person).replace(/[^a-z0-9]+/g, '-')}.ics`, { type: 'text/calendar' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    navigator.share({ files: [file] }).catch(() => {});
    return;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = file.name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/* ---------- Views ---------- */
function loanRowHtml(l) {
  const partial = loanPaid(l) > 0 || l.forgiven;
  return `<li class="loanrow" data-loan="${esc(l.id)}"><div><div class="desc">${esc(l.person)}</div><div class="meta"><span class="${isOverdue(l) ? 'overdue' : ''}">${esc(dueLabel(l))}</span><span>· ${L(isLent(l) ? 'lent {day}' : 'borrowed {day}', { day: esc(dayLabel(l.date)) })}</span></div></div>
    <span class="amt">${esc(fmt(loanOpen(l) ? loanLeft(l) : l.amount))}${partial && loanOpen(l) ? `<span class="of">${L('of {amount}', { amount: esc(fmt(l.amount)) })}</span>` : ''}</span></li>`;
}
const byDue = (a, b) => (a.due || '9999').localeCompare(b.due || '9999') || a.date.localeCompare(b.date);
function wireLoanRows(root) { root.querySelectorAll('[data-loan]').forEach(r => r.onclick = () => openLoanDetail(loanById(r.dataset.loan))); }

function renderLoansSection(el) {
  const sug = loanSuggestions();
  const open = state.loans.filter(loanOpen), closed = state.loans.filter(l => !loanOpen(l)).sort((a, b) => b.date.localeCompare(a.date));
  const lent = open.filter(isLent).sort(byDue), owed = open.filter(l => !isLent(l)).sort(byDue);
  const sum = ls => ls.reduce((a, l) => a + loanLeft(l), 0);
  el.innerHTML = `
    ${sug.length ? `<section class="card"><h2>${L('To confirm')}</h2><ul class="list">${sug.map(suggestionHtml).join('')}</ul></section>` : ''}
    <section class="card">
      <h2>${L('Owed to me')} <span class="h2amt">${esc(fmt(sum(lent)))}</span></h2>
      ${lent.length ? `<ul class="list">${lent.map(loanRowHtml).join('')}</ul>` : `<p class="muted small">${L('Nobody owes you money.')}</p>`}
      <button style="width:100%;margin-top:.75rem" data-newloan="lent">＋ ${L('I lent money')}</button>
    </section>
    <section class="card">
      <h2>${L('I owe')} <span class="h2amt">${esc(fmt(sum(owed)))}</span></h2>
      ${owed.length ? `<ul class="list">${owed.map(loanRowHtml).join('')}</ul>` : `<p class="muted small">${L('You don\'t owe anyone.')}</p>`}
      <button style="width:100%;margin-top:.75rem" data-newloan="borrowed">＋ ${L('I borrowed money')}</button>
    </section>
    ${closed.length ? `<section class="card"><details><summary>${L('Paid back ({n})', { n: closed.length })}</summary><ul class="list">${closed.map(loanRowHtml).join('')}</ul></details></section>` : ''}
    <p class="hint center">${L('Loans aren\'t spending or income. Lending in cash comes out of your cash wallet.')}<br>${L('Tap a loan for repayments, deadline and calendar reminder.')}</p>`;
  wireLoanRows(el);
  el.querySelectorAll('[data-newloan]').forEach(b => b.onclick = () => openLoanForm({ dir: b.dataset.newloan }));
  wireSuggestions(el, sug, render);
}

// Small Overview card: what's overdue or due soon, and anything to confirm.
function loansCardHtml() {
  const open = state.loans.filter(loanOpen), sug = loanSuggestions();
  if (!open.length && !sug.length) return '';
  const soon = open.filter(l => l.due && daysUntil(l.due) <= 14).sort(byDue).slice(0, 4);
  const lentSum = open.filter(isLent).reduce((a, l) => a + loanLeft(l), 0), owedSum = open.filter(l => !isLent(l)).reduce((a, l) => a + loanLeft(l), 0);
  return `<section class="card loanscard"><h2>${L('Loans')}</h2>
    <p class="small">${lentSum ? L('Owed to you: <b>{amount}</b>', { amount: esc(fmt(lentSum)) }) : ''}${lentSum && owedSum ? ' · ' : ''}${owedSum ? L('You owe: <b>{amount}</b>', { amount: esc(fmt(owedSum)) }) : ''}</p>
    ${soon.length ? `<ul class="list">${soon.map(loanRowHtml).join('')}</ul>` : ''}
    ${sug.length ? `<p class="small"><a href="#wealth">${Ln(sug.length, '{n} possible repayment to confirm →', '{n} possible repayments to confirm →')}</a></p>` : ''}
    <a class="btnlink" href="#wealth">${L('All loans')}</a></section>`;
}

// Forgiven loans: the forgiven part becomes spending (you gave it away) or income (you were let off).
function forgivenIn(m) {
  let sp = 0, inc = 0;
  for (const l of state.loans) if (l.forgiven && l.forgiven.date.startsWith(m)) { if (isLent(l)) sp += l.forgiven.amount; else inc += l.forgiven.amount; }
  return { sp, inc };
}
