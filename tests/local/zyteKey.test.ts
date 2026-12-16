import { mkdtempSync, mkdirSync, rmSync, writeFileSync, chmodSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadZyteKey, zyteKeyPath } from '../../src/local/zyteKey.js';

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'daiso-zyte-'));
  vi.stubEnv('HOME', root);
  vi.stubEnv('ZYTE_API_KEY', '');
});
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); rmSync(root, { recursive: true, force: true }); });
describe('로컬 Zyte 키', () => {
  it('설정이 없으면 직접 조회하고 환경변수가 있으면 우선 사용한다', () => {
    expect(loadZyteKey()).toBeUndefined();
    vi.stubEnv('ZYTE_API_KEY', 'env-key');
    expect(loadZyteKey()).toBe('env-key');
  });
  it('본인 소유의 비공개 파일만 읽는다', () => {
    mkdirSync(join(root, '.config', 'daiso'), { recursive: true });
    writeFileSync(zyteKeyPath(), 'saved-key', { mode: 0o600 });
    expect(loadZyteKey()).toBe('saved-key');
    chmodSync(zyteKeyPath(), 0o644);
    expect(() => loadZyteKey()).toThrow('비공개');
  });
  it('빈 파일, 공백과 심볼릭 링크를 거절한다', () => {
    mkdirSync(join(root, '.config', 'daiso'), { recursive: true });
    writeFileSync(zyteKeyPath(), ' ', { mode: 0o600 });
    expect(() => loadZyteKey()).toThrow('형식');
    writeFileSync(zyteKeyPath(), 'a b');
    expect(() => loadZyteKey()).toThrow('형식');
    rmSync(zyteKeyPath());
    symlinkSync('/dev/null', zyteKeyPath());
    expect(() => loadZyteKey()).toThrow();
  });
  it('소유자 검증을 지원하지 않는 환경에서는 파일을 읽지 않는다', () => {
    const original = process.getuid;
    Object.defineProperty(process, 'getuid', { value: undefined, configurable: true });
    try { expect(loadZyteKey()).toBeUndefined(); }
    finally { Object.defineProperty(process, 'getuid', { value: original, configurable: true }); }
  });
});
