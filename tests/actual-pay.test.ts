import 'fake-indexeddb/auto';
const store = new Map<string, string>();
(globalThis as Record<string, unknown>).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => { store.set(k, v); },
  removeItem: (k: string) => { store.delete(k); },
};
import { db, actualPayStorageKey } from '../src/lib/db';
import { saveActualPay, deleteActualPay } from '../src/lib/repository';
import { validateBackup, getCurrentBackupPayload, restoreBackup, type BackupPayload } from '../src/lib/backup';
import { setActiveEmployeeId } from '../src/lib/employee-features';

function assert(condition: boolean, message: string) {
  if (!condition) throw new Error(`FAIL: ${message}`);
  console.log(`  ✓ ${message}`);
}

console.log('=== Actual pay tests ===\n');

await db.open();
setActiveEmployeeId('youssef');
await saveActualPay('2026-12', 450050);
let row = await db.actualPay.get(actualPayStorageKey('youssef', '2026-12'));
assert(row?.amountPiastres === 450050, 'actual pay saved per employee+month in piastres');

await saveActualPay('2026-12', 460000);
row = await db.actualPay.get(actualPayStorageKey('youssef', '2026-12'));
assert(row?.amountPiastres === 460000 && (await db.actualPay.count()) === 1, 're-saving same month overwrites, no duplicate');

setActiveEmployeeId('mariam');
assert((await db.actualPay.get(actualPayStorageKey('mariam', '2026-12'))) === undefined, 'other employee does not see youssef actual pay');
await saveActualPay('2026-12', 300000);

let threw = false;
try { await saveActualPay('2026-13', 100); } catch { threw = true; }
assert(threw, 'invalid payroll month rejected');
threw = false;
try { await saveActualPay('2026-11', 100.5); } catch { threw = true; }
assert(threw, 'fractional piastres rejected');

// Backup includes only active employee actual pay and restores it
const payload = await getCurrentBackupPayload();
assert(payload.data.actualPay?.length === 1 && payload.data.actualPay[0].amountPiastres === 300000, 'backup includes active employee actual pay only');
assert(validateBackup(payload).valid, 'backup with actual pay validates');

const dup: BackupPayload = structuredClone(payload);
dup.data.actualPay = [...(dup.data.actualPay ?? []), ...(dup.data.actualPay ?? [])];
assert(!validateBackup(dup).valid, 'duplicate actual pay month in backup rejected');

const bad: BackupPayload = structuredClone(payload);
bad.data.actualPay = [{ key: 'x', employeeId: 'mariam', payrollKey: '2026-12', amountPiastres: -5, recordedAt: 1 }];
assert(!validateBackup(bad).valid, 'negative actual pay in backup rejected');

await deleteActualPay('2026-12');
assert((await db.actualPay.get(actualPayStorageKey('mariam', '2026-12'))) === undefined, 'actual pay deleted');
await restoreBackup(payload, { skipSafetyDownload: true });
row = await db.actualPay.get(actualPayStorageKey('mariam', '2026-12'));
assert(row?.amountPiastres === 300000, 'restore brings actual pay back');
assert((await db.actualPay.get(actualPayStorageKey('youssef', '2026-12')))?.amountPiastres === 460000, 'restore does not touch other employee actual pay');

console.log('\n=== ACTUAL PAY TESTS PASSED ===');
