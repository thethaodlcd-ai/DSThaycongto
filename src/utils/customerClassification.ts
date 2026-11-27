import { Customer } from '../types/customer';

export const MAIN_CUSTOMER_TYPE_LABELS = [
  'Sinh hoạt (SHBT)',
  'Bệnh viện - Trường học (CQBV)',
  'Cơ quan hành chính (CQHC)',
  'Kinh doanh (KDDV)',
  'Sản xuất (SXBT)',
  'Nhiều loại giá (Hỗn hợp)',
] as const;

export type CustomerTypeLabel = (typeof MAIN_CUSTOMER_TYPE_LABELS)[number] | 'Khác';

export function classifyCustomerType(priceString?: string): CustomerTypeLabel {
  const p = String(priceString || '').toUpperCase();
  const hasSHBT = p.includes('SHBT');
  const hasCQBV = p.includes('CQBV');
  const hasCQHC = p.includes('CQHC');
  const hasKDDV = p.includes('KDDV');
  const hasSXBT = p.includes('SXBT');

  const matchCount = [hasSHBT, hasCQBV, hasCQHC, hasKDDV, hasSXBT].filter(Boolean).length;

  if (matchCount > 1) return 'Nhiều loại giá (Hỗn hợp)';
  if (matchCount === 0) return 'Khác';
  if (hasSHBT) return 'Sinh hoạt (SHBT)';
  if (hasCQBV) return 'Bệnh viện - Trường học (CQBV)';
  if (hasCQHC) return 'Cơ quan hành chính (CQHC)';
  if (hasKDDV) return 'Kinh doanh (KDDV)';
  return 'Sản xuất (SXBT)';
}

export function isShbtCustomer(c: Customer): boolean {
  return classifyCustomerType(c.priceString) === 'Sinh hoạt (SHBT)';
}
