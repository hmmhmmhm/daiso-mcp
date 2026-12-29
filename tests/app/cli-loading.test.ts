/** 가벼운 명령의 시작 비용과 첫 요청 동시 처리에 대한 회귀 검사입니다. */
import { expect, it, vi } from 'vitest';
import { runCli } from '../../src/cli.js';
import { DEFAULT_BASE_URL } from '../../src/cli/constants.js';
import { createLocalCliFetch } from '../../src/cli/localFetch.js';

const trace = vi.hoisted(() => ({
  loaded: vi.fn(),
  create: vi.fn(() => async (request: Request) => Response.json({ url: request.url })),
  mcp: vi.fn(async () => {}),
  interactive: vi.fn(async () => 0),
}));
vi.mock('../../src/cli/localRouter.js', () => {
  trace.loaded('router');
  return { createLocalRouter: trace.create };
});
vi.mock('../../src/local/mcp.js', () => {
  trace.loaded('mcp');
  return { runLocalMcp: trace.mcp };
});
vi.mock('../../src/cliInteractive.js', () => {
  trace.loaded('interactive');
  return { runInteractiveCli: trace.interactive };
});

it('도움말과 상태 확인은 서비스, 메뉴, MCP 모듈과 원본 요청 없이 끝난다', async () => {
  const writeOut = vi.fn();
  const writeErr = vi.fn();
  const settings = vi.fn(() => ({}));
  const fetchImpl = createLocalCliFetch(settings);
  const original = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('외부 요청 금지'));
  try {
    for (const argv of [['--help'], ['help', 'products'], ['version'], ['health', '--json']]) {
      expect(await runCli(argv, { writeOut, writeErr, fetchImpl })).toBe(0);
    }
    expect(JSON.parse(writeOut.mock.calls.at(-1)![0])).toMatchObject({
      status: 'ready',
      mode: 'local',
      upstreamChecked: false,
    });
    for (const url of ['https://example.org/api/daiso/stores', DEFAULT_BASE_URL + '/api/unknown/']) {
      expect((await fetchImpl(url)).status).toBe(501);
    }
    expect(writeErr).not.toHaveBeenCalled();
    expect(trace.loaded).not.toHaveBeenCalled();
    expect(settings).not.toHaveBeenCalled();
    expect(original).not.toHaveBeenCalled();
  } finally {
    original.mockRestore();
  }
});

it('처음에 겹치는 요청은 같은 라우터를 사용하고 다른 실행과 공유하지 않는다', async () => {
  const fetchImpl = createLocalCliFetch();
  const urls = ['products', 'stores'].map((k) => DEFAULT_BASE_URL + '/api/daiso/' + k);
  const results = await Promise.all(urls.map(async (url) => (await fetchImpl(url)).json()));
  expect(results).toEqual(urls.map((url) => ({ url })));
  await fetchImpl(urls[0]);
  expect(trace.create).toHaveBeenCalledTimes(1);
  await createLocalCliFetch()(urls[0]);
  expect(trace.create).toHaveBeenCalledTimes(2);
});

it('서버와 대화형 메뉴는 각 명령을 선택하면 시작한다', async () => {
  expect(await runCli(['mcp', '--stdio'])).toBe(0);
  expect(trace.mcp).toHaveBeenCalledTimes(1);
  expect(trace.interactive).not.toHaveBeenCalled();
  expect(await runCli([], { isInteractiveTerminal: () => true })).toBe(0);
  expect(trace.interactive).toHaveBeenCalledTimes(1);
});
