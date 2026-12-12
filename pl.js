'use strict';
/* Money Tracker – profit and loss statement: one year, months as columns.
   Income and spending by category give the result (what you kept). Investing and loans are money moving,
   not profit or loss, so they are shown "below the line". */

// Money moved by loans in a month (positive numbers).
function loanMoves(m) {
  const r = { lentOut: 0, lentBack: 0, borrowedIn: 0, borrowedBack: 0 };
  for (const l of state.loans) {
    if (l.date.startsWith(m)) { if (isLent(l)) r.lentOut += l.amount; else r.borrowedIn += l.amount; }
    for (const p of l.payments) if (p.date.startsWith(m)) { if (isLent(l)) r.lentBack += p.amount; else r.borrowedBack += p.amount; }
  }
  return r;
}

const plYears = () => [...new Set(months().map(m => m.slice(0, 4)))].sort().reverse();

// The statement as rows: { label, values (one per month), total, kind: 'head'|'row'|'sum'|'result'|'pct'|'note', cat }
function plData(year) {
  const ms = months().filter(m => m.startsWith(year)).sort();
  const cols = ms.map(m => ({ m, s: monthStats(m), lm: loanMoves(m) }));
  const rows = [], sum = a => a.reduce((x, y) => x + y, 0);
  const catRows = (key) => {
    const names = {};
    cols.forEach(c => Object.entries(c.s[key]).forEach(([n, v]) => { names[n] = (names[n] || 0) + v; }));
    return Object.entries(names).filter(([, v]) => Math.round(v) !== 0).sort((a, b) => b[1] - a[1])
      .map(([n]) => ({ kind: 'row', cat: n, label: n === CASH && cols.some(c => c.s.cash.itemised > 0) ? L('Cash, not itemised') : cn(n), values: cols.map(c => c.s[key][n] || 0) }));
  };
  rows.push({ kind: 'head', label: L('Income') }, ...catRows('incByCat'), { kind: 'sum', id: 'inc', label: L('Total income'), values: cols.map(c => c.s.inc) });
  rows.push({ kind: 'head', label: L('Spending') }, ...catRows('byCat'), { kind: 'sum', label: L('Total spending'), values: cols.map(c => c.s.sp) });
  rows.push({ kind: 'result', label: L('Result (kept)'), values: cols.map(c => c.s.net) });
  const below = [
    [L('Into investments'), cols.map(c => c.s.inv)],
    [L('Into savings (net)'), cols.map(c => c.s.txs.reduce((a, t) => !t.loan && t.acct !== 'savings' && catOf(t) === R(SAVINGS) ? a - (hufOf(t) || 0) : a, 0))],
    [L('Lent to others'), cols.map(c => c.lm.lentOut)], [L('Paid back to you'), cols.map(c => c.lm.lentBack)],
    [L('Borrowed'), cols.map(c => c.lm.borrowedIn)], [L('You paid back'), cols.map(c => c.lm.borrowedBack)],
  ].filter(([, v]) => v.some(x => Math.round(x) !== 0));
  if (below.length) rows.push({ kind: 'head', label: L('Below the line'), note: L('money moved, not profit or loss') }, ...below.map(([label, values]) => ({ kind: 'row', label, values })));
  rows.forEach(r => { if (r.values) r.total = sum(r.values); });
  // Savings rate per month and for the year
  const inc = rows.find(r => r.id === 'inc'), res = rows.find(r => r.kind === 'result');
  const rate = (n, i) => (i > 0 ? n / i : null);
  rows.splice(rows.indexOf(res) + 1, 0, { kind: 'pct', label: L('Savings rate'), values: res.values.map((v, i) => rate(v, inc.values[i])), total: rate(res.total, inc.total) });
  return { year, ms, rows };
}

function renderPL(view) {
  const years = plYears();
  if (!ui.plYear || !years.includes(ui.plYear)) ui.plYear = (ui.month || years[0]).slice(0, 4);
  const d = plData(ui.plYear), n = d.ms.length;
  const now = todayISO().slice(0, 7);
  const num = v => v == null ? '–' : Math.round(v).toLocaleString(LOC() || 'hu-HU');
  const cell = (r, v, i) => {
    if (r.kind === 'pct') return `<td class="num">${v == null ? '–' : pct(v)}</td>`;
    const neg = v < -0.5 && (r.kind === 'result' || r.kind === 'sum');
    const tap = r.kind === 'row' && r.cat && i != null && Math.round(v) !== 0 ? ` data-m="${d.ms[i]}" data-c="${esc(r.cat)}"` : '';
    return `<td class="num${neg ? ' negv' : ''}${tap ? ' tap' : ''}"${tap}>${Math.round(v) === 0 ? '<span class="muted">–</span>' : num(v)}</td>`;
  };
  const body = d.rows.map(r => {
    if (r.kind === 'head') return `<tr class="plhead"><th>${esc(r.label)}${r.note ? `<span class="plnote">${esc(r.note)}</span>` : ''}</th><td colspan="${n + 2}"></td></tr>`;
    const avg = r.kind === 'pct' ? r.total : r.total / n;
    return `<tr class="pl-${r.kind}"><th>${esc(r.label)}</th>${r.values.map((v, i) => cell(r, v, i)).join('')}${cell(r, r.total)}${cell(r, avg)}</tr>`;
  }).join('');
  view.innerHTML = `${ovSwitch()}
    ${reportButtonsHtml(ui.month && ui.month.startsWith(ui.plYear) ? ui.month : d.ms[d.ms.length - 1] || ui.plYear + '-12', ui.plYear)}
    <p class="muted small">${L('{year}, in forints. Tap a number to see its transactions. Swipe the table sideways.', { year: esc(d.year) })}</p>
    <div class="card plcard"><div class="plwrap" id="plwrap"><table class="pl">
      <thead><tr><th></th>${d.ms.map(m => `<th class="num">${esc(monthLabel(m, 'short'))}${m === now ? '*' : ''}</th>`).join('')}<th class="num">${L('Total')}</th><th class="num">${L('Avg')}</th></tr></thead>
      <tbody>${body}</tbody></table></div></div>
    ${d.ms.includes(now) ? `<p class="hint">* ${L('This month isn\'t over yet; it\'s included in the total and the average.')}</p>` : ''}
    <button style="width:100%;margin-top:.75rem" id="plShare">${L('Share as a spreadsheet (CSV)')}</button>`;
  wireOvSwitch(view);
  wireReportButtons(view);
  const wrap = $('#plwrap'); wrap.scrollLeft = wrap.scrollWidth; // latest months, total and average in view
  view.querySelectorAll('td[data-m]').forEach(td => td.onclick = () => {
    ui.month = td.dataset.m; ui.catFilter = td.dataset.c; ui.search = ''; location.hash = '#transactions';
  });
  $('#plShare').onclick = () => sharePL(d);
}

// CSV for Excel / Numbers (semicolon-separated, as Hungarian Excel expects).
async function sharePL(d) {
  const q = s => /[;"\n]/.test(s) ? `"${String(s).replace(/"/g, '""')}"` : s;
  const lines = [['', ...d.ms, L('Total'), L('Average')].map(q).join(';')];
  for (const r of d.rows) {
    if (r.kind === 'head') { lines.push(q(r.label)); continue; }
    const avg = r.kind === 'pct' ? r.total : r.total / d.ms.length;
    const f = v => v == null ? '' : r.kind === 'pct' ? (Math.round(v * 1000) / 10).toString().replace('.', ',') + '%' : String(Math.round(v));
    lines.push([q(r.label), ...r.values.map(f), f(r.total), f(avg)].join(';'));
  }
  const file = new File(['﻿' + lines.join('\r\n')], `${L('profit-and-loss')}-${d.year}.csv`, { type: 'text/csv' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: L('Profit and loss {year}', { year: d.year }) }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = file.name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// Summary | Profit & loss switch at the top of Overview.
const ovSwitch = () => `<div class="seg ovseg"><button type="button" data-ov="summary" class="${ui.ov !== 'pl' ? 'on' : ''}">${L('Summary')}</button><button type="button" data-ov="pl" class="${ui.ov === 'pl' ? 'on' : ''}">${L('Profit &amp; loss')}</button></div>`;
function wireOvSwitch(root) {
  root.querySelectorAll('[data-ov]').forEach(b => b.onclick = () => { ui.ov = b.dataset.ov; if (ui.ov === 'pl') ui.plYear = null; render(); });
}
