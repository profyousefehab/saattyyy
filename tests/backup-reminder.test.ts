import assert from 'node:assert/strict';
import {
  backupReminderMessage,
  backupRiskLevel,
  shouldShowBackupReminder,
} from '../src/lib/backup-reminder';

const DAY = 24 * 60 * 60 * 1000;
const now = Date.UTC(2026, 11, 18, 12);

// Risk levels
assert.equal(
  backupRiskLevel({ lastBackup: now - DAY, storageSupported: true, persisted: true, now }),
  0,
  'recent backup + persisted = fine',
);
assert.equal(
  backupRiskLevel({ lastBackup: now - DAY, storageSupported: true, persisted: false, now }),
  1,
  'recent backup but storage not persisted',
);
assert.equal(
  backupRiskLevel({ lastBackup: null, storageSupported: false, persisted: false, now }),
  2,
  'no backup at all',
);
assert.equal(
  backupRiskLevel({ lastBackup: now - 15 * DAY, storageSupported: true, persisted: true, now }),
  2,
  'backup older than two weeks',
);
assert.equal(
  backupRiskLevel({ lastBackup: null, storageSupported: true, persisted: false, now }),
  3,
  'no backup and storage not persisted',
);

// Always a message, even when fine (gentle nudge, not a warning)
const fine = backupReminderMessage({
  lastBackup: now - 2 * DAY,
  storageSupported: true,
  persisted: true,
  now,
});
assert.equal(fine.isRisk, false);
assert.match(fine.message, /من 2 أيام/);
const risky = backupReminderMessage({
  lastBackup: null,
  storageSupported: false,
  persisted: false,
  now,
});
assert.equal(risky.isRisk, true);
assert.match(risky.message, /معملتيش نسخة احتياطية/);

// Visibility: no dismissal -> always show
assert.equal(shouldShowBackupReminder({ level: 0, dismissal: null, now }), true);
assert.equal(shouldShowBackupReminder({ level: 3, dismissal: null, now }), true);

// Dismissed while fine: hidden for 7 days, then back
const dismissedOk = { at: now, level: 0 as const };
assert.equal(
  shouldShowBackupReminder({ level: 0, dismissal: dismissedOk, now: now + 6 * DAY }),
  false,
);
assert.equal(
  shouldShowBackupReminder({ level: 0, dismissal: dismissedOk, now: now + 7 * DAY }),
  true,
);

// Dismissed while at risk: hidden for 3 days only
const dismissedRisk = { at: now, level: 2 as const };
assert.equal(
  shouldShowBackupReminder({ level: 2, dismissal: dismissedRisk, now: now + 2 * DAY }),
  false,
);
assert.equal(
  shouldShowBackupReminder({ level: 2, dismissal: dismissedRisk, now: now + 3 * DAY }),
  true,
);

// Risk got worse after dismissal: show immediately
assert.equal(
  shouldShowBackupReminder({ level: 2, dismissal: dismissedOk, now: now + DAY }),
  true,
  'backup went stale after dismissing the gentle reminder',
);
assert.equal(
  shouldShowBackupReminder({ level: 3, dismissal: dismissedRisk, now: now + DAY }),
  true,
);

// Risk improved after dismissal: stays hidden until the quiet period ends
assert.equal(
  shouldShowBackupReminder({ level: 0, dismissal: dismissedRisk, now: now + DAY }),
  false,
);

console.log('backup-reminder tests passed');
