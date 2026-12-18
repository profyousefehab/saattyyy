import {
  db,
  actualPayStorageKey,
  isValidPayrollKey,
  settingStorageKey,
  DEFAULT_PIASTRES_PER_HOUR,
  type SettingRecord,
  type Settings,
  type SettingKey,
} from '@/lib/db';
import { getActiveEmployeeId } from '@/lib/employee-features';
import { AppError } from '@/lib/errors';
import { addDaysToDateKey, cairoDateKey, wallTimeToMs } from '@/lib/time';

export interface RateInput {
  effectiveFrom: number;
  piastresPerHour: number;
  note: string;
}

async function ensureDbOpen(): Promise<void> {
  if (!db.isOpen()) {
    await db.open();
  }
}

export const MAX_SESSION_MS = 16 * 60 * 60 * 1000;

function assertValidInterval(startedAt: number, endedAt: number) {
  if (endedAt <= startedAt) {
    throw new AppError('وقت ما مشيتي لازم يكون بعد وقت وصولك');
  }
  if (endedAt - startedAt > MAX_SESSION_MS) {
    throw new AppError('مدة الشغل أكتر من 16 ساعة، راجعي وقت الوصول والمغادرة');
  }
  // Allow a tiny 1-second margin of clock drift between Date.now() calls
  if (endedAt > Date.now() + 1000) {
    throw new AppError('وقت ما مشيتي مينفعش يكون لسه مجاش');
  }
}

async function assertNoOverlap(startedAt: number, endedAt: number, ignoreId?: number) {
  const employeeId = getActiveEmployeeId();
  const overlap = await db.sessions
    .filter(
      (session) =>
        session.employeeId === employeeId &&
        session.id !== ignoreId &&
        session.startedAt < endedAt &&
        (session.endedAt ?? Infinity) > startedAt,
    )
    .first();
  if (overlap) {
    throw new AppError('الوقت ده داخل في وقت يوم شغل تاني مسجلاه');
  }
}

/**
 * Start a new work session.
 * Saves the session's exact startedAt timestamp immediately to IndexedDB.
 * Prevents creating duplicate active sessions.
 */
export async function startSession(startedAt: number): Promise<number> {
  await ensureDbOpen();
  const safeStartedAt = Math.min(startedAt, Date.now());

  const employeeId = getActiveEmployeeId();
  return db.transaction('rw', db.sessions, async () => {
    const open = await db.sessions
      .filter((session) => session.employeeId === employeeId && session.endedAt === null)
      .first();
    if (open) {
      throw new AppError('فيه يوم شغل مفتوح ولسه شغال');
    }
    const id = await db.sessions.add({ employeeId, startedAt: safeStartedAt, endedAt: null });
    return id as number;
  });
}

/**
 * End an active work session.
 */
export async function endSession(id: number, endedAt: number): Promise<void> {
  await ensureDbOpen();
  await db.transaction('rw', db.sessions, async () => {
    const session = await db.sessions.get(id);
    if (!session || session.employeeId !== getActiveEmployeeId() || session.endedAt !== null) {
      throw new AppError('اليوم ده مش مفتوح أصلاً');
    }
    assertValidInterval(session.startedAt, endedAt);
    await assertNoOverlap(session.startedAt, endedAt, id);
    await db.sessions.update(id, { endedAt });
  });
}

export async function updateSession(
  id: number,
  startedAt: number,
  endedAt: number | null,
): Promise<void> {
  await ensureDbOpen();
  await db.transaction('rw', [db.sessions, db.leaves], async () => {
    const session = await db.sessions.get(id);
    if (!session || session.employeeId !== getActiveEmployeeId()) {
      throw new AppError('اليوم ده مش موجود');
    }

    if (!Number.isFinite(startedAt) || startedAt <= 0) {
      throw new AppError('اكتبي التاريخ والوقت كاملين');
    }

    if (startedAt > Date.now() + 1000) {
      throw new AppError('وقت وصولك مينفعش يكون في المستقبل');
    }

    const leave = await db.leaves
      .where('[employeeId+date]')
      .equals([getActiveEmployeeId(), cairoDateKey(startedAt)])
      .first();
    if (leave) {
      throw new AppError('اليوم ده متسجل إجازة، مينفعش تسجليه شغل');
    }

    if (endedAt === null) {
      // Editing an active session's start time
      await assertNoOverlap(startedAt, Date.now(), id);
      await db.sessions.update(id, { startedAt });
    } else {
      // Editing a completed session's start and end times
      if (!Number.isFinite(endedAt) || endedAt <= 0) {
        throw new AppError('اكتبي التاريخ والوقت كاملين');
      }
      assertValidInterval(startedAt, endedAt);
      await assertNoOverlap(startedAt, endedAt, id);
      await db.sessions.update(id, { startedAt, endedAt });
    }
  });
}

export async function updateActiveSession(id: number, startedAt: number): Promise<void> {
  return updateSession(id, startedAt, null);
}

export async function addManualSession(startedAt: number, endedAt: number): Promise<void> {
  await ensureDbOpen();
  await db.transaction('rw', [db.sessions, db.leaves], async () => {
    assertValidInterval(startedAt, endedAt);
    await assertNoOverlap(startedAt, endedAt);
    const leave = await db.leaves
      .where('[employeeId+date]')
      .equals([getActiveEmployeeId(), cairoDateKey(startedAt)])
      .first();
    if (leave) {
      throw new AppError('اليوم ده متسجل إجازة، مينفعش تسجليه شغل');
    }
    await db.sessions.add({ employeeId: getActiveEmployeeId(), startedAt, endedAt });
  });
}

export async function deleteSession(id: number): Promise<void> {
  await ensureDbOpen();
  const session = await db.sessions.get(id);
  if (session && session.employeeId === getActiveEmployeeId()) {
    await db.sessions.delete(id);
  }
}

async function assertRateStartIsFree(effectiveFrom: number, ignoreId?: number) {
  const clash = await db.rates
    .where('[employeeId+effectiveFrom]')
    .equals([getActiveEmployeeId(), effectiveFrom])
    .first();
  if (clash && clash.id !== ignoreId) {
    throw new AppError('فيه سعر بيبدأ في اليوم ده بالفعل');
  }
}

export async function addRate(input: RateInput): Promise<void> {
  await ensureDbOpen();
  await db.transaction('rw', db.rates, async () => {
    await assertRateStartIsFree(input.effectiveFrom);
    await db.rates.add({ ...input, employeeId: getActiveEmployeeId() });
  });
}

export async function updateRate(id: number, input: RateInput): Promise<void> {
  await ensureDbOpen();
  await db.transaction('rw', db.rates, async () => {
    await assertRateStartIsFree(input.effectiveFrom, id);
    const existing = await db.rates.get(id);
    if (!existing || existing.employeeId !== getActiveEmployeeId()) {
      throw new AppError('السعر ده مش موجود');
    }
    await db.rates.update(id, input);
  });
}

export async function addLeave(dateKey: string): Promise<void> {
  await ensureDbOpen();
  await db.transaction('rw', [db.leaves, db.sessions], async () => {
    const existing = await db.leaves
      .where('[employeeId+date]')
      .equals([getActiveEmployeeId(), dateKey])
      .first();
    if (existing) {
      throw new AppError('الإجازة دي متسجلة قبل كده');
    }
    const dayStart = wallTimeToMs(dateKey, 0, 0);
    const dayEnd = wallTimeToMs(addDaysToDateKey(dateKey, 1), 0, 0);
    const worked = await db.sessions
      .where('[employeeId+startedAt]')
      .between([getActiveEmployeeId(), dayStart], [getActiveEmployeeId(), dayEnd], true, false)
      .count();
    if (worked > 0) {
      throw new AppError('فيه شغل متسجل في اليوم ده، مينفعش تسجليه إجازة');
    }
    await db.leaves.add({ employeeId: getActiveEmployeeId(), date: dateKey });
  });
}

export async function deleteLeave(id: number): Promise<void> {
  await ensureDbOpen();
  const leave = await db.leaves.get(id);
  if (leave && leave.employeeId === getActiveEmployeeId()) {
    await db.leaves.delete(id);
  }
}

export async function saveSettings(values: Settings): Promise<void> {
  await ensureDbOpen();
  const employeeId = getActiveEmployeeId();
  const rows: SettingRecord[] = (Object.keys(values) as SettingKey[]).map((settingKey) => ({
    key: settingStorageKey(employeeId, settingKey),
    employeeId,
    settingKey,
    value: values[settingKey],
  }));
  await db.settings.bulkPut(rows);
}

/** Seed a default rate for an employee who has none yet (e.g. after switching). */
export async function ensureEmployeeSeed(employeeId: string): Promise<void> {
  await ensureDbOpen();
  const count = await db.rates.where('employeeId').equals(employeeId).count();
  if (count === 0) {
    await db.rates.add({
      employeeId,
      effectiveFrom: 0,
      piastresPerHour: DEFAULT_PIASTRES_PER_HOUR,
      note: 'السعر الأساسي',
    });
  }
}

export function toSettings(rows: SettingRecord[], defaults: Settings): Settings {
  const settings = { ...defaults };
  for (const row of rows) {
    if (row.settingKey in settings) {
      settings[row.settingKey] = row.value;
    }
  }
  return settings;
}

/** Save (or overwrite) the actual salary received for a payroll month. */
export async function saveActualPay(payrollKey: string, amountPiastres: number): Promise<void> {
  await ensureDbOpen();
  if (!isValidPayrollKey(payrollKey)) {
    throw new AppError('شهر القبض غير صالح');
  }
  if (!Number.isInteger(amountPiastres) || amountPiastres < 0) {
    throw new AppError('اكتبي مبلغ قبض مظبوط');
  }
  const employeeId = getActiveEmployeeId();
  await db.actualPay.put({
    key: actualPayStorageKey(employeeId, payrollKey),
    employeeId,
    payrollKey,
    amountPiastres,
    recordedAt: Date.now(),
  });
}

/** Remove the recorded actual salary for a payroll month. */
export async function deleteActualPay(payrollKey: string): Promise<void> {
  await ensureDbOpen();
  await db.actualPay.delete(actualPayStorageKey(getActiveEmployeeId(), payrollKey));
}
