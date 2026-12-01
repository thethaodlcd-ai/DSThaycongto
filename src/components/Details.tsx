import { useState, useMemo, useEffect, type ReactNode } from 'react';
import * as XLSX from 'xlsx';
import { Customer } from '../types/customer';
import { ChevronRight, FileSpreadsheet, MapPin, Phone, Zap, MonitorSmartphone, Share, User, Hash, Download } from 'lucide-react';
import { twMerge } from 'tailwind-merge';
import { isExpiringSoonOrOverdue, isTargetYear } from '../utils/dateHelpers';
import { exportContractSigningToExcel, isPB1508Customer, summarizeContractAssignees, UNASSIGNED_LABEL } from '../utils/contractSigningUtils';
import { classifyCustomerType, isShbtCustomer, MAIN_CUSTOMER_TYPE_LABELS } from '../utils/customerClassification';

import { FieldWorkSection } from './FieldWorkSection';

interface DetailsProps {
  customers: Customer[];
  mode: 'books' | 'stations' | 'all' | 'overdue' | 'phase1' | 'phase3' | 'types' | 'tiRatios' | 'notesAndSolar' | 'phase1Direct' | 'phase1Indirect' | 'phase3Direct' | 'phase3Indirect' | 'excludeSpecificPrices' | 'periodic2026' | 'replaced2026' | 'changedCustomers' | 'removedCustomers' | 'newCustomers' | 'customerTypes' | 'customersWithPE' | 'changed' | 'unchanged' | 'contractSigning';
  isPricingTab?: boolean;
  initialCategory?: string | null;
  stationNames?: Record<string, string>;
  sourcePointStationCodes?: Set<string>;
}

export function Details({ customers, mode, isPricingTab, initialCategory, stationNames, sourcePointStationCodes }: DetailsProps) {
  const [selectedBookCode, setSelectedBookCode] = useState<string | null>(null);
  const [selectedCustomerCode, setSelectedCustomerCode] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [pricingStatusFilter, setPricingStatusFilter] = useState<'all' | 'changed' | 'unchanged'>('all');
  const [stationBookFilter, setStationBookFilter] = useState<string>('all');
  const [mobilePane, setMobilePane] = useState<'categories' | 'list' | 'detail'>('categories');

  const { groupedCustomers, stationCodeByGroup } = useMemo(() => {
    const groups: Record<string, Customer[]> = {};
    const stationCodeMap: Record<string, string> = {};
    const currentCustomers = customers.filter(c => c.status !== 'removed');

    if (mode === 'all') {
      groups['Tất cả khách hàng'] = currentCustomers;
    } else if (mode === 'changedCustomers') {
      groups['Khách hàng có thay đổi'] = currentCustomers.filter(c => c.changes && Object.keys(c.changes).length > 0);
    } else if (mode === 'customersWithPE') {
      const peCustomers = currentCustomers
        .filter(c => c.customerCode && c.customerCode.includes('PE'))
        .sort((a, b) => {
          // Extract numbers from PE string, e.g. "PE123" -> 123
          const numA = parseInt((a.customerCode || '').replace(/\D/g, ''), 10) || 0;
          const numB = parseInt((b.customerCode || '').replace(/\D/g, ''), 10) || 0;
          return numA - numB;
        });

      groups['Tất cả KH có PE'] = peCustomers;
      MAIN_CUSTOMER_TYPE_LABELS.forEach(label => {
        groups[label] = [];
      });
      const otherPe: Customer[] = [];
      peCustomers.forEach(c => {
        const label = classifyCustomerType(c.priceString);
        if (label === 'Khác') {
          otherPe.push(c);
        } else {
          groups[label].push(c);
        }
      });
      if (otherPe.length > 0) {
        groups['Khác'] = otherPe;
      }
    } else if (mode === 'overdue') {
      groups['QUÁ HẠN KIỂN ĐINH (%)'] = currentCustomers.filter(c => isExpiringSoonOrOverdue(c.inspectionExpiry));
    } else if (mode === 'periodic2026') {
      groups['Thay định kỳ 2026'] = currentCustomers.filter(c => isTargetYear(c.inspectionExpiry, 2026));
    } else if (mode === 'replaced2026') {
      groups['Đã thay'] = currentCustomers.filter(c => c.isReplaced);
    } else if (mode === 'removedCustomers') {
      const removed = customers.filter(c => c.status === 'removed');
      groups['Khách hàng 1 Pha'] = removed.filter(c => String(c.phases).includes('1'));
      groups['Khách hàng 3 Pha'] = removed.filter(c => String(c.phases).includes('3'));
    } else if (mode === 'newCustomers') {
      const news = currentCustomers.filter(c => c.status === 'new');
      groups['Khách hàng 1 Pha'] = news.filter(c => String(c.phases).includes('1'));
      groups['Khách hàng 3 Pha'] = news.filter(c => String(c.phases).includes('3'));
    } else if (mode === 'customerTypes') {
      groups['Sinh hoạt (SHBT)'] = [];
      groups['Bệnh viện - Trường học (CQBV)'] = [];
      groups['Cơ quan hành chính (CQHC)'] = [];
      groups['Kinh doanh (KDDV)'] = [];
      groups['Sản xuất (SXBT)'] = [];
      groups['Nhiều loại giá (Hỗn hợp)'] = [];
      groups['Khác'] = [];

      currentCustomers.forEach(c => {
        const p = c.priceString || '';
        const hasSHBT = p.includes('SHBT');
        const hasCQBV = p.includes('CQBV');
        const hasCQHC = p.includes('CQHC');
        const hasKDDV = p.includes('KDDV');
        const hasSXBT = p.includes('SXBT');
        
        const matchCount = [hasSHBT, hasCQBV, hasCQHC, hasKDDV, hasSXBT].filter(Boolean).length;
        
        if (matchCount > 1) {
          groups['Nhiều loại giá (Hỗn hợp)'].push(c);
        } else if (matchCount === 0) {
          groups['Khác'].push(c);
        } else {
          if (hasSHBT) groups['Sinh hoạt (SHBT)'].push(c);
          else if (hasCQBV) groups['Bệnh viện - Trường học (CQBV)'].push(c);
          else if (hasCQHC) groups['Cơ quan hành chính (CQHC)'].push(c);
          else if (hasKDDV) groups['Kinh doanh (KDDV)'].push(c);
          else if (hasSXBT) groups['Sản xuất (SXBT)'].push(c);
        }
      });

      // Remove empty categories
      Object.keys(groups).forEach(k => {
        if (groups[k].length === 0) delete groups[k];
      });
    } else if (mode === 'phase1') {
      groups['Khách hàng 1 Pha'] = currentCustomers.filter(c => String(c.phases).includes('1'));
    } else if (mode === 'phase3') {
      groups['Khách hàng 3 Pha'] = currentCustomers.filter(c => String(c.phases).includes('3'));
    } else if (mode === 'types') {
      for (const customer of currentCustomers) {
        const key = customer.typeCode || 'Không có mã chủng loại';
        if (!groups[key]) groups[key] = [];
        groups[key].push(customer);
      }
    } else if (mode === 'tiRatios') {
      for (const customer of currentCustomers) {
        const key = customer.tiRatio || 'Không có tỷ số TI';
        if (!groups[key]) groups[key] = [];
        groups[key].push(customer);
      }
    } else if (mode === 'notesAndSolar') {
      groups['Khách hàng NLMT'] = currentCustomers.filter(c => c.notes?.trim() || c.solarPower?.trim());
    } else if (mode === 'phase1Direct') {
      groups['1 Pha Trực Tiếp'] = currentCustomers.filter(c => String(c.phases).includes('1') && String(c.directIndirectType).toLowerCase().includes('trực tiếp'));
    } else if (mode === 'phase1Indirect') {
      groups['1 Pha Gián Tiếp'] = currentCustomers.filter(c => String(c.phases).includes('1') && String(c.directIndirectType).toLowerCase().includes('gián tiếp'));
    } else if (mode === 'phase3Direct') {
      groups['3 Pha Trực Tiếp'] = currentCustomers.filter(c => String(c.phases).includes('3') && String(c.directIndirectType).toLowerCase().includes('trực tiếp'));
    } else if (mode === 'phase3Indirect') {
      const p3Indirect = currentCustomers.filter(
        c => String(c.phases).includes('3') && String(c.directIndirectType).toLowerCase().includes('gián tiếp')
      );
      groups['3 Pha Gián Tiếp'] = p3Indirect;

      if (isPricingTab) {
        const tiMap = new Map<string, Customer[]>();
        p3Indirect.forEach(c => {
          const ratio = String(c.tiRatio || '').trim() || 'Không có tỷ số TI';
          const list = tiMap.get(ratio) || [];
          list.push(c);
          tiMap.set(ratio, list);
        });

        Array.from(tiMap.entries())
          .sort(([a], [b]) => {
            if (a === 'Không có tỷ số TI') return 1;
            if (b === 'Không có tỷ số TI') return -1;
            const numA = parseInt(a.split('/')[0], 10);
            const numB = parseInt(b.split('/')[0], 10);
            if (!isNaN(numA) && !isNaN(numB) && numA !== numB) return numA - numB;
            return a.localeCompare(b);
          })
          .forEach(([ratio, list]) => {
            groups[`Tỷ số TI: ${ratio}`] = list;
          });
      }
    } else if (mode === 'changed') {
      groups['Khách Hàng Đã Thay'] = currentCustomers.filter(c => c.hasPricingChanged);
    } else if (mode === 'unchanged') {
      groups['Khách Hàng Chưa Thay'] = currentCustomers.filter(c => !c.hasPricingChanged);
    } else if (mode === 'excludeSpecificPrices') {
      groups['KH Không Thuộc Nhóm Đổi Giá'] = currentCustomers.filter(c => {
        const p = String(c.priceString).replace(/\s+/g, '').toUpperCase();
        return p !== "BT:100%*KDDV-A;CD:100%*KDDV-A;TD:100%*KDDV-A" && 
               p !== "BT:100%*SXBT-A;CD:100%*SXBT-A;TD:100%*SXBT-A" && 
               p !== "BT:100%*3007-KDDV-A;CD:100%*5174-KDDV-A;TD:100%*1830-KDDV-A" && 
               p !== "BT:100%*1896-SXBT-A;CD:100%*3474-SXBT-A;TD:100%*1241-SXBT-A";
      });
    } else if (mode === 'contractSigning') {
      const pb1508 = currentCustomers.filter(isPB1508Customer);
      const signed = pb1508.filter(c => c.contractSigning?.isSigned);
      const unsigned = pb1508.filter(c => !c.contractSigning?.isSigned);

      groups['Đã ký HĐ lại'] = signed;
      groups['Chưa ký HĐ lại'] = unsigned;
      groups['Chưa ký - Sinh hoạt (SHBT)'] = unsigned.filter(isShbtCustomer);
      groups['Chưa ký - Ngoài sinh hoạt'] = unsigned.filter(c => !isShbtCustomer(c));

      const assigneeStats = summarizeContractAssignees(pb1508);
      assigneeStats.forEach(item => {
        if (item.unsignedCount > 0) {
          groups[`Chưa ký - Người giao: ${item.assignee}`] = unsigned.filter(
            c => (String(c.contractAssignee || '').trim() || UNASSIGNED_LABEL) === item.assignee
          );
        }
      });

      const reasonMap = new Map<string, Customer[]>();
      signed.forEach(c => {
        const reason = c.contractSigning?.maLdo || 'Khác';
        const list = reasonMap.get(reason) || [];
        list.push(c);
        reasonMap.set(reason, list);
      });

      Array.from(reasonMap.entries())
        .sort((a, b) => b[1].length - a[1].length)
        .forEach(([reason, list]) => {
          groups[`Lý do: ${reason}`] = list;
        });

      groups['Tất cả KH PB1508'] = pb1508;
    } else if (mode === 'stations') {
      for (const customer of currentCustomers) {
        const code = String(customer.stationCode || '').trim();
        const stName = code ? stationNames?.[code] : undefined;
        const key = !code ? 'Không có mã trạm' : stName ? `${code}-${stName}` : code;
        if (!groups[key]) {
          groups[key] = [];
          if (code) stationCodeMap[key] = code;
        }
        groups[key].push(customer);
      }
    } else {
      for (const customer of currentCustomers) {
        const key = customer.bookCode || 'Không có mã sổ';
        if (!groups[key]) groups[key] = [];
        groups[key].push(customer);
      }
    }
    return { groupedCustomers: groups, stationCodeByGroup: stationCodeMap };
  }, [customers, mode, stationNames, isPricingTab]);

  const bookCodes = useMemo(
    () => (
      mode === 'contractSigning' || mode === 'customersWithPE' || (isPricingTab && mode === 'phase3Indirect')
        ? Object.keys(groupedCustomers)
        : Object.keys(groupedCustomers).sort()
    ),
    [groupedCustomers, mode, isPricingTab]
  );

  // Sync initialCategory when navigated from Overview
  useEffect(() => {
    if (initialCategory && bookCodes.includes(initialCategory)) {
      setSelectedBookCode(initialCategory);
      setSelectedCustomerCode(groupedCustomers[initialCategory]?.[0]?.customerCode || null);
      setSearch('');
      setMobilePane('list');
    }
  }, [initialCategory, mode, bookCodes, groupedCustomers]);

  // Reset selectedbookCode if it's no longer valid 
  useEffect(() => {
    if (selectedBookCode && !bookCodes.includes(selectedBookCode)) {
      setSelectedBookCode(bookCodes.length > 0 ? bookCodes[0] : null);
      setSelectedCustomerCode(null);
      setSearch('');
    }
  }, [bookCodes, selectedBookCode]);

  // Auto-select first book and first customer on desktop
  useEffect(() => {
    const isDesktop = window.matchMedia('(min-width: 768px)').matches;
    if (isDesktop && bookCodes.length > 0 && !selectedBookCode) {
      setSelectedBookCode(bookCodes[0]);
    }
  }, [bookCodes, selectedBookCode]);

  useEffect(() => {
    const isDesktop = window.matchMedia('(min-width: 768px)').matches;
    if (isDesktop && selectedBookCode && groupedCustomers[selectedBookCode] && !selectedCustomerCode) {
      setSelectedCustomerCode(groupedCustomers[selectedBookCode][0]?.customerCode || null);
    }
  }, [selectedBookCode, groupedCustomers, selectedCustomerCode]);

  useEffect(() => {
    setPricingStatusFilter('all');
    setStationBookFilter('all');
  }, [mode, selectedBookCode]);

  const activeBookCustomers = selectedBookCode ? (groupedCustomers[selectedBookCode] || []) : [];

  const matchedSourceStationCount = useMemo(() => {
    if (mode !== 'stations' || !sourcePointStationCodes) return 0;
    return bookCodes.filter(code => {
      const stCode = stationCodeByGroup[code];
      return Boolean(stCode && sourcePointStationCodes.has(stCode));
    }).length;
  }, [mode, bookCodes, stationCodeByGroup, sourcePointStationCodes]);

  const renderStationLabel = (fullLabel: string, rawCode?: string) => {
    const isMatched = Boolean(rawCode && sourcePointStationCodes?.has(rawCode));
    if (!isMatched || !rawCode) return fullLabel;
    if (fullLabel.startsWith(rawCode)) {
      return (
        <>
          <span className="inline-block bg-yellow-300 text-yellow-950 font-black px-1.5 py-0.5 rounded">
            {rawCode}
          </span>
          <span>{fullLabel.slice(rawCode.length)}</span>
        </>
      );
    }
    return (
      <span className="inline-block bg-yellow-300 text-yellow-950 font-black px-1.5 py-0.5 rounded">
        {fullLabel}
      </span>
    );
  };

  const stationBooks = useMemo(() => {
    if (mode !== 'stations') return [];
    const bookMap = new Map<string, Customer[]>();
    activeBookCustomers.forEach(c => {
      const bk = String(c.bookCode || '').trim() || 'Không có mã sổ';
      const list = bookMap.get(bk) || [];
      list.push(c);
      bookMap.set(bk, list);
    });
    return Array.from(bookMap.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [activeBookCustomers, mode]);

  const pricingStatusCounts = useMemo(() => {
    const changed = activeBookCustomers.filter(c => c.hasPricingChanged).length;
    const unchanged = activeBookCustomers.length - changed;
    return { changed, unchanged };
  }, [activeBookCustomers]);

  const filteredCustomers = useMemo(() => {
    let list = activeBookCustomers;
    if (mode === 'stations' && stationBookFilter !== 'all') {
      list = list.filter(c => (String(c.bookCode || '').trim() || 'Không có mã sổ') === stationBookFilter);
    }
    if (isPricingTab && mode !== 'changed' && mode !== 'unchanged') {
      if (pricingStatusFilter === 'changed') {
        list = list.filter(c => c.hasPricingChanged);
      } else if (pricingStatusFilter === 'unchanged') {
        list = list.filter(c => !c.hasPricingChanged);
      }
    }
    if (!search.trim()) return list;
    const lowerQuery = search.toLowerCase();
    return list.filter(
      c => c.customerName.toLowerCase().includes(lowerQuery) || c.customerCode.toLowerCase().includes(lowerQuery)
    );
  }, [activeBookCustomers, search, isPricingTab, mode, pricingStatusFilter, stationBookFilter]);

  const selectedCustomer = useMemo(() => {
    return activeBookCustomers.find(c => c.customerCode === selectedCustomerCode) || null;
  }, [activeBookCustomers, selectedCustomerCode]);

  const buildCustomerExcelRows = (customersList: Customer[]) => {
    return customersList.map(c => {
      const baseRow: Record<string, string> = {
        "Mã đơn vị": c.unitCode,
        "Mã thiết bị": c.deviceCode,
        "số thiết bị": c.deviceNumber,
        "Mã chủng loại": c.typeCode,
        "Dòng điện": c.current,
        "điện áp": c.voltage,
        "số pha": c.phases,
        "Ngày kiểm định": c.inspectionDate,
        "Hạn kiểm định": c.inspectionExpiry,
        "Mã điển đo": c.measurementPointCode,
        "Mã khách hàng": c.customerCode,
        "Hệ số nhân": c.multiplier,
        "Ngày treo tháo": c.installRemoveDate,
        "Mã khu vực": c.areaCode,
        "Số khu vực": c.areaNumber,
        "Tên khách hàng": c.customerName,
        "Địa chỉ sử dụng điện": c.electricityUsageAddress,
        "Địa chỉ sử khách hàng": c.customerAddress,
        "Số trụ": c.poleNumber,
        "Mã sổ ghi điện": c.bookCode,
        "Mã trạm": c.stationCode,
        "Tên trạm": stationNames?.[String(c.stationCode || '').trim()] || "",
        "Số điiện thoại": c.phoneNumber,
        "Chuỗi giá": c.priceString,
        "Loại trực tiếp, gián giếp": c.directIndirectType,
        "Tỷ số TI đấu": c.tiRatio,
        "Ghi chú": c.notes,
        "Công suất lắp NLMT (kWp)": c.solarPower,
      };

      if (mode === 'customersWithPE' || mode === 'customerTypes') {
        baseRow["Loại khách hàng"] = classifyCustomerType(c.priceString);
      }

      if (mode === 'contractSigning' || c.contractSigning?.isSigned) {
        baseRow["Nhóm khách hàng"] = isShbtCustomer(c) ? "Sinh hoạt (SHBT)" : "Ngoài sinh hoạt";
        baseRow["Loại khách hàng"] = classifyCustomerType(c.priceString);
        baseRow["Trạng thái ký HĐ lại"] = c.contractSigning?.isSigned ? "Đã ký Hợp đồng lại" : "Chưa ký Hợp đồng lại";
        baseRow["Người được giao (Cột M)"] = c.contractAssignee || "";
        baseRow["Mã lý do (MA_LDO)"] = c.contractSigning?.maLdo || "";
        baseRow["Mã HĐ mới"] = c.contractSigning?.maHdongMoi || "";
        baseRow["Mã HĐ thanh lý"] = c.contractSigning?.maHdongTly || "";
        baseRow["Ngày hiệu lực"] = c.contractSigning?.ngayHluc || "";
        baseRow["Ngày thanh lý"] = c.contractSigning?.ngayTly || "";
        baseRow["Mã sổ GCS cũ"] = c.contractSigning?.maSogcsOld || "";
        baseRow["Mã sổ GCS mới"] = c.contractSigning?.maSogcsNew || "";
      }

      return baseRow;
    });
  };

  const exportToExcelFile = (customersList: Customer[], fileName: string) => {
    if (!customersList || customersList.length === 0) return;
    const exportData = buildCustomerExcelRows(customersList);

    const worksheet = XLSX.utils.json_to_sheet(exportData);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "KhachHang");
    
    // Generate valid filename string
    const fileNameSafeLabel = String(fileName).replace(/[\/\\?%*:|"<>]/g, '-');
    XLSX.writeFile(workbook, `${fileNameSafeLabel}.xlsx`);
  };

  const exportStationByBooksExcel = () => {
    if (!activeBookCustomers || activeBookCustomers.length === 0 || stationBooks.length === 0) return;
    const workbook = XLSX.utils.book_new();
    const firstCustomer = activeBookCustomers[0];
    const stCode = String(firstCustomer?.stationCode || '').trim();
    const stName = stCode ? stationNames?.[stCode] || '' : '';

    const summaryRows = stationBooks.map(([bk, list], idx) => ({
      'STT': idx + 1,
      'Mã trạm': stCode || 'Không có mã trạm',
      'Tên trạm': stName,
      'Mã sổ ghi điện': bk,
      'Số lượng KH': list.length,
    }));
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(summaryRows), 'TongHop_TheoSo');

    const usedNames = new Set<string>(['TongHop_TheoSo']);
    stationBooks.forEach(([bk, list], idx) => {
      const cleaned = bk.replace(/[:\\/?*\[\]]/g, '-').trim() || `So_${idx + 1}`;
      let sheetName = cleaned.slice(0, 31);
      let suffix = 1;
      while (usedNames.has(sheetName)) {
        const suffixStr = `_${suffix++}`;
        sheetName = `${cleaned.slice(0, 31 - suffixStr.length)}${suffixStr}`;
      }
      usedNames.add(sheetName);
      XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(buildCustomerExcelRows(list)), sheetName);
    });

    const fileNameSafeLabel = String(selectedBookCode || 'Tram').replace(/[\/\\?%*:|"<>]/g, '-');
    XLSX.writeFile(workbook, `DanhSach_${fileNameSafeLabel}_TheoTungSo.xlsx`);
  };

  const handleExportExcel = () => {
    if (!activeBookCustomers || activeBookCustomers.length === 0) return;

    const fileNameSafeLabel = String(selectedBookCode || 'DanhSach').replace(/[\/\\?%*:|"<>]/g, '-');

    if (isPricingTab && mode !== 'changed' && mode !== 'unchanged') {
      const changedCustomers = activeBookCustomers.filter(c => c.hasPricingChanged);
      const unchangedCustomers = activeBookCustomers.filter(c => !c.hasPricingChanged);

      const modeSuffixMap: Partial<Record<DetailsProps['mode'], string>> = {
        phase1Direct: '1_Pha_Truc_Tiep',
        phase1Indirect: '1_Pha_Gian_Tiep',
        phase3Direct: '3_Pha_Truc_Tiep',
        phase3Indirect: '3_Pha_Gian_Tiep',
        stations: 'Tram',
        types: 'Chung_Loai',
        tiRatios: 'Ty_So_TI',
        all: 'Tat_Ca',
      };
      const suffix = modeSuffixMap[mode] ? `_${modeSuffixMap[mode]}` : '';

      if (changedCustomers.length > 0 && unchangedCustomers.length > 0) {
        exportToExcelFile(changedCustomers, `DanhSach_${fileNameSafeLabel}${suffix}_Da_Thay`);
        setTimeout(() => {
          exportToExcelFile(unchangedCustomers, `DanhSach_${fileNameSafeLabel}${suffix}_Chua_Thay`);
        }, 150);
      } else if (changedCustomers.length > 0) {
        exportToExcelFile(changedCustomers, `DanhSach_${fileNameSafeLabel}${suffix}_Da_Thay`);
      } else if (unchangedCustomers.length > 0) {
        exportToExcelFile(unchangedCustomers, `DanhSach_${fileNameSafeLabel}${suffix}_Chua_Thay`);
      }
      return;
    }

    if (mode === 'stations') {
      if (stationBookFilter !== 'all') {
        const bookList = activeBookCustomers.filter(
          c => (String(c.bookCode || '').trim() || 'Không có mã sổ') === stationBookFilter
        );
        const bookSafe = stationBookFilter.replace(/[\/\\?%*:|"<>]/g, '-');
        exportToExcelFile(bookList, `DanhSach_${fileNameSafeLabel}_So_${bookSafe}`);
      } else {
        exportStationByBooksExcel();
      }
      return;
    }

    exportToExcelFile(activeBookCustomers, `Danh_Sach_${fileNameSafeLabel}`);
  };

  return (
    <div className="flex-1 flex flex-col md:flex-row overflow-hidden h-full">
      {/* Sidebar: Mã Sổ Selection */}
      <aside className={twMerge(
        "w-full md:w-64 bg-white border-r border-slate-200 flex-col flex-shrink-0 h-full",
        mobilePane === 'categories' ? "flex" : "hidden md:flex"
      )}>
        <div className="p-4 border-b border-slate-100 bg-slate-50 shrink-0 flex items-center justify-between gap-2">
          <div>
            <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
              {mode === 'all' ? 'Tất cả' : mode === 'changed' || mode === 'unchanged' ? 'Trạng thái thay thế' : mode === 'stations' ? 'Danh mục Mã Trạm' : mode === 'overdue' ? 'Kiểm định' : mode === 'removedCustomers' ? 'KH Thanh Lý' : mode === 'newCustomers' ? 'KH Lắp Mới' : mode === 'customerTypes' ? 'Loại Khách Hàng' : mode === 'customersWithPE' ? 'Khách Hàng' : mode === 'contractSigning' ? 'Ký Hợp Đồng (PB1508)' : mode.includes('phase') ? 'Phân loại pha' : mode === 'types' ? 'Chủng loại công tơ' : mode === 'tiRatios' ? 'Tỷ số TI đấu' : mode === 'notesAndSolar' ? 'Khách hàng NLMT' : mode === 'excludeSpecificPrices' ? 'Lọc chuỗi giá' : 'Danh mục Mã Sổ'}
            </label>
            {mode === 'contractSigning' ? (
              <span className="text-[11px] font-bold text-emerald-700">
                Tổng PB1508: {(groupedCustomers['Tất cả KH PB1508'] || []).length} KH
              </span>
            ) : mode === 'customersWithPE' ? (
              <span className="text-[11px] font-bold text-indigo-700">
                Tổng PE: {(groupedCustomers['Tất cả KH có PE'] || []).length} KH
              </span>
            ) : isPricingTab && mode === 'phase3Indirect' ? (
              <span className="text-[11px] font-bold text-indigo-700">
                Tổng 3P GT: {(groupedCustomers['3 Pha Gián Tiếp'] || []).length} KH
              </span>
            ) : mode === 'stations' ? (
              <div className="space-y-0.5">
                <span className="text-[11px] font-bold text-slate-600 block">
                  {bookCodes.length} trạm • {(Object.values(groupedCustomers) as Customer[][]).reduce((sum, list) => sum + list.length, 0)} KH
                </span>
                {matchedSourceStationCount > 0 && (
                  <span className="inline-block text-[10px] font-bold bg-yellow-200 text-yellow-950 px-1.5 py-0.5 rounded">
                    Trạm Công Cộng: {matchedSourceStationCount} trạm
                  </span>
                )}
              </div>
            ) : (
              <span className="text-[11px] font-bold text-slate-600">
                Tổng: {(Object.values(groupedCustomers) as Customer[][]).reduce((sum, list) => sum + list.length, 0)} KH
              </span>
            )}
          </div>
          {mode === 'contractSigning' && (
            <button
              type="button"
              onClick={() => exportContractSigningToExcel(groupedCustomers['Tất cả KH PB1508'] || [])}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold shrink-0 transition-colors"
              title="Xuất file Excel thống kê đầy đủ PB1508"
            >
              <Download className="w-3.5 h-3.5" />
              Excel PB1508
            </button>
          )}
        </div>
        <div className="flex-1 overflow-y-auto py-2">
          {bookCodes.map(code => {
            const groupList = groupedCustomers[code] || [];
            const groupChanged = isPricingTab ? groupList.filter(c => c.hasPricingChanged).length : 0;
            const groupUnchanged = isPricingTab ? groupList.length - groupChanged : 0;
            const stationBookCount = mode === 'stations'
              ? new Set(groupList.map(c => String(c.bookCode || '').trim() || 'Không có mã sổ')).size
              : 0;
            const rawStationCode = mode === 'stations' ? stationCodeByGroup[code] : undefined;
            const isSourcePointStation = Boolean(rawStationCode && sourcePointStationCodes?.has(rawStationCode));

            return (
              <div
                key={code}
                onClick={() => {
                  setSelectedBookCode(code);
                  setSelectedCustomerCode(null);
                  setSearch('');
                  setMobilePane('list');
                }}
                className={twMerge(
                  "px-4 py-3 cursor-pointer flex justify-between items-center transition-colors border-b border-slate-50 md:border-none",
                  selectedBookCode === code 
                     ? (isSourcePointStation ? "bg-yellow-100/90 md:border-r-4 border-yellow-500" : "bg-indigo-50 md:border-r-4 border-indigo-600")
                     : (isSourcePointStation ? "bg-yellow-50/70 hover:bg-yellow-100/70 text-slate-800" : "hover:bg-slate-50 text-slate-600")
                )}
              >
                <span className={selectedBookCode === code ? "font-bold text-indigo-700 text-sm" : "font-medium text-sm"}>
                  {mode === 'stations' ? renderStationLabel(code, rawStationCode) : code}
                </span>
                <div className="flex flex-col items-end shrink-0 ml-2">
                  <span className={twMerge(
                    "text-[10px] px-2 py-0.5 rounded-full",
                    selectedBookCode === code ? "bg-indigo-100 text-indigo-600 font-bold" : "bg-slate-100 text-slate-400 font-medium"
                  )}>
                    {groupList.length} KH
                  </span>
                  {mode === 'stations' && (
                    <span className={twMerge("text-[9px] font-bold mt-1", selectedBookCode === code ? "text-indigo-600" : "text-slate-500")}>
                      {stationBookCount} sổ
                    </span>
                  )}
                  {isPricingTab && mode !== 'changed' && mode !== 'unchanged' && (
                    <span className="text-[9px] font-semibold mt-1 text-slate-500">
                      <span className="text-emerald-700">Đã: {groupChanged}</span>
                      {' | '}
                      <span className="text-amber-700">Chưa: {groupUnchanged}</span>
                    </span>
                  )}
                  {mode === 'notesAndSolar' && (
                    <span className={twMerge("text-[9px] font-medium mt-1 uppercase", selectedBookCode === code ? "text-indigo-500" : "text-slate-400")}>
                      {groupList.reduce((sum, c) => sum + (isNaN(parseFloat(c.solarPower?.replace(',', '.') || '0')) ? 0 : parseFloat(c.solarPower?.replace(',', '.') || '0')), 0).toLocaleString('vi-VN')} kWp
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </aside>

      {/* Customer List Grid */}
      <section className={twMerge(
        "w-full md:w-96 border-r border-slate-200 flex-col bg-slate-50 flex-shrink-0 h-full",
        mobilePane === 'list' ? "flex" : "hidden md:flex"
      )}>
        <div className="p-4 flex flex-col sm:flex-row gap-3 items-start sm:items-center justify-between border-b border-slate-200 bg-white shadow-sm z-10 shrink-0">
          <div className="flex items-center gap-2 max-w-full w-full sm:w-auto">
            <button 
              onClick={() => setMobilePane('categories')}
              className="md:hidden p-1.5 -ml-1 text-slate-400 hover:text-slate-600 bg-slate-50 rounded-md"
            >
              <ChevronRight className="w-5 h-5 rotate-180" />
            </button>
            <h2 className="text-sm flex-1 font-bold text-slate-800 truncate pr-2" title={String(selectedBookCode)}>
              {mode === 'stations' && selectedBookCode
                ? renderStationLabel(selectedBookCode, stationCodeByGroup[selectedBookCode])
                : selectedBookCode}
              {mode === 'notesAndSolar' && activeBookCustomers && (
                <span className="text-xs text-indigo-600 font-bold ml-2 bg-indigo-50 px-2 py-0.5 rounded-full inline-block">
                  Tổng: {activeBookCustomers.reduce((sum, c) => sum + (isNaN(parseFloat(c.solarPower?.replace(',', '.') || '0')) ? 0 : parseFloat(c.solarPower?.replace(',', '.') || '0')), 0).toLocaleString('vi-VN')} kWp
                </span>
              )}
            </h2>
            <button 
              onClick={handleExportExcel} 
              className="p-1.5 text-indigo-600 hover:bg-indigo-50 border border-transparent hover:border-indigo-100 rounded-lg flex items-center justify-center shrink-0 transition-colors"
              title={
                isPricingTab && mode !== 'changed' && mode !== 'unchanged'
                  ? 'Xuất 02 file Excel (Đã thay & Chưa thay)'
                  : mode === 'stations'
                    ? (stationBookFilter === 'all' ? 'Xuất Excel theo từng sổ của trạm' : `Xuất Excel sổ ${stationBookFilter}`)
                    : 'Xuất danh sách ra file Excel'
              }
            >
              <Download className="w-4 h-4" />
            </button>
          </div>
          <input 
            type="text" 
            placeholder="Tìm kiếm KH..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="text-xs border border-slate-200 rounded-md px-2 py-2 sm:py-1.5 w-full sm:w-40 outline-none focus:ring-1 focus:ring-indigo-500 bg-slate-50 transition-shadow" 
          />
        </div>
        {mode === 'stations' && selectedBookCode && (
          <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 space-y-2 shrink-0">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold text-slate-700">
                Số lượng sổ: <span className="text-indigo-700">{stationBooks.length} sổ</span> • {activeBookCustomers.length} KH
              </span>
              <button
                type="button"
                onClick={exportStationByBooksExcel}
                disabled={stationBooks.length === 0}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold transition-colors disabled:opacity-40 shrink-0"
                title="Xuất 1 file Excel gồm các sheet riêng cho từng sổ của trạm"
              >
                <Download className="w-3 h-3" />
                Xuất Excel từng sổ
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setStationBookFilter('all')}
                className={twMerge(
                  "px-2 py-1 rounded-md text-[10px] font-bold border transition-colors",
                  stationBookFilter === 'all'
                    ? "bg-indigo-600 text-white border-indigo-600"
                    : "bg-white text-slate-600 border-slate-200 hover:border-indigo-300"
                )}
              >
                Tất cả ({activeBookCustomers.length})
              </button>
              {stationBooks.map(([bk, list]) => (
                <div key={bk} className="inline-flex items-center rounded-md border border-slate-200 bg-white overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setStationBookFilter(bk)}
                    className={twMerge(
                      "px-2 py-1 text-[10px] font-bold transition-colors",
                      stationBookFilter === bk
                        ? "bg-indigo-600 text-white"
                        : "text-slate-700 hover:bg-indigo-50"
                    )}
                    title={`Lọc danh sách theo sổ ${bk}`}
                  >
                    {bk} ({list.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const stSafe = String(selectedBookCode || 'Tram').replace(/[\/\\?%*:|"<>]/g, '-');
                      const bkSafe = bk.replace(/[\/\\?%*:|"<>]/g, '-');
                      exportToExcelFile(list, `DanhSach_${stSafe}_So_${bkSafe}`);
                    }}
                    className="px-1.5 py-1 text-emerald-700 hover:bg-emerald-50 border-l border-slate-200 transition-colors"
                    title={`Tải file Excel riêng cho sổ ${bk}`}
                  >
                    <Download className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
        {isPricingTab && mode !== 'changed' && mode !== 'unchanged' && (
          <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 space-y-2 shrink-0">
            <div className="grid grid-cols-3 gap-1 bg-slate-200/70 p-0.5 rounded-lg text-[11px] font-bold">
              <button
                type="button"
                onClick={() => setPricingStatusFilter('all')}
                className={twMerge(
                  "py-1 px-1.5 rounded-md transition-colors truncate",
                  pricingStatusFilter === 'all' ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"
                )}
              >
                Tất cả ({activeBookCustomers.length})
              </button>
              <button
                type="button"
                onClick={() => setPricingStatusFilter('changed')}
                className={twMerge(
                  "py-1 px-1.5 rounded-md transition-colors truncate",
                  pricingStatusFilter === 'changed' ? "bg-emerald-600 text-white shadow-sm" : "text-emerald-700 hover:bg-emerald-50"
                )}
              >
                Đã thay ({pricingStatusCounts.changed})
              </button>
              <button
                type="button"
                onClick={() => setPricingStatusFilter('unchanged')}
                className={twMerge(
                  "py-1 px-1.5 rounded-md transition-colors truncate",
                  pricingStatusFilter === 'unchanged' ? "bg-amber-600 text-white shadow-sm" : "text-amber-700 hover:bg-amber-50"
                )}
              >
                Chưa thay ({pricingStatusCounts.unchanged})
              </button>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={pricingStatusCounts.changed === 0}
                onClick={() => {
                  const fileNameSafeLabel = String(selectedBookCode || 'DanhSach').replace(/[\/\\?%*:|"<>]/g, '-');
                  exportToExcelFile(activeBookCustomers.filter(c => c.hasPricingChanged), `DanhSach_${fileNameSafeLabel}_Da_Thay`);
                }}
                className="flex-1 inline-flex items-center justify-center gap-1 py-1 px-2 rounded-md text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100 disabled:opacity-40 transition-colors"
              >
                <Download className="w-3 h-3" />
                Excel Đã thay ({pricingStatusCounts.changed})
              </button>
              <button
                type="button"
                disabled={pricingStatusCounts.unchanged === 0}
                onClick={() => {
                  const fileNameSafeLabel = String(selectedBookCode || 'DanhSach').replace(/[\/\\?%*:|"<>]/g, '-');
                  exportToExcelFile(activeBookCustomers.filter(c => !c.hasPricingChanged), `DanhSach_${fileNameSafeLabel}_Chua_Thay`);
                }}
                className="flex-1 inline-flex items-center justify-center gap-1 py-1 px-2 rounded-md text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200 hover:bg-amber-100 disabled:opacity-40 transition-colors"
              >
                <Download className="w-3 h-3" />
                Excel Chưa thay ({pricingStatusCounts.unchanged})
              </button>
            </div>
          </div>
        )}
        <div className="flex-1 overflow-y-auto">
          {filteredCustomers.map(customer => {
            const isSelected = selectedCustomerCode === customer.customerCode;
            const isReplacedHighlight = mode === 'replaced2026' || customer.isReplaced;
            const isPricingChangedHighlight = customer.hasPricingChanged;
            const isRedHighlight = isReplacedHighlight || isPricingChangedHighlight;

            return (
              <div 
                key={customer.customerCode || customer.stt}
                onClick={() => {
                  setSelectedCustomerCode(customer.customerCode);
                  setMobilePane('detail');
                }}
                className={twMerge(
                  "p-4 border-b cursor-pointer transition-colors",
                  isSelected 
                    ? (isRedHighlight ? "bg-red-50 ring-1 ring-inset ring-red-300 border-red-200" : "bg-white ring-1 ring-inset ring-indigo-200 border-slate-100") 
                    : (isRedHighlight ? "bg-red-50/50 hover:bg-red-100/50 border-red-100" : "bg-slate-50 hover:bg-slate-100/50 border-slate-100")
                )}
              >
                <div className="flex justify-between items-start mb-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className={twMerge(
                      "text-[10px] font-mono font-bold",
                      isSelected 
                        ? (isRedHighlight ? "text-red-500" : "text-indigo-500") 
                        : (isRedHighlight ? "text-red-500" : "text-slate-400")
                    )}>
                      {customer.customerCode}
                    </span>
                    {customer.isReplaced && <span className="text-[8px] px-1.5 py-0.5 rounded bg-red-100 text-red-600 font-bold uppercase truncate max-w-[80px]">Có Đổi</span>}
                    {customer.hasPricingChanged && !customer.isReplaced && <span className="text-[8px] px-1.5 py-0.5 rounded bg-red-100 text-red-600 font-bold uppercase truncate max-w-[80px]">Đã Thay</span>}
                    {isPricingTab && !customer.hasPricingChanged && <span className="text-[8px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-700 font-bold uppercase truncate max-w-[80px]">Chưa Thay</span>}
                    {isPricingTab && mode === 'phase3Indirect' && (
                      <span className="text-[8px] px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-700 font-mono font-bold uppercase">
                        TI: {customer.tiRatio || '-'}
                      </span>
                    )}
                    {mode === 'contractSigning' && (
                      customer.contractSigning?.isSigned ? (
                        <span className="text-[9px] px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700 font-bold uppercase">
                          Đã ký HĐ
                        </span>
                      ) : (
                        <span className="text-[9px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-700 font-bold uppercase">
                          Chưa ký HĐ
                        </span>
                      )
                    )}
                  </div>
                  <span className="text-[10px] text-slate-400 font-medium whitespace-nowrap">ĐV: {customer.unitCode || '-'}</span>
                </div>
                <h3 className={twMerge(
                  "text-sm font-bold leading-snug",
                  isSelected ? "text-slate-900" : "text-slate-700"
                )}>
                  {customer.customerName || 'Không có tên'}
                </h3>
                <p className="text-xs text-slate-400 truncate mt-1">{customer.address || 'Chưa có địa chỉ'}</p>
                {mode === 'contractSigning' && (
                  <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[10px] font-semibold">
                    {customer.contractSigning?.isSigned ? (
                      <>
                        <span className="text-emerald-700">Lý do: {customer.contractSigning.maLdo || '-'}</span>
                        {customer.contractSigning.ngayHluc && (
                          <span className="text-slate-500">• HL: {customer.contractSigning.ngayHluc}</span>
                        )}
                      </>
                    ) : (
                      <>
                        <span className={isShbtCustomer(customer) ? 'text-sky-700' : 'text-violet-700'}>
                          {isShbtCustomer(customer) ? 'Sinh hoạt (SHBT)' : 'Ngoài sinh hoạt'}
                        </span>
                        <span className="text-slate-400">• {classifyCustomerType(customer.priceString)}</span>
                        <span className="text-amber-800 bg-amber-100 px-1.5 py-0.5 rounded">
                          Giao: {customer.contractAssignee || UNASSIGNED_LABEL}
                        </span>
                      </>
                    )}
                  </div>
                )}
              </div>
            );
          })}
          {filteredCustomers.length === 0 && (
             <div className="text-center p-8 text-sm text-slate-500">
               Không tìm thấy kết quả phù hợp.
             </div>
          )}
        </div>
      </section>

      {/* Detail View Pane */}
      <section className={twMerge(
        "flex-1 bg-white p-4 sm:p-8 overflow-y-auto h-full",
        mobilePane === 'detail' ? "block" : "hidden md:block"
      )}>
        {selectedCustomer ? (
          <div className="max-w-3xl mx-auto">
            <button 
              onClick={() => setMobilePane('list')}
              className="md:hidden flex items-center font-bold text-xs text-indigo-600 mb-6 bg-indigo-50 px-3 py-1.5 rounded-lg w-fit"
            >
              <ChevronRight className="w-4 h-4 rotate-180 mr-1" />
              Đi tới danh sách
            </button>
            <div className="flex items-center gap-4 mb-6">
              <div className="w-12 h-12 sm:w-16 sm:h-16 shrink-0 bg-slate-100 rounded-2xl flex items-center justify-center text-slate-400 font-bold text-xl uppercase border border-slate-200">
                {selectedCustomer.customerName ? selectedCustomer.customerName.charAt(0) : 'KH'}
              </div>
              <div className="min-w-0 flex-1">
                {selectedCustomer.changes?.customerName ? (
                  <div>
                    <h2 className="text-xl sm:text-2xl font-black text-slate-900 leading-tight">
                      {selectedCustomer.customerName || 'Không có tên'}
                    </h2>
                    <div className="flex items-center gap-2 mt-1 text-xs font-bold text-red-500 bg-red-50 px-2 py-1 rounded w-fit">
                       <span className="line-through opacity-60 decoration-red-300">{selectedCustomer.changes.customerName.old || 'Không có tên'}</span>
                       <span className="text-red-300">→</span>
                       <span>{selectedCustomer.changes.customerName.new || 'Không có tên'}</span>
                    </div>
                  </div>
                ) : (
                  <h2 className="text-xl sm:text-2xl font-black text-slate-900 leading-tight">{selectedCustomer.customerName || 'Không có tên'}</h2>
                )}
                <p className="text-slate-500 flex items-start sm:items-center gap-1.5 mt-1 font-medium text-xs sm:text-sm">
                  <MapPin className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-slate-400 mt-0.5 sm:mt-0 shrink-0" />
                  <span className="truncate">{selectedCustomer.address || 'Chưa có thông tin địa chỉ'}</span>
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-6">
              <div className="space-y-4">
                <div>
                  <h4 className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Thông số thiết bị</h4>
                  <div className="mt-2 bg-slate-50 p-4 rounded-xl border border-slate-100 space-y-2">
                    <DetailRow label="Mã đơn vị" value={selectedCustomer.unitCode} />
                    <DetailRow label="Mã thiết bị" value={selectedCustomer.deviceCode} mono />
                    <DetailRow label="Số thiết bị" value={selectedCustomer.deviceNumber} mono change={selectedCustomer.changes?.deviceNumber} />
                    <DetailRow label="Mã loại" value={selectedCustomer.typeCode} />
                    <DetailRow label="Dòng điện" value={selectedCustomer.current} />
                    <DetailRow label="Điện áp" value={selectedCustomer.voltage} />
                    <DetailRow label="Số pha" value={selectedCustomer.phases} />
                    <DetailRow label="Hệ số nhân" value={selectedCustomer.multiplier} />
                    <DetailRow label="Kiểm định (Ngày)" value={selectedCustomer.inspectionDate} />
                    <DetailRow label="Kiểm định (Hạn)" value={selectedCustomer.inspectionExpiry} />
                    <DetailRow label="Tỷ số TI đấu" value={selectedCustomer.tiRatio} />
                  </div>
                </div>
                
                <div>
                  <h4 className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Vị trí & Thông tin lưới</h4>
                  <div className="mt-2 bg-slate-50 p-4 rounded-xl border border-slate-100 space-y-2">
                    <DetailRow
                      label="Mã trạm"
                      value={(() => {
                        const rawStCode = String(selectedCustomer.stationCode || '').trim();
                        const stName = rawStCode ? stationNames?.[rawStCode] : undefined;
                        const label = rawStCode && stName ? `${rawStCode}-${stName}` : selectedCustomer.stationCode;
                        if (rawStCode && sourcePointStationCodes?.has(rawStCode)) {
                          return renderStationLabel(label, rawStCode);
                        }
                        return label;
                      })()}
                    />
                    <DetailRow label="Số trụ" value={selectedCustomer.poleNumber} />
                    <DetailRow label="Khu vực" value={[selectedCustomer.areaCode, selectedCustomer.areaNumber].filter(Boolean).join(" - ")} />
                    <DetailRow label="Mã điểm đo" value={selectedCustomer.measurementPointCode} />
                    <DetailRow label="Loại (TT/GT)" value={selectedCustomer.directIndirectType} />
                  </div>
                </div>
              </div>

              <div className="space-y-4">
                <div>
                  <h4 className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Liên hệ & Quản lý</h4>
                  <div className="mt-2 bg-slate-50 p-4 rounded-xl border border-slate-100 space-y-2">
                    <DetailRow label="Số điện thoại" value={selectedCustomer.phoneNumber} />
                    <DetailRow label="Mã khách hàng" value={selectedCustomer.customerCode} mono />
                    <DetailRow label="Mã sổ ghi điện" value={selectedCustomer.bookCode} />
                    <DetailRow label="Ngày treo tháo" value={selectedCustomer.installRemoveDate} />
                    <DetailRow label="Chuỗi giá" value={selectedCustomer.priceString} change={selectedCustomer.changes?.priceString} />
                  </div>
                </div>

                <div>
                  <h4 className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Địa chỉ</h4>
                  <div className="mt-2 bg-slate-50 p-4 rounded-xl border border-slate-100 space-y-2">
                    <DetailRow label="Địa chỉ KH" value={selectedCustomer.customerAddress} />
                    <div className="pt-2 border-t border-slate-200 mt-2">
                      <DetailRow label="Nơi SD điện" value={selectedCustomer.electricityUsageAddress} />
                    </div>
                  </div>
                </div>

                {(selectedCustomer.notes || selectedCustomer.solarPower) && (
                  <div>
                    <h4 className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Ghi chú & NLMT</h4>
                    <div className="mt-2 bg-yellow-50 p-4 rounded-xl border border-yellow-100 text-yellow-800 text-xs italic leading-relaxed space-y-2">
                      {selectedCustomer.notes && <p><strong>Ghi chú:</strong> {selectedCustomer.notes}</p>}
                      {selectedCustomer.solarPower && <p><strong>Công suất lắp NLMT (kWp):</strong> {selectedCustomer.solarPower}</p>}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {(mode === 'contractSigning' || selectedCustomer.contractSigning?.isSigned) && isPB1508Customer(selectedCustomer) && (
              <div className="mt-6">
                <h4 className="text-[10px] font-bold text-emerald-700 uppercase tracking-widest">
                  Thông tin Ký Hợp Đồng lại (PB1508)
                </h4>
                <div className="mt-2 bg-emerald-50/50 p-4 rounded-xl border border-emerald-200 space-y-2">
                  <DetailRow
                    label="Trạng thái ký HĐ lại"
                    value={selectedCustomer.contractSigning?.isSigned ? 'Đã ký Hợp đồng lại' : 'Chưa ký Hợp đồng lại'}
                  />
                  <DetailRow
                    label="Nhóm khách hàng"
                    value={isShbtCustomer(selectedCustomer) ? 'Sinh hoạt (SHBT)' : 'Ngoài sinh hoạt'}
                  />
                  <DetailRow
                    label="Loại khách hàng"
                    value={classifyCustomerType(selectedCustomer.priceString)}
                  />
                  <DetailRow
                    label="Người được giao (Cột M)"
                    value={selectedCustomer.contractAssignee || UNASSIGNED_LABEL}
                  />
                  {selectedCustomer.contractSigning?.isSigned && (
                    <>
                      <DetailRow label="Mã lý do (MA_LDO)" value={selectedCustomer.contractSigning.maLdo} mono />
                      <DetailRow label="Mã HĐ mới (MA_HDONG_MOI)" value={selectedCustomer.contractSigning.maHdongMoi} mono />
                      <DetailRow label="Mã HĐ thanh lý (MA_HDONG_TLY)" value={selectedCustomer.contractSigning.maHdongTly} mono />
                      <DetailRow label="Ngày hiệu lực (NGAY_HLUC)" value={selectedCustomer.contractSigning.ngayHluc} />
                      <DetailRow label="Ngày thanh lý (NGAY_TLY)" value={selectedCustomer.contractSigning.ngayTly} />
                      <DetailRow
                        label="Mã sổ GCS (Cũ → Mới)"
                        value={`${selectedCustomer.contractSigning.maSogcsOld || '-'} → ${selectedCustomer.contractSigning.maSogcsNew || '-'}`}
                        mono
                      />
                      <DetailRow
                        label="Chuỗi giá (Cũ → Mới)"
                        value={`${selectedCustomer.contractSigning.chuoiGiaOld || '-'} → ${selectedCustomer.contractSigning.chuoiGiaNew || '-'}`}
                      />
                    </>
                  )}
                </div>
              </div>
            )}

            {/* Phần Hiện Trường Data */}
            <FieldWorkSection customerCode={selectedCustomer.customerCode} />
          </div>
        ) : (
          <div className="h-full flex flex-col items-center justify-center text-slate-400 space-y-4">
            <User className="w-12 h-12 text-slate-200" />
            <p className="text-sm font-medium">Chọn một khách hàng để xem chi tiết</p>
          </div>
        )}
      </section>
    </div>
  );
}

function DetailRow({ label, value, mono = false, change }: { label: string, value: string | ReactNode, mono?: boolean, change?: { old: string, new: string } }) {
  if (change) {
    return (
      <div className="flex justify-between items-center text-red-500 bg-red-50/50 -mx-1 px-1 rounded">
        <span className="text-xs font-medium">{label}:</span>
        <span className={twMerge(
          "text-xs flex items-center gap-1 ml-2 text-right",
          mono ? "font-mono font-bold text-red-700" : "font-bold text-red-600"
        )}>
          <span className="line-through opacity-60 decoration-red-300">{change.old || '-'}</span>
          <span className="text-red-300">→</span>
          <span>{change.new || '-'}</span>
        </span>
      </div>
    );
  }

  return (
    <div className="flex justify-between items-center">
      <span className="text-xs text-slate-500 font-medium">{label}:</span>
      <span className={twMerge(
        "text-xs text-right ml-2",
        mono ? "font-mono font-bold text-slate-700" : "font-bold text-slate-900"
      )}>
        {value || '-'}
      </span>
    </div>
  );
}
