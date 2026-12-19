import { EventEmitter } from 'node:events';
import { mkdtemp, readFile, access, rm, rename, mkdir, open, writeFile } from 'node:fs/promises';
import { afterEach, expect, it, vi } from 'vitest';
import { runGuard } from '../../scripts/relay/guard-runtime.js';
vi.mock('node:fs/promises', async (importOriginal) => {
  const fs = await importOriginal<typeof import('node:fs/promises')>();
  return { ...fs, open: vi.fn(fs.open), mkdir: vi.fn(fs.mkdir) };
});
const dirs: string[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  for (const dir of dirs) await rm(dir, { recursive: true, force: true });
});
async function fixture() {
  const dir = await mkdtemp('/tmp/guard-unit-');
  dirs.push(dir);
  const marker = dir + '/owner.json';
  const root = { pid: 123, ppid: 1, pgid: 123, rss: 1, birth: 'start' };
  const snapshot = vi.fn().mockResolvedValue([root]);
  const server = {
    process: () => ({ pid: 123 }),
    wsEndpoint: () => 'ws://127.0.0.1/browser',
    close: vi.fn().mockImplementation(async () => {
      snapshot.mockResolvedValue([]);
    }),
    kill: vi.fn().mockResolvedValue(undefined),
  };
  const channel = Object.assign(new EventEmitter(), {
    connected: true,
    send: vi.fn(),
    exit: vi.fn(),
  });
  return { marker, root, snapshot, server, channel };
}
it('소유 마커를 기록하고 부모 단절 시 종료 확인 후 삭제한다', async () => {
  const f = await fixture();
  await runGuard(f.marker, async () => f.server, f.channel, 1, f.snapshot);
  expect(JSON.parse(await readFile(f.marker, 'utf8')).browser.pid).toBe(123);
  expect(f.channel.send).toHaveBeenCalledWith(expect.objectContaining({ type: 'ready' }));
  f.channel.connected = false;
  f.channel.emit('disconnect');
  await vi.waitFor(() => expect(f.channel.exit).toHaveBeenCalledWith(0));
  await expect(access(f.marker)).rejects.toThrow();
});
it('정상 IPC 종료 및 중복 종료는 한 번만 처리한다', async () => {
  const f = await fixture();
  await runGuard(f.marker, async () => f.server, f.channel, 1, f.snapshot);
  for (const message of [
    'noop',
    null,
    {},
    { type: 'other' },
    { type: 'close' },
    { type: 'close', deadline: 'bad' },
    { type: 'close', deadline: Infinity },
  ])
    f.channel.emit('message', message);
  f.channel.emit('message', 'close');
  f.channel.emit('SIGTERM');
  f.channel.emit('message', { type: 'close', deadline: Date.now() + 5000 });
  await vi.waitFor(() => expect(f.channel.exit).toHaveBeenCalledWith(0));
  expect(f.server.close).toHaveBeenCalledTimes(1);
  expect(f.channel.send).toHaveBeenCalledWith({ type: 'closed' });
});
it('실행 실패와 잘못된 소유권은 마커를 남긴다', async () => {
  const f = await fixture();
  f.snapshot.mockResolvedValue([]);
  await runGuard(f.marker, async () => f.server, f.channel, 1, f.snapshot);
  expect(f.server.kill).toHaveBeenCalledTimes(1);
  expect(f.channel.exit).toHaveBeenCalledWith(1);
  await access(f.marker);
  await expect(
    runGuard(f.marker, async () => f.server, f.channel, 1, f.snapshot),
  ).rejects.toThrow();
});
it('시작 당시 부모가 없으면 준비 상태를 보내지 않고 정리한다', async () => {
  const f = await fixture();
  f.channel.connected = false;
  await runGuard(f.marker, async () => f.server, f.channel, 1, f.snapshot);
  await vi.waitFor(() => expect(f.channel.exit).toHaveBeenCalledWith(0));
  expect(f.channel.send).not.toHaveBeenCalled();
  expect(f.channel.listenerCount('message')).toBe(0);
});
it('회수 중 소유권이 사라지면 마커를 보존하고 실패 종료한다', async () => {
  const f = await fixture();
  await runGuard(f.marker, async () => f.server, f.channel, 1, f.snapshot);
  f.snapshot.mockResolvedValue([{ ...f.root, pid: 124 }]);
  f.channel.emit('SIGINT');
  await vi.waitFor(() => expect(f.channel.exit).toHaveBeenCalledWith(1));
  await access(f.marker);
  expect(f.channel.listenerCount('message')).toBe(0);
});
it('IPC 공유 기한 안에 느린 close와 소멸 확인을 마치고 마커를 삭제한다', async () => {
  const f = await fixture();
  await runGuard(f.marker, async () => f.server, f.channel, 1, f.snapshot);
  vi.useFakeTimers();
  const started = Date.now();
  f.server.close.mockImplementation(() => new Promise((resolve) => setTimeout(resolve, 6900)));
  f.snapshot.mockImplementation(async () => (Date.now() - started < 5900 ? [f.root] : []));
  const kill = vi.spyOn(process, 'kill').mockReturnValue(true);
  f.channel.emit('message', { type: 'close', deadline: started + 8000 });
  await vi.advanceTimersByTimeAsync(7000);
  kill.mockRestore();
  vi.useRealTimers();
  await vi.waitFor(() => expect(f.channel.exit).toHaveBeenCalledWith(0));
  await expect(access(f.marker)).rejects.toThrow();
});
it('소멸 확인 후 멈춘 프로필 정리는 기한 뒤 마커를 해제하고 정상 종료한다', async () => {
  const f = await fixture();
  await runGuard(f.marker, async () => f.server, f.channel, 1, f.snapshot);
  vi.useFakeTimers();
  const started = Date.now();
  f.server.close.mockImplementation(() => new Promise(() => {}));
  f.snapshot.mockImplementation(async () => (Date.now() - started < 5900 ? [f.root] : []));
  const kill = vi.spyOn(process, 'kill').mockReturnValue(true);
  f.channel.emit('message', { type: 'close', deadline: started + 8000 });
  await vi.advanceTimersByTimeAsync(7600);
  expect(kill).toHaveBeenCalledExactlyOnceWith(-123, 'SIGKILL');
  kill.mockRestore();
  vi.useRealTimers();
  await vi.waitFor(() => expect(f.channel.exit).toHaveBeenCalledWith(0));
  expect(f.channel.send).toHaveBeenCalledWith({ type: 'closed' });
  await expect(access(f.marker)).rejects.toThrow();
});
it('종료가 멈추고 소유 그룹도 남으면 마커를 보존하고 실패 종료한다', async () => {
  const f = await fixture();
  await runGuard(f.marker, async () => f.server, f.channel, 1, f.snapshot);
  vi.useFakeTimers();
  f.server.close.mockImplementation(() => new Promise(() => {}));
  const kill = vi.spyOn(process, 'kill').mockReturnValue(true);
  f.channel.emit('message', { type: 'close', deadline: Date.now() + 8000 });
  await vi.advanceTimersByTimeAsync(7600);
  vi.useRealTimers();
  await vi.waitFor(() => expect(f.channel.exit).toHaveBeenCalledWith(1));
  expect((await vi.mocked(open).mock.results.at(-1)!.value).fd).toBe(-1);
  expect(f.channel.send).not.toHaveBeenCalledWith({ type: 'closed' });
  expect(kill).toHaveBeenCalledExactlyOnceWith(-123, 'SIGKILL');
  await access(f.marker);
});
it('소멸이 확인되어도 마커 파일 해제 실패는 실패 종료로 남긴다', async () => {
  const f = await fixture();
  await runGuard(f.marker, async () => f.server, f.channel, 1, f.snapshot);
  const preserved = f.marker + '/preserved.json';
  const original = await readFile(f.marker, 'utf8');
  await rename(f.marker, f.marker + '.backup');
  await mkdir(f.marker);
  await rename(f.marker + '.backup', preserved);
  f.channel.emit('message', 'close');
  await vi.waitFor(() => expect(f.channel.exit).toHaveBeenCalledWith(1));
  expect(f.channel.send).not.toHaveBeenCalledWith({ type: 'closed' });
  expect(await readFile(preserved, 'utf8')).toBe(original);
  await access(f.marker);
});

it('마커 준비가 중단되어도 열린 핸들을 닫고 기록을 보존한다', async () => {
  const f = await fixture();
  vi.mocked(mkdir).mockRejectedValueOnce(new Error('mkdir failed'));
  await expect(runGuard(f.marker, async () => f.server, f.channel, 1, f.snapshot))
    .rejects.toThrow('mkdir failed');
  expect((await vi.mocked(open).mock.results.at(-1)!.value).fd).toBe(-1);
  await access(f.marker);
  expect(f.server.kill).not.toHaveBeenCalled();
});
it('회수 도중 같은 경로에 다른 일반 파일이 생기면 그대로 보존한다', async () => {
  const f = await fixture();
  await runGuard(f.marker, async () => f.server, f.channel, 1, f.snapshot);
  await rename(f.marker, f.marker + '.original');
  await writeFile(f.marker, 'new-owner');
  f.channel.emit('message', 'close');
  await vi.waitFor(() => expect(f.channel.exit).toHaveBeenCalledWith(1));
  expect(await readFile(f.marker, 'utf8')).toBe('new-owner');
  expect((await vi.mocked(open).mock.results.at(-1)!.value).fd).toBe(-1);
});
it('종료 실패 처리에서 파일 닫기까지 실패해도 실패 상태를 보고한다', async () => {
  const f = await fixture();
  await runGuard(f.marker, async () => f.server, f.channel, 1, f.snapshot);
  const handle = await vi.mocked(open).mock.results.at(-1)!.value;
  const close = handle.close.bind(handle);
  vi.spyOn(handle, 'close').mockImplementationOnce(async () => {
    await close();
    throw new Error('close failed');
  });
  f.snapshot.mockResolvedValue([{ ...f.root, pid: 124 }]);
  f.channel.emit('SIGINT');
  await vi.waitFor(() => expect(f.channel.exit).toHaveBeenCalledWith(1));
  expect(handle.fd).toBe(-1);
  await access(f.marker);
});
