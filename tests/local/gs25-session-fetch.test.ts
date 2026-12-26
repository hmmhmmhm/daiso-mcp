import { afterEach, describe, expect, it, vi } from 'vitest';
import { createLocalGs25SessionFetch, localGs25SessionFromEnvironment } from '../../src/local/gs25SessionFetch.js';
import { chmod, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readLocalGs25Session } from '../../src/local/gs25SessionFile.js';

afterEach(() => vi.unstubAllEnvs());
const validToken = `e30.${Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url')}.sig`;

describe('local GS25 session fetch', () => {
  it('sends explicit session credentials only to the fixed stock endpoint without redirects', async () => {
    const upstream = vi.fn().mockResolvedValue(Response.json({ stores: [] }));
    const fetcher = createLocalGs25SessionFetch(validToken, 'local-device', upstream);
    const response = await fetcher('https://b2c-bff.woodongs.com/api/bff/v2/store/stock?serviceCode=01');
    expect(response.status).toBe(200);
    const [url, init] = upstream.mock.calls[0];
    expect(new URL(String(url)).hostname).toBe('b2c-bff.woodongs.com');
    expect(init.redirect).toBe('manual');
    const headers = new Headers(init.headers);
    expect(headers.get('authorization')).toBe(`Bearer ${validToken}`);
    expect(headers.get('appinfo_device_id')).toBe('local-device');
    expect(headers.has('api-key')).toBe(false);
  });

  it.each([
    'https://example.com/api/bff/v2/store/stock',
    'https://b2c-bff.woodongs.com/other',
    'https://user@b2c-bff.woodongs.com/api/bff/v2/store/stock',
  ])('refuses to send credentials to %s', async (url) => {
    const upstream = vi.fn();
    const fetcher = createLocalGs25SessionFetch(validToken, 'local-device', upstream);
    await expect(fetcher(url)).rejects.toThrow();
    expect(upstream).not.toHaveBeenCalled();
  });

  it('refuses invalid or incomplete credentials and unsafe methods', async () => {
    const upstream = vi.fn();
    expect(() => createLocalGs25SessionFetch('', 'local-device', upstream)).toThrow();
    expect(() => createLocalGs25SessionFetch(validToken, 'bad\ndevice', upstream)).toThrow();
    const fetcher = createLocalGs25SessionFetch(validToken, 'local-device', upstream);
    await expect(fetcher('https://b2c-bff.woodongs.com/api/bff/v2/store/stock', { method: 'POST' })).rejects.toThrow();
    expect(upstream).not.toHaveBeenCalled();
  });

  it('rejects an expired explicit access token before any network request', () => {
    const upstream = vi.fn();
    const expired = `e30.${Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) - 1 })).toString('base64url')}.sig`;
    expect(() => createLocalGs25SessionFetch(expired, 'local-device', upstream)).toThrow('만료됐거나 만료까지 1분 이하');
    expect(upstream).not.toHaveBeenCalled();
  });

  it.each([
    'invalid',
    `${'a'.repeat(8200)}.e30.sig`,
    'e30.eA.sig',
    'e30.bnVsbA.sig',
    'e30.e30.sig',
    `e30.${Buffer.from(JSON.stringify({ exp: 'invalid' })).toString('base64url')}.sig`,
    `e30.${Buffer.from('{"exp":1e999}').toString('base64url')}.sig`,
  ])('rejects a malformed or unusable token before network access', (token) => {
    const upstream = vi.fn();
    expect(() => createLocalGs25SessionFetch(token, 'local-device', upstream)).toThrow('로컬 GS25 세션 설정이 올바르지 않습니다');
    expect(upstream).not.toHaveBeenCalled();
  });

  it.each([
    [undefined, 'local-device'],
    [validToken, undefined],
  ])('rejects a missing session field before sending a request', async (token, device) => {
    vi.stubEnv('GS25_LOCAL_ACCESS_TOKEN', token);
    vi.stubEnv('GS25_LOCAL_DEVICE_ID', device);
    const fetcher = localGs25SessionFromEnvironment();
    expect(fetcher).toBeDefined();
    await expect(fetcher!('https://b2c-bff.woodongs.com/api/bff/v2/store/stock')).rejects.toThrow('로컬 GS25 세션 설정이 올바르지 않습니다');
  });

  it.skipIf(process.platform === 'win32')('reads an explicitly configured private session without changing it', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'gs25-local-test-'));
    const file = join(dir, 'session.json');
    const token = `e30.${Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url')}.sig`;
    const raw = JSON.stringify({ accessToken: token, refreshToken: 'unused-secret', deviceId: 'local-device' });
    await writeFile(file, raw, { mode: 0o600 });
    vi.stubEnv('GS25_LOCAL_SESSION_FILE', file);
    vi.stubEnv('GS25_LOCAL_ACCESS_TOKEN', undefined);
    vi.stubEnv('GS25_LOCAL_DEVICE_ID', undefined);
    const upstream = vi.fn().mockResolvedValue(Response.json({ stores: [] }));
    vi.stubGlobal('fetch', upstream);
    try {
      const fetcher = localGs25SessionFromEnvironment();
      expect((await fetcher!('https://b2c-bff.woodongs.com/api/bff/v2/store/stock')).status).toBe(200);
      expect(new Headers(upstream.mock.calls[0][1].headers).get('authorization')).toBe(`Bearer ${token}`);
      expect(await readFile(file, 'utf8')).toBe(raw);
    } finally {
      vi.unstubAllGlobals();
      await rm(dir, { recursive: true, force: true });
    }
  });

  it.skipIf(process.platform === 'win32')('rejects insecure files, symbolic links and conflicting session configuration', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'gs25-local-test-'));
    const file = join(dir, 'session.json');
    const link = join(dir, 'link.json');
    await writeFile(file, '{}', { mode: 0o600 });
    await symlink(file, link);
    vi.stubEnv('GS25_LOCAL_ACCESS_TOKEN', undefined);
    vi.stubEnv('GS25_LOCAL_DEVICE_ID', undefined);
    const upstream = vi.fn();
    vi.stubGlobal('fetch', upstream);
    try {
      vi.stubEnv('GS25_LOCAL_SESSION_FILE', link);
      await expect(localGs25SessionFromEnvironment()!('https://b2c-bff.woodongs.com/api/bff/v2/store/stock')).rejects.toThrow();
      await chmod(file, 0o644);
      vi.stubEnv('GS25_LOCAL_SESSION_FILE', file);
      await expect(localGs25SessionFromEnvironment()!('https://b2c-bff.woodongs.com/api/bff/v2/store/stock')).rejects.toThrow();
      vi.stubEnv('GS25_LOCAL_ACCESS_TOKEN', validToken);
      await expect(localGs25SessionFromEnvironment()!('https://b2c-bff.woodongs.com/api/bff/v2/store/stock')).rejects.toThrow();
      expect(upstream).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
      await rm(dir, { recursive: true, force: true });
    }
  });

  it.skipIf(process.platform === 'win32')('rejects expired sessions and malformed private files without network access', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'gs25-local-test-'));
    const file = join(dir, 'session.json');
    const expired = `e30.${Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) - 1 })).toString('base64url')}.sig`;
    const upstream = vi.fn();
    vi.stubGlobal('fetch', upstream);
    vi.stubEnv('GS25_LOCAL_SESSION_FILE', file);
    vi.stubEnv('GS25_LOCAL_ACCESS_TOKEN', undefined);
    vi.stubEnv('GS25_LOCAL_DEVICE_ID', undefined);
    try {
      await writeFile(file, JSON.stringify({ accessToken: expired, deviceId: 'device' }), { mode: 0o600 });
      await expect(localGs25SessionFromEnvironment()!('https://b2c-bff.woodongs.com/api/bff/v2/store/stock')).rejects.toMatchObject({ code: 'GS25_LOCAL_SESSION_EXPIRED', retryable: false });
      for (const content of ['{', JSON.stringify({ accessToken: 'bad', deviceId: 'device' }), '{}']) {
        await writeFile(file, content, { mode: 0o600 });
        await expect(localGs25SessionFromEnvironment()!('https://b2c-bff.woodongs.com/api/bff/v2/store/stock')).rejects.toThrow('로컬 GS25 세션 파일을 사용할 수 없습니다');
      }
      expect(upstream).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('rejects a relative session path without trying to access it', async () => {
    await expect(readLocalGs25Session('relative/session.json')).rejects.toThrow('로컬 GS25 세션 파일을 사용할 수 없습니다');
  });

});
