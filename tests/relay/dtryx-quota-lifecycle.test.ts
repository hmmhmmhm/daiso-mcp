import { fork } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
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
    const lock = join(root, 'quota-writer.sqlite');
    const lockBefore = await readFile(lock);
    const lockInode = (await stat(lock)).ino;
    const writer = start();
    expect(await writer.ready).toBe('ready');
    expect(await start().ready).toEqual({ state: 'closed', reason: 'lock-busy' });
    expect(await writer.act('charge')).toBe('charged');
    writer.child.send('shutdown');
    expect(await writer.exited).toEqual([0, null]);
    const path = join(root, 'quota.json');
    const current = await readFile(path, 'utf8');
    expect(JSON.parse(current).dayCount).toBe(1);
    await writeFile(path, old);
    expect(await start().ready).toEqual({ state: 'closed', reason: 'checkpoint-mismatch' });
    await writeFile(path, current);
    const resumed = start();
    expect(await resumed.ready).toBe('ready');
    resumed.child.send('shutdown');
    expect(await resumed.exited).toEqual([0, null]);
    expect((await stat(lock)).ino).toBe(lockInode);
    expect(await readFile(lock)).toEqual(lockBefore);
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
    expect(await start().ready).toEqual({ state: 'closed', reason: 'writer-quarantined' });
    expect(JSON.parse(await readFile(join(root, 'quota.json'), 'utf8')).dayCount).toBe(1);
  } finally {
    await Promise.all(children.map((child) => child.stop()));
    await rm(root, { recursive: true, force: true });
  }
}, 12000);

test.each(['empty', 'sidecar', 'replacement', 'schema'])('the writer preserves an unsafe %s lock', async (scenario) => {
  const root = await mkdtemp(join(tmpdir(), 'dtryx-quota-'));
  const lock = join(root, 'quota-writer.sqlite');
  let writer: ReturnType<typeof subprocess> | undefined;
  try {
    const originalLedger = await seedSharedQuota(root, scenario !== 'empty');
    if (scenario === 'sidecar') await writeFile(lock + '-journal', 'retained', { mode: 0o600 });
    if (scenario === 'replacement') {
      await rename(lock, lock + '.original');
      await writeFile(lock, await readFile(lock + '.original'), { mode: 0o600 });
    }
    if (scenario === 'schema') {
      const database = new DatabaseSync(lock);
      try { database.exec('ALTER TABLE quota_writer_lock RENAME TO other_lock'); }
      finally { database.close(); }
    }
    const before = await stat(lock);
    const contents = await readFile(lock);
    writer = subprocess(root);
    const reason = { empty: 'lock-not-provisioned', sidecar: 'lock-identity', replacement: 'checkpoint-mismatch', schema: 'lock-format' }[scenario];
    expect(await writer.ready).toEqual({ state: 'closed', reason });
    expect(await writer.exited).toEqual([0, null]);
    expect((await stat(lock)).ino).toBe(before.ino);
    expect(await readFile(lock)).toEqual(contents);
    expect(await readFile(join(root, 'quota.json'), 'utf8')).toBe(originalLedger);
    if (scenario === 'sidecar') expect(await readFile(lock + '-journal', 'utf8')).toBe('retained');
  } finally {
    await writer?.stop();
    await rm(root, { recursive: true, force: true });
  }
}, 12000);
