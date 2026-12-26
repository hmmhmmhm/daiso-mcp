import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { loadOliveyoungMode, setupOliveyoungMode } from '../../src/local/oliveyoungMode.js';

const platform = process.platform;
let home: string;
const mode = () => join(home, '.config/daiso/oliveyoung-mode');
const key = 'DAISO_OLIVEYOUNG_SAFARI';
const os = (value: string) => Object.defineProperty(process, 'platform', { value });
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'daiso-oy-mode-'));
  vi.stubEnv('HOME', home);
  vi.stubEnv(key, undefined);
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  os('darwin');
});
afterEach(() => {
  os(platform);
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  rmSync(home, { recursive: true, force: true });
});

it('기본 설정은 직접 조회이며, 명시적으로 켜고 끈 비공개 파일 설정을 다시 읽는다', () => {
  const local: NodeJS.ProcessEnv = {};
  expect(setupOliveyoungMode([])).toBe(0);
  expect(console.log).toHaveBeenCalledWith(expect.stringContaining('직접 조회합니다'));
  loadOliveyoungMode(local);
  expect(local[key]).toBeUndefined();
  expect(setupOliveyoungMode(['safari'])).toBe(0);
  expect(console.log).toHaveBeenCalledWith(expect.stringContaining('전용 창'));
  expect(readFileSync(mode(), 'utf8')).toBe('safari');
  expect(statSync(mode()).mode & 0o777).toBe(0o600);
  loadOliveyoungMode(local);
  expect(local[key]).toBe('1');
  expect(process.env[key]).toBeUndefined();
  expect(setupOliveyoungMode(['direct'])).toBe(0);
  loadOliveyoungMode();
  expect(process.env[key]).toBeUndefined();
});

it('잘못된 파일과 옵션으로 브라우저를 켜지 않고 저장된 환경변수를 우선한다', () => {
  expect(setupOliveyoungMode(['safari'])).toBe(0);
  expect(setupOliveyoungMode(['safari', 'direct'])).toBe(1);
  expect(setupOliveyoungMode(['other'])).toBe(1);
  vi.stubEnv(key, '0');
  expect(setupOliveyoungMode(['direct'])).toBe(1);
  loadOliveyoungMode();
  expect(process.env[key]).toBe('0');
  vi.stubEnv(key, '1');
  loadOliveyoungMode();
  expect(process.env[key]).toBe('1');
  vi.stubEnv(key, undefined);
  os('linux');
  expect(setupOliveyoungMode(['safari'])).toBe(1);
  expect(readFileSync(mode(), 'utf8')).toBe('safari');
  writeFileSync(mode(), 'private-bad-data');
  expect(setupOliveyoungMode([])).toBe(1);
  loadOliveyoungMode();
  expect(process.env[key]).toBeUndefined();
  expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain('private-bad-data');
});
