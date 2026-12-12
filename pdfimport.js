'use strict';
/* Money Tracker – reading PDF statements on the phone (pdf.js, bundled in pdf/, loaded on first use).
   Four kinds are recognised:
     • Revolut account statement ("Egyedi kivonat", Hungarian): current-account transactions with the balance after
       each one, savings (vault) opening and closing balances, daily savings interest per vault, the holder's name.
     • Revolut Invest account statement (English): total value per currency at the end of the period, and each holding.
     • Lightyear statement (Hungarian): portfolio total on the value date, and each holding.
     • K&H bank account statement ("Bankszámlakivonat"): transactions, opening and closing balance, holder's name.
   Nothing leaves the phone. The parsers work on text lines, so they can be tested on a computer too. */

const HU_MONTHS = ['január', 'február', 'március', 'április', 'május', 'június', 'július', 'augusztus', 'szeptember', 'október', 'november', 'december'];
const EN_MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const iso = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

// "2026. nov. 1.", "2026. november 1.", "2026. 11. 01." -> "2026-11-01"
function huDate(s) {
  const m = String(s).match(/(\d{4})\.\s*([a-záéíóöőúüű]+|\d{1,2})\.?\s*(\d{1,2})\./i);
  if (!m) return null;
  let mo = +m[2];
  if (!mo) { const k = m[2].toLowerCase(); mo = HU_MONTHS.findIndex(n => n.startsWith(k)) + 1; }
  return mo >= 1 && mo <= 12 ? iso(m[1], mo, m[3]) : null;
}
// "30 Nov 2026" -> "2026-11-30"
function enDate(s) {
  const m = String(s).match(/(\d{1,2}) ([A-Za-z]{3})[a-z]* (\d{4})/);
  if (!m) return null;
  const mo = EN_MONTHS.indexOf(m[2].toLowerCase()) + 1;
  return mo ? iso(m[3], mo, m[1]) : null;
}
// "1 245 686,39 HUF", "-573 259,35", "102 092 Ft" -> number
const huNum = s => Number(String(s).replace(/[^\d,\-]/g, '').replace(',', '.'));
// "US$164.50", "€1,234.56" -> number
const enNum = s => Number(String(s).replace(/[^\d.\-]/g, ''));
const HU_AMOUNTS = /-?\d{1,3}(?:[   ]\d{3})*,\d{2}/g;
const ISIN_RE = /^[A-Z]{2}[A-Z0-9]{9}\d$/;
const curOfSymbol = s => /HUF|Ft/.test(s) ? 'HUF' : /€|EUR/.test(s) ? 'EUR' : /\$|USD/.test(s) ? 'USD' : /£|GBP/.test(s) ? 'GBP' : null;

// pdf.js text items -> lines [{ p, y, items: [{ x, s }], text }], top to bottom, page by page.
async function pdfToLines(data) {
  const pdfjs = await import('./pdf/pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('./pdf/pdf.worker.min.mjs', location.href).href;
  const doc = await pdfjs.getDocument({ data, isEvalSupported: false }).promise;
  const pages = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const tc = await (await doc.getPage(p)).getTextContent();
    pages.push(tc.items.map(it => ({ x: it.transform[4], y: it.transform[5], s: it.str })));
  }
  return itemsToLines(pages);
}
function itemsToLines(pages) {
  const out = [];
  pages.forEach((items, i) => {
    const its = items.filter(it => it.s && it.s.trim()).sort((a, b) => b.y - a.y || a.x - b.x);
    let cur = null;
    for (const it of its) {
      if (!cur || Math.abs(cur.y - it.y) > 3) { cur = { p: i + 1, y: it.y, items: [] }; out.push(cur); }
      cur.items.push({ x: it.x, s: it.s.trim() });
    }
  });
  out.forEach(l => { l.items.sort((a, b) => a.x - b.x); l.text = l.items.map(i => i.s).join(' '); });
  return out;
}

function parseStatementPdf(lines) {
  const all = lines.map(l => l.text).join('\n');
  if (/Lightyear-számlakivonat/.test(all)) return parseLightyearPdf(lines);
  if (/K&H Bank/.test(all) && /^BANKSZÁMLAKIVONAT/m.test(all)) return parseKhPdf(lines);
  if (/Account summary/.test(all) && /Revolut Securities/.test(all)) return parseRevolutInvestPdf(lines);
  if (/Egyedi kivonat/.test(all) && /Folyószámlák/.test(all)) return parseRevolutBankPdf(lines);
  throw new Error(L('This PDF isn\'t a statement the app can read. It reads Revolut account statements (in Hungarian), Revolut Invest statements and Lightyear statements.'));
}

/* ---------- Revolut account statement ---------- */
const PDF_TYPE = [[/kereskedő/i, 'CARD_PAYMENT'], [/feltöltés/i, 'TOPUP'], [/készpénz|atm/i, 'ATM'], [/visszatérítés/i, 'CARD_REFUND'],
  [/átváltás|csere/i, 'EXCHANGE'], [/egyéb|átutalás/i, 'TRANSFER']];
function parseRevolutBankPdf(lines) {
  const res = { kind: 'bank', from: null, to: null, owner: null, txs: [], balances: [], interest: [] };
  const per = lines.find(l => /\d{4}\. \S+ \d{1,2}\.\s*-\s*\d{4}\. \S+ \d{1,2}\./.test(l.text));
  if (per) { const [a, b] = per.text.split(/\s-\s/); res.from = huDate(a); res.to = huDate(b); }
  const isPageHead = t => /^Egyedi kivonat$|készült$|^\d{4}\. \S+ \d{1,2}\.\s*-\s*\d{4}/.test(t);
  const first = lines.find(l => l.p === 1 && !isPageHead(l.text));
  if (first && /^[A-ZÁÉÍÓÖŐÚÜŰ][A-ZÁÉÍÓÖŐÚÜŰa-záéíóöőúüű .'-]+$/.test(first.text) && first.text.split(' ').length >= 2) res.owner = first.text;

  let sec = null, cur = null, cols = {}, row = null;
  const endRow = () => { if (row) { (sec === 'curTx' ? bankRow : interestRow)(row, cols, cur, res); row = null; } };
  lines.forEach((l, i) => {
    const t = l.text, x0 = l.items[0].x;
    if (row && l.p !== row.p) endRow();
    if (isPageHead(t)) return;
    if (/Összefoglalók$/.test(t)) { endRow(); sec = /^Megtakarítási/.test(t) ? 'savSum' : /^Folyószámlák/.test(t) ? 'curSum' : null; return; }
    if (/Tranzakciókivonatok$|Transaction Statements$/.test(t)) { endRow(); cols = {}; sec = /^Megtakarítási/.test(t) ? 'savTx' : /^Folyószámlák/.test(t) ? 'curTx' : null; return; }
    const acc = t.match(/^(Személyes számla|Megtakarítások) \(([A-Z]{3})\)$/);
    if (acc) { endRow(); cur = acc[2]; return; }
    if (!sec) return;
    if (sec === 'curSum' || sec === 'savSum') {
      const k = /^Nyitóegyenleg/.test(t) ? 'open' : /^Záróegyenleg/.test(t) ? 'close' : null;
      if (!k || !cur) return;
      // The amount in the account's own currency (a converted HUF amount can come first or on the next line).
      const toks = [...l.items.slice(1), ...((lines[i + 1] && lines[i + 1].items[0].x > 300) ? lines[i + 1].items : [])].map(x => x.s);
      const tok = toks.find(s => curOfSymbol(s) === cur) || toks[0];
      if (tok != null) res.balances.push({ acct: sec === 'savSum' ? 'savings' : 'current', cur, kind: k, date: k === 'open' ? res.from : res.to, amount: huNum(tok) });
      return;
    }
    // Transaction tables
    // Column positions from the table header (its labels are spread over two or three lines)
    const pb = l.items.find(it => /^Pénz be/.test(it.s)); if (pb) cols.amt = pb.x;
    const gr = l.items.find(it => it.s === 'Gross'); if (gr && cols.num == null) cols.num = gr.x;
    if (l.items.some(it => it.s === 'Dátum')) {
      endRow();
      for (const it of l.items) { if (it.s === 'Leírás') cols.desc = it.x; if (it.s === 'Kategória') cols.cat = it.x; }
      return;
    }
    if (/^Végösszeg/.test(t)) { endRow(); return; }
    const startsRow = x0 < (cols.desc || 70) - 10 && /^\d{4}\.\s/.test(l.items[0].s);
    if (startsRow) { endRow(); row = { p: l.p, lines: [l] }; }
    else if (row) row.lines.push(l);
  });
  endRow();
  return res;
}
function bankRow(row, cols, cur, res) {
  const its = row.lines.flatMap(l => l.items), descX = cols.desc - 5, catX = (cols.cat || 1e9) - 5, amtX = (cols.amt || catX + 60) - 5;
  const dateTxt = its.filter(i => i.x < descX).map(i => i.s).join(' ');
  let desc = its.filter(i => i.x >= descX && i.x < catX).map(i => i.s).join(' ').replace(/\s+/g, ' ').trim();
  let cat = its.filter(i => i.x >= catX && i.x < amtX).map(i => i.s).join(' ').trim();
  // A long description can run into the category column and come out as one piece of text.
  const run = !cat && desc.match(/^(.*\S)\s+(Kereskedő|Egyéb|Feltöltés|Készpénz\S*|Visszatérítés|Átváltás)$/);
  if (run) { desc = run[1]; cat = run[2]; }
  const nums = (its.filter(i => i.x >= amtX).map(i => i.s).join(' ').match(HU_AMOUNTS) || []).map(huNum);
  const date = huDate(dateTxt);
  if (!date || nums.length < 2) return;
  const type = (PDF_TYPE.find(([re]) => re.test(cat)) || [, ''])[1];
  res.txs.push({ date, desc: desc || '(no description)', amount: nums[0], bal: nums[1], currency: cur || 'HUF', type });
}
function interestRow(row, cols, cur, res) {
  const its = row.lines.flatMap(l => l.items), descX = (cols.desc || 70) - 5, numX = (cols.num || 300) - 5;
  const date = huDate(its.filter(i => i.x < descX).map(i => i.s).join(' '));
  const desc = its.filter(i => i.x >= descX && i.x < numX).map(i => i.s).join(' ');
  const nums = its.filter(i => i.x >= numX).map(i => i.s).join(' ').match(HU_AMOUNTS) || [];
  if (!date || !nums.length || !/kamat/i.test(desc)) return;
  const vault = (desc.match(/„(.+?)”/) || desc.match(/"(.+?)"/) || [])[1] || 'Savings';
  res.interest.push({ date, vault, cur: cur || 'HUF', amount: huNum(nums[nums.length - 1]) });
}

/* ---------- Revolut Invest (stocks) ---------- */
function parseRevolutInvestPdf(lines) {
  const res = { kind: 'invest', values: [] };
  const per = lines.find(l => /Period/.test(l.text) && / - /.test(l.text));
  const to = per ? enDate(per.text.split(' - ').pop()) : null;
  let cur = null, sec = null, cash = {};
  for (const l of lines) {
    const m = l.text.match(/^([A-Z]{3}) (Account summary|Portfolio breakdown|Transactions)$/);
    if (m) { cur = m[1]; sec = m[2]; continue; }
    const v = res.values.find(x => x.cur === cur);
    if (sec === 'Account summary' && /^Total\b/.test(l.text) && l.items.length >= 2) {
      if (!v) res.values.push({ name: `Revolut Invest (${cur})`, cur, date: to, amount: enNum(l.items[l.items.length - 1].s), holdings: [], cash: cash[cur] || 0 });
    } else if (sec === 'Account summary' && /^Cash value\*/.test(l.text)) cash[cur] = enNum(l.items[l.items.length - 1].s);
    else if (sec === 'Portfolio breakdown' && v) {
      // Symbol, company, ISIN, quantity, price, value, % of portfolio
      const k = l.items.findIndex(i => ISIN_RE.test(i.s));
      if (k > 0 && l.items.length >= k + 4) v.holdings.push({ isin: l.items[k].s, ticker: l.items[0].s, name: l.items.slice(1, k).map(i => i.s).join(' ') || l.items[0].s,
        qty: enNum(l.items[k + 1].s), cur: curOfSymbol(l.items[k + 3].s) || cur, value: enNum(l.items[k + 3].s) });
    }
  }
  // Holdings are only trusted when they add up to the positions value (so a layout change can't make up numbers).
  for (const v of res.values) if (Math.abs(v.holdings.reduce((a, h) => a + h.value, 0) + v.cash - v.amount) > Math.max(0.05, v.amount * 0.002)) { v.holdings = null; v.cash = null; }
  if (!res.values.length || !to) throw new Error(L('Couldn\'t find the account totals in this Revolut Invest statement.'));
  return res;
}

/* ---------- Lightyear ---------- */
function parseLightyearPdf(lines) {
  const tot = lines.find(l => /^Portfólió összesen/.test(l.text));
  const vd = lines.find(l => /^Értéknap:/.test(l.text)) || lines.find(l => /^Időszak:/.test(l.text));
  const date = vd ? huDate(vd.text.split(/[–-]/).pop()) : null;
  if (!tot || !date) throw new Error(L('Couldn\'t find the portfolio total in this Lightyear statement.'));
  const txt = tot.items.slice(1).map(i => i.s).join(' ');
  const res = { name: 'Lightyear', cur: curOfSymbol(txt) || 'HUF', date, amount: huNum(txt), holdings: [], cash: 0 };
  // "Portfólió összetétele": ticker, name, ISIN, quantity, value (in the share's currency), value in forints;
  // then cash per currency. Numbers come split into pieces ("61", "070", "Ft"): group them by currency sign.
  const groups = items => { const out = []; let g = []; for (const i of items) { g.push(i.s); if (/^(Ft|€|\$|£)$/.test(i.s)) { out.push(g.join(' ')); g = []; } } return out; };
  const from = lines.findIndex(l => /^Portfólió összetétele/.test(l.text)), until = lines.indexOf(tot);
  for (const l of from >= 0 ? lines.slice(from, until) : []) {
    const k = l.items.findIndex(i => ISIN_RE.test(i.s));
    if (k > 0 && /^\d+\.\d+$/.test((l.items[k + 1] || {}).s || '')) {
      const g = groups(l.items.slice(k + 2));
      if (g.length >= 2) res.holdings.push({ isin: l.items[k].s, ticker: k > 1 ? l.items[0].s : '', name: l.items.slice(k > 1 ? 1 : 0, k).map(i => i.s).join(' '),
        qty: Number(l.items[k + 1].s), cur: curOfSymbol(g[0]) || 'EUR', value: huNum(g[0]), valueBase: huNum(g[g.length - 1]) });
    } else if (/^Készpénz/.test(l.text)) { const g = groups(l.items); if (g.length) res.cash += huNum(g[g.length - 1]); }
  }
  if (Math.abs(res.holdings.reduce((a, h) => a + h.valueBase, 0) + res.cash - res.amount) > Math.max(5, res.amount * 0.002)) { res.holdings = null; res.cash = null; }
  return { kind: 'invest', values: [res] };
}

/* ---------- K&H account statement ---------- */
const khDate = s => { const m = String(s).match(/(\d{4})[./](\d{2})[./](\d{2})/); return m ? iso(m[1], +m[2], +m[3]) : null; };
function parseKhPdf(lines) {
  const res = { kind: 'kh', from: null, to: null, owner: null, txs: [], balances: [] };
  let on = false, cur = 'HUF', row = null, rows = [];
  const endRow = () => { if (row) { rows.push(row); row = null; } };
  for (const l of lines) {
    const t = l.text, x0 = l.items[0].x;
    if (/^BANKSZÁMLAKIVONAT\b/.test(t)) { on = true; endRow(); continue; } // skips the summary page in front
    if (!on) continue;
    if (row && l.p !== row.p) endRow();
    let m;
    if ((m = t.match(/Időszak:\s*(\S+)\s*-\s*(\S+)/))) { res.from = khDate(m[1]); res.to = khDate(m[2]); }
    if (/^Számlatulajdonos neve:/.test(t)) res.owner = l.items.filter(i => i.x > l.items[0].x + 20 && i.x < 300).map(i => i.s).join(' ').trim() || null;
    if ((m = t.match(/^Devizanem:\s*([A-Z]{3})/))) cur = m[1];
    if ((m = t.match(/^(NYITÓEGYENLEG|ZÁRÓEGYENLEG)\s+(\S+)\s*:\s*(.+)$/))) {
      endRow();
      res.balances.push({ kind: m[1] === 'NYITÓEGYENLEG' ? 'open' : 'close', date: khDate(m[2]), cur, amount: huNum(m[3]) });
      continue;
    }
    if (/^(ÁTVITEL|ÖSSZESEN|ÁTHOZAT):/.test(t)) { endRow(); continue; }
    if (x0 < 100 && /^\d{4}\.\d{2}\.\d{2}$/.test(l.items[0].s) && l.items.length >= 3) {
      endRow();
      const amt = l.items.filter(i => i.x > 450).map(i => i.s).join(' ');
      row = { p: l.p, bdate: khDate(l.items[0].s), vdate: khDate(l.items[1].s), type: l.items.filter(i => i.x > 150 && i.x <= 450).map(i => i.s).join(' '), amount: huNum(amt), details: [] };
    } else if (row && x0 >= 150) row.details.push(t);
    else endRow();
  }
  endRow();
  const open = res.balances.find(b => b.kind === 'open');
  let bal = open ? open.amount : null;
  for (const r of rows) {
    if (!r.bdate || isNaN(r.amount)) continue;
    const d = r.details.join(' ').replace(/\s+/g, ' ').trim(), ty = r.type;
    if (bal != null) bal = Math.round((bal + r.amount) * 100) / 100;
    const ref = (d.match(/Ref\.:\s*(\S+)/) || [])[1] || '';
    // The day it happened: the card date in the details, otherwise the earlier of booking and value date.
    const when = khDate((d.match(/\d{4}\/\d{2}\/\d{2}/) || [])[0]) || [r.vdate, r.bdate].filter(Boolean).sort()[0];
    let desc = ty, type = '', own = false, cardCur = null;
    if (/^Vásárlás/.test(ty)) {
      type = 'CARD_PAYMENT';
      const mm = d.match(/\d{4}\/\d{2}\/\d{2}\s+(.+?)(?:,[A-Z]{3}\b.*)?$/);
      desc = mm ? mm[1].replace(/\s+\/$/, '').replace(/\s+[\d.]+ HUF\/[A-Z]{3}$/, '').trim() : ty;
      if (/^revolut\b/i.test(desc)) own = true; // topping up your Revolut with the K&H card
      else { const fx = d.match(/\s\d+(?:\.\d+)?\s(EUR|USD|GBP|CHF|CZK|PLN)\s\d+\sHUF/); if (fx) cardCur = fx[1]; }
    } else if (/Pénzküldés/.test(ty)) {
      type = 'TRANSFER';
      const mm = d.match(/^\S+\s+(.+?)\s+\d+ [A-Z]{3}\b/); desc = mm ? mm[1] : ty;
    } else if (/díj|költség|Mobilinfo/i.test(ty)) type = 'FEE';
    else if (/^Kamat/.test(ty)) { type = 'INTEREST'; desc = 'K&H interest'; }
    else if (/készpénz|ATM/i.test(ty)) type = 'ATM';
    else if (/átutalás|Átutalás/.test(ty)) {
      type = /Csoportos.*jóváírás/i.test(ty) ? 'PAYROLL' : 'TRANSFER';
      const mm = d.match(/Szla\.:\s*[A-Z]{2}\d[\d ]*?,?\s+(.+?)(?:\s+(?:Közl\.:|Tr\. azon\.:|Eredeti összeg|Hiv\.:)|$)/);
      const note = (d.match(/Közl\.:\s*(.+?)(?:\s+Tr\. azon\.:|$)/) || [])[1];
      desc = (mm ? mm[1].replace(/,$/, '') : ty) + (note ? ' – ' + note : '');
    }
    res.txs.push({ date: when, bdate: r.bdate, desc: desc || ty, amount: r.amount, bal, currency: cur, type, ref, own, ...(cardCur ? { cardCur } : {}) });
  }
  const close = res.balances.find(b => b.kind === 'close');
  res.checked = !!(close && bal != null && Math.abs(bal - close.amount) < 0.01);
  if (!res.txs.length && !res.balances.length) throw new Error(L('Couldn\'t find any transactions in this K&H statement.'));
  return res;
}

if (typeof module !== 'undefined') module.exports = { huDate, enDate, huNum, itemsToLines, parseStatementPdf };
