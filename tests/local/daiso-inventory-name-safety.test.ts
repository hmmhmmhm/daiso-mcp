import { afterEach, expect, it, vi } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createLocalMcpServer } from '../../src/local/mcp.js';

afterEach(() => vi.unstubAllGlobals());

it.each([false, true])('keeps unqueried stock and unresolved locations distinct (product=%s)', async (hasProduct) => {
  const fetchImpl = vi.fn().mockImplementation(async (_url: string) => {
    if (fetchImpl.mock.calls.length === 1) return Response.json({ resultSet: { result: [{
      totalSize: hasProduct ? 1 : 0,
      resultDocuments: hasProduct ? [{ PD_NO: '123', PDNM: '수납박스', PD_PRC: '1000' }] : [],
    }] } });
    return new Response('<html></html>');
  });
  vi.stubGlobal('fetch', fetchImpl);
  const server = createLocalMcpServer();
  const client = new Client({ name: 'name-safety-test', version: '1' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  try {
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
    const result = await client.callTool({ name: 'check_inventory', arguments: { service: 'daiso', operation: 'by_name', query: '수납박스', storeQuery: '없는매장' } });
    if (hasProduct) {
      expect(result.isError).toBe(true);
      expect(JSON.stringify(result.content)).toContain('DAISO_LOCATION_UNRESOLVED');
      expect(fetchImpl).toHaveBeenCalledTimes(2);
    } else {
      expect(result.isError).not.toBe(true);
      expect(result.structuredContent).toMatchObject({ selectedProduct: null, onlineStock: null, storeInventory: null });
      expect(fetchImpl).toHaveBeenCalledTimes(1);
    }
  } finally {
    await client.close();
    await server.close();
  }
});
