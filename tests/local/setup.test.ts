import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
const mocks = vi.hoisted(() => ({ questions: [] as string[], fetchProducts: vi.fn() }));
vi.mock('node:readline/promises', () => ({ createInterface: (options: { output: NodeJS.WritableStream }) => ({ question: async () => { if (options.output !== process.stdout) options.output.write('hidden'); return mocks.questions.shift(); }, close: () => {} }) }));
vi.mock('../../src/services/daiso/tools/searchProducts.js', () => ({ fetchProducts: mocks.fetchProducts }));
import { runSetup } from '../../src/local/setup.js';
import { zyteKeyPath } from '../../src/local/zyteKey.js';
let root: string;
let ttyIn: PropertyDescriptor | undefined;
let ttyOut: PropertyDescriptor | undefined;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'daiso-setup-'));
  vi.stubEnv('HOME', root);
  vi.stubEnv('ZYTE_API_KEY', '');
  ttyIn = Object.getOwnPropertyDescriptor(process.stdin, 'isTTY');
  ttyOut = Object.getOwnPropertyDescriptor(process.stdout, 'isTTY');
  Object.defineProperty(process.stdin, 'isTTY', { value: true, configurable: true });
  Object.defineProperty(process.stdout, 'isTTY', { value: true, configurable: true });
  mocks.questions = [];
  mocks.fetchProducts.mockReset();
  mocks.fetchProducts.mockResolvedValue({ products: [{}] });
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
});
afterEach(() => {
  if (ttyIn) Object.defineProperty(process.stdin, 'isTTY', ttyIn); else Reflect.deleteProperty(process.stdin, 'isTTY');
  if (ttyOut) Object.defineProperty(process.stdout, 'isTTY', ttyOut); else Reflect.deleteProperty(process.stdout, 'isTTY');
  vi.unstubAllEnvs(); vi.restoreAllMocks(); rmSync(root, { recursive: true, force: true });
});
describe('첫 설정', () => {
  it('건너뛰면 직접 조회를 사용하고 파일을 만들지 않는다', async () => {
    mocks.questions = ['n'];
    expect(await runSetup()).toBe(0);
    expect(existsSync(zyteKeyPath())).toBe(false);
    expect(mocks.fetchProducts).not.toHaveBeenCalled();
  });
  it('연결을 확인한 키만 저장하고 기존 키를 재확인한다', async () => {
    mocks.questions = ['y', 'test-secret'];
    expect(await runSetup()).toBe(0);
    expect(readFileSync(zyteKeyPath(), 'utf8')).toBe('test-secret');
    vi.stubEnv('ZYTE_API_KEY', '');
    mocks.questions = [''];
    expect(await runSetup()).toBe(0);
    expect(mocks.fetchProducts).toHaveBeenCalledTimes(2);
  });
  it('키 교체 연결이 실패하면 기존 키를 보존한다', async () => {
    mocks.questions = ['y', 'original'];
    expect(await runSetup()).toBe(0);
    vi.stubEnv('ZYTE_API_KEY', '');
    mocks.questions = ['2', 'bad-key'];
    mocks.fetchProducts.mockRejectedValueOnce(new Error('HTTP 401'));
    expect(await runSetup()).toBe(1);
    expect(readFileSync(zyteKeyPath(), 'utf8')).toBe('original');
  });
  it('빈 키와 터미널 없는 실행을 거절한다', async () => {
    mocks.questions = ['y', '  '];
    expect(await runSetup()).toBe(1);
    expect(existsSync(zyteKeyPath())).toBe(false);
    Object.defineProperty(process.stdin, 'isTTY', { value: false, configurable: true });
    expect(await runSetup()).toBe(1);
  });
  it('안전한 파일 저장이 지원되지 않으면 설명하고 종료한다', async () => {
    const original = process.getuid;
    Object.defineProperty(process, 'getuid', { value: undefined, configurable: true });
    try { expect(await runSetup()).toBe(1); }
    finally { Object.defineProperty(process, 'getuid', { value: original, configurable: true }); }
  });
  it('저장 오류 시 임시 키 파일을 정리한다', async () => {
    mocks.questions = ['y', 'temporary-key'];
    mocks.fetchProducts.mockImplementationOnce(async () => {
      mkdirSync(zyteKeyPath(), { recursive: true });
      return { products: [] };
    });
    expect(await runSetup()).toBe(1);
    expect(readdirSync(dirname(zyteKeyPath())).filter((name) => name.endsWith('.tmp'))).toEqual([]);
  });
  it('문자열 오류를 안전한 메시지로 표시한다', async () => {
    mocks.questions = ['y', 'temporary-key'];
    mocks.fetchProducts.mockRejectedValueOnce('failed');
    expect(await runSetup()).toBe(1);
  });
});
