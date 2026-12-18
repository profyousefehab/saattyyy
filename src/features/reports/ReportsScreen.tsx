import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { ChevronDown, Download, Pencil, UploadCloud, Wallet } from 'lucide-react';
import { Button, Card } from '@/components/ui';
import { PayrollSwitcher } from '@/components/PayrollSwitcher';
import { useToast } from '@/components/Toast';
import { useLedger } from '@/hooks/useLedger';
import { useNow } from '@/hooks/useNow';
import { summarizePayroll } from '@/lib/calculations';
import { exportPayrollReport } from '@/lib/excel';
import { getErrorMessage } from '@/lib/errors';
import { formatDuration, formatEgp } from '@/lib/format';
import { formatPayrollLabels, isDateInPayrollCycle, payrollKeyForTimestamp, cairoDateKey } from '@/lib/time';
import { getActiveEmployeeId, useActiveEmployeeFeatures } from '@/lib/employee-features';
import { actualPayStorageKey, db } from '@/lib/db';
import { ActualPaySheet } from '@/features/reports/ActualPaySheet';
import { AttendanceImportSheet } from '@/features/import/AttendanceImportSheet';

export function ReportsScreen() {
  const ledger = useLedger();
  const now = useNow();
  const toast = useToast();
  const currentPayroll = payrollKeyForTimestamp(now);
  const [payrollKey, setPayrollKey] = useState(currentPayroll);
  const [exporting, setExporting] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [actualPayOpen, setActualPayOpen] = useState(false);
  const [actualPayExpanded, setActualPayExpanded] = useState(() => {
    try {
      return localStorage.getItem('saatty_actual_pay_expanded') === '1';
    } catch {
      return false;
    }
  });
  const [employeeId, setEmployeeId] = useState(() => getActiveEmployeeId());

  useEffect(() => {
    const handleChange = () => setEmployeeId(getActiveEmployeeId());
    window.addEventListener('saatty_employee_changed', handleChange);
    return () => window.removeEventListener('saatty_employee_changed', handleChange);
  }, []);

  const actualPay = useLiveQuery(
    () => db.actualPay.get(actualPayStorageKey(employeeId, payrollKey)),
    [employeeId, payrollKey],
  );
  const { isImportEnabled } = useActiveEmployeeFeatures();

  if (!ledger) return null;

  const summary = summarizePayroll(ledger, payrollKey, now);
  const difference = summary.earningsPiastres - summary.targetPiastres;
  const hasOpenSession = ledger.sessions.some(
    (session) => session.endedAt === null && isDateInPayrollCycle(cairoDateKey(session.startedAt), payrollKey),
  );
  const payrollLabels = formatPayrollLabels(payrollKey);
  const actualDifference =
    actualPay === undefined ? null : actualPay.amountPiastres - summary.earningsPiastres;

  function toggleActualPayExpanded() {
    setActualPayExpanded((expanded) => {
      try {
        localStorage.setItem('saatty_actual_pay_expanded', expanded ? '0' : '1');
      } catch {
        // Ignore localStorage errors in restricted contexts
      }
      return !expanded;
    });
  }

  async function handleExport() {
    setExporting(true);
    try {
      await exportPayrollReport(payrollKey, ledger!);
      toast('اتجهز ملف الإكسل');
    } catch (error) {
      toast(getErrorMessage(error), 'error');
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="stagger px-5 pt-[calc(env(safe-area-inset-top)+20px)]">
      <h1 className="text-2xl font-semibold text-ink">التقارير</h1>

      <div className="mt-5">
        <PayrollSwitcher payrollKey={payrollKey} currentPayrollKey={currentPayroll} onChange={setPayrollKey} />
      </div>

      <Card className="mt-4 p-6">
        <p className="text-sm text-ink-muted">أجر {payrollLabels.title}</p>
        <p className="mt-3 text-4xl font-semibold tracking-tight text-ink tabular-nums">
          {formatEgp(summary.earningsPiastres)}
          <span className="me-2 text-base font-medium text-ink-soft">جنيه</span>
        </p>
        <dl className="mt-6 divide-y divide-line-soft text-sm">
          <Row label="الهدف الشهري" value={`${formatEgp(summary.targetPiastres)} جنيه`} />
          <Row
            label="الفرق عن الهدف"
            value={`${difference >= 0 ? '+' : '-'}${formatEgp(Math.abs(difference))} جنيه`}
          />
          <Row label="ساعات الشغل" value={formatDuration(summary.workedMs)} />
          <Row label="أيام الشغل" value={String(summary.workedDayCount)} />
          <Row
            label="الإجازات المستخدمة"
            value={`${summary.leaveUsed} من ${ledger.settings.leaveAllowance}`}
          />
        </dl>
      </Card>

      <Card className="mt-4 p-6">
        <button
          type="button"
          aria-expanded={actualPayExpanded}
          aria-controls="actual-pay-details"
          onClick={toggleActualPayExpanded}
          className="-m-2 flex w-[calc(100%+1rem)] items-center justify-between gap-3 rounded-2xl p-2 text-start transition hover:bg-canvas-deep active:scale-[0.99]"
        >
          <span className="flex items-center gap-2">
            <Wallet size={18} className="text-primary-700" />
            <span className="text-sm text-ink-muted">القبض الفعلي</span>
            {!actualPayExpanded && (
              <span className="text-sm font-medium text-ink tabular-nums">
                {actualPay ? `${formatEgp(actualPay.amountPiastres)} جنيه` : 'لسه متسجلش'}
              </span>
            )}
          </span>
          <ChevronDown
            size={18}
            className={`shrink-0 text-ink-muted transition-transform duration-300 ${actualPayExpanded ? 'rotate-180' : ''}`}
          />
        </button>
        <div
          id="actual-pay-details"
          className={`grid transition-[grid-template-rows] duration-300 ease-in-out ${
            actualPayExpanded ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'
          }`}
        >
          <div className="overflow-hidden">
            <dl className="mt-4 divide-y divide-line-soft text-sm">
              <Row label="المحسوب" value={`${formatEgp(summary.earningsPiastres)} جنيه`} />
              <Row
                label="الفعلي"
                value={actualPay ? `${formatEgp(actualPay.amountPiastres)} جنيه` : 'لسه متسجلش'}
              />
              <Row
                label="الفرق"
                value={
                  actualDifference === null
                    ? '—'
                    : `${actualDifference >= 0 ? '+' : '-'}${formatEgp(Math.abs(actualDifference))} جنيه`
                }
              />
            </dl>
            <Button
              variant="secondary"
              block
              className="mt-4 h-12"
              tabIndex={actualPayExpanded ? undefined : -1}
              onClick={() => setActualPayOpen(true)}
            >
              <Pencil size={16} />
              {actualPay ? 'تعديل القبض الفعلي' : 'تسجيل القبض الفعلي'}
            </Button>
          </div>
        </div>
      </Card>

      {hasOpenSession && (
        <p className="mt-4 rounded-2xl bg-warning-50 px-4 py-3 text-sm leading-relaxed text-warning-700">
          فيه يوم شغل لسه مفتوح في الفترة دي. هيتضاف للتقرير بعد ما تقفليه.
        </p>
      )}

      <div className="mt-6 flex flex-col gap-3">
        {isImportEnabled && (
          <Button
            variant="secondary"
            block
            className="h-14 text-base border border-primary-200 bg-primary-50 text-primary-800 hover:bg-primary-100"
            onClick={() => setImportOpen(true)}
          >
            <UploadCloud size={20} className="text-primary-700" />
            استيراد كشف حضور (إكسل أو صورة)
          </Button>
        )}

        <Button block className="h-14 text-base" disabled={exporting} onClick={handleExport}>
          <Download size={18} />
          تصدير إلى إكسل
        </Button>
      </div>

      {actualPayOpen && (
        <ActualPaySheet
          payrollKey={payrollKey}
          calculatedPiastres={summary.earningsPiastres}
          actualPay={actualPay}
          onClose={() => setActualPayOpen(false)}
        />
      )}

      {importOpen && (
        <AttendanceImportSheet
          onClose={() => setImportOpen(false)}
        />
      )}
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between py-3">
      <dt className="text-ink-muted">{label}</dt>
      <dd className="font-medium text-ink tabular-nums">{value}</dd>
    </div>
  );
}
