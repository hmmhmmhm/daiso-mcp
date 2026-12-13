import { afterEach, expect, it, vi } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { runCli } from '../../src/cli.js';
import { createLocalMcpServer } from '../../src/local/mcp.js';

afterEach(() => vi.unstubAllGlobals());

it('does not return a different product for an unmatched requested ID through CLI or MCP', async () => {
  vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => Response.json({
    resultSet: { result: [{ resultDocuments: [{ PD_NO: '11111', PDNM: '다른 상품', PD_PRC: '1000' }] }] },
  })));
  const output: string[] = [];
  const errors: string[] = [];
  const server = createLocalMcpServer();
  const client = new Client({ name: 'product-id-test', version: '1' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  try {
    expect(await runCli(['product', '99999', '--json'], { writeOut: (line) => output.push(line), writeErr: (line) => errors.push(line) })).toBe(1);
    expect(output).toEqual([]);
    expect(errors.join(' ')).toContain('요청한 제품 ID와 일치하는 상품을 찾지 못했습니다');
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
    const result = await client.callTool({ name: 'get_product_details', arguments: { service: 'daiso', operation: 'price', productId: '99999' } });
    expect(result.isError).toBe(true);
    expect(JSON.stringify(result)).not.toContain('다른 상품');
    expect(JSON.stringify(result)).toContain('검색 결과에서 상품을 찾지 못했습니다');
  } finally {
    await client.close();
    await server.close();
  }
});
