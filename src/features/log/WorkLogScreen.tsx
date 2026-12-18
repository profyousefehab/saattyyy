import { useState } from 'react';
import { CalendarPlus, FileSpreadsheet, Pencil } from 'lucide-react';
import { Button, Card } from '@/components/ui';
import { PayrollSwitcher } from '@/components/PayrollSwitcher';
import { useLedger } from '@/hooks/useLedger';
import { useNow } from '@/hooks/useNow';
import { summarizePayroll, payrollLeaves as getPayrollLeaves, type DayEntry } from '@/lib/calculations';
import type { WorkSession } from '@/lib/db';
import { formatDuration, formatEgp } from '@/lib/format';
import { formatClock, formatDayLabel, payrollKeyForTimestamp } from '@/lib/time';
import { EditSessionSheet } from '@/features/log/EditSessionSheet';
import { LeaveSheet } from '@/features/log/LeaveSheet';
import { ManualSessionSheet } from '@/features/log/ManualSessionSheet';
import { AttendanceImportSheet } from '@/features/import/AttendanceImportSheet';
import { useActiveEmployeeFeatures } from '@/lib/employee-features';

interface LogItem {
  key: string;
  dateKey: string;
  startedAt: number;
  day?: DayEntry;
  leaveId?: number;
}

export function WorkLogScreen() {
  const ledger = useLedger();
  const now = useNow();
  const currentPayroll = payrollKeyForTimestamp(now);
  const [payrollKey, setPayrollKey] = useState(currentPayroll);
  const [selected, setSelected] = useState<WorkSession | null>(null);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);

  const { isImportEnabled } = useActiveEmployeeFeatures();

  if (!ledger) return null;

  const summary = summarizePayroll(ledger, payrollKey, now);
  const monthLeaves = getPayrollLeaves(ledger.leaves, payrollKey);

  const items: LogItem[] = [
    ...summary.days.map((day) => ({
      key: `s-${day.session.id}`,
      dateKey: day.dateKey,
      startedAt: day.session.startedAt,
      day,
    })),
    ...monthLeaves.map((leave) => ({
      key: `l-${leave.id}`,
      dateKey: leave.date,
      startedAt: 0,
      leaveId: leave.id,
    })),
  ].sort((a, b) => b.dateKey.localeCompare(a.dateKey) || b.startedAt - a.startedAt);

  return (
    <div className="px-5 pt-[calc(env(safe-area-inset-top)+20px)]">
      <header className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold text-ink">سجل الشغل</h1>
        <Button variant="secondary" className="min-h-11 px-4 text-sm" onClick={() => setLeaveOpen(true)}>
          <CalendarPlus size={18} />
          تسجيل إجازة
        </Button>
      </header>

      <div className="mt-5">
        <PayrollSwitcher payrollKey={payrollKey} currentPayrollKey={currentPayroll} onChange={setPayrollKey} />
      </div>

      <div className="mt-4 flex gap-2">
        <Button variant="secondary" block className="flex-1" onClick={() => setManualOpen(true)}>
          <CalendarPlus size={18} />
          تسجيل يوم شغل فاتك
        </Button>
        {isImportEnabled && (
          <Button variant="secondary" className="px-4 text-sm shrink-0" onClick={() => setImportOpen(true)}>
            <FileSpreadsheet size={18} />
            استيراد كشف
          </Button>
        )}
      </div>

      <Card className="mt-4 grid grid-cols-3 gap-2 px-4 py-4 text-center">
        <div>
          <p className="text-xs text-ink-muted">ساعات الفترة</p>
          <p className="mt-1 text-sm font-semibold text-ink">{formatDuration(summary.workedMs)}</p>
        </div>
        <div>
          <p className="text-xs text-ink-muted">أيام الشغل</p>
          <p className="mt-1 text-sm font-semibold text-ink tabular-nums">{summary.workedDayCount}</p>
        </div>
        <div>
          <p className="text-xs text-ink-muted">الأجر</p>
          <p className="mt-1 text-sm font-semibold text-primary-700 tabular-nums">{formatEgp(summary.earningsPiastres)} جنيه</p>
        </div>
      </Card>

      {items.length === 0 ? (
        <p className="mt-10 text-center text-sm leading-relaxed text-ink-muted">
          مفيش أيام شغل مسجلة في الفترة دي لسه.
        </p>
      ) : (
        <ul className="stagger mt-5 space-y-3">
          {items.map((item) => (
            <li key={item.key}>
              {item.day ? (
                <SessionRow
                  dateKey={item.dateKey}
                  day={item.day}
                  onSelect={() => setSelected(item.day!.session)}
                />
              ) : (
                <div className="flex items-center justify-between rounded-2xl bg-canvas-deep px-4 py-3.5">
                  <span className="text-sm font-medium text-ink">{formatDayLabel(item.dateKey)}</span>
                  <span className="rounded-full bg-surface px-3 py-1 text-xs font-medium text-ink-soft">إجازة</span>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {selected && (
        <EditSessionSheet
          key={selected.id}
          session={selected}
          rates={ledger.rates}
          onClose={() => setSelected(null)}
        />
      )}
      {manualOpen && <ManualSessionSheet onClose={() => setManualOpen(false)} />}
      {leaveOpen && (
        <LeaveSheet
          leaves={ledger.leaves}
          allowance={ledger.settings.leaveAllowance}
          payrollKey={payrollKey}
          onClose={() => setLeaveOpen(false)}
        />
      )}
      {importOpen && <AttendanceImportSheet onClose={() => setImportOpen(false)} />}
    </div>
  );
}

function SessionRow({ dateKey, day, onSelect }: { dateKey: string; day: DayEntry; onSelect: () => void }) {
  const isOpen = day.session.endedAt === null;
  const isImported = day.session.source === 'import';
  const endLabel = isOpen ? 'مفتوح (لسه شغالة)' : formatClock(day.session.endedAt as number);

  return (
    <button
      type="button"
      onClick={onSelect}
      className="flex w-full items-center justify-between gap-3 rounded-2xl bg-surface px-4 py-3.5 text-start shadow-card transition active:scale-[0.99]"
    >
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <p className="text-sm font-medium text-ink">{formatDayLabel(dateKey)}</p>
          {isOpen && (
            <span className="inline-flex items-center gap-1 rounded-full bg-primary-50 px-2 py-0.5 text-[11px] font-medium text-primary-700">
              <span className="size-1.5 rounded-full bg-primary-600 animate-pulse" />
              لسه شغالة
            </span>
          )}
          {isImported && (
            <span className="inline-flex items-center rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-medium text-amber-700">
              مستورد
            </span>
          )}
        </div>
        <p className="mt-1 text-sm text-ink-muted tabular-nums">
          {formatClock(day.session.startedAt)} - {endLabel}
        </p>
      </div>
      <div className="shrink-0 flex items-center gap-2.5">
        <div className="text-end">
          <p className="text-sm font-medium text-primary-700 tabular-nums">
            {isOpen ? 'لسه شغالة' : `${formatEgp(day.earningsPiastres)} جنيه`}
          </p>
          <p className="mt-1 text-xs text-ink-muted">
            {isOpen ? 'لسه مخلصتيش' : formatDuration(day.durationMs)}
          </p>
        </div>
        <Pencil size={15} className="text-ink-muted/50 shrink-0" aria-hidden="true" />
      </div>
    </button>
  );
}
