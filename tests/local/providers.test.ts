import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { loadProviders, setupProvider } from '../../src/local/providers.js';

const mocks = vi.hoisted(() => ({
  answers: [] as string[],
  kakao: vi.fn(),
  naver: vi.fn(),
  oil: vi.fn(),
  session: vi.fn(),
}));
vi.mock('../../src/utils/geocode.js', () => ({ searchKakaoPlaces: mocks.kakao }));
vi.mock('../../src/services/places/client.js', () => ({ searchNaverLocalPlaces: mocks.naver }));
vi.mock('../../src/services/opinet/client.js', () => ({ fetchOpinetAveragePrices: mocks.oil }));
vi.mock('../../src/local/gs25SessionFile.js', () => ({ readLocalGs25Session: mocks.session }));
vi.mock('node:readline/promises', () => ({
  createInterface: ({ output }: { output: NodeJS.WritableStream }) => ({
    question: async () => {
      output.write('never-echo');
      return mocks.answers.shift();
    },
    close: vi.fn(),
  }),
}));
let root: string;
let original: PropertyDescriptor | undefined;
let out: PropertyDescriptor | undefined;
function config(name: string) {
  return join(root, '.config', 'daiso', name);
}
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'daiso-config-'));
  vi.stubEnv('HOME', root);
  for (const key of [
    'ZYTE_API_KEY',
    'KAKAO_REST_API_KEY',
    'NAVER_CLIENT_ID',
    'NAVER_CLIENT_SECRET',
    'OPINET_API_KEY',
    'GS25_LOCAL_SESSION_FILE',
    'GS25_LOCAL_ACCESS_TOKEN',
    'GS25_LOCAL_DEVICE_ID',
    'GS25_API_KEY',
  ])
    vi.stubEnv(key, undefined);
  original = Object.getOwnPropertyDescriptor(process.stdin, 'isTTY');
  out = Object.getOwnPropertyDescriptor(process.stdout, 'isTTY');
  Object.defineProperty(process.stdin, 'isTTY', { value: true, configurable: true });
  Object.defineProperty(process.stdout, 'isTTY', { value: true, configurable: true });
  vi.spyOn(process.stdout, 'write').mockReturnValue(true);
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  mocks.answers = [];
});
afterEach(() => {
  if (original) Object.defineProperty(process.stdin, 'isTTY', original);
  else Reflect.deleteProperty(process.stdin, 'isTTY');
  if (out) Object.defineProperty(process.stdout, 'isTTY', out);
  else Reflect.deleteProperty(process.stdout, 'isTTY');
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});
it('확인 뒤 원자 저장하고 값 없이 상태를 보여준다', async () => {
  expect(await setupProvider('status')).toBe(0);
  mocks.answers = ['test-k', 'test-id', 'test-secret', 'test-o', '/tmp/private file'];
  mocks.kakao.mockResolvedValue([{}]);
  mocks.naver.mockResolvedValue({ count: 1 });
  mocks.oil.mockResolvedValue({ count: 1 });
  mocks.session.mockResolvedValue({ deviceId: 'test-device' });
  for (const name of ['kakao', 'naver', 'opinet', 'gs25']) {
    expect(await setupProvider(name)).toBe(0);
    expect(statSync(config(name + '.json')).mode & 0o777).toBe(0o600);
  }
  vi.stubEnv('ZYTE_API_KEY', 'test-z');
  await setupProvider('status');
  expect(process.env.NAVER_CLIENT_ID).toBeUndefined();
  loadProviders();
  expect(process.env.NAVER_CLIENT_SECRET).toBe('test-secret');
  expect(process.env.GS25_LOCAL_SESSION_FILE).toBe('/tmp/private file');
  expect(JSON.stringify(vi.mocked(console.log).mock.calls)).not.toContain('test-');
  expect(JSON.stringify(vi.mocked(process.stdout.write).mock.calls)).not.toContain('never-echo');
  await setupProvider('status');
  expect(await setupProvider('gs25')).toBe(1);
});
it('잘못된 설정, 불완전한 쌍과 환경변수 우선을 구분한다', async () => {
  mkdirSync(config(''), { recursive: true });
  writeFileSync(config('zyte-api-key'), 'bad key', { mode: 0o600 });
  writeFileSync(config('kakao.json'), '["test"]', { mode: 0o644 });
  writeFileSync(config('naver.json'), '["id","secret"]', { mode: 0o600 });
  writeFileSync(config('gs25.json'), '["relative"]', { mode: 0o600 });
  writeFileSync(config('opinet.json'), '[]', { mode: 0o600 });
  await setupProvider('status');
  expect(console.log).toHaveBeenCalledWith('zyte: 파일 확인 필요');
  vi.stubEnv('NAVER_CLIENT_ID', 'other');
  vi.stubEnv('GS25_LOCAL_ACCESS_TOKEN', 'token');
  loadProviders();
  expect(process.env.NAVER_CLIENT_SECRET).toBeUndefined();
  expect(process.env.KAKAO_REST_API_KEY).toBeUndefined();
  vi.stubEnv('GS25_LOCAL_DEVICE_ID', 'device');
  loadProviders(true);
  vi.stubEnv('GS25_LOCAL_ACCESS_TOKEN', undefined);
  loadProviders(true);
  vi.stubEnv('GS25_API_KEY', 'provided');
  loadProviders();
  chmodSync(config('kakao.json'), 0o600);
  mocks.kakao.mockResolvedValue([]);
  mocks.answers = ['no-match', 'bad key', ''];
  for (let i = 0; i < 3; i++) expect(await setupProvider('kakao')).toBe(1);
  expect(readFileSync(config('kakao.json'), 'utf8')).toBe('["test"]');
});
it('저장 실패와 지원하지 않는 입력을 안전하게 처리한다', async () => {
  mkdirSync(config('opinet.json'), { recursive: true });
  mocks.answers = ['do-not-log'];
  mocks.oil.mockResolvedValue({ count: 1 });
  expect(await setupProvider('opinet')).toBe(1);
  expect(await setupProvider('__proto__')).toBe(1);
  Object.defineProperty(process.stdin, 'isTTY', { value: false, configurable: true });
  expect(await setupProvider('kakao')).toBe(1);
  const getuid = process.getuid;
  Object.defineProperty(process, 'getuid', { value: undefined, configurable: true });
  try {
    loadProviders();
  } finally {
    Object.defineProperty(process, 'getuid', { value: getuid, configurable: true });
  }
  expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain('do-not-log');
});
