import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { readLocalGs25Session } from '../../src/local/gs25SessionFile.js';

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  return {
    ...actual,
    lstat: async (path: string) => {
      const info = await actual.lstat(path);
      info.ino += 1;
      return info;
    },
  };
});

it.skipIf(process.platform === 'win32')('rejects a session file replaced during reading', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'gs25-local-test-'));
  const file = join(dir, 'session.json');
  try {
    await writeFile(file, '{}', { mode: 0o600 });
    await expect(readLocalGs25Session(file)).rejects.toThrow('로컬 GS25 세션 파일을 사용할 수 없습니다');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
