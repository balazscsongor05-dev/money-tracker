'use strict';
/* Money Tracker – your categories: create, rename, merge, delete, change type, and each category's shop rules.
   Some built-in categories have a job in the app (Groceries ← Lidl receipts, Subscriptions ← reminders, Savings ←
   balance sheet, Bank fees ← report suggestions, Salary/Refunds/… ← what the bank says a payment is). They keep that
   job when renamed: each carries a `role` (its original name), and the app asks R('Groceries') for today's name.
   Five can't be changed at all, because the app's own logic is built on them (cash wallet, the "unsorted" ones…). */

const R = role => { const c = state.categories.find(x => x.role === role); return c ? c.name : role; };
const roleOf = name => { const c = state.categories.find(x => x.name === name); return (c && c.role) || name; };
const lockedCat = n => [CASH, VIA, IGN, 'Other', 'Other income'].includes(n);
const RESERVED = () => [LOAN_CAT, '*', '__loan'].map(s => s.toLowerCase());
const KIND_ORDER = ['expense', 'income', 'invest', 'ignore'];

/* Subcategories: one level, inside a Spending or Income category (`parent`), always the same type as it.
   Transactions and shop rules can go into a subcategory; totals (Overview, Profit & loss, budgets, reports) count it
   in its main category, and tapping that on Overview shows the split. */
const catObj = n => state.categories.find(x => x.name === n);
const parentOf = n => { const c = catObj(n); return c && c.parent && catObj(c.parent) ? c.parent : null; };
const topOf = n => parentOf(n) || n;
const catLabel = n => (parentOf(n) ? `${cn(parentOf(n))} › ${cn(n)}` : cn(n));
const childrenOf = n => state.categories.filter(c => c.parent === n);
const inCat = (t, f) => { const c = catOf(t); return c === f || topOf(c) === f; };
const canHaveSubs = c => !!c && !lockedCat(c.name) && !c.parent && (c.kind === 'expense' || c.kind === 'income');
const canBeSub = c => !c || (!lockedCat(c.name) && !childrenOf(c.name).length);
// Categories of one type in list order: each main category followed by its subcategories.
function catTree(kind) {
  const out = [], all = state.categories.filter(c => c.kind === kind);
  for (const c of all) if (!parentOf(c.name)) { out.push({ c, sub: false }); all.filter(x => x.parent === c.name).forEach(x => out.push({ c: x, sub: true })); }
  return out;
}

// Overview: what's inside a main category this month.
function openSplit(cat, s) {
  const kids = childrenOf(cat).map(c => [c.name, s.bySub[c.name] || 0]).filter(([, v]) => v > 0.5).sort((a, b) => b[1] - a[1]);
  const total = (kindOf(cat) === 'income' ? s.incByCat : s.byCat)[cat] || 0, rest = total - kids.reduce((a, [, v]) => a + v, 0);
  const rows = rest > 0.5 ? [...kids, [null, rest]] : kids, max = Math.max(...rows.map(([, v]) => v), 1);
  sheet.show(`
    <h2>${esc(cn(cat))}</h2>
    <p class="muted small">${L('{amount} in {month}. Tap a line to see its transactions.', { amount: esc(fmt(total)), month: esc(monthLabel(ui.month)) })}</p>
    <ul class="budgetlist splitlist">${rows.map(([c, v]) => `<li data-splitgo="${esc(c || '')}">
      <div class="brow"><b>${c ? esc(cn(c)) : `<span class="muted">${L('Not in a subcategory')}</span>`}</b><span><b>${esc(fmt(v))}</b> <span class="muted">${total ? Math.round(v / total * 100) : 0}%</span></span></div>
      <div class="bbar"><i style="width:${(v / max * 100).toFixed(1)}%"></i></div></li>`).join('')}</ul>
    <div class="row2 sticky-actions"><button id="spClose">${L('Close')}</button><button class="primary" id="spAll">${L('All {cat}', { cat: esc(cn(cat)) })}</button></div>`);
  const go = f => { sheet.hide(); ui.catFilter = f; ui.search = ''; location.hash = '#transactions'; };
  document.querySelectorAll('[data-splitgo]').forEach(li => li.onclick = () => go(li.dataset.splitgo || cat));
  $('#spAll').onclick = () => go(cat);
  $('#spClose').onclick = () => sheet.hide();
}
const KIND_HINT = new Proxy({ expense: 'counts as spending', income: 'counts as income', invest: 'money into investments: neither spending nor income', ignore: 'not counted anywhere (moving your own money)' }, { get: (o, k) => (k in o ? L(o[k]) : undefined) });

function catUse() {
  const n = {};
  for (const t of state.txs) if (!t.excluded) { const c = catOf(t); n[c] = (n[c] || 0) + 1; }
  return n;
}

function categoriesCardHtml() {
  const use = catUse();
  return `<section class="card"><h2>${L('Categories')}</h2>
    <p class="muted small">${L('Tap one to rename it, change its type, add subcategories, merge it into another, delete it or edit its shop rules.')}</p>
    ${KIND_ORDER.map(k => {
      const cs = catTree(k);
      return cs.length ? `<h3 class="small muted cathead">${esc(KIND_LABEL[k])}</h3><ul class="list catlist">${cs.map(({ c, sub }) => `<li data-catedit="${esc(c.name)}" class="${sub ? 'subcat' : ''}"><span class="catname">${sub ? '<span class="muted" style="margin-right:.4rem">↳</span>' : ''}${catIcon(c.name, true)}${esc(cn(c.name))}${lockedCat(c.name) ? ' <span class="muted small">🔒</span>' : ''}</span><span class="muted small">${use[c.name] || 0} ›</span></li>`).join('')}</ul>` : '';
    }).join('')}
    <button class="primary" style="width:100%;margin-top:.75rem" data-catnew>+ ${L('New category')}</button></section>`;
}
function wireCategoriesCard(root) {
  root.querySelectorAll('[data-catedit]').forEach(li => li.onclick = () => openCategoryForm(li.dataset.catedit));
  root.querySelectorAll('[data-catnew]').forEach(b => b.onclick = () => openCategoryForm(null));
}

const kindChips = (sel, disabled) => `<div class="chips" id="cKind">${KIND_ORDER.map(k => `<button type="button" class="chipbtn${k === sel ? ' on' : ''}" data-kind="${k}" ${disabled ? 'disabled' : ''}>${esc(KIND_LABEL[k])}</button>`).join('')}</div>
  <p class="hint" id="cKindHint">${esc(KIND_HINT[sel])}</p>`;
function nameProblem(name, self) {
  if (!name) return L('Give it a name.');
  if (RESERVED().includes(name.toLowerCase())) return L('“{name}” is used by the app. Pick another name.', { name });
  if (state.categories.some(c => c.name !== self && (c.name.toLowerCase() === name.toLowerCase() || cn(c.name).toLowerCase() === name.toLowerCase()))) return L('There\'s already a category called “{name}”.', { name });
  return '';
}

function openCategoryForm(name, newParent) {
  const c = name && state.categories.find(x => x.name === name);
  if (name && !c) return;
  const parents = state.categories.filter(p => p !== c && canHaveSubs(p));
  let parent = c ? parentOf(c.name) : newParent || null;
  const locked = c && lockedCat(c.name), use = catUse(), n = c ? use[c.name] || 0 : 0;
  const rules = c ? state.rules.filter(r => r.cat === c.name) : [];
  const others = k => state.categories.filter(x => x !== c && x.kind === k).map(x => x.name);
  const targetSel = (id, def) => `<select class="field" id="${id}">${KIND_ORDER.map(k => { const o = state.categories.filter(x => x !== c && x.kind === k); return o.length ? `<optgroup label="${esc(KIND_LABEL[k])}">${o.map(x => `<option value="${esc(x.name)}" ${x.name === def ? 'selected' : ''}>${esc(cn(x.name))}</option>`).join('')}</optgroup>` : ''; }).join('')}</select>`;
  let kind = c ? c.kind : parent ? kindOf(parent) : 'expense';
  const kids = c ? childrenOf(c.name) : [];
  const parentSel = canBeSub(c) && !locked && parents.length ? `<label class="small" style="display:block;margin-top:.75rem">${L('Inside')}<select class="field" id="cParent">
      <option value="">${L('— nothing: a main category —')}</option>${KIND_ORDER.filter(k => k === 'expense' || k === 'income').map(k => { const o = parents.filter(p => p.kind === k); return o.length ? `<optgroup label="${esc(KIND_LABEL[k])}">${o.map(p => `<option value="${esc(p.name)}" ${p.name === parent ? 'selected' : ''}>${esc(cn(p.name))}</option>`).join('')}</optgroup>` : ''; }).join('')}</select></label>
      <p class="hint">${L('A subcategory counts in its main category\'s total; tap that on Overview to see the split.')}</p>` : '';
  sheet.show(`
    <h2>${c ? esc(cn(c.name)) : parent ? L('New subcategory in {cat}', { cat: esc(cn(parent)) }) : L('New category')}</h2>
    ${c ? `<p class="muted small">${Ln(n, '{n} transaction', '{n} transactions')} · ${Ln(rules.length, '{n} shop rule', '{n} shop rules')}${budgets()[c.name] ? ' · ' + L('budget {amount}/month', { amount: esc(fmt(budgets()[c.name])) }) : ''}</p>` : ''}
    ${locked ? `<p class="small">🔒 ${L('The app needs this category for its own logic, so it can\'t be renamed, merged, deleted or change type. You can still edit its shop rules.')}</p>` : ''}
    <label class="small">${L('Name')}<input class="field" id="cName" value="${c ? esc(cn(c.name)) : ''}" ${locked ? 'disabled' : ''} autocomplete="off" maxlength="40" placeholder="${esc(L('e.g. Gym'))}"></label>
    ${parentSel}
    <p class="small" style="margin:.75rem 0 .3rem">${L('Type')}</p>
    ${kindChips(kind, locked || !!parent)}
    <p class="hint" id="cKindSub" ${parent ? '' : 'hidden'}>${L('Same as its main category.')}</p>
    ${c && canHaveSubs(c) ? `<h3 class="small" style="margin:1rem 0 .3rem">${L('Subcategories')}</h3>
      ${kids.length ? `<div class="chips">${kids.map(k => `<button type="button" class="chipbtn" data-catedit="${esc(k.name)}">${esc(cn(k.name))}</button>`).join('')}</div>` : `<p class="hint" style="margin-top:0">${L('None yet, e.g. Coffee or Delivery inside Eating out.')}</p>`}
      <button type="button" id="cAddSub" style="width:100%;margin-top:.5rem">+ ${L('Add a subcategory')}</button>` : ''}
    ${c ? `<h3 class="small" style="margin:1rem 0 .3rem">${L('Shop rules')}</h3>
      <p class="hint" style="margin-top:0">${L('Payments whose description has one of these words go into {cat}.', { cat: esc(cn(c.name)) })}</p>
      <ul class="list rulelist" id="cRules">${rules.map(r => `<li><span><b>${esc(r.kw)}</b></span><button data-rmkw="${esc(r.kw)}" aria-label="${esc(L('Delete rule {kw}', { kw: r.kw }))}">✕</button></li>`).join('') || `<li class="muted small">${L('No rules yet.')}</li>`}</ul>
      <div class="row2" style="margin-top:.5rem"><input class="field" id="cKw" placeholder="${esc(L('Shop word, e.g. lidl'))}" autocomplete="off" autocapitalize="none"><button id="cAddKw">${L('Add rule')}</button></div>` : ''}
    <div class="row2 sticky-actions"><button id="cCancel">${L('Cancel')}</button><button class="primary" id="cSave">${c ? L('Save') : L('Create')}</button></div>
    ${c && !locked ? `<details class="catmore"><summary>${L('Merge into another category')}</summary>
        <p class="hint">${kids.length ? L('Its subcategories move along.') + ' ' : ''}${L('All of {cat}\'s transactions, shop rules and budget move to the one you pick, and {cat} disappears.', { cat: esc(cn(c.name)) })}</p>
        ${targetSel('cMergeTo', others(c.kind)[0])}<button id="cMerge" style="width:100%;margin-top:.5rem">${L('Merge')}</button></details>
      <details class="catmore"><summary>${L('Delete this category')}</summary>
        <p class="hint">${kids.length ? L('Its subcategories ({list}) are kept: inside the one you pick if it can have subcategories, otherwise as main categories.', { list: kids.map(k => esc(cn(k.name))).join(', ') }) + ' ' : ''}${n ? Ln(n, 'Its {n} transaction and shop rules go to:', 'Its {n} transactions and shop rules go to:') : L('Nothing is in it. Shop rules, if any, go to:')}</p>
        ${targetSel('cDelTo', c.kind === 'income' ? 'Other income' : c.kind === 'expense' ? 'Other' : others(c.kind)[0] || 'Other')}<button class="danger" id="cDelete" style="width:100%;margin-top:.5rem">${L('Delete {cat}', { cat: esc(cn(c.name)) })}</button></details>` : ''}`);
  const setKind = k => {
    kind = k;
    document.querySelectorAll('#cKind [data-kind]').forEach(x => x.classList.toggle('on', x.dataset.kind === k));
    $('#cKindHint').textContent = KIND_HINT[k];
  };
  if (!locked) document.querySelectorAll('#cKind [data-kind]').forEach(b => b.onclick = () => setKind(b.dataset.kind));
  if ($('#cParent')) $('#cParent').onchange = e => {
    parent = e.target.value || null;
    document.querySelectorAll('#cKind [data-kind]').forEach(x => (x.disabled = !!parent));
    $('#cKindSub').hidden = !parent;
    if (parent) setKind(kindOf(parent));
  };
  document.querySelectorAll('#sheet .chips [data-catedit]').forEach(b => b.onclick = () => openCategoryForm(b.dataset.catedit));
  if ($('#cAddSub')) $('#cAddSub').onclick = () => openCategoryForm(null, c.name);
  $('#cCancel').onclick = () => sheet.hide();
  $('#cSave').onclick = () => {
    if (!c) {
      const nm = $('#cName').value.trim(), bad = nameProblem(nm, null);
      if (bad) return toast(esc(bad), true);
      state.categories.push(parent ? { name: nm, kind: kindOf(parent), parent } : { name: nm, kind });
      save(); sheet.hide(); render(); return toast(parent ? L('Subcategory “{name}” created in {cat}.', { name: esc(nm), cat: esc(cn(parent)) }) : L('Category “{name}” created ({kind}).', { name: esc(nm), kind: esc(KIND_LABEL[kind]) }));
    }
    if (locked) { sheet.hide(); return; }
    // A built-in category shows its translated name; leaving that as it is keeps the original name.
    const typed = $('#cName').value.trim(), nm = typed === cn(c.name) ? c.name : typed, bad = nameProblem(nm, c.name);
    if (bad) return toast(esc(bad), true);
    const msgs = [];
    if (nm !== c.name) { msgs.push(L('renamed to “{name}”', { name: esc(nm) })); renameCategory(c.name, nm); }
    if ((parent || null) !== (parentOf(c.name) || null)) {
      if (parent) {
        c.parent = parent; kind = kindOf(parent); msgs.push(L('now inside {cat}', { cat: esc(cn(parent)) }));
        if (budgets()[c.name]) { delete budgets()[c.name]; msgs.push(L('its budget was removed (budgets are for main categories)')); }
        if (state.essential) state.essential = state.essential.filter(x => x !== c.name);
      } else { delete c.parent; msgs.push(L('now a main category')); }
    }
    if (kind !== c.kind) { c.kind = kind; childrenOf(c.name).forEach(k => (k.kind = kind)); msgs.push(L('now {kind}', { kind: esc(KIND_LABEL[kind]) })); }
    save(); sheet.hide(); render();
    toast(msgs.length ? `${esc(cn(name))}: ${msgs.join(', ')}.` : L('No changes.'));
  };
  if (c) {
    const addKw = () => {
      const kw = $('#cKw').value.trim().toLowerCase(); if (!kw) return;
      const was = state.rules.find(r => r.kw === kw);
      state.rules = state.rules.filter(r => r.kw !== kw);
      state.rules.unshift({ kw, cat: c.name }); save(); openCategoryForm(c.name);
      toast(was && was.cat !== c.name ? L('“{kw}” moved here from {cat}.', { kw: esc(kw), cat: esc(cn(was.cat)) }) : L('Rule added: “{kw}” → {cat}.', { kw: esc(kw), cat: esc(cn(c.name)) }));
    };
    $('#cAddKw').onclick = addKw;
    $('#cKw').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); addKw(); } };
    document.querySelectorAll('[data-rmkw]').forEach(b => b.onclick = () => { state.rules = state.rules.filter(r => r.kw !== b.dataset.rmkw); save(); openCategoryForm(c.name); });
  }
  if ($('#cMerge')) $('#cMerge').onclick = () => {
    const to = $('#cMergeTo').value; if (!to) return;
    if (!confirm(Ln(n, 'Merge {from} into {to}? {n} transaction moves to {to}.', 'Merge {from} into {to}? {n} transactions move to {to}.', { from: cn(c.name), to: cn(to) }))) return;
    moveCategory(c.name, to, true); save(); sheet.hide(); render(); toast(L('{from} merged into {to}.', { from: esc(cn(c.name)), to: esc(cn(to)) }));
  };
  if ($('#cDelete')) $('#cDelete').onclick = () => {
    const to = $('#cDelTo').value; if (!to) return;
    if (!confirm(L('Delete {cat}?', { cat: cn(c.name) }) + (n ? ' ' + Ln(n, 'Its {n} transaction goes to {to}.', 'Its {n} transactions go to {to}.', { to: cn(to) }) : ''))) return;
    moveCategory(c.name, to, false); save(); sheet.hide(); render(); toast(n ? L('{cat} deleted; its transactions are in {to}.', { cat: esc(cn(c.name)), to: esc(cn(to)) }) : L('{cat} deleted.', { cat: esc(cn(c.name)) }));
  };
}

// Everything that remembers a category by name follows the new name.
function renameCategory(from, to) {
  const c = state.categories.find(x => x.name === from);
  if (!state.essential) state.essential = essentials().slice(); // the default list is by name too
  c.name = to;
  for (const k of state.categories) if (k.parent === from) k.parent = to;
  for (const t of state.txs) if (t.cat === from) t.cat = to;
  for (const r of state.rules) if (r.cat === from) r.cat = to;
  state.essential = state.essential.map(x => (x === from ? to : x));
  const b = budgets(); if (from in b) { b[to] = b[from]; delete b[from]; }
  const lv = state.budgetSeen && state.budgetSeen.lv; if (lv && from in lv) { lv[to] = lv[from]; delete lv[from]; }
  if (ui.catFilter === from) ui.catFilter = to;
}
// Merge (or delete): transactions and shop rules go to `to`. Merging also adds the budget to the other's and hands
// over the category's job in the app (if `to` has none).
function moveCategory(from, to, merge) {
  const c = state.categories.find(x => x.name === from), d = state.categories.find(x => x.name === to);
  if (!state.essential) state.essential = essentials().slice();
  for (const t of state.txs) if (t.cat === from) t.cat = to;
  for (const r of state.rules) if (r.cat === from) r.cat = to;
  state.essential = state.essential.filter(x => x !== from);
  const b = budgets();
  if (from in b) { if (merge) b[to] = (b[to] || 0) + b[from]; delete b[from]; }
  if (merge && c.role && d && !d.role) d.role = c.role;
  const home = d && d.parent === from ? d : d && catObj(topOf(to));
  if (d && d.parent === from) delete d.parent; // merged into one of its own subcategories: that one becomes the main
  for (const k of childrenOf(from)) {
    if (home && canHaveSubs(home) && k !== home) { k.parent = home.name; k.kind = home.kind; } else delete k.parent;
  }
  state.categories = state.categories.filter(x => x !== c);
  if (ui.catFilter === from) ui.catFilter = to;
}

/* ---------- Category icons: a coloured circle with a line icon ----------
   Built-in categories keep theirs when renamed (by role); subcategories use their main category's; your own
   categories get a colour from their name and an icon for their type. */
const ICON = {
  cart: 'M3 4h2l2.4 10.2a1 1 0 0 0 1 .8h8.9a1 1 0 0 0 1-.8L20 8H6.2M9 20h.01M17 20h.01',
  food: 'M7 3v8M5 3v4a2 2 0 0 0 4 0V3M7 11v10M17 3c-2 1-3 4-3 7h3v11',
  bus: 'M6 17V6a3 3 0 0 1 3-3h6a3 3 0 0 1 3 3v11M4 17h16M8 21v-4M16 21v-4M6 11h12',
  bag: 'M5 8h14l-1 13H6zM9 8V6a3 3 0 0 1 6 0v2',
  bolt: 'M13 2L4 14h7l-1 8 9-12h-7z',
  repeat: 'M17 2l3 3-3 3M4 11V9a4 4 0 0 1 4-4h12M7 22l-3-3 3-3M20 13v2a4 4 0 0 1-4 4H4',
  heart: 'M20.8 5.6a5 5 0 0 0-7.6.6L12 7.5l-1.2-1.3a5 5 0 0 0-7.6 6.5L12 21l8.8-8.3a5 5 0 0 0 0-7.1z',
  plane: 'M10 14l-6-2 1-2 7 1 5-6a1.5 1.5 0 0 1 2 2l-6 5 1 7-2 1-2-6-3 2v3l-1.5.5L4.5 17 2 15.5 2.5 14h3z',
  ticket: 'M3 8a2 2 0 0 0 0 4v4h18v-4a2 2 0 0 1 0-4V4H3zM14 4v16',
  bank: 'M3 10l9-6 9 6M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 21h18',
  cash: 'M3 6h18v12H3zM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM6 9v.01M18 15v.01',
  out: 'M7 17L17 7M8 7h9v9',
  in: 'M17 7L7 17M16 17H7V8',
  dots: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM8 12h.01M12 12h.01M16 12h.01',
  briefcase: 'M3 8h18v12H3zM8 8V5h8v3M3 13h18',
  percent: 'M19 5L5 19M7 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM17 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
  refund: 'M9 14L4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3',
  plus: 'M12 5v14M5 12h14',
  coin: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v10M9.5 9.5c0-1.2 1.1-2 2.5-2s2.5.8 2.5 2-1.1 1.7-2.5 2-2.5.8-2.5 2 1.1 2 2.5 2 2.5-.8 2.5-2',
  chart: 'M4 18l5-6 4 3 7-9M14 6h6v6',
  vault: 'M4 5h16v14H4zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM12 12h.01M4 19v2M20 19v2',
  eyeoff: 'M3 3l18 18M10.6 5.1A9.8 9.8 0 0 1 12 5c5 0 9 5 9 7a11 11 0 0 1-2.3 3.2M6.2 6.2C4 7.7 3 10.5 3 12c0 2 4 7 9 7a9.6 9.6 0 0 0 4.6-1.2M9.9 9.9a3 3 0 0 0 4.2 4.2',
  hand: 'M7 11l3-3 3 2 4-4 4 4-6 6-3-2-2 2-4-4zM3 13l4 4',
  tag: 'M3 12V3h9l9 9-9 9zM7.5 7.5h.01',
};
let catLookTable = null; // built on first use: CASH, VIA and IGN come from app.js, which loads after this file
const CAT_LOOK = () => catLookTable || (catLookTable = {
  'Groceries': ['cart', '#2F8F66'], 'Eating out': ['food', '#D0661F'], 'Transport': ['bus', '#3A7BD5'], 'Shopping': ['bag', '#D04F8A'],
  'Bills & utilities': ['bolt', '#C99A0E'], 'Subscriptions': ['repeat', '#8B5CC9'], 'Health & beauty': ['heart', '#D9475B'],
  'Travel': ['plane', '#2A9DA8'], 'Entertainment': ['ticket', '#C9483F'], 'Bank fees': ['bank', '#6B7A72'], [CASH]: ['cash', '#3E9A57'],
  'Transfers out': ['out', '#7A8A99'], 'Other': ['dots', '#8A8F7A'],
  'Salary': ['briefcase', '#1F7A57'], [VIA]: ['bank', '#2F8F66'], 'Interest': ['percent', '#B8860B'], 'Transfers in': ['in', '#3A7BD5'],
  'Refunds': ['refund', '#2A9DA8'], 'Other income': ['coin', '#C99A0E'], 'Investments': ['chart', '#7A55C2'],
  'Savings': ['vault', '#1F7A57'], 'Top-ups': ['plus', '#7A8A99'], [IGN]: ['eyeoff', '#8A8F86'], [LOAN_CAT]: ['hand', '#C77B3A'],
});
const CAT_PALETTE = ['#2F8F66', '#D0661F', '#3A7BD5', '#D04F8A', '#8B5CC9', '#2A9DA8', '#C99A0E', '#C9483F'];
const KIND_ICON = { expense: 'tag', income: 'coin', invest: 'chart', ignore: 'eyeoff' };
function catLook(name) {
  const top = topOf(name), built = CAT_LOOK()[roleOf(top)] || CAT_LOOK()[top];
  if (built) return { icon: built[0], color: built[1] };
  let h = 0; for (const ch of top) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return { icon: KIND_ICON[kindOf(top)] || 'tag', color: CAT_PALETTE[h % CAT_PALETTE.length] };
}
const catColor = name => catLook(name).color;
function catIcon(name, small) {
  const { icon, color } = catLook(name);
  return `<span class="caticon${small ? ' sm' : ''}" style="--c:${color}" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${ICON[icon]}"/></svg></span>`;
}
