import { execFileSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { loadZyteKey, validZyteKey, zyteKeyPath } from '../../src/local/zyteKey.js';
import { readPrivateText, writePrivateText } from '../../src/local/privateFile.js';
import { readLocalGs25Session } from '../../src/local/gs25SessionFile.js';
import { setLocalSearchKeyLoader, fetchDaisoJson } from '../../src/services/daiso/client.js';
import { fetchProducts } from '../../src/services/daiso/tools/searchProducts.js';

let root: string;
let dir: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'daiso-private-'));
  dir = join(root, '.config', 'daiso');
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  vi.stubEnv('HOME', root);
  vi.stubEnv('ZYTE_API_KEY', undefined);
});
afterEach(() => {
  setLocalSearchKeyLoader();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  rmSync(root, { recursive: true, force: true });
});

it('키 파일을 검색 시점에만 읽고 다른 요청과 새 키 확인을 막지 않는다', async () => {
  writePrivateText(zyteKeyPath(), 'bad key');
  const read = vi.fn(loadZyteKey);
  setLocalSearchKeyLoader(read);
  const fetch = vi.fn(async (url: string) => {
    if (url === 'https://api.zyte.com/v1/extract') {
      return Response.json({
        statusCode: 200,
        httpResponseBody: Buffer.from(
          JSON.stringify({
            resultSet: { result: [{ totalSize: 0, resultDocuments: [] }] },
          }),
        ).toString('base64'),
      });
    }
    return Response.json({ ok: true });
  });
  vi.stubGlobal('fetch', fetch);
  await expect(fetchDaisoJson('https://example.test/data')).resolves.toEqual({ ok: true });
  await fetchProducts('상품', 1, 1, 'check-only');
  expect(read).not.toHaveBeenCalled();
  await expect(fetchProducts('상품')).rejects.toThrow('daiso setup');
  expect(fetch).toHaveBeenCalledTimes(2);
  writePrivateText(zyteKeyPath(), 'corrected');
  await fetchProducts('상품');
  expect(read).toHaveBeenCalledTimes(2);
  expect(fetch).toHaveBeenLastCalledWith(
    'https://api.zyte.com/v1/extract',
    expect.objectContaining({
      redirect: 'manual',
      headers: expect.objectContaining({
        Authorization: 'Basic ' + Buffer.from('corrected:').toString('base64'),
      }),
    }),
  );
  expect(process.env.ZYTE_API_KEY).toBeUndefined();
});

it.each([
  null,
  {},
  { statusCode: 'private-test' },
  { statusCode: 99 },
  { statusCode: 600 },
  { statusCode: 199.5 },
  { statusCode: 200, httpResponseBody: 17 },
  { statusCode: 200, httpResponseBody: '' },
])('비정상적인 Zyte 응답은 내부 데이터를 오류에 복사하지 않는다 %#', async (value) => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json(value)));
  await expect(fetchProducts('검색', 1, 1, 'test-only')).rejects.toThrow(
    /^Zyte 대상 응답 실패: HTTP (확인 불가|200)$/,
  );
});

it('권한이 열린 폴더와 링크를 통한 파일 덮어쓰기를 거절한다', () => {
  chmodSync(dir, 0o777);
  expect(() => writePrivateText(zyteKeyPath(), 'test')).toThrow('설정 폴더');
  chmodSync(dir, 0o700);
  const original = join(root, 'original');
  writeFileSync(original, 'previous', { mode: 0o600 });
  symlinkSync(original, zyteKeyPath());
  expect(() => writePrivateText(zyteKeyPath(), 'test')).toThrow('일반 파일');
  expect(readFileSync(original, 'utf8')).toBe('previous');
  expect(readdirSync(dir)).toEqual(['zyte-api-key']);
});

it('파일 크기 상한과 API 키 형식을 검사한다', () => {
  expect(readPrivateText(zyteKeyPath(), 1024)).toBeUndefined();
  expect(existsSync(zyteKeyPath())).toBe(false);
  writePrivateText(zyteKeyPath(), 'a'.repeat(1025));
  expect(() => loadZyteKey()).toThrow('비공개');
  expect(validZyteKey('ab:c')).toBe(false);
  expect(validZyteKey('ab\u0000cd')).toBe(false);
  expect(validZyteKey('a'.repeat(1025))).toBe(false);
  expect(validZyteKey('a'.repeat(1024))).toBe(true);
});

it.skipIf(process.platform === 'win32')(
  '입력 파이프를 키 또는 세션으로 열어도 쓰기 대기 없이 거절한다',
  async () => {
    execFileSync('mkfifo', [zyteKeyPath()]);
    expect(() => loadZyteKey()).toThrow('비공개');
    await expect(readLocalGs25Session(zyteKeyPath())).rejects.toThrow('세션 파일');
  },
);
