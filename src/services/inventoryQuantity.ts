/** 재고 수량은 누락·비정상 값과 실제 0을 구분합니다. */
export function parseInventoryQuantity(value: unknown): number | null {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  if (typeof value === 'string' && !/^\d+$/.test(value.trim())) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
}

/** 중복 행의 수량이 다르면 뒤에 같은 값이 한 번 더 나와도 미확인으로 유지합니다. */
export function recordInventoryQuantity(
  quantities: Map<string, number | null>,
  code: string,
  value: unknown,
) {
  const quantity = parseInventoryQuantity(value);
  const previous = quantities.get(code);
  quantities.set(code, previous !== undefined && previous !== quantity ? null : quantity);
}
