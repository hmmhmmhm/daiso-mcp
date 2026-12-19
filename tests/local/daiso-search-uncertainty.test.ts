import { afterEach, describe, expect, it, vi } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { runCli } from '../../src/cli.js';
import { createLocalMcpServer } from '../../src/local/mcp.js';

afterEach(() => vi.unstubAllGlobals());

describe('Daiso product search uncertainty', () => {
  it.each([
    ...[null, {}, { PD_NO: '  ' }, { PD_NO: 42 }].map((invalid) => ({
      resultSet: { result: [{ resultDocuments: [{ PD_NO: '1' }, invalid] }] },
    })),
    null, {}, { resultSet: { result: [{}] } }, { resultSet: { result: [{ resultDocuments: null }] } }, { resultSet: { result: [{ resultDocuments: {} }] } }])('reports an unconfirmed response instead of zero results: %j', async (body) => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => Response.json(body)));
    const output: string[] = [];
    const errors: string[] = [];
    const server = createLocalMcpServer();
    const client = new Client({ name: 'search-test', version: '1' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    try {
      expect(await runCli(['products', '수납', '--json'], { writeOut: (line) => output.push(line), writeErr: (line) => errors.push(line) })).toBe(1);
      expect(output).toEqual([]);
      expect(errors.join(' ')).toContain('DAISO_PRODUCT_SEARCH_UNCONFIRMED');
      errors.length = 0;
      expect(await runCli(['product', '123', '--json'], { writeOut: (line) => output.push(line), writeErr: (line) => errors.push(line) })).toBe(1);
      expect(errors.join(' ')).toContain('DAISO_PRODUCT_SEARCH_UNCONFIRMED');
      await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
      const result = await client.callTool({ name: 'search_products', arguments: { service: 'daiso', query: '수납' } });
      expect(result.isError).toBe(true);
      expect(JSON.stringify(result.content)).toContain('DAISO_PRODUCT_SEARCH_UNCONFIRMED');
      const details = await client.callTool({ name: 'get_product_details', arguments: { service: 'daiso', operation: 'price', productId: '123' } });
      expect(details.isError).toBe(true);
      expect(JSON.stringify(details.content)).toContain('DAISO_PRODUCT_SEARCH_UNCONFIRMED');
    } finally {
      await client.close();
      await server.close();
    }
  });

  it('accepts an explicitly empty result array', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => Response.json({ resultSet: { result: [{ totalSize: 0, resultDocuments: [] }] } })));
    const output: string[] = [];
    expect(await runCli(['products', '수납', '--json'], { writeOut: (line) => output.push(line), writeErr: vi.fn() })).toBe(0);
    expect(JSON.parse(output.join('\n')).data.products).toEqual([]);
  });

  it.each([undefined, -1, 0, '1'])('retains products but marks invalid or contradictory totals as unconfirmed: %j', async (totalSize) => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => Response.json({ resultSet: { result: [{ totalSize,
      resultDocuments: [{ PD_NO: '123', PDNM: '수납', PD_PRC: '1000' }],
    }] } })));
    const output: string[] = [];
    expect(await runCli(['products', '수납'], { writeOut: (line) => output.push(line), writeErr: vi.fn() })).toBe(0);
    expect(output.join('\n')).toContain('전체 검색 건수는 원본에서 확인하지 못했습니다');
    const server = createLocalMcpServer();
    const client = new Client({ name: 'search-total-test', version: '1' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    try {
      await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
      const result = await client.callTool({ name: 'search_products', arguments: { service: 'daiso', query: '수납' } });
      expect(result.isError).not.toBe(true);
      expect(result.structuredContent).toMatchObject({ totalCount: null, count: 1, totalCountNote: '전체 검색 건수는 원본에서 확인하지 못했습니다.' });
    } finally {
      await client.close();
      await server.close();
    }
  });
});
