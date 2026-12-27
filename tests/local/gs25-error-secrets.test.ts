import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { localGs25SessionFromEnvironment } from '../../src/local/gs25SessionFetch.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createLocalMcpServer } from '../../src/local/mcp.js';
import { runCli } from '../../src/cli.js';
import { fetchGs25StoreStockResponse } from '../../src/services/gs25/storeStockTransport.js';
import { HttpError } from '../../src/utils/http.js';

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe('GS25 local errors', () => {
  it.each([
    ['미설정', undefined, undefined, 'GS25_LOCAL_AUTH_REQUIRED'],
    ['잘못된 키', undefined, undefined, 'GS25_LOCAL_AUTH_INVALID'],
    ['잘못된 값', 'private-value', undefined, 'GS25_LOCAL_AUTH_INVALID'],
    ['잘못된 파일', undefined, 'private-path', 'GS25_LOCAL_AUTH_INVALID'],
    ['중복 설정', 'private-value', 'private-path', 'GS25_LOCAL_AUTH_INVALID'],
  ] as const)('인증 %s일 때 CLI와 MCP가 상품명과 위치를 전송하지 않는다', async (scenario, token, file, code) => {
    vi.stubEnv('GS25_LOCAL_ACCESS_TOKEN', token);
    vi.stubEnv('GS25_LOCAL_DEVICE_ID', undefined);
    vi.stubEnv('GS25_LOCAL_SESSION_FILE', file);
    vi.stubEnv('GS25_API_KEY', scenario === '잘못된 키' ? 'private-key bad' : undefined);
    const upstream = vi.fn();
    vi.stubGlobal('fetch', upstream);
    const cliErrors: string[] = [];
    const server = createLocalMcpServer();
    const client = new Client({ name: 'gs25-auth-test', version: '1' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    try {
      const status = await runCli(['gs25-inventory', '콜라', '--storeKeyword', '강남', '--json'], {
        writeOut: vi.fn(), writeErr: (text) => cliErrors.push(text),
      });
      expect(status).toBe(1);
      expect(JSON.parse(cliErrors[0]).hints[0]).toMatch(/help gs25-inventory.*--inquiry/);
      await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
      const result = await client.callTool({
        name: 'check_inventory',
        arguments: { service: 'gs25', keyword: '콜라', storeKeyword: '강남' },
      });
      expect(result.isError).toBe(true);
      for (const output of [cliErrors.join(' '), JSON.stringify(result)]) {
        expect(output).toContain(code);
        expect(output).toContain('daiso setup gs25');
        expect(output).not.toMatch(/private-value|private-path|private-key/);
      }
      expect(upstream).not.toHaveBeenCalled();
    } finally {
      await client.close();
      await server.close();
    }
  });

  it('요청 직전에 확인한 세션 만료 오류를 일반 통신 오류로 바꾸지 않는다', async () => {
    const token = `e30.${Buffer.from(JSON.stringify({ exp: 1 })).toString('base64url')}.sig`;
    const gs25StockFetch = localGs25SessionFromEnvironment({
      GS25_LOCAL_ACCESS_TOKEN: token, GS25_LOCAL_DEVICE_ID: 'local-device',
    });
    const upstream = vi.fn();
    vi.stubGlobal('fetch', upstream);
    await expect(fetchGs25StoreStockResponse(
      'https://b2c-bff.woodongs.com/api/bff/v2/store/stock', { gs25StockFetch }, {},
    )).rejects.toMatchObject({ code: 'GS25_LOCAL_SESSION_EXPIRED', retryable: false });
    expect(upstream).not.toHaveBeenCalled();
  });

  it.skipIf(process.platform === 'win32')('MCP 재시작 없이 같은 파일의 세션 갱신과 만료를 확인한다', async () => {
    const folder = await mkdtemp(join(tmpdir(), 'gs25-renewal-'));
    const file = join(folder, 'private-session.json');
    vi.stubEnv('GS25_LOCAL_ACCESS_TOKEN', undefined);
    vi.stubEnv('GS25_LOCAL_DEVICE_ID', undefined);
    vi.stubEnv('GS25_LOCAL_SESSION_FILE', file);
    vi.stubEnv('GS25_API_KEY', undefined);
    const upstream = vi.fn(async () => Response.json({
      stores: [{ storeCode: 'one', storeName: '확인 매장', realStockQuantity: 3 }],
    }));
    vi.stubGlobal('fetch', upstream);
    const server = createLocalMcpServer();
    const client = new Client({ name: 'gs25-renewal-test', version: '1' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const update = async (exp: number) => {
      const accessToken = `e30.${Buffer.from(JSON.stringify({ exp })).toString('base64url')}.sig`;
      await writeFile(file, JSON.stringify({ accessToken, deviceId: 'local-device' }), { mode: 0o600 });
    };
    const readStock = () => client.callTool({
      name: 'check_inventory',
      arguments: { service: 'gs25', keyword: '콜라', itemCode: '123', latitude: 37.5, longitude: 127 },
    });
    try {
      await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
      await update(1);
      expect(JSON.stringify(await readStock())).toContain('GS25_LOCAL_SESSION_EXPIRED');
      expect(upstream).not.toHaveBeenCalled();
      await update(Math.floor(Date.now() / 1000) + 3600);
      const result = await readStock();
      expect(result.structuredContent).toMatchObject({ inventory: { totalStockQuantity: 3 } });
      expect(upstream).toHaveBeenCalledOnce();
      await update(1);
      expect(JSON.stringify(await readStock())).toContain('GS25_LOCAL_SESSION_EXPIRED');
      expect(upstream).toHaveBeenCalledOnce();
    } finally {
      await client.close();
      await server.close();
      await rm(folder, { recursive: true, force: true });
    }
  });

  it('classifies a locally expired session in both CLI and MCP without an upstream request', async () => {
    const token = `e30.${Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) - 1 })).toString('base64url')}.sig`;
    vi.stubEnv('GS25_LOCAL_ACCESS_TOKEN', token);
    vi.stubEnv('GS25_LOCAL_DEVICE_ID', 'dummy-device-id');
    vi.stubEnv('GS25_LOCAL_SESSION_FILE', undefined);
    vi.stubEnv('GS25_API_KEY', undefined);
    const upstream = vi.fn();
    vi.stubGlobal('fetch', upstream);
    const cliErrors: string[] = [];
    const server = createLocalMcpServer();
    const client = new Client({ name: 'gs25-expiry-test', version: '1' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    try {
      expect(await runCli(['get', '/api/gs25/inventory', '--itemCode', '123', '--lat', '37.5', '--lng', '127', '--json'], { writeOut: vi.fn(), writeErr: (text) => cliErrors.push(text) })).toBe(1);
      await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
      const result = await client.callTool({ name: 'check_inventory', arguments: { service: 'gs25', keyword: '콜라', itemCode: '123', latitude: 37.5, longitude: 127 } });
      expect(result.isError).toBe(true);
      for (const output of [cliErrors.join(' '), JSON.stringify(result)]) {
        expect(output).toContain('GS25_LOCAL_SESSION_EXPIRED');
        expect(output).toContain('자동 갱신하지 않습니다');
        expect(output).not.toContain(token);
      }
      expect(upstream).not.toHaveBeenCalled();
    } finally {
      await client.close();
      await server.close();
    }
  });
  it.each(['api-key', 'session'] as const)('does not disclose %s credentials reflected by a failed upstream response', async (mode) => {
    const token = `e30.${Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url')}.sig`;
    const secret = mode === 'api-key' ? 'dummy-gs-api-key' : token;
    const device = 'dummy-device-id';
    vi.stubEnv('GS25_API_KEY', mode === 'api-key' ? secret : '');
    if (mode === 'session') {
      vi.stubEnv('GS25_LOCAL_ACCESS_TOKEN', token);
      vi.stubEnv('GS25_LOCAL_DEVICE_ID', device);
    }
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => new Response(`request rejected ${secret} ${device}`, { status: 400 })));

    const cliErrors: string[] = [];
    const server = createLocalMcpServer();
    const client = new Client({ name: 'gs25-error-test', version: '1' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    try {
      const status = await runCli(['get', '/api/gs25/inventory', '--itemCode', '123', '--lat', '37.5', '--lng', '127', '--json'], { writeOut: vi.fn(), writeErr: (text) => cliErrors.push(text) });
      expect(status).toBe(1);
      await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
      const result = await client.callTool({ name: 'check_inventory', arguments: { service: 'gs25', keyword: '콜라', itemCode: '123', latitude: 37.5, longitude: 127 } });
      expect(result.isError).toBe(true);
      for (const output of [cliErrors.join(' '), JSON.stringify(result)]) {
        expect(output).not.toContain(secret);
        if (mode === 'session') expect(output).not.toContain(device);
        expect(output).toContain('400');
      }
    } finally {
      await client.close();
      await server.close();
    }
  });
  it.each(['AbortError', 'TimeoutError'] as const)('keeps %s classification without forwarding its message', async (name) => {
    const fetchImpl = vi.fn().mockRejectedValue(new DOMException('dummy-secret', name));
    await expect(fetchGs25StoreStockResponse('https://b2c-bff.woodongs.com/test', { gs25StockFetch: fetchImpl }, {})).rejects.toMatchObject({ name, message: expect.not.stringContaining('dummy-secret') });
  });

  it('preserves actionable local session configuration errors', async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new Error('로컬 GS25 세션 파일을 사용할 수 없습니다.'));
    await expect(fetchGs25StoreStockResponse('https://b2c-bff.woodongs.com/test', { gs25StockFetch: fetchImpl }, {})).rejects.toThrow('로컬 GS25 세션 파일을 사용할 수 없습니다.');
  });

  it('keeps quota metadata without exposing the upstream response body', async () => {
    const fetchImpl = vi.fn().mockImplementation(async () => new Response('dummy-secret', { status: 429, headers: { 'x-relay-quota-reason': 'minute', 'retry-after': '1' } }));
    try {
      await fetchGs25StoreStockResponse('https://b2c-bff.woodongs.com/test', { apiKey: 'dummy-secret', gs25StockFetch: fetchImpl }, {});
      throw new Error('expected error');
    } catch (error) {
      expect(fetchImpl).toHaveBeenCalledOnce();
      expect(error).toBeInstanceOf(HttpError);
      expect(error).toMatchObject({ status: 429, bodyText: '', quota: { quotaReason: 'minute', retryAfter: 1 } });
      expect(String(error)).not.toContain('dummy-secret');
    }
  });

  it.each(['api-key', 'session'] as const)('does not disclose %s credentials from transport or malformed JSON errors', async (mode) => {
    const token = `e30.${Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url')}.sig`;
    const secret = mode === 'api-key' ? 'dummy-gs-api-key' : token;
    vi.stubEnv('GS25_API_KEY', mode === 'api-key' ? secret : '');
    if (mode === 'session') { vi.stubEnv('GS25_LOCAL_ACCESS_TOKEN', token); vi.stubEnv('GS25_LOCAL_DEVICE_ID', 'dummy-device-id'); }
    const writeErr = vi.fn();
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => { throw new Error(`transport ${secret} dummy-device-id`); }));
    expect(await runCli(['get', '/api/gs25/inventory', '--itemCode', '123', '--lat', '37.5', '--lng', '127', '--json'], { writeOut: vi.fn(), writeErr })).toBe(1);
    expect(JSON.stringify(writeErr.mock.calls)).not.toContain(secret);
    if (mode === 'session') expect(JSON.stringify(writeErr.mock.calls)).not.toContain('dummy-device-id');
    writeErr.mockClear();
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => new Response(`not JSON ${secret}`, { status: 200 })));
    expect(await runCli(['get', '/api/gs25/inventory', '--itemCode', '123', '--lat', '37.5', '--lng', '127', '--json'], { writeOut: vi.fn(), writeErr })).toBe(1);
    expect(JSON.stringify(writeErr.mock.calls)).not.toContain(secret);
  });
});
