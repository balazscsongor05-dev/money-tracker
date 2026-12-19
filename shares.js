'use strict';
/* Money Tracker – shared costs. You paid the whole bill (a restaurant, a taxi) and friends sent you their share.
   Their transfers aren't income: each one carries t.shareOf = the id of the payment it was for, and then counts in
   that payment's category as money back. So a 10 000 Ft dinner with 2 × 3 334 Ft back is 3 332 Ft of spending and
   no income. The link lives on the incoming transfer only; removing it makes the transfer ordinary money in again.
   state.shareNo: ids of transfers you said "No" to when the app suggested a link. */

const NOT_SHARE_TYPES = ['PAYROLL', 'INTEREST', 'CARD_REFUND', 'REFUND', 'FEE', 'ATM', 'EXCHANGE', 'TOPUP'];
const shareTarget = t => (t.shareOf && state.txs.find(x => x.id === t.shareOf && !x.excluded)) || null;
const sharesOf = e => state.txs.filter(x => x.shareOf === e.id && !x.excluded);
const sharedBack = e => sharesOf(e).reduce((a, x) => a + (hufOf(x) || 0), 0);
const yourPart = e => -(hufOf(e) || 0) - sharedBack(e);
// Money in that could be a friend's share: not your own money moving, not a loan, not salary or interest.
const canBeShare = t => !t.excluded && !t.loan && (hufOf(t) || 0) > 0 && t.acct !== 'savings' && !NOT_SHARE_TYPES.includes(t.type) && !isOwn(t);
// A payment that can be shared: spending, not a loan, still with something left of it.
// The day you paid: a K&H card payment not booked yet can carry a later date (its value date) than the day it happened.
const paidDay = e => (e.pending && e.seen && e.seen < e.date ? e.seen : e.date);
const canBeShared = e => !e.excluded && !e.loan && !e.shareOf && (hufOf(e) || 0) < 0 && kindOf(catOf(e)) === 'expense';

function expenseCands(t) {
  const v = hufOf(t) || 0;
  return state.txs.filter(e => canBeShared(e) && paidDay(e) >= shiftDay(t.date, -31) && paidDay(e) <= shiftDay(t.date, 2) && yourPart(e) + (t.shareOf === e.id ? v : 0) >= v)
    .sort((a, b) => Math.abs(dayNum(a.date) - dayNum(t.date)) - Math.abs(dayNum(b.date) - dayNum(t.date)) || hufOf(a) - hufOf(b))
    .slice(0, 10);
}
// Other money in around that payment: the other friends' shares.
const otherIncoming = (e, not) => state.txs.filter(x => x !== not && canBeShare(x) && (!x.shareOf || x.shareOf === e.id) && x.date >= shiftDay(paidDay(e), -1) && x.date <= shiftDay(paidDay(e), 14))
  .sort((a, b) => a.date.localeCompare(b.date)).slice(0, 10);

/* ---------- Suggestions: "did friends pay you back for this?" ----------
   A transfer in from someone, 0–7 days after a payment of yours (or the day before, when the bank dates the payment
   a day late), that is about a fraction of it: one share (a half, a third … a tenth) or a few shares from one
   friend paying for others too (two thirds, three quarters…). Friends round up. Grouped by payment. */
function shareSuggestions() {
  const no = new Set(state.shareNo || []), from = shiftDay(todayISO(), -60), groups = new Map();
  for (const t of state.txs) {
    if (t.shareOf || t.manual || t.cat || no.has(t.id) || t.date < from || !canBeShare(t) || kindOf(catOf(t)) !== 'income') continue;
    const v = hufOf(t);
    let best = null;
    for (const e of state.txs) {
      const d = paidDay(e);
      if (d > shiftDay(t.date, 1) || d < shiftDay(t.date, -7) || !canBeShared(e)) continue;
      const E = -hufOf(e);
      if (v >= E * 0.97 || yourPart(e) < v) continue;
      const fits = (j, k) => Math.abs(E * j / k - v) <= Math.max(0.06 * E / k, 150);
      let ok = false;
      for (let k = 2; k <= 10 && !ok; k++) for (let j = 1; j < k && j <= (k <= 6 ? k - 1 : 1); j++) if (fits(j, k)) { ok = true; break; }
      if (!ok) continue;
      if (!best || d > paidDay(best)) best = e;
    }
    if (!best) continue;
    const g = groups.get(best) || [];
    if (g.reduce((a, x) => a + hufOf(x), 0) + v <= yourPart(best)) { g.push(t); groups.set(best, g); } // never more than the bill
  }
  return [...groups].map(([e, ts]) => ({ e, ts }));
}
function shareSuggestHtml() {
  const list = shareSuggestions();
  if (!list.length) return '';
  return `<section class="card ask"><h2>👥 ${L('Did friends pay you back?')}</h2><ul class="list">${list.map(({ e, ts }, i) => {
    const sum = ts.reduce((a, t) => a + hufOf(t), 0);
    return `<li class="suggest-row"><div>${L('You paid <b>{desc}</b> ({amount}, {day}). Are these their shares?', { desc: esc(tidyName(e.desc) || e.desc), amount: esc(fmt(-hufOf(e))), day: esc(dayText(paidDay(e))) })}</div>
      <ul class="small sharelist">${ts.map(t => `<li>+${esc(fmt(hufOf(t)))} · ${esc(t.desc)} · ${esc(dayText(t.date))}</li>`).join('')}</ul>
      <div class="small muted">${L('Your part would be {amount}.', { amount: esc(fmt(yourPart(e) - sum)) })}</div>
      <div class="row2"><button data-shno="${i}">${L('No')}</button><button class="primary" data-shyes="${i}">${L('Yes')}</button></div></li>`;
  }).join('')}</ul><p class="hint">${L('Then they count as money back for that cost, not as income.')}</p></section>`;
}
function wireShareSuggest(root) {
  const list = root.querySelector('[data-shyes]') ? shareSuggestions() : [];
  root.querySelectorAll('[data-shyes]').forEach(b => b.onclick = () => {
    const { e, ts } = list[+b.dataset.shyes]; ts.forEach(t => (t.shareOf = e.id));
    save(); render(); toast(L('Linked. Your part of {desc}: {amount}.', { desc: esc(tidyName(e.desc) || e.desc), amount: esc(fmt(yourPart(e))) }));
  });
  root.querySelectorAll('[data-shno]').forEach(b => b.onclick = () => {
    const { ts } = list[+b.dataset.shno]; state.shareNo = [...(state.shareNo || []), ...ts.map(t => t.id)];
    save(); render();
  });
}

/* ---------- In the transaction list ---------- */
function shareChip(t) {
  const e = shareTarget(t);
  if (e) return `<button class="rbtn" data-share="${esc(e.id)}">👥 ${L('share of {desc}', { desc: esc(tidyName(e.desc) || e.desc) })}</button>`;
  const n = sharesOf(t).length;
  return n ? `<button class="rbtn" data-share="${esc(t.id)}">👥 ${Ln(n, '{n} paid back', '{n} paid back')} · ${L('your part {amount}', { amount: esc(fmt(yourPart(t))) })}</button>` : '';
}
function wireShareChips(root) {
  root.querySelectorAll('[data-share]').forEach(b => b.onclick = () => openShareDetail(state.txs.find(x => x.id === b.dataset.share)));
}

// From money in: which payment was it a share of, and who else paid back for it.
function openShareForm(t) {
  const cands = expenseCands(t);
  if (!cands.length) { toast(L('No payment of yours from the month before this is big enough. Import the statement with the bill first.'), true); return; }
  const v = hufOf(t);
  const row = (e, i) => `<li><label class="remrow"><input type="radio" name="shE" value="${i}" ${i === 0 ? 'checked' : ''}><span><span class="desc">${esc(e.desc)}</span><span class="meta">${esc(dayText(e.date))} · ${esc(fmt(-hufOf(e)))}</span></span></label></li>`;
  sheet.show(`
    <h2>👥 ${L('Share of a cost you paid')}</h2>
    <p class="small"><b>${esc(t.desc)}</b> · +${esc(fmt(v))} · ${esc(dayText(t.date))}</p>
    <p class="small">${L('Which payment was it for?')}</p>
    <ul class="list">${cands.map(row).join('')}</ul>
    <div id="shOthers"></div>
    <p class="summary" id="shPreview" style="margin:.8rem 0"></p>
    <div class="row2 sticky-actions"><button id="shCancel">${L('Cancel')}</button><button class="primary" id="shSave">${L('Save')}</button></div>`);
  let others = [];
  const pick = () => cands[+(document.querySelector('[name=shE]:checked') || {}).value || 0];
  const ticked = () => others.filter((x, i) => $('#shO' + i) && $('#shO' + i).checked);
  const preview = () => {
    const e = pick(), mine = [t, ...ticked()], rest = sharesOf(e).filter(x => x !== t && !others.includes(x));
    const left = -hufOf(e) - [...rest, ...mine].reduce((a, x) => a + hufOf(x), 0);
    $('#shPreview').innerHTML = left >= 0 ? L('Your part of the bill: <b>{amount}</b>. The money back isn\'t counted as income.', { amount: esc(fmt(left)) })
      : `<span class="muted">${L('That is more than the bill.')}</span>`;
    return left >= 0;
  };
  const showOthers = () => {
    const e = pick(); others = otherIncoming(e, t);
    $('#shOthers').innerHTML = others.length ? `<p class="small">${L('Did others pay you back for it too?')}</p><ul class="list">${others.map((x, i) => `<li><label class="remrow"><input type="checkbox" id="shO${i}" ${x.shareOf === e.id ? 'checked' : ''}><span><span class="desc">${esc(x.desc)}</span><span class="meta">${esc(dayText(x.date))} · +${esc(fmt(hufOf(x)))}</span></span></label></li>`).join('')}</ul>` : '';
    $('#shOthers').querySelectorAll('input').forEach(b => (b.onchange = preview));
    preview();
  };
  document.querySelectorAll('[name=shE]').forEach(r => (r.onchange = showOthers));
  showOthers();
  $('#shCancel').onclick = () => { sheet.hide(); render(); };
  $('#shSave').onclick = () => {
    if (!preview()) return;
    const e = pick();
    others.forEach(x => { if (x.shareOf === e.id) delete x.shareOf; });
    [t, ...ticked()].forEach(x => (x.shareOf = e.id));
    save(); sheet.hide(); render();
    toast(L('Linked. Your part of {desc}: {amount}.', { desc: esc(tidyName(e.desc) || e.desc), amount: esc(fmt(yourPart(e))) }));
  };
}

// A shared payment: what came back from whom, and taking a link off.
function openShareDetail(e) {
  if (!e) return;
  const list = sharesOf(e);
  sheet.show(`
    <h2>👥 ${esc(e.desc)}</h2>
    <p class="small">${L('You paid {amount} on {day}.', { amount: esc(fmt(-hufOf(e))), day: esc(dayText(e.date)) })}</p>
    <ul class="list">${list.map(x => `<li><div><div class="desc">${esc(x.desc)}</div><div class="meta"><span>${esc(dayText(x.date))} · +${esc(fmt(hufOf(x)))}</span><button class="rbtn" data-unshare="${esc(x.id)}">${L('Not a share')}</button></div></div></li>`).join('')}</ul>
    <p class="summary">${L('Your part of the bill: <b>{amount}</b>. The money back isn\'t counted as income.', { amount: esc(fmt(yourPart(e))) })}</p>
    <div class="row2 sticky-actions">${list.length ? `<button id="shMore">${L('Add or change')}</button>` : ''}<button class="primary" id="shClose">${L('Done')}</button></div>`);
  $('#sheet').querySelectorAll('[data-unshare]').forEach(b => b.onclick = () => {
    const x = state.txs.find(y => y.id === b.dataset.unshare); if (!x) return;
    delete x.shareOf; (state.shareNo = state.shareNo || []).push(x.id); save(); render();
    if (sharesOf(e).length) openShareDetail(e); else { sheet.hide(); toast(L('Counted as money in again.')); }
  });
  if ($('#shMore')) $('#shMore').onclick = () => openShareForm(list[0]);
  $('#shClose').onclick = () => sheet.hide();
}
