import { useState, useCallback, useMemo } from 'react';
import { ContractSigningInfo, Customer, parseCustomerData } from '../types/customer';
import Papa from 'papaparse';
import {
  buildContractAssigneeMapFromMatrix,
  buildContractSigningMapFromMatrix,
  isPB1508Customer,
  parseContractAssigneeExcelFile,
  parseContractSigningExcelFile,
} from '../utils/contractSigningUtils';
import {
  buildMonthlyInvoicesFromMatrix,
  enrichInvoicesWithCustomers,
  MonthlyInvoiceRecord,
  parseMonthlyInvoiceExcelFile,
} from '../utils/invoiceUtils';
import {
  buildProduction12FromMatrix,
  parseProduction12ExcelFile,
  Production12Dataset,
} from '../utils/production12Utils';

const SPREADSHEET_ID = '1eAoUT8U-vRVU8RBF8TrdvFoZmRiEzRR1Tnq3oiwgia0';

function parseStationNamesFromMatrix(matrix: unknown[][]): Record<string, string> {
  const map: Record<string, string> = {};
  if (!matrix || matrix.length === 0) return map;

  let hdIndex = 0;
  for (let i = 0; i < Math.min(matrix.length, 5); i++) {
    const row = matrix[i] || [];
    if (row.some(cell => String(cell).toLowerCase().includes('mã trạm') || String(cell).toLowerCase().includes('ma_tram'))) {
      hdIndex = i;
      break;
    }
  }

  const headers = (matrix[hdIndex] || []).map(h => String(h || '').toLowerCase().trim());
  const codeIdx = headers.findIndex(h => h === 'mã trạm' || h === 'ma_tram' || h.includes('mã trạm'));
  const nameIdx = headers.findIndex(h => h === 'tên trạm' || h === 'ten_tram' || h.includes('tên trạm'));
  if (codeIdx === -1 || nameIdx === -1) return map;

  for (let r = hdIndex + 1; r < matrix.length; r++) {
    const row = matrix[r] || [];
    const code = String(row[codeIdx] ?? '').trim();
    const name = String(row[nameIdx] ?? '').trim();
    if (code && name) {
      map[code] = name;
    }
  }
  return map;
}

type NlmtSupplement = {
  tiRatio: string;
  notes: string;
  solarPower: string;
  directIndirectType: string;
};

function buildNlmtMapFromRows(rows: unknown[][], checkHeader = true): Map<string, NlmtSupplement> {
  const map = new Map<string, NlmtSupplement>();
  if (!rows || rows.length === 0) return map;

  let startIndex = 0;
  if (checkHeader) {
    const firstCell = String(rows[0]?.[0] ?? '').toLowerCase();
    const isHeader =
      firstCell.includes('mã đơn vị') ||
      firstCell.includes('stt') ||
      firstCell.includes('ma don') ||
      firstCell === '"mã đơn vị"';
    startIndex = isHeader ? 1 : 0;
  }

  for (let i = startIndex; i < rows.length; i++) {
    const row = (rows[i] || []).map(cell => String(cell ?? ''));
    const parsed = parseCustomerData(row);
    const code = String(parsed.customerCode || '').trim().toUpperCase();
    if (!code) continue;

    const existing = map.get(code);
    const tiRatio = String(parsed.tiRatio || '').trim();
    const notes = String(parsed.notes || '').trim();
    const solarPower = String(parsed.solarPower || '').trim();
    const directIndirectType = String(parsed.directIndirectType || '').trim();

    map.set(code, {
      tiRatio: existing?.tiRatio || tiRatio,
      notes: existing?.notes || notes,
      solarPower: existing?.solarPower || solarPower,
      directIndirectType: existing?.directIndirectType || directIndirectType,
    });
  }

  return map;
}

function enrichCustomersWithNlmt(list: Customer[], nlmtMap: Map<string, NlmtSupplement>): Customer[] {
  if (!nlmtMap || nlmtMap.size === 0) return list;
  return list.map(c => {
    const code = String(c.customerCode || '').trim().toUpperCase();
    if (!code) return c;
    const nlmt = nlmtMap.get(code);
    if (!nlmt) return c;
    return {
      ...c,
      tiRatio: String(c.tiRatio || '').trim() ? c.tiRatio : nlmt.tiRatio,
      notes: String(c.notes || '').trim() ? c.notes : nlmt.notes,
      solarPower: String(c.solarPower || '').trim() ? c.solarPower : nlmt.solarPower,
      directIndirectType: String(c.directIndirectType || '').trim() ? c.directIndirectType : nlmt.directIndirectType,
    };
  });
}

export function useGoogleSheets(accessToken: string | null) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [tiCustomers, setTiCustomers] = useState<any[]>([]);
  const [sourcePoints, setSourcePoints] = useState<any[]>([]);
  const [tiSourcePoints, setTiSourcePoints] = useState<any[]>([]);
  const [stationNames, setStationNames] = useState<Record<string, string>>({});
  const [defaultContractMap, setDefaultContractMap] = useState<Map<string, ContractSigningInfo>>(new Map());
  const [uploadedContractMap, setUploadedContractMap] = useState<Map<string, ContractSigningInfo> | null>(null);
  const [contractFileName, setContractFileName] = useState<string | null>(null);
  const [defaultAssigneeMap, setDefaultAssigneeMap] = useState<Map<string, string>>(new Map());
  const [uploadedAssigneeMap, setUploadedAssigneeMap] = useState<Map<string, string> | null>(null);
  const [assigneeFileName, setAssigneeFileName] = useState<string | null>(null);
  const [defaultMonthlyInvoices, setDefaultMonthlyInvoices] = useState<MonthlyInvoiceRecord[]>([]);
  const [uploadedMonthlyInvoices, setUploadedMonthlyInvoices] = useState<MonthlyInvoiceRecord[] | null>(null);
  const [invoiceFileName, setInvoiceFileName] = useState<string | null>(null);
  const [defaultProduction12, setDefaultProduction12] = useState<Production12Dataset | null>(null);
  const [uploadedProduction12, setUploadedProduction12] = useState<Production12Dataset | null>(null);
  const [production12FileName, setProduction12FileName] = useState<string | null>(null);

  const fetchCustomers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if (accessToken) {
        // Authenticated Google Sheets API v4
        const metaRes = await fetch(
          `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}?fields=sheets(properties(title,sheetId))`,
          {
            headers: {
              Authorization: `Bearer ${accessToken}`,
            },
          }
        );

        if (!metaRes.ok) {
          throw new Error(`Failed to fetch spreadsheet metadata: ${metaRes.statusText}`);
        }

        const metaData = await metaRes.json();
        const firstSheetTitle = metaData.sheets[0]?.properties.title;
        let secondSheetTitle = metaData.sheets[1]?.properties.title;
        let periodicSheetTitle = null;
        let tiSheetTitle = null;
        let sourcePointsSheetTitle = null;
        let tiDauNguonSheetTitle = null;
        let pricingChangeSheetTitle = null;
        let contractSigningSheetTitle = null;
        let stationNamesSheetTitle = null;
        let nlmtSheetTitle = null;
        let assigneeSheetTitle = null;
        let invoiceSheetTitle = null;
        let production12SheetTitle = null;
        for (const s of metaData.sheets) {
          const title = `${s.properties.title}`.toLowerCase();
          if (title.includes('phải thay định kỳ') || title === 'danh sách phải thay định kỳ') {
            periodicSheetTitle = s.properties.title;
          }
          if (title.includes('ti') && !title.includes('đầu nguồn') && !title.includes('nlmt') && !title.includes('3p')) {
            tiSheetTitle = s.properties.title;
          }
          if (title.includes('đầu nguồn') && !title.includes('ti')) {
            sourcePointsSheetTitle = s.properties.title;
          }
          if (title.includes('ti') && title.includes('đầu nguồn')) {
            tiDauNguonSheetTitle = s.properties.title;
          }
          if (title.includes('thay đổi biểu giá')) {
            pricingChangeSheetTitle = s.properties.title;
          }
          if (title.includes('ký hợp đồng') || title.includes('hợp đồng lại')) {
            contractSigningSheetTitle = s.properties.title;
          }
          if (title.includes('tên trạm') || (title.includes('mã trạm') && title.includes('trạm'))) {
            stationNamesSheetTitle = s.properties.title;
          }
          if (title.includes('nlmt') || (title.includes('3p') && title.includes('gt'))) {
            nlmtSheetTitle = s.properties.title;
          }
          if (title.includes('giao lấy giấy') || title.includes('giao lay giay') || title.includes('giao giấy')) {
            assigneeSheetTitle = s.properties.title;
          }
          if (title.includes('hóa đơn') || title.includes('hoa don')) {
            invoiceSheetTitle = s.properties.title;
          }
          if (title.includes('sản lượng') || title.includes('san luong')) {
            production12SheetTitle = s.properties.title;
          }
          if (s.properties.sheetId === 1131885151) tiSheetTitle = s.properties.title;
          if (s.properties.sheetId === 1880586484) sourcePointsSheetTitle = s.properties.title;
        }

        if (!firstSheetTitle) throw new Error("No sheets found in the spreadsheet");

        const dataRes = await fetch(
          `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${encodeURIComponent(firstSheetTitle)}!A2:AA`,
          {
            headers: { Authorization: `Bearer ${accessToken}` },
          }
        );

        if (!dataRes.ok) {
          throw new Error(`Failed to fetch spreadsheet data: ${dataRes.statusText}`);
        }

        const rawData = await dataRes.json();
        let parsed = [];
        if (rawData.values && Array.isArray(rawData.values)) {
          parsed = rawData.values.map((row: any[]) => parseCustomerData(row));
        }

        let periodicSheetMap = new Map<string, Customer>();
        if (periodicSheetTitle) {
          try {
            const perRes = await fetch(
              `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${encodeURIComponent(periodicSheetTitle)}!A2:AA`,
              { headers: { Authorization: `Bearer ${accessToken}` } }
            );
            if (perRes.ok) {
              const rawPer = await perRes.json();
              if (rawPer.values && Array.isArray(rawPer.values)) {
                const parsedPer = rawPer.values.map((r: any[]) => parseCustomerData(r));
                parsedPer.forEach(cust => {
                  if (cust.customerCode) periodicSheetMap.set(cust.customerCode, cust);
                });
              }
            }
          } catch (e) {
            console.error("Failed to fetch periodic sheet", e);
          }
        }

        // Try load second sheet for comparison
        if (secondSheetTitle) {
          try {
            const data2Res = await fetch(
              `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${encodeURIComponent(secondSheetTitle)}!A2:AA`,
              { headers: { Authorization: `Bearer ${accessToken}` } }
            );
            if (data2Res.ok) {
              const rawData2 = await data2Res.json();
              if (rawData2.values && Array.isArray(rawData2.values)) {
                const secondSheetMap = new Map<string, Customer>();
                const parsed2 = rawData2.values.map((r: any[]) => parseCustomerData(r));
                parsed2.forEach((cust: Customer) => {
                  if (cust.customerCode) {
                    secondSheetMap.set(cust.customerCode, cust);
                  }
                });
                
                const firstSheetMap = new Map<string, Customer>();
                parsed.forEach(c => {
                  if (c.customerCode) firstSheetMap.set(c.customerCode, c);
                });

                let enrichedMain = parsed.map(c => {
                  let isReplaced = false;
                  let changes: Record<string, { old: string, new: string }> = {};
                  let status: 'new' | 'existing' = 'new';

                  if (c.customerCode && periodicSheetMap.has(c.customerCode)) {
                    const cPeriodic = periodicSheetMap.get(c.customerCode)!;
                    const cPeriodicDev = String(cPeriodic.deviceNumber || '').trim();
                    const cDev = String(c.deviceNumber || '').trim();
                    isReplaced = cPeriodicDev !== '' && cDev !== '' && cPeriodicDev !== cDev;
                  }

                  if (c.customerCode && secondSheetMap.has(c.customerCode)) {
                    status = 'existing';
                    const c2 = secondSheetMap.get(c.customerCode)!;

                    // Compare fields
                    const fieldsToCompare: (keyof Customer)[] = ['deviceNumber', 'customerName', 'priceString'];
                    fieldsToCompare.forEach(key => {
                      const val1 = String(c[key] || '').trim();
                      const val2 = String(c2[key] || '').trim();
                      if (val1 !== val2) {
                        changes[key] = { old: val2, new: val1 }; // Assuming c2 is baseline (older), c is current
                      }
                    });
                  }

                  return {
                    ...c,
                    isReplaced,
                    changes,
                    status
                  };
                });
                
                const removedCustomers = parsed2
                  .filter((c2: Customer) => c2.customerCode && !firstSheetMap.has(c2.customerCode))
                  .map((c2: Customer) => ({ ...c2, status: 'removed' as const }));

                parsed = [...enrichedMain, ...removedCustomers] as Customer[];
              }
            }
          } catch (e) {
            console.error("Failed to fetch second sheet for comparison", e);
          }
        }
        
        let fetchedTiData: any[] = [];
        if (pricingChangeSheetTitle) {
          try {
            const prcRes = await fetch(
              `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${encodeURIComponent(pricingChangeSheetTitle)}!A2:AA`,
              { headers: { Authorization: `Bearer ${accessToken}` } }
            );
            if (prcRes.ok) {
              const rawPrcData = await prcRes.json();
              if (rawPrcData.values && Array.isArray(rawPrcData.values)) {
                const oldMeters = new Map(rawPrcData.values.map((r: any[]) => [String(r[10] || '').trim(), String(r[2] || '').trim()]));
                parsed = parsed.map(c => {
                  const cusCode = String(c.customerCode || '').trim();
                  const currentDev = String(c.deviceNumber || '').trim();
                  let hasPricingChanged = false;
                  let isInPricingSheet = false;
                  if (cusCode && oldMeters.has(cusCode)) {
                    isInPricingSheet = true;
                    const oldDev = oldMeters.get(cusCode);
                    if (oldDev && oldDev !== currentDev) {
                      hasPricingChanged = true;
                    }
                  }
                  return { ...c, hasPricingChanged, isInPricingSheet };
                });
              }
            }
          } catch (e) {
            console.error("Failed to fetch pricing change sheet", e);
          }
        }

        if (tiSheetTitle) {
          try {
            const tiRes = await fetch(
              `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${encodeURIComponent(tiSheetTitle)}!A1:AA`,
              { headers: { Authorization: `Bearer ${accessToken}` } }
            );
            if (tiRes.ok) {
              const rawTiData = await tiRes.json();
              if (rawTiData.values && Array.isArray(rawTiData.values) && rawTiData.values.length > 0) {
                // assume the first non-empty row contains headers
                let hdIndex = 0;
                for (let i = 0; i < Math.min(rawTiData.values.length, 5); i++) {
                  if (rawTiData.values[i].some((cell: string) => String(cell).toLowerCase().includes('mã khách'))) {
                    hdIndex = i;
                    break;
                  }
                }
                const headers: string[] = rawTiData.values[hdIndex].map((h: string) => String(h).toLowerCase().trim());
                fetchedTiData = rawTiData.values.slice(hdIndex + 1).map((row: any[]) => {
                  const obj: any = {};
                  headers.forEach((h, idx) => {
                    if (h) {
                      if (obj[h] !== undefined) {
                        obj[`${h}_${idx}`] = row[idx] || '';
                      } else {
                        obj[h] = row[idx] || '';
                      }
                    }
                  });
                  return obj;
                });
              }
            }
          } catch (e) {
            console.error("Failed to fetch TI sheet", e);
          }
        }

        let fetchedSourcePointsData: any[] = [];
        if (sourcePointsSheetTitle) {
          try {
            const spRes = await fetch(
              `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${encodeURIComponent(sourcePointsSheetTitle)}!A1:AA`,
              { headers: { Authorization: `Bearer ${accessToken}` } }
            );
            if (spRes.ok) {
              const rawSpData = await spRes.json();
              if (rawSpData.values && Array.isArray(rawSpData.values) && rawSpData.values.length > 0) {
                let hdIndex = 0;
                for (let i = 0; i < Math.min(rawSpData.values.length, 5); i++) {
                  if (rawSpData.values[i].some((cell: string) => String(cell).toLowerCase().includes('dchi_ddo') || String(cell).toLowerCase().includes('ma_tram') || String(cell).toLowerCase().includes('địa chỉ'))) {
                    hdIndex = i;
                    break;
                  }
                }
                const headers: string[] = rawSpData.values[hdIndex].map((h: string) => String(h).toLowerCase().trim());
                fetchedSourcePointsData = rawSpData.values.slice(hdIndex + 1).map((row: any[]) => {
                  const obj: any = {};
                  headers.forEach((h, idx) => {
                    if (h) {
                      if (obj[h] !== undefined) {
                        obj[`${h}_${idx}`] = row[idx] || '';
                      } else {
                        obj[h] = row[idx] || '';
                      }
                    }
                  });
                  return obj;
                });
              }
            }
          } catch (e) {
            console.error("Failed to fetch Source Points sheet", e);
          }
        }

        let fetchedTiSourcePointsData: any[] = [];
        if (tiDauNguonSheetTitle) {
          try {
            const spRes = await fetch(
              `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${encodeURIComponent(tiDauNguonSheetTitle)}!A1:AA`,
              { headers: { Authorization: `Bearer ${accessToken}` } }
            );
            if (spRes.ok) {
              const rawSpData = await spRes.json();
              if (rawSpData.values && Array.isArray(rawSpData.values) && rawSpData.values.length > 0) {
                let hdIndex = 0;
                for (let i = 0; i < Math.min(rawSpData.values.length, 5); i++) {
                  if (rawSpData.values[i].some((cell: string) => String(cell).toLowerCase().includes('mã điển đo') || String(cell).toLowerCase().includes('mã thiết bị'))) {
                    hdIndex = i;
                    break;
                  }
                }
                const headers: string[] = rawSpData.values[hdIndex].map((h: string) => String(h).toLowerCase().trim());
                fetchedTiSourcePointsData = rawSpData.values.slice(hdIndex + 1).map((row: any[]) => {
                  const obj: any = {};
                  headers.forEach((h, idx) => {
                    if (h) {
                      if (obj[h] !== undefined) {
                        obj[`${h}_${idx}`] = row[idx] || '';
                      } else {
                        obj[h] = row[idx] || '';
                      }
                    }
                  });
                  return obj;
                });
              }
            }
          } catch (e) {
            console.error("Failed to fetch TI Source Points sheet", e);
          }
        }

        let fetchedContractMap = new Map<string, ContractSigningInfo>();
        if (contractSigningSheetTitle) {
          try {
            const csRes = await fetch(
              `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${encodeURIComponent(contractSigningSheetTitle)}!A1:Q`,
              { headers: { Authorization: `Bearer ${accessToken}` } }
            );
            if (csRes.ok) {
              const rawCsData = await csRes.json();
              if (rawCsData.values && Array.isArray(rawCsData.values)) {
                fetchedContractMap = buildContractSigningMapFromMatrix(rawCsData.values);
              }
            }
          } catch (e) {
            console.error("Failed to fetch contract signing sheet", e);
          }
        }

        let fetchedStationNames: Record<string, string> = {};
        if (stationNamesSheetTitle) {
          try {
            const stRes = await fetch(
              `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${encodeURIComponent(stationNamesSheetTitle)}!A1:F`,
              { headers: { Authorization: `Bearer ${accessToken}` } }
            );
            if (stRes.ok) {
              const rawStData = await stRes.json();
              if (rawStData.values && Array.isArray(rawStData.values)) {
                fetchedStationNames = parseStationNamesFromMatrix(rawStData.values);
              }
            }
          } catch (e) {
            console.error("Failed to fetch station names sheet", e);
          }
        }

        let nlmtMap = new Map<string, NlmtSupplement>();
        if (nlmtSheetTitle) {
          try {
            const nlmtRes = await fetch(
              `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${encodeURIComponent(nlmtSheetTitle)}!A2:AA`,
              { headers: { Authorization: `Bearer ${accessToken}` } }
            );
            if (nlmtRes.ok) {
              const rawNlmtData = await nlmtRes.json();
              if (rawNlmtData.values && Array.isArray(rawNlmtData.values)) {
                nlmtMap = buildNlmtMapFromRows(rawNlmtData.values, false);
              }
            }
          } catch (e) {
            console.error("Failed to fetch NLMT, 3P GT sheet", e);
          }
        }

        let fetchedAssigneeMap = new Map<string, string>();
        if (assigneeSheetTitle) {
          try {
            const asgRes = await fetch(
              `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${encodeURIComponent(assigneeSheetTitle)}!A1:P`,
              { headers: { Authorization: `Bearer ${accessToken}` } }
            );
            if (asgRes.ok) {
              const rawAsgData = await asgRes.json();
              if (rawAsgData.values && Array.isArray(rawAsgData.values)) {
                fetchedAssigneeMap = buildContractAssigneeMapFromMatrix(rawAsgData.values);
              }
            }
          } catch (e) {
            console.error("Failed to fetch Giao lấy giấy tờ sheet", e);
          }
        }

        let fetchedInvoices: MonthlyInvoiceRecord[] = [];
        if (invoiceSheetTitle) {
          try {
            const invRes = await fetch(
              `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${encodeURIComponent(invoiceSheetTitle)}!A1:M`,
              { headers: { Authorization: `Bearer ${accessToken}` } }
            );
            if (invRes.ok) {
              const rawInvData = await invRes.json();
              if (rawInvData.values && Array.isArray(rawInvData.values)) {
                fetchedInvoices = buildMonthlyInvoicesFromMatrix(rawInvData.values);
              }
            }
          } catch (e) {
            console.error("Failed to fetch Hóa đơn tháng sheet", e);
          }
        }

        let fetchedProduction12: Production12Dataset | null = null;
        if (production12SheetTitle) {
          try {
            const p12Res = await fetch(
              `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${encodeURIComponent(production12SheetTitle)}!A1:Z`,
              { headers: { Authorization: `Bearer ${accessToken}` } }
            );
            if (p12Res.ok) {
              const rawP12Data = await p12Res.json();
              if (rawP12Data.values && Array.isArray(rawP12Data.values)) {
                fetchedProduction12 = buildProduction12FromMatrix(rawP12Data.values);
              }
            }
          } catch (e) {
            console.error("Failed to fetch Sản lượng 12 sheet", e);
          }
        }

        setStationNames(fetchedStationNames);
        setDefaultContractMap(fetchedContractMap);
        setDefaultAssigneeMap(fetchedAssigneeMap);
        setDefaultMonthlyInvoices(fetchedInvoices);
        setDefaultProduction12(fetchedProduction12);
        setTiCustomers(fetchedTiData);
        setSourcePoints(fetchedSourcePointsData);
        setTiSourcePoints(fetchedTiSourcePointsData);
        setCustomers(enrichCustomersWithNlmt(parsed, nlmtMap));
      } else {
        // Fallback: Try to fetch as Public CSV
        const url1 = `https://docs.google.com/spreadsheets/d/${SPREADSHEET_ID}/gviz/tq?tqx=out:csv&sheet=Danh%20s%C3%A1ch%20t%E1%BB%95ng`;
        const url2 = `https://docs.google.com/spreadsheets/d/${SPREADSHEET_ID}/gviz/tq?tqx=out:csv&sheet=Danh%20s%C3%A1ch%20kh%C3%A1ch%20h%C3%A0ng%20%C4%91%E1%BA%BFn%2001/06/2026`;
        const url3 = `https://docs.google.com/spreadsheets/d/${SPREADSHEET_ID}/gviz/tq?tqx=out:csv&gid=1131885151`;
        const url4 = `https://docs.google.com/spreadsheets/d/${SPREADSHEET_ID}/gviz/tq?tqx=out:csv&gid=1880586484`;
        const url5 = `https://docs.google.com/spreadsheets/d/${SPREADSHEET_ID}/gviz/tq?tqx=out:csv&gid=766458961`;
        const url6 = `https://docs.google.com/spreadsheets/d/${SPREADSHEET_ID}/gviz/tq?tqx=out:csv&sheet=Danh%20s%C3%A1ch%20thay%20%C4%91%E1%BB%95i%20bi%E1%BB%83u%20gi%C3%A1`;
        const url7 = `https://docs.google.com/spreadsheets/d/${SPREADSHEET_ID}/gviz/tq?tqx=out:csv&sheet=Danh%20s%C3%A1ch%20ph%E1%BA%A3i%20thay%20%C4%91%E1%BB%8Bnh%20k%E1%BB%B3`;
        const url8 = `https://docs.google.com/spreadsheets/d/${SPREADSHEET_ID}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent('Danh sách đã ký Hợp đồng lại')}`;
        const url9 = `https://docs.google.com/spreadsheets/d/${SPREADSHEET_ID}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent('Mã trạm và tên Trạm')}`;
        const url10 = `https://docs.google.com/spreadsheets/d/${SPREADSHEET_ID}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent('Danh sách KH NLMT, 3P GT')}`;
        const url11 = `https://docs.google.com/spreadsheets/d/${SPREADSHEET_ID}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent('Giao lấy giấy tở')}`;
        let invoiceGid = '1762772381';
        let production12Gid = '1477711228';
        try {
          const htmlRes = await fetch(`https://docs.google.com/spreadsheets/d/${SPREADSHEET_ID}/htmlview`);
          if (htmlRes.ok) {
            const html = await htmlRes.text();
            const matches = [...html.matchAll(/name:\s*"([^"]+)",\s*pageUrl:\s*"[^"]*gid=(\d+)/g)];
            const invMatch = matches.find(m => {
              const lower = m[1].toLowerCase();
              return lower.includes('hóa đơn') || lower.includes('hoa don') || lower.includes('hđ tháng');
            });
            if (invMatch?.[2]) {
              invoiceGid = invMatch[2];
            }
            const prodMatch = matches.find(m => {
              const lower = m[1].toLowerCase();
              return lower.includes('sản lượng') || lower.includes('san luong');
            });
            if (prodMatch?.[2]) {
              production12Gid = prodMatch[2];
            }
          }
        } catch {
          // Fallback to default gids
        }

        const url12 = `https://docs.google.com/spreadsheets/d/${SPREADSHEET_ID}/gviz/tq?tqx=out:csv&gid=${invoiceGid}`;
        const url13 = `https://docs.google.com/spreadsheets/d/${SPREADSHEET_ID}/gviz/tq?tqx=out:csv&gid=${production12Gid}`;

        try {
          const [text1, text2, text3, text4, text5, text6, text7, text8, text9, text10, text11, text12, text13] = await Promise.all([
            fetch(url1).then(r => r.text()),
            fetch(url2).then(r => r.text()),
            fetch(url3).then(r => r.text()).catch(() => ''),
            fetch(url4).then(r => r.text()).catch(() => ''),
            fetch(url5).then(r => r.text()).catch(() => ''),
            fetch(url6).then(r => r.text()).catch(() => ''),
            fetch(url7).then(r => r.text()).catch(() => ''),
            fetch(url8).then(r => r.text()).catch(() => ''),
            fetch(url9).then(r => r.text()).catch(() => ''),
            fetch(url10).then(r => r.text()).catch(() => ''),
            fetch(url11).then(r => r.text()).catch(() => ''),
            fetch(url12).then(r => r.text()).catch(() => ''),
            fetch(url13).then(r => r.text()).catch(() => '')
          ]);

          let parsedMain: Customer[] = [];
          
          Papa.parse(text1, {
            header: false,
            skipEmptyLines: true,
            complete: (results) => {
              const data = results.data as string[][];
              if (data.length > 0) {
                const firstCell = String(data[0][0]).toLowerCase();
                const isHeader = firstCell.includes('mã đơn vị') || firstCell.includes('stt') || firstCell.includes('ma don') || firstCell === '"mã đơn vị"';
                const startIndex = isHeader ? 1 : 0;
                parsedMain = data.slice(startIndex).map(row => parseCustomerData(row));
              }
            }
          });

          let secondSheetMap = new Map<string, Customer>();
          let parsed2: Customer[] = [];
          Papa.parse(text2, {
            header: false,
            skipEmptyLines: true,
            complete: (results) => {
              const data = results.data as string[][];
              if (data.length > 0) {
                const firstCell = String(data[0][0]).toLowerCase();
                const isHeader = firstCell.includes('mã đơn vị') || firstCell.includes('stt') || firstCell.includes('ma don') || firstCell === '"mã đơn vị"';
                const startIndex = isHeader ? 1 : 0;
                parsed2 = data.slice(startIndex).map(row => parseCustomerData(row));
                secondSheetMap = new Map(parsed2.map(c => [c.customerCode, c]));
              }
            }
          });

          let fetchedTiData: any[] = [];
          if (text3) {
            Papa.parse(text3, {
              header: false,
              skipEmptyLines: true,
              complete: (results) => {
                const data = results.data as string[][];
                if (data.length > 0) {
                  let hdIndex = 0;
                  for (let i = 0; i < Math.min(data.length, 5); i++) {
                    if (data[i].some(cell => String(cell).toLowerCase().includes('mã khách'))) {
                      hdIndex = i;
                      break;
                    }
                  }
                  const headers = data[hdIndex].map(h => String(h).toLowerCase().trim());
                  fetchedTiData = data.slice(hdIndex + 1).map(row => {
                    const obj: any = {};
                    headers.forEach((h, idx) => {
                      if (h) {
                        if (obj[h] !== undefined) {
                          obj[`${h}_${idx}`] = row[idx] || '';
                        } else {
                          obj[h] = row[idx] || '';
                        }
                      }
                    });
                    return obj;
                  });
                }
              }
            });
          }

          let fetchedSourcePointsData: any[] = [];
          if (text4) {
            Papa.parse(text4, {
              header: false,
              skipEmptyLines: true,
              complete: (results) => {
                const data = results.data as string[][];
                if (data.length > 0) {
                  let hdIndex = 0;
                  for (let i = 0; i < Math.min(data.length, 5); i++) {
                    if (data[i].some(cell => String(cell).toLowerCase().includes('dchi_ddo') || String(cell).toLowerCase().includes('ma_tram') || String(cell).toLowerCase().includes('địa chỉ'))) {
                      hdIndex = i;
                      break;
                    }
                  }
                  const headers = data[hdIndex].map(h => String(h).toLowerCase().trim());
                  fetchedSourcePointsData = data.slice(hdIndex + 1).map(row => {
                    const obj: any = {};
                    headers.forEach((h, idx) => {
                      if (h) {
                        if (obj[h] !== undefined) {
                          obj[`${h}_${idx}`] = row[idx] || '';
                        } else {
                          obj[h] = row[idx] || '';
                        }
                      }
                    });
                    return obj;
                  });
                }
              }
            });
          }

          let fetchedTiSourcePointsData: any[] = [];
          if (text5) {
            Papa.parse(text5, {
              header: false,
              skipEmptyLines: true,
              complete: (results) => {
                const data = results.data as string[][];
                if (data.length > 0) {
                  let hdIndex = 0;
                  for (let i = 0; i < Math.min(data.length, 5); i++) {
                    if (data[i].some(cell => String(cell).toLowerCase().includes('ma_ddo') || String(cell).toLowerCase().includes('mã điển đo') || String(cell).toLowerCase().includes('mã thiết bị'))) {
                      hdIndex = i;
                      break;
                    }
                  }
                  const headers = data[hdIndex].map(h => String(h).toLowerCase().trim());
                  fetchedTiSourcePointsData = data.slice(hdIndex + 1).map(row => {
                    const obj: any = {};
                    headers.forEach((h, idx) => {
                      if (h) {
                        if (obj[h] !== undefined) {
                          obj[`${h}_${idx}`] = row[idx] || '';
                        } else {
                          obj[h] = row[idx] || '';
                        }
                      }
                    });
                    return obj;
                  });
                }
              }
            });
          }

          let periodicSheetMap = new Map<string, Customer>();
          if (text7) {
            Papa.parse(text7, {
              header: false,
              skipEmptyLines: true,
              complete: (results) => {
                const data = results.data as string[][];
                if (data.length > 0) {
                  const firstCell = String(data[0][0]).toLowerCase();
                  const isHeader = firstCell.includes('mã đơn vị') || firstCell.includes('stt') || firstCell.includes('ma don') || firstCell === '"mã đơn vị"';
                  const startIndex = isHeader ? 1 : 0;
                  const parsed = data.slice(startIndex).map(row => parseCustomerData(row));
                  parsed.forEach(c => {
                    if (c.customerCode) periodicSheetMap.set(c.customerCode, c);
                  });
                }
              }
            });
          }

          const firstSheetMap = new Map<string, Customer>();
          parsedMain.forEach(c => {
            if (c.customerCode) firstSheetMap.set(c.customerCode, c);
          });

          if (secondSheetMap.size > 0 && parsedMain.length > 0) {
            let enrichedMain = parsedMain.map(c => {
              let isReplaced = false;
              let changes: Record<string, { old: string, new: string }> = {};
              let status: 'new' | 'existing' = 'new';
              
              if (c.customerCode && periodicSheetMap.has(c.customerCode)) {
                const cPeriodic = periodicSheetMap.get(c.customerCode)!;
                const cPeriodicDev = String(cPeriodic.deviceNumber || '').trim();
                const cDev = String(c.deviceNumber || '').trim();
                isReplaced = cPeriodicDev !== '' && cDev !== '' && cPeriodicDev !== cDev;
              }

              if (c.customerCode && secondSheetMap.has(c.customerCode)) {
                status = 'existing';
                const c2 = secondSheetMap.get(c.customerCode)!;

                const fieldsToCompare: (keyof Customer)[] = ['deviceNumber', 'customerName', 'priceString'];
                fieldsToCompare.forEach(key => {
                  const val1 = String(c[key] || '').trim();
                  const val2 = String(c2[key] || '').trim();
                  if (val1 !== val2) {
                    changes[key] = { old: val2, new: val1 };
                  }
                });
              }

              return { ...c, isReplaced, changes, status };
            });
            
            const removedCustomers = parsed2
              .filter(c2 => c2.customerCode && !firstSheetMap.has(c2.customerCode))
              .map(c2 => ({ ...c2, status: 'removed' as const }));

            parsedMain = [...enrichedMain, ...removedCustomers];
          }

          if (text6) {
            Papa.parse(text6, {
              header: false,
              skipEmptyLines: true,
              complete: (results) => {
                const data = results.data as string[][];
                if (data.length > 0) {
                  const oldMeters = new Map(data.map(r => [String(r[10] || '').trim(), String(r[2] || '').trim()]));
                  parsedMain = parsedMain.map(c => {
                    const cusCode = String(c.customerCode || '').trim();
                    const currentDev = String(c.deviceNumber || '').trim();
                    let hasPricingChanged = false;
                    let isInPricingSheet = false;
                    if (cusCode && oldMeters.has(cusCode)) {
                      isInPricingSheet = true;
                      const oldDev = oldMeters.get(cusCode);
                      if (oldDev && oldDev !== currentDev) {
                        hasPricingChanged = true;
                      }
                    }
                    return { ...c, hasPricingChanged, isInPricingSheet };
                  });
                }
              }
            });
          }

          let fetchedContractMap = new Map<string, ContractSigningInfo>();
          if (text8) {
            Papa.parse(text8, {
              header: false,
              skipEmptyLines: true,
              complete: (results) => {
                const data = results.data as string[][];
                if (data.length > 0) {
                  fetchedContractMap = buildContractSigningMapFromMatrix(data);
                }
              }
            });
          }

          let fetchedStationNames: Record<string, string> = {};
          if (text9) {
            Papa.parse(text9, {
              header: false,
              skipEmptyLines: true,
              complete: (results) => {
                const data = results.data as string[][];
                if (data.length > 0) {
                  fetchedStationNames = parseStationNamesFromMatrix(data);
                }
              }
            });
          }

          let nlmtMap = new Map<string, NlmtSupplement>();
          if (text10) {
            Papa.parse(text10, {
              header: false,
              skipEmptyLines: true,
              complete: (results) => {
                const data = results.data as string[][];
                if (data.length > 0) {
                  nlmtMap = buildNlmtMapFromRows(data, true);
                }
              }
            });
          }

          let fetchedAssigneeMap = new Map<string, string>();
          if (text11) {
            Papa.parse(text11, {
              header: false,
              skipEmptyLines: true,
              complete: (results) => {
                const data = results.data as string[][];
                if (data.length > 0) {
                  fetchedAssigneeMap = buildContractAssigneeMapFromMatrix(data);
                }
              }
            });
          }

          let fetchedInvoices: MonthlyInvoiceRecord[] = [];
          if (text12) {
            Papa.parse(text12, {
              header: false,
              skipEmptyLines: true,
              complete: (results) => {
                const data = results.data as string[][];
                if (data.length > 0) {
                  fetchedInvoices = buildMonthlyInvoicesFromMatrix(data);
                }
              }
            });
          }

          let fetchedProduction12: Production12Dataset | null = null;
          if (text13) {
            Papa.parse(text13, {
              header: false,
              skipEmptyLines: true,
              complete: (results) => {
                const data = results.data as string[][];
                if (data.length > 0) {
                  fetchedProduction12 = buildProduction12FromMatrix(data);
                }
              }
            });
          }

          setStationNames(fetchedStationNames);
          setDefaultContractMap(fetchedContractMap);
          setDefaultAssigneeMap(fetchedAssigneeMap);
          setDefaultMonthlyInvoices(fetchedInvoices);
          setDefaultProduction12(fetchedProduction12);
          setTiCustomers(fetchedTiData);
          setSourcePoints(fetchedSourcePointsData);
          setTiSourcePoints(fetchedTiSourcePointsData);
          setCustomers(enrichCustomersWithNlmt(parsedMain, nlmtMap));
          setLoading(false);

        } catch (err: any) {
          console.error(err);
          setError("Không thể tải dữ liệu. Hãy đảm bảo File Google Sheet đã được Mở quyền chia sẻ thành 'Bất kỳ ai có liên kết' (Public) hoặc bạn phải Đăng nhập.");
          setLoading(false);
          setCustomers([]);
        }
        return;
      }
    } catch (err: any) {
      console.error(err);
      setError(err.message || 'An error occurred while fetching data');
    } finally {
      if (accessToken) setLoading(false);
    }
  }, [accessToken]);

  const importContractFile = useCallback(async (file: File) => {
    const parsedMap = await parseContractSigningExcelFile(file);
    setUploadedContractMap(parsedMap);
    setContractFileName(file.name);
  }, []);

  const resetContractFile = useCallback(() => {
    setUploadedContractMap(null);
    setContractFileName(null);
  }, []);

  const importAssigneeFile = useCallback(async (file: File) => {
    const parsedMap = await parseContractAssigneeExcelFile(file);
    setUploadedAssigneeMap(parsedMap);
    setAssigneeFileName(file.name);
  }, []);

  const resetAssigneeFile = useCallback(() => {
    setUploadedAssigneeMap(null);
    setAssigneeFileName(null);
  }, []);

  const importMonthlyInvoiceFile = useCallback(async (file: File) => {
    const parsed = await parseMonthlyInvoiceExcelFile(file);
    setUploadedMonthlyInvoices(parsed);
    setInvoiceFileName(file.name);
  }, []);

  const resetMonthlyInvoiceFile = useCallback(() => {
    setUploadedMonthlyInvoices(null);
    setInvoiceFileName(null);
  }, []);

  const importProduction12File = useCallback(async (file: File) => {
    const parsed = await parseProduction12ExcelFile(file);
    setUploadedProduction12(parsed);
    setProduction12FileName(file.name);
  }, []);

  const resetProduction12File = useCallback(() => {
    setUploadedProduction12(null);
    setProduction12FileName(null);
  }, []);

  const enrichedCustomers = useMemo(() => {
    const activeContractMap = uploadedContractMap ?? defaultContractMap;
    const activeAssigneeMap = uploadedAssigneeMap ?? defaultAssigneeMap;
    return customers.map(c => {
      if (!isPB1508Customer(c)) return c;
      const code = String(c.customerCode || '').trim().toUpperCase();
      const contractSigning = activeContractMap.get(code);
      const contractAssignee = activeAssigneeMap.get(code);
      if (!contractSigning && !contractAssignee) return c;
      return { ...c, contractSigning, contractAssignee };
    });
  }, [customers, defaultContractMap, uploadedContractMap, defaultAssigneeMap, uploadedAssigneeMap]);

  const monthlyInvoices = useMemo(
    () => enrichInvoicesWithCustomers(uploadedMonthlyInvoices ?? defaultMonthlyInvoices, enrichedCustomers),
    [uploadedMonthlyInvoices, defaultMonthlyInvoices, enrichedCustomers]
  );

  const production12Data = uploadedProduction12 ?? defaultProduction12;

  return {
    customers: enrichedCustomers,
    tiCustomers,
    sourcePoints,
    tiSourcePoints,
    stationNames,
    monthlyInvoices,
    production12Data,
    loading,
    error,
    fetchCustomers,
    importContractFile,
    resetContractFile,
    contractFileName,
    importAssigneeFile,
    resetAssigneeFile,
    assigneeFileName,
    importMonthlyInvoiceFile,
    resetMonthlyInvoiceFile,
    invoiceFileName,
    importProduction12File,
    resetProduction12File,
    production12FileName,
  };
}
