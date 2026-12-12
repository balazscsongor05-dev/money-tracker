'use strict';
/* Money Tracker – reminders before a subscription renews or a prepaid pass ends, sent as push notifications.
   The phone works out the reminders; a small server (push-server/, a Cloudflare Worker) keeps them with this phone's
   push address and sends each one on its day, even when the app is closed. Only the reminder texts and dates go to
   the server. iPhone allows notifications only for apps added to the Home Screen (iOS 16.4 or later). */

const PUSH_URL = 'https://money-reminders.money-reminders.workers.dev'; // the reminder server (push-server/)
const REMIND_DAYS = [1, 3, 7, 14];
const remSet = () => state.remind || (state.remind = { days: 3, off: [], period: {} });
const plusDays = (d, n) => shiftDay(d, n);
const plusMonths = (d, n) => { const [y, m, day] = d.split('-').map(Number), last = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate(); return new Date(Date.UTC(y, m - 1 + n, Math.min(day, last))).toISOString().slice(0, 10); };
// "dec. 15" this year, "2027. dec. 1" in another
const whenText = d => (d.slice(0, 4) === todayISO().slice(0, 4) ? dayText(d) : `${d.slice(0, 4)}. ${dayText(d)}`);
const inDays = n => (n === 0 ? L('today') : n === 1 ? L('tomorrow') : L('in {n} days', { n }));

/* ---------- What to remind about ---------- */
// Subscriptions: payments in the Subscriptions category, grouped by place. Monthly unless the payments are about a
// year apart (or you set it). One that hasn't been paid for well over its period is treated as cancelled.
function subscriptionList() {
  const by = {};
  for (const t of state.txs) {
    if (t.excluded || t.loan || t.amount >= 0 || !inCat(t, R('Subscriptions'))) continue;
    const k = placeKey(t.desc), s = by[k] || (by[k] = { key: k, name: tidyName(t.desc).replace(/\.(com|hu|net|io|tv)$/i, ''), pays: [], card: t.acct === 'kh' ? L('K&H card') : 'Revolut' });
    s.pays.push(t);
  }
  const today = todayISO(), set = remSet();
  return Object.values(by).map(s => {
    s.pays.sort((a, b) => a.date.localeCompare(b.date));
    const last = s.pays[s.pays.length - 1], gaps = s.pays.slice(1).map((t, i) => daysUntil(t.date) - daysUntil(s.pays[i].date)).sort((a, b) => a - b);
    const guess = gaps.length && gaps[gaps.length >> 1] > 300 ? 'year' : 'month';
    s.period = set.period[s.key] || guess;
    s.amount = -(hufOf(last) ?? last.amount);
    s.last = last.date;
    const step = s.period === 'year' ? 12 : 1;
    let next = plusMonths(last.date, step);
    s.lapsed = daysUntil(next) < -15; // no payment since well after it was due
    while (next < today) next = plusMonths(next, step);
    s.next = next;
    s.on = !set.off.includes('sub|' + s.key) && !s.lapsed;
    return s;
  }).sort((a, b) => a.next.localeCompare(b.next));
}
// Passes: payments you spread over months (Wealth → paid in advance). Valid until the day after the last month.
function passList() {
  const set = remSet();
  return state.txs.filter(t => t.spread && !t.excluded).map(t => {
    const end = addMonths(t.spread.to, 1) + '-01';
    return { key: 'pass|' + t.id, t, name: tidyName(t.desc), end, amount: -(hufOf(t) ?? t.amount), on: !set.off.includes('pass|' + t.id) && end >= todayISO() };
  }).sort((a, b) => a.end.localeCompare(b.end));
}
// The reminders themselves: for the coming year, each with its own key so it's sent once.
function upcomingReminders() {
  const days = remSet().days, today = todayISO(), out = [];
  const push = (key, date, title, body) => { if (date >= today) out.push({ key, date, title, body }); };
  for (const s of subscriptionList()) {
    if (!s.on) continue;
    const step = s.period === 'year' ? 12 : 1;
    for (let i = 0, d = s.next; i < (step === 12 ? 2 : 12); i++, d = plusMonths(s.next, step * i)) {
      push(`renew|${s.key}|${d}`, plusDays(d, -days), L('{name} renews {when}', { name: s.name, when: inDays(days) }),
        L('{amount} on {day}, from your {card}. If you don\'t use it any more, cancel before then.', { amount: fmt(s.amount), day: whenText(d), card: s.card }));
    }
  }
  for (const p of passList()) {
    if (!p.on) continue;
    push(`${p.key}|${days}`, plusDays(p.end, -days), L('{name} ends {when}', { name: p.name, when: inDays(days) }),
      L('Valid until {day} ({amount} paid on {paid}). Renew it or let it run out.', { day: whenText(p.end), amount: fmt(p.amount), paid: whenText(p.t.date) }));
    if (days > 1) push(`${p.key}|1`, plusDays(p.end, -1), L('{name} ends {when}', { name: p.name, when: L('tomorrow') }), L('Valid until {day}.', { day: whenText(p.end) }));
  }
  return out.map(r => ({ ...r, title: r.title.replace(/[  ]/g, ' '), body: r.body.replace(/[  ]/g, ' ') }))
    .sort((a, b) => a.date.localeCompare(b.date)).slice(0, 100);
}

/* ---------- Overview: what's coming up soon ---------- */
function comingUpHtml() {
  const soon = [];
  for (const s of subscriptionList()) if (s.on && daysUntil(s.next) <= 7) soon.push({ date: s.next, html: L('{name} renews {when}', { name: `<b>${esc(s.name)}</b>`, when: esc(inDays(daysUntil(s.next))) }) + ` · ${esc(fmt(s.amount))}` });
  for (const p of passList()) if (p.on && daysUntil(p.end) <= 30) soon.push({ date: p.end, html: L('{name} ends {when}', { name: `<b>${esc(p.name)}</b>`, when: esc(inDays(daysUntil(p.end))) }) + ` (${esc(whenText(p.end))})` });
  if (!soon.length) return '';
  soon.sort((a, b) => a.date.localeCompare(b.date));
  return `<section class="card"><h2>${L('Coming up')}</h2><ul class="list">${soon.map(x => `<li><div class="small">${x.html}</div></li>`).join('')}</ul>
    ${state.push && state.push.on ? '' : `<p class="hint"><a href="#settings">${L('Get these as notifications →')}</a></p>`}</section>`;
}

/* ---------- Push: turning on, keeping the server up to date ---------- */
const isInstalled = () => navigator.standalone || matchMedia('(display-mode: standalone)').matches;
const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const randomId = n => [...crypto.getRandomValues(new Uint8Array(n))].map(b => b.toString(16).padStart(2, '0')).join('');
async function pushCall(path, body) {
  const r = await fetch(PUSH_URL + path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'server error ' + r.status);
  return j;
}
const keyBytes = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), c => c.charCodeAt(0));

async function turnOnReminders(btn) {
  if (!PUSH_URL) return toast(L('The reminder server isn\'t set up yet.'), true);
  if (!pushSupported() || !isInstalled()) return toast(L('On iPhone, notifications only work when the app is on your Home Screen: in Safari tap Share → <b>Add to Home Screen</b>, then open it from there.'), true);
  btn.disabled = true;
  try {
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') { toast(L('Notifications are blocked. Allow them in the iPhone Settings → Notifications → Money.'), true); return; }
    const reg = await navigator.serviceWorker.ready;
    const { publicKey } = await pushCall('/key');
    const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
    state.push = { on: true, id: (state.push && state.push.id) || crypto.randomUUID(), token: (state.push && state.push.token) || randomId(24) };
    await syncReminders(sub, true);
    await pushCall('/test', { id: state.push.id, token: state.push.token });
    save(); render(); toast(L('Reminders are on. A test notification is on its way.'));
  } catch (e) { toast(L('Couldn\'t turn on reminders:') + ' ' + esc(e.message || e), true); }
  finally { btn.disabled = false; }
}
async function turnOffReminders() {
  try {
    const reg = await navigator.serviceWorker.ready, sub = await reg.pushManager.getSubscription();
    if (sub) await sub.unsubscribe();
    if (state.push && PUSH_URL) await pushCall('/remove', { id: state.push.id, token: state.push.token }).catch(() => {});
  } catch (e) { /* turned off on this phone anyway */ }
  state.push = { ...(state.push || {}), on: false, synced: null }; save(); render(); toast(L('Reminders are off.'));
}
// Send the reminders to the server when they've changed (after an import, a new spread cost, a setting…).
async function syncReminders(sub, force) {
  if (!PUSH_URL || !state.push || !state.push.on) return;
  const reminders = upcomingReminders(), hash = JSON.stringify(reminders);
  if (!force && hash === state.push.synced) return;
  if (!sub) { const reg = await navigator.serviceWorker.ready; sub = await reg.pushManager.getSubscription(); }
  if (!sub) { state.push.on = false; save(); return; } // permission was taken back in iPhone Settings
  const r = await pushCall('/sync', { id: state.push.id, token: state.push.token, subscription: sub.toJSON(), reminders });
  state.push.synced = hash; state.push.next = r.next; state.push.when = todayISO(); save();
}
let remSyncTimer = null;
const scheduleReminderSync = () => { clearTimeout(remSyncTimer); remSyncTimer = setTimeout(() => syncReminders().catch(() => {}), 2000); };

/* ---------- Settings card ---------- */
function remindersCardHtml() {
  const set = remSet(), subs = subscriptionList(), passes = passList(), on = !!(state.push && state.push.on);
  const row = (key, label, meta, checked, extra = '') => `<li><label class="remrow"><input type="checkbox" data-remkey="${esc(key)}" ${checked ? 'checked' : ''}><span><span class="desc">${esc(label)}</span><span class="meta">${meta}</span></span></label>${extra}</li>`;
  const list = [
    ...subs.map(s => row('sub|' + s.key, s.name, s.lapsed ? L('no payment lately: looks cancelled') : `${esc(fmt(s.amount))} · ${L('next {day}', { day: esc(whenText(s.next)) })}`, s.on,
      `<select class="catsel remper" data-remper="${esc(s.key)}" aria-label="${esc(L('How often {name} is charged', { name: s.name }))}"><option value="month" ${s.period === 'month' ? 'selected' : ''}>${L('monthly')}</option><option value="year" ${s.period === 'year' ? 'selected' : ''}>${L('yearly')}</option></select>`)),
    ...passes.map(p => row(p.key, p.name, L('valid until {day}', { day: esc(whenText(p.end)) }), p.on)),
  ];
  const next = on && state.push.next ? ' ' + L('Next reminder: {day}.', { day: esc(whenText(state.push.next)) }) : '';
  return `<section class="card" id="reminders">
    <h2>${L('Reminders')}</h2>
    <p class="muted small">${L('A notification before a subscription renews (so you can cancel in time) and before a pass you paid upfront ends. Passes come from costs you spread over months.')}</p>
    ${list.length ? `<ul class="list">${list.join('')}</ul>` : `<p class="muted small">${L('No subscriptions or passes yet. Payments in the Subscriptions category and costs you spread over months show up here.')}</p>`}
    <label class="small">${L('Remind me')} <select id="remDays" class="catsel">${REMIND_DAYS.map(d => `<option value="${d}" ${d === set.days ? 'selected' : ''}>${Ln(d, '{n} day before', '{n} days before')}</option>`).join('')}</select></label>
    ${!PUSH_URL ? `<p class="muted small">${L('The reminder server isn\'t set up yet.')}</p>`
      : on ? `<p class="check ok small">✓ ${L('Notifications are on.')}${next}</p><div class="row2"><button id="remTest">${L('Send a test')}</button><button id="remOff">${L('Turn off')}</button></div>`
        : `<button class="primary" id="remOn" style="width:100%">🔔 ${L('Turn on notifications')}</button>${isInstalled() ? '' : `<p class="hint">${L('Works when the app is opened from your Home Screen.')}</p>`}`}
  </section>`;
}
function wireRemindersCard(root) {
  const set = remSet(), changed = () => { save(); scheduleReminderSync(); render(); };
  root.querySelectorAll('[data-remkey]').forEach(c => c.onchange = () => { const k = c.dataset.remkey; set.off = c.checked ? set.off.filter(x => x !== k) : [...set.off, k]; changed(); });
  root.querySelectorAll('[data-remper]').forEach(s => s.onchange = () => { set.period[s.dataset.remper] = s.value; changed(); });
  const d = root.querySelector('#remDays'); if (d) d.onchange = () => { set.days = +d.value; changed(); };
  const on = root.querySelector('#remOn'); if (on) on.onclick = () => turnOnReminders(on);
  const off = root.querySelector('#remOff'); if (off) off.onclick = () => turnOffReminders();
  const test = root.querySelector('#remTest'); if (test) test.onclick = async () => {
    test.disabled = true;
    try { await syncReminders(null, true); await pushCall('/test', { id: state.push.id, token: state.push.token }); toast(L('Test notification sent.')); }
    catch (e) { toast(L('Couldn\'t send it:') + ' ' + esc(e.message || e), true); }
    test.disabled = false;
  };
}
