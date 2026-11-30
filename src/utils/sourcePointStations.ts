function getRowValue(obj: Record<string, any>, keys: string[]): string {
  const objKeys = Object.keys(obj);
  const exactKey = objKeys.find(k => keys.includes(k));
  if (exactKey) return String(obj[exactKey] ?? '').trim();
  const partialKey = objKeys.find(k => keys.some(search => k.includes(search)));
  return partialKey ? String(obj[partialKey] ?? '').trim() : '';
}

export function extractSourcePointStationCodes(sourcePoints: Record<string, any>[]): Set<string> {
  const result = new Set<string>();
  if (!sourcePoints || sourcePoints.length === 0) return result;

  const getVhCong = (row: Record<string, any>) =>
    getRowValue(row, ['vh_cong', 'vận hành cổng', 'loại']).toUpperCase();

  const hasDtOrTiFlag = sourcePoints.some(row => {
    const vh = getVhCong(row);
    return vh === 'DT' || vh === 'TI';
  });

  const targetRows = hasDtOrTiFlag
    ? sourcePoints.filter(row => getVhCong(row) === 'DT')
    : sourcePoints;

  targetRows.forEach(row => {
    const maTram = getRowValue(row, ['ma_tram', 'mã trạm']);
    if (maTram) {
      result.add(maTram);
    }
  });

  return result;
}
