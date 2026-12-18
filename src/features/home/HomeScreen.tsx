import { useEffect, useState } from 'react';
import { AlertTriangle, Clock, Play, Settings, Square } from 'lucide-react';
import { Button, IconButton } from '@/components/ui';
import { useToast } from '@/components/Toast';
import { useLedger } from '@/hooks/useLedger';
import { useNow } from '@/hooks/useNow';
import { cairoDateKey, formatDayLabel, formatPayrollLabels, getGreeting, payrollKeyForTimestamp } from '@/lib/time';
import { endSession, startSession } from '@/lib/repository';
import {
  findActiveSession,
  findStaleSession,
  sessionEarningsPiastres,
  summarizeDay,
  summarizePayroll,
} from '@/lib/calculations';
import { getErrorMessage } from '@/lib/errors';
import { MonthEarningsCard } from '@/features/home/MonthEarningsCard';
import { ActiveSessionCard } from '@/features/home/ActiveSessionCard';
import { StaleSessionCard } from '@/features/home/StaleSessionCard';
import { TodayStats, LeaveBalance } from '@/features/home/TodayStats';
import { SessionSummarySheet, type SessionSummary } from '@/features/home/SessionSummarySheet';
import { EditSessionSheet } from '@/features/log/EditSessionSheet';
import { AttendanceImportCard } from '@/features/home/AttendanceImportCard';
import { AttendanceImportSheet } from '@/features/import/AttendanceImportSheet';
import { exportBackupFile, getLastBackupTimestamp } from '@/lib/backup';
import { checkStorageStatus } from '@/lib/storage';
import {
  useActiveEmployeeFeatures,
  dismissImportCard,
  getMissingAttendanceDays,
} from '@/lib/employee-features';

interface HomeScreenProps {
  onOpenSettings: () => void;
}

export function HomeScreen({ onOpenSettings }: HomeScreenProps) {
  const ledger = useLedger();
  const now = useNow();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [summary, setSummary] = useState<SessionSummary | null>(null);
  const [editingActive, setEditingActive] = useState(false);
  const [importOpen, setImportOpen] = useState(false);

  const { employee, isImportEnabled, isDismissed } = useActiveEmployeeFeatures();
  const [dataRisk, setDataRisk] = useState<string | null>(null);
  const [backingUp, setBackingUp] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const status = await checkStorageStatus();
      const lastBackup = getLastBackupTimestamp();
      const backupOld =
        lastBackup === null || Date.now() - lastBackup > 14 * 24 * 60 * 60 * 1000;
      if (cancelled) return;
      if (status.supported && !status.persisted && backupOld) {
        setDataRisk('بياناتك على الجهاز ده بس والتخزين مش محمي، ومفيش نسخة احتياطية حديثة. خدي نسخة دلوقتي عشان متضيعش.');
      } else if (backupOld) {
        setDataRisk(
          lastBackup === null
            ? 'لسه معملتيش نسخة احتياطية خالص وبياناتك على الجهاز ده بس.'
            : 'فات أكتر من أسبوعين على آخر نسخة احتياطية.',
        );
      } else if (status.supported && !status.persisted) {
        setDataRisk('المتصفح رفض التخزين الدائم، فالنسخة الاحتياطية مهمة عشان بياناتك متضيعش.');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleBackupNow() {
    setBackingUp(true);
    try {
      await exportBackupFile();
      setDataRisk(null);
      toast('نزلنا النسخة الاحتياطية تمام');
    } catch (error) {
      toast(getErrorMessage(error), 'error');
    } finally {
      setBackingUp(false);
    }
  }

  const todayKey = cairoDateKey(now);
  const payrollKey = payrollKeyForTimestamp(now);

  if (!ledger) {
    return (
      <div className="px-5 pt-[calc(env(safe-area-inset-top)+20px)] animate-fade-in">
        <header className="flex items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="flex size-8 items-center justify-center rounded-xl bg-primary-600 text-white">
                <Clock size={18} strokeWidth={2} />
              </span>
              <span className="text-sm font-semibold text-primary-700">ساعاتي</span>
            </div>
            <p className="mt-5 text-sm text-ink-muted">{formatDayLabel(todayKey)}</p>
            <h1 className="mt-1 text-2xl font-semibold leading-tight text-ink">{getGreeting(now)}</h1>
          </div>
          <IconButton label="الإعدادات" onClick={onOpenSettings} className="-me-2">
            <Settings size={22} strokeWidth={1.75} />
          </IconButton>
        </header>

        <div className="mt-6 space-y-4">
          <div className="h-44 rounded-[20px] bg-canvas-deep animate-pulse" />
          <div className="h-32 rounded-[20px] bg-canvas-deep animate-pulse" />
          <div className="h-14 rounded-2xl bg-canvas-deep animate-pulse" />
        </div>
      </div>
    );
  }

  const active = findActiveSession(ledger.sessions);
  const stale = findStaleSession(ledger.sessions, todayKey);
  const today = summarizeDay(ledger, todayKey, now);
  const month = summarizePayroll(ledger, payrollKey, now);
  const monthPercent = month.targetPiastres > 0 ? (month.earningsPiastres / month.targetPiastres) * 100 : 0;
  const payrollLabels = formatPayrollLabels(payrollKey);

  // Check if there are potentially missing attendance records in this cycle
  const missingDays = getMissingAttendanceDays(ledger, payrollKey, now);
  const showImportCard = isImportEnabled && !isDismissed && missingDays.length > 0;

  async function handleStart() {
    setBusy(true);
    try {
      await startSession(Date.now());
      toast('بدأنا يومك، شدي حيلك');
    } catch (error) {
      toast(getErrorMessage(error), 'error');
    } finally {
      setBusy(false);
    }
  }

  async function handleEnd() {
    if (!active || !ledger) return;
    setBusy(true);
    try {
      const endedAt = Date.now();
      await endSession(active.id as number, endedAt);
      setSummary({
        startedAt: active.startedAt,
        endedAt,
        durationMs: endedAt - active.startedAt,
        earningsPiastres: sessionEarningsPiastres({ startedAt: active.startedAt, endedAt }, ledger.rates, endedAt),
      });
    } catch (error) {
      toast(getErrorMessage(error), 'error');
    } finally {
      setBusy(false);
    }
  }

  async function handleDismissCard() {
    try {
      await dismissImportCard(employee.id);
      toast('تم إخفاء البطاقة');
    } catch (error) {
      toast(getErrorMessage(error), 'error');
    }
  }

  return (
    <div className="px-5 pt-[calc(env(safe-area-inset-top)+20px)]">
      <header className="flex items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="flex size-8 items-center justify-center rounded-xl bg-primary-600 text-white">
              <Clock size={18} strokeWidth={2} />
            </span>
            <span className="text-sm font-semibold text-primary-700">ساعاتي</span>
          </div>
          <p className="mt-5 text-sm text-ink-muted">{formatDayLabel(todayKey)}</p>
          <h1 className="mt-1 text-2xl font-semibold leading-tight text-ink">{getGreeting(now)}</h1>
        </div>
        <IconButton label="الإعدادات" onClick={onOpenSettings} className="-me-2">
          <Settings size={22} strokeWidth={1.75} />
        </IconButton>
      </header>

      <div className="mt-6 space-y-4">
        {dataRisk && (
          <div className="rounded-2xl border border-warning-100 bg-warning-50 p-4 text-sm leading-relaxed text-warning-700">
            <p className="flex items-start gap-2">
              <AlertTriangle size={18} className="mt-0.5 shrink-0" />
              <span>{dataRisk}</span>
            </p>
            <Button
              variant="secondary"
              block
              className="mt-3 h-11 text-sm"
              disabled={backingUp}
              onClick={handleBackupNow}
            >
              {backingUp ? 'جاري التصدير...' : 'خدي نسخة احتياطية دلوقتي'}
            </Button>
          </div>
        )}
        {/* Pending Attendance Import Card (shown only for eligible employee with missing records) */}
        {showImportCard && (
          <AttendanceImportCard
            employeeName={employee.name}
            onImport={() => setImportOpen(true)}
            onDismiss={handleDismissCard}
          />
        )}

        <MonthEarningsCard
          monthLabel={payrollLabels.title}
          periodSubtitle={payrollLabels.subtitle}
          payday={payrollLabels.payday}
          earningsPiastres={month.earningsPiastres}
          targetPiastres={month.targetPiastres}
          percent={monthPercent}
        />

        {stale ? (
          <StaleSessionCard session={stale} />
        ) : (
          <>
            <ActiveSessionCard
              active={active}
              rates={ledger.rates}
              now={now}
              onEdit={() => setEditingActive(true)}
            />
            <Button block className="h-14 text-base" disabled={busy} onClick={active ? handleEnd : handleStart}>
              {active ? <Square size={18} strokeWidth={2} /> : <Play size={18} strokeWidth={2} />}
              {active ? 'إنهاء اليوم' : 'بدء اليوم'}
            </Button>
          </>
        )}

        <TodayStats today={today} />
        <LeaveBalance remaining={month.leaveRemaining} allowance={ledger.settings.leaveAllowance} />
      </div>

      <SessionSummarySheet summary={summary} onClose={() => setSummary(null)} />
      {editingActive && active && (
        <EditSessionSheet
          session={active}
          rates={ledger.rates}
          onClose={() => setEditingActive(false)}
        />
      )}
      {importOpen && (
        <AttendanceImportSheet onClose={() => setImportOpen(false)} />
      )}
    </div>
  );
}
