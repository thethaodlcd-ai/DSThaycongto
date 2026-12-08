import { useMemo, useRef, useState, type ChangeEvent } from 'react';
import { Customer } from '../types/customer';
import { Users, Book, Building2, AlertTriangle, Zap, Activity, Box, GitCompare, FileText, Settings2, CalendarClock, FileEdit, Trash2, PlusCircle, Shapes, FileCheck2, Upload, Download, RotateCcw, Receipt, Phone, Search } from 'lucide-react';
import { isExpiringSoonOrOverdue, isTargetYear } from '../utils/dateHelpers';
import { exportContractSigningToExcel, isPB1508Customer, summarizeContractAssignees } from '../utils/contractSigningUtils';
import { classifyCustomerType, CustomerTypeLabel, isShbtCustomer, MAIN_CUSTOMER_TYPE_LABELS } from '../utils/customerClassification';
import {
  compareInvoicesWithCustomers,
  exportCustomersWithoutInvoiceExcel,
  exportFullInvoiceComparisonExcel,
  exportInvoicesAsHoaDonThangExcel,
  groupInvoicesByNameAndPhone,
  MonthlyInvoiceRecord,
} from '../utils/invoiceUtils';
import { INVOICE_CAT_ALL, INVOICE_CAT_GROUP_MISSING, INVOICE_CAT_WITH, INVOICE_CAT_WITHOUT } from './MonthlyInvoicesDetails';
import {
  compareShbtWithProduction12,
  exportShbtProduction12Excel,
  Production12Dataset,
  SHBT_HIGH_PRODUCTION_THRESHOLD,
} from '../utils/production12Utils';
import {
  PROD12_CAT_ALL_SHBT,
  PROD12_CAT_MISSING,
  PROD12_CAT_OVER400,
  PROD12_CAT_UNDER400,
  PROD12_MONTH_PREFIX,
} from './Production12Details';

interface OverviewProps {
  customers: Customer[];
  monthlyInvoices?: MonthlyInvoiceRecord[];
  production12Data?: Production12Dataset | null;
  sourcePointStationCodes?: Set<string>;
  onNavigate: (
    mode: 'all' | 'books' | 'stations' | 'overdue' | 'phase1' | 'phase3' | 'types' | 'tiRatios' | 'notesAndSolar' | 'phase1Direct' | 'phase1Indirect' | 'phase3Direct' | 'phase3Indirect' | 'periodic2026' | 'changedCustomers' | 'removedCustomers' | 'newCustomers' | 'customerTypes' | 'customersWithPE' | 'contractSigning' | 'monthlyInvoices' | 'production12',
    initialCategory?: string
  ) => void;
  onImportContractFile?: (file: File) => Promise<void>;
  onResetContractFile?: () => void;
  contractFileName?: string | null;
  onImportAssigneeFile?: (file: File) => Promise<void>;
  onResetAssigneeFile?: () => void;
  assigneeFileName?: string | null;
  onImportMonthlyInvoiceFile?: (file: File) => Promise<void>;
  onResetMonthlyInvoiceFile?: () => void;
  invoiceFileName?: string | null;
  onImportProduction12File?: (file: File) => Promise<void>;
  onResetProduction12File?: () => void;
  production12FileName?: string | null;
}

export function Overview({
  customers,
  monthlyInvoices = [],
  production12Data = null,
  sourcePointStationCodes,
  onNavigate,
  onImportContractFile,
  onResetContractFile,
  contractFileName,
  onImportAssigneeFile,
  onResetAssigneeFile,
  assigneeFileName,
  onImportMonthlyInvoiceFile,
  onResetMonthlyInvoiceFile,
  invoiceFileName,
  onImportProduction12File,
  onResetProduction12File,
  production12FileName,
}: OverviewProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const assigneeFileInputRef = useRef<HTMLInputElement>(null);
  const invoiceFileInputRef = useRef<HTMLInputElement>(null);
  const production12FileInputRef = useRef<HTMLInputElement>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [invoiceImportError, setInvoiceImportError] = useState<string | null>(null);
  const [production12ImportError, setProduction12ImportError] = useState<string | null>(null);
  const [isImporting, setIsImporting] = useState(false);
  const [isImportingAssignee, setIsImportingAssignee] = useState(false);
  const [isImportingInvoice, setIsImportingInvoice] = useState(false);
  const [isImportingProduction12, setIsImportingProduction12] = useState(false);
  const [invoiceGroupQuery, setInvoiceGroupQuery] = useState('');
  const [production12Query, setProduction12Query] = useState('');
  const [production12OnlyOver400, setProduction12OnlyOver400] = useState(true);

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !onImportContractFile) return;

    setImportError(null);
    setIsImporting(true);
    try {
      await onImportContractFile(file);
    } catch (err: any) {
      setImportError(err?.message || 'Không thể đọc file Excel hợp đồng.');
    } finally {
      setIsImporting(false);
    }
  };

  const handleAssigneeFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !onImportAssigneeFile) return;

    setImportError(null);
    setIsImportingAssignee(true);
    try {
      await onImportAssigneeFile(file);
    } catch (err: any) {
      setImportError(err?.message || 'Không thể đọc file Excel Giao lấy giấy tờ.');
    } finally {
      setIsImportingAssignee(false);
    }
  };

  const handleInvoiceFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !onImportMonthlyInvoiceFile) return;

    setInvoiceImportError(null);
    setIsImportingInvoice(true);
    try {
      await onImportMonthlyInvoiceFile(file);
    } catch (err: any) {
      setInvoiceImportError(err?.message || 'Không thể đọc file Excel Hóa đơn tháng.');
    } finally {
      setIsImportingInvoice(false);
    }
  };

  const handleProduction12FileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !onImportProduction12File) return;

    setProduction12ImportError(null);
    setIsImportingProduction12(true);
    try {
      await onImportProduction12File(file);
    } catch (err: any) {
      setProduction12ImportError(err?.message || 'Không thể đọc file Excel Sản lượng 12.');
    } finally {
      setIsImportingProduction12(false);
    }
  };

  const stats = useMemo(() => {
    const currentCustomers = customers.filter(c => c.status !== 'removed');
    
    const uniqueBooks = new Set(currentCustomers.map(c => c.bookCode).filter(Boolean));
    const uniqueStations = new Set(currentCustomers.map(c => String(c.stationCode || '').trim()).filter(Boolean));
    const matchedSourceStationsCount = sourcePointStationCodes
      ? Array.from(uniqueStations).filter(st => sourcePointStationCodes.has(st)).length
      : 0;
    const uniqueTypes = new Set(currentCustomers.map(c => c.typeCode).filter(Boolean));
    const uniqueTiRatios = new Set(currentCustomers.map(c => c.tiRatio).filter(Boolean));
    
    // Thống kê quá hạn thay / có ghi chú, NLMT
    const notesAndSolarCustomers = currentCustomers.filter(c => c.notes?.trim() || c.solarPower?.trim());
    const notesAndSolarCount = notesAndSolarCustomers.length;
    const totalSolarPower = notesAndSolarCustomers.reduce((sum, c) => {
      const power = parseFloat(c.solarPower?.replace(',', '.') || '0');
      return sum + (isNaN(power) ? 0 : power);
    }, 0);

    const overdueCount = currentCustomers.filter(c => isExpiringSoonOrOverdue(c.inspectionExpiry)).length;
    const periodic2026Count = currentCustomers.filter(c => isTargetYear(c.inspectionExpiry, 2026)).length;
    const changedCount = currentCustomers.filter(c => c.changes && Object.keys(c.changes).length > 0).length;
    
    // Status counts
    const removedCount = customers.filter(c => c.status === 'removed').length;
    const newCount = currentCustomers.filter(c => c.status === 'new').length;
    
    // Types counts by priceString using mutually exclusive classification
    let shbtCount = 0;
    let cqbvCount = 0;
    let cqhcCount = 0;
    let kddvCount = 0;
    let sxbtCount = 0;
    let mixedCount = 0;
    let otherCount = 0;

    currentCustomers.forEach(c => {
      const p = c.priceString || '';
      const hasSHBT = p.includes('SHBT');
      const hasCQBV = p.includes('CQBV');
      const hasCQHC = p.includes('CQHC');
      const hasKDDV = p.includes('KDDV');
      const hasSXBT = p.includes('SXBT');
      
      const matchCount = [hasSHBT, hasCQBV, hasCQHC, hasKDDV, hasSXBT].filter(Boolean).length;
      
      if (matchCount > 1) {
        mixedCount++;
      } else if (matchCount === 0) {
        otherCount++;
      } else {
        if (hasSHBT) shbtCount++;
        else if (hasCQBV) cqbvCount++;
        else if (hasCQHC) cqhcCount++;
        else if (hasKDDV) kddvCount++;
        else if (hasSXBT) sxbtCount++;
      }
    });
    
    // Pha cơ bản
    const phase1Count = currentCustomers.filter(c => String(c.phases).includes('1')).length;
    const phase3Count = currentCustomers.filter(c => String(c.phases).includes('3')).length;

    // Phân loại chi tiết pha & trực tiếp/gián tiếp
    const phase1Direct = currentCustomers.filter(c => String(c.phases).includes('1') && String(c.directIndirectType).toLowerCase().includes('trực tiếp')).length;
    const phase1Indirect = currentCustomers.filter(c => String(c.phases).includes('1') && String(c.directIndirectType).toLowerCase().includes('gián tiếp')).length;
    
    const phase3Direct = currentCustomers.filter(c => String(c.phases).includes('3') && String(c.directIndirectType).toLowerCase().includes('trực tiếp')).length;
    const phase3Indirect = currentCustomers.filter(c => String(c.phases).includes('3') && String(c.directIndirectType).toLowerCase().includes('gián tiếp')).length;

    const peCustomers = currentCustomers.filter(c => c.customerCode?.includes('PE'));
    const peCount = peCustomers.length;
    const peTypeCounts: Record<CustomerTypeLabel, number> = {
      'Sinh hoạt (SHBT)': 0,
      'Bệnh viện - Trường học (CQBV)': 0,
      'Cơ quan hành chính (CQHC)': 0,
      'Kinh doanh (KDDV)': 0,
      'Sản xuất (SXBT)': 0,
      'Nhiều loại giá (Hỗn hợp)': 0,
      'Khác': 0,
    };
    peCustomers.forEach(c => {
      peTypeCounts[classifyCustomerType(c.priceString)]++;
    });

    // Ký hợp đồng lại (chỉ lấy khách hàng có mã PB1508)
    const pb1508Customers = currentCustomers.filter(isPB1508Customer);
    const pb1508SignedList = pb1508Customers.filter(c => c.contractSigning?.isSigned);
    const pb1508UnsignedList = pb1508Customers.filter(c => !c.contractSigning?.isSigned);
    const pb1508UnsignedShbtList = pb1508UnsignedList.filter(isShbtCustomer);
    const pb1508UnsignedNonShbtList = pb1508UnsignedList.filter(c => !isShbtCustomer(c));

    const pb1508ReasonMap = new Map<string, number>();
    pb1508SignedList.forEach(c => {
      const reason = c.contractSigning?.maLdo || 'Khác';
      pb1508ReasonMap.set(reason, (pb1508ReasonMap.get(reason) || 0) + 1);
    });
    const pb1508ReasonCounts = Array.from(pb1508ReasonMap.entries()).sort((a, b) => b[1] - a[1]);
    const pb1508AssigneeStats = summarizeContractAssignees(pb1508Customers);

    const invoiceGroups = groupInvoicesByNameAndPhone(monthlyInvoices, customers);
    const invoiceComparison = compareInvoicesWithCustomers(monthlyInvoices, customers);
    const totalInvoiceAmount = invoiceComparison.trackedInvoices.reduce((sum, inv) => sum + inv.tienVcAmount, 0);
    const production12Stats = compareShbtWithProduction12(production12Data, customers);

    return {
      totalCustomers: currentCustomers.length,
      totalBooks: uniqueBooks.size,
      totalStations: uniqueStations.size,
      matchedSourceStationsCount,
      totalTypes: uniqueTypes.size,
      totalTiRatios: uniqueTiRatios.size,
      notesAndSolarCount,
      totalSolarPower,
      overdueCount,
      periodic2026Count,
      changedCount,
      removedCount,
      newCount,
      shbtCount,
      cqbvCount,
      cqhcCount,
      kddvCount,
      sxbtCount,
      mixedCount,
      otherCount,
      phase1Count,
      phase3Count,
      phase1Direct,
      phase1Indirect,
      phase3Direct,
      phase3Indirect,
      peCount,
      peTypeCounts,
      pb1508Customers,
      pb1508Total: pb1508Customers.length,
      pb1508Signed: pb1508SignedList.length,
      pb1508Unsigned: pb1508UnsignedList.length,
      pb1508UnsignedShbt: pb1508UnsignedShbtList.length,
      pb1508UnsignedNonShbt: pb1508UnsignedNonShbtList.length,
      pb1508ReasonCounts,
      pb1508AssigneeStats,
      invoiceGroups,
      invoiceComparison,
      totalInvoiceAmount,
      production12Stats,
    };
  }, [customers, sourcePointStationCodes, monthlyInvoices, production12Data]);

  const filteredInvoiceGroups = useMemo(() => {
    const q = invoiceGroupQuery.trim().toLowerCase();
    if (!q) return stats.invoiceGroups;
    return stats.invoiceGroups.filter(
      g =>
        g.tenKhang.toLowerCase().includes(q) ||
        g.dthoaiDvu.toLowerCase().includes(q) ||
        g.uniqueCustomerCodes.some(c => c.toLowerCase().includes(q)) ||
        g.missingCustomers.some(c => c.customerCode.toLowerCase().includes(q))
    );
  }, [stats.invoiceGroups, invoiceGroupQuery]);

  const filteredProduction12Rows = useMemo(() => {
    const base = production12OnlyOver400
      ? stats.production12Stats.over400Rows
      : stats.production12Stats.matchedShbtRows;
    const q = production12Query.trim().toLowerCase();
    if (!q) return base;
    return base.filter(({ record, customer }) => {
      return (
        record.maKhang.toLowerCase().includes(q) ||
        record.tenKhang.toLowerCase().includes(q) ||
        record.diachiCto.toLowerCase().includes(q) ||
        record.maTram.toLowerCase().includes(q) ||
        record.maSogcs.toLowerCase().includes(q) ||
        customer.phoneNumber.toLowerCase().includes(q)
      );
    });
  }, [stats.production12Stats, production12OnlyOver400, production12Query]);

  return (
    <div className="flex-1 overflow-y-auto bg-slate-50 p-8">
      <div className="max-w-5xl mx-auto space-y-6">
        <div>
          <h2 className="text-2xl font-black text-slate-900">Tổng quan hệ thống</h2>
          <p className="text-sm text-slate-500 mt-1 font-medium">Thông tin thống kê từ danh sách cập nhật.</p>
        </div>
        
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          <StatCard
            icon={Users}
            title="Tổng số khách hàng"
            value={stats.totalCustomers}
            onClick={() => onNavigate('all')}
          />
          <StatCard
            icon={Book}
            title="Số lượng mã sổ"
            value={stats.totalBooks}
            onClick={() => onNavigate('books')}
          />
          <StatCard
            icon={Building2}
            title="Số lượng trạm"
            value={stats.totalStations}
            subtitle={stats.matchedSourceStationsCount > 0 ? `Có điểm đo đầu nguồn: ${stats.matchedSourceStationsCount} trạm` : undefined}
            onClick={() => onNavigate('stations')}
          />
          <StatCard
            icon={AlertTriangle}
            title="QUÁ HẠN KIỂN ĐINH (%)"
            value={stats.overdueCount}
            subtitle={`Chiếm ${((stats.overdueCount / (stats.periodic2026Count || 1)) * 100).toFixed(1)}% so với Tổng Thay ĐK 2026`}
            onClick={() => onNavigate('overdue')}
            highlight
          />
          <StatCard
            icon={CalendarClock}
            title="Thay định kỳ 2026"
            value={stats.periodic2026Count}
            onClick={() => onNavigate('periodic2026')}
            highlight
          />
          <StatCard
            icon={Zap}
            title="Khách hàng có PE"
            value={stats.peCount}
            onClick={() => onNavigate('customersWithPE')}
            highlight
          />
          <StatCard
            icon={FileEdit}
            title="Khách hàng có thay đổi"
            value={stats.changedCount}
            onClick={() => onNavigate('changedCustomers')}
            highlight
          />
          <StatCard
            icon={Trash2}
            title="Khách hàng thanh lý"
            value={stats.removedCount}
            onClick={() => onNavigate('removedCustomers')}
            highlight
          />
          <StatCard
            icon={PlusCircle}
            title="Khách hàng lắp mới"
            value={stats.newCount}
            onClick={() => onNavigate('newCustomers')}
            highlight
          />
          <StatCard
            icon={Shapes}
            title="Loại khách hàng"
            value={stats.shbtCount + stats.cqbvCount + stats.cqhcCount + stats.kddvCount + stats.sxbtCount + stats.mixedCount + stats.otherCount}
            onClick={() => onNavigate('customerTypes')}
          />
          <StatCard
            icon={Zap}
            title="Khách hàng 1 Pha"
            value={stats.phase1Count}
            onClick={() => onNavigate('phase1')}
          />
          <StatCard
            icon={Activity}
            title="Khách hàng 3 Pha"
            value={stats.phase3Count}
            onClick={() => onNavigate('phase3')}
          />
          <StatCard
            icon={Box}
            title="Chủng loại công tơ"
            value={stats.totalTypes}
            onClick={() => onNavigate('types')}
          />
          <StatCard
            icon={GitCompare}
            title="Tỷ số TI đấu"
            value={stats.totalTiRatios}
            onClick={() => onNavigate('tiRatios')}
          />
          <StatCard
            icon={FileText}
            title="Khách hàng NLMT"
            value={stats.notesAndSolarCount}
            subtitle={`Tổng công suất: ${stats.totalSolarPower.toLocaleString('vi-VN')} kWp`}
            onClick={() => onNavigate('notesAndSolar')}
            highlight
          />
          <StatCard
            icon={Zap}
            title="1 Pha Trực Tiếp"
            value={stats.phase1Direct}
            onClick={() => onNavigate('phase1Direct')}
          />
          <StatCard
            icon={Settings2}
            title="1 Pha Gián Tiếp"
            value={stats.phase1Indirect}
            onClick={() => onNavigate('phase1Indirect')}
          />
          <StatCard
            icon={Activity}
            title="3 Pha Trực Tiếp"
            value={stats.phase3Direct}
            onClick={() => onNavigate('phase3Direct')}
          />
          <StatCard
            icon={Settings2}
            title="3 Pha Gián Tiếp"
            value={stats.phase3Indirect}
            onClick={() => onNavigate('phase3Indirect')}
          />
          <StatCard
            icon={FileCheck2}
            title="KÝ HỢP ĐỒNG (PB1508)"
            value={stats.pb1508Signed}
            subtitle={`Đã ký: ${stats.pb1508Signed}/${stats.pb1508Total} • Chưa ký: ${stats.pb1508Unsigned}`}
            onClick={() => onNavigate('contractSigning')}
          />
          <StatCard
            icon={Receipt}
            title="Khách Hàng gửi Hóa đơn"
            value={stats.invoiceGroups.length}
            subtitle={`Có HĐ: ${stats.invoiceComparison.withInvoiceCustomers.length} • Chưa HĐ: ${stats.invoiceComparison.withoutInvoiceCustomers.length}`}
            onClick={() => onNavigate('monthlyInvoices', stats.invoiceGroups[0]?.key || INVOICE_CAT_ALL)}
          />
          <StatCard
            icon={Zap}
            title="SHBT Sản lượng > 400 kW"
            value={stats.production12Stats.over400Rows.length}
            highlight={stats.production12Stats.over400Rows.length > 0}
            subtitle={`SHBT: ${stats.production12Stats.matchedShbtRows.length}/${stats.production12Stats.totalShbtInList} • ${stats.production12Stats.over400CellCount} lượt tháng`}
            onClick={() => onNavigate('production12', PROD12_CAT_OVER400)}
          />
        </div>

        {/* Mục Khách hàng có PE chia theo loại khách hàng */}
        <section className="bg-white rounded-2xl border border-indigo-100 shadow-sm p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-red-50 border border-red-100 text-red-500 flex items-center justify-center shrink-0">
                <Zap className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base sm:text-lg font-black text-slate-900">
                  Khách hàng có PE theo loại khách hàng ({stats.peCount} KH)
                </h3>
                <p className="text-xs text-slate-500 mt-0.5 font-medium">
                  Phân loại toàn bộ khách hàng có mã PE theo chuỗi giá sử dụng điện.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('customersWithPE', 'Tất cả KH có PE')}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 transition-colors shrink-0"
            >
              Xem tất cả KH có PE
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {MAIN_CUSTOMER_TYPE_LABELS.map(label => {
              const count = stats.peTypeCounts[label];
              const pct = stats.peCount > 0 ? ((count / stats.peCount) * 100).toFixed(1) : '0.0';
              return (
                <button
                  key={label}
                  type="button"
                  onClick={() => onNavigate('customersWithPE', label)}
                  className="text-left p-4 rounded-xl bg-slate-50 hover:bg-indigo-50/70 border border-slate-200 hover:border-indigo-300 transition-all flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-800 truncate" title={label}>
                      {label}
                    </p>
                    <p className="text-[11px] text-slate-500 font-medium mt-1">
                      Chiếm {pct}% nhóm PE
                    </p>
                  </div>
                  <span className="text-xl font-black text-indigo-700 shrink-0">{count}</span>
                </button>
              );
            })}
            {stats.peTypeCounts['Khác'] > 0 && (
              <button
                type="button"
                onClick={() => onNavigate('customersWithPE', 'Khác')}
                className="text-left p-4 rounded-xl bg-slate-50 hover:bg-indigo-50/70 border border-slate-200 hover:border-indigo-300 transition-all flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-800">Khác</p>
                  <p className="text-[11px] text-slate-500 font-medium mt-1">
                    Chiếm {stats.peCount > 0 ? ((stats.peTypeCounts['Khác'] / stats.peCount) * 100).toFixed(1) : '0.0'}% nhóm PE
                  </p>
                </div>
                <span className="text-xl font-black text-indigo-700 shrink-0">{stats.peTypeCounts['Khác']}</span>
              </button>
            )}
          </div>
        </section>

        {/* Mục KÝ HỢP ĐỒNG (PB1508) */}
        <section className="bg-white rounded-2xl border border-emerald-200 shadow-sm p-6 space-y-5">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-100 pb-4">
            <div className="flex items-start gap-3">
              <div className="w-11 h-11 rounded-xl bg-emerald-50 border border-emerald-100 text-emerald-600 flex items-center justify-center shrink-0">
                <FileCheck2 className="w-6 h-6" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-lg font-black text-slate-900">KÝ HỢP ĐỒNG (Chỉ lấy mã PB1508)</h3>
                  <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                    {contractFileName ? `HĐ: ${contractFileName}` : 'Google Sheet: Danh sách đã ký Hợp đồng lại'}
                  </span>
                  <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-sky-50 text-sky-700 border border-sky-200">
                    {assigneeFileName ? `Giao giấy: ${assigneeFileName}` : 'Giao lấy giấy tờ (Cột M)'}
                  </span>
                </div>
                <p className="text-xs text-slate-500 mt-1 font-medium">
                  Đối chiếu danh sách đã ký Hợp đồng lại với Danh sách tổng (lọc chính xác khách hàng có mã PB1508) và phân bổ người giao (cột M).
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={handleFileChange}
                className="hidden"
              />
              <input
                ref={assigneeFileInputRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={handleAssigneeFileChange}
                className="hidden"
              />
              {onImportContractFile && (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isImporting}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors disabled:opacity-50"
                >
                  <Upload className="w-3.5 h-3.5" />
                  {isImporting ? 'Đang nạp...' : 'Nạp File HĐ'}
                </button>
              )}
              {contractFileName && onResetContractFile && (
                <button
                  type="button"
                  onClick={() => {
                    setImportError(null);
                    onResetContractFile();
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-amber-50 hover:bg-amber-100 text-amber-700 border border-amber-200 transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  HĐ mặc định
                </button>
              )}
              {onImportAssigneeFile && (
                <button
                  type="button"
                  onClick={() => assigneeFileInputRef.current?.click()}
                  disabled={isImportingAssignee}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-sky-50 hover:bg-sky-100 text-sky-700 border border-sky-200 transition-colors disabled:opacity-50"
                >
                  <Upload className="w-3.5 h-3.5" />
                  {isImportingAssignee ? 'Đang nạp...' : 'Nạp File Giao giấy tờ'}
                </button>
              )}
              {assigneeFileName && onResetAssigneeFile && (
                <button
                  type="button"
                  onClick={() => {
                    setImportError(null);
                    onResetAssigneeFile();
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-amber-50 hover:bg-amber-100 text-amber-700 border border-amber-200 transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Giao mặc định
                </button>
              )}
              <button
                type="button"
                onClick={() => exportContractSigningToExcel(stats.pb1508Customers)}
                disabled={stats.pb1508Total === 0}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white transition-colors disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5" />
                Xuất Excel PB1508
              </button>
              <button
                type="button"
                onClick={() => onNavigate('contractSigning')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 transition-colors"
              >
                Xem chi tiết
              </button>
            </div>
          </div>

          {importError && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-medium text-red-700">
              {importError}
            </div>
          )}

          {/* Progress Bar */}
          <div>
            <div className="flex justify-between items-center text-xs font-bold mb-1.5">
              <span className="text-slate-600">Tiến độ ký Hợp đồng lại (PB1508)</span>
              <span className="text-emerald-700">
                {stats.pb1508Total > 0 ? ((stats.pb1508Signed / stats.pb1508Total) * 100).toFixed(1) : '0.0'}% ({stats.pb1508Signed}/{stats.pb1508Total} KH)
              </span>
            </div>
            <div className="w-full h-3 bg-slate-100 rounded-full overflow-hidden">
              <div
                className="h-full bg-emerald-500 rounded-full transition-all duration-500"
                style={{
                  width: `${stats.pb1508Total > 0 ? Math.min(100, (stats.pb1508Signed / stats.pb1508Total) * 100) : 0}%`,
                }}
              />
            </div>
          </div>

          {/* 3 Main Summary Cards */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <button
              type="button"
              onClick={() => onNavigate('contractSigning', 'Đã ký HĐ lại')}
              className="text-left p-4 rounded-xl bg-emerald-50/70 border border-emerald-200 hover:border-emerald-400 hover:shadow-sm transition-all"
            >
              <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">Đã ký Hợp đồng lại</p>
              <p className="text-2xl font-black text-emerald-900 mt-1">{stats.pb1508Signed}</p>
              <p className="text-xs text-emerald-700 font-medium mt-1">
                Chiếm {stats.pb1508Total > 0 ? ((stats.pb1508Signed / stats.pb1508Total) * 100).toFixed(1) : '0.0'}% tổng KH PB1508
              </p>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('contractSigning', 'Chưa ký HĐ lại')}
              className="text-left p-4 rounded-xl bg-amber-50/70 border border-amber-200 hover:border-amber-400 hover:shadow-sm transition-all"
            >
              <p className="text-[11px] font-bold uppercase tracking-wider text-amber-700">Chưa ký Hợp đồng lại</p>
              <p className="text-2xl font-black text-amber-900 mt-1">{stats.pb1508Unsigned}</p>
              <p className="text-xs text-amber-800 font-semibold mt-1">
                SHBT: {stats.pb1508UnsignedShbt} | Ngoài SH: {stats.pb1508UnsignedNonShbt}
              </p>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('contractSigning', 'Tất cả KH PB1508')}
              className="text-left p-4 rounded-xl bg-slate-50 border border-slate-200 hover:border-indigo-300 hover:shadow-sm transition-all"
            >
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Tổng KH mã PB1508</p>
              <p className="text-2xl font-black text-slate-900 mt-1">{stats.pb1508Total}</p>
              <p className="text-xs text-slate-500 font-medium mt-1">
                Thuộc Danh sách tổng đang quản lý
              </p>
            </button>
          </div>

          {/* Chi tiết nhóm chưa ký Hợp đồng lại (SHBT vs Ngoài sinh hoạt) */}
          <div className="pt-2 border-t border-slate-100">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-3">
              Chi tiết nhóm chưa ký Hợp đồng lại (PB1508)
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <button
                type="button"
                onClick={() => onNavigate('contractSigning', 'Chưa ký - Sinh hoạt (SHBT)')}
                className="text-left p-4 rounded-xl bg-sky-50/70 border border-sky-200 hover:border-sky-400 hover:shadow-sm transition-all flex items-center justify-between"
              >
                <div>
                  <p className="text-xs font-bold text-sky-800 uppercase">Khách hàng Sinh hoạt (SHBT)</p>
                  <p className="text-xs text-sky-700 mt-1 font-medium">
                    Chiếm {stats.pb1508Unsigned > 0 ? ((stats.pb1508UnsignedShbt / stats.pb1508Unsigned) * 100).toFixed(1) : '0.0'}% nhóm chưa ký
                  </p>
                </div>
                <span className="text-2xl font-black text-sky-900 ml-3">{stats.pb1508UnsignedShbt}</span>
              </button>

              <button
                type="button"
                onClick={() => onNavigate('contractSigning', 'Chưa ký - Ngoài sinh hoạt')}
                className="text-left p-4 rounded-xl bg-violet-50/70 border border-violet-200 hover:border-violet-400 hover:shadow-sm transition-all flex items-center justify-between"
              >
                <div>
                  <p className="text-xs font-bold text-violet-800 uppercase">Khách hàng ngoài sinh hoạt</p>
                  <p className="text-xs text-violet-700 mt-1 font-medium">
                    Chiếm {stats.pb1508Unsigned > 0 ? ((stats.pb1508UnsignedNonShbt / stats.pb1508Unsigned) * 100).toFixed(1) : '0.0'}% nhóm chưa ký
                  </p>
                </div>
                <span className="text-2xl font-black text-violet-900 ml-3">{stats.pb1508UnsignedNonShbt}</span>
              </button>
            </div>
          </div>

          {/* Chi tiết nhóm chưa ký theo người được giao (Giao lấy giấy tờ - Cột M) */}
          {stats.pb1508AssigneeStats.some(item => item.unsignedCount > 0) && (
            <div className="pt-3 border-t border-slate-100">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Theo dõi khách hàng chưa ký theo người được giao (Giao lấy giấy tờ - Cột M)
                </h4>
                <span className="text-[11px] font-semibold text-amber-700">
                  Tổng chưa ký: {stats.pb1508Unsigned} KH
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {stats.pb1508AssigneeStats
                  .filter(item => item.unsignedCount > 0)
                  .map(item => {
                    const pctSigned = item.totalAssigned > 0 ? Math.round((item.signedCount / item.totalAssigned) * 100) : 0;
                    return (
                      <button
                        key={item.assignee}
                        type="button"
                        onClick={() => onNavigate('contractSigning', `Chưa ký - Người giao: ${item.assignee}`)}
                        className="text-left p-4 rounded-xl bg-amber-50/40 hover:bg-amber-50 border border-amber-200/80 hover:border-amber-400 hover:shadow-sm transition-all space-y-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-slate-900 truncate" title={item.assignee}>
                              {item.assignee}
                            </p>
                            <p className="text-[11px] text-slate-500 font-medium mt-0.5">
                              {item.isUnassigned
                                ? 'Chưa có tên ở cột M'
                                : `Đã ký: ${item.signedCount}/${item.totalAssigned} (${pctSigned}%)`}
                            </p>
                          </div>
                          <div className="text-right shrink-0">
                            <span className="text-xl font-black text-amber-800">{item.unsignedCount}</span>
                            <span className="block text-[9px] font-bold uppercase text-amber-600">Chưa ký</span>
                          </div>
                        </div>

                        {!item.isUnassigned && item.totalAssigned > 0 && (
                          <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-emerald-500 rounded-full"
                              style={{ width: `${Math.min(100, pctSigned)}%` }}
                            />
                          </div>
                        )}

                        <p className="text-[10px] font-semibold text-slate-600">
                          SHBT: <span className="text-sky-700 font-bold">{item.unsignedShbtCount}</span>
                          {' • '}
                          Ngoài SH: <span className="text-violet-700 font-bold">{item.unsignedNonShbtCount}</span>
                        </p>
                      </button>
                    );
                  })}
              </div>
            </div>
          )}

          {/* Chi tiết nhóm đã ký theo lý do (MA_LDO) */}
          {stats.pb1508ReasonCounts.length > 0 && (
            <div className="pt-2 border-t border-slate-100">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-3">
                Chi tiết nhóm đã ký theo lý do (MA_LDO)
              </h4>
              <div className="flex flex-wrap gap-2">
                {stats.pb1508ReasonCounts.map(([reason, count]) => (
                  <button
                    key={reason}
                    type="button"
                    onClick={() => onNavigate('contractSigning', `Lý do: ${reason}`)}
                    className="px-3 py-1.5 rounded-lg bg-slate-50 hover:bg-emerald-50 border border-slate-200 hover:border-emerald-300 text-xs font-bold text-slate-700 hover:text-emerald-800 transition-colors"
                  >
                    {reason}: <span className="text-emerald-700">{count}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Mục Khách Hàng gửi Hóa đơn (Hóa đơn tháng) */}
        <section className="bg-white rounded-2xl border border-indigo-200 shadow-sm p-6 space-y-5">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-100 pb-4">
            <div className="flex items-start gap-3">
              <div className="w-11 h-11 rounded-xl bg-indigo-50 border border-indigo-100 text-indigo-600 flex items-center justify-center shrink-0">
                <Receipt className="w-6 h-6" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-lg font-black text-slate-900">Khách Hàng gửi Hóa đơn</h3>
                  <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
                    {invoiceFileName ? `File: ${invoiceFileName}` : 'Google Sheet: Hóa đơn tháng'}
                  </span>
                </div>
                <p className="text-xs text-slate-500 mt-1 font-medium">
                  Thống kê {stats.invoiceGroups.length} đơn vị khách hàng gửi Hóa đơn theo danh sách quy định từ Hóa đơn tháng và đối chiếu với Danh sách tổng.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <input
                ref={invoiceFileInputRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={handleInvoiceFileChange}
                className="hidden"
              />
              {onImportMonthlyInvoiceFile && (
                <button
                  type="button"
                  onClick={() => invoiceFileInputRef.current?.click()}
                  disabled={isImportingInvoice}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors disabled:opacity-50"
                >
                  <Upload className="w-3.5 h-3.5" />
                  {isImportingInvoice ? 'Đang nạp...' : 'Nạp File Hóa đơn tháng'}
                </button>
              )}
              {invoiceFileName && onResetMonthlyInvoiceFile && (
                <button
                  type="button"
                  onClick={() => {
                    setInvoiceImportError(null);
                    onResetMonthlyInvoiceFile();
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-amber-50 hover:bg-amber-100 text-amber-700 border border-amber-200 transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  HĐ tháng mặc định
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  exportInvoicesAsHoaDonThangExcel(
                    stats.invoiceComparison.trackedInvoices,
                    `Hoa_Don_Thang_${stats.invoiceGroups.length}_Khach_Hang`,
                    `Tổng hợp ${stats.invoiceGroups.length} Khách hàng gửi Hóa đơn`
                  )
                }
                disabled={stats.invoiceComparison.trackedInvoices.length === 0}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white transition-colors disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5" />
                Xuất Excel (Hóa đơn tháng)
              </button>
              <button
                type="button"
                onClick={() => exportFullInvoiceComparisonExcel(monthlyInvoices, customers)}
                disabled={monthlyInvoices.length === 0}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white transition-colors disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5" />
                Xuất Excel Đối chiếu
              </button>
              <button
                type="button"
                onClick={() => onNavigate('monthlyInvoices', INVOICE_CAT_WITHOUT)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 transition-colors"
              >
                Xem chi tiết
              </button>
            </div>
          </div>

          {invoiceImportError && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-medium text-red-700">
              {invoiceImportError}
            </div>
          )}

          {/* 4 Comparison Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <button
              type="button"
              onClick={() => onNavigate('monthlyInvoices', stats.invoiceGroups[0]?.key || INVOICE_CAT_ALL)}
              className="text-left p-4 rounded-xl bg-indigo-50/70 border border-indigo-200 hover:border-indigo-400 hover:shadow-sm transition-all"
            >
              <p className="text-[11px] font-bold uppercase tracking-wider text-indigo-700">Khách hàng gửi HĐ</p>
              <p className="text-2xl font-black text-indigo-950 mt-1">{stats.invoiceGroups.length}</p>
              <p className="text-xs text-indigo-700 font-medium mt-1">
                Tổng {stats.invoiceComparison.trackedInvoices.length} hóa đơn
              </p>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('monthlyInvoices', INVOICE_CAT_ALL)}
              className="text-left p-4 rounded-xl bg-slate-50 border border-slate-200 hover:border-indigo-300 hover:shadow-sm transition-all"
            >
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Tổng tiền Hóa đơn tháng</p>
              <p className="text-xl font-black text-slate-900 mt-1 truncate" title={`${stats.totalInvoiceAmount.toLocaleString('vi-VN')} đ`}>
                {stats.totalInvoiceAmount.toLocaleString('vi-VN')} đ
              </p>
              <p className="text-xs text-slate-500 font-medium mt-1">
                {stats.invoiceComparison.totalUniqueInvoiceCodes} mã KH phát sinh HĐ
              </p>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('monthlyInvoices', INVOICE_CAT_WITH)}
              className="text-left p-4 rounded-xl bg-emerald-50/70 border border-emerald-200 hover:border-emerald-400 hover:shadow-sm transition-all"
            >
              <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">Mã KH có hóa đơn</p>
              <p className="text-2xl font-black text-emerald-900 mt-1">{stats.invoiceComparison.withInvoiceCustomers.length}</p>
              <p className="text-xs text-emerald-700 font-medium mt-1">
                Khớp với Danh sách tổng ({stats.totalCustomers} KH)
              </p>
            </button>

              <div className="p-4 rounded-xl bg-red-50/70 border border-red-200 flex flex-col justify-between gap-2">
              <button
                type="button"
                onClick={() => onNavigate('monthlyInvoices', INVOICE_CAT_WITHOUT)}
                className="text-left group"
              >
                <p className="text-[11px] font-bold uppercase tracking-wider text-red-700">Mã không có hóa đơn</p>
                <p className="text-2xl font-black text-red-900 mt-1 group-hover:underline">
                  {stats.invoiceComparison.withoutInvoiceCustomers.length}
                </p>
                <p className="text-xs text-red-700 font-medium mt-1">
                  {stats.invoiceComparison.groupMatchedMissingCustomers.length > 0
                    ? `Gồm ${stats.invoiceComparison.groupMatchedMissingCustomers.length} mã trùng Tên+SĐT`
                    : 'Bấm để xem từng mã KH chưa có HĐ'}
                </p>
              </button>
              <div className="flex flex-wrap gap-1.5">
                {stats.invoiceComparison.groupMatchedMissingCustomers.length > 0 && (
                  <button
                    type="button"
                    onClick={() => onNavigate('monthlyInvoices', INVOICE_CAT_GROUP_MISSING)}
                    className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold transition-colors"
                  >
                    Cùng Tên+SĐT ({stats.invoiceComparison.groupMatchedMissingCustomers.length})
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => exportCustomersWithoutInvoiceExcel(stats.invoiceComparison.withoutInvoiceCustomers)}
                  disabled={stats.invoiceComparison.withoutInvoiceCustomers.length === 0}
                  className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-[11px] font-bold transition-colors disabled:opacity-40"
                >
                  <Download className="w-3 h-3" />
                  Xuất DS không có HĐ
                </button>
              </div>
            </div>
          </div>

          {/* Danh sách khách hàng gửi hóa đơn */}
          <div className="pt-3 border-t border-slate-100 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Danh sách khách hàng gửi hóa đơn ({filteredInvoiceGroups.length}/{stats.invoiceGroups.length} đơn vị)
                </h4>
                <p className="text-[11px] text-slate-400 font-medium mt-0.5">
                  Bấm vào từng mục để xem chi tiết hoặc tải file Excel theo mẫu Hóa đơn tháng
                </p>
              </div>
              <div className="relative w-full sm:w-72">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Tìm tên KH, số điện thoại, mã KH..."
                  value={invoiceGroupQuery}
                  onChange={(e) => setInvoiceGroupQuery(e.target.value)}
                  className="w-full text-xs border border-slate-200 rounded-xl pl-8 pr-3 py-2 bg-slate-50 focus:bg-white outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </div>

            {filteredInvoiceGroups.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-400 bg-slate-50 rounded-xl border border-dashed border-slate-200">
                Chưa có dữ liệu Hóa đơn tháng hoặc không tìm thấy khách hàng phù hợp.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {filteredInvoiceGroups.map(group => (
                  <div
                    key={group.key}
                    onClick={() => onNavigate('monthlyInvoices', group.key)}
                    className="p-4 rounded-xl bg-slate-50 hover:bg-indigo-50/70 border border-slate-200 hover:border-indigo-300 transition-all cursor-pointer flex flex-col justify-between gap-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-900 break-words" title={group.tenKhang}>
                          {group.id}. {group.tenKhang}
                        </p>
                        {group.note && (
                          <p className="text-[10px] font-medium text-amber-700 mt-0.5 break-words">
                            {group.note}
                          </p>
                        )}
                        <p className="text-[11px] font-mono font-semibold text-indigo-700 mt-1 flex items-start gap-1">
                          <Phone className="w-3 h-3 shrink-0 mt-0.5" />
                          <span className="break-all">{group.dthoaiDvu || 'Chưa có SĐT'}</span>
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          exportInvoicesAsHoaDonThangExcel(
                            group.invoices,
                            `HoaDonThang_${group.id}_${group.tenKhang}`,
                            group.tenKhang
                          );
                        }}
                        disabled={group.invoices.length === 0}
                        className="p-1.5 rounded-lg bg-white hover:bg-emerald-600 text-emerald-700 hover:text-white border border-slate-200 hover:border-emerald-600 transition-colors shrink-0 disabled:opacity-40"
                        title="Xuất Excel (theo file Hóa đơn tháng) cho mục này"
                      >
                        <Download className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] pt-2 border-t border-slate-200/70">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-slate-600">
                          {group.invoices.length} HĐ • {group.uniqueCustomerCodes.length} mã KH
                        </span>
                        {group.missingCustomers.length > 0 && (
                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">
                            {group.missingCustomers.length} mã chưa HĐ
                          </span>
                        )}
                      </div>
                      <span className="font-mono font-bold text-emerald-700">
                        {group.totalAmount.toLocaleString('vi-VN')} đ
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Mục Thống kê khách hàng Sinh hoạt (SHBT) theo File Excel Sản lượng 12 (> 400 kW tô đỏ) */}
        <section className="bg-white rounded-2xl border border-rose-200 shadow-sm p-6 space-y-5">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-100 pb-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-50 border border-rose-100 text-rose-600 flex items-center justify-center shrink-0">
                <Zap className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base sm:text-lg font-black text-slate-900">
                  Sản lượng 12 — Khách hàng Sinh hoạt (SHBT) &gt; 400 kW
                </h3>
                <p className="text-xs text-slate-500 mt-0.5 font-medium">
                  Chỉ lọc khách hàng Sinh hoạt (SHBT) đối chiếu với Danh sách tổng; tự động chuyển đỏ các tháng có sản lượng &gt; 400 kW.
                  {production12FileName ? (
                    <span className="ml-1.5 text-emerald-700 font-semibold">
                      (Đang dùng file: {production12FileName})
                    </span>
                  ) : (
                    <span className="ml-1.5 text-slate-400">(Nguồn: Sheet Sản lượng 12)</span>
                  )}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={production12FileInputRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={handleProduction12FileChange}
                className="hidden"
              />
              {onImportProduction12File && (
                <button
                  type="button"
                  onClick={() => production12FileInputRef.current?.click()}
                  disabled={isImportingProduction12}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors disabled:opacity-50"
                >
                  <Upload className="w-3.5 h-3.5" />
                  {isImportingProduction12 ? 'Đang đọc...' : 'Tải File Sản lượng 12'}
                </button>
              )}
              {production12FileName && onResetProduction12File && (
                <button
                  type="button"
                  onClick={() => {
                    setProduction12ImportError(null);
                    onResetProduction12File();
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-amber-50 hover:bg-amber-100 text-amber-700 border border-amber-200 transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  SL 12 mặc định
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  exportShbtProduction12Excel(
                    stats.production12Stats.over400Rows,
                    stats.production12Stats.monthHeaders,
                    stats.production12Stats.avgHeader,
                    'SanLuong12_SHBT_Tren400kW'
                  )
                }
                disabled={stats.production12Stats.over400Rows.length === 0}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white transition-colors disabled:opacity-50"
                title="Xuất file Excel giống mẫu Sản lượng 12 (chỉ gồm KH SHBT > 400 kW, tô đỏ số > 400)"
              >
                <Download className="w-3.5 h-3.5" />
                Xuất Excel (&gt; 400 kW)
              </button>
              <button
                type="button"
                onClick={() =>
                  exportShbtProduction12Excel(
                    stats.production12Stats.matchedShbtRows,
                    stats.production12Stats.monthHeaders,
                    stats.production12Stats.avgHeader,
                    'SanLuong12_TatCa_SHBT'
                  )
                }
                disabled={stats.production12Stats.matchedShbtRows.length === 0}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white transition-colors disabled:opacity-50"
                title="Xuất toàn bộ khách hàng SHBT theo mẫu Sản lượng 12 (tô đỏ số > 400)"
              >
                <Download className="w-3.5 h-3.5" />
                Xuất toàn bộ SHBT
              </button>
              <button
                type="button"
                onClick={() => onNavigate('production12', PROD12_CAT_OVER400)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 transition-colors"
              >
                Xem chi tiết
              </button>
            </div>
          </div>

          {production12ImportError && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-medium text-red-700">
              {production12ImportError}
            </div>
          )}

          {/* 4 Thẻ thống kê nhanh SHBT Sản lượng 12 */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <button
              type="button"
              onClick={() => onNavigate('production12', PROD12_CAT_ALL_SHBT)}
              className="text-left p-4 rounded-xl bg-indigo-50/70 border border-indigo-200 hover:border-indigo-400 hover:shadow-sm transition-all"
            >
              <p className="text-[11px] font-bold uppercase tracking-wider text-indigo-700">KH Sinh hoạt (SHBT)</p>
              <p className="text-2xl font-black text-indigo-950 mt-1">
                {stats.production12Stats.matchedShbtRows.length}
              </p>
              <p className="text-xs text-indigo-700 font-medium mt-1">
                Trong tổng {stats.production12Stats.totalShbtInList} SHBT (Danh sách tổng)
              </p>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('production12', PROD12_CAT_OVER400)}
              className="text-left p-4 rounded-xl bg-red-50/80 border border-red-200 hover:border-red-400 hover:shadow-sm transition-all"
            >
              <p className="text-[11px] font-bold uppercase tracking-wider text-red-700">SHBT có tháng &gt; 400 kW</p>
              <p className="text-2xl font-black text-red-600 mt-1">
                {stats.production12Stats.over400Rows.length}
              </p>
              <p className="text-xs text-red-700 font-medium mt-1">
                Chiếm{' '}
                {stats.production12Stats.matchedShbtRows.length > 0
                  ? `${((stats.production12Stats.over400Rows.length / stats.production12Stats.matchedShbtRows.length) * 100).toFixed(1)}%`
                  : '0%'}{' '}
                tổng KH SHBT
              </p>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('production12', PROD12_CAT_UNDER400)}
              className="text-left p-4 rounded-xl bg-emerald-50/70 border border-emerald-200 hover:border-emerald-400 hover:shadow-sm transition-all"
            >
              <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">SHBT ≤ 400 kW (12 tháng)</p>
              <p className="text-2xl font-black text-emerald-900 mt-1">
                {stats.production12Stats.underOrEqual400Rows.length}
              </p>
              <p className="text-xs text-emerald-700 font-medium mt-1">
                Không có tháng nào vượt 400 kW
              </p>
            </button>

            <button
              type="button"
              onClick={() =>
                onNavigate(
                  'production12',
                  stats.production12Stats.missingInProductionCustomers.length > 0
                    ? PROD12_CAT_MISSING
                    : PROD12_CAT_OVER400
                )
              }
              className="text-left p-4 rounded-xl bg-slate-50 border border-slate-200 hover:border-rose-300 hover:shadow-sm transition-all"
            >
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Tổng lượt tháng &gt; 400 kW</p>
              <p className="text-2xl font-black text-red-600 mt-1">
                {stats.production12Stats.over400CellCount.toLocaleString('vi-VN')}
              </p>
              <p className="text-xs text-slate-500 font-medium mt-1">
                {stats.production12Stats.missingInProductionCustomers.length > 0
                  ? `${stats.production12Stats.missingInProductionCustomers.length} SHBT chưa có trong SL 12`
                  : `Loại trừ ${stats.production12Stats.nonShbtCount} mã ngoài SHBT`}
              </p>
            </button>
          </div>

          {/* Thống kê theo từng tháng (> 400 kW) */}
          <div className="pt-2 space-y-2">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Số khách hàng SHBT vượt 400 kW theo từng tháng (bấm vào tháng để xem danh sách)
            </p>
            <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-12 gap-2">
              {stats.production12Stats.monthHeaders.map((monthLabel, idx) => (
                <button
                  key={monthLabel}
                  type="button"
                  onClick={() => onNavigate('production12', `${PROD12_MONTH_PREFIX}${idx}`)}
                  className="p-2 rounded-xl bg-rose-50/60 hover:bg-rose-100 border border-rose-200/80 text-center transition-colors"
                >
                  <p className="text-[10px] font-mono font-bold text-slate-600 truncate" title={monthLabel}>
                    {monthLabel.replace(/^SL_/, '')}
                  </p>
                  <p className="text-sm font-black text-red-600 mt-0.5">
                    {stats.production12Stats.monthOver400Counts[idx] || 0}
                  </p>
                </button>
              ))}
            </div>
          </div>

          {/* Bảng xem nhanh KH SHBT có tháng > 400 kW ngay tại Tab Tổng quan */}
          <div className="pt-3 border-t border-slate-100 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setProduction12OnlyOver400(true)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                    production12OnlyOver400
                      ? 'bg-red-600 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  Chỉ KH &gt; 400 kW ({stats.production12Stats.over400Rows.length})
                </button>
                <button
                  type="button"
                  onClick={() => setProduction12OnlyOver400(false)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                    !production12OnlyOver400
                      ? 'bg-indigo-600 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  Tất cả KH SHBT ({stats.production12Stats.matchedShbtRows.length})
                </button>
              </div>
              <div className="relative w-full sm:w-72">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Tìm mã KH, tên KH, địa chỉ, trạm..."
                  value={production12Query}
                  onChange={(e) => setProduction12Query(e.target.value)}
                  className="w-full text-xs border border-slate-200 rounded-xl pl-8 pr-3 py-2 bg-slate-50 focus:bg-white outline-none focus:ring-2 focus:ring-rose-500"
                />
              </div>
            </div>

            {filteredProduction12Rows.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-400 bg-slate-50 rounded-xl border border-dashed border-slate-200">
                Chưa có dữ liệu Sản lượng 12 cho khách hàng SHBT hoặc không tìm thấy kết quả phù hợp.
              </div>
            ) : (
              <div className="space-y-2">
                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full text-left border-collapse min-w-[1450px]">
                    <thead>
                      <tr className="bg-slate-100 border-b border-slate-200 text-[10px] font-bold uppercase tracking-wider text-slate-600">
                        <th className="p-2.5 w-10 text-center sticky left-0 bg-slate-100 z-10">STT</th>
                        <th className="p-2.5 sticky left-10 bg-slate-100 z-10">MA_KHANG</th>
                        <th className="p-2.5">MA_TRAM</th>
                        <th className="p-2.5 min-w-[170px]">TEN_KHANG</th>
                        <th className="p-2.5 min-w-[200px]">DIACHI_CTO</th>
                        {stats.production12Stats.monthHeaders.map(m => (
                          <th key={m} className="p-2.5 text-right whitespace-nowrap">
                            {m.replace(/^SL_/, '')}
                          </th>
                        ))}
                        <th className="p-2.5 text-right whitespace-nowrap bg-slate-200/70 text-slate-800">
                          BQ 12T
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {filteredProduction12Rows.slice(0, 30).map((item, idx) => {
                        const r = item.record;
                        return (
                          <tr key={`${r.maKhang}-${idx}`} className="hover:bg-slate-50/80 transition-colors">
                            <td className="p-2.5 text-center text-slate-400 font-medium sticky left-0 bg-white z-10">
                              {idx + 1}
                            </td>
                            <td className="p-2.5 font-mono font-bold text-indigo-700 whitespace-nowrap sticky left-10 bg-white z-10">
                              {r.maKhang}
                            </td>
                            <td className="p-2.5 font-mono text-slate-600 whitespace-nowrap">{r.maTram || '-'}</td>
                            <td className="p-2.5 font-semibold text-slate-900">{r.tenKhang || '-'}</td>
                            <td className="p-2.5 text-slate-600 max-w-[220px] truncate" title={r.diachiCto}>
                              {r.diachiCto || '-'}
                            </td>
                            {stats.production12Stats.monthHeaders.map((_, mIdx) => {
                              const val = r.monthlyValues[mIdx] ?? 0;
                              const isOver400 = val > SHBT_HIGH_PRODUCTION_THRESHOLD;
                              return (
                                <td
                                  key={mIdx}
                                  className={`p-2.5 text-right font-mono whitespace-nowrap ${
                                    isOver400
                                      ? 'text-red-600 bg-red-50 font-extrabold'
                                      : 'text-slate-700 font-medium'
                                  }`}
                                >
                                  {val.toLocaleString('en-US')}
                                </td>
                              );
                            })}
                            <td
                              className={`p-2.5 text-right font-mono font-bold whitespace-nowrap bg-slate-50 ${
                                r.tongBq12Thang > SHBT_HIGH_PRODUCTION_THRESHOLD ? 'text-red-600' : 'text-slate-900'
                              }`}
                            >
                              {r.tongBq12Thang.toLocaleString('en-US')}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {filteredProduction12Rows.length > 30 && (
                  <div className="flex items-center justify-between text-xs text-slate-500 pt-1">
                    <span>
                      Đang hiển thị 30 / {filteredProduction12Rows.length} khách hàng SHBT phù hợp.
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onNavigate(
                          'production12',
                          production12OnlyOver400 ? PROD12_CAT_OVER400 : PROD12_CAT_ALL_SHBT
                        )
                      }
                      className="font-bold text-rose-600 hover:text-rose-700 hover:underline"
                    >
                      Xem đầy đủ tất cả {filteredProduction12Rows.length} khách hàng →
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

function StatCard({ icon: Icon, title, value, onClick, highlight = false, subtitle }: { icon: any, title: string, value: number | string, onClick: () => void, highlight?: boolean, subtitle?: string }) {
  return (
    <div 
      onClick={onClick}
      className={`bg-white rounded-2xl border ${highlight ? 'border-red-200 hover:border-red-400' : 'border-slate-100 hover:border-indigo-300'} shadow-sm overflow-hidden flex items-center p-6 cursor-pointer hover:shadow-md transition-all group`}
    >
      <div className={`w-12 h-12 rounded-xl flex items-center justify-center mr-4 ${highlight ? 'bg-red-50 border border-red-100 text-red-500' : 'bg-slate-50 border border-slate-100 text-indigo-500'}`}>
        <Icon className="w-6 h-6" />
      </div>
      <div>
        <p className={`text-[10px] font-bold uppercase tracking-widest ${highlight ? 'text-red-400' : 'text-slate-400'}`}>{title}</p>
        <h3 className="text-2xl font-black text-slate-900 mt-0.5">{value}</h3>
        {subtitle && <p className={`text-xs font-medium mt-1 ${highlight ? 'text-red-500' : 'text-indigo-600'}`}>{subtitle}</p>}
      </div>
    </div>
  );
}
