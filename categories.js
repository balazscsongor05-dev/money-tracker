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
const KIND_HINT = { expense: 'counts as spending', income: 'counts as income', invest: 'money into investments: neither spending nor income', ignore: 'not counted anywhere (moving your own money)' };

function catUse() {
  const n = {};
  for (const t of state.txs) if (!t.excluded) { const c = catOf(t); n[c] = (n[c] || 0) + 1; }
  return n;
}

function categoriesCardHtml() {
  const use = catUse();
  return `<section class="card"><h2>Categories</h2>
    <p class="muted small">Tap one to rename it, change its type, merge it into another, delete it or edit its shop rules.</p>
    ${KIND_ORDER.map(k => {
      const cs = state.categories.filter(c => c.kind === k);
      return cs.length ? `<h3 class="small muted cathead">${esc(KIND_LABEL[k])}</h3><ul class="list catlist">${cs.map(c => `<li data-catedit="${esc(c.name)}"><span>${esc(c.name)}${lockedCat(c.name) ? ' <span class="muted small">🔒</span>' : ''}</span><span class="muted small">${use[c.name] || 0} ›</span></li>`).join('')}</ul>` : '';
    }).join('')}
    <button class="primary" style="width:100%;margin-top:.75rem" data-catnew>+ New category</button></section>`;
}
function wireCategoriesCard(root) {
  root.querySelectorAll('[data-catedit]').forEach(li => li.onclick = () => openCategoryForm(li.dataset.catedit));
  root.querySelectorAll('[data-catnew]').forEach(b => b.onclick = () => openCategoryForm(null));
}

const kindChips = (sel, disabled) => `<div class="chips" id="cKind">${KIND_ORDER.map(k => `<button type="button" class="chipbtn${k === sel ? ' on' : ''}" data-kind="${k}" ${disabled ? 'disabled' : ''}>${esc(KIND_LABEL[k])}</button>`).join('')}</div>
  <p class="hint" id="cKindHint">${esc(KIND_HINT[sel])}</p>`;
function nameProblem(name, self) {
  if (!name) return 'Give it a name.';
  if (RESERVED().includes(name.toLowerCase())) return `“${name}” is used by the app. Pick another name.`;
  if (state.categories.some(c => c.name !== self && c.name.toLowerCase() === name.toLowerCase())) return `There's already a category called “${name}”.`;
  return '';
}

function openCategoryForm(name) {
  const c = name && state.categories.find(x => x.name === name);
  if (name && !c) return;
  const locked = c && lockedCat(c.name), use = catUse(), n = c ? use[c.name] || 0 : 0;
  const rules = c ? state.rules.filter(r => r.cat === c.name) : [];
  const others = k => state.categories.filter(x => x !== c && x.kind === k).map(x => x.name);
  const targetSel = (id, def) => `<select class="field" id="${id}">${KIND_ORDER.map(k => { const o = state.categories.filter(x => x !== c && x.kind === k); return o.length ? `<optgroup label="${esc(KIND_LABEL[k])}">${o.map(x => `<option ${x.name === def ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</optgroup>` : ''; }).join('')}</select>`;
  let kind = c ? c.kind : 'expense';
  sheet.show(`
    <h2>${c ? esc(c.name) : 'New category'}</h2>
    ${c ? `<p class="muted small">${n} transaction${n === 1 ? '' : 's'} · ${rules.length} shop rule${rules.length === 1 ? '' : 's'}${budgets()[c.name] ? ` · budget ${esc(fmt(budgets()[c.name]))}/month` : ''}</p>` : ''}
    ${locked ? '<p class="small">🔒 The app needs this category for its own logic, so it can\'t be renamed, merged, deleted or change type. You can still edit its shop rules.</p>' : ''}
    <label class="small">Name<input class="field" id="cName" value="${c ? esc(c.name) : ''}" ${locked ? 'disabled' : ''} autocomplete="off" maxlength="40" placeholder="e.g. Gym"></label>
    <p class="small" style="margin:.75rem 0 .3rem">Type</p>
    ${kindChips(kind, locked)}
    ${c ? `<h3 class="small" style="margin:1rem 0 .3rem">Shop rules</h3>
      <p class="hint" style="margin-top:0">Payments whose description has one of these words go into ${esc(c.name)}.</p>
      <ul class="list rulelist" id="cRules">${rules.map(r => `<li><span><b>${esc(r.kw)}</b></span><button data-rmkw="${esc(r.kw)}" aria-label="Delete rule ${esc(r.kw)}">✕</button></li>`).join('') || '<li class="muted small">No rules yet.</li>'}</ul>
      <div class="row2" style="margin-top:.5rem"><input class="field" id="cKw" placeholder="Shop word, e.g. lidl" autocomplete="off" autocapitalize="none"><button id="cAddKw">Add rule</button></div>` : ''}
    <div class="row2 sticky-actions"><button id="cCancel">Cancel</button><button class="primary" id="cSave">${c ? 'Save' : 'Create'}</button></div>
    ${c && !locked ? `<details class="catmore"><summary>Merge into another category</summary>
        <p class="hint">All of ${esc(c.name)}'s transactions${rules.length ? ', shop rules' : ''}${budgets()[c.name] ? ' and budget' : ''} move to the one you pick, and ${esc(c.name)} disappears.</p>
        ${targetSel('cMergeTo', others(c.kind)[0])}<button id="cMerge" style="width:100%;margin-top:.5rem">Merge</button></details>
      <details class="catmore"><summary>Delete this category</summary>
        <p class="hint">${n ? `Its ${n} transaction${n === 1 ? '' : 's'}${rules.length ? ' and shop rules' : ''} go to:` : 'Nothing is in it. Shop rules, if any, go to:'}</p>
        ${targetSel('cDelTo', c.kind === 'income' ? 'Other income' : c.kind === 'expense' ? 'Other' : others(c.kind)[0] || 'Other')}<button class="danger" id="cDelete" style="width:100%;margin-top:.5rem">Delete ${esc(c.name)}</button></details>` : ''}`);
  if (!locked) document.querySelectorAll('#cKind [data-kind]').forEach(b => b.onclick = () => {
    kind = b.dataset.kind;
    document.querySelectorAll('#cKind [data-kind]').forEach(x => x.classList.toggle('on', x === b));
    $('#cKindHint').textContent = KIND_HINT[kind];
  });
  $('#cCancel').onclick = () => sheet.hide();
  $('#cSave').onclick = () => {
    if (!c) {
      const nm = $('#cName').value.trim(), bad = nameProblem(nm, null);
      if (bad) return toast(esc(bad), true);
      state.categories.push({ name: nm, kind });
      save(); sheet.hide(); render(); return toast(`Category “${esc(nm)}” created (${esc(KIND_LABEL[kind])}).`);
    }
    if (locked) { sheet.hide(); return; }
    const nm = $('#cName').value.trim(), bad = nameProblem(nm, c.name);
    if (bad) return toast(esc(bad), true);
    const msgs = [];
    if (nm !== c.name) { msgs.push(`renamed to “${esc(nm)}”`); renameCategory(c.name, nm); }
    if (kind !== c.kind) { c.kind = kind; msgs.push(`now ${esc(KIND_LABEL[kind])}`); }
    save(); sheet.hide(); render();
    toast(msgs.length ? `${esc(name)}: ${msgs.join(', ')}.` : 'No changes.');
  };
  if (c) {
    const addKw = () => {
      const kw = $('#cKw').value.trim().toLowerCase(); if (!kw) return;
      const was = state.rules.find(r => r.kw === kw);
      state.rules = state.rules.filter(r => r.kw !== kw);
      state.rules.unshift({ kw, cat: c.name }); save(); openCategoryForm(c.name);
      toast(was && was.cat !== c.name ? `“${esc(kw)}” moved here from ${esc(was.cat)}.` : `Rule added: “${esc(kw)}” → ${esc(c.name)}.`);
    };
    $('#cAddKw').onclick = addKw;
    $('#cKw').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); addKw(); } };
    document.querySelectorAll('[data-rmkw]').forEach(b => b.onclick = () => { state.rules = state.rules.filter(r => r.kw !== b.dataset.rmkw); save(); openCategoryForm(c.name); });
  }
  if ($('#cMerge')) $('#cMerge').onclick = () => {
    const to = $('#cMergeTo').value; if (!to) return;
    if (!confirm(`Merge ${c.name} into ${to}? ${n} transaction${n === 1 ? '' : 's'} move to ${to}.`)) return;
    moveCategory(c.name, to, true); save(); sheet.hide(); render(); toast(`${esc(c.name)} merged into ${esc(to)}.`);
  };
  if ($('#cDelete')) $('#cDelete').onclick = () => {
    const to = $('#cDelTo').value; if (!to) return;
    if (!confirm(`Delete ${c.name}?${n ? ` Its ${n} transaction${n === 1 ? '' : 's'} go to ${to}.` : ''}`)) return;
    moveCategory(c.name, to, false); save(); sheet.hide(); render(); toast(`${esc(c.name)} deleted${n ? `; its transactions are in ${esc(to)}` : ''}.`);
  };
}

// Everything that remembers a category by name follows the new name.
function renameCategory(from, to) {
  const c = state.categories.find(x => x.name === from);
  if (!state.essential) state.essential = essentials().slice(); // the default list is by name too
  c.name = to;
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
  state.categories = state.categories.filter(x => x !== c);
  if (ui.catFilter === from) ui.catFilter = to;
}
