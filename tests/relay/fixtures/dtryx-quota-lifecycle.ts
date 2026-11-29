import { createHash } from 'node:crypto';
import { realpath, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export async function seedSharedQuota(directory: string, provisionLock = true) {
  const root = await realpath(directory);
  const lockPath = join(root, 'quota-writer.sqlite');
  await writeFile(lockPath, '', { mode: 0o600, flag: 'wx' });
  if (provisionLock) {
    const database = new DatabaseSync(lockPath);
    try {
      database.exec(`
        PRAGMA page_size = 4096;
        PRAGMA journal_mode = DELETE;
        BEGIN IMMEDIATE;
        PRAGMA application_id = 0x4451544c;
        CREATE TABLE quota_writer_lock (id INTEGER PRIMARY KEY CHECK (id = 1));
        INSERT INTO quota_writer_lock VALUES (1);
        COMMIT;
      `);
    } finally {
      database.close();
    }
  }
  const rootInfo = await stat(root, { bigint: true });
  const lock = await stat(lockPath, { bigint: true });
  const bytes = JSON.stringify({ day: 0, minute: 0, dayCount: 0, minuteCount: 0 });
  const binding = JSON.stringify(['dtryx-quota-lifecycle-v1', [rootInfo.dev, rootInfo.ino].join(':'),
    [lock.dev, lock.ino].join(':')]);
  await writeFile(join(root, 'quota.json'), bytes, { mode: 0o600, flag: 'wx' });
  await writeFile(join(root, 'quota-writer.checkpoint'),
    JSON.stringify([binding, createHash('sha256').update(bytes).digest('hex')]), { mode: 0o600, flag: 'wx' });
  return bytes;
}
