import { afterEach, describe, expect, it, vi } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { searchKakaoPlaces } from '../../src/utils/geocode.js';
import { HttpError } from '../../src/utils/http.js';
import { createLocalMcpServer } from '../../src/local/mcp.js';
import { runCli } from '../../src/cli.js';

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe('Kakao geocode credential errors', () => {
  it.each(['response', 'network'] as const)('does not expose the key in %s failures', async (failure) => {
    const key = `dummy-kakao-${failure}+secret`;
    const fetchImpl = vi.fn<typeof fetch>().mockImplementation(async () => {
      if (failure === 'network') throw new Error(`network ${encodeURIComponent(key)}`);
      return Response.json({ message: `provider ${key}` }, { status: 403 });
    });
    let message = '';
    try {
      await searchKakaoPlaces('CGV', { kakaoRestApiKey: key, fetchImpl });
      throw new Error('expected a failure');
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message).not.toContain(key);
    expect(message).not.toContain(encodeURIComponent(key));
    expect(message).toContain('[REDACTED]');
  });

  it('preserves the HTTP status and timeout class while redacting their messages', async () => {
    const key = 'dummy-kakao-class-secret';
    const responseFetch = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ message: key }, { status: 403 }));
    await expect(searchKakaoPlaces('CGV', { kakaoRestApiKey: key, fetchImpl: responseFetch })).rejects.toMatchObject({
      name: 'HttpError', status: 403, bodyText: '{"message":"[REDACTED]"}',
    } satisfies Partial<HttpError>);
    const timeoutFetch = vi.fn<typeof fetch>().mockRejectedValue(new DOMException(key, 'TimeoutError'));
    await expect(searchKakaoPlaces('CGV', { kakaoRestApiKey: key, fetchImpl: timeoutFetch })).rejects.toMatchObject({
      name: 'TimeoutError', message: '[REDACTED]',
    });
    const stringFetch = vi.fn<typeof fetch>().mockRejectedValue(key);
    await expect(searchKakaoPlaces('CGV', { kakaoRestApiKey: key, fetchImpl: stringFetch })).rejects.toThrow('[REDACTED]');
  });

  it('does not expose a reflected Kakao key through CGV CLI or MCP', async () => {
    const key = 'dummy-kakao-cli-secret';
    vi.stubEnv('KAKAO_REST_API_KEY', key);
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockImplementation(async (input) => {
      const host = new URL(String(input)).hostname;
      if (host === 'api.cgv.co.kr') return Response.json({ data: [{ siteList: [{ siteNo: '1234', siteNm: 'CGV 강남' }] }] });
      if (host === 'dapi.kakao.com') return Response.json({ message: `rejected ${key}` }, { status: 403 });
      throw new Error('unexpected host');
    }));
    const errors: string[] = [];
    const server = createLocalMcpServer();
    const client = new Client({ name: 'kakao-error-test', version: '1' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    try {
      expect(await runCli(['cgv-theaters', '--lat', '37.5', '--lng', '127', '--json'], { writeOut: vi.fn(), writeErr: (text) => errors.push(text) })).toBe(1);
      await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
      const result = await client.callTool({ name: 'find_places', arguments: { service: 'cgv', latitude: 37.5, longitude: 127 } });
      expect(result.isError).toBe(true);
      for (const output of [errors.join(' '), JSON.stringify(result)]) {
        expect(output).not.toContain(key);
        expect(output).toContain('[REDACTED]');
        expect(output).toContain('403');
      }
    } finally {
      await client.close();
      await server.close();
    }
  });
});
