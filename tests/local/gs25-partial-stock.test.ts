import { afterEach, expect, it, vi } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createLocalMcpServer } from '../../src/local/mcp.js';
import { runCli } from '../../src/cli.js';

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

it('identifies unconfirmed GS25 stock in local CLI and MCP totals', async () => {
  const token = `e30.${Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url')}.sig`;
  vi.stubEnv('GS25_LOCAL_ACCESS_TOKEN', token);
  vi.stubEnv('GS25_LOCAL_DEVICE_ID', 'dummy-device');
  vi.stubEnv('GS25_LOCAL_SESSION_FILE', undefined);
  vi.stubEnv('GS25_API_KEY', undefined);
  vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => Response.json({ stores: [
    { storeCode: 'one', storeName: '확인 매장', realStockQuantity: 3 },
    { storeCode: 'two', storeName: '미확인 매장', realStockQuantity: null },
  ] })));
  const output: string[] = [];
  const errors: string[] = [];
  const server = createLocalMcpServer();
  const client = new Client({ name: 'gs25-partial-test', version: '1' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  try {
    const code = await runCli(['gs25-inventory', '콜라', '--itemCode', '123', '--lat', '37.5', '--lng', '127'], { writeOut: (line) => output.push(line), writeErr: (line) => errors.push(line) });
    expect(code, errors.join(' ')).toBe(0);
    expect(output.join('\n')).toContain('수량 미확인 매장 1곳은 재고 합계에 포함되지 않습니다');
    expect(output.join('\n')).toContain('수량 확인 불가');
    const jsonOutput: string[] = [];
    expect(await runCli(['gs25-inventory', '--itemCode', '123', '--lat', '37.5', '--lng', '127', '--json'], { writeOut: (line) => jsonOutput.push(line), writeErr: (line) => errors.push(line) })).toBe(0);
    expect(JSON.parse(jsonOutput.join('\n')).data).toMatchObject({ itemCodeUsed: true, itemCode: '123' });
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
    const result = await client.callTool({ name: 'check_inventory', arguments: { service: 'gs25', keyword: '콜라', itemCode: '123', latitude: 37.5, longitude: 127 } });
    expect(result.isError, JSON.stringify(result.content)).not.toBe(true);
    const data = result.structuredContent as { note: string; inventory: { totalStockQuantity: number; unknownStockStoreCount: number } };
    expect(data.inventory).toMatchObject({ totalStockQuantity: 3, unknownStockStoreCount: 1 });
    expect(data.note).toContain('수량 미확인 매장 1곳은 재고 합계에 포함되지 않습니다');
    expect(data.note).toContain('isSoldOut=false여도 재고 유무를 알 수 없습니다');
  } finally {
    await client.close();
    await server.close();
  }
});
