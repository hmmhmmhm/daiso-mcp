import { createHash, randomUUID } from 'node:crypto';
import { constants, closeSync, fstatSync, fsyncSync, lstatSync, openSync, readFileSync, readdirSync, realpathSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createFileQuota } from './quota.js';

const names = { ledger: 'quota.json', lock: 'quota-writer.sqlite', active: 'quota-writer.active', fence: 'quota-writer.cutover',
  checkpoint: 'quota-writer.checkpoint' };
const lockSize = 8192;
const sidecars = ['-wal', '-shm', '-journal'];
const present = (path: string) => lstatSync(path, { throwIfNoEntry: false }) !== undefined;

function identity(path: string, directory: boolean) {
  const info = lstatSync(path, { bigint: true });
  if (info.uid !== BigInt(process.getuid?.() ?? -1) || (info.mode & 0o777n) !== (directory ? 0o700n : 0o600n) ||
      (directory ? !info.isDirectory() : !info.isFile() || info.nlink !== 1n) || realpathSync(path) !== path) {
    throw new Error('Dtryx quota ownership is not private');
  }
  return [info.dev, info.ino].join(':');
}

function syncDirectory(root: string) {
  const fd = openSync(root, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
  try { fsyncSync(fd); }
  finally { closeSync(fd); }
}

function createMarker(root: string, path: string, body: string) {
  const fd = openSync(path, constants.O_EXCL | constants.O_CREAT | constants.O_WRONLY | constants.O_NOFOLLOW, 0o600);
  try {
    writeFileSync(fd, body, 'utf8');
    const info = fstatSync(fd, { bigint: true });
    if ([info.dev, info.ino].join(':') !== identity(path, false)) throw new Error('Dtryx quota marker identity changed');
    fsyncSync(fd);
  } finally { closeSync(fd); }
  syncDirectory(root);
  return identity(path, false);
}

function privateBytes(path: string) {
  const expected = identity(path, false);
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const info = fstatSync(fd, { bigint: true });
    if ([info.dev, info.ino].join(':') !== expected || info.size < 1n || info.size > 4096n) {
      throw new Error('Dtryx quota file is invalid');
    }
    const bytes = readFileSync(fd);
    if (BigInt(bytes.length) !== info.size || identity(path, false) !== expected) throw new Error('Dtryx quota file changed');
    return bytes;
  } finally { closeSync(fd); }
}

/** A lifetime lock for cooperative versions of the one Dtryx/CGV/JP writer. */
export async function openSharedDtryxQuota(requestedRoot: string) {
  const root = realpathSync(requestedRoot);
  const rootId = identity(root, true);
  const ledgerPath = join(root, names.ledger);
  const lockPath = join(root, names.lock);
  const activePath = join(root, names.active);
  const fencePath = join(root, names.fence);
  const checkpointPath = join(root, names.checkpoint);
  const lockId = identity(lockPath, false);
  if (lstatSync(lockPath).size === 0) throw new Error('Dtryx quota lock is not provisioned');
  const assertLock = () => {
    if (identity(root, true) !== rootId || identity(lockPath, false) !== lockId ||
        lstatSync(lockPath).size !== lockSize || sidecars.some((suffix) => present(lockPath + suffix))) {
      throw new Error('Dtryx quota lock identity changed');
    }
  };
  assertLock();
  const lock = new DatabaseSync(lockPath, { timeout: 0 });
  try {
    lock.exec('BEGIN IMMEDIATE');
    assertLock();
    const schema = lock.prepare('SELECT type, name, sql FROM sqlite_schema').all();
    if (lock.prepare('PRAGMA application_id').get()?.application_id !== 0x4451544c ||
        lock.prepare('PRAGMA page_size').get()?.page_size !== 4096 ||
        lock.prepare('PRAGMA journal_mode').get()?.journal_mode !== 'delete' ||
        schema.length !== 1 || schema[0]?.type !== 'table' || schema[0]?.name !== 'quota_writer_lock' ||
        schema[0]?.sql !== 'CREATE TABLE quota_writer_lock (id INTEGER PRIMARY KEY CHECK (id = 1))') {
      throw new Error('Dtryx quota lock format changed');
    }
    const lockRows = lock.prepare('SELECT id FROM quota_writer_lock').all();
    if (lockRows.length !== 1 || lockRows[0]?.id !== 1) throw new Error('Dtryx quota lock format changed');
    if (present(activePath) || present(fencePath) || present(ledgerPath + '.tmp') ||
        readdirSync(root).some((name) => name === names.ledger + '.cutover' ||
          name.startsWith(names.ledger + '.cutover.part-') || name.startsWith(names.checkpoint + '.part-'))) {
      throw new Error('Dtryx quota writer is quarantined');
    }
    const binding = JSON.stringify(['dtryx-quota-lifecycle-v1', rootId, lockId]);
    const checkpoint = () => JSON.stringify([binding, createHash('sha256').update(privateBytes(ledgerPath)).digest('hex')]);
    const checkpointId = identity(checkpointPath, false);
    if (privateBytes(checkpointPath).toString('utf8') !== checkpoint()) throw new Error('Dtryx quota checkpoint mismatch');
    const active = createMarker(root, activePath, binding);
    const check = () => {
      assertLock();
      if (!lock.isTransaction || identity(activePath, false) !== active) throw new Error('Dtryx quota writer lost ownership');
      identity(ledgerPath, false);
    };
    const quota = await createFileQuota(ledgerPath, Date.now, undefined, check);
    let phase: 'open' | 'cutover' | 'shutdown' = 'open';
    let completion: ReturnType<typeof quota.freezeAndExport> | undefined;
    let shutdown: Promise<void> | undefined;
    process.once('exit', () => { lock.close(); });
    return Object.assign(
      async () => {
        if (phase !== 'open' || present(fencePath)) throw new Error('Dtryx quota writer frozen');
        check();
        return quota();
      }, {
        status: quota.status,
        freezeAndExport() {
          if (completion) return completion;
          if (phase !== 'open') return Promise.reject(new Error('Dtryx quota writer frozen'));
          phase = 'cutover';
          completion = Promise.resolve().then(() => {
            check();
            createMarker(root, fencePath, binding);
            return quota.freezeAndExport();
          });
          return completion;
        },
        finishShutdown(): Promise<void> {
          if (phase === 'cutover') return Promise.reject(new Error('Dtryx quota cutover already fenced'));
          phase = 'shutdown';
          shutdown ??= quota.finishForRestart().then(() => {
            check();
            if (present(fencePath) || identity(checkpointPath, false) !== checkpointId) {
              throw new Error('Dtryx quota shutdown checkpoint changed');
            }
            const staged = checkpointPath + '.part-' + randomUUID();
            createMarker(root, staged, checkpoint());
            renameSync(staged, checkpointPath);
            syncDirectory(root);
            if (privateBytes(checkpointPath).toString('utf8') !== checkpoint()) throw new Error('Dtryx quota shutdown readback mismatch');
            unlinkSync(activePath);
            syncDirectory(root);
          });
          return shutdown;
        },
      },
    );
  } catch (error) {
    lock.close();
    throw error;
  }
}
