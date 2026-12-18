import { useEffect, useState } from 'react';
import { AlertTriangle, Clock, Play, Settings, ShieldCheck, Sparkles, Square, X } from 'lucide-react';
import { Button, IconButton } from '@/components/ui';
import { useToast } from '@/components/Toast';
import { useLedger } from '@/hooks/useLedger';
import { useNow } from '@/hooks/useNow';
import { cairoDateKey, formatDayLabel, formatPayrollLabels, payrollKeyForTimestamp } from '@/lib/time';
import { getGreetingInfo } from '@/lib/greeting';
import { Emoji } from '@/components/Emoji';
import { Sheet } from '@/components/Sheet';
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
import { exportBackupFile, getLastBackupTimestamp } from '@/lib/backup';
import { checkStorageStatus } from '@/lib/storage';
import {
  backupReminderMessage,
  readBackupDismissal,
  saveBackupDismissal,
  shouldShowBackupReminder,
  type BackupReminder,
} from '@/lib/backup-reminder';

function initialReminder(): BackupReminder {
  return backupReminderMessage({
    lastBackup: getLastBackupTimestamp(),
    storageSupported: false,
    persisted: false,
    now: Date.now(),
  });
}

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
  const [wisdomOpen, setWisdomOpen] = useState(false);
  // Backup reminder always shows on Home unless dismissed with the X;
  // dismissal is remembered and it returns after a few days, or sooner
  // if the risk gets worse (see lib/backup-reminder).
  const [reminder, setReminder] = useState<BackupReminder>(initialReminder);
  const [reminderDismissed, setReminderDismissed] = useState(
    () =>
      !shouldShowBackupReminder({
        level: initialReminder().level,
        dismissal: readBackupDismissal(),
        now: Date.now(),
      }),
  );
  const [backingUp, setBackingUp] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const status = await checkStorageStatus();
      if (cancelled) return;
      const next = backupReminderMessage({
        lastBackup: getLastBackupTimestamp(),
        storageSupported: status.supported,
        persisted: status.persisted,
        now: Date.now(),
      });
      setReminder(next);
      setReminderDismissed(
        !shouldShowBackupReminder({
          level: next.level,
          dismissal: readBackupDismissal(),
          now: Date.now(),
        }),
      );
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  function handleDismissReminder() {
    saveBackupDismissal({ at: Date.now(), level: reminder.level });
    setReminderDismissed(true);
  }

  async function handleBackupNow() {
    setBackingUp(true);
    try {
      await exportBackupFile();
      const status = await checkStorageStatus();
      setReminder(
        backupReminderMessage({
          lastBackup: getLastBackupTimestamp(),
          storageSupported: status.supported,
          persisted: status.persisted,
          now: Date.now(),
        }),
      );
      toast('نزلنا النسخة الاحتياطية تمام');
    } catch (error) {
      toast(getErrorMessage(error), 'error');
    } finally {
      setBackingUp(false);
    }
  }

  const backupReminder = !reminderDismissed ? (
    <div
      className={
        reminder.isRisk
          ? 'relative rounded-2xl border border-warning-100 bg-warning-50 p-4 text-sm leading-relaxed text-warning-700'
          : 'relative rounded-2xl border border-primary-100 bg-primary-50 p-4 text-sm leading-relaxed text-primary-800'
      }
    >
      <button
        type="button"
        aria-label="اقفلي تنبيه النسخة الاحتياطية"
        title="اقفلي التنبيه"
        onClick={handleDismissReminder}
        className="absolute end-2 top-2 inline-flex size-8 items-center justify-center rounded-full transition hover:bg-black/5 active:scale-95"
      >
        <X size={16} strokeWidth={2} />
      </button>
      <p className="flex items-start gap-2 pe-8">
        {reminder.isRisk ? (
          <AlertTriangle size={18} className="mt-0.5 shrink-0" />
        ) : (
          <ShieldCheck size={18} className="mt-0.5 shrink-0" />
        )}
        <span>{reminder.message}</span>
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
  ) : null;


  const todayKey = cairoDateKey(now);
  const greetingInfo = getGreetingInfo(now);
  const payrollKey = payrollKeyForTimestamp(now);

  const greetingRow = (
    <h1 className="mt-1 flex items-center gap-2 text-2xl font-semibold leading-tight text-ink">
      <span>{greetingInfo.greeting}</span>
      <Emoji symbol={greetingInfo.emoji} size={26} className="animate-float-soft" />
      <button
        type="button"
        aria-label="افتحي حكمة اليوم"
        title="حكمة اليوم"
        onClick={() => setWisdomOpen(true)}
        className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-primary-50 text-primary-700 transition hover:bg-primary-100 active:scale-95"
      >
        <Sparkles size={17} strokeWidth={2} />
      </button>
    </h1>
  );

  const wisdomPopup = wisdomOpen ? (
    <Sheet title="حكمة اليوم" onClose={() => setWisdomOpen(false)}>
      <div className="flex flex-col items-center px-2 py-4 text-center">
        <Emoji symbol={greetingInfo.quoteEmoji} size={44} className="animate-float-soft" />
        <p className="mt-4 text-xl font-semibold leading-relaxed text-ink">{greetingInfo.quote}</p>
        <Button block className="mt-6 h-12" onClick={() => setWisdomOpen(false)}>
          تمام، تسلمي
        </Button>
      </div>
    </Sheet>
  ) : null;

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
            {greetingRow}
          </div>
          <IconButton label="الإعدادات" onClick={onOpenSettings} className="-me-2">
            <Settings size={22} strokeWidth={1.75} />
          </IconButton>
        </header>

        {wisdomPopup}
        <div className="mt-6 space-y-4">
          {backupReminder}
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
          {greetingRow}
        </div>
        <IconButton label="الإعدادات" onClick={onOpenSettings} className="-me-2">
          <Settings size={22} strokeWidth={1.75} />
        </IconButton>
      </header>

      <div className="stagger mt-6 space-y-4">
        {backupReminder}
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

      {wisdomPopup}
      <SessionSummarySheet summary={summary} onClose={() => setSummary(null)} />
      {editingActive && active && (
        <EditSessionSheet
          session={active}
          rates={ledger.rates}
          onClose={() => setEditingActive(false)}
        />
      )}
    </div>
  );
}
