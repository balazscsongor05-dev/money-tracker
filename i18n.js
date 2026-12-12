'use strict';
/* Money Tracker – languages: English (the text written in the code), Hungarian and German.
   L('English text with {name}', { name }) gives the text in the chosen language (lang.js has the translations;
   anything missing stays in English). Ln(n, 'one form', 'other form', vars) picks the English plural first.
   Text that goes into HTML is written with its tags in the translation too; values passed in are inserted as given
   (escape them first where needed). The choice is kept in localStorage ('mt-lang'), so it applies before the data loads. */

const LANGS = { en: 'English', hu: 'Magyar', de: 'Deutsch' };
// English keeps the phone's own date and number style (as before); the others use their country's.
const LOCALES = { en: undefined, hu: 'hu-HU', de: 'de-DE' };
let LANG = (() => { try { const l = localStorage.getItem('mt-lang'); return LANGS[l] ? l : 'en'; } catch (e) { return 'en'; } })();
const LOC = () => LOCALES[LANG];
const L10N_COL = { hu: 0, de: 1 };
let L10N_DATA = {}; // lang.js: { 'English': ['Magyar', 'Deutsch'] }

function L(s, v) {
  let out = s;
  if (LANG !== 'en') { const row = L10N_DATA[s]; if (row && row[L10N_COL[LANG]]) out = row[L10N_COL[LANG]]; }
  return v ? out.replace(/\{(\w+)\}/g, (m, k) => (k in v ? v[k] : m)) : out;
}
const Ln = (n, one, many, v) => L(n === 1 ? one : many, { n, ...v });

function setLang(l) {
  if (!LANGS[l]) return;
  LANG = l;
  try { localStorage.setItem('mt-lang', l); } catch (e) {}
  applyStaticText();
}
// Text written in index.html: elements with data-t="English text"
function applyStaticText() {
  document.documentElement.lang = LANG;
  document.querySelectorAll('[data-t]').forEach(el => { el.textContent = L(el.dataset.t); });
}

// Built-in categories are shown in the chosen language while they keep their original (English) name.
// Categories you made or renamed are shown as you named them.
const BUILTIN_CAT_NAMES = new Set(['Groceries', 'Eating out', 'Transport', 'Shopping', 'Bills & utilities', 'Subscriptions', 'Health & beauty',
  'Travel', 'Entertainment', 'Bank fees', 'Cash', 'Transfers out', 'Other', 'Salary', 'Income via my bank', 'Interest', 'Transfers in', 'Refunds',
  'Other income', 'Investments', 'Savings', 'Top-ups', 'Internal (ignored)', 'Loan']);
const cn = name => (name && BUILTIN_CAT_NAMES.has(name) ? L(name) : name);
// Lidl product names and groups (receipt.js) are keys too; shown translated when lang.js has them.
const pn = name => L(name);
