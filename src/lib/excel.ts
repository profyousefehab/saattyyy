import type ExcelJS from 'exceljs';
import { sessionRateSegments, summarizePayroll, payrollLeaves, type LedgerData, type RateSegment } from '@/lib/calculations';
import { formatClock, formatDayLabel, formatPayrollLabels, payrollCycleRange } from '@/lib/time';

const MS_PER_HOUR = 3_600_000;
const HEADER_FILL: ExcelJS.Fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEEF5F0' } };
const ACCENT_FONT: Partial<ExcelJS.Font> = { bold: true, color: { argb: 'FF245A40' } };
const MONEY_FORMAT = '#,##0.00';
const HOURS_FORMAT = '0.00';
const COLUMN_COUNT = 5;

export async function exportPayrollReport(payrollKey: string, ledger: LedgerData): Promise<void> {
  const ExcelJS = (await import('exceljs')).default;
  const now = Date.now();
  const summary = summarizePayroll(ledger, payrollKey, now);
  const range = payrollCycleRange(payrollKey);
  const labels = formatPayrollLabels(payrollKey);
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'ساعاتي';
  workbook.created = new Date();

  const sheet = workbook.addWorksheet('تقرير الفترة', { views: [{ rightToLeft: true }] });
  sheet.columns = [{ width: 24 }, { width: 18 }, { width: 18 }, { width: 16 }, { width: 18 }];

  // Title: payroll cycle name
  sheet.mergeCells(1, 1, 1, COLUMN_COUNT);
  const title = sheet.getCell(1, 1);
  title.value = `ساعاتي - تقرير ${labels.title}`;
  title.font = { bold: true, size: 16, color: { argb: 'FF1F2A24' } };
  title.alignment = { horizontal: 'center', vertical: 'middle' };
  sheet.getRow(1).height = 32;

  // Payroll period info
  sheet.mergeCells(2, 1, 2, COLUMN_COUNT);
  const periodInfo = sheet.getCell(2, 1);
  periodInfo.value = `${labels.subtitle} | ${labels.payday}`;
  periodInfo.font = { size: 11, color: { argb: 'FF66716A' } };
  periodInfo.alignment = { horizontal: 'center', vertical: 'middle' };
  sheet.getRow(2).height = 24;

  let row = 4;
  row = addSectionTitle(sheet, row, 'ملخص الفترة');
  const difference = summary.earningsPiastres - summary.targetPiastres;
  const absenceDays = Math.max(0, ledger.settings.plannedWorkdays - summary.workedDayCount - summary.leaveUsed);
  const totalWorkedMinutes = Math.round(summary.workedMs / 60_000);
  const summaryRows: [string, ExcelJS.CellValue, string?][] = [
    ['فترة القبض', labels.title],
    ['تاريخ البداية', formatDayLabel(range.startDateKey)],
    ['تاريخ النهاية', formatDayLabel(range.endDateKey)],
    ['موعد القبض', formatDayLabel(range.paydayDateKey)],
    ['إجمالي دقائق الشغل (دقيقة)', totalWorkedMinutes],
    ['إجمالي ساعات الشغل (ساعة)', summary.workedMs / MS_PER_HOUR, HOURS_FORMAT],
    ['إجمالي الأجر الفعلي (جنيه)', summary.earningsPiastres / 100, MONEY_FORMAT],
    ['الهدف الشهري (جنيه)', summary.targetPiastres / 100, MONEY_FORMAT],
    ['الفرق عن الهدف (جنيه)', difference / 100, MONEY_FORMAT],
    ['أيام الشغل الفعلية', summary.workedDayCount],
    ['أيام الإجازات المستخدمة', summary.leaveUsed],
    ['أيام الإجازات المتبقية', summary.leaveRemaining],
    ['أيام الغياب', absenceDays],
  ];
  for (const [label, value, format] of summaryRows) {
    sheet.getCell(row, 1).value = label;
    sheet.getCell(row, 1).font = { color: { argb: 'FF66716A' } };
    const valueCell = sheet.getCell(row, 2);
    valueCell.value = value;
    if (format) valueCell.numFmt = format;
    valueCell.font = { bold: true };
    row++;
  }
  row++;

  row = addSectionTitle(sheet, row, 'تفاصيل أيام الشغل');
  row = addHeaderRow(sheet, row, ['التاريخ', 'وقت الوصول', 'وقت المغادرة', 'المدة (ساعة)', 'الأجر (جنيه)']);
  const chronologicalDays = [...summary.days].reverse();
  const firstDataRow = row;
  for (const day of chronologicalDays) {
    const isOpen = day.session.endedAt === null;
    sheet.getRow(row).values = [
      formatDayLabel(day.dateKey),
      formatClock(day.session.startedAt),
      isOpen ? 'لسه مفتوح (غير نهائي)' : formatClock(day.session.endedAt as number),
      isOpen ? 0 : day.durationMs / MS_PER_HOUR,
      isOpen ? 0 : day.earningsPiastres / 100,
    ];
    sheet.getCell(row, 4).numFmt = HOURS_FORMAT;
    sheet.getCell(row, 5).numFmt = MONEY_FORMAT;
    row++;
  }
  if (chronologicalDays.length === 0) {
    sheet.getCell(row, 1).value = 'مفيش أيام شغل متسجلة في الفترة دي.';
    row++;
  } else {
    row = addTotalRow(sheet, row, {
      label: 'الإجمالي (للأيام المنتهية)',
      hours: summary.workedMs / MS_PER_HOUR,
      earnings: summary.earningsPiastres / 100,
      firstDataRow,
      lastDataRow: row - 1,
    });
  }
  row++;

  row = addSectionTitle(sheet, row, 'الأجر حسب سعر الساعة');
  row = addHeaderRow(sheet, row, ['سعر الساعة (جنيه)', '', '', 'الساعات', 'الأجر (جنيه)']);
  const completedDays = summary.days.filter((day) => day.session.endedAt !== null);
  const rateBreakdown = buildRateBreakdown(
    completedDays.flatMap((day) => sessionRateSegments(day.session, ledger.rates, now)),
  );
  const rateStartRow = row;
  for (const entry of rateBreakdown) {
    sheet.getCell(row, 1).value = entry.piastresPerHour / 100;
    sheet.getCell(row, 1).numFmt = MONEY_FORMAT;
    sheet.getCell(row, 4).value = entry.durationMs / MS_PER_HOUR;
    sheet.getCell(row, 4).numFmt = HOURS_FORMAT;
    sheet.getCell(row, 5).value = entry.earningsPiastres / 100;
    sheet.getCell(row, 5).numFmt = MONEY_FORMAT;
    row++;
  }
  if (rateBreakdown.length > 0) {
    row = addTotalRow(sheet, row, {
      label: 'الإجمالي',
      hours: summary.workedMs / MS_PER_HOUR,
      earnings: summary.earningsPiastres / 100,
      firstDataRow: rateStartRow,
      lastDataRow: row - 1,
    });
  }
  row++;

  row = addSectionTitle(sheet, row, 'الإجازات');
  const leaveDates = payrollLeaves(ledger.leaves, payrollKey)
    .map((leave) => leave.date)
    .sort();
  if (leaveDates.length === 0) {
    sheet.getCell(row, 1).value = 'مفيش إجازات متسجلة في الفترة دي.';
  }
  for (const date of leaveDates) {
    sheet.getCell(row, 1).value = formatDayLabel(date);
    row++;
  }

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const filename = `saaty-payroll-${payrollKey}.xlsx`;

  // On mobile (iOS / Android), prefer Web Share API if supported
  if (typeof navigator !== 'undefined' && typeof navigator.canShare === 'function') {
    try {
      const file = new File([blob], filename, {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: `تقرير ساعاتي - ${labels.title}`,
        });
        return;
      }
    } catch (e: unknown) {
      if ((e as { name?: string })?.name === 'AbortError') {
        // User cancelled share dialog - do not treat as error
        return;
      }
      // Fallback to direct download
    }
  }

  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

interface RateBreakdownEntry {
  piastresPerHour: number;
  durationMs: number;
  earningsPiastres: number;
}

function buildRateBreakdown(segments: RateSegment[]): RateBreakdownEntry[] {
  const byRate = new Map<number, RateBreakdownEntry>();
  for (const segment of segments) {
    const entry = byRate.get(segment.piastresPerHour) ?? {
      piastresPerHour: segment.piastresPerHour,
      durationMs: 0,
      earningsPiastres: 0,
    };
    entry.durationMs += segment.endedAt - segment.startedAt;
    entry.earningsPiastres += segment.earningsPiastres;
    byRate.set(segment.piastresPerHour, entry);
  }
  return [...byRate.values()];
}

function addSectionTitle(sheet: ExcelJS.Worksheet, row: number, text: string): number {
  const cell = sheet.getCell(row, 1);
  cell.value = text;
  cell.font = { ...ACCENT_FONT, size: 13 };
  return row + 1;
}

function addHeaderRow(sheet: ExcelJS.Worksheet, row: number, labels: string[]): number {
  labels.forEach((label, index) => {
    const cell = sheet.getCell(row, index + 1);
    cell.value = label || undefined;
    cell.fill = HEADER_FILL;
    cell.font = ACCENT_FONT;
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
  });
  return row + 1;
}

interface TotalRowOptions {
  label: string;
  hours: number;
  earnings: number;
  firstDataRow: number;
  lastDataRow: number;
}

function addTotalRow(sheet: ExcelJS.Worksheet, row: number, options: TotalRowOptions): number {
  sheet.getCell(row, 1).value = options.label;
  sheet.getCell(row, 1).font = { bold: true };
  const hoursCell = sheet.getCell(row, 4);
  const earningsCell = sheet.getCell(row, 5);
  if (options.lastDataRow >= options.firstDataRow) {
    hoursCell.value = { formula: `SUM(D${options.firstDataRow}:D${options.lastDataRow})`, result: options.hours };
    earningsCell.value = { formula: `SUM(E${options.firstDataRow}:E${options.lastDataRow})`, result: options.earnings };
  }
  hoursCell.numFmt = HOURS_FORMAT;
  earningsCell.numFmt = MONEY_FORMAT;
  hoursCell.font = { bold: true };
  earningsCell.font = { bold: true, color: { argb: 'FF245A40' } };
  for (let column = 1; column <= COLUMN_COUNT; column++) {
    sheet.getCell(row, column).border = { top: { style: 'thin', color: { argb: 'FFE2DED3' } } };
  }
  return row + 1;
}

export const exportMonthReport = exportPayrollReport;
