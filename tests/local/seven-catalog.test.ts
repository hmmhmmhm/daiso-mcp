import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createLocalMcpServer } from '../../src/local/mcp.js';
import { createLocalCliFetch } from '../../src/cli/localFetch.js';
import { runCli } from '../../src/cli.js';
import { fetchSevenElevenCatalogSnapshot } from '../../src/services/seveneleven/client.js';
import { clearSevenElevenReadCache } from '../../src/services/seveneleven/readCache.js';
import { catalogResponse } from '../../src/services/seveneleven/catalogSnapshot.js';

const success = (data: unknown) => Response.json({ success: true, code: 200, data });
const error = (status: number) => new Response('private', { status });
const pagesOnly = { includeIssues: false, includeExhibition: false };
const item = { itemOnm: '물', itemCd: '101' };
const fetchMock = vi.fn();

beforeEach(() => {
  clearSevenElevenReadCache();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
  clearSevenElevenReadCache();
});

async function cli(...args: string[]) {
  const lines: string[] = [];
  const write = (s: string) => lines.push(s);
  const status = await runCli(['seveneleven-catalog', ...args], {
    fetchImpl: createLocalCliFetch(() => ({})),
    writeOut: write,
    writeErr: write,
  });
  return { status, text: lines.join('\n') };
}

async function mcp() {
  const server = createLocalMcpServer();
  const client = new Client({ name: 'catalog-check', version: '1' });
  const [a, b] = InMemoryTransport.createLinkedPair();
  try {
    await Promise.all([client.connect(a), server.connect(b)]);
    return await client.callTool({
      name: 'get_catalog',
      arguments: { service: 'seveneleven', operation: 'snapshot', limit: 1 },
    });
  } finally {
    await client.close();
    await server.close();
  }
}

it('CLI와 MCP는 거절된 이슈 상품을 빈 목록과 구분하고 정상 부분을 유지한다', async () => {
  fetchMock.mockImplementation(async (url: string) => {
    if (url.endsWith('/issues')) return error(403);
    if (url.endsWith('/pages')) return success({ list: [item, item] });
    return success([]);
  });
  const command = await cli('--limit', '1', '--json');
  expect(command.status).toBe(0);
  const result = JSON.parse(command.text).data;
  expect(result).toMatchObject({
    partial: true,
    pages: { totalCount: 2, items: [{ itemCode: '101' }] },
    issues: {
      available: false,
      totalCount: null,
      items: [],
      error: { code: 'SEVENELEVEN_CATALOG_DENIED', upstreamStatus: 403 },
    },
    exhibitions: { totalCount: 0, items: [] },
  });
  const text = (await cli()).text;
  expect(text).toContain('이슈 상품 조회 불가');
  expect(text).not.toContain('이슈 상품: 0건');
  expect(text).toContain('기획전: 0건');
  const tool = await mcp();
  expect(tool.isError).not.toBe(true);
  expect(tool.structuredContent).toMatchObject(result);
  expect(JSON.stringify([tool, command, text])).not.toContain('private');
});

it('전체 거절은 CLI와 MCP 모두 오류로 반환하고 한도에 우선순위를 둔다', async () => {
  fetchMock.mockImplementation(async (url: string) => error(url.endsWith('/issues') ? 429 : 403));
  const command = await cli('--json');
  expect(command.status).toBe(1);
  expect(command.text).toContain('SEVENELEVEN_RATE_LIMITED');
  const tool = await mcp();
  expect(tool.isError).toBe(true);
  expect(JSON.stringify(tool)).toContain('SEVENELEVEN_RATE_LIMITED');
  expect(JSON.stringify([tool, command])).not.toContain('private');
});

it('선택하지 않은 섹션을 전송하거나 실패·품목 없음으로 표시하지 않는다', async () => {
  fetchMock.mockImplementation(async () => success({ content: [] }));
  const snapshot = await fetchSevenElevenCatalogSnapshot(pagesOnly);
  const result = catalogResponse(snapshot, { ...pagesOnly, limit: 2 });
  expect(result).not.toHaveProperty('partial');
  expect(result.pages).toEqual({ items: [], totalCount: 0 });
  expect(result.issues).toMatchObject({ requested: false });
  expect(result.exhibitions).toMatchObject({ requested: false });
  const command = await cli('--includeIssues', 'false', '--includeExhibition', 'false');
  expect(command.status).toBe(0);
  expect(command.text).toContain('카탈로그 상품: 0건');
  expect(command.text).not.toMatch(/이슈 상품:|기획전:/);
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

it('HTTP의 인증·일반 오류와 원본 예외를 분리하고 메시지에 원본을 포함하지 않는다', async () => {
  fetchMock
    .mockResolvedValueOnce(error(401))
    .mockResolvedValueOnce(error(400))
    .mockResolvedValueOnce(new Response('private'));
  await expect(fetchSevenElevenCatalogSnapshot(pagesOnly)).rejects.toMatchObject({
    code: 'SEVENELEVEN_CATALOG_DENIED',
    upstreamStatus: 401,
  });
  await expect(fetchSevenElevenCatalogSnapshot(pagesOnly)).rejects.toMatchObject({
    code: 'SEVENELEVEN_CATALOG_FETCH_FAILED',
    upstreamStatus: 400,
    retryable: false,
  });
  await expect(fetchSevenElevenCatalogSnapshot(pagesOnly)).rejects.toMatchObject({
    code: 'SEVENELEVEN_CATALOG_FETCH_FAILED',
    message: '세븐일레븐 카탈로그를 불러오지 못했습니다.',
  });
});

it('애플리케이션 오류나 목록으로 해석할 수 없는 응답을 정상 0건으로 바꾸거나 재사용하지 않는다', async () => {
  fetchMock
    .mockResolvedValueOnce(Response.json({ success: false, data: [] }))
    .mockResolvedValueOnce(success({ unknown: true }))
    .mockResolvedValueOnce(success([{}]))
    .mockResolvedValueOnce(success({ list: [item] }));
  for (let i = 0; i < 3; i++) {
    await expect(
      fetchSevenElevenCatalogSnapshot({ ...pagesOnly, timeout: 4000 }),
    ).rejects.toMatchObject({ code: 'SEVENELEVEN_INVALID_RESPONSE' });
  }
  await expect(
    fetchSevenElevenCatalogSnapshot({ ...pagesOnly, timeout: 4000 }),
  ).resolves.toMatchObject({ pages: [{ itemCode: '101' }] });
  expect(fetchMock).toHaveBeenCalledTimes(4);
});

it('형식이 깨진 섹션만 캐시에서 제거하고 정상 응답은 재사용한다', async () => {
  let calls = 0;
  fetchMock.mockImplementation(async (url: string) => {
    if (url.endsWith('/issues')) return ++calls === 1 ? success([null]) : success([item]);
    return success([]);
  });
  const result = await fetchSevenElevenCatalogSnapshot();
  expect(result.errors?.issues?.code).toBe('SEVENELEVEN_INVALID_RESPONSE');
  const next = await fetchSevenElevenCatalogSnapshot();
  expect(next.errors).toBeUndefined();
  expect(next.issues[0].itemName).toBe('물');
  expect(fetchMock).toHaveBeenCalledTimes(4);
});

it('중계 설정 오류와 캐시를 건너뛴 조회의 오류를 보존한다', async () => {
  await expect(
    fetchSevenElevenCatalogSnapshot({ convenienceRelayToken: 'invalid' }),
  ).rejects.toMatchObject({ code: 'CONVENIENCE_RELAY_CONFIG_ERROR' });
  expect(fetchMock).not.toHaveBeenCalled();
  fetchMock.mockResolvedValueOnce(success([item])).mockResolvedValueOnce(success({}));
  await fetchSevenElevenCatalogSnapshot(pagesOnly);
  await expect(
    fetchSevenElevenCatalogSnapshot({ ...pagesOnly, bypassCache: true }),
  ).rejects.toMatchObject({ code: 'SEVENELEVEN_INVALID_RESPONSE' });
  await expect(fetchSevenElevenCatalogSnapshot(pagesOnly)).resolves.toMatchObject({
    pages: [{ itemCode: '101' }],
  });
  expect(fetchMock).toHaveBeenCalledTimes(2);
});
