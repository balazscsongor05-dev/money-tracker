'use strict';
/* Money Tracker – live prices for your investments.
   A Lightyear or Revolut Invest PDF brings each holding (ISIN, ticker, shares, value) and the cash left in the account:
   item.holdings = { date, list: [{ isin, ticker, name, qty, cur, value, valueBase? }], cash } (cash in the item's currency).
   Today's value = shares × today's price + that cash + money put in since the statement. Prices come from the reminder
   server (push-server/, which asks Yahoo Finance, a few minutes delayed); only ISINs, tickers and currencies are sent,
   never how many shares you have. state.prices { 'ISIN|CUR': { symbol, price, cur, prev, time, name } }, state.pricesAt.
   If a price can't be had, the statement's price is used. Each day's live value is kept as a snap (src 'live'), so the
   month-by-month table and the chart show market values too. */

const PRICE_TTL = 10 * 60e3;
let pricesBusy = null;
const priceKey = h => h.isin + '|' + h.cur;
const heldItems = () => state.items.filter(i => i.type === 'invest' && i.holdings && i.holdings.list && i.holdings.list.length);

// Live value of an investment on day d (only today), in the item's own currency, or null.
function liveOf(it, d) {
  const H = it.holdings;
  if (it.type !== 'invest' || !H || !H.list || !H.list.length || d !== todayISO() || H.date > d) return null;
  // A value you typed in (or a statement without holdings) newer than these holdings wins.
  if (it.snaps.some(s => s.src !== 'live' && s.date > H.date && s.date <= d)) return null;
  const toItem = huf => { if (it.cur === BASE) return huf; const r = rateOn(it.cur, d); return r ? huf / r : null; };
  let total = H.cash || 0, n = 0, time = 0;
  const rows = [];
  for (const h of H.list) {
    const p = state.prices && state.prices[priceKey(h)], live = !!(p && p.price > 0);
    const price = live ? p.price : h.value / h.qty, cur = live ? p.cur : h.cur;
    const huf = toHuf(price * h.qty, cur, d);
    const v = huf == null ? null : toItem(huf);
    if (v == null) return null;
    const stmtHuf = h.valueBase != null ? h.valueBase : toHuf(h.value, h.cur, H.date);
    rows.push({ h, live, price, cur, huf, symbol: live ? p.symbol : null,
      day: live && p.prev > 0 ? p.price / p.prev - 1 : null, time: live ? p.time : null,
      since: !live ? null : cur === h.cur ? (price * h.qty) / h.value - 1 : stmtHuf ? huf / stmtHuf - 1 : null });
    total += v;
    if (live) { n++; time = Math.max(time, p.time || 0); }
  }
  return n ? { amount: total, rows, time, partial: n < H.list.length } : null;
}

// The holdings as on the statement (when there's no live value).
function statementRows(it) {
  const H = it.holdings;
  return H.list.map(h => ({ h, live: false, price: h.value / h.qty, cur: h.cur, huf: h.valueBase != null ? h.valueBase : toHuf(h.value, h.cur, H.date), day: null, since: null }));
}

async function refreshPrices(force) {
  const items = heldItems();
  if (!items.length || !navigator.onLine || !PUSH_URL) return;
  if (!force && state.pricesAt && Date.now() - state.pricesAt < PRICE_TTL) return;
  if (pricesBusy) return pricesBusy;
  const q = [], seen = new Set();
  for (const it of items) for (const h of it.holdings.list) if (!seen.has(priceKey(h))) { seen.add(priceKey(h)); q.push({ isin: h.isin, ticker: h.ticker || '', cur: h.cur }); }
  pricesBusy = (async () => {
    try {
      const r = await fetch(PUSH_URL + '/prices', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ q }) });
      if (!r.ok) throw new Error(r.status);
      const got = (await r.json()).prices || {};
      state.prices = { ...(state.prices || {}), ...got };
      state.pricesAt = Date.now();
      await ensureRates();
      keepLiveSnaps();
      save(); render();
      return Object.keys(got).length;
    } catch (e) { if (force) toast(L('Couldn\'t get today\'s prices. Check your internet connection and try again.'), true); return 0; }
    finally { pricesBusy = null; }
  })();
  return pricesBusy;
}

// Keep today's live value of each investment, so past months show what it was worth then.
function keepLiveSnaps() {
  const d = todayISO(), inv = investFlows();
  for (const it of heldItems()) {
    const lv = liveOf(it, d);
    if (!lv || lv.partial) continue;
    const x = itemAt(it, d, inv.per[it.id]);
    const r = it.cur === BASE ? 1 : rateOn(it.cur, d);
    if (!x || x.v == null || !r) continue;
    it.snaps = it.snaps.filter(s => !(s.src === 'live' && s.date === d));
    it.snaps.push({ date: d, amount: Math.round(x.v / r * 100) / 100, src: 'live' });
  }
}

const pctSigned = v => (Math.abs(v) < 0.0005 ? '' : v > 0 ? '+' : '−') + pct(Math.abs(v));
// "today" while the market trades today, otherwise the change on its last trading day
const dayWord = t => t && new Date(t).toDateString() === new Date().toDateString() ? L('today') : L('last trading day');
const chgClass = v => Math.abs(v) < 0.0005 ? '' : v > 0 ? 'up' : 'down';
const qtyText = q => (Math.round(q * 1e4) / 1e4).toLocaleString(LOC(), { maximumFractionDigits: 4 });

function holdingsCardHtml() {
  const items = heldItems();
  if (!items.length) return '';
  const d = todayISO();
  let anyLive = false, time = 0;
  const blocks = items.map(it => {
    const lv = liveOf(it, d), rows = lv ? lv.rows : statementRows(it);
    if (lv) { anyLive = true; time = Math.max(time, lv.time); }
    const cashHuf = it.holdings.cash ? toHuf(it.holdings.cash, it.cur, d) : 0;
    return `<h3 class="holdhead">${esc(it.name)}<span class="muted small">${L('statement {day}', { day: esc(dayText(it.holdings.date)) })}</span></h3>
      <ul class="list holdlist">${rows.map(r => `<li>
        <div><div class="desc">${esc(r.h.name)}${r.h.ticker ? ` <span class="muted small">${esc(r.h.ticker)}</span>` : ''}</div>
          <div class="meta"><span>${esc(qtyText(r.h.qty))} × ${esc(fmt(r.price, r.cur))}</span>${r.day != null ? `<span class="chg ${chgClass(r.day)}">${esc(pctSigned(r.day))} ${dayWord(r.time)}</span>` : ''}${r.live ? '' : `<span class="muted">${L('statement price')}</span>`}</div></div>
        <span class="amt">${r.huf == null ? '–' : esc(fmt(r.huf))}${r.since != null ? `<span class="of ${chgClass(r.since)}">${L('{pct} since statement', { pct: esc(pctSigned(r.since)) })}</span>` : ''}</span></li>`).join('')}
        ${cashHuf && Math.round(cashHuf) ? `<li><div><div class="desc">${L('Cash, not invested')}</div></div><span class="amt">${esc(fmt(cashHuf))}</span></li>` : ''}</ul>`;
  }).join('');
  const when = time ? new Date(time).toLocaleString(LOC(), { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : null;
  return `<section class="card holdcard">
    <h2>${L('Your investments')}</h2>
    ${blocks}
    <p class="muted small">${anyLive ? L('Prices from Yahoo Finance, a few minutes delayed') + (when ? ' ' + L('(last trade {when})', { when: esc(when) }) : '') + '.' : L('Today\'s prices aren\'t loaded yet, so these are the statement\'s prices.')}
      ${L('Shares as on your latest statement; money you put in after it is counted as it went in, until the next statement.')}</p>
    <button style="width:100%" id="priceBtn">↻ ${L('Update prices')}</button>
  </section>`;
}
function wireHoldingsCard() {
  const b = $('#priceBtn');
  if (!b) return;
  b.onclick = async () => {
    b.disabled = true; b.textContent = L('Getting prices…');
    const n = await refreshPrices(true);
    if (n) toast(L('Prices updated ({n}).', { n }));
    if (b.isConnected) { b.disabled = false; b.textContent = '↻ ' + L('Update prices'); }
  };
}
