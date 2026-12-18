import { useEffect, useState } from 'react';
import { History, FileSpreadsheet, CheckCircle2, AlertTriangle, XCircle } from 'lucide-react';
import { Sheet } from '@/components/Sheet';
import { Card } from '@/components/ui';
import { getImportHistory } from '@/lib/employee-features';
import type { ImportHistoryRecord } from '@/lib/db';
import { formatDayLabel, formatClock, cairoDateKey } from '@/lib/time';

interface ImportHistorySheetProps {
  employeeId: string;
  onClose: () => void;
}

export function ImportHistorySheet({ employeeId, onClose }: ImportHistorySheetProps) {
  const [history, setHistory] = useState<ImportHistoryRecord[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let mounted = true;
    getImportHistory(employeeId).then((records) => {
      if (mounted) {
        setHistory(records);
        setLoading(false);
      }
    });
    return () => {
      mounted = false;
    };
  }, [employeeId]);

  return (
    <Sheet title="سجل استيراد كشوف الحضور" onClose={onClose}>
      <div className="space-y-4 animate-fade-in">
        <p className="text-sm leading-relaxed text-ink-muted">
          هنا بتلاقي كل عمليات الاستيراد السابقة للملفات وعدد السجلات اللي اتضافت أو تم تخطيها.
        </p>

        {loading ? (
          <div className="space-y-3">
            <div className="h-20 rounded-2xl bg-canvas-deep animate-pulse" />
            <div className="h-20 rounded-2xl bg-canvas-deep animate-pulse" />
          </div>
        ) : history.length === 0 ? (
          <Card className="p-8 text-center">
            <div className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-canvas-deep text-ink-muted">
              <History size={24} strokeWidth={1.75} />
            </div>
            <p className="mt-3 text-sm font-medium text-ink">مفيش عمليات استيراد سابقة</p>
            <p className="mt-1 text-xs text-ink-muted">
              أي كشف حضور تستورديه هيتسجل هنا عشان تتابعي اللي اتضاف.
            </p>
          </Card>
        ) : (
          <ul className="space-y-3">
            {history.map((item) => (
              <li key={item.id}>
                <Card className="p-4 transition">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary-50 text-primary-700">
                        <FileSpreadsheet size={18} strokeWidth={1.75} />
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-ink truncate" title={item.fileName}>
                          {item.fileName || 'ملف بدون اسم'}
                        </p>
                        <p className="mt-0.5 text-xs text-ink-muted tabular-nums">
                          {formatDayLabel(cairoDateKey(item.importedAt))} — {formatClock(item.importedAt)}
                        </p>
                      </div>
                    </div>
                    <StatusBadge status={item.status} />
                  </div>

                  <div className="mt-3 grid grid-cols-3 gap-2 border-t border-line-soft pt-3 text-center text-xs">
                    <div>
                      <span className="text-ink-muted">تم اكتشافه</span>
                      <p className="mt-0.5 font-semibold text-ink tabular-nums">{item.recordsDetected}</p>
                    </div>
                    <div>
                      <span className="text-ink-muted">تمت إضافته</span>
                      <p className="mt-0.5 font-semibold text-emerald-700 tabular-nums">
                        {item.recordsAdded}
                      </p>
                    </div>
                    <div>
                      <span className="text-ink-muted">تم تخطيه</span>
                      <p className="mt-0.5 font-semibold text-ink-soft tabular-nums">
                        {item.recordsSkipped}
                      </p>
                    </div>
                  </div>
                </Card>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Sheet>
  );
}

function StatusBadge({ status }: { status: ImportHistoryRecord['status'] }) {
  switch (status) {
    case 'success':
      return (
        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700">
          <CheckCircle2 size={13} />
          ناجح
        </span>
      );
    case 'partial':
      return (
        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-700">
          <AlertTriangle size={13} />
          جزئي
        </span>
      );
    case 'failed':
      return (
        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-error-50 px-2.5 py-1 text-xs font-medium text-error-700">
          <XCircle size={13} />
          فشل
        </span>
      );
  }
}
