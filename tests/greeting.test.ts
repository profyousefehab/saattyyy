import assert from 'node:assert';
import { getGreetingInfo, daysToPayday } from '../src/lib/greeting';
import { WISDOM_365 } from '../src/lib/wisdom';
assert.strictEqual(WISDOM_365.length, 365);
assert.strictEqual(new Set(WISDOM_365).size, 365);

// Cairo is UTC+2 in winter: 10:00Z = 12:00 Cairo
const at = (iso: string) => Date.parse(iso);

assert.strictEqual(daysToPayday(25), 0);
assert.strictEqual(daysToPayday(20), 5);
assert.strictEqual(getGreetingInfo(at('2026-12-25T08:00:00Z')).quoteCategory, 'payday');
assert.strictEqual(getGreetingInfo(at('2026-12-22T08:00:00Z')).quoteCategory, 'nearPayday');
assert.strictEqual(getGreetingInfo(at('2026-12-27T08:00:00Z')).quoteCategory, 'afterPayday');
// 2026-12-18 is Friday
assert.strictEqual(getGreetingInfo(at('2026-12-18T08:00:00Z')).greeting, 'جمعة مباركة');
// morning weekday (Mon 2026-12-14, 08:00 Cairo)
assert.strictEqual(getGreetingInfo(at('2026-12-14T06:00:00Z')).quoteCategory, 'morning');
// quote rotates within category across days
const q1 = getGreetingInfo(at('2026-12-21T08:00:00Z')).quote;
const q2 = getGreetingInfo(at('2026-12-22T08:00:00Z')).quote;
assert.notStrictEqual(q1, q2);
console.log('=== GREETING TESTS PASSED ===');
