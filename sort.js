'use strict';
/* Money Tracker – quick sort: the month's uncategorised transactions ("Other", "Other income") one at a time,
   biggest first. Tap a category; with "Always" on, the shop is remembered (a rule), so its other payments – now and
   in future imports – are sorted too. A new category can be made on the spot. */

const UNSORTED = ['Other', 'Other income'];
const sortable = t => !t.excluded && !t.loan && UNSORTED.includes(catOf(t)) && !(t.manual && t.cat);
const unsortedIn = m => monthStats(m).txs.filter(sortable).sort((a, b) => Math.abs(hufOf(b) || 0) - Math.abs(hufOf(a) || 0));
// The rule keyword: the shop's name without payment codes ("Spotify P49158C3CD" → "spotify").
const ruleKey = t => {
  const k = tidyName(t.desc).toLowerCase().replace(/^(atutalas neki|átutalás neki|atutalas tole|átutalás tőle|to|from):\s*/i, '').trim();
  return k.length >= 3 ? k : t.desc.toLowerCase();
};
// Categories used most often first, so the likely ones are at the top.
function catsByUse(kind) {
  const use = {};
  for (const t of state.txs) { const c = catOf(t); use[c] = (use[c] || 0) + 1; }
  return state.categories.filter(c => c.kind === kind && !UNSORTED.includes(c.name) && c.name !== CASH && c.name !== VIA)
    .sort((a, b) => (use[b.name] || 0) - (use[a.name] || 0) || a.name.localeCompare(b.name)).map(c => c.name);
}

function sortCardHtml(m) {
  const list = unsortedIn(m);
  if (!list.length) return '';
  const sum = list.reduce((a, t) => a + Math.abs(hufOf(t) || 0), 0);
  return `<section class="card sortcard"><h2>${Ln(list.length, '{n} transaction without a category', '{n} transactions without a category')}</h2>
    <p class="muted small">${L('{amount} is in “{cat}” this month. Sorting it makes your charts, reports and suggestions accurate, and the app remembers each shop.', { amount: esc(fmt(sum)), cat: esc(cn('Other')) })}</p>
    <button class="primary" data-sortgo="${esc(m)}" style="width:100%">🗂 ${L('Sort them')}</button></section>`;
}
function wireSortButtons(root) { root.querySelectorAll('[data-sortgo]').forEach(b => b.onclick = () => openSorter(b.dataset.sortgo)); }

function openSorter(m) {
  const queue = unsortedIn(m), done = []; // done: {t, prevCat, ruleAdded, auto: [txs sorted by the same rule]}
  let i = 0;
  const show = () => {
    while (i < queue.length && !sortable(queue[i])) i++; // sorted meanwhile by a rule
    if (i >= queue.length) return finish();
    const t = queue[i], left = queue.slice(i).filter(sortable).length, inc = t.amount > 0;
    const key = ruleKey(t), same = state.txs.filter(x => x !== t && sortable(x) && kwMatch(x.desc, key)).length;
    const cats = catsByUse(inc ? 'income' : 'expense');
    const other = state.categories.filter(c => c.kind === 'ignore' || c.kind === 'invest').map(c => c.name);
    const btn = c => `<button class="chipbtn" data-pick="${esc(c)}">${esc(catLabel(c))}</button>`;
    sheet.show(`
      <div class="sorthead"><span class="muted small">${L('{n} sorted · {left} to go', { n: done.length, left })}</span><button class="linkbtn" id="sClose">${L('Done')}</button></div>
      <div class="sorttx">
        <div class="desc">${esc(t.desc)}</div>
        <div class="meta muted small">${esc(dayLabel(t.date))} · ${esc(SRC_LABEL[srcOf(t)])}${t.currency !== BASE ? ` · ${esc(fmt(t.amount, t.currency))}` : ''}</div>
        <div class="sortamt ${inc ? 'pos' : ''}">${inc ? '+' : ''}${esc(fmt(hufOf(t) ?? t.amount))}</div>
      </div>
      <label class="switchrow small"><input type="checkbox" id="sAlways" checked><span>${L('Always put <b>{shop}</b> here', { shop: esc(key) })}${same ? ' ' + Ln(same, '(also its {n} other payment)', '(also its {n} other payments)') : ''}</span></label>
      <div class="chips sortchips">${cats.map(btn).join('')}</div>
      <details class="small"><summary>${inc ? L('Not income…') : L('Not spending…')}</summary><div class="chips sortchips" style="margin-top:.5rem">${other.map(btn).join('')}</div></details>
      <div class="newcat"><input class="field" id="sNew" placeholder="${esc(inc ? L('+ New category, e.g. Scholarship') : L('+ New category, e.g. Sport'))}" autocomplete="off"><button id="sNewAdd">${L('Add')}</button></div>
      <div class="row2 sticky-actions"><button id="sBack" ${done.length ? '' : 'disabled'}>‹ ${L('Back')}</button><button id="sSkip">${L('Skip')}</button></div>`);
    $('#sClose').onclick = finish;
    $('#sSkip').onclick = () => { i++; show(); };
    $('#sBack').onclick = () => { const step = done.pop(); undo(step); i = queue.indexOf(step.t); show(); };
    const pick = c => {
      const always = $('#sAlways').checked, before = state.txs.filter(sortable);
      const step = { t, prevCat: t.cat, rule: null };
      if (always && !t.manual) {
        step.rule = { kw: key, cat: c, prev: state.rules.find(r => r.kw === key) };
        state.rules = state.rules.filter(r => r.kw !== key); state.rules.unshift({ kw: key, cat: c });
        delete t.cat;
        if (catOf(t) !== c) t.cat = c; // an earlier rule or a type wins over keywords: set this one directly
      } else t.cat = c;
      step.auto = before.filter(x => x !== t && !sortable(x));
      done.push(step); save(); i++; show();
    };
    document.querySelectorAll('#sheet [data-pick]').forEach(b => b.onclick = () => pick(b.dataset.pick));
    const addNew = () => {
      const name = $('#sNew').value.trim().replace(/\s+/g, ' ');
      if (!name) { $('#sNew').focus(); return; }
      const ex = state.categories.find(c => c.name.toLowerCase() === name.toLowerCase() || cn(c.name).toLowerCase() === name.toLowerCase());
      if (!ex) state.categories.push({ name, kind: inc ? 'income' : 'expense' });
      pick(ex ? ex.name : name);
    };
    $('#sNewAdd').onclick = addNew;
    $('#sNew').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); addNew(); } };
  };
  const undo = step => {
    if (!step) return;
    if (step.prevCat === undefined) delete step.t.cat; else step.t.cat = step.prevCat;
    if (step.rule) { state.rules = state.rules.filter(r => !(r.kw === step.rule.kw && r.cat === step.rule.cat)); if (step.rule.prev) state.rules.unshift(step.rule.prev); }
    save();
  };
  const finish = () => {
    sheet.hide(); render();
    const n = done.length, auto = done.reduce((a, s) => a + s.auto.length, 0), left = unsortedIn(m).length;
    if (n) toast(Ln(n, 'Sorted {n} transaction', 'Sorted {n} transactions') + (auto ? ' ' + L('and {n} more from the same shops', { n: auto }) : '') + '. ' + (left ? L('{n} left in “{cat}”.', { n: left, cat: esc(cn('Other')) }) : L('Nothing left in “{cat}” ✓', { cat: esc(cn('Other')) })));
  };
  show();
}
