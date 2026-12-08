import { useMemo, useState } from 'react';
import { Customer } from '../types/customer';
import {
  compareShbtWithProduction12,
  exportShbtProduction12Excel,
  Production12Dataset,
  SHBT_HIGH_PRODUCTION_THRESHOLD,
} from '../utils/production12Utils';
import { Download, Search, Zap, AlertCircle, CheckCircle2, FileSpreadsheet } from 'lucide-react';
import { twMerge } from 'tailwind-merge';

export const PROD12_CAT_OVER400 = 'over400';
export const PROD12_CAT_ALL_SHBT = 'all_shbt';
export const PROD12_CAT_UNDER400 = 'under400';
export const PROD12_CAT_MISSING = 'missing_sl12';
export const PROD12_MONTH_PREFIX = 'month_';

interface Production12DetailsProps {
  customers: Customer[];
  production12Data: Production12Dataset | null;
  initialCategory?: string | null;
  production12FileName?: string | null;
}

export function Production12Details({
  customers,
  production12Data,
  initialCategory,
  production12FileName,
}: Production12DetailsProps) {
  const [selectedCategory, setSelectedCategory] = useState<string>(
    initialCategory || PROD12_CAT_OVER400
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [mobilePane, setMobilePane] = useState<'categories' | 'list'>(
    initialCategory ? 'list' : 'categories'
  );

  const stats = useMemo(
    () => compareShbtWithProduction12(production12Data, customers),
    [production12Data, customers]
  );

  const selectedMonthIdx = useMemo(() => {
    if (!selectedCategory.startsWith(PROD12_MONTH_PREFIX)) return null;
    const parsed = Number(selectedCategory.slice(PROD12_MONTH_PREFIX.length));
    return Number.isInteger(parsed) && parsed >= 0 && parsed < stats.monthHeaders.length
      ? parsed
      : null;
  }, [selectedCategory, stats.monthHeaders.length]);

  const isMissingView = selectedCategory === PROD12_CAT_MISSING;

  const baseRows = useMemo(() => {
    if (selectedMonthIdx !== null) {
      return stats.over400Rows.filter(
        r => (r.record.monthlyValues[selectedMonthIdx] ?? 0) > SHBT_HIGH_PRODUCTION_THRESHOLD
      );
    }
    if (selectedCategory === PROD12_CAT_ALL_SHBT) return stats.matchedShbtRows;
    if (selectedCategory === PROD12_CAT_UNDER400) return stats.underOrEqual400Rows;
    return stats.over400Rows;
  }, [selectedCategory, selectedMonthIdx, stats]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return baseRows;
    return baseRows.filter(item => {
      const r = item.record;
      return (
        r.maKhang.toLowerCase().includes(q) ||
        r.tenKhang.toLowerCase().includes(q) ||
        r.diachiCto.toLowerCase().includes(q) ||
        r.maTram.toLowerCase().includes(q) ||
        r.maSogcs.toLowerCase().includes(q) ||
        item.customer.phoneNumber.toLowerCase().includes(q)
      );
    });
  }, [baseRows, searchQuery]);

  const filteredMissing = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return stats.missingInProductionCustomers;
    return stats.missingInProductionCustomers.filter(c => {
      return (
        c.customerCode.toLowerCase().includes(q) ||
        c.customerName.toLowerCase().includes(q) ||
        (c.electricityUsageAddress || c.address || '').toLowerCase().includes(q) ||
        c.stationCode.toLowerCase().includes(q) ||
        c.bookCode.toLowerCase().includes(q)
      );
    });
  }, [stats.missingInProductionCustomers, searchQuery]);

  const activeTitle = useMemo(() => {
    if (selectedMonthIdx !== null) {
      return `KH SHBT có ${stats.monthHeaders[selectedMonthIdx]} > 400 kW`;
    }
    if (selectedCategory === PROD12_CAT_ALL_SHBT) return 'Tất cả KH Sinh hoạt (SHBT) có trong Sản lượng 12';
    if (selectedCategory === PROD12_CAT_UNDER400) return 'KH Sinh hoạt (SHBT) có tất cả các tháng ≤ 400 kW';
    if (selectedCategory === PROD12_CAT_MISSING) return 'KH Sinh hoạt (SHBT) chưa có trong Sản lượng 12';
    return 'KH Sinh hoạt (SHBT) có sản lượng tháng > 400 kW';
  }, [selectedCategory, selectedMonthIdx, stats.monthHeaders]);

  const handleExportCurrent = () => {
    if (isMissingView) return;
    const fileSuffix =
      selectedMonthIdx !== null
        ? `SanLuong12_SHBT_${stats.monthHeaders[selectedMonthIdx]}_Tren400kW`
        : selectedCategory === PROD12_CAT_ALL_SHBT
          ? 'SanLuong12_TatCa_SHBT'
          : selectedCategory === PROD12_CAT_UNDER400
            ? 'SanLuong12_SHBT_DuoiBang400kW'
            : 'SanLuong12_SHBT_Tren400kW';

    exportShbtProduction12Excel(
      filteredRows,
      stats.monthHeaders,
      stats.avgHeader,
      fileSuffix
    );
  };

  return (
    <div className="flex-1 flex flex-col md:flex-row overflow-hidden h-full">
      {/* Sidebar */}
      <aside
        className={twMerge(
          'w-full md:w-80 bg-white border-r border-slate-200 flex-col flex-shrink-0 h-full',
          mobilePane === 'categories' ? 'flex' : 'hidden md:flex'
        )}
      >
        <div className="p-4 border-b border-slate-100 bg-slate-50 shrink-0 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div>
              <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                Sản lượng 12 (SHBT)
              </label>
              <span className="text-[11px] font-bold text-rose-700">
                {stats.over400Rows.length} / {stats.matchedShbtRows.length} KH &gt; 400 kW
              </span>
            </div>
            <button
              type="button"
              onClick={() =>
                exportShbtProduction12Excel(
                  stats.over400Rows,
                  stats.monthHeaders,
                  stats.avgHeader,
                  'SanLuong12_SHBT_Tren400kW'
                )
              }
              disabled={stats.over400Rows.length === 0}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold shrink-0 transition-colors disabled:opacity-40"
              title="Xuất Excel danh sách KH SHBT > 400 kW (giống mẫu Sản lượng 12)"
            >
              <Download className="w-3.5 h-3.5" />
              Xuất &gt;400
            </button>
          </div>
          {production12FileName && (
            <p className="text-[10px] text-emerald-700 font-semibold truncate" title={production12FileName}>
              File: {production12FileName}
            </p>
          )}
        </div>

        <div className="flex-1 overflow-y-auto py-2">
          <div className="px-4 py-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
            Phân nhóm khách hàng SHBT
          </div>

          <button
            type="button"
            onClick={() => {
              setSelectedCategory(PROD12_CAT_OVER400);
              setMobilePane('list');
            }}
            className={twMerge(
              'w-full text-left px-4 py-2.5 flex items-center justify-between text-xs border-l-4 transition-colors',
              selectedCategory === PROD12_CAT_OVER400
                ? 'bg-rose-50 text-rose-800 border-rose-600 font-bold'
                : 'border-transparent text-slate-700 hover:bg-slate-50 font-medium'
            )}
          >
            <span className="flex items-center gap-2">
              <Zap className="w-3.5 h-3.5 text-rose-600 shrink-0" />
              Có tháng &gt; 400 kW
            </span>
            <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-rose-100 text-rose-700">
              {stats.over400Rows.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setSelectedCategory(PROD12_CAT_ALL_SHBT);
              setMobilePane('list');
            }}
            className={twMerge(
              'w-full text-left px-4 py-2.5 flex items-center justify-between text-xs border-l-4 transition-colors',
              selectedCategory === PROD12_CAT_ALL_SHBT
                ? 'bg-indigo-50 text-indigo-800 border-indigo-600 font-bold'
                : 'border-transparent text-slate-700 hover:bg-slate-50 font-medium'
            )}
          >
            <span className="flex items-center gap-2">
              <FileSpreadsheet className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
              Tất cả KH SHBT (SL 12)
            </span>
            <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
              {stats.matchedShbtRows.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setSelectedCategory(PROD12_CAT_UNDER400);
              setMobilePane('list');
            }}
            className={twMerge(
              'w-full text-left px-4 py-2.5 flex items-center justify-between text-xs border-l-4 transition-colors',
              selectedCategory === PROD12_CAT_UNDER400
                ? 'bg-emerald-50 text-emerald-800 border-emerald-600 font-bold'
                : 'border-transparent text-slate-700 hover:bg-slate-50 font-medium'
            )}
          >
            <span className="flex items-center gap-2">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              Cả 12 tháng ≤ 400 kW
            </span>
            <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700">
              {stats.underOrEqual400Rows.length}
            </span>
          </button>

          {stats.missingInProductionCustomers.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setSelectedCategory(PROD12_CAT_MISSING);
                setMobilePane('list');
              }}
              className={twMerge(
                'w-full text-left px-4 py-2.5 flex items-center justify-between text-xs border-l-4 transition-colors',
                selectedCategory === PROD12_CAT_MISSING
                  ? 'bg-amber-50 text-amber-800 border-amber-600 font-bold'
                  : 'border-transparent text-slate-700 hover:bg-slate-50 font-medium'
              )}
            >
              <span className="flex items-center gap-2">
                <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                SHBT chưa có SL 12
              </span>
              <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-700">
                {stats.missingInProductionCustomers.length}
              </span>
            </button>
          )}

          <div className="px-4 pt-4 pb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
            Lọc theo từng tháng (&gt; 400 kW)
          </div>

          {stats.monthHeaders.map((monthLabel, idx) => {
            const catKey = `${PROD12_MONTH_PREFIX}${idx}`;
            const count = stats.monthOver400Counts[idx] || 0;
            return (
              <button
                key={catKey}
                type="button"
                onClick={() => {
                  setSelectedCategory(catKey);
                  setMobilePane('list');
                }}
                className={twMerge(
                  'w-full text-left px-4 py-2 flex items-center justify-between text-xs border-l-4 transition-colors',
                  selectedCategory === catKey
                    ? 'bg-rose-50 text-rose-800 border-rose-600 font-bold'
                    : 'border-transparent text-slate-700 hover:bg-slate-50 font-medium'
                )}
              >
                <span className="font-mono">{monthLabel}</span>
                <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-rose-50 text-rose-700">
                  {count}
                </span>
              </button>
            );
          })}
        </div>
      </aside>

      {/* Main Content */}
      <div
        className={twMerge(
          'flex-1 flex flex-col overflow-hidden bg-slate-50',
          mobilePane === 'list' ? 'flex' : 'hidden md:flex'
        )}
      >
        {/* Top Toolbar */}
        <div className="bg-white border-b border-slate-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobilePane('categories')}
              className="md:hidden px-2.5 py-1.5 rounded-lg bg-slate-100 text-slate-700 text-xs font-bold shrink-0"
            >
              Danh mục
            </button>
            <div className="min-w-0">
              <h2 className="text-sm font-black text-slate-900 truncate">{activeTitle}</h2>
              <p className="text-[11px] text-slate-500 font-medium">
                {isMissingView
                  ? `${filteredMissing.length} mã KH Sinh hoạt (SHBT) trong Danh sách tổng chưa có trong Sản lượng 12`
                  : `${filteredRows.length} khách hàng SHBT • Các tháng > 400 kW được tô màu đỏ đậm`}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-full sm:w-64">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Tìm mã KH, tên, địa chỉ, trạm..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full text-xs border border-slate-200 rounded-xl pl-8 pr-3 py-2 bg-slate-50 focus:bg-white outline-none focus:ring-2 focus:ring-rose-500"
              />
            </div>
            {!isMissingView && (
              <button
                type="button"
                onClick={handleExportCurrent}
                disabled={filteredRows.length === 0}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white transition-colors disabled:opacity-40 shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                Xuất Excel (mẫu Sản lượng 12)
              </button>
            )}
          </div>
        </div>

        {/* Table Container */}
        <div className="flex-1 overflow-auto p-4">
          <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-x-auto">
            {isMissingView ? (
              <table className="w-full text-left border-collapse min-w-[900px]">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    <th className="p-3 w-12">STT</th>
                    <th className="p-3">Mã KH</th>
                    <th className="p-3">Tên khách hàng</th>
                    <th className="p-3">Địa chỉ SD điện</th>
                    <th className="p-3">Mã trạm</th>
                    <th className="p-3">Mã sổ</th>
                    <th className="p-3">SĐT</th>
                    <th className="p-3">Chuỗi giá</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {filteredMissing.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="p-10 text-center text-slate-400">
                        Không có khách hàng SHBT nào thiếu trong Sản lượng 12.
                      </td>
                    </tr>
                  ) : (
                    filteredMissing.map((c, idx) => (
                      <tr key={`${c.customerCode}-${idx}`} className="hover:bg-slate-50">
                        <td className="p-3 text-slate-400">{idx + 1}</td>
                        <td className="p-3 font-mono font-bold text-indigo-700 whitespace-nowrap">{c.customerCode}</td>
                        <td className="p-3 font-semibold text-slate-900">{c.customerName}</td>
                        <td className="p-3 text-slate-600">{c.electricityUsageAddress || c.address || '-'}</td>
                        <td className="p-3 font-mono text-slate-600">{c.stationCode || '-'}</td>
                        <td className="p-3 font-mono text-slate-600">{c.bookCode || '-'}</td>
                        <td className="p-3 font-mono text-slate-600">{c.phoneNumber || '-'}</td>
                        <td className="p-3 text-[11px] text-slate-500">{c.priceString}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            ) : (
              <table className="w-full text-left border-collapse min-w-[1650px]">
                <thead>
                  <tr className="bg-slate-100 border-b border-slate-200 text-[10px] font-bold uppercase tracking-wider text-slate-600">
                    <th className="p-2.5 w-10 text-center sticky left-0 bg-slate-100 z-10">STT</th>
                    <th className="p-2.5 sticky left-10 bg-slate-100 z-10">MA_KHANG</th>
                    <th className="p-2.5">MA_TRAM</th>
                    <th className="p-2.5 min-w-[180px]">TEN_KHANG</th>
                    <th className="p-2.5 min-w-[220px]">DIACHI_CTO</th>
                    <th className="p-2.5">MA_SOGCS</th>
                    <th className="p-2.5">LO_TRINH</th>
                    <th className="p-2.5">MA_KVUC</th>
                    <th className="p-2.5">NGAY_KHAITHAC</th>
                    {stats.monthHeaders.map((m, idx) => (
                      <th
                        key={m}
                        className={twMerge(
                          'p-2.5 text-right whitespace-nowrap',
                          selectedMonthIdx === idx ? 'bg-rose-100 text-rose-800' : ''
                        )}
                      >
                        {m}
                      </th>
                    ))}
                    <th className="p-2.5 text-right whitespace-nowrap bg-slate-200/70 text-slate-800">
                      {stats.avgHeader}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {filteredRows.length === 0 ? (
                    <tr>
                      <td colSpan={10 + stats.monthHeaders.length} className="p-10 text-center text-slate-400">
                        Không có dữ liệu Sản lượng 12 phù hợp.
                      </td>
                    </tr>
                  ) : (
                    filteredRows.map((item, idx) => {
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
                          <td className="p-2.5 text-slate-600 max-w-[260px] truncate" title={r.diachiCto}>
                            {r.diachiCto || '-'}
                          </td>
                          <td className="p-2.5 font-mono text-slate-600 whitespace-nowrap">{r.maSogcs || '-'}</td>
                          <td className="p-2.5 font-mono text-slate-600 whitespace-nowrap">{r.loTrinh || '-'}</td>
                          <td className="p-2.5 font-mono text-slate-600 whitespace-nowrap">{r.maKvuc || '-'}</td>
                          <td className="p-2.5 font-mono text-slate-500 whitespace-nowrap">{r.ngayKhaithac || '-'}</td>
                          {stats.monthHeaders.map((_, mIdx) => {
                            const val = r.monthlyValues[mIdx] ?? 0;
                            const isOver400 = val > SHBT_HIGH_PRODUCTION_THRESHOLD;
                            return (
                              <td
                                key={mIdx}
                                className={twMerge(
                                  'p-2.5 text-right font-mono whitespace-nowrap',
                                  isOver400
                                    ? 'text-red-600 bg-red-50 font-extrabold'
                                    : 'text-slate-700 font-medium',
                                  selectedMonthIdx === mIdx && isOver400 ? 'ring-1 ring-inset ring-red-300' : ''
                                )}
                              >
                                {val.toLocaleString('en-US')}
                              </td>
                            );
                          })}
                          <td
                            className={twMerge(
                              'p-2.5 text-right font-mono font-bold whitespace-nowrap bg-slate-50',
                              r.tongBq12Thang > SHBT_HIGH_PRODUCTION_THRESHOLD ? 'text-red-600' : 'text-slate-900'
                            )}
                          >
                            {r.tongBq12Thang.toLocaleString('en-US')}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
