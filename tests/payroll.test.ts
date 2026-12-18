import {
  payrollKeyForDate,
  payrollCycleRange,
  shiftPayrollKey,
  isDateInPayrollCycle,
  formatPayrollLabels,
  wallTimeToMs,
} from '../src/lib/time';
import {
  summarizePayroll,
  sessionRateSegments,
  sessionEarningsPiastres,
  type LedgerData,
} from '../src/lib/calculations';
import type { RateRecord, WorkSession, LeaveRecord, Settings } from '../src/lib/db';

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`FAIL: ${message}`);
  }
  console.log(`  ✓ ${message}`);
}

console.log('--- Starting Payroll Validation Tests ---\n');

// ---------------------------------------------------------------------------
// Test A: October 24, 2026 belongs to October payroll.
// ---------------------------------------------------------------------------
console.log('Test A: October 24, 2026 belongs to October payroll');
const testA_key = payrollKeyForDate('2026-10-24');
assert(testA_key === '2026-10', `Expected '2026-10' but got '${testA_key}'`);
assert(isDateInPayrollCycle('2026-10-24', '2026-10'), '2026-10-24 is within 2026-10 cycle');
assert(!isDateInPayrollCycle('2026-10-24', '2026-11'), '2026-10-24 is NOT in 2026-11 cycle');

// ---------------------------------------------------------------------------
// Test B: October 25, 2026 belongs to October payroll.
// ---------------------------------------------------------------------------
console.log('\nTest B: October 25, 2026 belongs to October payroll');
const testB_key = payrollKeyForDate('2026-10-25');
assert(testB_key === '2026-10', `Expected '2026-11' but got '${testB_key}'`);
assert(isDateInPayrollCycle('2026-10-25', '2026-10'), '2026-10-25 is within 2026-10 cycle');
assert(!isDateInPayrollCycle('2026-10-25', '2026-11'), '2026-10-25 is NOT in 2026-11 cycle');
assert(payrollKeyForDate('2026-10-26') === '2026-11', '2026-10-26 starts November payroll');

// ---------------------------------------------------------------------------
// Test C: November 24, 2026 belongs to November payroll.
// ---------------------------------------------------------------------------
console.log('\nTest C: November 24, 2026 belongs to November payroll');
const testC_key = payrollKeyForDate('2026-11-24');
assert(testC_key === '2026-11', `Expected '2026-11' but got '${testC_key}'`);
assert(isDateInPayrollCycle('2026-11-24', '2026-11'), '2026-11-24 is within 2026-11 cycle');
assert(!isDateInPayrollCycle('2026-11-24', '2026-12'), '2026-11-24 is NOT in 2026-12 cycle');

// ---------------------------------------------------------------------------
// Test D: November 25, 2026 belongs to November payroll.
// ---------------------------------------------------------------------------
console.log('\nTest D: November 25, 2026 belongs to November payroll');
const testD_key = payrollKeyForDate('2026-11-25');
assert(testD_key === '2026-11', `Expected '2026-12' but got '${testD_key}'`);
assert(isDateInPayrollCycle('2026-11-25', '2026-11'), '2026-11-25 is within 2026-11 cycle');
assert(!isDateInPayrollCycle('2026-11-25', '2026-12'), '2026-11-25 is NOT in 2026-12 cycle');
assert(payrollKeyForDate('2026-11-26') === '2026-12', '2026-11-26 starts December payroll');

// ---------------------------------------------------------------------------
// Test E: December 25, 2026 belongs to December payroll.
// ---------------------------------------------------------------------------
console.log('\nTest E: December 25, 2026 belongs to December payroll');
const testE_key = payrollKeyForDate('2026-12-25');
assert(testE_key === '2026-12', `Expected '2027-01' but got '${testE_key}'`);
assert(isDateInPayrollCycle('2026-12-25', '2026-12'), '2026-12-25 is within 2026-12 cycle');
assert(!isDateInPayrollCycle('2026-12-25', '2027-01'), '2026-12-25 is NOT in 2027-01 cycle');
assert(payrollKeyForDate('2026-12-26') === '2027-01', '2026-12-26 starts January payroll');

// ---------------------------------------------------------------------------
// Test F: Payroll navigation correctly moves between December 2026 and January 2027.
// ---------------------------------------------------------------------------
console.log('\nTest F: Payroll navigation between December 2026 and January 2027');
const nextFromDec2026 = shiftPayrollKey('2026-12', 1);
assert(nextFromDec2026 === '2027-01', `Shift 2026-12 + 1 = ${nextFromDec2026} (expected '2027-01')`);
const prevFromJan2027 = shiftPayrollKey('2027-01', -1);
assert(prevFromJan2027 === '2026-12', `Shift 2027-01 - 1 = ${prevFromJan2027} (expected '2026-12')`);

const decRange = payrollCycleRange('2026-12');
assert(decRange.startDateKey === '2026-11-26', `Dec cycle starts: ${decRange.startDateKey}`);
assert(decRange.endDateKey === '2026-12-25', `Dec cycle ends: ${decRange.endDateKey}`);
assert(decRange.paydayDateKey === '2026-12-25', `Dec payday: ${decRange.paydayDateKey}`);

const janRange = payrollCycleRange('2027-01');
assert(janRange.startDateKey === '2026-12-26', `Jan cycle starts: ${janRange.startDateKey}`);
assert(janRange.endDateKey === '2027-01-25', `Jan cycle ends: ${janRange.endDateKey}`);
assert(janRange.paydayDateKey === '2027-01-25', `Jan payday: ${janRange.paydayDateKey}`);

// Also verify Arabic labels for Nov 2026, Dec 2026, Jan 2027
const novLabels = formatPayrollLabels('2026-11');
assert(novLabels.title === 'قبض نوفمبر 2026', `Nov title: ${novLabels.title}`);
assert(novLabels.subtitle === 'من 26 أكتوبر إلى 25 نوفمبر', `Nov subtitle: ${novLabels.subtitle}`);
assert(novLabels.payday === 'موعد القبض: 25 نوفمبر', `Nov payday: ${novLabels.payday}`);

const decLabels = formatPayrollLabels('2026-12');
assert(decLabels.title === 'قبض ديسمبر 2026', `Dec title: ${decLabels.title}`);
assert(decLabels.subtitle === 'من 26 نوفمبر إلى 25 ديسمبر', `Dec subtitle: ${decLabels.subtitle}`);
assert(decLabels.payday === 'موعد القبض: 25 ديسمبر', `Dec payday: ${decLabels.payday}`);

const janLabels = formatPayrollLabels('2027-01');
assert(janLabels.title === 'قبض يناير 2027', `Jan title: ${janLabels.title}`);
assert(janLabels.subtitle === 'من 26 ديسمبر إلى 25 يناير', `Jan subtitle: ${janLabels.subtitle}`);
assert(janLabels.payday === 'موعد القبض: 25 يناير', `Jan payday: ${janLabels.payday}`);

// ---------------------------------------------------------------------------
// Test G: Existing work sessions, rates, leaves, and earnings remain unchanged.
// ---------------------------------------------------------------------------
console.log('\nTest G: Work sessions, rates, leaves, and earnings preservation');

const rates: RateRecord[] = [
  { id: 1, employeeId: 'mariam', effectiveFrom: 0, piastresPerHour: 2000, note: 'Base rate: 20 EGP/hr' }, // 20 EGP/hr
  // Rate increase at 2026-11-01 00:00 Cairo
  { id: 2, employeeId: 'mariam', effectiveFrom: wallTimeToMs('2026-11-01', 0, 0), piastresPerHour: 2500, note: 'New rate: 25 EGP/hr' }, // 25 EGP/hr
];

const settings: Settings = {
  dailyTargetMinutes: 480, // 8 hours
  plannedWorkdays: 26,
  leaveAllowance: 4,
};

// 1. Session crossing midnight
// Start: 2026-10-25 22:00, End: 2026-10-26 06:00 (8 hours)
const startNight = wallTimeToMs('2026-10-25', 22, 0);
const endMorning = wallTimeToMs('2026-10-26', 6, 0);
const midnightSession: WorkSession = {
  id: 101,
  employeeId: 'mariam',
  startedAt: startNight,
  endedAt: endMorning,
};

const midnightSegments = sessionRateSegments(midnightSession, rates, endMorning);
assert(midnightSegments.length === 1, `Midnight session segments count: ${midnightSegments.length}`);
const midnightEarnings = sessionEarningsPiastres(midnightSession, rates, endMorning);
// 8 hours * 2000 piastres = 16000 piastres (160 EGP)
assert(midnightEarnings === 16000, `Midnight session earnings: ${midnightEarnings} (expected 16000 piastres)`);

// 2. Session with rate change inside the session
// Start: 2026-10-31 22:00, End: 2026-11-01 04:00 (6 hours)
// 2 hours at 2000 piastres/hr = 4000 piastres
// 4 hours at 2500 piastres/hr = 10000 piastres
// Total = 14000 piastres
const startBeforeCut = wallTimeToMs('2026-10-31', 22, 0);
const endAfterCut = wallTimeToMs('2026-11-01', 4, 0);
const rateChangeSession: WorkSession = {
  id: 102,
  employeeId: 'mariam',
  startedAt: startBeforeCut,
  endedAt: endAfterCut,
};

const cutSegments = sessionRateSegments(rateChangeSession, rates, endAfterCut);
assert(cutSegments.length === 2, `Cut session has 2 segments: ${cutSegments.length}`);
assert(cutSegments[0].piastresPerHour === 2000, `First segment rate: ${cutSegments[0].piastresPerHour}`);
assert(cutSegments[1].piastresPerHour === 2500, `Second segment rate: ${cutSegments[1].piastresPerHour}`);
const cutEarnings = sessionEarningsPiastres(rateChangeSession, rates, endAfterCut);
assert(cutEarnings === 14000, `Cut session earnings: ${cutEarnings} (expected 14000 piastres)`);

// 3. Test full ledger summarizePayroll
const testSessions: WorkSession[] = [
  // Session in October payroll (started Oct 24)
  {
    id: 1,
    startedAt: wallTimeToMs('2026-10-24', 9, 0),
    endedAt: wallTimeToMs('2026-10-24', 17, 0), // 8 hours * 2000 = 16000 piastres
  },
  // Session in November payroll (started Oct 25)
  midnightSession, // 8 hours * 2000 = 16000
  // Session in November payroll (started Oct 31)
  rateChangeSession, // 6 hours = 14000
  // Session in November payroll (started Nov 24)
  {
    id: 103,
    startedAt: wallTimeToMs('2026-11-24', 9, 0),
    endedAt: wallTimeToMs('2026-11-24', 17, 0), // 8 hours * 2500 = 20000 piastres
  },
  // Session in December payroll (started Nov 25)
  {
    id: 201,
    startedAt: wallTimeToMs('2026-11-25', 9, 0),
    endedAt: wallTimeToMs('2026-11-25', 17, 0), // 8 hours * 2500 = 20000 piastres
  },
];

const testLeaves: LeaveRecord[] = [
  { id: 1, employeeId: 'mariam', date: '2026-10-24' }, // in Oct payroll
  { id: 2, employeeId: 'mariam', date: '2026-10-27' }, // in Nov payroll
  { id: 3, employeeId: 'mariam', date: '2026-11-15' }, // in Nov payroll
  { id: 4, employeeId: 'mariam', date: '2026-11-25' }, // in Dec payroll
];

const ledger: LedgerData = {
  sessions: testSessions,
  rates,
  leaves: testLeaves,
  settings,
};

const fixedNow = wallTimeToMs('2026-11-14', 12, 0);

// Check October payroll
const octSummary = summarizePayroll(ledger, '2026-10', fixedNow);
assert(octSummary.days.length === 2, `Oct payroll session count: ${octSummary.days.length} (expected 2: Oct 24 + Oct 25)`);
assert(octSummary.leaveUsed === 1, `Oct payroll leaves used: ${octSummary.leaveUsed} (expected 1)`);
assert(octSummary.leaveRemaining === 3, `Oct payroll leaves remaining: ${octSummary.leaveRemaining} (expected 3)`);

// Check November payroll
const novSummary = summarizePayroll(ledger, '2026-11', fixedNow);
// November payroll (Oct 26 - Nov 25) contains sessions 102, 103, 201
assert(novSummary.days.length === 3, `Nov payroll session count: ${novSummary.days.length} (expected 3)`);
const novSessionIds = novSummary.days.map((d) => d.session.id).sort();
assert(
  JSON.stringify(novSessionIds) === JSON.stringify([102, 103, 201]),
  `Nov payroll session IDs: ${JSON.stringify(novSessionIds)}`,
);
// Total earnings: 14000 + 20000 + 20000 = 54000 piastres (500 EGP)
assert(novSummary.earningsPiastres === 54000, `Nov earnings: ${novSummary.earningsPiastres} (expected 54000)`);
// Total hours: 8 + 6 + 8 = 22 hours
assert(novSummary.workedMs === 22 * 3600000, `Nov workedMs: ${novSummary.workedMs} (expected 22 hours)`);
// Days worked count: Oct 31, Nov 24, Nov 25 = 3 distinct days
assert(novSummary.workedDayCount === 3, `Nov worked days: ${novSummary.workedDayCount} (expected 3)`);
// Leaves in Nov payroll: Oct 27, Nov 15, Nov 25 = 3 leaves
assert(novSummary.leaveUsed === 3, `Nov leaves used: ${novSummary.leaveUsed} (expected 3)`);
assert(novSummary.leaveRemaining === 1, `Nov leaves remaining: ${novSummary.leaveRemaining} (expected 1)`);

// Check December payroll
const decSummary = summarizePayroll(ledger, '2026-12', fixedNow);
assert(decSummary.days.length === 0, `Dec payroll session count: ${decSummary.days.length} (expected 0)`);
assert(decSummary.leaveUsed === 0, `Dec leaves used: ${decSummary.leaveUsed} (expected 0)`);

console.log('\n--- ALL VALIDATION TESTS PASSED SUCCESSFULLY! ---');

