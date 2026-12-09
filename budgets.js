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
const budgetLabel = c => (c === ALL ? 'All spending' : c);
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
  if (r.status === 'over') return `<span class="bad">${esc(fmt(-left))} over</span>`;
  if (!r.cur) return `<span class="good">${esc(fmt(left))} under</span>`;
  const perDay = Math.floor(left / r.daysLeft / 100) * 100;
  return `${esc(fmt(left))} left${perDay > 0 && !lumpy(r.cat) ? ` · about ${esc(fmt(perDay))} a day` : ''}${fast(r) ? ' · <span class="warn">faster than planned</span>' : ''}`;
}

function budgetsCardHtml(m) {
  if (!hasBudgets()) {
    if (state.budgetPromptOff || !state.txs.length) return '';
    return `<section class="card ask"><h2>Set monthly budgets?</h2>
      <p class="small">Pick a limit for the categories you want to watch (eating out, shopping…). You'll see how much is left each day and get a warning when you get close.</p>
      <div class="row2"><button data-budgetoff>Not now</button><button class="primary" data-budgetedit>Set budgets</button></div></section>`;
  }
  const rows = budgetRows(m), cur = rows.length && rows[0].cur;
  const over = rows.filter(r => r.status === 'over').length;
  const head = cur ? `${rows[0].daysLeft} day${rows[0].daysLeft === 1 ? '' : 's'} left this month${over ? ` · <span class="bad">${over} over</span>` : ''}`
    : over ? `<span class="bad">Over in ${over} of ${rows.length}</span>` : `<span class="good">Within all ${rows.length} budget${rows.length === 1 ? '' : 's'}</span>`;
  return `<section class="card budgets"><div class="cardhead"><h2>Budgets</h2><button class="rbtn" data-budgetedit>Edit</button></div>
    <p class="muted small">${head}</p>
    <ul class="budgetlist">${rows.map(r => `<li${r.cat === ALL ? '' : ` data-bcat="${esc(r.cat)}"`} class="${r.cat === ALL ? 'total' : ''}">
      <div class="brow"><b>${esc(r.label)}</b><span><b>${esc(fmt(r.spent))}</b> <span class="muted">of ${esc(fmt(r.limit))}</span></span></div>
      <div class="bbar ${r.status}" role="progressbar" aria-label="${esc(r.label)}" aria-valuenow="${Math.round(r.used * 100)}" aria-valuemin="0" aria-valuemax="100">
        <i style="width:${Math.min(100, r.used * 100).toFixed(1)}%"></i>${r.cur ? `<s style="left:${(r.pace * 100).toFixed(1)}%" title="Where you'd be at an even pace"></s>` : ''}</div>
      <div class="bnote small muted">${budgetLine(r)}</div></li>`).join('')}</ul>
    ${cur ? '<p class="hint">The thin line is where an even pace would be today. Tap a budget to see its transactions.</p>' : '<p class="hint">Tap a budget to see its transactions.</p>'}</section>`;
}

function wireBudgetCard(root) {
  root.querySelectorAll('[data-budgetedit]').forEach(b => b.onclick = () => openBudgetForm());
  root.querySelectorAll('[data-budgetoff]').forEach(b => b.onclick = () => { state.budgetPromptOff = true; save(); render(); toast('You can set budgets any time in Settings.'); });
  root.querySelectorAll('[data-bcat]').forEach(li => li.onclick = () => { ui.catFilter = li.dataset.bcat; ui.acctFilter = null; ui.search = ''; location.hash = '#transactions'; });
}

// Categories you spend in most come first; ones with a budget always show.
function openBudgetForm() {
  const m = todayISO().slice(0, 7), usual = usualSpend(m) || {}, b = budgets();
  const round = v => Math.max(1000, Math.ceil(v / 1000) * 1000);
  const cats = state.categories.filter(c => c.kind === 'expense' && !parentOf(c.name)).map(c => c.name)
    .sort((x, y) => (b[y] ? 1 : 0) - (b[x] ? 1 : 0) || (usual[y] || 0) - (usual[x] || 0) || x.localeCompare(y));
  const row = c => `<li><label for="bud-${esc(c)}"><b>${esc(budgetLabel(c))}</b>${usual[c] >= 500 ? `<button type="button" class="linkbtn small" data-fill="${esc(c)}">usually ${esc(fmt(usual[c]))}</button>` : '<span class="muted small">no spending lately</span>'}</label>
    <input type="text" inputmode="numeric" class="field budin" id="bud-${esc(c)}" data-cat="${esc(c)}" placeholder="No limit" value="${b[c] ? esc(group(b[c])) : ''}" autocomplete="off"></li>`;
  sheet.show(`
    <h2>Monthly budgets</h2>
    <p class="muted small">A limit in forints for each month. Leave empty for no limit. “Usually” is your average over the last 3 months; tap it to use it.</p>
    <ul class="budgetform">${row(ALL)}</ul>
    <h3 class="small muted">Per category</h3>
    <ul class="budgetform">${cats.map(row).join('')}</ul>
    <p class="small muted" id="budSum"></p>
    <button type="button" id="budFill" style="width:100%;margin-bottom:.75rem">Fill empty ones from my usual</button>
    <div class="row2 sticky-actions"><button id="budCancel">Cancel</button><button class="primary" id="budSave">Save</button></div>`);
  const inputs = [...document.querySelectorAll('.budin')];
  const sum = () => {
    const t = inputs.filter(i => i.dataset.cat !== ALL).reduce((a, i) => a + parseAmount(i.value), 0), all = parseAmount($(`[data-cat="${ALL}"]`).value);
    $('#budSum').innerHTML = t ? `Category budgets add up to <b>${esc(fmt(t))}</b> a month${all && t > all ? `, more than your limit for all spending (${esc(fmt(all))}).` : '.'}` : '';
  };
  inputs.forEach(i => { i.oninput = sum; i.onblur = () => { const v = parseAmount(i.value); i.value = v ? group(v) : ''; }; });
  document.querySelectorAll('[data-fill]').forEach(btn => btn.onclick = () => { const i = inputs.find(x => x.dataset.cat === btn.dataset.fill); i.value = group(round(usual[btn.dataset.fill])); sum(); });
  $('#budFill').onclick = () => {
    let n = 0;
    inputs.forEach(i => { const u = usual[i.dataset.cat]; if (!parseAmount(i.value) && u >= 500 && i.dataset.cat !== CASH) { i.value = group(round(u)); n++; } });
    sum(); toast(n ? `Filled in ${n} from your usual spending. Lower the ones you want to cut.` : (Object.keys(usual).length ? 'Nothing left to fill in.' : 'Not enough past months to know your usual yet.'));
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
    toast(n ? `${n} budget${n === 1 ? '' : 's'} saved.` : 'Budgets removed.');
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
  for (const r of budgetRows(m)) {
    const l = budgetLevel(r);
    if (l > (seen[r.cat] || 0)) {
      seen[r.cat] = l;
      msgs.push(l === 100 ? `<b>${esc(r.label)}</b> is ${esc(fmt(r.spent - r.limit))} over budget` : `<b>${esc(r.label)}</b> has used ${Math.round(r.used * 100)}% of its budget, ${esc(fmt(r.limit - r.spent))} left`);
    }
  }
  if (!msgs.length) return;
  save();
  showWhenFree('⚠️ ' + msgs.join('; ') + '.', msgs.some(x => x.includes('over budget')));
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
  return `<section class="card"><h2>Budgets</h2>
    <p class="muted small">${rows.length ? `${rows.length} monthly budget${rows.length === 1 ? '' : 's'}: ${rows.map(r => `${esc(r.label)} ${esc(fmt(r.limit))}`).join(', ')}.` : 'No budgets yet. Set a monthly limit per category and see your progress on Overview.'}</p>
    <button class="primary" style="width:100%" data-budgetedit>${rows.length ? 'Edit budgets' : 'Set budgets'}</button></section>`;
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
  if (rows.length) parts.push(over.length ? `You went over ${over.length} of your ${rows.length} budgets: ${over.slice(0, 3).map(b => `${b.label} (+${plainFmt(b.spent - b.limit)})`).join(', ')}${over.length > 3 ? ', …' : '.'}` : `You stayed within all ${rows.length} of your budgets.`);
  if (tot) parts.push(tot.spent > tot.limit ? `All spending was ${plainFmt(tot.spent - tot.limit)} over your limit of ${plainFmt(tot.limit)}.` : `All spending was ${plainFmt(tot.limit - tot.spent)} under your limit of ${plainFmt(tot.limit)}.`);
  return parts.join(' ');
}
