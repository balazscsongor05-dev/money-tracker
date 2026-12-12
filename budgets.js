'use strict';
/* Money Tracker – budgets (Phase 4). A monthly limit per spending category, and optionally one for all spending
   ('*'). Spending is what monthStats counts (cash you itemised in its own category, spread costs as monthly shares),
   so a budget always agrees with Overview, Profit & loss and the reports. The same limits apply to every month.
   state.budgets = { 'Eating out': 40000, '*': 300000 } (forints a month)
   state.budgetSeen = { month: '2026-12', lv: { 'Eating out': 85 } }: warnings already shown this month. */

const ALL = '*';
const budgets = () => state.budgets || (state.budgets = {});
const budgetable = c => c === ALL || (kindOf(c) === 'expense' && !parentOf(c));
const hasBudgets = () => Object.keys(budgets()).some(budgetable);
const budgetLabel = c => (c === ALL ? L('All spending') : cn(c));
const daysIn = m => new Date(+m.slice(0, 4), +m.slice(5, 7), 0).getDate();
// Paid once or twice a month (rent, bills, subscriptions): an even daily pace means nothing for these.
const lumpy = c => c !== ALL && (c === R('Subscriptions') || isEssential(c));
const fast = r => r.cur && !lumpy(r.cat) && r.used > r.pace * 1.15 && r.used >= 0.3;
const group = v => String(v).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
const parseAmount = s => { const v = parseInt(String(s).replace(/[^\d]/g, ''), 10); return v > 0 ? v : 0; };

// What you usually spend: monthly average of the 3 months before m that have transactions.
function usualSpend(m) {
  const st = [1, 2, 3].map(i => monthStats(addMonths(m, -i))).filter(s => s.has), n = st.length, o = { [ALL]: 0 };
  st.forEach(s => { o[ALL] += s.sp / n; Object.entries(s.byCat).forEach(([c, v]) => { o[c] = (o[c] || 0) + v / n; }); });
  return n ? o : null;
}

// One row per budget for month m: spent, limit, pace (in the current month) and a status.
function budgetRows(m) {
  const s = monthStats(m), today = todayISO(), cur = today.slice(0, 7) === m, D = daysIn(m), d = cur ? +today.slice(8, 10) : D;
  return Object.entries(budgets()).filter(([c, lim]) => lim > 0 && budgetable(c)).map(([c, limit]) => {
    const spent = Math.max(0, round2(c === ALL ? s.sp : s.byCat[c] || 0)), used = spent / limit, pace = d / D;
    const r = { cat: c, label: budgetLabel(c), limit, spent, used, pace, cur, daysLeft: D - d + 1 };
    r.status = spent > limit ? 'over' : used >= 0.85 || fast(r) ? 'warn' : 'ok';
    return r;
  }).sort((a, b) => (a.cat === ALL ? -1 : b.cat === ALL ? 1 : b.used - a.used));
}

function budgetLine(r) {
  const left = r.limit - r.spent;
  if (r.status === 'over') return `<span class="bad">${L('{amount} over', { amount: esc(fmt(-left)) })}</span>`;
  if (!r.cur) return `<span class="good">${L('{amount} under', { amount: esc(fmt(left)) })}</span>`;
  const perDay = Math.floor(left / r.daysLeft / 100) * 100;
  return `${L('{amount} left', { amount: esc(fmt(left)) })}${perDay > 0 && !lumpy(r.cat) ? ' · ' + L('about {amount} a day', { amount: esc(fmt(perDay)) }) : ''}${fast(r) ? ` · <span class="warn">${L('faster than planned')}</span>` : ''}`;
}

function budgetsCardHtml(m) {
  if (!hasBudgets()) {
    if (state.budgetPromptOff || !state.txs.length) return '';
    return `<section class="card ask"><h2>${L('Set monthly budgets?')}</h2>
      <p class="small">${L('Pick a limit for the categories you want to watch (eating out, shopping…). You\'ll see how much is left each day and get a warning when you get close.')}</p>
      <div class="row2"><button data-budgetoff>${L('Not now')}</button><button class="primary" data-budgetedit>${L('Set budgets')}</button></div></section>`;
  }
  const rows = budgetRows(m), cur = rows.length && rows[0].cur;
  const over = rows.filter(r => r.status === 'over').length;
  const head = cur ? `${Ln(rows[0].daysLeft, '{n} day left this month', '{n} days left this month')}${over ? ` · <span class="bad">${L('{n} over', { n: over })}</span>` : ''}`
    : over ? `<span class="bad">${L('Over in {n} of {m}', { n: over, m: rows.length })}</span>` : `<span class="good">${Ln(rows.length, 'Within your budget', 'Within all {n} budgets')}</span>`;
  return `<section class="card budgets"><div class="cardhead"><h2>${L('Budgets')}</h2><button class="rbtn" data-budgetedit>${L('Edit')}</button></div>
    <p class="muted small">${head}</p>
    <ul class="budgetlist">${rows.map(r => `<li${r.cat === ALL ? '' : ` data-bcat="${esc(r.cat)}"`} class="${r.cat === ALL ? 'total' : ''}">
      <div class="brow"><b>${esc(r.label)}</b><span><b>${esc(fmt(r.spent))}</b> <span class="muted">${L('of {amount}', { amount: esc(fmt(r.limit)) })}</span></span></div>
      <div class="bbar ${r.status}" role="progressbar" aria-label="${esc(r.label)}" aria-valuenow="${Math.round(r.used * 100)}" aria-valuemin="0" aria-valuemax="100">
        <i style="width:${Math.min(100, r.used * 100).toFixed(1)}%"></i>${r.cur ? `<s style="left:${(r.pace * 100).toFixed(1)}%" title="${esc(L('Where you\'d be at an even pace'))}"></s>` : ''}</div>
      <div class="bnote small muted">${budgetLine(r)}</div></li>`).join('')}</ul>
    <p class="hint">${cur ? L('The thin line is where an even pace would be today. Tap a budget to see its transactions.') : L('Tap a budget to see its transactions.')}</p></section>`;
}

function wireBudgetCard(root) {
  root.querySelectorAll('[data-budgetedit]').forEach(b => b.onclick = () => openBudgetForm());
  root.querySelectorAll('[data-budgetoff]').forEach(b => b.onclick = () => { state.budgetPromptOff = true; save(); render(); toast(L('You can set budgets any time in Settings.')); });
  root.querySelectorAll('[data-bcat]').forEach(li => li.onclick = () => { ui.catFilter = li.dataset.bcat; ui.acctFilter = null; ui.search = ''; location.hash = '#transactions'; });
}

// Categories you spend in most come first; ones with a budget always show.
function openBudgetForm() {
  const m = todayISO().slice(0, 7), usual = usualSpend(m) || {}, b = budgets();
  const round = v => Math.max(1000, Math.ceil(v / 1000) * 1000);
  const cats = state.categories.filter(c => c.kind === 'expense' && !parentOf(c.name)).map(c => c.name)
    .sort((x, y) => (b[y] ? 1 : 0) - (b[x] ? 1 : 0) || (usual[y] || 0) - (usual[x] || 0) || x.localeCompare(y));
  const row = c => `<li><label for="bud-${esc(c)}"><b>${esc(budgetLabel(c))}</b>${usual[c] >= 500 ? `<button type="button" class="linkbtn small" data-fill="${esc(c)}">${L('usually {amount}', { amount: esc(fmt(usual[c])) })}</button>` : `<span class="muted small">${L('no spending lately')}</span>`}</label>
    <input type="text" inputmode="numeric" class="field budin" id="bud-${esc(c)}" data-cat="${esc(c)}" placeholder="${esc(L('No limit'))}" value="${b[c] ? esc(group(b[c])) : ''}" autocomplete="off"></li>`;
  sheet.show(`
    <h2>${L('Monthly budgets')}</h2>
    <p class="muted small">${L('A limit in forints for each month. Leave empty for no limit. “Usually” is your average over the last 3 months; tap it to use it.')}</p>
    <ul class="budgetform">${row(ALL)}</ul>
    <h3 class="small muted">${L('Per category')}</h3>
    <ul class="budgetform">${cats.map(row).join('')}</ul>
    <p class="small muted" id="budSum"></p>
    <button type="button" id="budFill" style="width:100%;margin-bottom:.75rem">${L('Fill empty ones from my usual')}</button>
    <div class="row2 sticky-actions"><button id="budCancel">${L('Cancel')}</button><button class="primary" id="budSave">${L('Save')}</button></div>`);
  const inputs = [...document.querySelectorAll('.budin')];
  const sum = () => {
    const t = inputs.filter(i => i.dataset.cat !== ALL).reduce((a, i) => a + parseAmount(i.value), 0), all = parseAmount($(`[data-cat="${ALL}"]`).value);
    $('#budSum').innerHTML = t ? (all && t > all ? L('Category budgets add up to <b>{amount}</b> a month, more than your limit for all spending ({all}).', { amount: esc(fmt(t)), all: esc(fmt(all)) }) : L('Category budgets add up to <b>{amount}</b> a month.', { amount: esc(fmt(t)) })) : '';
  };
  inputs.forEach(i => { i.oninput = sum; i.onblur = () => { const v = parseAmount(i.value); i.value = v ? group(v) : ''; }; });
  document.querySelectorAll('[data-fill]').forEach(btn => btn.onclick = () => { const i = inputs.find(x => x.dataset.cat === btn.dataset.fill); i.value = group(round(usual[btn.dataset.fill])); sum(); });
  $('#budFill').onclick = () => {
    let n = 0;
    inputs.forEach(i => { const u = usual[i.dataset.cat]; if (!parseAmount(i.value) && u >= 500 && i.dataset.cat !== CASH) { i.value = group(round(u)); n++; } });
    sum(); toast(n ? L('Filled in {n} from your usual spending. Lower the ones you want to cut.', { n }) : (Object.keys(usual).length ? L('Nothing left to fill in.') : L('Not enough past months to know your usual yet.')));
  };
  sum();
  $('#budCancel').onclick = () => sheet.hide();
  $('#budSave').onclick = () => {
    const nb = {};
    inputs.forEach(i => { const v = parseAmount(i.value); if (v) nb[i.dataset.cat] = v; });
    state.budgets = nb;
    markBudgetsSeen(); // warnings are for crossing a line later, not for what's already the case
    save(); sheet.hide(); render();
    const n = Object.keys(nb).length;
    toast(n ? Ln(n, '{n} budget saved.', '{n} budgets saved.') : L('Budgets removed.'));
  };
}

/* ---------- Warnings ----------
   When this month's spending in a budget reaches 85% or goes over (after an import, a cash expense, a receipt…),
   one message says so. Each line is announced once a month. */
const budgetLevel = r => (r.status === 'over' ? 100 : r.used >= 0.85 ? 85 : 0);
function markBudgetsSeen() {
  const m = todayISO().slice(0, 7), lv = {};
  budgetRows(m).forEach(r => { const l = budgetLevel(r); if (l) lv[r.cat] = l; });
  state.budgetSeen = { month: m, lv };
}
function checkBudgetAlerts() {
  if (!hasBudgets()) return;
  const m = todayISO().slice(0, 7);
  if (!state.budgetSeen || state.budgetSeen.month !== m) state.budgetSeen = { month: m, lv: {} };
  const seen = state.budgetSeen.lv, msgs = [];
  let anyOver = false;
  for (const r of budgetRows(m)) {
    const l = budgetLevel(r);
    if (l > (seen[r.cat] || 0)) {
      seen[r.cat] = l;
      msgs.push(l === 100 ? L('<b>{cat}</b> is {amount} over budget', { cat: esc(r.label), amount: esc(fmt(r.spent - r.limit)) }) : L('<b>{cat}</b> has used {pct} of its budget, {amount} left', { cat: esc(r.label), pct: pct(r.used), amount: esc(fmt(r.limit - r.spent)) }));
      if (l === 100) anyOver = true;
    }
  }
  if (!msgs.length) return;
  save();
  showWhenFree('⚠️ ' + msgs.join('; ') + '.', anyOver);
}
// Don't cover another message (an import result, say): wait until it's gone.
function showWhenFree(html, isError, tries = 0) {
  setTimeout(() => {
    if (!$('#toast').hidden && tries < 12) return showWhenFree(html, isError, tries + 1);
    toast(html, isError);
  }, tries ? 1000 : 400);
}

function budgetSettingsHtml() {
  const rows = hasBudgets() ? budgetRows(todayISO().slice(0, 7)) : [];
  return `<section class="card"><h2>${L('Budgets')}</h2>
    <p class="muted small">${rows.length ? Ln(rows.length, '{n} monthly budget: {list}.', '{n} monthly budgets: {list}.', { list: rows.map(r => `${esc(r.label)} ${esc(fmt(r.limit))}`).join(', ') }) : L('No budgets yet. Set a monthly limit per category and see your progress on Overview.')}</p>
    <button class="primary" style="width:100%" data-budgetedit>${rows.length ? L('Edit budgets') : L('Set budgets')}</button></section>`;
}

/* ---------- In reports ----------
   For a period of n months with data, each budget is n × its monthly limit. */
function budgetReport(ms, n, byCat, sp) {
  if (!hasBudgets()) return [];
  return Object.entries(budgets()).filter(([c, lim]) => lim > 0 && budgetable(c)).map(([c, lim]) => {
    const spent = c === ALL ? sp : byCat[c] || 0, limit = lim * n;
    const overMonths = ms.filter(m => { const s = monthStats(m); return s.has && (c === ALL ? s.sp : s.byCat[c] || 0) > lim; }).length;
    return { cat: c, label: budgetLabel(c), spent, limit, overMonths };
  }).sort((a, b) => (a.cat === ALL ? -1 : b.cat === ALL ? 1 : b.spent / b.limit - a.spent / a.limit));
}
function budgetTakeaway(r) {
  const rows = r.budgets.filter(b => b.cat !== ALL), tot = r.budgets.find(b => b.cat === ALL);
  if (!r.budgets.length) return null;
  const over = rows.filter(b => b.spent > b.limit), parts = [];
  if (rows.length) parts.push(over.length ? L('You went over {n} of your {m} budgets: {list}', { n: over.length, m: rows.length, list: over.slice(0, 3).map(b => `${b.label} (+${plainFmt(b.spent - b.limit)})`).join(', ') + (over.length > 3 ? ', …' : '.') }) : Ln(rows.length, 'You stayed within your budget.', 'You stayed within all {n} of your budgets.'));
  if (tot) parts.push(tot.spent > tot.limit ? L('All spending was {amount} over your limit of {limit}.', { amount: plainFmt(tot.spent - tot.limit), limit: plainFmt(tot.limit) }) : L('All spending was {amount} under your limit of {limit}.', { amount: plainFmt(tot.limit - tot.spent), limit: plainFmt(tot.limit) }));
  return parts.join(' ');
}
