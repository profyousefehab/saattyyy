import type ExcelJS from 'exceljs';
import { AppError } from '@/lib/errors';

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
  workedDuration?: string; // raw text
  confidence: 'high' | 'medium' | 'low';
  warnings: string[];
  rawText?: string;
}

export interface ParseResult {
  rows: ParsedAttendanceRow[];
  fileName: string;
  fileType: 'image' | 'pdf' | 'excel';
  parseWarnings: string[];
  employeeName?: string;
  employeeCode?: string;
}

// ---------------------------------------------------------------------------
// OCR availability flag
// ---------------------------------------------------------------------------

export const ocrAvailable: boolean = false;

// ---------------------------------------------------------------------------
// Arabic ↔ Western numeral conversion
// ---------------------------------------------------------------------------

const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';

function arabicToWestern(input: string): string {
  return input.replace(/[٠-٩]/g, (ch) => String(ch.charCodeAt(0) - 0x0660));
}

// ---------------------------------------------------------------------------
// Date normalisation  →  YYYY-MM-DD  or  null
// ---------------------------------------------------------------------------

/** Excel serial date epoch: 1899-12-30 */
const EXCEL_EPOCH_MS = Date.UTC(1899, 11, 30);

function isExcelSerialDate(value: number): boolean {
  // Reasonable range: 1900-01-01 (1) → 2099-12-31 (~73050)
  return value >= 1 && value <= 73050;
}

function serialDateToYMD(serial: number): string {
  // Excel incorrectly treats 1900 as a leap year (serial 60 = Feb 29 1900).
  // Adjust for dates after that phantom day.
  const adjusted = serial > 60 ? serial - 1 : serial;
  const ms = EXCEL_EPOCH_MS + adjusted * 86_400_000;
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function normalizeDate(raw: string): string | null {
  if (!raw) return null;

  let text = arabicToWestern(raw.toString().trim());

  // If it looks like a pure number → Excel serial date
  const numericValue = Number(text);
  if (!isNaN(numericValue) && isExcelSerialDate(numericValue)) {
    return serialDateToYMD(numericValue);
  }

  // Strip Arabic date separators that might appear
  text = text.replace(/[\u200F\u200E]/g, '');

  // Try YYYY-MM-DD (ISO)
  const isoMatch = text.match(/^(\d{4})[/\-.](\d{1,2})[/\-.](\d{1,2})$/);
  if (isoMatch) {
    const [, y, m, d] = isoMatch;
    return formatYMD(Number(y), Number(m), Number(d));
  }

  // Try DD/MM/YYYY  (most common in Arabic-locale reports)
  const ddmmyyyy = text.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})$/);
  if (ddmmyyyy) {
    const [, a, b, y] = ddmmyyyy;
    const day = Number(a);
    const month = Number(b);
    // Heuristic: if first number > 12 it must be the day
    if (day > 12) return formatYMD(Number(y), month, day);
    // If second number > 12 it must be the day → MM/DD/YYYY
    if (month > 12) return formatYMD(Number(y), day, month);
    // Ambiguous — default to DD/MM/YYYY (Arabic convention)
    return formatYMD(Number(y), month, day);
  }

  // Try DD/MM/YY
  const ddmmyy = text.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2})$/);
  if (ddmmyy) {
    const [, a, b, shortYear] = ddmmyy;
    const year = Number(shortYear) + 2000;
    const day = Number(a);
    const month = Number(b);
    if (day > 12) return formatYMD(year, month, day);
    if (month > 12) return formatYMD(year, day, month);
    return formatYMD(year, month, day);
  }

  // Try parsing as a JS Date string as a last resort
  const fallback = new Date(text);
  if (!isNaN(fallback.getTime())) {
    const y = fallback.getFullYear();
    const m = fallback.getMonth() + 1;
    const d = fallback.getDate();
    if (y >= 1900 && y <= 2099) return formatYMD(y, m, d);
  }

  return null;
}

function formatYMD(year: number, month: number, day: number): string | null {
  if (month < 1 || month > 12 || day < 1 || day > 31 || year < 1900 || year > 2099) {
    return null;
  }
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

// ---------------------------------------------------------------------------
// Time normalisation  →  HH:MM  (24h)  or  null
// ---------------------------------------------------------------------------

export function normalizeTime(raw: string): string | null {
  if (!raw) return null;

  let text = arabicToWestern(raw.toString().trim());

  // Detect AM/PM markers (English and Arabic: ص = AM, م = PM)
  const lowerText = text.toLowerCase();
  let isPM: boolean | null = null;
  if (/pm/i.test(lowerText) || /م/.test(text)) {
    isPM = true;
  } else if (/am/i.test(lowerText) || /ص/.test(text)) {
    isPM = false;
  }
  // Strip the markers for numeric parsing
  text = text.replace(/\s*(am|pm|ص|م)\s*/gi, '').trim();

  // HH:MM:SS or HH:MM
  const hmsMatch = text.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (hmsMatch) {
    let hour = Number(hmsMatch[1]);
    const minute = Number(hmsMatch[2]);
    hour = apply12h(hour, isPM);
    if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
    return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
  }

  // Decimal hours (e.g. 8.5 → 08:30) — only when no AM/PM markers
  if (isPM === null) {
    const decMatch = text.match(/^(\d{1,2})\.(\d{1,2})$/);
    if (decMatch) {
      const whole = Number(decMatch[1]);
      const frac = Number(`0.${decMatch[2]}`);
      const totalMinutes = whole * 60 + Math.round(frac * 60);
      const h = Math.floor(totalMinutes / 60);
      const m = totalMinutes % 60;
      if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
        return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
      }
    }
  }

  // h.mm where mm is literally minutes (e.g. 9.05 → 09:05) — fallback
  // Handled above via decimal; the user's input determines meaning.

  return null;
}

function apply12h(hour: number, isPM: boolean | null): number {
  if (isPM === null) return hour;
  if (isPM) {
    // 12 PM stays 12; 1–11 PM → 13–23
    return hour === 12 ? 12 : hour + 12;
  }
  // AM: 12 AM → 0; 1–11 AM unchanged
  return hour === 12 ? 0 : hour;
}

// ---------------------------------------------------------------------------
// Excel cell value helpers
// ---------------------------------------------------------------------------

function cellToString(cell: ExcelJS.Cell): string {
  const v = cell.value;
  if (v === null || v === undefined) return '';
  if (typeof v === 'object' && 'result' in v) {
    // Formula cell — use cached result
    return String((v as { result: unknown }).result ?? '');
  }
  if (typeof v === 'object' && 'richText' in v) {
    return (v as { richText: Array<{ text: string }> }).richText.map((r) => r.text).join('');
  }
  if (v instanceof Date) {
    const y = v.getFullYear();
    const m = String(v.getMonth() + 1).padStart(2, '0');
    const d = String(v.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  return String(v);
}

function cellTimeString(cell: ExcelJS.Cell): string {
  const v = cell.value;
  if (v === null || v === undefined) return '';
  if (v instanceof Date) {
    const h = String(v.getHours()).padStart(2, '0');
    const m = String(v.getMinutes()).padStart(2, '0');
    return `${h}:${m}`;
  }
  if (typeof v === 'number') {
    // Excel stores times as fractions of a day (0.5 = 12:00)
    if (v >= 0 && v < 1) {
      const totalMinutes = Math.round(v * 24 * 60);
      const h = Math.floor(totalMinutes / 60) % 24;
      const min = totalMinutes % 60;
      return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
    }
  }
  return cellToString(cell);
}

// ---------------------------------------------------------------------------
// Header detection keywords
// ---------------------------------------------------------------------------

interface ColumnMapping {
  date?: number;
  checkIn?: number;
  checkOut?: number;
  name?: number;
  code?: number;
  duration?: number;
}

const HEADER_KEYWORDS: Record<keyof ColumnMapping, RegExp> = {
  date: /التاريخ|date|تاريخ|اليوم|day/i,
  checkIn: /حضور|check[-\s]?in|وقت الحضور|الحضور|check_in|arrival|دخول|بصمة الدخول|تسجيل الدخول|من|from/i,
  checkOut: /انصراف|check[-\s]?out|وقت الانصراف|الانصراف|check_out|departure|خروج|بصمة الخروج|تسجيل الخروج|إلى|الي|to/i,
  name: /الاسم|name|اسم الموظف|الموظف|employee|العامل/i,
  code: /الكود|code|الرقم|رقم الموظف|كود الموظف|employee.?code|id/i,
  duration: /المدة|duration|ساعات العمل|عدد الساعات|hours|worked|إجمالي الساعات|ساعات/i,
};

function detectHeader(
  worksheet: ExcelJS.Worksheet,
): { headerRow: number; mapping: ColumnMapping } | null {
  const maxScanRows = Math.min(worksheet.rowCount, 20);
  for (let r = 1; r <= maxScanRows; r++) {
    const row = worksheet.getRow(r);
    const mapping: ColumnMapping = {};
    let matchCount = 0;

    row.eachCell({ includeEmpty: false }, (cell, colNumber) => {
      const text = cellToString(cell).trim();
      if (!text) return;
      for (const [field, regex] of Object.entries(HEADER_KEYWORDS) as Array<
        [keyof ColumnMapping, RegExp]
      >) {
        if (regex.test(text) && mapping[field] === undefined) {
          mapping[field] = colNumber;
          matchCount++;
        }
      }
    });

    // Require at least 2 keyword hits to consider it a header
    if (matchCount >= 2) {
      return { headerRow: r, mapping };
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Excel parsing
// ---------------------------------------------------------------------------

export async function parseExcelFile(file: File): Promise<ParseResult> {
  const ExcelJS = (await import('exceljs')).default;

  const buffer = await file.arrayBuffer();
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);

  const worksheet = workbook.worksheets[0];
  if (!worksheet) {
    throw new AppError('الملف لا يحتوي على أي ورقة عمل');
  }

  const parseWarnings: string[] = [];
  const rows: ParsedAttendanceRow[] = [];

  const headerResult = detectHeader(worksheet);
  if (!headerResult) {
    parseWarnings.push('لم يتم العثور على صف العناوين — تأكد أن الملف يحتوي على أعمدة التاريخ والحضور والانصراف');
    return { rows, fileName: file.name, fileType: 'excel', parseWarnings };
  }

  const { headerRow, mapping } = headerResult;

  // Try to find a global employee name/code above the header
  let globalName: string | undefined;
  let globalCode: string | undefined;
  for (let r = 1; r < headerRow; r++) {
    const row = worksheet.getRow(r);
    row.eachCell({ includeEmpty: false }, (cell) => {
      const text = cellToString(cell).trim();
      if (!text) return;
      if (/الاسم\s*[:：]\s*(.+)/i.test(text)) {
        globalName = text.replace(/الاسم\s*[:：]\s*/i, '').trim();
      } else if (/الكود\s*[:：]\s*(.+)/i.test(text)) {
        globalCode = text.replace(/الكود\s*[:：]\s*/i, '').trim();
      }
    });
  }

  for (let r = headerRow + 1; r <= worksheet.rowCount; r++) {
    const excelRow = worksheet.getRow(r);

    // Skip completely empty rows
    let hasContent = false;
    excelRow.eachCell({ includeEmpty: false }, () => {
      hasContent = true;
    });
    if (!hasContent) continue;

    const warnings: string[] = [];

    // --- Date ---
    let dateStr: string | undefined;
    if (mapping.date) {
      const raw = cellToString(excelRow.getCell(mapping.date));
      const normalized = normalizeDate(raw);
      if (normalized) {
        dateStr = normalized;
      } else if (raw.trim()) {
        warnings.push(`تعذر تحويل التاريخ: "${raw}"`);
      }
    }
    if (!dateStr) {
      // Date is essential; skip row if missing and no raw content at all
      if (!warnings.length) continue;
      // Still include the row with a warning
      dateStr = '';
    }

    // --- Times ---
    let checkIn: string | undefined;
    if (mapping.checkIn) {
      const rawTime = cellTimeString(excelRow.getCell(mapping.checkIn));
      const normalized = normalizeTime(rawTime);
      if (normalized) {
        checkIn = normalized;
      } else if (rawTime.trim()) {
        warnings.push(`تعذر تحويل وقت الحضور: "${rawTime}"`);
      }
    }

    let checkOut: string | undefined;
    if (mapping.checkOut) {
      const rawTime = cellTimeString(excelRow.getCell(mapping.checkOut));
      const normalized = normalizeTime(rawTime);
      if (normalized) {
        checkOut = normalized;
      } else if (rawTime.trim()) {
        warnings.push(`تعذر تحويل وقت الانصراف: "${rawTime}"`);
      }
    }

    // --- Name / Code / Duration ---
    let employeeName: string | undefined;
    if (mapping.name) {
      const val = cellToString(excelRow.getCell(mapping.name)).trim();
      if (val) employeeName = val;
    }

    let employeeCode: string | undefined;
    if (mapping.code) {
      const val = cellToString(excelRow.getCell(mapping.code)).trim();
      if (val) employeeCode = val;
    }

    let workedDuration: string | undefined;
    if (mapping.duration) {
      const val = cellToString(excelRow.getCell(mapping.duration)).trim();
      if (val) workedDuration = val;
    }

    // --- Confidence ---
    let parsed = 0;
    let total = 0;
    if (mapping.date) {
      total++;
      if (dateStr) parsed++;
    }
    if (mapping.checkIn) {
      total++;
      if (checkIn) parsed++;
    }
    if (mapping.checkOut) {
      total++;
      if (checkOut) parsed++;
    }

    let confidence: 'high' | 'medium' | 'low';
    if (total === 0) {
      confidence = 'low';
    } else {
      const ratio = parsed / total;
      confidence = ratio >= 0.8 ? 'high' : ratio >= 0.5 ? 'medium' : 'low';
    }

    // --- Raw text ---
    const rawParts: string[] = [];
    excelRow.eachCell({ includeEmpty: false }, (cell) => {
      const t = cellToString(cell).trim();
      if (t) rawParts.push(t);
    });

    rows.push({
      rowIndex: r,
      employeeName: employeeName ?? globalName,
      employeeCode: employeeCode ?? globalCode,
      date: dateStr,
      checkIn,
      checkOut,
      workedDuration,
      confidence,
      warnings,
      rawText: rawParts.join(' | '),
    });
  }

  return {
    rows,
    fileName: file.name,
    fileType: 'excel',
    parseWarnings,
    employeeName: globalName,
    employeeCode: globalCode,
  };
}

// ---------------------------------------------------------------------------
// Image parsing (OCR not available offline)
// ---------------------------------------------------------------------------

export async function parseImageFile(file: File): Promise<ParseResult> {
  return {
    rows: [],
    fileName: file.name,
    fileType: 'image',
    parseWarnings: [
      'التعرف الضوئي على النصوص (OCR) غير متاح في الوضع بدون إنترنت. يرجى إدخال البيانات يدوياً أو رفع ملف Excel.',
    ],
  };
}

// ---------------------------------------------------------------------------
// PDF parsing (OCR not available offline)
// ---------------------------------------------------------------------------

export async function parsePdfFile(file: File): Promise<ParseResult> {
  return {
    rows: [],
    fileName: file.name,
    fileType: 'pdf',
    parseWarnings: [
      'تحليل ملفات PDF غير متاح في الوضع بدون إنترنت. يرجى إدخال البيانات يدوياً أو رفع ملف Excel.',
    ],
  };
}

// ---------------------------------------------------------------------------
// Manual entry fallback
// ---------------------------------------------------------------------------

export function manualEntryFallback(): ParseResult {
  return {
    rows: [],
    fileName: '',
    fileType: 'excel',
    parseWarnings: [
      'لم يتم تحليل أي ملف. يمكنك إدخال بيانات الحضور يدوياً.',
    ],
  };
}

// ---------------------------------------------------------------------------
// Main dispatcher
// ---------------------------------------------------------------------------

const EXCEL_EXTENSIONS = ['.xlsx', '.xls'];
const IMAGE_EXTENSIONS = ['.png', '.jpg', '.jpeg'];
const PDF_EXTENSIONS = ['.pdf'];

const EXCEL_MIMES = [
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-excel',
];
const IMAGE_MIMES = ['image/png', 'image/jpeg'];
const PDF_MIMES = ['application/pdf'];

function getExtension(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  return dot >= 0 ? fileName.slice(dot).toLowerCase() : '';
}

export async function parseAttendanceFile(file: File): Promise<ParseResult> {
  const ext = getExtension(file.name);
  const mime = file.type.toLowerCase();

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
    `نوع الملف غير مدعوم (${ext || mime}). الأنواع المدعومة: Excel (.xlsx/.xls)، صور (.png/.jpg)، PDF.`,
  );
}
