import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createLocalMcpServer, runLocalMcp } from '../../src/local/mcp.js';
import { runCli } from '../../src/cli.js';

afterEach(() => vi.unstubAllGlobals());

describe('local MCP server', () => {
  it('connects the server to the stdio transport', async () => {
    const connect = vi.spyOn(McpServer.prototype, 'connect').mockResolvedValue(undefined);
    try {
      await runLocalMcp();
      expect(connect).toHaveBeenCalledWith(expect.any(StdioServerTransport));
    } finally {
      connect.mockRestore();
    }
  });
  it('routes the existing compact search contract to the Daiso origin', async () => {
    const fetch = vi.fn().mockResolvedValue(Response.json({ resultSet: { result: [{ totalSize: 1, resultDocuments: [{ PD_NO: '1', PDNM: '상자', PD_PRC: '1000' }] }] } }));
    vi.stubGlobal('fetch', fetch);
    const server = createLocalMcpServer();
    const client = new Client({ name: 'local-test', version: '1.0.0' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    try {
      await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
      const { version } = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
      expect(client.getServerVersion()).toMatchObject({ name: 'daiso-local', version });
      const output = vi.fn();
      expect(await runCli(['--version'], { writeOut: output })).toBe(0);
      expect(output).toHaveBeenCalledWith(expect.stringContaining(version));
      const result = await client.callTool({ name: 'search_products', arguments: { service: 'daiso', query: '상자', pageSize: 1 } });
      expect(result.isError).not.toBe(true);
      expect(JSON.stringify(result)).toContain('상자');
      expect(new URL(String(fetch.mock.calls[0][0])).hostname).toBe('prdm.daisomall.co.kr');
    } finally {
      await client.close();
      await server.close();
    }
  });
  it('coalesces identical in-flight MCP queries without caching later queries', async () => {
    let finish!: (response: Response) => void;
    const payload = { resultSet: { result: [{ totalSize: 0, resultDocuments: [] }] } };
    const fetch = vi.fn().mockImplementationOnce(() => new Promise<Response>((resolve) => { finish = resolve; })).mockImplementation(async () => Response.json(payload));
    vi.stubGlobal('fetch', fetch);
    const server = createLocalMcpServer();
    const client = new Client({ name: 'local-test', version: '1.0.0' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    try {
      await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
      const call = () => client.callTool({ name: 'search_products', arguments: { service: 'daiso', query: '상자' } });
      const first = call();
      const second = client.callTool({ name: 'search_products', arguments: { query: '상자', service: 'daiso' } });
      await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
      finish(Response.json(payload));
      expect((await first).isError).not.toBe(true);
      expect((await second).isError).not.toBe(true);
      await call();
      expect(fetch).toHaveBeenCalledTimes(2);
    } finally {
      await client.close();
      await server.close();
    }
  });
  it.each([403, 503])('reports Daiso origin HTTP %i as an error in both CLI and MCP', async (status) => {
    const fetch = vi.fn().mockImplementation(async () => new Response('origin error', { status }));
    vi.stubGlobal('fetch', fetch);
    const writeOut = vi.fn();
    const writeErr = vi.fn();
    const server = createLocalMcpServer();
    const client = new Client({ name: 'local-test', version: '1.0.0' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    try {
      const exitCode = await runCli(['products', '상자', '--json'], { writeOut, writeErr });
      expect(exitCode).toBe(1);
      expect(writeOut).not.toHaveBeenCalled();
      expect(writeErr.mock.calls.flat().join(' ')).toContain('SEARCH_FAILED');
      await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
      const result = await client.callTool({ name: 'search_products', arguments: { service: 'daiso', query: '상자' } });
      expect(result.isError).toBe(true);
      expect(result.structuredContent).toBeUndefined();
      expect(fetch.mock.calls.every(([url]) => new URL(String(url)).hostname === 'prdm.daisomall.co.kr')).toBe(true);
    } finally {
      await client.close();
      await server.close();
    }
  });
  it('does not report a denied Seven Eleven search as empty inventory', async () => {
    const fetch = vi.fn().mockImplementation(async () => new Response('denied', { status: 403 }));
    vi.stubGlobal('fetch', fetch);
    const writeOut = vi.fn();
    const writeErr = vi.fn();
    const server = createLocalMcpServer();
    const client = new Client({ name: 'local-test', version: '1.0.0' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    try {
      const code = await runCli(['seveneleven-inventory', '핫식스', '--storeKeyword', '강남', '--json'], { writeOut, writeErr });
      expect(code).toBe(1);
      expect(writeOut).not.toHaveBeenCalled();
      expect(writeErr.mock.calls.flat().join(' ')).toContain('SEVENELEVEN_INVENTORY_CHECK_FAILED');
      await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
      const result = await client.callTool({ name: 'check_inventory', arguments: { service: 'seveneleven', keyword: '핫식스', storeKeyword: '강남' } });
      expect(result.isError).toBe(true);
      expect(result.structuredContent).toBeUndefined();
      expect(fetch.mock.calls.every(([url]) => new URL(String(url)).hostname === 'new.7-elevenapp.co.kr')).toBe(true);
    } finally {
      await client.close();
      await server.close();
    }
  });
  it('reports CU network failure instead of an empty stock result in CLI and MCP', async () => {
    const fetch = vi.fn().mockRejectedValue(new TypeError('fetch failed'));
    vi.stubGlobal('fetch', fetch);
    const writeOut = vi.fn();
    const writeErr = vi.fn();
    const server = createLocalMcpServer();
    const client = new Client({ name: 'local-test', version: '1.0.0' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    try {
      const code = await runCli(['cu-inventory', '과자', '--storeKeyword', '강남', '--storeLimit', '1', '--json'], { writeOut, writeErr });
      expect(code).toBe(1);
      expect(writeOut).not.toHaveBeenCalled();
      expect(writeErr.mock.calls.flat().join(' ')).toContain('CU_INVENTORY_CHECK_FAILED');
      await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
      const result = await client.callTool({ name: 'check_inventory', arguments: { service: 'cu', keyword: '과자', storeKeyword: '강남', storeLimit: 1 } });
      expect(result.isError).toBe(true);
      expect(result.structuredContent).toBeUndefined();
      expect(fetch.mock.calls.every(([url]) => new URL(String(url)).hostname === 'www.pocketcu.co.kr')).toBe(true);
    } finally {
      await client.close();
      await server.close();
    }
  });
  it('explains the local GS25 session limitation on authentication failure', async () => {
    vi.stubEnv('GS25_API_KEY', '');
    const fetch = vi.fn().mockResolvedValue(new Response('authentication required', { status: 401 }));
    vi.stubGlobal('fetch', fetch);
    const server = createLocalMcpServer();
    const client = new Client({ name: 'local-test', version: '1.0.0' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    try {
      await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
      const result = await client.callTool({ name: 'check_inventory', arguments: { service: 'gs25', keyword: '콜라', itemCode: '123', latitude: 37.5, longitude: 127 } });
      expect(result.isError).toBe(true);
      expect(JSON.stringify(result.content)).toContain('로컬 CLI/MCP는 운영 중계의 GS25_AUTH_SESSION_FILE을 자동으로 사용하지 않습니다');
      expect(JSON.stringify(result.content)).toContain('GS25_LOCAL_AUTH_REQUIRED');
      expect(fetch).not.toHaveBeenCalled();
    } finally {
      await client.close();
      await server.close();
      vi.unstubAllEnvs();
    }
  });
  it('uses an explicitly supplied local GS25 session for both CLI and MCP stock requests', async () => {
    const validToken = `e30.${Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url')}.sig`;
    vi.stubEnv('GS25_LOCAL_ACCESS_TOKEN', validToken);
    vi.stubEnv('GS25_LOCAL_DEVICE_ID', 'local-device');
    vi.stubEnv('GS25_API_KEY', 'other-key');
    const fetch = vi.fn().mockImplementation(async () => Response.json({ stores: [] }));
    vi.stubGlobal('fetch', fetch);
    const writeOut = vi.fn();
    const writeErr = vi.fn();
    const server = createLocalMcpServer();
    const client = new Client({ name: 'local-test', version: '1.0.0' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    try {
      const code = await runCli(['get', '/api/gs25/inventory', '--itemCode', '123', '--lat', '37.5', '--lng', '127', '--json'], { writeOut, writeErr });
      expect(code).toBe(0);
      await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
      const result = await client.callTool({ name: 'check_inventory', arguments: { service: 'gs25', keyword: '콜라', itemCode: '123', latitude: 37.5, longitude: 127 } });
      expect(result.isError).not.toBe(true);
      expect(fetch).toHaveBeenCalledTimes(2);
      for (const [input, init] of fetch.mock.calls) {
        expect(new URL(String(input)).hostname).toBe('b2c-bff.woodongs.com');
        expect(init.redirect).toBe('manual');
        const headers = new Headers(init.headers);
        expect(headers.get('authorization')).toBe(`Bearer ${validToken}`);
        expect(headers.get('appinfo_device_id')).toBe('local-device');
        expect(headers.has('api-key')).toBe(false);
      }
      expect(JSON.stringify(result)).not.toContain(validToken);
      expect(JSON.stringify(writeOut.mock.calls)).not.toContain(validToken);
    } finally {
      await client.close();
      await server.close();
      vi.unstubAllEnvs();
    }
  });
  it('ignores inherited Olive Young relay credentials for local CLI and MCP calls', async () => {
    vi.stubEnv('OY_RELAY_URL', 'https://relay.example.test');
    vi.stubEnv('OY_RELAY_TOKEN', 'relay-secret-test');
    const fetch = vi.fn().mockResolvedValue(Response.json({ status: 'SUCCESS', data: { totalCount: 0, nextPage: false, serachList: [] } }));
    vi.stubGlobal('fetch', fetch);
    const writeOut = vi.fn();
    const writeErr = vi.fn();
    const server = createLocalMcpServer();
    const client = new Client({ name: 'local-test', version: '1.0.0' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    try {
      const code = await runCli(['get', '/api/oliveyoung/products', '--keyword', '마스크', '--json'], { writeOut, writeErr });
      expect(code).toBe(0);
      await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
      const result = await client.callTool({ name: 'search_products', arguments: { service: 'oliveyoung', keyword: '마스크' } });
      expect(result.isError).not.toBe(true);
      expect(fetch).toHaveBeenCalledTimes(2);
      for (const [input, init] of fetch.mock.calls) {
        expect(new URL(String(input)).hostname).toBe('www.oliveyoung.co.kr');
        expect(new Headers(init?.headers).has('authorization')).toBe(false);
      }
      expect(JSON.stringify(result)).not.toContain('relay-secret-test');
    } finally {
      await client.close();
      await server.close();
      vi.unstubAllEnvs();
    }
  });
  it('advertises the local Daiso tools without contacting the public MCP server', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const server = createLocalMcpServer();
    const client = new Client({ name: 'local-test', version: '1.0.0' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    try {
      await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
      const result = await client.listTools();
      expect(result.tools.map((tool) => tool.name).sort()).toEqual([
        'check_inventory',
        'compare_products',
        'find_places',
        'find_stores',
        'get_catalog',
        'get_fuel_info',
        'get_product_details',
        'get_showtimes',
        'search_products',
      ]);
      const search = result.tools.find((tool) => tool.name === 'search_products');
      expect(search?.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false, openWorldHint: true });
      expect(search?.description).toContain('daiso/daiso_jp/seveneleven은 query');
      expect(search?.description).toContain('로컬');
      const inventory = result.tools.find((tool) => tool.name === 'check_inventory');
      expect(inventory?.description).toContain('실패나 미확인 수량은 품절이 아닙니다');
      expect(inventory?.description).toContain('operation=by_name');
      expect(JSON.stringify(search?.inputSchema)).toContain('daiso_jp');
      expect(JSON.stringify(search?.inputSchema)).toContain('emart24');
      expect(JSON.stringify(search?.inputSchema)).toContain('oliveyoung');
      expect(JSON.stringify(search?.inputSchema)).toContain('seveneleven');
      expect(JSON.stringify(search?.inputSchema)).toContain('gs25');
      const showtimes = result.tools.find((tool) => tool.name === 'get_showtimes');
      expect(JSON.stringify(showtimes?.inputSchema)).toContain('lottecinema');
      expect(JSON.stringify(showtimes?.inputSchema)).toContain('cgv');
      expect(JSON.stringify(showtimes?.inputSchema)).toContain('dtryx');
      expect(fetch).not.toHaveBeenCalled();
    } finally {
      await client.close();
      await server.close();
    }
  });

  it('uses the user-provided Opinet key for local MCP requests without returning it', async () => {
    vi.stubEnv('OPINET_API_KEY', 'local-test-key');
    const fetch = vi.fn().mockResolvedValue(Response.json({ RESULT: { OIL: [] } }));
    vi.stubGlobal('fetch', fetch);
    const server = createLocalMcpServer();
    const client = new Client({ name: 'local-test', version: '1.0.0' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    try {
      await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
      const result = await client.callTool({ name: 'get_fuel_info', arguments: { operation: 'average' } });
      expect(result.isError).not.toBe(true);
      const target = new URL(String(fetch.mock.calls[0][0]));
      expect(target.hostname).toBe('www.opinet.co.kr');
      expect(target.searchParams.get('certkey')).toBe('local-test-key');
      expect(JSON.stringify(result)).not.toContain('local-test-key');
    } finally {
      await client.close();
      await server.close();
      vi.unstubAllEnvs();
    }
  });

  it('rejects invalid tool input before making a network request', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const server = createLocalMcpServer();
    const client = new Client({ name: 'local-test', version: '1.0.0' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    try {
      await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
      const result = await client.callTool({ name: 'search_products', arguments: {} });
      expect(result.isError).toBe(true);
      expect(fetch).not.toHaveBeenCalled();
    } finally {
      await client.close();
      await server.close();
    }
  });
});
