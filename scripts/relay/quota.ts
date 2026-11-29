/** 단일 중계 프로세스에서 사용하는 재시작 보존 호출 상한. */
import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { link, open, readFile, realpath, rename, unlink, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
interface Ledger {
  day: number;
  minute: number;
  dayCount: number;
  minuteCount: number;
}
export interface QuotaStatus {
  dailyRemaining: number;
  minuteRemaining: number;
  resetAt: { daily: number; minute: number };
  blockedBy: 'daily' | 'minute' | null;
  retryAfter: number;
}
export interface QuotaLimits {
  readonly daily: number;
  readonly minute: number;
}
export const CONVENIENCE_QUOTA_LIMITS: QuotaLimits = { daily: 10000000, minute: 690 };
const DEFAULT_QUOTA_LIMITS: QuotaLimits = { daily: 300000, minute: 300 };
interface QuotaExport {
  readonly path: string;
  readonly digest: string;
  readonly observed: number;
}
export type FileQuota = (() => Promise<boolean>) & {
  status(): QuotaStatus;
  freezeAndExport(): Promise<QuotaExport>;
  finishForRestart(): Promise<void>;
};

async function exportFrozenQuota(path: string, value: Ledger, observed: number): Promise<QuotaExport> {
  const { day, minute, dayCount, minuteCount } = value;
  if (!Number.isSafeInteger(observed) || observed < 0 || minute > Math.floor(observed / 60000) ||
      Math.floor(minute / 1440) !== day || dayCount < minuteCount) throw new Error('Inconsistent frozen quota');
  const bytes = Buffer.from(JSON.stringify({ day, minute, dayCount, minuteCount }));
  const dir = await realpath(dirname(path));
  const destination = join(dir, basename(path) + '.cutover');
  const staging = destination + '.part-' + randomUUID();
  const output = await open(staging, 'wx', 0o600);
  try {
    await output.writeFile(bytes);
    await output.sync();
    const written = await output.stat();
    if (!written.isFile() || (written.mode & 0o777) !== 0o600 || written.size !== bytes.length) {
      throw new Error('Unexpected quota snapshot mode or size');
    }
    await link(staging, destination);
    const published = await open(destination, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const saved = await published.stat();
      if (saved.dev !== written.dev || saved.ino !== written.ino || !(await published.readFile()).equals(bytes)) {
        throw new Error('Quota snapshot readback mismatch');
      }
    } finally { await published.close(); }
  } finally {
    try { await output.close(); }
    finally { await unlink(staging); }
  }
  const parent = await open(dir, constants.O_RDONLY | constants.O_DIRECTORY);
  try { await parent.sync(); }
  finally { await parent.close(); }
  return { path: destination, digest: createHash('sha256').update(bytes).digest('hex'), observed };
}
export async function createFileQuota(
  path: string,
  now: () => number = Date.now,
  limits: QuotaLimits = DEFAULT_QUOTA_LIMITS,
  assertOwner?: () => void,
): Promise<FileQuota> {
  const { daily, minute: perMinute } = limits;
  let ledger: Ledger = { day: 0, minute: 0, dayCount: 0, minuteCount: 0 };
  try {
    const value = JSON.parse(await readFile(path, 'utf8')) as Ledger;
    if (
      !value ||
      ![value.day, value.minute, value.dayCount, value.minuteCount].every(
        (n) => Number.isSafeInteger(n) && n >= 0,
      )
    ) {
      throw new Error('Invalid quota ledger');
    }
    ledger = value;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  let tail: Promise<unknown> = Promise.resolve();
  let frozen: Promise<QuotaExport> | undefined;
  let shutdown: Promise<void> | undefined;
  async function persist(value: Ledger) {
    assertOwner?.();
    await writeFile(`${path}.tmp`, JSON.stringify(value), { mode: 0o600, flush: true });
    await rename(`${path}.tmp`, path);
    assertOwner?.();
  }
  const take = () => {
    if (frozen || shutdown) return Promise.reject(new Error('Quota writer frozen'));
    const task = tail.then(async () => {
      const time = now();
      const day = Math.max(ledger.day, Math.floor(time / 86400000));
      const minute = Math.max(ledger.minute, Math.floor(time / 60000));
      const dayCount = day === ledger.day ? ledger.dayCount : 0;
      const minuteCount = minute === ledger.minute ? ledger.minuteCount : 0;
      if (dayCount >= daily || minuteCount >= perMinute) return false;
      const next = { day, minute, dayCount: dayCount + 1, minuteCount: minuteCount + 1 };
      // 기록 실패를 재시도해도 프로세스 내에서 이미 소비한 예산은 되돌리지 않습니다.
      ledger = next;
      await persist(next);
      return true;
    });
    tail = task.catch(() => undefined);
    return task;
  };
  return Object.assign(take, {
    freezeAndExport(): Promise<QuotaExport> {
      // Freeze synchronously. The tail includes writes that failed after their in-memory charge.
      if (shutdown) return Promise.reject(new Error('Quota writer frozen for shutdown'));
      frozen ??= tail.then(() => exportFrozenQuota(path, ledger, now()));
      return frozen;
    },
    finishForRestart(): Promise<void> {
      if (frozen) return Promise.reject(new Error('Quota writer frozen for export'));
      shutdown ??= tail.then(async () => {
        const saved = { ...ledger };
        await persist(saved);
        const parent = await open(dirname(path), constants.O_RDONLY | constants.O_DIRECTORY);
        try { await parent.sync(); }
        finally { await parent.close(); }
        if (await readFile(path, 'utf8') !== JSON.stringify(saved)) throw new Error('Quota shutdown snapshot mismatch');
      });
      return shutdown;
    },
    status(): QuotaStatus {
      const time = now();
      const day = Math.max(ledger.day, Math.floor(time / 86400000));
      const minute = Math.max(ledger.minute, Math.floor(time / 60000));
      const dailyRemaining = Math.max(0, daily - (day === ledger.day ? ledger.dayCount : 0));
      const minuteRemaining = Math.max(0, perMinute - (minute === ledger.minute ? ledger.minuteCount : 0));
      const resetAt = { daily: (day + 1) * 86400000, minute: (minute + 1) * 60000 };
      const blockedBy = dailyRemaining === 0 ? 'daily' : minuteRemaining === 0 ? 'minute' : null;
      const retryAfter = blockedBy ? Math.ceil((resetAt[blockedBy] - time) / 1000) : 0;
      return { dailyRemaining, minuteRemaining, resetAt, blockedBy, retryAfter };
    },
  });
}

/** 서비스별 원장이 같은 실제 디렉터리를 공유하지 않도록 검사합니다. */
export async function assertSeparateQuotaDirectories(first: string, second: string): Promise<void> {
  const [firstPath, secondPath] = await Promise.all([realpath(first), realpath(second)]);
  if (firstPath === secondPath) throw new Error('Quota directories must be separate');
}
