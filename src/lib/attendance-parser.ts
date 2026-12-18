import type ExcelJS from 'exceljs';
import { AppError } from '@/lib/errors';
import { isRealDateKey } from '@/lib/time';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface ParsedAttendanceRow {
  rowIndex: number;
  employeeName?: string;
  employeeCode?: string;
  date: string; // YYYY-MM-DD
  checkIn?: string; // HH:MM
  checkOut?: string; // HH:MM
  checkOutDate?: string; // YYYY-MM-DD when the sheet states it explicitly
  workedDuration?: string; // raw text
  confidence: 'high' | 'medium' | 'low';
  warnings: string[];
  rawText?: string;
}

export interface ParseResult {
  rows: ParsedAttendanceRow[];
  fileName: string;
  fileType: 'image' | 'pdf' | 'excel' | 'csv';
  parseWarnings: string[];
  employeeName?: string;
  employeeCode?: string;
}

export const ocrAvailable: boolean = false;

// ---------------------------------------------------------------------------
// Normalization helpers
// ---------------------------------------------------------------------------

export function arabicToWestern(input: string): string {
  return input.replace(/[٠-٩]/g, (ch) => String(ch.charCodeAt(0) - 0x0660));
}

export function normalizeArabic(text: string): string {
  return text
    .replace(/[إأآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .trim();
}

/** Excel serial date epoch: 1899-12-30 */
const EXCEL_EPOCH_MS = Date.UTC(1899, 11, 30);

function isExcelSerialDate(value: number): boolean {
  return value >= 1 && value <= 73050;
}

export function serialDateToYMD(serial: number): string {
  // Standard conversion: Excel serial 25569 = 1970-01-01. The 1899-12-30
  // epoch already absorbs Excel's fictitious 1900-02-29 (serial 60), so
  // no extra day may be subtracted. Serial 60 itself maps to 1900-02-28.
  const wholeDays = Math.floor(serial);
  const ms = EXCEL_EPOCH_MS + wholeDays * 86_400_000;
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Extracts date and/or time from any cell representation.
 * Handles standalone dates, standalone times, and combined date-time strings like:
 * "26/10/2026 03:26م", "2026/10/26 15:26:00", Excel Date objects, serial dates.
 */
export function extractDateAndTime(
  raw: unknown,
  options?: { allowSerialDate?: boolean },
): { date: string | null; time: string | null } {
  if (raw === null || raw === undefined) return { date: null, time: null };

  if (raw instanceof Date) {
    // ExcelJS builds Date objects in UTC for naive sheet values; read them
    // back in UTC so the wall-clock date/time the sheet shows is preserved
    // regardless of the device timezone.
    const y = raw.getUTCFullYear();
    const m = String(raw.getUTCMonth() + 1).padStart(2, '0');
    const d = String(raw.getUTCDate()).padStart(2, '0');
    const h = String(raw.getUTCHours()).padStart(2, '0');
    const min = String(raw.getUTCMinutes()).padStart(2, '0');
    return { date: `${y}-${m}-${d}`, time: `${h}:${min}` };
  }

  // Pure numeric check for Excel serial dates or Excel fraction of day
  if (typeof raw === 'number') {
    if (raw >= 0 && raw < 1) {
      // Fraction of a day = time (e.g. 0.5 = 12:00)
      const totalMinutes = Math.round(raw * 24 * 60);
      const h = Math.floor(totalMinutes / 60) % 24;
      const min = totalMinutes % 60;
      return { date: null, time: `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}` };
    }
    if (options?.allowSerialDate && isExcelSerialDate(raw)) {
      return { date: serialDateToYMD(raw), time: null };
    }
  }

  let text = arabicToWestern(String(raw).trim());
  if (!text) return { date: null, time: null };

  // Check pure numeric string as Excel serial date
  const numVal = Number(text);
  if (options?.allowSerialDate && !isNaN(numVal) && isExcelSerialDate(numVal)) {
    return { date: serialDateToYMD(numVal), time: null };
  }

  // Strip directional marks
  text = text.replace(/[\u200F\u200E]/g, '');

  let date: string | null = null;
  // Match YYYY/MM/DD or YYYY-MM-DD
  const ymdMatch = text.match(/(\d{4})[/\-.](\d{1,2})[/\-.](\d{1,2})/);
  if (ymdMatch) {
    const [, y, m, d] = ymdMatch;
    const year = Number(y);
    const month = Number(m);
    const day = Number(d);
    if (year >= 1900 && year <= 2099 && month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      date = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      if (!isRealDateKey(date)) date = null;
    }
  } else {
    // Match DD/MM/YYYY or DD-MM-YYYY
    const dmyMatch = text.match(/(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})/);
    if (dmyMatch) {
      const [, a, b, y] = dmyMatch;
      const day = Number(a);
      const month = Number(b);
      const year = Number(y);
      if (year >= 1900 && year <= 2099 && month >= 1 && month <= 12 && day >= 1 && day <= 31) {
        date = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
        if (!isRealDateKey(date)) date = null;
      }
    } else {
      // Match DD/MM/YY
      const shortYearMatch = text.match(/(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2})/);
      if (shortYearMatch) {
        const [, a, b, yy] = shortYearMatch;
        const day = Number(a);
        const month = Number(b);
        const year = 2000 + Number(yy);
        if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
          date = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
          if (!isRealDateKey(date)) date = null;
        }
      }
    }
  }

  let time: string | null = null;
  // Match time with optional am/pm/ص/م (e.g. "03:26م", "10:30 م", "15:26:00", "09:00 AM")
  const timeMatch = text.match(/(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([صم]|am|pm)?/i);
  if (timeMatch) {
    let hour = Number(timeMatch[1]);
    const minute = Number(timeMatch[2]);
    const marker = timeMatch[4] ? timeMatch[4].toLowerCase() : null;
    const isPM = marker === 'م' || marker === 'pm';
    const isAM = marker === 'ص' || marker === 'am';

    if (isPM && hour < 12) hour += 12;
    if (isAM && hour === 12) hour = 0;

    if (hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59) {
      time = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
    }
  }

  return { date, time };
}

export function normalizeDate(raw: string): string | null {
  return extractDateAndTime(raw, { allowSerialDate: true }).date;
}

export function normalizeTime(raw: string): string | null {
  return extractDateAndTime(raw).time;
}

// ---------------------------------------------------------------------------
// Table Grid Parser (Common for CSV & Excel)
// ---------------------------------------------------------------------------

interface ColumnMapping {
  date?: number;
  checkIn?: number;
  checkOut?: number;
  name?: number;
  code?: number;
  duration?: number;
}

export function parseTableGrid(
  grid: string[][],
  fileName: string,
  fileType: 'excel' | 'csv',
): ParseResult {
  const parseWarnings: string[] = [];
  const rows: ParsedAttendanceRow[] = [];

  // 1. Scan for employee metadata above or around table (Name, Code)
  let detectedName: string | undefined;
  let detectedCode: string | undefined;

  for (let r = 0; r < Math.min(grid.length, 12); r++) {
    const row = grid[r];
    for (let c = 0; c < row.length; c++) {
      const rawVal = row[c].trim();
      const norm = normalizeArabic(rawVal);

      // Label: value in same cell
      if (/^الكود\s*[:：]\s*(.+)/i.test(norm)) {
        detectedCode = rawVal.replace(/.*[:：]\s*/, '').trim();
      } else if (/^الاسم\s*[:：]\s*(.+)/i.test(norm) || /^اسم الموظف\s*[:：]\s*(.+)/i.test(norm)) {
        detectedName = rawVal.replace(/.*[:：]\s*/, '').trim();
      }

      // Label in cell C, value in cell C+1
      if (/^الكود$|^كود$|^كود الموظف$|^رقم الموظف$/i.test(norm) && c + 1 < row.length) {
        const nextVal = row[c + 1].trim();
        if (nextVal && !/^\s*$/.test(nextVal)) detectedCode = nextVal;
      }
      if (/^الاسم$|^اسم الموظف$|^الموظف$/i.test(norm) && c + 1 < row.length) {
        const nextVal = row[c + 1].trim();
        if (nextVal && !/^\s*$/.test(nextVal)) detectedName = nextVal;
      }
    }
  }

  // 2. Detect Header Row
  let bestHeaderRow = -1;
  let bestMapping: ColumnMapping = {};
  let bestScore = -1;

  for (let r = 0; r < Math.min(grid.length, 25); r++) {
    const row = grid[r];
    const mapping: ColumnMapping = {};
    let score = 0;

    for (let c = 0; c < row.length; c++) {
      const rawVal = row[c].trim();
      const norm = normalizeArabic(rawVal);
      if (!norm) continue;

      // Skip title rows that contain report descriptions
      if (/في الفتره من|تقرير|كشف الحضور والانصراف/i.test(norm)) continue;

      if (/^حضور$|^الحضور$|^وقت الحضور$|^دخول$|^الدخول$|^بصمه الحضور$|^check[-\s]?in$/i.test(norm)) {
        mapping.checkIn = c;
        score += 5;
      } else if (/^انصراف$|^الانصراف$|^وقت الانصراف$|^خروج$|^الخروج$|^بصمه الانصراف$|^check[-\s]?out$/i.test(norm)) {
        mapping.checkOut = c;
        score += 5;
      } else if (/^التاريخ$|^تاريخ$|^اليوم$|^date$/i.test(norm)) {
        mapping.date = c;
        score += 4;
      } else if (/ساعات العمل|مده العمل|^المده$|^hours$|^duration$/i.test(norm)) {
        mapping.duration = c;
        score += 3;
      } else if (/^الاسم$|^اسم الموظف$|^الموظف$|^employee$/i.test(norm)) {
        mapping.name = c;
        score += 2;
      } else if (/^الكود$|^كود$|^كود الموظف$|^code$/i.test(norm)) {
        mapping.code = c;
        score += 2;
      }
    }

    if (score > bestScore && score >= 4) {
      bestScore = score;
      bestHeaderRow = r;
      bestMapping = mapping;
    }
  }

  if (bestHeaderRow === -1 || (bestMapping.checkIn === undefined && bestMapping.date === undefined)) {
    parseWarnings.push('لم يتم العثور على عناوين الأعمدة بشكل مؤكد (تأكد من وجود أعمدة الحضور والانصراف)');
    return {
      rows: [],
      fileName,
      fileType,
      parseWarnings,
      employeeName: detectedName,
      employeeCode: detectedCode,
    };
  }

  // 3. Extract Data Rows below the header
  for (let r = bestHeaderRow + 1; r < grid.length; r++) {
    const row = grid[r];
    const lineText = row.join(' ').trim();
    if (!lineText) continue;

    const normLine = normalizeArabic(lineText);

    // Skip summary / total footer rows
    if (/اجمالي ساعات العمل|^اجمالي|^مجموع|^total/i.test(normLine)) {
      continue;
    }

    const warnings: string[] = [];
    let rowDate: string | null = null;
    let rowCheckIn: string | null = null;
    let rowCheckOut: string | null = null;
    let rowCheckOutDate: string | null = null;

    // Check separate date column if mapped
    if (bestMapping.date !== undefined && bestMapping.date < row.length) {
      const dt = extractDateAndTime(row[bestMapping.date], { allowSerialDate: true });
      if (dt.date) {
        rowDate = dt.date;
      } else if (row[bestMapping.date].trim()) {
        warnings.push(`تعذر تحويل التاريخ: "${row[bestMapping.date]}"`);
      }
    }

    // Check check-in column
    if (bestMapping.checkIn !== undefined && bestMapping.checkIn < row.length) {
      const dt = extractDateAndTime(row[bestMapping.checkIn]);
      if (dt.time) rowCheckIn = dt.time;
      if (!rowDate && dt.date) rowDate = dt.date;
    }

    // Check check-out column
    if (bestMapping.checkOut !== undefined && bestMapping.checkOut < row.length) {
      const dt = extractDateAndTime(row[bestMapping.checkOut]);
      if (dt.time) rowCheckOut = dt.time;
      if (dt.date) rowCheckOutDate = dt.date;
      if (!rowDate && dt.date) rowDate = dt.date;
    }

    // Duration column
    let durationText: string | undefined;
    if (bestMapping.duration !== undefined && bestMapping.duration < row.length) {
      const rawDur = row[bestMapping.duration].trim();
      if (rawDur) durationText = rawDur;
    }

    // Row-specific employee name/code if present
    let rowName = detectedName;
    if (bestMapping.name !== undefined && bestMapping.name < row.length) {
      const val = row[bestMapping.name].trim();
      if (val) rowName = val;
    }

    let rowCode = detectedCode;
    if (bestMapping.code !== undefined && bestMapping.code < row.length) {
      const val = row[bestMapping.code].trim();
      if (val) rowCode = val;
    }

    // If no date was found anywhere in this row, skip it (likely an empty/spacer row)
    if (!rowDate && !rowCheckIn && !rowCheckOut) {
      continue;
    }

    if (!rowDate) {
      warnings.push('لم يتم العثور على تاريخ صالح في هذا الصف');
      rowDate = '';
    }

    if (!rowCheckIn) {
      warnings.push('وقت الحضور غير مكتمل');
    }
    if (!rowCheckOut) {
      warnings.push('وقت الانصراف غير مكتمل');
    }

    const confidence =
      rowDate && rowCheckIn && rowCheckOut && warnings.length === 0
        ? 'high'
        : rowDate && (rowCheckIn || rowCheckOut)
          ? 'medium'
          : 'low';

    rows.push({
      rowIndex: r + 1,
      date: rowDate,
      checkIn: rowCheckIn ?? undefined,
      checkOut: rowCheckOut ?? undefined,
      checkOutDate: rowCheckOutDate ?? undefined,
      workedDuration: durationText,
      employeeName: rowName,
      employeeCode: rowCode,
      confidence,
      warnings,
      rawText: row.filter((c) => c.trim()).join(' | '),
    });
  }

  return {
    rows,
    fileName,
    fileType,
    parseWarnings,
    employeeName: detectedName,
    employeeCode: detectedCode,
  };
}

// ---------------------------------------------------------------------------
// CSV parsing
// ---------------------------------------------------------------------------

function parseCsvText(csv: string): string[][] {
  const lines: string[][] = [];
  const rawLines = csv.split(/\r?\n/);
  for (const line of rawLines) {
    if (!line.trim()) continue;
    const cells: string[] = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        inQuotes = !inQuotes;
      } else if ((ch === ',' || ch === ';') && !inQuotes) {
        cells.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    cells.push(cur.trim());
    lines.push(cells);
  }
  return lines;
}

export async function parseCsvFile(file: File): Promise<ParseResult> {
  const text = await file.text();
  const grid = parseCsvText(text);
  return parseTableGrid(grid, file.name, 'csv');
}

// ---------------------------------------------------------------------------
// Excel parsing
// ---------------------------------------------------------------------------

function cellValueToString(cell: ExcelJS.Cell): string {
  const v = cell.value;
  if (v === null || v === undefined) return '';
  if (typeof v === 'object' && 'result' in v) {
    return String((v as { result: unknown }).result ?? '');
  }
  if (typeof v === 'object' && 'richText' in v) {
    return (v as { richText: Array<{ text: string }> }).richText.map((r) => r.text).join('');
  }
  if (v instanceof Date) {
    const y = v.getUTCFullYear();
    const m = String(v.getUTCMonth() + 1).padStart(2, '0');
    const d = String(v.getUTCDate()).padStart(2, '0');
    const h = String(v.getUTCHours()).padStart(2, '0');
    const min = String(v.getUTCMinutes()).padStart(2, '0');
    return `${y}-${m}-${d} ${h}:${min}`;
  }
  return String(v);
}

export async function parseExcelFile(file: File): Promise<ParseResult> {
  const ExcelJS = (await import('exceljs')).default;
  const buffer = await file.arrayBuffer();
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);

  if (workbook.worksheets.length === 0) {
    throw new AppError('الملف لا يحتوي على أي ورقة عمل');
  }

  // Pick the worksheet that actually contains the attendance table,
  // not blindly the first one.
  let best: ParseResult | null = null;
  for (const worksheet of workbook.worksheets) {
    const grid: string[][] = [];
    worksheet.eachRow({ includeEmpty: true }, (row) => {
      const rowValues: string[] = [];
      row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
        while (rowValues.length < colNumber - 1) {
          rowValues.push('');
        }
        rowValues.push(cellValueToString(cell).trim());
      });
      grid.push(rowValues);
    });
    const result = parseTableGrid(grid, file.name, 'excel');
    if (!best || result.rows.length > best.rows.length) {
      best = result;
    }
    if (result.rows.length > 0) break;
  }
  return best as ParseResult;
}

// ---------------------------------------------------------------------------
// Image & PDF parsing (Offline limitation handled gracefully)
// ---------------------------------------------------------------------------

export async function parseImageFile(file: File): Promise<ParseResult> {
  return {
    rows: [],
    fileName: file.name,
    fileType: 'image',
    parseWarnings: [
      'التعرف الضوئي التلقائي غير متاح بدون اتصال بالإنترنت حفاظاً على خصوصيتك. تم فتح شاشة المراجعة لإدخال وتعديل البيانات يدوياً بجانب صورة الكشف المرفوع.',
    ],
  };
}

export async function parsePdfFile(file: File): Promise<ParseResult> {
  return {
    rows: [],
    fileName: file.name,
    fileType: 'pdf',
    parseWarnings: [
      'تحليل ملفات PDF غير متاح بدون إنترنت. يرجى إدخال البيانات يدوياً أو رفع ملف Excel / CSV.',
    ],
  };
}

// ---------------------------------------------------------------------------
// Main Dispatcher
// ---------------------------------------------------------------------------

const EXCEL_EXTENSIONS = ['.xlsx'];
const CSV_EXTENSIONS = ['.csv'];
const IMAGE_EXTENSIONS = ['.png', '.jpg', '.jpeg'];
const PDF_EXTENSIONS = ['.pdf'];

const EXCEL_MIMES = ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'];
const CSV_MIMES = ['text/csv', 'application/csv', 'text/plain'];
const IMAGE_MIMES = ['image/png', 'image/jpeg'];
const PDF_MIMES = ['application/pdf'];

function getExtension(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  return dot >= 0 ? fileName.slice(dot).toLowerCase() : '';
}

export async function parseAttendanceFile(file: File): Promise<ParseResult> {
  const ext = getExtension(file.name);
  const mime = file.type.toLowerCase();

  if (CSV_EXTENSIONS.includes(ext) || CSV_MIMES.includes(mime)) {
    return parseCsvFile(file);
  }
  if (ext === '.xls' || mime === 'application/vnd.ms-excel') {
    throw new AppError('صيغة .xls القديمة مش مدعومة. افتحي الملف واحفظيه بصيغة .xlsx وبعدين ارفعيه تاني.');
  }
  if (EXCEL_EXTENSIONS.includes(ext) || EXCEL_MIMES.includes(mime)) {
    return parseExcelFile(file);
  }
  if (IMAGE_EXTENSIONS.includes(ext) || IMAGE_MIMES.includes(mime)) {
    return parseImageFile(file);
  }
  if (PDF_EXTENSIONS.includes(ext) || PDF_MIMES.includes(mime)) {
    return parsePdfFile(file);
  }

  throw new AppError(
    `نوع الملف غير مدعوم (${ext || mime}). الأنواع المدعومة: Excel (.xlsx)، CSV (.csv)، صور (.png/.jpg)، PDF.`,
  );
}

/** Parse a worked-duration cell like "06:33:00" or "6.5" into minutes. */
export function parseDurationMinutes(raw: string | undefined): number | null {
  if (!raw) return null;
  const text = arabicToWestern(raw.trim());
  const hms = /^(\d{1,3}):(\d{2})(?::(\d{2}))?$/.exec(text);
  if (hms) return Number(hms[1]) * 60 + Number(hms[2]) + Math.round(Number(hms[3] ?? 0) / 60);
  const hours = Number(text);
  if (Number.isFinite(hours) && hours > 0 && hours <= 48) return Math.round(hours * 60);
  return null;
}

