import { useState, useCallback, useRef, type ChangeEvent, type DragEvent } from 'react';
import {
  Upload,
  ChevronDown,
  ChevronUp,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  MinusCircle,
  Plus,
  Trash2,
  History,
  Moon,
  ImageIcon,
} from 'lucide-react';
import { Sheet } from '@/components/Sheet';
import { Button, FormError, inputClass } from '@/components/ui';
import { useToast } from '@/components/Toast';
import { formatDuration } from '@/lib/format';
import { cairoDateKey } from '@/lib/time';
import { getErrorMessage } from '@/lib/errors';
import {
  parseAttendanceFile,
  parseDurationMinutes,
  type ParsedAttendanceRow,
  type ParseResult,
} from '@/lib/attendance-parser';
import { checkSessionOverlap, bulkAddImportedSessions, computeSessionInterval } from '@/lib/import-repository';
import {
  addImportHistoryRecord,
  getActiveEmployee,
  getActiveEmployeeId,
  verifySheetIdentity,
} from '@/lib/employee-features';
import { ImportHistorySheet } from '@/features/import/ImportHistorySheet';
import type { WorkSession } from '@/lib/db';

/* ------------------------------------------------------------------ */
/*  Types                                                              */
/* ------------------------------------------------------------------ */

interface PreviewRow extends ParsedAttendanceRow {
  selected: boolean;
  isDuplicate: boolean;
  duplicateSession?: WorkSession;
  editedDate?: string;
  editedCheckIn?: string;
  editedCheckOut?: string;
}

type Stage = 'upload' | 'preview' | 'saving';

interface AttendanceImportSheetProps {
  onClose: () => void;
}

const ACCEPTED_TYPES = '.xlsx,.csv,.png,.jpg,.jpeg,.pdf';

function effectiveDate(row: PreviewRow): string {
  return row.editedDate ?? row.date;
}

function effectiveCheckIn(row: PreviewRow): string {
  return row.editedCheckIn ?? row.checkIn ?? '';
}

function effectiveCheckOut(row: PreviewRow): string {
  return row.editedCheckOut ?? row.checkOut ?? '';
}

type RowStatus = 'valid' | 'warning' | 'duplicate' | 'excluded';

function getRowStatus(row: PreviewRow): RowStatus {
  if (row.isDuplicate) return 'duplicate';
  if (!row.selected) return 'excluded';
  const cin = effectiveCheckIn(row);
  const cout = effectiveCheckOut(row);
  const date = effectiveDate(row);
  if (!date || !cin || !cout || row.warnings?.length > 0 || row.confidence === 'low') {
    return 'warning';
  }
  return 'valid';
}

/* ------------------------------------------------------------------ */
/*  Status Badge                                                       */
/* ------------------------------------------------------------------ */

function StatusBadge({ status }: { status: RowStatus }) {
  switch (status) {
    case 'valid':
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">
          <CheckCircle2 size={12} /> صالح
        </span>
      );
    case 'warning':
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700">
          <AlertTriangle size={12} /> مراجعة
        </span>
      );
    case 'duplicate':
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-error-50 px-2 py-0.5 text-xs font-medium text-error-700">
          <XCircle size={12} /> مكرر
        </span>
      );
    case 'excluded':
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-canvas-deep px-2 py-0.5 text-xs font-medium text-ink-muted">
          <MinusCircle size={12} /> مستبعد
        </span>
      );
  }
}

/* ------------------------------------------------------------------ */
/*  Component                                                          */
/* ------------------------------------------------------------------ */

export function AttendanceImportSheet({ onClose }: AttendanceImportSheetProps) {
  const toast = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [stage, setStage] = useState<Stage>('upload');
  const [rows, setRows] = useState<PreviewRow[]>([]);
  const [parseWarnings, setParseWarnings] = useState<string[]>([]);
  const [warningsOpen, setWarningsOpen] = useState(false);
  const [fileName, setFileName] = useState('');
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | null>(null);
  const [showImagePreview, setShowImagePreview] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [identityWarning, setIdentityWarning] = useState<string | null>(null);
  const [identityConfirmed, setIdentityConfirmed] = useState(false);
  const [skippedSummary, setSkippedSummary] = useState<string[]>([]);

  const activeEmployeeId = getActiveEmployeeId();

  /* ---- Duplicate detection ---- */
  const checkDuplicates = useCallback(async (previewRows: PreviewRow[]): Promise<PreviewRow[]> => {
    const seenIntervals: Array<{ start: number; end: number }> = [];
    const withIntraFile = previewRows.map((row) => {
      const interval = computeSessionInterval(
        effectiveDate(row),
        effectiveCheckIn(row),
        effectiveCheckOut(row),
        row.checkOutDate,
      );
      if (!interval) return row;
      const dupInFile = seenIntervals.some(
        (seen) => interval.startedAt < seen.end && interval.endedAt > seen.start,
      );
      if (!dupInFile) seenIntervals.push({ start: interval.startedAt, end: interval.endedAt });
      const extraWarnings = [...(row.warnings ?? [])];
      if (interval.startedAt > Date.now()) extraWarnings.push('التاريخ ده في المستقبل');
      if (interval.durationMs > 16 * 60 * 60 * 1000) extraWarnings.push('المدة أكتر من 16 ساعة');
      const sheetMinutes = parseDurationMinutes(row.workedDuration);
      if (sheetMinutes !== null && Math.abs(sheetMinutes - interval.durationMs / 60000) > 30) {
        extraWarnings.push('المدة المحسوبة مختلفة عن مدة العمل في الكشف');
      }
      return {
        ...row,
        warnings: [...new Set(extraWarnings)],
        isDuplicate: dupInFile,
        selected: dupInFile ? false : row.selected,
      };
    });
    const checked = await Promise.all(
      withIntraFile.map(async (row) => {
        const date = effectiveDate(row);
        const cin = effectiveCheckIn(row);
        const cout = effectiveCheckOut(row);
        if (!date || !cin || !cout) {
          return { ...row, isDuplicate: false, duplicateSession: undefined };
        }
        const interval = computeSessionInterval(date, cin, cout, row.checkOutDate);
        if (!interval) {
          return { ...row, isDuplicate: row.isDuplicate, duplicateSession: undefined };
        }
        if (row.isDuplicate) return row;
        const overlap = await checkSessionOverlap(interval.startedAt, interval.endedAt);
        return {
          ...row,
          isDuplicate: !!overlap,
          duplicateSession: overlap,
          // If marked duplicate, auto-uncheck unless already explicitly managed
          selected: overlap ? false : row.selected,
        };
      }),
    );
    return checked;
  }, []);

  /* ---- File handling ---- */
  const processFile = useCallback(
    async (file: File) => {
      setError(null);
      setFileName(file.name);

      if (file.type.startsWith('image/')) {
        const reader = new FileReader();
        reader.onload = (e) => {
          setImagePreviewUrl(e.target?.result as string);
          setShowImagePreview(true);
        };
        reader.readAsDataURL(file);
      } else {
        setImagePreviewUrl(null);
        setShowImagePreview(false);
      }

      try {
        const result: ParseResult = await parseAttendanceFile(file);
        const initialRows: PreviewRow[] = result.rows.map((row) => ({
          ...row,
          selected: true,
          isDuplicate: false,
        }));

        // If file had no rows (e.g. image/PDF without local OCR), provide a blank row to start
        if (initialRows.length === 0) {
          initialRows.push({
            rowIndex: 1,
            date: cairoDateKey(Date.now()),
            checkIn: '09:00',
            checkOut: '17:00',
            confidence: 'medium',
            warnings: ['أدخل مواعيد اليوم من الكشف المرفوع'],
            selected: true,
            isDuplicate: false,
          });
        }

        const identity = verifySheetIdentity(result, getActiveEmployee());
        setIdentityConfirmed(identity.status === 'match');
        setIdentityWarning(identity.status === 'match' ? null : identity.message);
        if (identity.status === 'mismatch') {
          setError(identity.message);
          setStage('upload');
          return;
        }
        const withDuplicates = await checkDuplicates(initialRows);
        setRows(withDuplicates);
        setParseWarnings(result.parseWarnings ?? []);
        setStage('preview');
      } catch (caught) {
        setError(getErrorMessage(caught));
      }
    },
    [checkDuplicates],
  );

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) processFile(file);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files[0];
    if (file) processFile(file);
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(true);
  };

  const handleDragLeave = () => setDragging(false);

  /* ---- Row editing & duplicate re-check ---- */
  const updateRow = (index: number, patch: Partial<PreviewRow>) => {
    setRows((prev) => prev.map((r, i) => (i === index ? { ...r, ...patch } : r)));
  };

  const handleFieldEdit = async (index: number, patch: Partial<PreviewRow>) => {
    const updated = rows.map((r, i) => (i === index ? { ...r, ...patch } : r));
    const rechecked = await checkDuplicates(updated);
    setRows(rechecked);
  };

  const addManualRow = async () => {
    const today = cairoDateKey(Date.now());
    const newRow: PreviewRow = {
      rowIndex: rows.length + 1,
      date: today,
      checkIn: '09:00',
      checkOut: '17:00',
      confidence: 'high',
      warnings: [],
      selected: true,
      isDuplicate: false,
    };
    const updated = [...rows, newRow];
    const rechecked = await checkDuplicates(updated);
    setRows(rechecked);
  };

  const removeRow = (index: number) => {
    setRows((prev) => prev.filter((_, i) => i !== index));
  };

  /* ---- Select all / deselect all ---- */
  const selectableRows = rows.filter((r) => !r.isDuplicate);
  const allSelected = selectableRows.length > 0 && selectableRows.every((r) => r.selected);

  const toggleSelectAll = () => {
    const nextVal = !allSelected;
    setRows((prev) =>
      prev.map((r) => (r.isDuplicate ? r : { ...r, selected: nextVal })),
    );
  };

  /* ---- Selected counts and validity ---- */
  const validSelectedRows = rows.filter((r) => {
    if (!r.selected || r.isDuplicate) return false;
    const date = effectiveDate(r);
    const cin = effectiveCheckIn(r);
    const cout = effectiveCheckOut(r);
    const interval = computeSessionInterval(date, cin, cout, r.checkOutDate);
    return (
      interval !== null &&
      interval.startedAt <= Date.now() &&
      interval.durationMs <= 16 * 60 * 60 * 1000
    );
  });

  const selectedCount = validSelectedRows.length;
  const totalCount = rows.length;
  const duplicateCount = rows.filter((r) => r.isDuplicate).length;
  const warningCount = rows.filter((r) => getRowStatus(r) === 'warning').length;

  /* ---- Confirm & Save ---- */
  const handleConfirm = async () => {
    if (selectedCount === 0) return;
    if (identityWarning && !identityConfirmed) {
      setError('أكدي الأول إن الكشف ده بتاعك قبل الحفظ');
      return;
    }
    setStage('saving');
    setError(null);

    try {
      const sessionsToAdd = validSelectedRows.map((r) => {
        const interval = computeSessionInterval(
          effectiveDate(r),
          effectiveCheckIn(r),
          effectiveCheckOut(r),
          r.checkOutDate,
        )!;
        return {
          startedAt: interval.startedAt,
          endedAt: interval.endedAt,
        };
      });

      const result = await bulkAddImportedSessions(sessionsToAdd);

      // Record in import history
      await addImportHistoryRecord({
        employeeId: activeEmployeeId,
        importedAt: Date.now(),
        fileName: fileName || 'كشف حضور',
        recordsDetected: totalCount,
        recordsAdded: result.added,
        recordsSkipped: result.skipped,
        status: result.added === 0 ? 'failed' : result.skipped > 0 ? 'partial' : 'success',
      });

      setSkippedSummary(result.errors);
      if (result.added > 0 && result.skipped === 0) {
        toast(`تمت إضافة ${result.added} يوم شغل بنجاح إلى سجلك`);
        onClose();
      } else if (result.added > 0) {
        toast(`تمت إضافة ${result.added} يوم، واتخطى ${result.skipped} — راجعي الأسباب تحت`);
        setStage('preview');
      } else {
        setError('لم تتم إضافة أي سجلات، يرجى مراجعة التكرارات أو التعارضات.');
        setStage('preview');
      }
    } catch (caught) {
      setError(getErrorMessage(caught));
      setStage('preview');
    }
  };

  /* ---------------------------------------------------------------- */
  /*  Render                                                           */
  /* ---------------------------------------------------------------- */

  return (
    <Sheet title="استيراد كشف الحضور" onClose={onClose}>
      {/* Top action: Open history */}
      <div className="mb-3 flex items-center justify-between border-b border-line-soft pb-2 text-xs">
        <span className="text-ink-muted">
          الموظف: <strong className="text-ink">{activeEmployeeId === 'mariam' ? 'مريم' : activeEmployeeId}</strong>
        </span>
        <button
          type="button"
          onClick={() => setHistoryOpen(true)}
          className="inline-flex items-center gap-1 font-medium text-primary-700 hover:text-primary-800 transition"
        >
          <History size={14} />
          <span>سجل الاستيراد</span>
        </button>
      </div>

      {/* ---------- Upload Stage ---------- */}
      {stage === 'upload' && (
        <div className="animate-fade-in space-y-4">
          <p className="text-sm leading-relaxed text-ink-muted">
            ارفعي ملف كشف الحضور والانصراف (ملف Excel، صورة، أو مستند PDF) لمراجعة الأيام والمواعيد قبل إضافتها لسجلك.
          </p>

          <div
            onDrop={handleDrop}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onClick={() => fileInputRef.current?.click()}
            className={`flex cursor-pointer flex-col items-center gap-3 rounded-2xl border-2 border-dashed p-8 text-center transition ${
              dragging
                ? 'border-primary-500 bg-primary-50'
                : 'border-line hover:border-primary-300 hover:bg-canvas-deep'
            }`}
          >
            <span className="flex size-14 items-center justify-center rounded-2xl bg-primary-50 text-primary-700">
              <Upload size={28} strokeWidth={1.75} />
            </span>
            <span className="text-sm font-semibold text-ink">اضغطي هنا لاختيار الملف أو اسحبيه</span>
            <span className="text-xs text-ink-muted">الملفات المدعومة: Excel (.xlsx)، CSV (.csv)، صور (.png, .jpg)، PDF</span>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept={ACCEPTED_TYPES}
            onChange={handleFileChange}
            className="hidden"
          />

          <div className="rounded-xl border border-line-soft bg-canvas-deep p-3 text-xs leading-relaxed text-ink-muted">
            <p className="font-semibold text-ink">خصوصية البيانات محلياً 100%:</p>
            <p className="mt-1">
              جميع الملفات يتم فحصها ومعالجتها محلياً داخل جهازك دون رفع أي بيانات إلى خوادم خارجية أو سحابية.
            </p>
          </div>

          <FormError message={error} />
        </div>
      )}

      {/* ---------- Preview Stage ---------- */}
      {(stage === 'preview' || stage === 'saving') && (
        <div className="animate-fade-in space-y-4">
          {/* Optional Image Thumbnail Preview */}
          {imagePreviewUrl && (
            <div className="rounded-2xl border border-line-soft bg-canvas-deep p-3">
              <button
                type="button"
                onClick={() => setShowImagePreview((v) => !v)}
                className="flex w-full items-center justify-between text-xs font-semibold text-ink"
              >
                <span className="flex items-center gap-1.5">
                  <ImageIcon size={14} className="text-primary-700" />
                  معاينة صورة الكشف المرفوع
                </span>
                {showImagePreview ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
              </button>
              {showImagePreview && (
                <div className="mt-2 overflow-hidden rounded-xl border border-line bg-surface max-h-48 overflow-y-auto">
                  <img src={imagePreviewUrl} alt="كشف الحضور" className="w-full object-contain" />
                </div>
              )}
            </div>
          )}

          {/* Controls bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-canvas-deep px-4 py-2.5">
            <label className="flex items-center gap-2 text-sm font-medium text-ink cursor-pointer select-none">
              <input
                type="checkbox"
                checked={allSelected}
                onChange={toggleSelectAll}
                className="size-4 rounded border-line accent-primary-600"
              />
              تحديد الكل
            </label>
            <span className="text-xs font-semibold text-primary-700 tabular-nums">
              تم تحديد {selectedCount} من {totalCount} سجل
            </span>
          </div>

          {/* Warnings summary */}
          {(warningCount > 0 || parseWarnings.length > 0 || duplicateCount > 0) && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3.5 space-y-2">
              <button
                type="button"
                onClick={() => setWarningsOpen((v) => !v)}
                className="flex w-full items-center justify-between text-xs font-semibold text-amber-800"
              >
                <span className="flex items-center gap-1.5">
                  <AlertTriangle size={15} />
                  تنبيهات المراجعة ({warningCount + duplicateCount})
                </span>
                {warningsOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
              </button>
              {warningsOpen && (
                <ul className="space-y-1 text-xs leading-relaxed text-amber-700">
                  {duplicateCount > 0 && (
                    <li>• تم اكتشاف {duplicateCount} جلسة مكررة تتقاطع مع مواعيد مسجلة مسبقاً (تم إلغاء تحديدها تلقائياً).</li>
                  )}
                  {parseWarnings.map((w, i) => (
                    <li key={i}>• {w}</li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {/* Review Table Header & Rows */}
          <div className="space-y-3">
            {/* Table Column Labels */}
            <div className="hidden sm:grid sm:grid-cols-12 gap-2 px-3 text-xs font-semibold text-ink-muted">
              <div className="col-span-1">تحديد</div>
              <div className="col-span-3">التاريخ</div>
              <div className="col-span-2">وقت الوصول</div>
              <div className="col-span-2">وقت المغادرة</div>
              <div className="col-span-2 text-center">المدة</div>
              <div className="col-span-2 text-end">الحالة</div>
            </div>

            {rows.map((row, index) => {
              const status = getRowStatus(row);
              const dateVal = effectiveDate(row);
              const cinVal = effectiveCheckIn(row);
              const coutVal = effectiveCheckOut(row);
              const interval = computeSessionInterval(dateVal, cinVal, coutVal, row.checkOutDate);

              return (
                <div
                  key={row.rowIndex || index}
                  className={`rounded-2xl border p-3.5 transition ${
                    row.isDuplicate
                      ? 'border-error-200 bg-error-50/40'
                      : row.selected
                        ? 'border-line bg-surface shadow-card'
                        : 'border-line-soft bg-canvas-deep opacity-60'
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    {/* Checkbox */}
                    <input
                      type="checkbox"
                      checked={row.selected}
                      disabled={stage === 'saving'}
                      onChange={(e) => updateRow(index, { selected: e.target.checked })}
                      className="mt-1 size-4 shrink-0 rounded border-line accent-primary-600 cursor-pointer"
                      title={row.isDuplicate ? 'سجل مكرر' : 'تحديد للاستيراد'}
                    />

                    <div className="min-w-0 flex-1 space-y-2.5">
                      {/* Row meta */}
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-ink-soft">
                          سجل #{index + 1}
                          {row.employeeName && <span className="ms-1.5 text-ink-muted">({row.employeeName})</span>}
                        </span>
                        <div className="flex items-center gap-2">
                          <StatusBadge status={status} />
                          <button
                            type="button"
                            onClick={() => removeRow(index)}
                            disabled={stage === 'saving'}
                            className="text-ink-muted hover:text-error-600 transition"
                            title="حذف هذا الصف من المعاينة"
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                      </div>

                      {/* Editable Inputs: Date, Check-in, Check-out */}
                      <div className="grid grid-cols-3 gap-2">
                        <label className="block">
                          <span className="mb-1 block text-[11px] font-medium text-ink-soft">التاريخ</span>
                          <input
                            type="date"
                            className={inputClass + ' !min-h-9 !px-2 !py-1 !text-xs font-medium tabular-nums'}
                            value={dateVal}
                            onChange={(e) => handleFieldEdit(index, { editedDate: e.target.value })}
                            disabled={stage === 'saving'}
                          />
                        </label>
                        <label className="block">
                          <span className="mb-1 block text-[11px] font-medium text-ink-soft">الوصول</span>
                          <input
                            type="time"
                            className={inputClass + ' !min-h-9 !px-2 !py-1 !text-xs font-medium tabular-nums'}
                            value={cinVal}
                            onChange={(e) => handleFieldEdit(index, { editedCheckIn: e.target.value })}
                            disabled={stage === 'saving'}
                          />
                        </label>
                        <label className="block">
                          <span className="mb-1 block text-[11px] font-medium text-ink-soft">المغادرة</span>
                          <input
                            type="time"
                            className={inputClass + ' !min-h-9 !px-2 !py-1 !text-xs font-medium tabular-nums'}
                            value={coutVal}
                            onChange={(e) => handleFieldEdit(index, { editedCheckOut: e.target.value })}
                            disabled={stage === 'saving'}
                          />
                        </label>
                      </div>

                      {/* Duration & Midnight indicator */}
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-2">
                          <span className="text-ink-muted">المدة:</span>
                          <span className="font-semibold text-ink tabular-nums">
                            {interval ? formatDuration(interval.durationMs) : 'غير صالحة'}
                          </span>
                          {interval?.crossesMidnight && (
                            <span className="inline-flex items-center gap-1 rounded-md bg-indigo-50 px-1.5 py-0.5 text-[10px] font-medium text-indigo-700">
                              <Moon size={11} /> وردية ليلية
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Warnings or Duplicate conflict explanation */}
                      {row.isDuplicate && (
                        <p className="rounded-lg bg-error-50 p-2 text-xs leading-relaxed text-error-700">
                          ⚠️ يتعارض هذا الموعد مع جلسة عمل مسجلة بالفعل. قم بتعديل التاريخ أو التوقيت لتفادي التكرار.
                        </p>
                      )}
                      {row.warnings && row.warnings.length > 0 && !row.isDuplicate && (
                        <p className="text-xs leading-relaxed text-amber-600">
                          {row.warnings.join(' • ')}
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Add Row Button */}
          <Button
            variant="secondary"
            block
            className="h-11 text-xs"
            onClick={addManualRow}
            disabled={stage === 'saving'}
          >
            <Plus size={16} />
            إضافة يوم عمل يدوياً للكشف
          </Button>

          {identityWarning && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3.5 text-xs leading-relaxed text-amber-800">
              <p>{identityWarning}</p>
              <label className="mt-2 flex items-center gap-2 font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={identityConfirmed}
                  onChange={(e) => setIdentityConfirmed(e.target.checked)}
                  className="size-4 rounded border-line accent-primary-600"
                />
                أيوه، الكشف ده بتاعي
              </label>
            </div>
          )}

          {skippedSummary.length > 0 && (
            <div className="rounded-2xl border border-error-100 bg-error-50 p-3.5 text-xs leading-relaxed text-error-700">
              <p className="font-semibold">سجلات اتخطت:</p>
              <ul className="mt-1 space-y-1">
                {skippedSummary.map((reason, i) => (
                  <li key={i}>• {reason}</li>
                ))}
              </ul>
            </div>
          )}

          <FormError message={error} />

          {/* Critical Confirm Button */}
          <div className="pt-2">
            <Button
              block
              className="h-13 text-base font-semibold"
              disabled={selectedCount === 0 || stage === 'saving'}
              onClick={handleConfirm}
            >
              {stage === 'saving'
                ? 'جارٍ الحفظ...'
                : `تأكيد وإضافة السجلات (${selectedCount})`}
            </Button>
            <p className="mt-2 text-center text-[11px] text-ink-muted">
              لن يتم حفظ أي سجل في قاعدة البيانات إلا بعد الضغط على زر التأكيد.
            </p>
          </div>
        </div>
      )}

      {/* History Modal */}
      {historyOpen && (
        <ImportHistorySheet
          employeeId={activeEmployeeId}
          onClose={() => setHistoryOpen(false)}
        />
      )}
    </Sheet>
  );
}
