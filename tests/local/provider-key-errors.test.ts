import { afterEach, describe, expect, it, vi } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createLocalMcpServer } from '../../src/local/mcp.js';
import { runCli } from '../../src/cli.js';
import { readTextSafely, redactSecrets } from '../../src/utils/redactSecrets.js';

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe('local provider credential errors', () => {
  it('redacts raw and URL encoded credentials in longest-first order', () => {
    expect(redactSecrets('a b+ a%20b%2B a+b%2B a', ['a', 'a b+', ''])).toBe('[REDACTED] [REDACTED] [REDACTED] [REDACTED]');
  });

  it('redacts response stream errors too', async () => {
    const response = { text: vi.fn().mockRejectedValue(new Error('bad dummy-secret')) } as unknown as Response;
    await expect(readTextSafely(response, ['dummy-secret'])).rejects.toThrow('bad [REDACTED]');
    const stringError = { text: vi.fn().mockRejectedValue('bad dummy-secret') } as unknown as Response;
    await expect(readTextSafely(stringError, ['dummy-secret'])).rejects.toThrow('bad [REDACTED]');
  });

  it.each(['response', 'network', 'network-string'] as const)('does not return Naver credentials in %s errors through CLI or MCP', async (failure) => {
    vi.stubEnv('NAVER_CLIENT_ID', 'dummy-client-id');
    vi.stubEnv('NAVER_CLIENT_SECRET', 'dummy-client-secret');
    const message = 'provider error dummy-client-id dummy-client-secret';
    const fetch = vi.fn().mockImplementation(async () => {
      if (failure === 'network') throw new Error(message);
      if (failure === 'network-string') throw message;
      return Response.json({ errorMessage: message }, { status: 429 });
    });
    vi.stubGlobal('fetch', fetch);
    const errors: string[] = [];
    const server = createLocalMcpServer();
    const client = new Client({ name: 'local-test', version: '1.0.0' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    try {
      const code = await runCli(['places', '강남', '--json'], { writeOut: vi.fn(), writeErr: (text) => errors.push(text) });
      expect(code).toBe(1);
      await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
      const result = await client.callTool({ name: 'find_places', arguments: { service: 'places', keyword: '강남' } });
      expect(result.isError).toBe(true);
      const output = `${errors.join(' ')} ${JSON.stringify(result)}`;
      expect(output).not.toContain('dummy-client-id');
      expect(output).not.toContain('dummy-client-secret');
      expect(output).not.toContain('provider error');
      expect(output).toContain(failure === 'response' ? 'HTTP 429' : '네트워크');
      expect(fetch).toHaveBeenCalledTimes(2);
      expect(fetch.mock.calls.every(([url]) => new URL(String(url)).hostname === 'openapi.naver.com')).toBe(true);
      for (const [, init] of fetch.mock.calls) {
        const headers = new Headers(init?.headers);
        expect(headers.get('X-Naver-Client-Id')).toBe('dummy-client-id');
        expect(headers.get('X-Naver-Client-Secret')).toBe('dummy-client-secret');
      }
    } finally {
      await client.close();
      await server.close();
    }
  });

  it.each(['response', 'network', 'network-string'] as const)('does not return Opinet credentials in %s errors through CLI or MCP', async (failure) => {
    vi.stubEnv('OPINET_API_KEY', 'dummy-key+secret');
    const message = 'provider error dummy-key%2Bsecret';
    const fetch = vi.fn().mockImplementation(async () => {
      if (failure === 'network') throw new Error(message);
      if (failure === 'network-string') throw message;
      return new Response(message, { status: 403 });
    });
    vi.stubGlobal('fetch', fetch);
    const errors: string[] = [];
    const server = createLocalMcpServer();
    const client = new Client({ name: 'local-test', version: '1.0.0' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    try {
      const code = await runCli(['get', '/api/opinet/average', '--json'], { writeOut: vi.fn(), writeErr: (text) => errors.push(text) });
      expect(code).toBe(1);
      await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
      const result = await client.callTool({ name: 'get_fuel_info', arguments: { operation: 'average' } });
      expect(result.isError).toBe(true);
      const output = `${errors.join(' ')} ${JSON.stringify(result)}`;
      expect(output).not.toContain('dummy-key');
      expect(output).not.toContain('provider error');
      expect(output).toContain(failure === 'response' ? 'HTTP 403' : '네트워크');
      expect(fetch).toHaveBeenCalledTimes(2);
      expect(fetch.mock.calls.every(([url]) => new URL(String(url)).hostname === 'www.opinet.co.kr')).toBe(true);
      expect(fetch.mock.calls.every(([url]) => new URL(String(url)).searchParams.get('certkey') === 'dummy-key+secret')).toBe(true);
    } finally {
      await client.close();
      await server.close();
    }
  });
});
