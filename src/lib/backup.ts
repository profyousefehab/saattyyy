import {
  db,
  actualPayStorageKey,
  isValidPayrollKey,
  settingStorageKey,
  DEFAULT_SETTINGS,
  type EmployeeFeaturesRecord,
  type ImportDismissalRecord,
  type ImportHistoryRecord,
  type LeaveRecord,
  type RateRecord,
  type SettingKey,
  type SettingRecord,
  type Settings,
  type ActualPayRecord,
  type WorkSession,
} from '@/lib/db';
import { toSettings, MAX_SESSION_MS } from '@/lib/repository';
import { getActiveEmployee, getActiveEmployeeId } from '@/lib/employee-features';
import { isRealDateKey } from '@/lib/time';
import { AppError } from '@/lib/errors';

export const BACKUP_VERSION = 3;
export const LAST_BACKUP_STORAGE_KEY = 'saatty_last_backup_timestamp';

const SETTING_KEYS: SettingKey[] = ['dailyTargetMinutes', 'plannedWorkdays', 'leaveAllowance'];

export interface BackupPayload {
  app: 'saatty';
  version: number;
  exportedAt: string;
  /** Owner of this backup. Absent in v1 backups (pre-separation). */
  employeeId?: string;
  data: {
    sessions: WorkSession[];
    rates: RateRecord[];
    leaves: LeaveRecord[];
    settings: Settings;
    employeeFeatures?: EmployeeFeaturesRecord[];
    importHistory?: ImportHistoryRecord[];
    importDismissals?: ImportDismissalRecord[];
    actualPay?: ActualPayRecord[];
  };
}

export interface ValidationSuccess {
  valid: true;
  payload: BackupPayload;
  summary: { sessionCount: number; rateCount: number; leaveCount: number };
}

export interface ValidationFailure {
  valid: false;
  error: string;
}

export type ValidationResult = ValidationSuccess | ValidationFailure;

function fail(error: string): ValidationFailure {
  return { valid: false, error };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Validate an unknown parsed JSON object as a safe Saatty backup.
 * Semantic checks run before anything is written: session order/overlap,
 * at most one open session, no future sessions, real calendar dates,
 * integer piastres, whitelisted settings keys.
 */
export function validateBackup(raw: unknown, now: number = Date.now()): ValidationResult {
  if (!isRecord(raw)) return fail('الملف ليس بتنسيق JSON صالح');
  if (raw.app !== 'saatty') return fail('هذا الملف ليس نسخة احتياطية خاصة بتطبيق ساعاتي');
  if (typeof raw.version !== 'number' || raw.version < 1 || raw.version > BACKUP_VERSION) {
    return fail(`إصدار النسخة الاحتياطية (${raw.version}) غير متوافق مع هذا التطبيق`);
  }
  if (!isRecord(raw.data)) return fail('بيانات النسخة الاحتياطية مفقودة أو غير صالحة');
  const data = raw.data;

  if (!Array.isArray(data.sessions)) return fail('سجل جلسات العمل مفقود أو غير صالح');
  let openCount = 0;
  const intervals: Array<{ start: number; end: number }> = [];
  for (let i = 0; i < data.sessions.length; i++) {
    const session = data.sessions[i];
    if (!isRecord(session)) return fail(`جلسة العمل رقم ${i + 1} غير صالحة`);
    if (typeof session.startedAt !== 'number' || !Number.isFinite(session.startedAt) || session.startedAt <= 0) {
      return fail(`وقت بدء جلسة العمل رقم ${i + 1} غير صالح`);
    }
    if (session.startedAt > now) return fail(`جلسة العمل رقم ${i + 1} في المستقبل`);
    if (session.source !== undefined && session.source !== 'manual' && session.source !== 'import') {
      return fail(`مصدر جلسة العمل رقم ${i + 1} غير صالح`);
    }
    if (session.endedAt === null) {
      openCount++;
      intervals.push({ start: session.startedAt, end: Infinity });
    } else {
      if (typeof session.endedAt !== 'number' || !Number.isFinite(session.endedAt)) {
        return fail(`وقت انتهاء جلسة العمل رقم ${i + 1} غير صالح`);
      }
      if (session.endedAt <= session.startedAt) {
        return fail(`وقت انتهاء جلسة العمل رقم ${i + 1} قبل وقت بدئها`);
      }
      if (session.endedAt > now) return fail(`جلسة العمل رقم ${i + 1} بتنتهي في المستقبل`);
      if (session.endedAt - session.startedAt > MAX_SESSION_MS) {
        return fail(`جلسة العمل رقم ${i + 1} أطول من 16 ساعة`);
      }
      intervals.push({ start: session.startedAt, end: session.endedAt });
    }
  }
  if (openCount > 1) return fail('النسخة فيها أكتر من جلسة مفتوحة');
  intervals.sort((a, b) => a.start - b.start);
  for (let i = 1; i < intervals.length; i++) {
    if (intervals[i].start < intervals[i - 1].end) {
      return fail('النسخة فيها جلسات عمل متداخلة');
    }
  }

  if (!Array.isArray(data.rates) || data.rates.length === 0) {
    return fail('سجل الأسعار يجب أن يحتوي على سعر أساسي واحد على الأقل');
  }
  const rateStarts = new Set<number>();
  for (let i = 0; i < data.rates.length; i++) {
    const rate = data.rates[i];
    if (!isRecord(rate)) return fail(`سجل السعر رقم ${i + 1} غير صالح`);
    if (typeof rate.effectiveFrom !== 'number' || !Number.isFinite(rate.effectiveFrom) || rate.effectiveFrom < 0) {
      return fail(`تاريخ بدء السعر رقم ${i + 1} غير صالح`);
    }
    if (rateStarts.has(rate.effectiveFrom)) return fail('النسخة فيها سعرين بيبدأوا في نفس الوقت');
    rateStarts.add(rate.effectiveFrom);
    if (
      typeof rate.piastresPerHour !== 'number' ||
      !Number.isInteger(rate.piastresPerHour) ||
      rate.piastresPerHour <= 0
    ) {
      return fail(`قيمة أجر الساعة في السجل رقم ${i + 1} غير صالحة (لازم قرش صحيح موجب)`);
    }
    if (rate.note !== undefined && typeof rate.note !== 'string') {
      return fail(`ملاحظة السعر رقم ${i + 1} غير صالحة`);
    }
  }

  if (!Array.isArray(data.leaves)) return fail('سجل الإجازات مفقود أو غير صالح');
  const leaveDates = new Set<string>();
  for (let i = 0; i < data.leaves.length; i++) {
    const leave = data.leaves[i];
    if (!isRecord(leave) || typeof leave.date !== 'string' || !isRealDateKey(leave.date)) {
      return fail(`تاريخ الإجازة رقم ${i + 1} غير صالح`);
    }
    if (leaveDates.has(leave.date)) return fail('النسخة فيها إجازة مكررة في نفس اليوم');
    leaveDates.add(leave.date);
  }

  if (!isRecord(data.settings)) return fail('إعدادات التطبيق مفقودة أو غير صالحة');
  for (const key of Object.keys(data.settings)) {
    if (!SETTING_KEYS.includes(key as SettingKey)) {
      return fail(`إعداد غير معروف في النسخة: "${key}"`);
    }
  }
  for (const key of SETTING_KEYS) {
    const value = data.settings[key];
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
      return fail(`قيمة الإعداد "${key}" غير صالحة`);
    }
  }

  if (data.actualPay !== undefined) {
    if (!Array.isArray(data.actualPay)) return fail('سجل القبض الفعلي في النسخة غير صالح');
    const payMonths = new Set<string>();
    for (let i = 0; i < data.actualPay.length; i++) {
      const row = data.actualPay[i];
      if (!isRecord(row) || typeof row.payrollKey !== 'string' || !isValidPayrollKey(row.payrollKey)) {
        return fail(`شهر القبض في سجل القبض الفعلي رقم ${i + 1} غير صالح`);
      }
      if (payMonths.has(row.payrollKey)) return fail('النسخة فيها قبض فعلي مكرر لنفس الشهر');
      payMonths.add(row.payrollKey);
      if (
        typeof row.amountPiastres !== 'number' ||
        !Number.isInteger(row.amountPiastres) ||
        row.amountPiastres < 0
      ) {
        return fail(`مبلغ القبض الفعلي في السجل رقم ${i + 1} غير صالح (لازم قرش صحيح)`);
      }
      if (row.recordedAt !== undefined && (typeof row.recordedAt !== 'number' || !Number.isFinite(row.recordedAt))) {
        return fail(`تاريخ تسجيل القبض الفعلي في السجل رقم ${i + 1} غير صالح`);
      }
    }
  }

  for (const table of ['employeeFeatures', 'importHistory', 'importDismissals'] as const) {
    if (data[table] !== undefined && !Array.isArray(data[table])) {
      return fail(`جدول ${table} في النسخة غير صالح`);
    }
  }

  return {
    valid: true,
    payload: raw as unknown as BackupPayload,
    summary: {
      sessionCount: data.sessions.length,
      rateCount: data.rates.length,
      leaveCount: data.leaves.length,
    },
  };
}

/** Fetch the active employee's complete data for backup. */
export async function getCurrentBackupPayload(): Promise<BackupPayload> {
  const employeeId = getActiveEmployeeId();
  const [sessions, rates, leaves, settingRows, employeeFeatures, importHistory, importDismissals, actualPay] =
    await Promise.all([
      db.sessions.where('employeeId').equals(employeeId).sortBy('startedAt'),
      db.rates.where('employeeId').equals(employeeId).sortBy('effectiveFrom'),
      db.leaves.where('employeeId').equals(employeeId).sortBy('date'),
      db.settings.where('employeeId').equals(employeeId).toArray(),
      db.employeeFeatures.where('employeeId').equals(employeeId).toArray(),
      db.importHistory.where('employeeId').equals(employeeId).toArray(),
      db.importDismissals.where('employeeId').equals(employeeId).toArray(),
      db.actualPay.where('employeeId').equals(employeeId).toArray(),
    ]);

  return {
    app: 'saatty',
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    employeeId,
    data: {
      sessions,
      rates,
      leaves,
      settings: toSettings(settingRows, DEFAULT_SETTINGS),
      employeeFeatures,
      importHistory,
      importDismissals,
      actualPay,
    },
  };
}

/**
 * Export a complete JSON backup. On mobile the Web Share sheet is used so
 * success is only recorded after the user actually shares/saves the file;
 * cancelling the share sheet does not mark a backup as done.
 */
export async function exportBackupFile(filenamePrefix = 'saatty-backup'): Promise<BackupPayload> {
  const payload = await getCurrentBackupPayload();
  const jsonString = JSON.stringify(payload, null, 2);
  const dateStr = new Date().toISOString().slice(0, 10);
  const fileName = `${filenamePrefix}-${dateStr}.json`;
  const blob = new Blob([jsonString], { type: 'application/json;charset=utf-8' });

  const file = new File([blob], fileName, { type: 'application/json' });
  const nav = navigator as Navigator & {
    canShare?: (data: { files: File[] }) => boolean;
    share?: (data: { files: File[]; title?: string }) => Promise<void>;
  };
  if (nav.canShare?.({ files: [file] }) && nav.share) {
    await nav.share({ files: [file], title: 'نسخة ساعاتي الاحتياطية' });
    markBackupSuccess();
    return payload;
  }

  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
  markBackupSuccess();
  return payload;
}

export function markBackupSuccess(): void {
  try {
    localStorage.setItem(LAST_BACKUP_STORAGE_KEY, String(Date.now()));
  } catch {
    // Ignore localStorage errors in restricted contexts
  }
}

export function getLastBackupTimestamp(): number | null {
  try {
    const raw = localStorage.getItem(LAST_BACKUP_STORAGE_KEY);
    if (!raw) return null;
    const ts = Number(raw);
    return Number.isFinite(ts) && ts > 0 ? ts : null;
  } catch {
    return null;
  }
}

/**
 * Restore the active employee's data from a validated backup, transactionally.
 * A backup belonging to a different employee is refused. Other employees'
 * data on this device is never touched. Restoring does not update the
 * last-backup timestamp.
 */
export async function restoreBackup(
  payload: BackupPayload,
  options?: { skipSafetyDownload?: boolean },
): Promise<{ restoredSessions: number; restoredRates: number; restoredLeaves: number }> {
  const validation = validateBackup(payload);
  if (!validation.valid) {
    throw new AppError(validation.error);
  }

  const employeeId = getActiveEmployeeId();
  if (payload.employeeId && payload.employeeId !== employeeId) {
    throw new AppError(
      `النسخة الاحتياطية دي بتاعة موظفة تانية (${payload.employeeId}) والموظفة الحالية ${getActiveEmployee().name}. بدّلي الموظفة الأول لو عايزة تستعيديها.`,
    );
  }

  if (!options?.skipSafetyDownload) {
    await exportBackupFile('saatty-safety-backup-before-restore');
  }

  await db.transaction(
    'rw',
    [db.sessions, db.rates, db.leaves, db.settings, db.employeeFeatures, db.importHistory, db.importDismissals, db.actualPay],
    async () => {
      await db.sessions.where('employeeId').equals(employeeId).delete();
      await db.rates.where('employeeId').equals(employeeId).delete();
      await db.leaves.where('employeeId').equals(employeeId).delete();
      await db.settings.where('employeeId').equals(employeeId).delete();
      await db.employeeFeatures.where('employeeId').equals(employeeId).delete();
      await db.importHistory.where('employeeId').equals(employeeId).delete();
      await db.importDismissals.where('employeeId').equals(employeeId).delete();
      await db.actualPay.where('employeeId').equals(employeeId).delete();

      const sessions = payload.data.sessions.map((s) => ({
        employeeId,
        startedAt: s.startedAt,
        endedAt: s.endedAt,
        source: s.source ?? ('manual' as const),
      }));
      if (sessions.length > 0) await db.sessions.bulkAdd(sessions);

      const rates = payload.data.rates.map((r) => ({
        employeeId,
        effectiveFrom: r.effectiveFrom,
        piastresPerHour: r.piastresPerHour,
        note: r.note || '',
      }));
      if (rates.length > 0) await db.rates.bulkAdd(rates);

      const leaves = payload.data.leaves.map((l) => ({ employeeId, date: l.date }));
      if (leaves.length > 0) await db.leaves.bulkAdd(leaves);

      const settingRows: SettingRecord[] = SETTING_KEYS.map((settingKey) => ({
        key: settingStorageKey(employeeId, settingKey),
        employeeId,
        settingKey,
        value: payload.data.settings[settingKey],
      }));
      await db.settings.bulkAdd(settingRows);

      const features = (payload.data.employeeFeatures ?? []).map((row) => ({
        employeeId,
        features: row.features ?? {},
      }));
      if (features.length > 0) await db.employeeFeatures.bulkPut(features);

      const history = (payload.data.importHistory ?? []).map((row) => ({
        employeeId,
        importedAt: row.importedAt,
        fileName: row.fileName,
        recordsDetected: row.recordsDetected,
        recordsAdded: row.recordsAdded,
        recordsSkipped: row.recordsSkipped,
        status: row.status,
      }));
      if (history.length > 0) await db.importHistory.bulkAdd(history);

      const dismissals = (payload.data.importDismissals ?? []).map((row) => ({
        employeeId,
        dismissedAt: row.dismissedAt,
      }));
      if (dismissals.length > 0) await db.importDismissals.bulkPut(dismissals);

      const actualPay = (payload.data.actualPay ?? []).map((row) => ({
        key: actualPayStorageKey(employeeId, row.payrollKey),
        employeeId,
        payrollKey: row.payrollKey,
        amountPiastres: row.amountPiastres,
        recordedAt: row.recordedAt ?? Date.now(),
      }));
      if (actualPay.length > 0) await db.actualPay.bulkPut(actualPay);
    },
  );

  return {
    restoredSessions: payload.data.sessions.length,
    restoredRates: payload.data.rates.length,
    restoredLeaves: payload.data.leaves.length,
  };
}
