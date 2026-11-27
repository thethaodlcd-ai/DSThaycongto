import * as XLSX from 'xlsx';
import { ContractSigningInfo, Customer } from '../types/customer';
import { classifyCustomerType, isShbtCustomer } from './customerClassification';

export function isPB1508Customer(c: Customer): boolean {
  return String(c.customerCode || '').trim().toUpperCase().includes('PB1508');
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

export function buildContractSigningMapFromMatrix(matrix: unknown[][]): Map<string, ContractSigningInfo> {
  const map = new Map<string, ContractSigningInfo>();
  if (!matrix || matrix.length === 0) return map;

  let headerRowIdx = 0;
  for (let i = 0; i < Math.min(matrix.length, 5); i++) {
    const row = matrix[i] || [];
    const hasMaKhang = row.some(cell => {
      const s = normalizeHeader(cell);
      return s.includes('MA_KHANG') || s.includes('MÃ_KHÁCH_HÀNG') || s.includes('MA_HDONG');
    });
    if (hasMaKhang) {
      headerRowIdx = i;
      break;
    }
  }

  const headers = (matrix[headerRowIdx] || []).map(normalizeHeader);
  const idxMaKhang = findHeaderCol(headers, ['MA_KHANG', 'MÃ_KHÁCH_HÀNG']);
  if (idxMaKhang === -1) return map;

  const idxTenKhang = findHeaderCol(headers, ['TEN_KHANG']);
  const idxTenKhangOld = findHeaderCol(headers, ['TEN_KHANG_OLD']);
  const idxMaSogcsOld = findHeaderCol(headers, ['MA_SOGCS_OLD']);
  const idxMaSogcs = findHeaderCol(headers, ['MA_SOGCS']);
  const idxNgayTly = findHeaderCol(headers, ['NGAY_TLY']);
  const idxNgayHluc = findHeaderCol(headers, ['NGAY_HLUC']);
  const idxMaHdongTly = findHeaderCol(headers, ['MA_HDONG_TLY']);
  const idxMaHdongMoi = findHeaderCol(headers, ['MA_HDONG_MOI']);
  const idxMaLdo = findHeaderCol(headers, ['MA_LDO']);
  const idxChuoiGia = findHeaderCol(headers, ['CHUOI_GIA']);
  const idxChuoiGiaOld = findHeaderCol(headers, ['CHUOI_GIA_OLD']);

  for (let r = headerRowIdx + 1; r < matrix.length; r++) {
    const row = matrix[r] || [];
    const maKhang = String(row[idxMaKhang] || '').trim().toUpperCase();
    if (!maKhang || !maKhang.includes('PB1508')) continue;

    const getVal = (idx: number) => (idx >= 0 ? String(row[idx] ?? '').trim() : '');

    map.set(maKhang, {
      isSigned: true,
      maHdongTly: getVal(idxMaHdongTly),
      maHdongMoi: getVal(idxMaHdongMoi),
      ngayTly: getVal(idxNgayTly),
      ngayHluc: getVal(idxNgayHluc),
      maLdo: getVal(idxMaLdo),
      maSogcsOld: getVal(idxMaSogcsOld),
      maSogcsNew: getVal(idxMaSogcs),
      tenKhangOld: getVal(idxTenKhangOld),
      tenKhangNew: getVal(idxTenKhang),
      chuoiGiaOld: getVal(idxChuoiGiaOld),
      chuoiGiaNew: getVal(idxChuoiGia),
    });
  }

  return map;
}

export async function parseContractSigningExcelFile(file: File): Promise<Map<string, ContractSigningInfo>> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });

  const preferredSheetName =
    workbook.SheetNames.find(name => {
      const lower = name.toLowerCase();
      return lower.includes('ký hợp đồng') || lower.includes('hợp đồng lại') || lower.includes('ky hop dong');
    }) || workbook.SheetNames[0];

  if (!preferredSheetName) {
    throw new Error('Không tìm thấy sheet dữ liệu trong file đã chọn.');
  }

  const worksheet = workbook.Sheets[preferredSheetName];
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(worksheet, { header: 1, defval: '' });
  const map = buildContractSigningMapFromMatrix(matrix);

  if (map.size === 0) {
    throw new Error('Không tìm thấy dữ liệu khách hàng mã PB1508 (cột MA_KHANG) trong file Excel.');
  }

  return map;
}

function mapCustomerToExcelRow(c: Customer, index: number) {
  const isShbt = isShbtCustomer(c);
  const cs = c.contractSigning;
  return {
    'STT': index + 1,
    'Mã đơn vị': c.unitCode,
    'Mã khách hàng': c.customerCode,
    'Tên khách hàng': c.customerName,
    'Địa chỉ SD điện': c.electricityUsageAddress || c.address || '',
    'Số điện thoại': c.phoneNumber,
    'Mã sổ ghi điện': c.bookCode,
    'Mã trạm': c.stationCode,
    'Chuỗi giá': c.priceString,
    'Nhóm khách hàng': isShbt ? 'Sinh hoạt (SHBT)' : 'Ngoài sinh hoạt',
    'Loại khách hàng': classifyCustomerType(c.priceString),
    'Trạng thái ký HĐ lại': cs?.isSigned ? 'Đã ký Hợp đồng lại' : 'Chưa ký Hợp đồng lại',
    'Mã lý do (MA_LDO)': cs?.maLdo || '',
    'Mã HĐ mới (MA_HDONG_MOI)': cs?.maHdongMoi || '',
    'Mã HĐ thanh lý (MA_HDONG_TLY)': cs?.maHdongTly || '',
    'Ngày hiệu lực (NGAY_HLUC)': cs?.ngayHluc || '',
    'Ngày thanh lý (NGAY_TLY)': cs?.ngayTly || '',
    'Mã sổ GCS cũ': cs?.maSogcsOld || '',
    'Mã sổ GCS mới': cs?.maSogcsNew || '',
    'Chuỗi giá cũ': cs?.chuoiGiaOld || '',
    'Chuỗi giá mới': cs?.chuoiGiaNew || '',
  };
}

export function exportContractSigningToExcel(pb1508Customers: Customer[]) {
  if (!pb1508Customers || pb1508Customers.length === 0) return;

  const signed = pb1508Customers.filter(c => c.contractSigning?.isSigned);
  const unsigned = pb1508Customers.filter(c => !c.contractSigning?.isSigned);
  const unsignedShbt = unsigned.filter(isShbtCustomer);
  const unsignedNonShbt = unsigned.filter(c => !isShbtCustomer(c));

  const reasonCounts = new Map<string, number>();
  signed.forEach(c => {
    const r = c.contractSigning?.maLdo || 'Khác';
    reasonCounts.set(r, (reasonCounts.get(r) || 0) + 1);
  });

  const total = pb1508Customers.length || 1;
  const summaryRows: Array<Record<string, string | number>> = [
    {
      'Hạng mục': 'Tổng khách hàng mã PB1508 (Danh sách tổng)',
      'Số lượng': pb1508Customers.length,
      'Tỷ lệ (%)': '100.0%',
    },
    {
      'Hạng mục': 'Đã ký Hợp đồng lại',
      'Số lượng': signed.length,
      'Tỷ lệ (%)': `${((signed.length / total) * 100).toFixed(1)}%`,
    },
    {
      'Hạng mục': 'Chưa ký Hợp đồng lại',
      'Số lượng': unsigned.length,
      'Tỷ lệ (%)': `${((unsigned.length / total) * 100).toFixed(1)}%`,
    },
    {
      'Hạng mục': '  - Chưa ký: Khách hàng Sinh hoạt (SHBT)',
      'Số lượng': unsignedShbt.length,
      'Tỷ lệ (%)': `${((unsignedShbt.length / (unsigned.length || 1)) * 100).toFixed(1)}% trên nhóm chưa ký`,
    },
    {
      'Hạng mục': '  - Chưa ký: Khách hàng ngoài sinh hoạt',
      'Số lượng': unsignedNonShbt.length,
      'Tỷ lệ (%)': `${((unsignedNonShbt.length / (unsigned.length || 1)) * 100).toFixed(1)}% trên nhóm chưa ký`,
    },
  ];

  Array.from(reasonCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .forEach(([reason, count]) => {
      summaryRows.push({
        'Hạng mục': `  - Đã ký theo lý do: ${reason}`,
        'Số lượng': count,
        'Tỷ lệ (%)': `${((count / (signed.length || 1)) * 100).toFixed(1)}% trên nhóm đã ký`,
      });
    });

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summaryRows), 'ThongKe_KyHopDong');
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(signed.map(mapCustomerToExcelRow)),
    'PB1508_Da_Ky_HD'
  );
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(unsigned.map(mapCustomerToExcelRow)),
    'PB1508_Chua_Ky_HD'
  );
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(unsignedShbt.map(mapCustomerToExcelRow)),
    'ChuaKy_SinhHoat_SHBT'
  );
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(unsignedNonShbt.map(mapCustomerToExcelRow)),
    'ChuaKy_Ngoai_SinhHoat'
  );

  XLSX.writeFile(wb, 'ThongKe_KyHopDong_PB1508.xlsx');
}
