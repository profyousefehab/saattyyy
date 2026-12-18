/**
 * Backup reminder shown on Home.
 *
 * The reminder always shows (even when everything is fine, as a gentle
 * nudge) unless the user dismissed it with the X button. A dismissal is
 * remembered in localStorage together with the risk level at the time:
 *  - it reappears after a few days (3 when there is a real risk,
 *    7 when everything was fine), or
 *  - immediately if the risk level gets worse than when it was dismissed
 *    (e.g. dismissed while fine, then the last backup becomes too old).
 */

export const BACKUP_REMINDER_DISMISSED_KEY = 'saatty_backup_reminder_dismissed';

const DAY_MS = 24 * 60 * 60 * 1000;
export const BACKUP_OLD_AFTER_MS = 14 * DAY_MS;
export const DISMISS_RISK_DAYS = 3;
export const DISMISS_OK_DAYS = 7;

/** 0 = fine, 1 = storage not persisted, 2 = backup old/missing, 3 = both. */
export type BackupRiskLevel = 0 | 1 | 2 | 3;

export interface BackupReminder {
  level: BackupRiskLevel;
  message: string;
  /** True when this is a real warning rather than a gentle nudge. */
  isRisk: boolean;
}

export interface BackupDismissal {
  at: number;
  level: BackupRiskLevel;
}

export function backupRiskLevel(input: {
  lastBackup: number | null;
  storageSupported: boolean;
  persisted: boolean;
  now: number;
}): BackupRiskLevel {
  const backupOld =
    input.lastBackup === null || input.now - input.lastBackup > BACKUP_OLD_AFTER_MS;
  const notPersisted = input.storageSupported && !input.persisted;
  if (backupOld && notPersisted) return 3;
  if (backupOld) return 2;
  if (notPersisted) return 1;
  return 0;
}

export function backupReminderMessage(input: {
  lastBackup: number | null;
  storageSupported: boolean;
  persisted: boolean;
  now: number;
}): BackupReminder {
  const level = backupRiskLevel(input);
  switch (level) {
    case 3:
      return {
        level,
        isRisk: true,
        message:
          'بياناتك على الجهاز ده بس والتخزين مش محمي، ومفيش نسخة احتياطية حديثة. خدي نسخة دلوقتي عشان متضيعش.',
      };
    case 2:
      return {
        level,
        isRisk: true,
        message:
          input.lastBackup === null
            ? 'لسه معملتيش نسخة احتياطية خالص وبياناتك على الجهاز ده بس. اعملي نسخة عشان تبقي في الأمان.'
            : 'فات أكتر من أسبوعين على آخر نسخة احتياطية. اعملي نسخة جديدة عشان بياناتك متضيعش.',
      };
    case 1:
      return {
        level,
        isRisk: true,
        message: 'المتصفح رفض التخزين الدائم، فالنسخة الاحتياطية مهمة عشان بياناتك متضيعش.',
      };
    default: {
      const days =
        input.lastBackup === null
          ? null
          : Math.floor((input.now - input.lastBackup) / DAY_MS);
      return {
        level,
        isRisk: false,
        message:
          days === null || days <= 0
            ? 'نسختك الاحتياطية حديثة، تمام كده. خدي نسخة كل فترة عشان بياناتك تفضل في الأمان.'
            : days === 1
              ? 'آخر نسخة احتياطية كانت امبارح. خدي نسخة كل فترة عشان بياناتك تفضل في الأمان.'
              : `آخر نسخة احتياطية من ${days} أيام. خدي نسخة كل فترة عشان بياناتك تفضل في الأمان.`,
      };
    }
  }
}

export function shouldShowBackupReminder(input: {
  level: BackupRiskLevel;
  dismissal: BackupDismissal | null;
  now: number;
}): boolean {
  const { level, dismissal, now } = input;
  if (!dismissal) return true;
  // Risk got worse than when she dismissed it: show again right away.
  if (level > dismissal.level) return true;
  const quietDays = dismissal.level >= 2 ? DISMISS_RISK_DAYS : DISMISS_OK_DAYS;
  return now - dismissal.at >= quietDays * DAY_MS;
}

export function readBackupDismissal(): BackupDismissal | null {
  try {
    const raw = localStorage.getItem(BACKUP_REMINDER_DISMISSED_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<BackupDismissal>;
    if (
      typeof parsed.at !== 'number' ||
      !Number.isFinite(parsed.at) ||
      typeof parsed.level !== 'number' ||
      parsed.level < 0 ||
      parsed.level > 3
    ) {
      return null;
    }
    return { at: parsed.at, level: parsed.level as BackupRiskLevel };
  } catch {
    return null;
  }
}

export function saveBackupDismissal(dismissal: BackupDismissal): void {
  try {
    localStorage.setItem(BACKUP_REMINDER_DISMISSED_KEY, JSON.stringify(dismissal));
  } catch {
    // Storage unavailable: the X still hides it for this session.
  }
}
