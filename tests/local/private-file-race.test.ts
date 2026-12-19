import { mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { readPrivateText } from '../../src/local/privateFile.js';

const replace = vi.hoisted(() => vi.fn());

vi.mock('node:fs', async (importOriginal) => {
  const fs = await importOriginal<typeof import('node:fs')>();
  return {
    ...fs,
    lstatSync(file: string) {
      replace(file);
      return fs.lstatSync(file);
    },
  };
});

it.skipIf(process.platform === 'win32')('읽는 동안 같은 크기로 교체된 키 파일을 거부한다', () => {
  const root = mkdtempSync(join(tmpdir(), 'daiso-key-race-'));
  const file = join(root, 'key');
  const next = join(root, 'new');
  try {
    writeFileSync(file, 'previous', { mode: 0o600 });
    writeFileSync(next, 'replaced', { mode: 0o600 });
    replace.mockImplementationOnce((path: string) => {
      expect(path).toBe(file);
      renameSync(next, file);
    });
    expect(() => readPrivateText(file, 1024)).toThrow('비공개 일반 파일');
    expect(replace).toHaveBeenCalledOnce();
    expect(readPrivateText(file, 1024)).toBe('replaced');
  } finally {
    replace.mockReset();
    rmSync(root, { recursive: true, force: true });
  }
});
