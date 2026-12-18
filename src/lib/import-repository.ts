import { db, type WorkSession } from '@/lib/db';
import { addDaysToDateKey, cairoDateKey, isRealDateKey, parseTimeInput, wallTimeToMs } from '@/lib/time';
import { getActiveEmployeeId } from '@/lib/employee-features';
import { MAX_SESSION_MS } from '@/lib/repository';

/**
 * Compute startedAt, endedAt, durationMs from dateKey, checkIn (HH:MM), checkOut (HH:MM).
 * Accurately handles sessions that cross midnight (e.g. 22:00 -> 06:00).
 */
export function computeSessionInterval(
  dateKey: string,
  checkIn: string,
  checkOut: string,
  checkOutDateKey?: string,
): { startedAt: number; endedAt: number; durationMs: number; crossesMidnight: boolean } | null {
  if (!dateKey || !checkIn || !checkOut || !isRealDateKey(dateKey)) return null;
  if (checkOutDateKey && !isRealDateKey(checkOutDateKey)) return null;
  const startParts = parseTimeInput(checkIn);
  const endParts = parseTimeInput(checkOut);
  if (
    isNaN(startParts.hour) ||
    isNaN(startParts.minute) ||
    isNaN(endParts.hour) ||
    isNaN(endParts.minute)
  ) {
    return null;
  }
  const startedAt = wallTimeToMs(dateKey, startParts.hour, startParts.minute);

  // Check if session crosses midnight (check-out time earlier than check-in time)
  const crossesMidnight =
    endParts.hour < startParts.hour ||
    (endParts.hour === startParts.hour && endParts.minute < startParts.minute);

  // An explicit checkout date from the sheet wins over overnight inference.
  const endDateKey = checkOutDateKey ?? (crossesMidnight ? addDaysToDateKey(dateKey, 1) : dateKey);
  const endedAt = wallTimeToMs(endDateKey, endParts.hour, endParts.minute);

  if (endedAt <= startedAt) return null;
  return {
    startedAt,
    endedAt,
    durationMs: endedAt - startedAt,
    crossesMidnight: endDateKey !== dateKey,
  };
}

async function ensureDbOpen(): Promise<void> {
  if (!db.isOpen()) {
    await db.open();
  }
}

/**
 * Check whether a proposed session overlaps with any existing session.
 * Returns the overlapping session if found, `undefined` otherwise.
 * Does not throw — intended for preview / duplicate detection.
 */
export async function checkSessionOverlap(
  startedAt: number,
  endedAt: number,
): Promise<WorkSession | undefined> {
  await ensureDbOpen();
  const employeeId = getActiveEmployeeId();
  return db.sessions
    .filter(
      (session) =>
        session.employeeId === employeeId &&
        session.startedAt < endedAt &&
        (session.endedAt ?? Infinity) > startedAt,
    )
    .first();
}

export interface BulkImportResult {
  added: number;
  skipped: number;
  errors: string[];
}

/**
 * Add multiple imported sessions in a single transaction.
 * Sessions that overlap with existing data are skipped (not thrown).
 * Returns a summary of what happened.
 */
export async function bulkAddImportedSessions(
  sessions: Array<{ startedAt: number; endedAt: number }>,
): Promise<BulkImportResult> {
  await ensureDbOpen();

  return db.transaction('rw', [db.sessions, db.leaves], async () => {
    let added = 0;
    let skipped = 0;
    const errors: string[] = [];

    for (const { startedAt, endedAt } of sessions) {
      try {
        // Validate interval
        if (endedAt <= startedAt) {
          skipped++;
          errors.push(`تم تخطي جلسة: وقت المغادرة قبل وقت الوصول (${startedAt})`);
          continue;
        }

        if (startedAt > Date.now()) {
          skipped++;
          errors.push(`تم تخطي جلسة في المستقبل (${cairoDateKey(startedAt)})`);
          continue;
        }
        if (endedAt - startedAt > MAX_SESSION_MS) {
          skipped++;
          errors.push(`تم تخطي جلسة أطول من 16 ساعة (${cairoDateKey(startedAt)})`);
          continue;
        }

        // Check overlap (same employee only)
        const overlap = await db.sessions
          .filter(
            (s) =>
              s.employeeId === getActiveEmployeeId() &&
              s.startedAt < endedAt &&
              (s.endedAt ?? Infinity) > startedAt,
          )
          .first();
        if (overlap) {
          skipped++;
          errors.push(`تم تخطي جلسة متقاطعة (${new Date(startedAt).toISOString()})`);
          continue;
        }

        // Check leave
        const leave = await db.leaves
    .where('[employeeId+date]')
    .equals([getActiveEmployeeId(), cairoDateKey(startedAt)])
    .first();
        if (leave) {
          skipped++;
          errors.push(
            `تم تخطي جلسة في يوم إجازة (${cairoDateKey(startedAt)})`,
          );
          continue;
        }

        await db.sessions.add({ employeeId: getActiveEmployeeId(), startedAt, endedAt, source: 'import' });
        added++;
      } catch (err) {
        skipped++;
        const msg = err instanceof Error ? err.message : String(err);
        errors.push(`خطأ أثناء إضافة جلسة (${new Date(startedAt).toISOString()}): ${msg}`);
      }
    }

    return { added, skipped, errors };
  });
}
