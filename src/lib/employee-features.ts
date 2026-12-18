import { useEffect, useState } from 'react';
import { db, type ImportHistoryRecord } from '@/lib/db';
import { normalizeArabic } from '@/lib/attendance-parser';
import type { LedgerData } from '@/lib/calculations';
import { addDaysToDateKey, cairoDateKey, payrollCycleRange } from '@/lib/time';

export interface EmployeeProfile {
  id: string;
  name: string;
  /** Attendance-system code, when known. Compared before name on import. */
  code?: string;
}

export const KNOWN_EMPLOYEES: EmployeeProfile[] = [
  { id: 'mariam', name: 'مريم' },
  { id: 'youssef', name: 'يوسف' },
];

export const CURRENT_EMPLOYEE_ID = 'mariam';
const ACTIVE_EMPLOYEE_KEY = 'saatty_active_employee_id';

/**
 * Returns the currently active employee identifier.
 * Stored in localStorage so users/tests can easily switch profiles.
 */
export function getActiveEmployeeId(): string {
  try {
    return localStorage.getItem(ACTIVE_EMPLOYEE_KEY) || CURRENT_EMPLOYEE_ID;
  } catch {
    return CURRENT_EMPLOYEE_ID;
  }
}

/**
 * Set the currently active employee and dispatch a change event.
 */
export function setActiveEmployeeId(id: string): void {
  try {
    localStorage.setItem(ACTIVE_EMPLOYEE_KEY, id);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('saatty_employee_changed', { detail: id }));
    }
  } catch {
    // ignore
  }
}

/**
 * Retrieve the active employee profile.
 */
export function getActiveEmployee(): EmployeeProfile {
  const id = getActiveEmployeeId();
  return (
    KNOWN_EMPLOYEES.find((e) => e.id === id) || {
      id,
      name: id === 'mariam' ? 'مريم' : id === 'youssef' ? 'يوسف' : id,
    }
  );
}

async function ensureDbOpen(): Promise<void> {
  if (!db.isOpen()) {
    await db.open();
  }
}

/**
 * Check whether a specific feature is enabled for the given employee.
 * Defaults: 'mariam' has 'attendanceImport' = true; all other employees = false.
 */
export async function isFeatureEnabled(employeeId: string, feature: string): Promise<boolean> {
  await ensureDbOpen();
  const record = await db.employeeFeatures.get(employeeId);
  if (!record) {
    return employeeId === 'mariam' && feature === 'attendanceImport';
  }
  if (record.features[feature] === undefined) {
    return employeeId === 'mariam' && feature === 'attendanceImport';
  }
  return record.features[feature] === true;
}

/**
 * Enable or disable a specific feature for the given employee.
 */
export async function setFeatureEnabled(
  employeeId: string,
  feature: string,
  enabled: boolean,
): Promise<void> {
  await ensureDbOpen();
  const existing = await db.employeeFeatures.get(employeeId);
  if (existing) {
    await db.employeeFeatures.update(employeeId, {
      features: { ...existing.features, [feature]: enabled },
    });
  } else {
    await db.employeeFeatures.add({
      employeeId,
      features: { [feature]: enabled },
    });
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('saatty_features_changed', { detail: { employeeId, feature, enabled } }));
  }
}

/**
 * Record that the user dismissed the import card.
 */
export async function dismissImportCard(employeeId: string): Promise<void> {
  await ensureDbOpen();
  await db.importDismissals.put({ employeeId, dismissedAt: Date.now() });
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('saatty_dismissal_changed', { detail: employeeId }));
  }
}

/**
 * Undo dismissal of the import card (e.g. from settings for testing).
 */
export async function undismissImportCard(employeeId: string): Promise<void> {
  await ensureDbOpen();
  await db.importDismissals.delete(employeeId);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('saatty_dismissal_changed', { detail: employeeId }));
  }
}

/**
 * Check whether the import card has been dismissed by this employee.
 */
export async function isImportCardDismissed(employeeId: string): Promise<boolean> {
  await ensureDbOpen();
  const record = await db.importDismissals.get(employeeId);
  return record !== undefined;
}

/**
 * Add a record to the import history log.
 * Returns the auto-generated id.
 */
export async function addImportHistoryRecord(
  record: Omit<ImportHistoryRecord, 'id'>,
): Promise<number> {
  await ensureDbOpen();
  const id = await db.importHistory.add(record as ImportHistoryRecord);
  return id as number;
}

/**
 * Retrieve all import history records for the given employee, newest first.
 */
export async function getImportHistory(employeeId: string): Promise<ImportHistoryRecord[]> {
  await ensureDbOpen();
  return db.importHistory.where('employeeId').equals(employeeId).reverse().sortBy('importedAt');
}

/**
 * Check which days in the current payroll cycle (from start up to now) have no recorded
 * sessions and no recorded leaves.
 */
export function getMissingAttendanceDays(ledger: LedgerData, payrollKey: string, now: number): string[] {
  const range = payrollCycleRange(payrollKey);
  const today = cairoDateKey(now);
  const endCheckDate = today <= range.endDateKey ? today : range.endDateKey;

  const recordedSessionDates = new Set(ledger.sessions.map((s) => cairoDateKey(s.startedAt)));
  const recordedLeaveDates = new Set(ledger.leaves.map((l) => l.date));

  const missingDates: string[] = [];
  let cur = range.startDateKey;

  while (cur <= endCheckDate) {
    if (!recordedSessionDates.has(cur) && !recordedLeaveDates.has(cur)) {
      missingDates.push(cur);
    }
    cur = addDaysToDateKey(cur, 1);
  }

  return missingDates;
}

/**
 * React hook to keep the active employee and feature flag status in reactive sync.
 */
export function useActiveEmployeeFeatures() {
  const [employee, setEmployee] = useState<EmployeeProfile>(() => getActiveEmployee());
  const [isImportEnabled, setIsImportEnabled] = useState(false);
  const [isDismissed, setIsDismissed] = useState(false);
  const [loading, setLoading] = useState(true);

  const refresh = async () => {
    const curEmp = getActiveEmployee();
    setEmployee(curEmp);
    const [enabled, dismissed] = await Promise.all([
      isFeatureEnabled(curEmp.id, 'attendanceImport'),
      isImportCardDismissed(curEmp.id),
    ]);
    setIsImportEnabled(enabled);
    setIsDismissed(dismissed);
    setLoading(false);
  };

  useEffect(() => {
    refresh();

    const handleEmployeeChange = () => refresh();
    const handleFeaturesChange = () => refresh();
    const handleDismissalChange = () => refresh();

    window.addEventListener('saatty_employee_changed', handleEmployeeChange);
    window.addEventListener('saatty_features_changed', handleFeaturesChange);
    window.addEventListener('saatty_dismissal_changed', handleDismissalChange);

    return () => {
      window.removeEventListener('saatty_employee_changed', handleEmployeeChange);
      window.removeEventListener('saatty_features_changed', handleFeaturesChange);
      window.removeEventListener('saatty_dismissal_changed', handleDismissalChange);
    };
  }, []);

  return {
    employee,
    isImportEnabled,
    isDismissed,
    loading,
    refresh,
  };
}

export type SheetIdentityCheck =
  | { status: 'match' }
  | { status: 'mismatch'; message: string }
  | { status: 'unknown'; message: string };

/**
 * Verify an attendance sheet belongs to the active employee.
 * Code is compared first when both sides have one; otherwise the sheet
 * name must contain (or be contained in) the active employee's name,
 * so a full name like "مريم حسام الدين" matches profile "مريم" while a
 * colleague's sheet is blocked. No name/code at all needs confirmation.
 */
export function verifySheetIdentity(
  sheet: { employeeName?: string; employeeCode?: string },
  employee: EmployeeProfile,
): SheetIdentityCheck {
  const sheetCode = sheet.employeeCode?.trim();
  const sheetName = sheet.employeeName?.trim();
  if (sheetCode && employee.code) {
    if (sheetCode === employee.code) return { status: 'match' };
    return {
      status: 'mismatch',
      message: `الكشف ده بتاع موظفة تانية (كود ${sheetCode}${sheetName ? ` - ${sheetName}` : ''}) والموظفة الحالية ${employee.name} (كود ${employee.code}). الاستيراد اتوقف.`,
    };
  }
  if (sheetName) {
    const sheetNorm = normalizeArabic(sheetName);
    const empNorm = normalizeArabic(employee.name);
    if (sheetNorm.includes(empNorm) || empNorm.includes(sheetNorm)) {
      return { status: 'match' };
    }
    return {
      status: 'mismatch',
      message: `الكشف ده باسم "${sheetName}"${sheetCode ? ` (كود ${sheetCode})` : ''} والموظفة الحالية ${employee.name}. الاستيراد اتوقف عشان ميتحسبش لحد تاني.`,
    };
  }
  if (sheetCode && !employee.code) {
    return {
      status: 'unknown',
      message: `الكشف فيه كود موظفة (${sheetCode}) بس من غير اسم، ومفيش كود مسجل لـ ${employee.name} عشان نقارن. متأكدة إن الكشف ده بتاعك؟`,
    };
  }
  return {
    status: 'unknown',
    message: `الكشف مفيهوش اسم ولا كود موظفة. متأكدة إنه بتاع ${employee.name}؟`,
  };
}
