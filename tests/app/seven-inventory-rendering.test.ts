import { expect, it, vi } from 'vitest';
import { runCli } from '../../src/cli.js';

it('shows known and unknown store quantities and partial failures in the human-readable CLI', async () => {
  const payload = { success: true, data: {
    stockAvailable: true,
    note: '실시간 재고 데이터가 포함되어 있습니다.',
    stockError: { message: '일부 매장 요청 실패' },
    inventory: { stores: [
      { storeName: '확인 매장', stockQuantity: 3 },
      { storeName: '품절 매장', stockQuantity: 0 },
      { storeName: '미확인 매장', stockQuantity: -1 },
    ] },
  } };
  const output: string[] = [];
  const code = await runCli(['seveneleven-inventory', '과자'], {
    fetchImpl: vi.fn<typeof fetch>().mockResolvedValue(Response.json(payload)),
    writeOut: (line) => output.push(line), writeErr: vi.fn(),
  });
  expect(code).toBe(0);
  const text = output.join('\n');
  expect(text).toContain('재고 일부 또는 전체 미확인');
  expect(text).toContain('확인 매장 / 수량 3');
  expect(text).toContain('품절 매장 / 수량 0');
  expect(text).toContain('미확인 매장 / 수량 확인 불가');
  expect(text).toContain('재고 조회 오류: 일부 매장 요청 실패');
});

it('does not treat unknown stock as a successful stock lookup when no quantities are available', async () => {
  const output: string[] = [];
  const code = await runCli(['seveneleven-inventory', '과자'], {
    fetchImpl: vi.fn<typeof fetch>().mockResolvedValue(Response.json({ success: true, data: {
      stockAvailable: false, note: '선택한 매장의 재고 수량을 확인하지 못했습니다.',
      inventory: { stores: [{ storeName: '미확인 매장', stockQuantity: -1 }] },
    } })),
    writeOut: (line) => output.push(line), writeErr: vi.fn(),
  });
  expect(code).toBe(0);
  expect(output.join('\n')).toContain('재고 일부 또는 전체 미확인');
  expect(output.join('\n')).toContain('수량 확인 불가');
  expect(output.join('\n')).toContain('안내: 선택한 매장의 재고 수량을 확인하지 못했습니다.');
});

it('keeps confirmed results and JSON output intact', async () => {
  const payload = { success: true, data: { stockAvailable: true, stockError: null,
    inventory: { stores: [{ storeName: '확인 매장', stockQuantity: 3 }] } } };
  for (const json of [false, true]) {
    const output: string[] = [];
    const code = await runCli(['seveneleven-inventory', '과자', ...(json ? ['--json'] : [])], {
      fetchImpl: vi.fn<typeof fetch>().mockResolvedValue(Response.json(payload)),
      writeOut: (line) => output.push(line), writeErr: vi.fn(),
    });
    expect(code).toBe(0);
    if (json) expect(JSON.parse(output.join('\n'))).toEqual(payload);
    else {
      expect(output.join('\n')).toContain('요청 성공');
      expect(output.join('\n')).toContain('확인 매장 / 수량 3');
    }
  }
});
