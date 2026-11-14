import { db, type WorkSession } from '@/lib/db';
import { AppError } from '@/lib/errors';
import { addDaysToDateKey, cairoDateKey, parseTimeInput, wallTimeToMs } from '@/lib/time';

/**
 * Compute startedAt, endedAt, durationMs from dateKey, checkIn (HH:MM), checkOut (HH:MM).
 * Accurately handles sessions that cross midnight (e.g. 22:00 -> 06:00).
 */
export function computeSessionInterval(
  dateKey: string,
  checkIn: string,
  checkOut: string,
): { startedAt: number; endedAt: number; durationMs: number; crossesMidnight: boolean } | null {
  if (!dateKey || !checkIn || !checkOut) return null;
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

  const endDateKey = crossesMidnight ? addDaysToDateKey(dateKey, 1) : dateKey;
  const endedAt = wallTimeToMs(endDateKey, endParts.hour, endParts.minute);

  if (endedAt <= startedAt) return null;
  return { startedAt, endedAt, durationMs: endedAt - startedAt, crossesMidnight };
}

async function ensureDbOpen(): Promise<void> {
  if (!db.isOpen()) {
    await db.open();
  }
}

function assertValidImportInterval(startedAt: number, endedAt: number): void {
  if (endedAt <= startedAt) {
    throw new AppError('وقت المغادرة لازم يكون بعد وقت الوصول');
  }
  // No future check — imported sessions are historical.
}

async function assertNoOverlap(
  startedAt: number,
  endedAt: number,
  ignoreId?: number,
): Promise<void> {
  const overlap = await db.sessions
    .filter(
      (session) =>
        session.id !== ignoreId &&
        session.startedAt < endedAt &&
        (session.endedAt ?? Infinity) > startedAt,
    )
    .first();
  if (overlap) {
    throw new AppError('الوقت ده بيتقاطع مع يوم شغل تاني');
  }
}

async function assertNoLeaveOnDate(startedAt: number): Promise<void> {
  const leave = await db.leaves.where('date').equals(cairoDateKey(startedAt)).first();
  if (leave) {
    throw new AppError('اليوم ده متسجل إجازة، مينفعش تسجله شغل');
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
  return db.sessions
    .filter(
      (session) =>
        session.startedAt < endedAt && (session.endedAt ?? Infinity) > startedAt,
    )
    .first();
}

/**
 * Add a single imported work session.
 * Similar to `addManualSession` but sets `source: 'import'` and omits the
 * future-time check (imported sessions are historical).
 */
export async function addImportedSession(
  startedAt: number,
  endedAt: number,
): Promise<number> {
  await ensureDbOpen();
  return db.transaction('rw', [db.sessions, db.leaves], async () => {
    assertValidImportInterval(startedAt, endedAt);
    await assertNoOverlap(startedAt, endedAt);
    await assertNoLeaveOnDate(startedAt);
    const id = await db.sessions.add({ startedAt, endedAt, source: 'import' });
    return id as number;
  });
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

        // Check overlap
        const overlap = await db.sessions
          .filter(
            (s) => s.startedAt < endedAt && (s.endedAt ?? Infinity) > startedAt,
          )
          .first();
        if (overlap) {
          skipped++;
          errors.push(`تم تخطي جلسة متقاطعة (${new Date(startedAt).toISOString()})`);
          continue;
        }

        // Check leave
        const leave = await db.leaves.where('date').equals(cairoDateKey(startedAt)).first();
        if (leave) {
          skipped++;
          errors.push(
            `تم تخطي جلسة في يوم إجازة (${cairoDateKey(startedAt)})`,
          );
          continue;
        }

        await db.sessions.add({ startedAt, endedAt, source: 'import' });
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
