/** 디트릭스 프로세스에 붙인 CGV 경로가 같은 인증·원장을 사용합니다. */
import { EventEmitter } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { afterEach, expect, it, vi } from 'vitest';
const state = vi.hoisted(() => ({ handler: undefined as undefined | ((req: unknown, res: unknown) => Promise<void>), listening: false, closeAllConnections: vi.fn(), log: vi.fn() }));
vi.mock('node:http', () => ({ createServer: (handler: typeof state.handler) => {
  state.handler = handler;
  const server = { once: vi.fn(), listen: (_port: number, _host: string, ready: () => void) => { state.listening = true; ready(); }, setTimeout: vi.fn(), close: vi.fn((done?: () => void) => done?.()), closeAllConnections: state.closeAllConnections };
  return server;
} }));
vi.mock('../../scripts/relay/logging.js', () => ({ createRelayLogger: () => ({ append: state.log, flush: async () => undefined, status: () => ({ queued: 0, written: 0, dropped: 0, errors: 0, lowSpace: false }) }) }));
let directory: string | undefined;
let close: (() => Promise<void>) | undefined;
const signals = new EventEmitter();
afterEach(async () => {
  await close?.(); close = undefined;
  signals.removeAllListeners();
  vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs();
  if (directory) await rm(directory, { recursive: true, force: true });
});
async function invoke(path: string, body?: object, token = 'test-token') {
  const req = Object.assign(Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []), {
    url: path, method: body ? 'POST' : 'GET', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
  });
  let status = 0; let text = '';
  const response = Object.assign(new EventEmitter(), {
    writeHead: (value: number) => { status = value; },
    end: (value: string) => {
      text = value;
      response.emit('finish');
    },
  });
  await state.handler!(req, response);
  return { status, body: JSON.parse(text) };
}
async function start() {
  vi.resetModules();
  state.closeAllConnections.mockClear();
  state.log.mockClear();
  directory = await mkdtemp(join(tmpdir(), 'cgv-start-'));
  vi.stubEnv('DTRYX_RELAY_TOKEN', 'test-token');
  vi.stubEnv('DTRYX_RELAY_STATE_DIR', directory);
  vi.stubEnv('CONVENIENCE_RELAY_TOKEN', undefined);
  vi.stubEnv('CONVENIENCE_RELAY_STATE_DIR', undefined);
  vi.stubGlobal('fetch', vi.fn().mockImplementation((url: URL | string) => Promise.resolve(
    new URL(String(url)).hostname === 'jp.daisonet.com' ? Response.json({ handle: '4550746075917', title: 'ボウル', price: 22000, available: true }) : ['api.cgv.co.kr', 'cgv.co.kr'].includes(new URL(String(url)).hostname) ? Response.json({ statusCode: 0, data: [] }) : Response.json({ RetCode: 'success', Recordset: [] }),
  )));
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  for (const subscribe of ['once', 'on'] as const) {
    const original = process[subscribe].bind(process);
    vi.spyOn(process, subscribe).mockImplementation((signal, listener) => {
      if (signal !== 'SIGTERM' && signal !== 'SIGINT') return original(signal, listener);
      signals[subscribe](signal, listener);
      if (signal === 'SIGTERM') close = () => Promise.resolve(listener(signal));
      return process;
    });
  }
  const executable = process.argv[0];
  const entry = vi.spyOn(process, 'argv', 'get').mockReturnValue([executable, fileURLToPath(new URL('../../scripts/relay/dtryx-start.ts', import.meta.url))]);
  await import('../../scripts/relay/dtryx-start.js');
  await vi.waitFor(() => expect(close).toBeDefined());
  entry.mockRestore();
}
it('CGV, 디트릭스, 일본 상품 조회가 같은 원장을 쓰고 종료 중 새 요청을 거절한다', async () => {
  await start();
  const before = await invoke('/v1/cgv/health');
  expect(before.status).toBe(200);
  expect(before.body.logging.errors).toBe(0);
  expect((await invoke('/v1/cgv/theaters', {}, 'wrong')).status).toBe(401);
  expect((await invoke('/v1/cgv/theaters', {})).status).toBe(200);
  expect((await invoke('/v1/dtryx/movies', { brandCode: 'dtryx', cinemaCode: '000067' })).status).toBe(200);
  expect((await invoke('/v1/dtryx/daiso-jp-product', { id: '4550746075917' }, 'wrong')).status).toBe(401);
  const japan = await invoke('/v1/dtryx/daiso-jp-product', { id: '4550746075917' });
  expect(japan.status).toBe(200);
  expect(japan.body.handle).toBe('4550746075917');
  expect((await invoke('/v1/dtryx/daiso-jp-search', { query: 'ボウル', page: 1 }, 'wrong')).status).toBe(401);
  const after = await invoke('/v1/cgv/health');
  expect(after.body.quota.dailyRemaining).toBe(before.body.quota.dailyRemaining - 3);
  const origin = Promise.withResolvers<Response>();
  vi.mocked(fetch).mockReturnValueOnce(origin.promise);
  const calls = vi.mocked(fetch).mock.calls.length;
  const admitted = invoke('/v1/dtryx/movies', { brandCode: 'dtryx', cinemaCode: '000068' });
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(calls + 1));
  const stopped = close?.();
  close = undefined;
  const rejected = await invoke('/v1/dtryx/movies', { brandCode: 'dtryx', cinemaCode: '000069' });
  expect(rejected.status).toBe(503);
  expect(fetch).toHaveBeenCalledTimes(calls + 1);
  origin.resolve(Response.json({ RetCode: 'success', Recordset: [] }));
  expect((await admitted).status).toBe(200);
  await stopped;
  expect(state.log).toHaveBeenCalledWith({ stage: 'process', outcome: 'shutdown-drained' });
  expect(state.closeAllConnections).not.toHaveBeenCalled();
});

it('reports shutdown uncertainty when an operation exceeds the deadline', async () => {
  await start();
  const exitCode = process.exitCode;
  const origin = Promise.withResolvers<Response>();
  vi.mocked(fetch).mockReturnValueOnce(origin.promise);
  const admitted = invoke('/v1/dtryx/movies', { brandCode: 'dtryx', cinemaCode: '000068' });
  try {
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const stopped = close?.();
    close = undefined;
    await vi.advanceTimersByTimeAsync(64999);
    expect(state.log).not.toHaveBeenCalledWith({ stage: 'process', outcome: 'shutdown-uncertain' });
    expect(state.closeAllConnections).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await stopped;
    expect(process.exitCode).toBe(1);
    expect(state.log).toHaveBeenCalledWith({ stage: 'process', outcome: 'shutdown-uncertain' });
    expect(state.log).not.toHaveBeenCalledWith({ stage: 'process', outcome: 'shutdown-drained' });
    expect(state.closeAllConnections).not.toHaveBeenCalled();
  } finally {
    origin.resolve(Response.json({ RetCode: 'success', Recordset: [] }));
    await admitted;
    vi.useRealTimers();
    process.exitCode = exitCode;
  }
});

it.each([
  ['SIGTERM', 'SIGINT'],
  ['SIGINT', 'SIGTERM'],
])('keeps handling repeated %s and %s while an admitted request drains', async (first, second) => {
  await start();
  const origin = Promise.withResolvers<Response>();
  vi.mocked(fetch).mockReturnValueOnce(origin.promise);
  const admitted = invoke('/v1/dtryx/movies', { brandCode: 'dtryx', cinemaCode: '000068' });
  try {
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());
    expect(signals.emit(first)).toBe(true);
    expect(signals.emit(first)).toBe(true);
    expect(signals.emit(second)).toBe(true);
    expect(signals.emit(second)).toBe(true);
    expect(state.log.mock.calls.filter(([event]) => event.outcome === 'stopping')).toHaveLength(1);
  } finally {
    origin.resolve(Response.json({ RetCode: 'success', Recordset: [] }));
    expect((await admitted).status).toBe(200);
  }
});
