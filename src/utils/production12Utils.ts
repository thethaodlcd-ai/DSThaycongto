import * as XLSX from 'xlsx';
import JSZip from 'jszip';
import { Customer } from '../types/customer';
import { isShbtCustomer } from './customerClassification';

export const DEFAULT_PRODUCTION_12_MONTH_HEADERS = [
  'SL_T11_2025',
  'SL_T12_2025',
  'SL_T01_2026',
  'SL_T02_2026',
  'SL_T03_2026',
  'SL_T04_2026',
  'SL_T05_2026',
  'SL_T06_2026',
  'SL_T07_2026',
  'SL_T08_2026',
  'SL_T09_2026',
  'SL_T10_2026',
];

export const DEFAULT_PRODUCTION_12_AVG_HEADER = 'Tổng BQ 12 tháng';
export const SHBT_HIGH_PRODUCTION_THRESHOLD = 400;

export interface Production12Record {
  maKhang: string;
  maTram: string;
  tenKhang: string;
  diachiCto: string;
  maSogcs: string;
  loTrinh: string;
  maKvuc: string;
  ngayKhaithac: string;
  monthlyValues: number[];
  tongBq12Thang: number;
}

export interface Production12Dataset {
  monthHeaders: string[];
  avgHeader: string;
  records: Production12Record[];
}

export interface ShbtProduction12Row {
  record: Production12Record;
  customer: Customer;
  over400MonthIndices: number[];
  over400MonthCount: number;
  maxMonthlyKw: number;
}

export interface ShbtProduction12Stats {
  monthHeaders: string[];
  avgHeader: string;
  totalShbtInList: number;
  matchedShbtRows: ShbtProduction12Row[];
  over400Rows: ShbtProduction12Row[];
  underOrEqual400Rows: ShbtProduction12Row[];
  missingInProductionCustomers: Customer[];
  over400CellCount: number;
  monthOver400Counts: number[];
  nonShbtCount: number;
}

function normalizeHeader(h: unknown): string {
  return String(h ?? '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '_');
}

function findHeaderCol(headers: string[], candidates: string[]): number {
  for (const cand of candidates) {
    const exactIdx = headers.findIndex(h => h === cand);
    if (exactIdx !== -1) return exactIdx;
  }
  for (const cand of candidates) {
    const partialIdx = headers.findIndex(h => h.includes(cand));
    if (partialIdx !== -1) return partialIdx;
  }
  return -1;
}

function formatExcelDateIfSerial(value: unknown): string {
  if (value === null || value === undefined || value === '') return '';
  if (typeof value === 'number' && Number.isFinite(value) && value > 20000 && value < 80000) {
    const parsed = XLSX.SSF.parse_date_code(value);
    if (parsed && parsed.y && parsed.m && parsed.d) {
      const dd = String(parsed.d).padStart(2, '0');
      const mm = String(parsed.m).padStart(2, '0');
      return `${dd}/${mm}/${parsed.y}`;
    }
  }
  return String(value).trim();
}

/**
 * Parse consumption values in kWh, handling both clean Excel numbers and
 * Google Sheets Vietnamese-locale formatting quirks where thousands like
 * 1,170 / 1,220 / 2,000 appear as "1,17" / "1,22" / "2" (or 1.17 / 1.22).
 */
export function parseProductionKwhValue(value: unknown): { value: number; hasCommaOrDecimal: boolean } {
  if (typeof value === 'number' && Number.isFinite(value)) {
    if (Number.isInteger(value)) {
      return { value: Math.max(0, value), hasCommaOrDecimal: false };
    }
    // Decimal float (e.g. 1.17 from VN-locale Google Sheet meaning 1,170 kWh)
    const str = String(value);
    const [, dec = ''] = str.split('.');
    if (dec.length <= 3 && value > 0 && value < 1000) {
      return {
        value: Math.round(value * 1000),
        hasCommaOrDecimal: true,
      };
    }
    return { value: Math.max(0, Math.round(value)), hasCommaOrDecimal: true };
  }

  const raw = String(value ?? '').trim();
  if (!raw) return { value: 0, hasCommaOrDecimal: false };

  // Pattern: "1,17" or "10,45" or "1,2" (VN Google Sheets trimmed trailing zero from thousands)
  if (/^\d+,\d{1,2}$/.test(raw)) {
    const [intPart, decPart] = raw.split(',');
    const scaled = Number(intPart) * 1000 + Number(decPart.padEnd(3, '0'));
    return { value: Number.isFinite(scaled) ? scaled : 0, hasCommaOrDecimal: true };
  }

  // Pattern: "1,131" or "12,345" (standard 3-digit grouped thousands)
  if (/^\d{1,3}(,\d{3})+$/.test(raw)) {
    const parsed = Number(raw.replace(/,/g, ''));
    return { value: Number.isFinite(parsed) ? parsed : 0, hasCommaOrDecimal: true };
  }

  // Pattern: "1.131" or "12.345" (dot-grouped thousands)
  if (/^\d{1,3}(\.\d{3})+$/.test(raw)) {
    const parsed = Number(raw.replace(/\./g, ''));
    return { value: Number.isFinite(parsed) ? parsed : 0, hasCommaOrDecimal: true };
  }

  // Pattern: "1.17" (float string)
  if (/^\d+\.\d{1,2}$/.test(raw)) {
    const [intPart, decPart] = raw.split('.');
    const scaled = Number(intPart) * 1000 + Number(decPart.padEnd(3, '0'));
    return { value: Number.isFinite(scaled) ? scaled : 0, hasCommaOrDecimal: true };
  }

  const digitsOnly = raw.replace(/[^\d]/g, '');
  const parsed = Number(digitsOnly);
  return { value: Number.isFinite(parsed) ? parsed : 0, hasCommaOrDecimal: false };
}

/**
 * Reconcile single small integer cells (1..99) that Google Sheets VN locale
 * truncated from 1,000..99,000 (e.g., "2" when Tổng BQ 12 tháng proves it was 2,000).
 */
function reconcileMonthlyValuesWithAvg(
  values: number[],
  hasCommaFlags: boolean[],
  sheetAvg: number
): number[] {
  if (sheetAvg <= 0 || values.length === 0) return values;

  const firstNonZeroIdx = values.findIndex(v => v > 0);
  const activeCount = firstNonZeroIdx >= 0 ? values.length - firstNonZeroIdx : values.length;
  const denominators = activeCount > 0 && activeCount < values.length ? [values.length, activeCount] : [values.length];

  const isCloseToAvg = (candidateSum: number) =>
    denominators.some(d => Math.abs(Math.round(candidateSum / d) - sheetAvg) <= 2);

  let sum = values.reduce((a, b) => a + b, 0);
  if (isCloseToAvg(sum)) return values;

  const adjusted = [...values];
  for (let i = 0; i < adjusted.length; i++) {
    const v = adjusted[i];
    if (v >= 1 && v <= 99 && !hasCommaFlags[i]) {
      const candidateSum = sum - v + v * 1000;
      if (isCloseToAvg(candidateSum)) {
        adjusted[i] = v * 1000;
        sum = candidateSum;
      }
    }
  }
  return adjusted;
}

export function buildProduction12FromMatrix(matrix: unknown[][]): Production12Dataset {
  const empty: Production12Dataset = {
    monthHeaders: [...DEFAULT_PRODUCTION_12_MONTH_HEADERS],
    avgHeader: DEFAULT_PRODUCTION_12_AVG_HEADER,
    records: [],
  };
  if (!matrix || matrix.length === 0) return empty;

  let headerRowIdx = -1;
  for (let i = 0; i < Math.min(matrix.length, 6); i++) {
    const row = matrix[i] || [];
    const normRow = row.map(normalizeHeader);
    const hasMaKhang = normRow.some(s => s === 'MA_KHANG' || s === 'MÃ_KHÁCH_HÀNG');
    const hasMonthCol = normRow.some(s => /^SL_T\d+/.test(s) || s.includes('TONG_BQ') || s.includes('TỔNG_BQ'));
    if (hasMaKhang && hasMonthCol) {
      headerRowIdx = i;
      break;
    }
  }
  if (headerRowIdx === -1) return empty;

  const rawHeaders = (matrix[headerRowIdx] || []).map(h => String(h ?? '').trim());
  const headers = rawHeaders.map(normalizeHeader);

  const idxMaKhang = findHeaderCol(headers, ['MA_KHANG', 'MÃ_KHÁCH_HÀNG', 'MÃ_KH']);
  if (idxMaKhang === -1) return empty;

  const idxMaTram = findHeaderCol(headers, ['MA_TRAM', 'MÃ_TRẠM']);
  const idxTenKhang = findHeaderCol(headers, ['TEN_KHANG', 'TÊN_KHÁCH_HÀNG']);
  const idxDiachiCto = findHeaderCol(headers, ['DIACHI_CTO', 'DCHI_CTO', 'ĐỊA_CHỈ']);
  const idxMaSogcs = findHeaderCol(headers, ['MA_SOGCS', 'MÃ_SỔ']);
  const idxLoTrinh = findHeaderCol(headers, ['LO_TRINH', 'LỘ_TRÌNH']);
  const idxMaKvuc = findHeaderCol(headers, ['MA_KVUC', 'KHU_VỰC']);
  const idxNgayKhaithac = findHeaderCol(headers, ['NGAY_KHAITHAC', 'NGÀY_KHAI_THÁC']);
  const idxAvg = findHeaderCol(headers, ['TỔNG_BQ_12_THÁNG', 'TONG_BQ_12_THANG', 'TỔNG_BQ', 'TONG_BQ']);

  const monthIndices: number[] = [];
  headers.forEach((h, idx) => {
    if (/^SL_T\d+/.test(h)) {
      monthIndices.push(idx);
    }
  });

  if (monthIndices.length === 0) return empty;

  const monthHeaders = monthIndices.map(idx => rawHeaders[idx] || `Tháng ${idx}`);
  const avgHeader = idxAvg >= 0 && rawHeaders[idxAvg] ? rawHeaders[idxAvg] : DEFAULT_PRODUCTION_12_AVG_HEADER;

  const records: Production12Record[] = [];
  for (let r = headerRowIdx + 1; r < matrix.length; r++) {
    const row = matrix[r] || [];
    const getStr = (idx: number) => (idx >= 0 ? String(row[idx] ?? '').trim() : '');
    const maKhang = getStr(idxMaKhang).toUpperCase();
    if (!maKhang) continue;

    const rawParsedMonths = monthIndices.map(idx => parseProductionKwhValue(row[idx]));
    const sheetAvg = idxAvg >= 0 ? parseProductionKwhValue(row[idxAvg]).value : 0;
    const reconciledMonths = reconcileMonthlyValuesWithAvg(
      rawParsedMonths.map(m => m.value),
      rawParsedMonths.map(m => m.hasCommaOrDecimal),
      sheetAvg
    );

    const computedAvg =
      sheetAvg > 0
        ? sheetAvg
        : Math.round(reconciledMonths.reduce((a, b) => a + b, 0) / Math.max(1, reconciledMonths.length));

    records.push({
      maKhang,
      maTram: getStr(idxMaTram),
      tenKhang: getStr(idxTenKhang),
      diachiCto: getStr(idxDiachiCto),
      maSogcs: getStr(idxMaSogcs),
      loTrinh: getStr(idxLoTrinh),
      maKvuc: getStr(idxMaKvuc),
      ngayKhaithac: idxNgayKhaithac >= 0 ? formatExcelDateIfSerial(row[idxNgayKhaithac]) : '',
      monthlyValues: reconciledMonths,
      tongBq12Thang: computedAvg,
    });
  }

  return {
    monthHeaders,
    avgHeader,
    records,
  };
}

export async function parseProduction12ExcelFile(file: File): Promise<Production12Dataset> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });

  const preferredSheetName =
    workbook.SheetNames.find(name => {
      const lower = name.toLowerCase();
      return lower.includes('sản lượng') || lower.includes('san luong') || lower.includes('sl12');
    }) || workbook.SheetNames[0];

  if (!preferredSheetName) {
    throw new Error('Không tìm thấy sheet dữ liệu trong file Sản lượng 12.');
  }

  const worksheet = workbook.Sheets[preferredSheetName];
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(worksheet, { header: 1, defval: '' });
  const dataset = buildProduction12FromMatrix(matrix);

  if (dataset.records.length === 0) {
    throw new Error('Không tìm thấy dữ liệu hợp lệ (cột MA_KHANG và các cột SL_T...) trong file Sản lượng 12.');
  }

  return dataset;
}

export function compareShbtWithProduction12(
  dataset: Production12Dataset | null | undefined,
  customers: Customer[]
): ShbtProduction12Stats {
  const monthHeaders = dataset?.monthHeaders?.length
    ? dataset.monthHeaders
    : [...DEFAULT_PRODUCTION_12_MONTH_HEADERS];
  const avgHeader = dataset?.avgHeader || DEFAULT_PRODUCTION_12_AVG_HEADER;
  const records = dataset?.records || [];

  const activeCustomers = customers.filter(c => c.status !== 'removed');
  const shbtCustomers = activeCustomers.filter(isShbtCustomer);

  const shbtByCode = new Map<string, Customer>();
  shbtCustomers.forEach(c => {
    const code = String(c.customerCode || '').trim().toUpperCase();
    if (code) shbtByCode.set(code, c);
  });

  const matchedShbtRows: ShbtProduction12Row[] = [];
  const over400Rows: ShbtProduction12Row[] = [];
  const underOrEqual400Rows: ShbtProduction12Row[] = [];
  const matchedCodeSet = new Set<string>();
  const monthOver400Counts = new Array(monthHeaders.length).fill(0);
  let over400CellCount = 0;
  let nonShbtCount = 0;

  records.forEach(rec => {
    const code = String(rec.maKhang || '').trim().toUpperCase();
    const customer = code ? shbtByCode.get(code) : undefined;
    if (!customer) {
      nonShbtCount++;
      return;
    }

    matchedCodeSet.add(code);

    const enrichedRecord: Production12Record = {
      ...rec,
      tenKhang: rec.tenKhang || customer.customerName || '',
      diachiCto: rec.diachiCto || customer.electricityUsageAddress || customer.address || '',
      maTram: rec.maTram || customer.stationCode || '',
      maSogcs: rec.maSogcs || customer.bookCode || '',
    };

    const over400MonthIndices: number[] = [];
    let maxMonthlyKw = 0;
    enrichedRecord.monthlyValues.forEach((val, idx) => {
      if (val > maxMonthlyKw) maxMonthlyKw = val;
      if (val > SHBT_HIGH_PRODUCTION_THRESHOLD) {
        over400MonthIndices.push(idx);
        if (idx < monthOver400Counts.length) {
          monthOver400Counts[idx]++;
        }
        over400CellCount++;
      }
    });

    const item: ShbtProduction12Row = {
      record: enrichedRecord,
      customer,
      over400MonthIndices,
      over400MonthCount: over400MonthIndices.length,
      maxMonthlyKw,
    };

    matchedShbtRows.push(item);
    if (over400MonthIndices.length > 0) {
      over400Rows.push(item);
    } else {
      underOrEqual400Rows.push(item);
    }
  });

  const missingInProductionCustomers = shbtCustomers.filter(c => {
    const code = String(c.customerCode || '').trim().toUpperCase();
    return code && !matchedCodeSet.has(code);
  });

  return {
    monthHeaders,
    avgHeader,
    totalShbtInList: shbtCustomers.length,
    matchedShbtRows,
    over400Rows,
    underOrEqual400Rows,
    missingInProductionCustomers,
    over400CellCount,
    monthOver400Counts,
    nonShbtCount,
  };
}

function sanitizeFileName(name: string): string {
  return String(name || 'SanLuong12_SHBT').replace(/[\/\\?%*:|"<>]/g, '-').slice(0, 120);
}

function colIndexToLetter(colIdx: number): string {
  let n = colIdx + 1;
  let s = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function injectStylesIntoWorkbookXml(
  stylesXml: string
): { updatedXml: string; redStyleId: number; headerStyleId: number } {
  let updated = stylesXml;

  // 1. Append two fonts: bold red (#DC2626) + bold dark header (#0F172A)
  const fontsCountMatch = updated.match(/<fonts\b[^>]*count="(\d+)"/);
  const baseFontCount = fontsCountMatch ? Number(fontsCountMatch[1]) : 1;
  const redFontId = baseFontCount;
  const headerFontId = baseFontCount + 1;
  const newFonts =
    '<font><b/><sz val="11"/><color rgb="FFDC2626"/><name val="Calibri"/></font>' +
    '<font><b/><sz val="11"/><color rgb="FF0F172A"/><name val="Calibri"/></font>';
  updated = updated
    .replace(/<fonts\b([^>]*)count="\d+"/, `<fonts$1count="${baseFontCount + 2}"`)
    .replace('</fonts>', `${newFonts}</fonts>`);

  // 2. Append two fills: soft red highlight (#FEE2E2) + soft slate header (#E2E8F0)
  const fillsCountMatch = updated.match(/<fills\b[^>]*count="(\d+)"/);
  const baseFillCount = fillsCountMatch ? Number(fillsCountMatch[1]) : 2;
  const redFillId = baseFillCount;
  const headerFillId = baseFillCount + 1;
  const newFills =
    '<fill><patternFill patternType="solid"><fgColor rgb="FFFEE2E2"/></patternFill></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FFE2E8F0"/></patternFill></fill>';
  updated = updated
    .replace(/<fills\b([^>]*)count="\d+"/, `<fills$1count="${baseFillCount + 2}"`)
    .replace('</fills>', `${newFills}</fills>`);

  // 3. Append two cellXfs:
  // - redStyleId: numFmtId="3" (#,##0), bold red font, light red fill
  // - headerStyleId: bold dark font, soft slate fill
  const xfsCountMatch = updated.match(/<cellXfs\b[^>]*count="(\d+)"/);
  const baseXfCount = xfsCountMatch ? Number(xfsCountMatch[1]) : 1;
  const redStyleId = baseXfCount;
  const headerStyleId = baseXfCount + 1;
  const newXfs =
    `<xf numFmtId="3" fontId="${redFontId}" fillId="${redFillId}" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1"/>` +
    `<xf numFmtId="0" fontId="${headerFontId}" fillId="${headerFillId}" borderId="0" xfId="0" applyFont="1" applyFill="1"/>`;
  updated = updated
    .replace(/<cellXfs\b([^>]*)count="\d+"/, `<cellXfs$1count="${baseXfCount + 2}"`)
    .replace('</cellXfs>', `${newXfs}</cellXfs>`);

  return { updatedXml: updated, redStyleId, headerStyleId };
}

function patchProductionSheetXml(
  sheetXml: string,
  redCellRefs: Set<string>,
  headerCellRefs: Set<string>,
  redStyleId: number,
  headerStyleId: number
): string {
  let updated = sheetXml;

  // Apply bold red cell style to > 400 kW monthly cells, and header style to Row 1
  if (redCellRefs.size > 0 || headerCellRefs.size > 0) {
    updated = updated.replace(/<c\b([^>]*)>/g, (full, attrs: string) => {
      const refMatch = attrs.match(/\br="([A-Z]+\d+)"/);
      if (!refMatch) return full;
      const cellRef = refMatch[1];

      let targetStyleId: number | null = null;
      if (redCellRefs.has(cellRef)) {
        targetStyleId = redStyleId;
      } else if (headerCellRefs.has(cellRef)) {
        targetStyleId = headerStyleId;
      }
      if (targetStyleId === null) return full;

      if (/\bs="\d+"/.test(attrs)) {
        return `<c${attrs.replace(/\bs="\d+"/, `s="${targetStyleId}"`)}>`;
      }
      return `<c${attrs} s="${targetStyleId}">`;
    });
  }

  // Configure A4 Landscape + Fit 1 page wide + gridlines
  if (/<sheetPr\b[^>]*>/.test(updated)) {
    if (!/<pageSetUpPr\b/.test(updated)) {
      updated = updated.replace(/(<sheetPr\b[^>]*>)/, '$1<pageSetUpPr fitToPage="1"/>');
    } else {
      updated = updated.replace(/<pageSetUpPr\b[^>]*\/>/, '<pageSetUpPr fitToPage="1"/>');
    }
  } else {
    updated = updated.replace(/(<worksheet\b[^>]*>)/, '$1<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>');
  }

  const defaultMarginsTag = '<pageMargins left="0.25" right="0.25" top="0.35" bottom="0.35" header="0.2" footer="0.2"/>';
  if (!/<pageMargins\b[^>]*\/>/.test(updated)) {
    if (/<ignoredErrors\b/.test(updated)) {
      updated = updated.replace(/(<ignoredErrors\b)/, `${defaultMarginsTag}$1`);
    } else {
      updated = updated.replace('</worksheet>', `${defaultMarginsTag}</worksheet>`);
    }
  }

  const printOptionsTag = '<printOptions gridLines="1" horizontalCentered="1"/>';
  if (/<printOptions\b[^>]*\/>/.test(updated)) {
    updated = updated.replace(/<printOptions\b[^>]*\/>/, printOptionsTag);
  } else {
    updated = updated.replace(/(<pageMargins\b[^>]*\/>)/, `${printOptionsTag}$1`);
  }

  const pageSetupTag = '<pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/>';
  if (/<pageSetup\b[^>]*\/>/.test(updated)) {
    updated = updated.replace(/<pageSetup\b[^>]*\/>/, pageSetupTag);
  } else {
    updated = updated.replace(/(<pageMargins\b[^>]*\/>)/, `$1${pageSetupTag}`);
  }

  return updated;
}

/**
 * Export SHBT customers in the exact structure of "Sản lượng 12",
 * coloring monthly values > 400 kW in bold red inside Excel.
 */
export async function exportShbtProduction12Excel(
  rows: ShbtProduction12Row[],
  monthHeaders: string[],
  avgHeader: string,
  fileName = 'SanLuong12_SHBT_Tren400kW'
): Promise<void> {
  if (!rows || rows.length === 0) return;

  const headers = [
    'MA_KHANG',
    'MA_TRAM',
    'TEN_KHANG',
    'DIACHI_CTO',
    'MA_SOGCS',
    'LO_TRINH',
    'MA_KVUC',
    'NGAY_KHAITHAC',
    ...monthHeaders,
    avgHeader || DEFAULT_PRODUCTION_12_AVG_HEADER,
  ];

  const aoa: (string | number)[][] = [
    headers,
    ...rows.map(({ record }) => [
      record.maKhang,
      record.maTram,
      record.tenKhang,
      record.diachiCto,
      record.maSogcs,
      record.loTrinh,
      record.maKvuc,
      record.ngayKhaithac,
      ...monthHeaders.map((_, idx) => record.monthlyValues[idx] ?? 0),
      record.tongBq12Thang,
    ]),
  ];

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!margins'] = { left: 0.25, right: 0.25, top: 0.35, bottom: 0.35, header: 0.2, footer: 0.2 };
  ws['!cols'] = [
    { wch: 15 }, // MA_KHANG
    { wch: 10 }, // MA_TRAM
    { wch: 26 }, // TEN_KHANG
    { wch: 36 }, // DIACHI_CTO
    { wch: 12 }, // MA_SOGCS
    { wch: 10 }, // LO_TRINH
    { wch: 10 }, // MA_KVUC
    { wch: 18 }, // NGAY_KHAITHAC
    ...monthHeaders.map(() => ({ wch: 12 })),
    { wch: 16 }, // Tổng BQ 12 tháng
  ];

  const firstMonthColIdx = 8; // Column I
  const avgColIdx = 8 + monthHeaders.length;
  const redCellRefs = new Set<string>();
  const headerCellRefs = new Set<string>();

  for (let c = 0; c < headers.length; c++) {
    headerCellRefs.add(`${colIndexToLetter(c)}1`);
  }

  rows.forEach((item, rIdx) => {
    const excelRow = rIdx + 2;
    monthHeaders.forEach((_, mIdx) => {
      const colLetter = colIndexToLetter(firstMonthColIdx + mIdx);
      const cellRef = `${colLetter}${excelRow}`;
      if (ws[cellRef] && ws[cellRef].t === 'n') {
        ws[cellRef].z = '#,##0';
      }
      if ((item.record.monthlyValues[mIdx] ?? 0) > SHBT_HIGH_PRODUCTION_THRESHOLD) {
        redCellRefs.add(cellRef);
      }
    });
    const avgRef = `${colIndexToLetter(avgColIdx)}${excelRow}`;
    if (ws[avgRef] && ws[avgRef].t === 'n') {
      ws[avgRef].z = '#,##0';
    }
  });

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'SanLuong12');

  const rawBuf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  const zip = await JSZip.loadAsync(rawBuf);

  const stylesFile = zip.file('xl/styles.xml');
  let redStyleId = 1;
  let headerStyleId = 0;
  if (stylesFile) {
    const stylesXml = await stylesFile.async('string');
    const injected = injectStylesIntoWorkbookXml(stylesXml);
    redStyleId = injected.redStyleId;
    headerStyleId = injected.headerStyleId;
    zip.file('xl/styles.xml', injected.updatedXml);
  }

  const sheet1File = zip.file('xl/worksheets/sheet1.xml');
  if (sheet1File) {
    const sheet1Xml = await sheet1File.async('string');
    zip.file(
      'xl/worksheets/sheet1.xml',
      patchProductionSheetXml(sheet1Xml, redCellRefs, headerCellRefs, redStyleId, headerStyleId)
    );
  }

  // Repeat Row 1 header on every printed page
  const workbookFile = zip.file('xl/workbook.xml');
  if (workbookFile) {
    const workbookXml = await workbookFile.async('string');
    const printTitleTag = `<definedName name="_xlnm.Print_Titles" localSheetId="0">'SanLuong12'!$1:$1</definedName>`;
    const updatedWbXml = /<definedNames\b[^>]*>/.test(workbookXml)
      ? workbookXml.replace(/(<definedNames\b[^>]*>)/, `$1${printTitleTag}`)
      : workbookXml.replace('</sheets>', `</sheets><definedNames>${printTitleTag}</definedNames>`);
    zip.file('xl/workbook.xml', updatedWbXml);
  }

  const blob = await zip.generateAsync({
    type: 'blob',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    compression: 'DEFLATE',
  });

  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${sanitizeFileName(fileName)}.xlsx`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
