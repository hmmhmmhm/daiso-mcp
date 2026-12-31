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
vi.mock('../../src/utils/geocode.js', async (source) => ({
  ...(await source<typeof import('../../src/utils/geocode.js')>()),
  searchKakaoPlaces: mocks.kakao,
}));
vi.mock('../../src/services/places/client.js', () => ({ searchNaverLocalPlaces: mocks.naver }));
vi.mock('../../src/services/opinet/client.js', () => ({ fetchOpinetAveragePrices: mocks.oil }));
vi.mock('../../src/local/gs25SessionFile.js', () => ({ readLocalGs25Session: mocks.session }));
vi.mock('node:readline/promises', () => ({
  createInterface: ({ output }: { output: NodeJS.WritableStream }) => ({
    once: vi.fn(),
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
  expect(console.log).toHaveBeenCalledWith(expect.stringContaining('--source seoul'));
  expect(console.log).toHaveBeenCalledWith(expect.stringContaining('--region 서울'));
  mocks.answers = ['test-k', 'test-id', 'test-secret', 'test-o', '/tmp/private file'];
  mocks.kakao.mockResolvedValue([{ place_name: '강남역', x: '127.02', y: '37.5' }]);
  mocks.naver.mockResolvedValue({ places: [{ name: '카페' }] });
  mocks.oil.mockResolvedValue({ prices: [{ productCode: 'B027', price: 1500 }] });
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
  // umask가 077이어도 권한이 너무 열린 파일을 검사합니다.
  chmodSync(config('kakao.json'), 0o644);
  writeFileSync(config('naver.json'), '["id","secret"]', { mode: 0o600 });
  writeFileSync(config('gs25.json'), '["relative"]', { mode: 0o600 });
  writeFileSync(config('opinet.json'), '[]', { mode: 0o600 });
  await setupProvider('status');
  expect(console.log).toHaveBeenCalledWith('zyte: 파일 확인 필요 (daiso setup)');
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
  mocks.oil.mockResolvedValue({ prices: [{ productCode: 'B027', price: 1500 }] });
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

it('상태 확인은 잘못된 Zyte 환경변수와 파일 문제를 구별한다', async () => {
  vi.stubEnv('ZYTE_API_KEY', 'invalid key');
  expect(await setupProvider('status')).toBe(0);
  expect(console.log).toHaveBeenCalledWith('zyte: 환경변수 확인 필요 (ZYTE_API_KEY)');
  expect(JSON.stringify(vi.mocked(console.log).mock.calls)).not.toContain('invalid key');
});

it('JSON 상태에는 인증 출처와 충돌 여부만 포함하고 키나 파일 경로는 포함하지 않는다', async () => {
  mkdirSync(config(''), { recursive: true });
  writeFileSync(config('zyte-api-key'), 'test-zyte', { mode: 0o600 });
  writeFileSync(config('opinet.json'), '["test-opinet"]', { mode: 0o600 });
  vi.stubEnv('NAVER_CLIENT_ID', 'test-nav');
  vi.stubEnv('KAKAO_REST_API_KEY', 'bad key');
  vi.stubEnv('GS25_LOCAL_SESSION_FILE', '/private/session');
  vi.stubEnv('GS25_LOCAL_ACCESS_TOKEN', 'test-token');
  await setupProvider('status', true);
  const lines = vi.mocked(console.log).mock.calls;
  expect(lines).toHaveLength(1);
  const payload = lines[0][0];
  expect(JSON.parse(payload)).toEqual({
    mode: 'local',
    upstreamChecked: false,
    providers: {
      zyte: 'file',
      opinet: 'file',
      naver: 'incomplete',
      kakao: 'invalid_environment',
      gs25: 'conflict',
    },
  });
  expect(payload).not.toMatch(/test-|private|bad key/);
  expect(process.env.OPINET_API_KEY).toBeUndefined();
  vi.stubEnv('GS25_LOCAL_ACCESS_TOKEN', undefined);
  await setupProvider('status', true);
  expect(JSON.parse(lines[1][0]).providers.gs25).toBe('environment');
  vi.stubEnv('GS25_LOCAL_SESSION_FILE', 'relative');
  await setupProvider('status', true);
  expect(JSON.parse(lines[2][0]).providers.gs25).toBe('invalid_environment');
  vi.stubEnv('GS25_LOCAL_SESSION_FILE', undefined);
  vi.stubEnv('GS25_API_KEY', 'test-gs25-key');
  await setupProvider('status', true);
  expect(JSON.parse(lines[3][0]).providers.gs25).toBe('environment');
  expect(lines[3][0]).not.toContain('test-gs25-key');
  vi.stubEnv('GS25_API_KEY', 'test-gs25-key bad');
  await setupProvider('status', true);
  expect(JSON.parse(lines[4][0]).providers.gs25).toBe('invalid_environment');
  expect(lines[4][0]).not.toContain('test-gs25-key');
});


it('원본 응답에 쓸 수 있는 항목이 없으면 기존 설정을 보존한다', async () => {
  mkdirSync(config(''), { recursive: true });
  mocks.kakao.mockResolvedValue([{ place_name: '강남역' }, { x: '127', y: '37.5' }]);
  mocks.naver.mockResolvedValue({ places: [{ name: ' ' }] });
  mocks.oil.mockResolvedValue({
    prices: [
      { productCode: 'B027', price: null },
      { productCode: '', price: 1500 },
      { productCode: 'B034', price: 0 },
    ],
  });
  mocks.answers = ['new-k', 'new-id', 'new-secret', 'new-o'];
  for (const provider of ['kakao', 'naver', 'opinet']) {
    const path = config(provider + '.json');
    const saved = provider === 'naver' ? '["old-id","old-secret"]' : '["old-key"]';
    writeFileSync(path, saved, { mode: 0o600 });
    expect(await setupProvider(provider)).toBe(1);
    expect(readFileSync(path, 'utf8')).toBe(saved);
  }
  expect(mocks.answers).toEqual([]);
});
