'use strict';
/* Money Tracker – backups: share the data as a file, remember when, and remind on Overview when it's been too long.
   state.lastBackup = day of the last backup, state.backupLater = day until which "Not now" hides the reminder. */

const BACKUP_EVERY = 30, BACKUP_SNOOZE = 7; // days
const isDay = d => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d);
const backupAge = () => (isDay(state.lastBackup) ? Math.max(0, dayNum(todayISO()) - dayNum(state.lastBackup)) : null);
function backupDue() {
  if (!state.txs.length && !state.receipts.length) return false;
  if (isDay(state.backupLater) && todayISO() < state.backupLater) return false;
  const age = backupAge();
  return age == null || age >= BACKUP_EVERY;
}
function backupAgeText() {
  const age = backupAge();
  if (age == null) return L('No backup recorded yet.');
  return age === 0 ? L('Last backup: today.') : Ln(age, 'Last backup: {n} day ago.', 'Last backup: {n} days ago.');
}
function backupCardHtml() {
  if (!backupDue()) return '';
  return `<section class="card ask"><h2>${L('Time for a backup')}</h2>
    <p class="small">${backupAgeText()} ${L('Your data is only on this phone. Save a copy to iCloud Drive so you can get it back if the phone is lost or replaced.')}</p>
    <div class="row2"><button data-backup="later">${L('Not now')}</button><button class="primary" data-backup="now">${L('Back up')}</button></div></section>`;
}
function wireBackupCard(root) {
  root.querySelectorAll('[data-backup]').forEach(b => b.onclick = () => {
    if (b.dataset.backup === 'now') return backup();
    state.backupLater = shiftDay(todayISO(), BACKUP_SNOOZE); save(); render();
    toast(L('I\'ll ask again in a week. You can back up any time in Settings.'));
  });
}

async function backup() {
  const day = todayISO(), name = `money-backup-${day}.json`;
  // The file knows its own date too, so a restored phone doesn't ask for a backup straight away.
  // The key to the live bank connection never goes into it.
  const file = new File([JSON.stringify({ ...state, lastBackup: day, backupLater: null, bank: undefined })], name, { type: 'application/json' });
  let shared = false;
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: 'Money Tracker backup' }); shared = true; }
    catch (e) { if (e.name === 'AbortError') return; } // closed without saving: not a backup
  }
  if (!shared) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file); a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  state.lastBackup = day; state.backupLater = null; save(); render();
  toast(L('Backup made.'));
}
