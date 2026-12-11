import * as XLSX from 'xlsx';
import JSZip from 'jszip';
import { Customer } from '../types/customer';

export interface MonthlyInvoiceRecord {
  maKhang: string;
  maKhtt: string;
  tenKhang: string;
  dchiKhang: string;
  tienVcRaw: string;
  tienVcAmount: number;
  ngayPhanh: string;
  soSery: string;
  kiHieuSery: string;
  dthoaiDvu: string;
}

export interface TrackedInvoiceCustomerConfig {
  id: number;
  key: string;
  displayName: string;
  excludeCodes?: string[];
  includeCodes?: string[];
}

export const TRACKED_INVOICE_CUSTOMERS: TrackedInvoiceCustomerConfig[] = [
  { id: 1, key: 'tracked_1', displayName: 'Công an Thành phố Hồ Chí Minh' },
  {
    id: 2,
    key: 'tracked_2',
    displayName: 'Ban Quản lý dự án đầu tư xây dựng đặc khu Côn Đảo',
    includeCodes: [
      'PB15080001414',
      'PB15080001415',
      'PB15080003136',
      'PB15080003140',
      'PB15080003392',
    ],
  },
  { id: 3, key: 'tracked_3', displayName: 'Văn phòng Đảng ủy đặc khu Côn Đảo' },
  { id: 4, key: 'tracked_4', displayName: 'Văn phòng HĐND và UBND đặc khu Côn Đảo' },
  { id: 5, key: 'tracked_5', displayName: 'BẢO TÀNG - THƯ VIỆN TỈNH BÀ RỊA - VŨNG TÀU' },
  { id: 6, key: 'tracked_6', displayName: 'Trạm cung cấp nước đặc khu Côn Đảo' },
  { id: 7, key: 'tracked_7', displayName: 'Công ty TNHH Một Thành Viên Cây xanh Côn Đảo' },
  {
    id: 8,
    key: 'tracked_8',
    displayName: 'Viettel Thành phố Hồ Chí Minh - Chi nhánh Tập đoàn Công nghiệp - Viễn thông Quân đội',
  },
  { id: 9, key: 'tracked_9', displayName: 'Trung tâm Cung ứng dịch vụ công đặc khu Côn Đảo' },
  {
    id: 10,
    key: 'tracked_10',
    displayName: 'TRUNG ĐOÀN HỖN HỢP 39',
    includeCodes: [
      'PB15080000947',
      'PB15080000993',
      'PB15080002454',
      'PB15080001152',
      'PB15080000986',
      'PB15080002847',
      'PB15080003611',
      'PB15080000975',
      'PB15080002235',
      'PB15080003039',
      'PB15080000223',
      'PB15080000560',
      'PB15080001082',
      'PB15080002168',
      'PB15080000166',
      'PB15080001470',
    ],
  },
  { id: 11, key: 'tracked_11', displayName: 'Phòng Kinh tế đặc khu Côn Đảo' },
  { id: 12, key: 'tracked_12', displayName: 'Phòng Văn hóa - Xã hội đặc khu Côn Đảo' },
  { id: 13, key: 'tracked_13', displayName: 'TRƯỜNG MẦM NON HƯỚNG DƯƠNG' },
  { id: 14, key: 'tracked_14', displayName: 'Trường tiểu học Cao Văn Ngọc đặc khu Côn Đảo' },
  { id: 15, key: 'tracked_15', displayName: 'Công an đặc khu Côn Đảo' },
  { id: 16, key: 'tracked_16', displayName: 'Công ty TNHH Thu Tâm Côn Đảo' },
  { id: 17, key: 'tracked_17', displayName: 'Trung tâm Y tế Quân dân y đặc khu Côn Đảo' },
];

export interface InvoiceCustomerGroup {
  id: number;
  key: string;
  tenKhang: string;
  dthoaiDvu: string;
  phones: string[];
  displayTitle: string;
  invoices: MonthlyInvoiceRecord[];
  uniqueCustomerCodes: string[];
  missingCustomers: Customer[];
  totalAmount: number;
  note?: string;
}

export interface InvoiceComparisonResult {
  trackedInvoices: MonthlyInvoiceRecord[];
  withInvoiceCustomers: Customer[];
  withoutInvoiceCustomers: Customer[];
  groupMatchedMissingCustomers: Customer[];
  invoicesInTotal: MonthlyInvoiceRecord[];
  invoicesNotInTotal: MonthlyInvoiceRecord[];
  totalUniqueInvoiceCodes: number;
}

function normalizeHeader(h: unknown): string {
  return String(h || '')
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

export function normalizeInvoiceName(name: unknown): string {
  return String(name ?? '')
    .trim()
    .replace(/[–—−]/g, '-')
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

export function normalizeInvoicePhone(phone: unknown): string {
  return String(phone ?? '')
    .trim()
    .replace(/[\s.\-()]/g, '');
}

export function matchTrackedInvoiceCustomer(
  customerCode: unknown,
  customerName: unknown
): TrackedInvoiceCustomerConfig | null {
  const upperCode = String(customerCode ?? '').trim().toUpperCase();
  const normName = normalizeInvoiceName(customerName);

  // 1. Check explicit includeCodes rules first (e.g., TRUNG ĐOÀN HỖN HỢP 39)
  for (const cfg of TRACKED_INVOICE_CUSTOMERS) {
    if (cfg.includeCodes && upperCode && cfg.includeCodes.includes(upperCode)) {
      return cfg;
    }
  }

  // 2. Check normalized name rules (with optional excludeCodes)
  for (const cfg of TRACKED_INVOICE_CUSTOMERS) {
    if (cfg.includeCodes) continue;
    if (normName && normName === normalizeInvoiceName(cfg.displayName)) {
      if (cfg.excludeCodes && upperCode && cfg.excludeCodes.includes(upperCode)) {
        return null;
      }
      return cfg;
    }
  }

  return null;
}

export function filterTrackedMonthlyInvoices(
  invoices: MonthlyInvoiceRecord[],
  customers: Customer[] = []
): MonthlyInvoiceRecord[] {
  const enriched = enrichInvoicesWithCustomers(invoices, customers);
  return enriched.filter(inv => matchTrackedInvoiceCustomer(inv.maKhang, inv.tenKhang) !== null);
}

export function parseCurrencyAmount(value: unknown): number {
  if (typeof value === 'number' && !isNaN(value)) return value;
  const raw = String(value ?? '').trim();
  if (!raw) return 0;
  // Handle US decimal currency strings like "5,476,491.00"
  if (/^-?[\d,]+\.\d{1,2}$/.test(raw)) {
    const parsed = Math.round(Number(raw.replace(/,/g, '')));
    return isNaN(parsed) ? 0 : parsed;
  }
  // Handle VN decimal currency strings like "5.476.491,00"
  if (/^-?[\d.]+,\d{1,2}$/.test(raw)) {
    const parsed = Math.round(Number(raw.replace(/\./g, '').replace(',', '.')));
    return isNaN(parsed) ? 0 : parsed;
  }
  // Handle grouped integer strings like "5,476,491" or "5.476.491"
  const digitsOnly = raw.replace(/[^\d\-]/g, '');
  const parsed = Number(digitsOnly);
  return isNaN(parsed) ? 0 : parsed;
}

export function buildMonthlyInvoicesFromMatrix(matrix: unknown[][]): MonthlyInvoiceRecord[] {
  if (!matrix || matrix.length === 0) return [];

  let headerRowIdx = 0;
  for (let i = 0; i < Math.min(matrix.length, 5); i++) {
    const row = matrix[i] || [];
    const hasInvoiceHeaders = row.some(cell => {
      const s = normalizeHeader(cell);
      return (
        s === 'MA_KHANG' ||
        s === 'DTHOAI_DVU' ||
        s === 'TIEN_VC' ||
        s === 'TIỀN_VC' ||
        s === 'NGAY_PHANH' ||
        s.includes('SO_SERY') ||
        s.includes('KIHIEU_SERY')
      );
    });
    if (hasInvoiceHeaders) {
      headerRowIdx = i;
      break;
    }
  }

  const headers = (matrix[headerRowIdx] || []).map(normalizeHeader);
  const idxMaKhang = findHeaderCol(headers, ['MA_KHANG', 'MÃ_KHÁCH_HÀNG', 'MÃ_KH']);
  if (idxMaKhang === -1) return [];

  const idxMaKhtt = findHeaderCol(headers, ['MA_KHTT']);
  const idxTenKhang = findHeaderCol(headers, ['TEN_KHANG', 'TÊN_KHÁCH_HÀNG']);
  const idxDchiKhang = findHeaderCol(headers, ['DCHI_KHANG', 'ĐỊA_CHỈ']);
  const idxTienVc = findHeaderCol(headers, ['TIEN_VC', 'TIỀN_VC', 'THÀNH_TIỀN', 'TONG_TIEN']);
  const idxNgayPhanh = findHeaderCol(headers, ['NGAY_PHANH', 'NGÀY_PHÁT_HÀNH']);
  const idxSoSery = findHeaderCol(headers, ['SO_SERY', 'SỐ_SERY']);
  const idxKiHieuSery = findHeaderCol(headers, ['KIHIEU_SERY', 'KÝ_HIỆU_SERY']);
  const idxDthoai = findHeaderCol(headers, ['DTHOAI_DVU', 'DTHOAI', 'SỐ_ĐIỆN_THOẠI', 'DIEN_THOAI']);

  // Guard against misidentifying non-invoice sheets (e.g., "Danh sách tổng") that lack invoice columns
  if (
    idxTienVc === -1 &&
    idxNgayPhanh === -1 &&
    idxSoSery === -1 &&
    idxKiHieuSery === -1 &&
    !headers.includes('MA_KHANG') &&
    !headers.includes('DTHOAI_DVU')
  ) {
    return [];
  }

  const records: MonthlyInvoiceRecord[] = [];
  for (let r = headerRowIdx + 1; r < matrix.length; r++) {
    const row = matrix[r] || [];
    const getVal = (idx: number) => (idx >= 0 ? String(row[idx] ?? '').trim() : '');

    const maKhang = getVal(idxMaKhang).toUpperCase();
    const tenKhang = getVal(idxTenKhang);
    if (!maKhang && !tenKhang) continue;

    const tienVcRaw = getVal(idxTienVc);
    records.push({
      maKhang,
      maKhtt: getVal(idxMaKhtt).toUpperCase(),
      tenKhang,
      dchiKhang: getVal(idxDchiKhang),
      tienVcRaw,
      tienVcAmount: parseCurrencyAmount(row[idxTienVc] ?? tienVcRaw),
      ngayPhanh: getVal(idxNgayPhanh),
      soSery: getVal(idxSoSery),
      kiHieuSery: getVal(idxKiHieuSery),
      dthoaiDvu: getVal(idxDthoai),
    });
  }

  return records;
}

export function enrichInvoicesWithCustomers(
  invoices: MonthlyInvoiceRecord[],
  customers: Customer[]
): MonthlyInvoiceRecord[] {
  if (!invoices.length || !customers.length) return invoices;

  const customerByCode = new Map<string, Customer>();
  customers.forEach(c => {
    const code = String(c.customerCode || '').trim().toUpperCase();
    if (!code) return;
    const existing = customerByCode.get(code);
    if (!existing || (existing.status === 'removed' && c.status !== 'removed')) {
      customerByCode.set(code, c);
    }
  });

  return invoices.map(inv => {
    const code = String(inv.maKhang || '').trim().toUpperCase();
    const cust = code ? customerByCode.get(code) : undefined;
    if (!cust) return inv;

    const tenKhang = inv.tenKhang.trim() || String(cust.customerName || '').trim();
    const dthoaiDvu = inv.dthoaiDvu.trim() || String(cust.phoneNumber || '').trim();
    const dchiKhang = inv.dchiKhang.trim() || String(cust.electricityUsageAddress || cust.address || '').trim();

    if (tenKhang === inv.tenKhang && dthoaiDvu === inv.dthoaiDvu && dchiKhang === inv.dchiKhang) {
      return inv;
    }

    return {
      ...inv,
      tenKhang,
      dthoaiDvu,
      dchiKhang,
    };
  });
}

export async function parseMonthlyInvoiceExcelFile(file: File): Promise<MonthlyInvoiceRecord[]> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });

  const preferredSheetName =
    workbook.SheetNames.find(name => {
      const lower = name.toLowerCase();
      return lower.includes('hóa đơn') || lower.includes('hoa don') || lower.includes('hđ tháng');
    }) || workbook.SheetNames[0];

  if (!preferredSheetName) {
    throw new Error('Không tìm thấy sheet dữ liệu trong file Hóa đơn tháng.');
  }

  const worksheet = workbook.Sheets[preferredSheetName];
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(worksheet, { header: 1, defval: '' });
  const records = buildMonthlyInvoicesFromMatrix(matrix);

  if (records.length === 0) {
    throw new Error('Không tìm thấy dữ liệu hóa đơn hợp lệ (cột MA_KHANG, TEN_KHANG, DTHOAI_DVU) trong file Excel.');
  }

  return records;
}

export function groupInvoicesByNameAndPhone(
  invoices: MonthlyInvoiceRecord[],
  customers: Customer[] = []
): InvoiceCustomerGroup[] {
  const enrichedInvoices = enrichInvoicesWithCustomers(invoices, customers);

  const groupMap = new Map<
    string,
    {
      cfg: TrackedInvoiceCustomerConfig;
      invoices: MonthlyInvoiceRecord[];
      codeSet: Set<string>;
      phoneSet: Set<string>;
      missingCustomers: Customer[];
      totalAmount: number;
    }
  >();

  TRACKED_INVOICE_CUSTOMERS.forEach(cfg => {
    groupMap.set(cfg.key, {
      cfg,
      invoices: [],
      codeSet: new Set<string>(),
      phoneSet: new Set<string>(),
      missingCustomers: [],
      totalAmount: 0,
    });
  });

  const invoiceCodeSet = new Set<string>();

  enrichedInvoices.forEach(inv => {
    const cfg = matchTrackedInvoiceCustomer(inv.maKhang, inv.tenKhang);
    if (!cfg) return;

    const group = groupMap.get(cfg.key)!;
    const upperCode = String(inv.maKhang || '').trim().toUpperCase();
    const cleanPhone = String(inv.dthoaiDvu || '').trim();

    if (upperCode) {
      invoiceCodeSet.add(upperCode);
      group.codeSet.add(upperCode);
    }
    if (cleanPhone) {
      group.phoneSet.add(cleanPhone);
    }

    group.invoices.push(inv);
    group.totalAmount += inv.tienVcAmount;
  });

  if (customers.length > 0) {
    customers.forEach(c => {
      if (c.status === 'removed') return;
      const code = String(c.customerCode || '').trim().toUpperCase();
      if (!code || invoiceCodeSet.has(code)) return;

      const cfg = matchTrackedInvoiceCustomer(code, c.customerName);
      if (!cfg) return;

      const group = groupMap.get(cfg.key)!;
      group.missingCustomers.push(c);
      const cleanPhone = String(c.phoneNumber || '').trim();
      if (cleanPhone && group.phoneSet.size === 0) {
        group.phoneSet.add(cleanPhone);
      }
    });
  }

  return Array.from(groupMap.values())
    .map(g => {
      const phones = Array.from(g.phoneSet);
      const dthoaiDvu = phones.join(', ');
      let note: string | undefined;
      if (g.cfg.excludeCodes?.length) {
        note = `Trừ ${g.cfg.excludeCodes.length} mã: ${g.cfg.excludeCodes.join(', ')}`;
      } else if (g.cfg.includeCodes?.length) {
        note =
          g.cfg.includeCodes.length <= 6
            ? `Chỉ lấy ${g.cfg.includeCodes.length} mã: ${g.cfg.includeCodes.join(', ')}`
            : `Gồm ${g.cfg.includeCodes.length} mã đơn vị trực thuộc`;
      }

      return {
        id: g.cfg.id,
        key: g.cfg.key,
        tenKhang: g.cfg.displayName,
        dthoaiDvu,
        phones,
        displayTitle: `${g.cfg.id}. ${g.cfg.displayName} • ${dthoaiDvu || 'Chưa có SĐT'}`,
        invoices: g.invoices,
        uniqueCustomerCodes: Array.from(g.codeSet),
        missingCustomers: g.missingCustomers,
        totalAmount: g.totalAmount,
        note,
      };
    })
    .sort((a, b) => a.id - b.id);
}

export function compareInvoicesWithCustomers(
  invoices: MonthlyInvoiceRecord[],
  customers: Customer[]
): InvoiceComparisonResult {
  const activeCustomers = customers.filter(c => c.status !== 'removed');
  const trackedInvoices = filterTrackedMonthlyInvoices(invoices, customers);

  const invoiceCodeSet = new Set(
    trackedInvoices.map(i => String(i.maKhang || '').trim().toUpperCase()).filter(Boolean)
  );
  const totalCodeSet = new Set(
    activeCustomers.map(c => String(c.customerCode || '').trim().toUpperCase()).filter(Boolean)
  );

  const withInvoiceCustomers: Customer[] = [];
  const withoutInvoiceCustomers: Customer[] = [];
  const groupMatchedMissingCustomers: Customer[] = [];

  activeCustomers.forEach(c => {
    const code = String(c.customerCode || '').trim().toUpperCase();
    if (code && invoiceCodeSet.has(code)) {
      withInvoiceCustomers.push(c);
    } else {
      withoutInvoiceCustomers.push(c);
      if (matchTrackedInvoiceCustomer(code, c.customerName) !== null) {
        groupMatchedMissingCustomers.push(c);
      }
    }
  });

  const invoicesInTotal: MonthlyInvoiceRecord[] = [];
  const invoicesNotInTotal: MonthlyInvoiceRecord[] = [];

  trackedInvoices.forEach(inv => {
    const code = String(inv.maKhang || '').trim().toUpperCase();
    if (code && totalCodeSet.has(code)) {
      invoicesInTotal.push(inv);
    } else {
      invoicesNotInTotal.push(inv);
    }
  });

  return {
    trackedInvoices,
    withInvoiceCustomers,
    withoutInvoiceCustomers,
    groupMatchedMissingCustomers,
    invoicesInTotal,
    invoicesNotInTotal,
    totalUniqueInvoiceCodes: invoiceCodeSet.size,
  };
}

function mapCustomerMissingInvoiceRow(c: Customer, index: number) {
  return {
    STT: index + 1,
    'Mã đơn vị': c.unitCode,
    'Mã khách hàng': c.customerCode,
    'Tên khách hàng': c.customerName,
    'Số điện thoại': c.phoneNumber,
    'Địa chỉ SD điện': c.electricityUsageAddress || c.address || '',
    'Mã sổ ghi điện': c.bookCode,
    'Mã trạm': c.stationCode,
    'Số thiết bị': c.deviceNumber,
    'Chuỗi giá': c.priceString,
    'Trạng thái hóa đơn': 'Không có hóa đơn tháng',
  };
}

function sanitizeFileName(name: string): string {
  return String(name || 'XuatDuLieu').replace(/[\/\\?%*:|"<>]/g, '-').slice(0, 120);
}

const A4_LANDSCAPE_MARGINS: XLSX.MarginInfo = {
  left: 0.3,
  right: 0.3,
  top: 0.35,
  bottom: 0.35,
  header: 0.2,
  footer: 0.2,
};

function applyA4LandscapeSheetDefaults(ws: XLSX.WorkSheet, colWidths?: number[]): XLSX.WorkSheet {
  ws['!margins'] = { ...A4_LANDSCAPE_MARGINS };
  if (colWidths && colWidths.length > 0) {
    ws['!cols'] = colWidths.map(wch => ({ wch }));
  }
  return ws;
}

function patchWorksheetXmlForA4Landscape(xml: string): string {
  let updated = xml;

  // 1. Enable fitToPage inside <sheetPr> (immediately after <worksheet ...>)
  if (/<sheetPr\b[^>]*>/.test(updated)) {
    if (!/<pageSetUpPr\b/.test(updated)) {
      updated = updated.replace(/(<sheetPr\b[^>]*>)/, '$1<pageSetUpPr fitToPage="1"/>');
    } else {
      updated = updated.replace(/<pageSetUpPr\b[^>]*\/>/, '<pageSetUpPr fitToPage="1"/>');
    }
  } else {
    updated = updated.replace(/(<worksheet\b[^>]*>)/, '$1<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>');
  }

  // 2. Ensure <pageMargins .../> exists before adding printOptions & pageSetup
  const defaultMarginsTag = '<pageMargins left="0.3" right="0.3" top="0.35" bottom="0.35" header="0.2" footer="0.2"/>';
  if (!/<pageMargins\b[^>]*\/>/.test(updated)) {
    if (/<ignoredErrors\b/.test(updated)) {
      updated = updated.replace(/(<ignoredErrors\b)/, `${defaultMarginsTag}$1`);
    } else {
      updated = updated.replace('</worksheet>', `${defaultMarginsTag}</worksheet>`);
    }
  }

  // 3. Insert <printOptions gridLines="1" horizontalCentered="1"/> right before <pageMargins .../>
  const printOptionsTag = '<printOptions gridLines="1" horizontalCentered="1"/>';
  if (/<printOptions\b[^>]*\/>/.test(updated)) {
    updated = updated.replace(/<printOptions\b[^>]*\/>/, printOptionsTag);
  } else {
    updated = updated.replace(/(<pageMargins\b[^>]*\/>)/, `${printOptionsTag}$1`);
  }

  // 4. Insert <pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/> right after <pageMargins .../>
  // paperSize="9" => A4 (297mm x 210mm), orientation="landscape" => ngang, fitToWidth="1" => vừa 1 trang ngang, fitToHeight="0" => tự ngắt trang dọc
  const pageSetupTag = '<pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/>';
  if (/<pageSetup\b[^>]*\/>/.test(updated)) {
    updated = updated.replace(/<pageSetup\b[^>]*\/>/, pageSetupTag);
  } else {
    updated = updated.replace(/(<pageMargins\b[^>]*\/>)/, `$1${pageSetupTag}`);
  }

  return updated;
}

function patchWorkbookXmlPrintTitles(
  xml: string,
  sheetIndex: number,
  sheetName: string,
  headerRowRange: string
): string {
  const safeSheetName = sheetName.replace(/'/g, "''");
  const definedNameTag = `<definedName name="_xlnm.Print_Titles" localSheetId="${sheetIndex}">'${safeSheetName}'!${headerRowRange}</definedName>`;

  if (/<definedNames\b[^>]*>/.test(xml)) {
    return xml.replace(/(<definedNames\b[^>]*>)/, `$1${definedNameTag}`);
  }
  return xml.replace('</sheets>', `</sheets><definedNames>${definedNameTag}</definedNames>`);
}

async function writeWorkbookAsA4Landscape(
  wb: XLSX.WorkBook,
  fileName: string
): Promise<void> {
  const rawArrayBuffer = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  const zip = await JSZip.loadAsync(rawArrayBuffer);

  // Configure every worksheet XML for A4 Landscape + Fit 1 page wide
  const worksheetPaths = Object.keys(zip.files).filter(
    path => /^xl\/worksheets\/sheet\d+\.xml$/i.test(path) && !zip.files[path].dir
  );
  await Promise.all(
    worksheetPaths.map(async path => {
      const xml = await zip.files[path].async('string');
      zip.file(path, patchWorksheetXmlForA4Landscape(xml));
    })
  );

  // Repeat Row 4 header on every printed page for HoaDonThang sheet
  const hoaDonThangIndex = wb.SheetNames.indexOf('HoaDonThang');
  const workbookFile = zip.file('xl/workbook.xml');
  if (hoaDonThangIndex >= 0 && workbookFile) {
    const workbookXml = await workbookFile.async('string');
    zip.file(
      'xl/workbook.xml',
      patchWorkbookXmlPrintTitles(workbookXml, hoaDonThangIndex, 'HoaDonThang', '$4:$4')
    );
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

function buildHoaDonThangSheet(
  invoices: MonthlyInvoiceRecord[],
  customerTitle?: string
): XLSX.WorkSheet {
  const uniqueNames = Array.from(
    new Set(invoices.map(inv => String(inv.tenKhang || '').trim()).filter(Boolean))
  );
  const resolvedTitle =
    customerTitle?.trim() ||
    (uniqueNames.length === 1 ? uniqueNames[0] : 'Tổng hợp Khách hàng gửi Hóa đơn');
  const totalAmount = invoices.reduce((sum, inv) => sum + inv.tienVcAmount, 0);

  const aoa: (string | number)[][] = [
    ['TEN_KHANG', resolvedTitle, '', '', '', '', '', '', ''],
    ['Tổng số tiền', totalAmount, `${invoices.length} hóa đơn`, '', '', '', '', '', ''],
    ['', '', '', '', '', '', '', '', ''],
    ['MA_KHANG', 'MA_KHTT', 'TEN_KHANG', 'DCHI_KHANG', 'TIEN_VC', 'NGAY_PHANH', 'SO_SERY', 'KIHIEU_SERY', 'DTHOAI_DVU'],
    ...invoices.map(inv => [
      inv.maKhang,
      inv.maKhtt,
      inv.tenKhang,
      inv.dchiKhang,
      inv.tienVcAmount,
      inv.ngayPhanh,
      inv.soSery,
      inv.kiHieuSery,
      inv.dthoaiDvu,
    ]),
    ['', '', 'TỔNG CỘNG', `${invoices.length} hóa đơn`, totalAmount, '', '', '', ''],
  ];

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!merges'] = [{ s: { r: 0, c: 1 }, e: { r: 0, c: 8 } }];
  applyA4LandscapeSheetDefaults(ws, [16, 18, 36, 44, 16, 13, 12, 14, 15]);

  // Format numeric currency cells (B2, E5..E(4+N), and bottom total E(5+N))
  if (ws['B2']) ws['B2'].z = '#,##0';
  const firstDataRow = 5;
  const lastRow = 4 + invoices.length + 1;
  for (let r = firstDataRow; r <= lastRow; r++) {
    const cellAddr = `E${r}`;
    if (ws[cellAddr] && ws[cellAddr].t === 'n') {
      ws[cellAddr].z = '#,##0';
    }
  }

  return ws;
}

export async function exportInvoicesAsHoaDonThangExcel(
  invoices: MonthlyInvoiceRecord[],
  fileName = 'HoaDonThang',
  customerTitle?: string
): Promise<void> {
  if (!invoices || invoices.length === 0) return;
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, buildHoaDonThangSheet(invoices, customerTitle), 'HoaDonThang');
  await writeWorkbookAsA4Landscape(wb, fileName);
}

export async function exportCustomersWithoutInvoiceExcel(
  customersWithoutInvoice: Customer[],
  fileName = 'DanhSach_KhachHang_KhongCoHoaDon'
): Promise<void> {
  if (!customersWithoutInvoice || customersWithoutInvoice.length === 0) return;
  const rows = customersWithoutInvoice.map(mapCustomerMissingInvoiceRow);
  const ws = applyA4LandscapeSheetDefaults(
    XLSX.utils.json_to_sheet(rows),
    [6, 12, 16, 30, 14, 34, 14, 12, 14, 14, 20]
  );
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'KhongCoHoaDon');
  await writeWorkbookAsA4Landscape(wb, fileName);
}

export async function exportFullInvoiceComparisonExcel(
  invoices: MonthlyInvoiceRecord[],
  customers: Customer[]
): Promise<void> {
  const trackedInvoices = filterTrackedMonthlyInvoices(invoices, customers);
  if (trackedInvoices.length === 0) return;
  const groups = groupInvoicesByNameAndPhone(trackedInvoices, customers);
  const comparison = compareInvoicesWithCustomers(trackedInvoices, customers);

  const groupRows = groups.map(g => ({
    STT: g.id,
    'Tên khách hàng': g.tenKhang,
    'Số điện thoại': g.dthoaiDvu || 'Chưa có SĐT',
    'Số lượng hóa đơn': g.invoices.length,
    'Số mã KH có hóa đơn': g.uniqueCustomerCodes.length,
    'Số mã thuộc ĐV chưa có HĐ': g.missingCustomers.length,
    'Tổng tiền (TIEN_VC)': g.totalAmount,
    'Danh sách mã KH có HĐ': g.uniqueCustomerCodes.join(', '),
    'Mã KH thuộc ĐV chưa có HĐ': g.missingCustomers.map(c => c.customerCode).join(', '),
    'Ghi chú quy tắc': g.note || '',
  }));

  const summarySheet = applyA4LandscapeSheetDefaults(
    XLSX.utils.json_to_sheet(groupRows),
    [6, 34, 16, 13, 13, 14, 18, 28, 24, 22]
  );
  for (let r = 2; r <= groupRows.length + 1; r++) {
    const addr = `G${r}`;
    if (summarySheet[addr] && summarySheet[addr].t === 'n') {
      summarySheet[addr].z = '#,##0';
    }
  }
  const missingSheetCols = [6, 12, 16, 30, 14, 34, 14, 12, 14, 14, 20];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, summarySheet, `ThongKe_${groups.length}_KhachHang`);
  XLSX.utils.book_append_sheet(
    wb,
    buildHoaDonThangSheet(trackedInvoices, `Tổng hợp ${groups.length} Khách hàng gửi Hóa đơn`),
    'HoaDonThang'
  );
  if (comparison.groupMatchedMissingCustomers.length > 0) {
    XLSX.utils.book_append_sheet(
      wb,
      applyA4LandscapeSheetDefaults(
        XLSX.utils.json_to_sheet(comparison.groupMatchedMissingCustomers.map(mapCustomerMissingInvoiceRow)),
        missingSheetCols
      ),
      `Nhom${groups.length}KH_ChuaCoHD`
    );
  }
  XLSX.utils.book_append_sheet(
    wb,
    applyA4LandscapeSheetDefaults(
      XLSX.utils.json_to_sheet(comparison.withoutInvoiceCustomers.map(mapCustomerMissingInvoiceRow)),
      missingSheetCols
    ),
    'KH_KhongCoHoaDon'
  );
  XLSX.utils.book_append_sheet(
    wb,
    applyA4LandscapeSheetDefaults(
      XLSX.utils.json_to_sheet(
        comparison.withInvoiceCustomers.map((c, idx) => ({
          ...mapCustomerMissingInvoiceRow(c, idx),
          'Trạng thái hóa đơn': 'Có hóa đơn tháng',
        }))
      ),
      missingSheetCols
    ),
    'KH_CoHoaDon'
  );

  await writeWorkbookAsA4Landscape(wb, 'ThongKe_KhachHang_Gui_HoaDon_Thang');
}
