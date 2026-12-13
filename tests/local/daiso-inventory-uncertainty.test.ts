import { afterEach, describe, expect, it, vi } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createLocalMcpServer } from '../../src/local/mcp.js';
import { runCli } from '../../src/cli.js';
import { DAISOMALL_API } from '../../src/services/daiso/api.js';

afterEach(() => vi.unstubAllGlobals());

describe('local Daiso inventory store-search uncertainty', () => {
  it.each([null, { success: true, data: null }, { success: true }, { success: true, data: {} }, { success: false, data: [] }])('does not present unconfirmed store search as zero stores in CLI and MCP', async (body) => {
    let storeSearches = 0;
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async (input: string) => {
      const target = String(input);
      if (target === DAISOMALL_API.STORE_SEARCH_V2) { storeSearches++; return Response.json(body); }
      if (target === DAISOMALL_API.ONLINE_STOCK) return Response.json({ success: true, data: { stck: 0 } });
      return new Response('not available', { status: 404 });
    }));
    const output: string[] = []; const errors: string[] = [];
    const server = createLocalMcpServer(); const client = new Client({ name: 'inventory-test', version: '1' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    try {
      expect(await runCli(['inventory', '12345', '--keyword', '강남', '--json'], { writeOut: (line) => output.push(line), writeErr: (line) => errors.push(line) })).toBe(1);
      expect(output).toEqual([]);
      expect(errors.join(' ')).toContain('INVENTORY_CHECK_FAILED');
      await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
      const result = await client.callTool({ name: 'check_inventory', arguments: { service: 'daiso', operation: 'by_id', productId: '12345', storeQuery: '강남' } });
      expect(result.isError).toBe(true);
      expect(result.structuredContent).toBeUndefined();
      expect(storeSearches).toBe(2);
    } finally { await client.close(); await server.close(); }
  });

  it('accepts a confirmed empty store list as zero results', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async (input: string) => {
      const target = String(input);
      if (target === DAISOMALL_API.STORE_SEARCH_V2) return Response.json({ data: [] });
      if (target === DAISOMALL_API.ONLINE_STOCK) return Response.json({ success: true, data: { stck: 0 } });
      return new Response('not available', { status: 404 });
    }));
    const output: string[] = [];
    expect(await runCli(['inventory', '12345', '--json'], { writeOut: (line) => output.push(line), writeErr: vi.fn() })).toBe(0);
    expect(JSON.parse(output.join('\n')).data.storeInventory.totalStores).toBe(0);
  });
});
