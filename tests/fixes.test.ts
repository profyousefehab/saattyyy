import 'fake-indexeddb/auto';
// Node has no localStorage; provide one so employee switching works in tests.
const store = new Map<string, string>();
(globalThis as Record<string, unknown>).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => { store.set(k, v); },
  removeItem: (k: string) => { store.delete(k); },
};
import { db } from '../src/lib/db';
import { validateBackup, getCurrentBackupPayload, restoreBackup, type BackupPayload } from '../src/lib/backup';
import { verifySheetIdentity, setActiveEmployeeId } from '../src/lib/employee-features';
import { bulkAddImportedSessions, computeSessionInterval } from '../src/lib/import-repository';
import { addManualSession } from '../src/lib/repository';
import { rateRecordAt } from '../src/lib/calculations';
import { normalizeDate, parseTableGrid } from '../src/lib/attendance-parser';
import { wallTimeToMs } from '../src/lib/time';

function assert(condition: boolean, message: string) {
  if (!condition) throw new Error(`FAIL: ${message}`);
  console.log(`  ✓ ${message}`);
}

console.log('=== Fix regression tests ===\n');

// Serial dates + impossible dates
assert(normalizeDate('45658') === '2025-01-01', 'serial 45658 = 2025-01-01');
assert(normalizeDate('31/02/2026') === null, '31/02 rejected, not rolled to March');
assert(normalizeDate('2026-02-31') === null, '2026-02-31 rejected');

// Sheet identity
assert(verifySheetIdentity({ employeeName: 'مريم حسام الدين', employeeCode: '87' }, { id: 'mariam', name: 'مريم' }).status === 'match', 'full name matches profile first name');
assert(verifySheetIdentity({ employeeName: 'أحمد علي', employeeCode: '99' }, { id: 'mariam', name: 'مريم' }).status === 'mismatch', 'colleague sheet blocked');
assert(verifySheetIdentity({}, { id: 'mariam', name: 'مريم' }).status === 'unknown', 'no identity needs confirmation');
assert(verifySheetIdentity({ employeeCode: '55' }, { id: 'mariam', name: 'مريم', code: '87' }).status === 'mismatch', 'code mismatch blocked first');

// Explicit checkout date respected
const explicit = computeSessionInterval('2026-11-01', '09:00', '17:00', '2026-11-02');
assert(explicit?.durationMs === 32 * 3600000, 'explicit checkout date gives 32h, not inferred 8h');

// rateRecordAt defensive
assert(rateRecordAt([
  { employeeId: 'mariam', effectiveFrom: 100, piastresPerHour: 2000, note: '' },
  { employeeId: 'mariam', effectiveFrom: 0, piastresPerHour: 1500, note: '' },
], 50).piastresPerHour === 1500, 'unsorted rates sorted defensively');
let threw = false;
try { rateRecordAt([], 0); } catch { threw = true; }
assert(threw, 'empty rates throw clear error, not crash');

// Backup semantic validation
const base: BackupPayload = {
  app: 'saatty', version: 2, exportedAt: new Date().toISOString(), employeeId: 'mariam',
  data: {
    sessions: [{ employeeId: 'mariam', startedAt: wallTimeToMs('2026-11-01', 9, 0), endedAt: wallTimeToMs('2026-11-01', 17, 0) }],
    rates: [{ employeeId: 'mariam', effectiveFrom: 0, piastresPerHour: 1500, note: '' }],
    leaves: [], settings: { dailyTargetMinutes: 420, plannedWorkdays: 26, leaveAllowance: 4 },
  },
};
assert(validateBackup(base).valid, 'valid backup passes');
const overlap = structuredClone(base);
overlap.data.sessions.push({ employeeId: 'mariam', startedAt: wallTimeToMs('2026-11-01', 10, 0), endedAt: wallTimeToMs('2026-11-01', 18, 0) });
assert(!validateBackup(overlap).valid, 'overlapping sessions rejected');
const badLeave = structuredClone(base);
badLeave.data.leaves.push({ employeeId: 'mariam', date: '2026-99-99' });
assert(!validateBackup(badLeave).valid, '2026-99-99 leave rejected');
const frac = structuredClone(base);
frac.data.rates[0].piastresPerHour = 1500.5;
assert(!validateBackup(frac).valid, 'fractional piastresPerHour rejected');
const future = structuredClone(base);
future.data.sessions[0].startedAt = Date.now() + 86400000;
future.data.sessions[0].endedAt = Date.now() + 90000000;
assert(!validateBackup(future).valid, 'future session rejected');
const extraKey = structuredClone(base) as unknown as { data: { settings: Record<string, number> } };
extraKey.data.settings.evil = 1;
assert(!validateBackup(extraKey).valid, 'non-whitelisted settings key rejected');

// Employee separation + backup round trip incl. import history
await db.open();
await Promise.all([db.sessions.clear(), db.rates.clear(), db.leaves.clear(), db.settings.clear(), db.importHistory.clear(), db.employeeFeatures.clear(), db.importDismissals.clear()]);
setActiveEmployeeId('mariam');
await db.rates.add({ employeeId: 'mariam', effectiveFrom: 0, piastresPerHour: 1500, note: 'base' });
await addManualSession(wallTimeToMs('2026-11-03', 9, 0), wallTimeToMs('2026-11-03', 17, 0));
await db.importHistory.add({ employeeId: 'mariam', importedAt: 1, fileName: 'x.xlsx', recordsDetected: 1, recordsAdded: 1, recordsSkipped: 0, status: 'success' });
const payload = await getCurrentBackupPayload();
assert(payload.employeeId === 'mariam', 'backup carries employeeId');
assert(payload.data.importHistory?.length === 1, 'backup includes import history');
assert(payload.data.sessions.length === 1, 'backup has mariam session');

setActiveEmployeeId('youssef');
const youssefSessions = await db.sessions.where('employeeId').equals('youssef').count();
assert(youssefSessions === 0, 'switching employee shows no sessions of the other');
let restoreBlocked = false;
try { await restoreBackup(payload, { skipSafetyDownload: true }); } catch { restoreBlocked = true; }
assert(restoreBlocked, 'restoring another employee backup is refused');

setActiveEmployeeId('mariam');
await db.sessions.clear(); await db.importHistory.clear();
await restoreBackup(payload, { skipSafetyDownload: true });
assert((await db.sessions.where('employeeId').equals('mariam').count()) === 1, 'restore brings sessions back');
assert((await db.importHistory.where('employeeId').equals('mariam').count()) === 1, 'restore brings import history back');

// Import guards: future + >16h skipped with reasons
const bulk = await bulkAddImportedSessions([
  { startedAt: Date.now() + 86400000, endedAt: Date.now() + 90000000 },
  { startedAt: wallTimeToMs('2026-11-05', 9, 0), endedAt: wallTimeToMs('2026-11-06', 8, 59) },
]);
assert(bulk.added === 0 && bulk.skipped === 2 && bulk.errors.length === 2, 'future and 23h59m imports skipped with reasons');

// Bare numbers are not dates outside the date column
const grid = [
  ['الكود', 'اسم الموظف', 'التاريخ', 'وقت الحضور', 'وقت الانصراف'],
  ['45658', 'مريم', '2026-11-01', '09:00', '17:00'],
];
const parsed = parseTableGrid(grid, 'x.csv', 'csv');
assert(parsed.rows[0].date === '2026-11-01', 'code column number not read as date');
assert(parsed.rows[0].employeeCode === '45658', 'employee code preserved');

console.log('\n=== ALL FIX TESTS PASSED ===');
