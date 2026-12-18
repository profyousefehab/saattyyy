import 'fake-indexeddb/auto';
import Dexie from 'dexie';

function assert(condition: boolean, message: string) {
  if (!condition) throw new Error(`FAIL: ${message}`);
  console.log(`  ✓ ${message}`);
}

// Build a v2 database exactly as the old app left it (no employeeId anywhere).
const old = new Dexie('saaty');
old.version(1).stores({ sessions: '++id, startedAt', rates: '++id, effectiveFrom', leaves: '++id, &date', settings: 'key' });
old.version(2).stores({
  sessions: '++id, startedAt', rates: '++id, effectiveFrom', leaves: '++id, &date', settings: 'key',
  employeeFeatures: '&employeeId', importHistory: '++id, employeeId, importedAt', importDismissals: '&employeeId',
});
await old.open();
await old.table('sessions').add({ startedAt: 1000, endedAt: 2000, source: 'manual' });
await old.table('rates').add({ effectiveFrom: 0, piastresPerHour: 1500, note: 'base' });
await old.table('leaves').add({ date: '2026-11-01' });
await old.table('settings').bulkAdd([{ key: 'dailyTargetMinutes', value: 480 }]);
old.close();

// Now open with the new code: v3 migration must assign rows to mariam.
const { db } = await import('../src/lib/db');
await db.open();
const sessions = await db.sessions.toArray();
assert(sessions.length === 1 && sessions[0].employeeId === 'mariam', 'existing session migrated to mariam, not lost');
const rates = await db.rates.toArray();
assert(rates.length === 1 && rates[0].employeeId === 'mariam', 'existing rate migrated');
const leaves = await db.leaves.toArray();
assert(leaves.length === 1 && leaves[0].employeeId === 'mariam', 'existing leave migrated');
const settings = await db.settings.toArray();
assert(settings.length === 1 && settings[0].employeeId === 'mariam' && settings[0].settingKey === 'dailyTargetMinutes' && settings[0].value === 480, 'existing settings migrated with value intact');
console.log('\n=== MIGRATION TEST PASSED ===');
