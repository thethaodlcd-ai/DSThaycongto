import { useEffect, useMemo, useState } from 'react';
import { Customer } from '../types/customer';
import {
  compareInvoicesWithCustomers,
  exportCustomersWithoutInvoiceExcel,
  exportFullInvoiceComparisonExcel,
  exportInvoicesAsHoaDonThangExcel,
  groupInvoicesByNameAndPhone,
  MonthlyInvoiceRecord,
} from '../utils/invoiceUtils';
import { ChevronRight, Download, FileSpreadsheet, Phone, Receipt, Search, UserX } from 'lucide-react';
import { twMerge } from 'tailwind-merge';

export const INVOICE_CAT_WITHOUT = '__WITHOUT_INVOICE__';
export const INVOICE_CAT_GROUP_MISSING = '__GROUP_MATCHED_WITHOUT_INVOICE__';
export const INVOICE_CAT_WITH = '__WITH_INVOICE__';
export const INVOICE_CAT_ALL = '__ALL_INVOICES__';
export const INVOICE_CAT_EXTRA = '__NOT_IN_TOTAL__';

interface MonthlyInvoicesDetailsProps {
  customers: Customer[];
  monthlyInvoices: MonthlyInvoiceRecord[];
  initialCategory?: string | null;
  invoiceFileName?: string | null;
}

export function MonthlyInvoicesDetails({
  customers,
  monthlyInvoices,
  initialCategory,
  invoiceFileName,
}: MonthlyInvoicesDetailsProps) {
  const [selectedCategory, setSelectedCategory] = useState<string>(initialCategory || INVOICE_CAT_WITHOUT);
  const [categorySearch, setCategorySearch] = useState('');
  const [itemSearch, setItemSearch] = useState('');
  const [mobilePane, setMobilePane] = useState<'categories' | 'list'>('categories');

  const groups = useMemo(
    () => groupInvoicesByNameAndPhone(monthlyInvoices, customers),
    [monthlyInvoices, customers]
  );
  const comparison = useMemo(
    () => compareInvoicesWithCustomers(monthlyInvoices, customers),
    [monthlyInvoices, customers]
  );

  const groupByKey = useMemo(() => {
    const map = new Map<string, (typeof groups)[number]>();
    groups.forEach(g => map.set(g.key, g));
    return map;
  }, [groups]);

  useEffect(() => {
    if (initialCategory) {
      setSelectedCategory(initialCategory);
      setItemSearch('');
      setMobilePane('list');
    }
  }, [initialCategory]);

  // Keep selectedCategory valid
  useEffect(() => {
    const validSystem =
      selectedCategory === INVOICE_CAT_WITHOUT ||
      selectedCategory === INVOICE_CAT_GROUP_MISSING ||
      selectedCategory === INVOICE_CAT_WITH ||
      selectedCategory === INVOICE_CAT_ALL ||
      (selectedCategory === INVOICE_CAT_EXTRA && comparison.invoicesNotInTotal.length > 0);
    if (!validSystem && !groupByKey.has(selectedCategory)) {
      setSelectedCategory(groups[0]?.key || INVOICE_CAT_WITHOUT);
    }
  }, [selectedCategory, groupByKey, groups, comparison.invoicesNotInTotal.length]);

  const filteredGroups = useMemo(() => {
    const q = categorySearch.trim().toLowerCase();
    if (!q) return groups;
    return groups.filter(
      g =>
        g.tenKhang.toLowerCase().includes(q) ||
        g.dthoaiDvu.toLowerCase().includes(q) ||
        g.uniqueCustomerCodes.some(c => c.toLowerCase().includes(q)) ||
        g.missingCustomers.some(c => c.customerCode.toLowerCase().includes(q))
    );
  }, [groups, categorySearch]);

  const isCustomerListView =
    selectedCategory === INVOICE_CAT_WITHOUT ||
    selectedCategory === INVOICE_CAT_GROUP_MISSING ||
    selectedCategory === INVOICE_CAT_WITH;

  const activeCustomers = useMemo(() => {
    if (!isCustomerListView) return [];
    const base =
      selectedCategory === INVOICE_CAT_WITHOUT
        ? comparison.withoutInvoiceCustomers
        : selectedCategory === INVOICE_CAT_GROUP_MISSING
          ? comparison.groupMatchedMissingCustomers
          : comparison.withInvoiceCustomers;
    const q = itemSearch.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      c =>
        c.customerCode.toLowerCase().includes(q) ||
        c.customerName.toLowerCase().includes(q) ||
        c.phoneNumber.toLowerCase().includes(q) ||
        c.bookCode.toLowerCase().includes(q) ||
        c.stationCode.toLowerCase().includes(q) ||
        (c.address || '').toLowerCase().includes(q)
    );
  }, [isCustomerListView, selectedCategory, comparison, itemSearch]);

  const activeGroup = groupByKey.get(selectedCategory) || null;

  const activeGroupMissingCustomers = useMemo(() => {
    if (!activeGroup) return [];
    const q = itemSearch.trim().toLowerCase();
    if (!q) return activeGroup.missingCustomers;
    return activeGroup.missingCustomers.filter(
      c =>
        c.customerCode.toLowerCase().includes(q) ||
        c.customerName.toLowerCase().includes(q) ||
        c.phoneNumber.toLowerCase().includes(q) ||
        c.bookCode.toLowerCase().includes(q) ||
        c.stationCode.toLowerCase().includes(q) ||
        (c.address || '').toLowerCase().includes(q)
    );
  }, [activeGroup, itemSearch]);

  const activeInvoices = useMemo(() => {
    if (isCustomerListView) return [];
    let base: MonthlyInvoiceRecord[] = [];
    if (selectedCategory === INVOICE_CAT_ALL) {
      base = comparison.trackedInvoices;
    } else if (selectedCategory === INVOICE_CAT_EXTRA) {
      base = comparison.invoicesNotInTotal;
    } else if (activeGroup) {
      base = activeGroup.invoices;
    }

    const q = itemSearch.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      inv =>
        inv.maKhang.toLowerCase().includes(q) ||
        inv.maKhtt.toLowerCase().includes(q) ||
        inv.tenKhang.toLowerCase().includes(q) ||
        inv.dthoaiDvu.toLowerCase().includes(q) ||
        inv.dchiKhang.toLowerCase().includes(q) ||
        inv.soSery.toLowerCase().includes(q)
    );
  }, [isCustomerListView, selectedCategory, comparison.trackedInvoices, comparison.invoicesNotInTotal, activeGroup, itemSearch]);

  const activeTitle = useMemo(() => {
    if (selectedCategory === INVOICE_CAT_WITHOUT) {
      return `Mã KH không có hóa đơn (So với Danh sách tổng)`;
    }
    if (selectedCategory === INVOICE_CAT_GROUP_MISSING) {
      return `Mã KH cùng (Tên + SĐT) gửi HĐ nhưng chưa có hóa đơn`;
    }
    if (selectedCategory === INVOICE_CAT_WITH) {
      return `Mã KH có hóa đơn (Khớp Danh sách tổng)`;
    }
    if (selectedCategory === INVOICE_CAT_ALL) {
      return `Tất cả Hóa đơn tháng (${groups.length} đơn vị)`;
    }
    if (selectedCategory === INVOICE_CAT_EXTRA) {
      return `Hóa đơn chưa có mã trong Danh sách tổng`;
    }
    return activeGroup
      ? `${activeGroup.id}. ${activeGroup.tenKhang} (${activeGroup.dthoaiDvu || 'Chưa có SĐT'})`
      : 'Khách hàng gửi Hóa đơn';
  }, [selectedCategory, activeGroup, groups.length]);

  const handleExportCurrent = () => {
    if (selectedCategory === INVOICE_CAT_WITHOUT) {
      exportCustomersWithoutInvoiceExcel(
        activeCustomers,
        'DanhSach_MaKH_KhongCoHoaDon'
      );
      return;
    }
    if (selectedCategory === INVOICE_CAT_GROUP_MISSING) {
      exportCustomersWithoutInvoiceExcel(
        activeCustomers,
        'DanhSach_NhomGuiHD_ChuaCoHoaDon'
      );
      return;
    }
    if (selectedCategory === INVOICE_CAT_WITH) {
      exportCustomersWithoutInvoiceExcel(
        activeCustomers,
        'DanhSach_MaKH_CoHoaDon'
      );
      return;
    }
    if (activeGroup) {
      exportInvoicesAsHoaDonThangExcel(
        activeInvoices,
        `HoaDonThang_${activeGroup.id}_${activeGroup.tenKhang}`,
        activeGroup.tenKhang
      );
      return;
    }
    exportInvoicesAsHoaDonThangExcel(
      activeInvoices,
      selectedCategory === INVOICE_CAT_EXTRA ? 'HoaDonThang_ChuaCoTrongDSTong' : 'HoaDonThang_TatCa',
      activeTitle
    );
  };

  return (
    <div className="flex-1 flex flex-col md:flex-row overflow-hidden h-full">
      {/* Sidebar Categories */}
      <aside
        className={twMerge(
          'w-full md:w-80 bg-white border-r border-slate-200 flex-col flex-shrink-0 h-full',
          mobilePane === 'categories' ? 'flex' : 'hidden md:flex'
        )}
      >
        <div className="p-4 border-b border-slate-100 bg-slate-50 shrink-0 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                Khách Hàng Gửi Hóa Đơn
              </label>
              <span className="text-[11px] font-bold text-indigo-700">
                {groups.length} đơn vị • {comparison.trackedInvoices.length} HĐ
              </span>
            </div>
            <button
              type="button"
              onClick={() => exportFullInvoiceComparisonExcel(monthlyInvoices, customers)}
              disabled={monthlyInvoices.length === 0}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold shrink-0 transition-colors disabled:opacity-40"
              title="Xuất toàn bộ thống kê + đối chiếu ra Excel"
            >
              <Download className="w-3.5 h-3.5" />
              Excel Tổng
            </button>
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Lọc theo Tên KH, SĐT, Mã KH..."
              value={categorySearch}
              onChange={(e) => setCategorySearch(e.target.value)}
              className="w-full text-xs border border-slate-200 rounded-lg pl-8 pr-2.5 py-1.5 bg-white outline-none focus:ring-1 focus:ring-indigo-500"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto py-2">
          {/* Đối chiếu với Danh sách tổng */}
          <div className="px-4 py-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
            Đối chiếu Danh sách tổng
          </div>

          <button
            type="button"
            onClick={() => {
              setSelectedCategory(INVOICE_CAT_WITHOUT);
              setItemSearch('');
              setMobilePane('list');
            }}
            className={twMerge(
              'w-full text-left px-4 py-2.5 flex items-center justify-between gap-2 transition-colors border-b border-slate-50',
              selectedCategory === INVOICE_CAT_WITHOUT
                ? 'bg-red-50 md:border-r-4 border-red-500'
                : 'hover:bg-slate-50 text-slate-700'
            )}
          >
            <div className="flex items-center gap-2 min-w-0">
              <UserX className="w-4 h-4 text-red-500 shrink-0" />
              <span className={twMerge('text-xs truncate', selectedCategory === INVOICE_CAT_WITHOUT ? 'font-bold text-red-700' : 'font-semibold')}>
                Không có hóa đơn (DS tổng)
              </span>
            </div>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-red-100 text-red-700 shrink-0">
              {comparison.withoutInvoiceCustomers.length} KH
            </span>
          </button>

          {comparison.groupMatchedMissingCustomers.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setSelectedCategory(INVOICE_CAT_GROUP_MISSING);
                setItemSearch('');
                setMobilePane('list');
              }}
              className={twMerge(
                'w-full text-left px-4 py-2.5 flex items-center justify-between gap-2 transition-colors border-b border-slate-50',
                selectedCategory === INVOICE_CAT_GROUP_MISSING
                  ? 'bg-amber-50 md:border-r-4 border-amber-500'
                  : 'hover:bg-slate-50 text-slate-700'
              )}
            >
              <div className="flex items-center gap-2 min-w-0">
                <UserX className="w-4 h-4 text-amber-600 shrink-0" />
                <span className={twMerge('text-xs truncate', selectedCategory === INVOICE_CAT_GROUP_MISSING ? 'font-bold text-amber-800' : 'font-semibold')}>
                  Cùng Tên+SĐT chưa có HĐ
                </span>
              </div>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 shrink-0">
                {comparison.groupMatchedMissingCustomers.length} mã
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setSelectedCategory(INVOICE_CAT_WITH);
              setItemSearch('');
              setMobilePane('list');
            }}
            className={twMerge(
              'w-full text-left px-4 py-2.5 flex items-center justify-between gap-2 transition-colors border-b border-slate-50',
              selectedCategory === INVOICE_CAT_WITH
                ? 'bg-emerald-50 md:border-r-4 border-emerald-600'
                : 'hover:bg-slate-50 text-slate-700'
            )}
          >
            <div className="flex items-center gap-2 min-w-0">
              <FileSpreadsheet className="w-4 h-4 text-emerald-600 shrink-0" />
              <span className={twMerge('text-xs truncate', selectedCategory === INVOICE_CAT_WITH ? 'font-bold text-emerald-800' : 'font-semibold')}>
                Có hóa đơn (DS tổng)
              </span>
            </div>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 shrink-0">
              {comparison.withInvoiceCustomers.length} KH
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setSelectedCategory(INVOICE_CAT_ALL);
              setItemSearch('');
              setMobilePane('list');
            }}
            className={twMerge(
              'w-full text-left px-4 py-2.5 flex items-center justify-between gap-2 transition-colors border-b border-slate-100',
              selectedCategory === INVOICE_CAT_ALL
                ? 'bg-indigo-50 md:border-r-4 border-indigo-600'
                : 'hover:bg-slate-50 text-slate-700'
            )}
          >
            <div className="flex items-center gap-2 min-w-0">
              <Receipt className="w-4 h-4 text-indigo-600 shrink-0" />
              <span className={twMerge('text-xs truncate', selectedCategory === INVOICE_CAT_ALL ? 'font-bold text-indigo-700' : 'font-semibold')}>
                Tất cả hóa đơn tháng
              </span>
            </div>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-700 shrink-0">
              {comparison.trackedInvoices.length} HĐ
            </span>
          </button>

          {comparison.invoicesNotInTotal.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setSelectedCategory(INVOICE_CAT_EXTRA);
                setItemSearch('');
                setMobilePane('list');
              }}
              className={twMerge(
                'w-full text-left px-4 py-2.5 flex items-center justify-between gap-2 transition-colors border-b border-slate-100',
                selectedCategory === INVOICE_CAT_EXTRA
                  ? 'bg-amber-50 md:border-r-4 border-amber-500'
                  : 'hover:bg-slate-50 text-slate-700'
              )}
            >
              <span className="text-xs font-semibold text-amber-800 truncate">
                Có HĐ nhưng ngoài DS tổng
              </span>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 shrink-0">
                {comparison.invoicesNotInTotal.length} HĐ
              </span>
            </button>
          )}

          {/* Theo từng đơn vị */}
          <div className="px-4 pt-3 pb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
            {groups.length} khách hàng gửi HĐ: {filteredGroups.length}
          </div>

          {filteredGroups.map(group => {
            const isSelected = selectedCategory === group.key;
            return (
              <div
                key={group.key}
                onClick={() => {
                  setSelectedCategory(group.key);
                  setItemSearch('');
                  setMobilePane('list');
                }}
                className={twMerge(
                  'px-4 py-3 cursor-pointer flex justify-between items-start gap-2 transition-colors border-b border-slate-50',
                  isSelected
                    ? 'bg-indigo-50 md:border-r-4 border-indigo-600'
                    : 'hover:bg-slate-50 text-slate-700'
                )}
              >
                <div className="min-w-0">
                  <p
                    className={twMerge(
                      'text-xs leading-snug break-words',
                      isSelected ? 'font-bold text-indigo-800' : 'font-semibold text-slate-800'
                    )}
                    title={group.tenKhang}
                  >
                    {group.id}. {group.tenKhang}
                  </p>
                  {group.note && (
                    <p className="text-[10px] text-amber-700 font-medium mt-0.5 break-words">
                      {group.note}
                    </p>
                  )}
                  <p className="text-[11px] font-mono text-slate-500 mt-0.5 flex items-start gap-1">
                    <Phone className="w-3 h-3 shrink-0 mt-0.5 text-slate-400" />
                    <span className="break-all">{group.dthoaiDvu || 'Chưa có SĐT'}</span>
                  </p>
                </div>
                <div className="flex flex-col items-end shrink-0 gap-0.5">
                  <span
                    className={twMerge(
                      'text-[10px] px-2 py-0.5 rounded-full font-bold',
                      isSelected ? 'bg-indigo-100 text-indigo-700' : 'bg-slate-100 text-slate-600'
                    )}
                  >
                    {group.invoices.length} HĐ
                  </span>
                  <span className="text-[9px] text-slate-400 font-medium">
                    {group.uniqueCustomerCodes.length} mã KH
                  </span>
                  {group.missingCustomers.length > 0 && (
                    <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">
                      -{group.missingCustomers.length} chưa HĐ
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </aside>

      {/* Main Content Area */}
      <section
        className={twMerge(
          'flex-1 flex flex-col bg-slate-50 overflow-hidden h-full',
          mobilePane === 'list' ? 'flex' : 'hidden md:flex'
        )}
      >
        {/* Top Bar */}
        <div className="bg-white border-b border-slate-200 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 shrink-0">
          <div className="flex items-start sm:items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setMobilePane('categories')}
              className="md:hidden p-1.5 -ml-1 text-slate-500 hover:text-slate-700 bg-slate-100 rounded-md shrink-0"
            >
              <ChevronRight className="w-5 h-5 rotate-180" />
            </button>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-black text-slate-900 break-words" title={activeTitle}>
                {activeTitle}
              </h2>
              <p className="text-xs text-slate-500 font-medium mt-0.5">
                {invoiceFileName ? `Nguồn: ${invoiceFileName}` : 'Nguồn: Google Sheet Hóa đơn tháng'}
                {' • '}
                {isCustomerListView
                  ? `${activeCustomers.length} khách hàng`
                  : `${activeInvoices.length} hóa đơn • Tổng tiền: ${activeInvoices
                      .reduce((s, r) => s + r.tienVcAmount, 0)
                      .toLocaleString('vi-VN')} đ${
                      activeGroup && activeGroup.missingCustomers.length > 0
                        ? ` • ${activeGroup.missingCustomers.length} mã cùng Tên+SĐT chưa có HĐ`
                        : ''
                    }`}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="relative flex-1 sm:flex-none">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Tìm mã KH, tên, SĐT, địa chỉ..."
                value={itemSearch}
                onChange={(e) => setItemSearch(e.target.value)}
                className="text-xs border border-slate-200 rounded-lg pl-8 pr-3 py-2 w-full sm:w-56 outline-none focus:ring-1 focus:ring-indigo-500 bg-slate-50"
              />
            </div>

            <button
              type="button"
              onClick={handleExportCurrent}
              disabled={isCustomerListView ? activeCustomers.length === 0 : activeInvoices.length === 0}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors disabled:opacity-40"
            >
              <Download className="w-3.5 h-3.5" />
              {isCustomerListView ? 'Xuất Excel DS này' : 'Xuất Excel (Hóa đơn tháng)'}
            </button>
          </div>
        </div>

        {/* Data Table */}
        <div className="flex-1 overflow-auto p-4 space-y-4">
          <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-x-auto">
            {isCustomerListView ? (
              <table className="w-full text-left border-collapse min-w-[960px]">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    <th className="p-3 w-12">STT</th>
                    <th className="p-3">Mã KH</th>
                    <th className="p-3">Tên khách hàng</th>
                    <th className="p-3">Số điện thoại</th>
                    <th className="p-3">Mã sổ</th>
                    <th className="p-3">Mã trạm</th>
                    <th className="p-3">Địa chỉ SD điện</th>
                    <th className="p-3">Trạng thái HĐ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {activeCustomers.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="p-10 text-center text-slate-400">
                        Không có khách hàng nào phù hợp.
                      </td>
                    </tr>
                  ) : (
                    activeCustomers.map((c, idx) => (
                      <tr key={`${c.customerCode}-${idx}`} className="hover:bg-slate-50 transition-colors">
                        <td className="p-3 text-slate-400 font-medium">{idx + 1}</td>
                        <td className="p-3 font-mono font-bold text-indigo-700 whitespace-nowrap">{c.customerCode}</td>
                        <td className="p-3 font-semibold text-slate-900">{c.customerName || '-'}</td>
                        <td className="p-3 font-mono text-slate-700 whitespace-nowrap">{c.phoneNumber || '-'}</td>
                        <td className="p-3 font-mono text-slate-600 whitespace-nowrap">{c.bookCode || '-'}</td>
                        <td className="p-3 font-mono text-slate-600 whitespace-nowrap">{c.stationCode || '-'}</td>
                        <td className="p-3 text-slate-600 max-w-xs truncate" title={c.electricityUsageAddress || c.address}>
                          {c.electricityUsageAddress || c.address || '-'}
                        </td>
                        <td className="p-3 whitespace-nowrap">
                          {selectedCategory === INVOICE_CAT_WITH ? (
                            <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-700 text-[10px] font-bold">
                              Có hóa đơn
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded bg-red-100 text-red-700 text-[10px] font-bold">
                              Không có hóa đơn
                            </span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            ) : (
              <table className="w-full text-left border-collapse min-w-[1100px]">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    <th className="p-3 w-12">STT</th>
                    <th className="p-3">MA_KHANG</th>
                    <th className="p-3">MA_KHTT</th>
                    <th className="p-3">TEN_KHANG</th>
                    <th className="p-3">DCHI_KHANG</th>
                    <th className="p-3 text-right">TIEN_VC</th>
                    <th className="p-3">NGAY_PHANH</th>
                    <th className="p-3">SO_SERY</th>
                    <th className="p-3">KIHIEU_SERY</th>
                    <th className="p-3">DTHOAI_DVU</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {activeInvoices.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="p-10 text-center text-slate-400">
                        Không có hóa đơn nào phù hợp.
                      </td>
                    </tr>
                  ) : (
                    activeInvoices.map((inv, idx) => (
                      <tr key={`${inv.maKhang}-${inv.soSery}-${idx}`} className="hover:bg-slate-50 transition-colors">
                        <td className="p-3 text-slate-400 font-medium">{idx + 1}</td>
                        <td className="p-3 font-mono font-bold text-indigo-700 whitespace-nowrap">{inv.maKhang}</td>
                        <td className="p-3 font-mono text-slate-600 whitespace-nowrap">{inv.maKhtt || '-'}</td>
                        <td className="p-3 font-semibold text-slate-900">{inv.tenKhang || '-'}</td>
                        <td className="p-3 text-slate-600 max-w-xs truncate" title={inv.dchiKhang}>
                          {inv.dchiKhang || '-'}
                        </td>
                        <td className="p-3 text-right font-mono font-bold text-emerald-700 whitespace-nowrap">
                          {inv.tienVcRaw || inv.tienVcAmount.toLocaleString('vi-VN')}
                        </td>
                        <td className="p-3 font-mono text-slate-700 whitespace-nowrap">{inv.ngayPhanh || '-'}</td>
                        <td className="p-3 font-mono text-slate-700 whitespace-nowrap">{inv.soSery || '-'}</td>
                        <td className="p-3 font-mono text-slate-600 whitespace-nowrap">{inv.kiHieuSery || '-'}</td>
                        <td className="p-3 font-mono font-semibold text-slate-800 whitespace-nowrap">{inv.dthoaiDvu || '-'}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            )}
          </div>

          {/* Mã KH cùng Tên + SĐT trong Danh sách tổng nhưng chưa có hóa đơn */}
          {!isCustomerListView && activeGroup && activeGroupMissingCustomers.length > 0 && (
            <div className="bg-white rounded-xl border border-amber-200 shadow-sm overflow-hidden">
              <div className="px-4 py-3 bg-amber-50 border-b border-amber-200 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-black text-amber-900 uppercase tracking-wider">
                    Mã KH cùng Tên + SĐT trong Danh sách tổng chưa có hóa đơn tháng ({activeGroupMissingCustomers.length} mã)
                  </h3>
                  <p className="text-[11px] text-amber-800 mt-0.5 font-medium">
                    Các mã khách hàng dưới đây trùng cả Tên khách hàng và Số điện thoại với nhóm này nhưng không có trong file Hóa đơn tháng.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    exportCustomersWithoutInvoiceExcel(
                      activeGroupMissingCustomers,
                      `ChuaCoHD_${activeGroup.tenKhang}_${activeGroup.dthoaiDvu || 'KhongSDT'}`
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                  Xuất Excel mã chưa có HĐ
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse min-w-[900px]">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      <th className="p-3 w-12">STT</th>
                      <th className="p-3">Mã KH</th>
                      <th className="p-3">Tên khách hàng</th>
                      <th className="p-3">Số điện thoại</th>
                      <th className="p-3">Mã sổ</th>
                      <th className="p-3">Mã trạm</th>
                      <th className="p-3">Địa chỉ SD điện</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {activeGroupMissingCustomers.map((c, idx) => (
                      <tr key={`${c.customerCode}-${idx}`} className="hover:bg-amber-50/40 transition-colors">
                        <td className="p-3 text-slate-400 font-medium">{idx + 1}</td>
                        <td className="p-3 font-mono font-bold text-amber-800 whitespace-nowrap">{c.customerCode}</td>
                        <td className="p-3 font-semibold text-slate-900">{c.customerName || '-'}</td>
                        <td className="p-3 font-mono text-slate-700 whitespace-nowrap">{c.phoneNumber || '-'}</td>
                        <td className="p-3 font-mono text-slate-600 whitespace-nowrap">{c.bookCode || '-'}</td>
                        <td className="p-3 font-mono text-slate-600 whitespace-nowrap">{c.stationCode || '-'}</td>
                        <td className="p-3 text-slate-600 max-w-xs truncate" title={c.electricityUsageAddress || c.address}>
                          {c.electricityUsageAddress || c.address || '-'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
