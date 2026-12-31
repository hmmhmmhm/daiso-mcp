import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ZyteFailure } from '../../src/core/zyteFailure.js';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
  statSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
const mocks = vi.hoisted(() => ({
  questions: [] as string[],
  fetchProducts: vi.fn(),
  close: vi.fn(),
}));
vi.mock('node:readline/promises', () => ({
  createInterface: (options: { output: NodeJS.WritableStream }) => {
    const handlers: Record<string, () => void> = {};
    return {
      once: (name: string, callback: () => void) => {
        handlers[name] = callback;
      },
      question: async (_: string, { signal }: { signal: AbortSignal }) => {
        options.output.write('hidden');
        const answer = mocks.questions.shift();
        if (answer === '[close]' || answer === '[SIGINT]') {
          handlers[answer.slice(1, -1)]();
          signal.throwIfAborted();
        }
        return answer;
      },
      close: () => {
        handlers.close();
        mocks.close();
      },
    };
  },
}));
vi.mock('../../src/services/daiso/tools/searchProducts.js', () => ({
  fetchProducts: mocks.fetchProducts,
}));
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
  mocks.close.mockClear();
  mocks.fetchProducts.mockReset();
  mocks.fetchProducts.mockResolvedValue({ products: [{}] });
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
});
afterEach(() => {
  if (ttyIn) Object.defineProperty(process.stdin, 'isTTY', ttyIn);
  else Reflect.deleteProperty(process.stdin, 'isTTY');
  if (ttyOut) Object.defineProperty(process.stdout, 'isTTY', ttyOut);
  else Reflect.deleteProperty(process.stdout, 'isTTY');
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  rmSync(root, { recursive: true, force: true });
});
describe('첫 설정', () => {
  it('건너뛰면 직접 조회를 사용하고 파일을 만들지 않는다', async () => {
    mocks.questions = ['n'];
    expect(await runSetup()).toBe(0);
    expect(console.log).toHaveBeenCalledWith(expect.stringMatching(/세븐일레븐.*--source zyte.*비용/));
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
    try {
      expect(await runSetup()).toBe(1);
    } finally {
      Object.defineProperty(process, 'getuid', { value: original, configurable: true });
    }
  });
  it('저장 오류 시 임시 키 파일을 정리한다', async () => {
    mocks.questions = ['y', 'temporary-key'];
    mocks.fetchProducts.mockImplementationOnce(async () => {
      mkdirSync(zyteKeyPath(), { recursive: true });
      return { products: [{}] };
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

it.each(['[SIGINT]', '[close]'])(
  '입력 도중 취소해도 기존 키를 변경하지 않는다 %s',
  async (event) => {
    mkdirSync(dirname(zyteKeyPath()), { recursive: true });
    writeFileSync(zyteKeyPath(), 'original', { mode: 0o600 });
    mocks.questions = ['2', event];
    expect(await runSetup()).toBe(1);
    expect(mocks.close).toHaveBeenCalledTimes(2);
    expect(mocks.fetchProducts).not.toHaveBeenCalled();
    expect(readFileSync(zyteKeyPath(), 'utf8')).toBe('original');
  },
);

it('잘못된 설정은 명시적으로 교체할 때만 정상 키로 복구한다', async () => {
  mkdirSync(dirname(zyteKeyPath()), { recursive: true });
  writeFileSync(zyteKeyPath(), 'broken key', { mode: 0o600 });
  mocks.questions = ['n'];
  expect(await runSetup()).toBe(1);
  expect(mocks.fetchProducts).not.toHaveBeenCalled();
  expect(readFileSync(zyteKeyPath(), 'utf8')).toBe('broken key');
  mocks.questions = ['yes', 'new-key'];
  expect(await runSetup()).toBe(0);
  expect(mocks.fetchProducts).toHaveBeenCalledWith('수납박스', 1, 1, 'new-key');
  expect(readFileSync(zyteKeyPath(), 'utf8')).toBe('new-key');
  expect(statSync(zyteKeyPath()).mode & 0o777).toBe(0o600);
  expect(process.env.ZYTE_API_KEY).toBe('');
  mocks.questions = ['typo'];
  expect(await runSetup()).toBe(1);
  mocks.questions = ['N'];
  expect(await runSetup()).toBe(0);
  expect(mocks.fetchProducts).toHaveBeenCalledOnce();
});

it('환경변수 우선 사용을 알리고 효과가 없는 파일 변경을 막는다', async () => {
  vi.stubEnv('ZYTE_API_KEY', 'provided-key');
  mocks.questions = ['2'];
  expect(await runSetup()).toBe(1);
  expect(mocks.fetchProducts).not.toHaveBeenCalled();
  expect(existsSync(zyteKeyPath())).toBe(false);
  mocks.questions = ['1'];
  expect(await runSetup()).toBe(0);
  expect(mocks.fetchProducts).toHaveBeenCalledWith('수납박스', 1, 1, 'provided-key');
  vi.stubEnv('ZYTE_API_KEY', 'bad key');
  expect(await runSetup()).toBe(1);
  expect(mocks.fetchProducts).toHaveBeenCalledOnce();
  expect(JSON.stringify(vi.mocked(console.log).mock.calls)).not.toContain('provided-key');
});

it('같은 403이라도 조회 대상의 거절을 Zyte 키 교체 사유로 안내하지 않는다', async () => {
  mocks.questions = ['y', 'private-test'];
  mocks.fetchProducts.mockRejectedValueOnce(
    new ZyteFailure('ZYTE_DAISO_TARGET_FAILED', 'private-test', 403),
  );
  expect(await runSetup()).toBe(1);
  expect(existsSync(zyteKeyPath())).toBe(false);
  expect(console.error).toHaveBeenCalledWith(expect.stringContaining('다이소몰'));
  expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toMatch(/private-test|교체/);
});

it('상품이 비어 있는 결과는 연결 성공으로 간주하거나 저장하지 않는다', async () => {
  mocks.fetchProducts.mockResolvedValueOnce({ products: [] });
  mocks.questions = ['y', 'empty-results'];
  expect(await runSetup()).toBe(1);
  expect(existsSync(zyteKeyPath())).toBe(false);
  expect(console.error).toHaveBeenCalledWith(expect.stringContaining('비어 있어'));
});

it.each([
  ['HTTP 401', '인증'],
  ['HTTP 429', '한도'],
  ['Zyte 대상 응답 실패: HTTP 401', '다이소몰'],
  ['Zyte 대상 응답 실패: HTTP 403', '다이소몰'],
  ['Zyte 대상 응답 실패: HTTP 429', '다이소몰'],
  ['다이소 원본의 상품 검색 결과를 확인하지 못했습니다.', '다이소몰'],
  ['요청 시간이 초과', '시간이 초과'],
  ['unknown', '네트워크'],
])('오류 본문은 출력하지 않고 조치 방법만 표시한다 %s', async (message, hint) => {
  mocks.questions = ['y', 'private-test'];
  mocks.fetchProducts.mockRejectedValueOnce(new Error(message + ' private-test'));
  expect(await runSetup()).toBe(1);
  expect(console.error).toHaveBeenCalledWith(expect.stringContaining(hint));
  expect(
    JSON.stringify([
      vi.mocked(console.log).mock.calls,
      vi.mocked(console.error).mock.calls,
      vi.mocked(process.stdout.write).mock.calls,
    ]),
  ).not.toContain('private-test');
  expect(process.env.ZYTE_API_KEY).toBe('');
});
