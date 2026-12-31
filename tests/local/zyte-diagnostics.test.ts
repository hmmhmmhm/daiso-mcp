import { afterEach, expect, it, vi } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { runCli } from '../../src/cli.js';
import { createLocalCliFetch } from '../../src/cli/localFetch.js';
import { createLocalMcpServer } from '../../src/local/mcp.js';
import { setLocalSearchKeyLoader } from '../../src/services/daiso/client.js';
import * as keys from '../../src/local/zyteKey.js';

const commands = {
  daiso: {
    cli: ['products', '수납'],
    code: 'SEARCH_FAILED',
    tool: { name: 'search_products', arguments: { service: 'daiso', query: '수납' } },
  },
  seven: {
    cli: ['seveneleven-stores', '강남', '--source', 'zyte'],
    code: 'SEVENELEVEN_STORE_SEARCH_FAILED',
    tool: {
      name: 'find_stores',
      arguments: { service: 'seveneleven', keyword: '강남', source: 'zyte' },
    },
  },
};

afterEach(() => {
  setLocalSearchKeyLoader();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

async function cliError(args: string[]) {
  const errors: string[] = [];
  const output = vi.fn();
  const status = await runCli([...args, '--json'], {
    fetchImpl: createLocalCliFetch(() => ({})),
    writeOut: output,
    writeErr: (text) => errors.push(text),
  });
  expect(status).toBe(1);
  expect(output).not.toHaveBeenCalled();
  expect(errors).toHaveLength(1);
  return JSON.parse(errors[0]);
}

it.each(['daiso', 'seven'] as const)(
  '%s 유료 요청이 실패하면 CLI와 MCP가 원인별로 재시도를 중단한다',
  async (service) => {
    vi.stubEnv('ZYTE_API_KEY', 'example-key');
    setLocalSearchKeyLoader(keys.loadZyteKey);
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const { cli, code, tool } = commands[service];
    const client = new Client({ name: 'diagnostics', version: '1' });
    const server = createLocalMcpServer();
    const [a, b] = InMemoryTransport.createLinkedPair();
    try {
      await Promise.all([client.connect(a), server.connect(b)]);
      for (const [source, status, category, hint] of [
        ['api', 401, 'ZYTE_ACCESS_DENIED', '권한'],
        ['api', 403, 'ZYTE_ACCESS_DENIED', '권한'],
        ['api', 402, 'ZYTE_LIMIT_REACHED', '한도'],
        ['api', 429, 'ZYTE_LIMIT_REACHED', '한도'],
        ['api', 520, 'ZYTE_REQUEST_FAILED', '비용'],
        [
          'target',
          403,
          service === 'seven' ? 'ZYTE_SEVEN_TARGET_FAILED' : 'ZYTE_DAISO_TARGET_FAILED',
          service === 'seven' ? '세븐일레븐' : '다이소몰',
        ],
      ] as const) {
        fetch
          .mockReset()
          .mockImplementation(async (_url, init) =>
            source === 'api'
              ? new Response('private-body', { status })
              : Response.json({ url: JSON.parse(init.body).url, statusCode: status }),
          );
        const local = await cliError(cli);
        expect(fetch).toHaveBeenCalledTimes(1);
        const result = await client.callTool(tool);
        expect(result.isError).toBe(true);
        const remote = JSON.parse((result.content as { text: string }[])[0].text);
        expect(fetch).toHaveBeenCalledTimes(2);
        expect(local).toMatchObject({
          success: false,
          error: { code },
          diagnostics: { status: 500 },
        });
        expect(remote.error.code).toBe(category);
        expect(remote.diagnostics.status).toBe(source === 'api' && status === 429 ? 429 : 502);
        expect(remote.error.message).toBe(local.error.message);
        for (const value of [local, remote]) {
          expect(value.diagnostics).toMatchObject({
            retryable: false,
            upstreamStatus: status,
            hint: expect.stringContaining(hint),
          });
          expect(JSON.stringify(value)).not.toMatch(/private-body|example-key|잠시 후 재시도/);
        }
      }
    } finally {
      await client.close();
      await server.close();
    }
  },
);

it('다이소 검색이 거절되면 본문을 읽지 않고 닫으며 취소 오류도 원래 진단을 바꾸지 않는다', async () => {
  vi.stubEnv('ZYTE_API_KEY', 'example-key');
  const cancel = vi.fn(async () => {
    throw new Error('private-body');
  });
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  for (const body of [new ReadableStream({ cancel }), null]) {
    fetch.mockResolvedValueOnce(new Response(body, { status: 403 }));
    const result = await cliError(commands.daiso.cli);
    expect(result.diagnostics).toMatchObject({ retryable: false, upstreamStatus: 403 });
    expect(JSON.stringify(result)).not.toMatch(/private-body|example-key/);
  }
  expect(cancel).toHaveBeenCalledOnce();
  expect(fetch).toHaveBeenCalledTimes(2);
});

it('키 없음, 키 형식 오류, 매장명 오류는 요청 전 중단하며 원본 상태를 만들지 않는다', async () => {
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  vi.spyOn(keys, 'loadZyteKey').mockReturnValueOnce(undefined);
  const missing = await cliError(commands.seven.cli);
  expect(missing.error.message).toContain('--source website');
  expect(missing.diagnostics.hint).toContain('daiso setup zyte');
  vi.stubEnv('ZYTE_API_KEY', 'bad:key');
  const invalid = await cliError(commands.seven.cli);
  expect(invalid.diagnostics.hint).toContain('daiso setup status');
  const input = await cliError(['seveneleven-stores', '1234567', '--source', 'zyte']);
  expect(input.diagnostics.hint).toContain('검색어');
  for (const value of [missing, invalid, input]) {
    expect(value.diagnostics.retryable).toBe(false);
    expect(value.diagnostics).not.toHaveProperty('upstreamStatus');
    expect(JSON.stringify(value)).not.toMatch(/bad:key|잠시 후 재시도/);
  }
  expect(fetch).not.toHaveBeenCalled();
});

it.each([
  [['product', '1049516'], 'FETCH_FAILED'],
  [['inventory', '--name', '수납', '--keyword', '강남'], 'INVENTORY_CHECK_FAILED'],
] as const)('다이소 상품 상세와 상품명 재고의 기존 CLI 코드 %s', async (args, code) => {
  vi.stubEnv('ZYTE_API_KEY', 'example-key');
  const fetch = vi.fn(async () => new Response('private-body', { status: 401 }));
  vi.stubGlobal('fetch', fetch);
  expect(await cliError([...args])).toMatchObject({
    error: { code },
    diagnostics: { retryable: false, upstreamStatus: 401 },
  });
  expect(fetch).toHaveBeenCalledOnce();
});
