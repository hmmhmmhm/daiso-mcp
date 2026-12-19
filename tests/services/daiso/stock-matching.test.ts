import { beforeEach, expect, it, vi } from 'vitest';
import {
  fetchOnlineStock,
  fetchStoreInventory,
} from '../../../src/services/daiso/tools/checkInventory.js';

const mocks = vi.hoisted(() => ({ direct: vi.fn(), stores: vi.fn() }));
vi.mock('../../../src/services/daiso/client.js', () => ({
  fetchDaisoJson: mocks.direct,
  fetchDaisoJsonWithAuth: mocks.stores,
}));

beforeEach(() => {
  mocks.direct.mockReset();
  mocks.stores.mockReset();
});

it.each([
  [{ pdNo: '124', stck: 8 }, null],
  [{ pdNo: null, stck: 8 }, null],
  [{ pdNo: '123', stck: 0 }, 0],
  [{ pdNo: 123, stck: 5 }, 5],
  [{ stck: 3 }, 3],
])('온라인 재고에서 상품 코드가 바뀐 응답을 사용하지 않는다 %#', async (data, expected) => {
  mocks.direct.mockResolvedValueOnce({ success: true, data });
  expect(await fetchOnlineStock('123')).toBe(expected);
});

it('점포 코드와 상품을 맞추고 중복 응답이 충돌하면 조회 순서와 무관하게 미확인으로 둔다', async () => {
  const stores = ['A', 'B', 'C', 'D', 'E', 'F'].map((strCd) => ({ strCd }));
  const rows = [
    { pdNo: '456', strCd: 'A', stck: '3' },
    { pdNo: '123', strCd: 'B', stck: '0' },
    { pdNo: '456', strCd: 'B', stck: '1' },
    { pdNo: '123', strCd: 'C', stck: '2' },
    { pdNo: '123', strCd: 'C', stck: '8' },
    { pdNo: '123', strCd: 'C', stck: '8' },
    { pdNo: '123', strCd: 'D', stck: '5' },
    { pdNo: '123', strCd: 'D', stck: '5' },
    { strCd: 'E', stck: '4' },
    { pdNo: '123', strCd: 'other', stck: '10' },
    null,
  ];
  mocks.direct.mockResolvedValue({ data: stores });
  for (const data of [rows, [...rows].reverse()]) {
    mocks.stores.mockResolvedValueOnce({ success: true, data });
    const result = await fetchStoreInventory('123', 37.5, 127);
    expect(result.stores.map((store) => store.quantity)).toEqual([null, 0, null, 5, 4, null]);
    expect(result.totalCount).toBe(6);
  }
});

it('매장 목록만 있고 수량 목록 형식이 틀리면 해당 수량은 미확인이다', async () => {
  mocks.direct.mockResolvedValueOnce({ data: [{ strCd: 'A' }] });
  mocks.stores.mockResolvedValueOnce({ success: true, data: {} });
  const result = await fetchStoreInventory('123', 37.5, 127);
  expect(result.stores[0].quantity).toBeNull();
});
