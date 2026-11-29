import { createHash } from 'node:crypto';
import { realpath, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export async function seedSharedQuota(directory: string) {
  const root = await realpath(directory);
  const lockPath = join(root, 'quota-writer.sqlite');
  await writeFile(lockPath, '', { mode: 0o600, flag: 'wx' });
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
