import { describe, expect, it, vi } from 'vitest';
import { runCli } from '../../src/cli.js';

describe('inventory CLI page summary', () => {
  const payload = {
    success: true,
    data: {
      productId: '123', onlineStock: null,
      storeInventory: {
        totalStores: 24, inStockCount: 1, outOfStockCount: 1, unknownStockCount: 1,
        page: 1, pageSize: 3,
        stores: [
          { storeName: 'A', quantity: 2 },
          { storeName: 'B', quantity: 0 },
          { storeName: 'C', quantity: null },
        ],
      },
    },
  };

  it('distinguishes the returned page, total matches and unknown quantities', async () => {
    const output: string[] = [];
    const code = await runCli(['inventory', '123', '--pageSize', '3'], {
      fetchImpl: vi.fn<typeof fetch>().mockResolvedValue(Response.json(payload)),
      writeOut: (line) => output.push(line), writeErr: vi.fn(),
    });
    expect(code).toBe(0);
    expect(output.join('\n')).toContain('검색 매장: 24곳');
    expect(output.join('\n')).toContain('현재 페이지: 조회 3곳 / 재고보유 1곳 / 수량 미확인 1곳');
    expect(output.join('\n')).toContain('온라인 재고: 확인 불가');
  });

  it('preserves the full JSON response', async () => {
    const output: string[] = [];
    const code = await runCli(['inventory', '123', '--json'], {
      fetchImpl: vi.fn<typeof fetch>().mockResolvedValue(Response.json(payload)),
      writeOut: (line) => output.push(line), writeErr: vi.fn(),
    });
    expect(code).toBe(0);
    expect(JSON.parse(output.join('\n'))).toEqual(payload);
  });
});
