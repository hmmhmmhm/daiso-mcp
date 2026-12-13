import { afterEach, describe, expect, it, vi } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createLocalMcpServer } from '../../src/local/mcp.js';
import { runCli } from '../../src/cli.js';
import { DAISOMALL_API } from '../../src/services/daiso/api.js';

afterEach(() => vi.unstubAllGlobals());

describe('local Daiso display location uncertainty', () => {
  it.each([
    null,
    { success: false, message: 'unavailable' },
    { success: true, data: null },
    { success: true },
  ])('returns an error through CLI and MCP for an unconfirmed response', async (body) => {
    const fetchImpl = vi.fn().mockImplementation(async (input: string) => {
      if (String(input) === DAISOMALL_API.AUTH_REQUEST) return new Response('dummy-token', { headers: { 'X-DM-UID': 'dummy-id' } });
      expect(String(input)).toBe(DAISOMALL_API.DISPLAY_LOCATION);
      return Response.json(body);
    });
    vi.stubGlobal('fetch', fetchImpl);
    const cliOutput: string[] = [];
    const cliErrors: string[] = [];
    const server = createLocalMcpServer();
    const client = new Client({ name: 'local-display-test', version: '1' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    try {
      const status = await runCli(['display-location', '12345', '04515'], { writeOut: (line) => cliOutput.push(line), writeErr: (line) => cliErrors.push(line) });
      expect(status).toBe(1);
      expect(cliOutput.join(' ')).not.toContain('진열 위치: 없음');
      expect(cliErrors.join(' ')).toContain('DAISO_DISPLAY_LOCATION_UNCONFIRMED');
      await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
      const result = await client.callTool({ name: 'get_product_details', arguments: { service: 'daiso', operation: 'display_location', productId: '12345', storeCode: '04515' } });
      expect(result.isError).toBe(true);
      expect(JSON.stringify(result)).toContain('DAISO_DISPLAY_LOCATION_UNCONFIRMED');
      expect(result.structuredContent).toBeUndefined();
    } finally {
      await client.close();
      await server.close();
    }
  });

  it('does not render a malformed successful envelope as location absent', async () => {
    const lines: string[] = [];
    const fetchImpl = vi.fn().mockResolvedValue(Response.json({ success: true, data: {} }));
    expect(await runCli(['display-location', '12345', '04515'], { fetchImpl, writeOut: (line) => lines.push(line) })).toBe(0);
    expect(lines.join(' ')).toContain('진열 위치: 확인 불가');
  });

  it('still reports an explicitly successful empty location list as empty', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async (input: string) => String(input) === DAISOMALL_API.AUTH_REQUEST
      ? new Response('dummy-token', { headers: { 'X-DM-UID': 'dummy-id' } })
      : Response.json({ success: true, data: [] })));
    const output: string[] = [];
    expect(await runCli(['display-location', '12345', '04515'], { writeOut: (line) => output.push(line), writeErr: vi.fn() })).toBe(0);
    expect(output.join(' ')).toContain('진열 위치: 없음');
  });
});
