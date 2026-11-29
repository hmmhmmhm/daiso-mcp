import { fork } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';
import { seedSharedQuota } from './fixtures/dtryx-quota-lifecycle.js';

const fixture = fileURLToPath(new URL('./fixtures/dtryx-quota-process.mjs', import.meta.url));
function subprocess(root: string) {
  const child = fork(fixture, [root], { execArgv: ['--import', 'tsx'], stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
  const exited = once(child, 'exit');
  const message = async () => (await once(child, 'message', { signal: AbortSignal.timeout(3500) }))[0];
  return { child, exited, ready: message(), async act(action: string) {
    const next = message();
    child.send(action);
    return next;
  }, async stop() {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    await exited;
  } };
}

test('the shared writer excludes another process and rejects a clean-ledger rollback', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dtryx-quota-'));
  const children: ReturnType<typeof subprocess>[] = [];
  const start = () => { const item = subprocess(root); children.push(item); return item; };
  try {
    const old = await seedSharedQuota(root);
    const writer = start();
    expect(await writer.ready).toBe('ready');
    expect(await start().ready).toBe('closed');
    expect(await writer.act('charge')).toBe('charged');
    writer.child.send('shutdown');
    expect(await writer.exited).toEqual([0, null]);
    const path = join(root, 'quota.json');
    const current = await readFile(path, 'utf8');
    expect(JSON.parse(current).dayCount).toBe(1);
    await writeFile(path, old);
    expect(await start().ready).toBe('closed');
    await writeFile(path, current);
    const resumed = start();
    expect(await resumed.ready).toBe('ready');
    resumed.child.send('shutdown');
    expect(await resumed.exited).toEqual([0, null]);
  } finally {
    await Promise.all(children.map((child) => child.stop()));
    await rm(root, { recursive: true, force: true });
  }
}, 12000);

test.each(['crash', 'partial', 'exported'])('the shared writer stays closed after %s', async (scenario) => {
  const root = await mkdtemp(join(tmpdir(), 'dtryx-quota-'));
  const children: ReturnType<typeof subprocess>[] = [];
  const start = () => { const item = subprocess(root); children.push(item); return item; };
  try {
    await seedSharedQuota(root);
    const writer = start();
    expect(await writer.ready).toBe('ready');
    expect(await writer.act('charge')).toBe('charged');
    if (scenario === 'exported') expect(await writer.act('freeze')).toBe('frozen');
    if (scenario === 'partial') {
      await mkdir(join(root, 'quota.json.cutover'));
      expect(await writer.act('freeze')).toBe('failed');
    }
    await writer.stop();
    expect(await start().ready).toBe('closed');
    expect(JSON.parse(await readFile(join(root, 'quota.json'), 'utf8')).dayCount).toBe(1);
  } finally {
    await Promise.all(children.map((child) => child.stop()));
    await rm(root, { recursive: true, force: true });
  }
}, 12000);
