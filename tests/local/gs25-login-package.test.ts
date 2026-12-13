import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { request } from 'node:http';
import { expect, it } from 'vitest';
import { readLocalGs25Session } from '../../src/local/gs25SessionFile.js';

it('packages the GS25 local login reference and syntactically valid helper scripts', () => {
  const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { files: string[] };
  expect(pkg.files).toContain('auth/gs25');
  expect(pkg.files).toContain('docs/gs25-auth-login-guide.md');
  expect(pkg.files).toContain('docs/gs25-auth-recovery-reference.md');
  for (const file of ['auth/gs25/start.py', 'auth/gs25/capture.py']) {
    const result = spawnSync('python3', ['-c', 'import ast, pathlib, sys; ast.parse(pathlib.Path(sys.argv[1]).read_text())', resolve(file)], { encoding: 'utf8' });
    expect(result.status).toBe(0);
  }
});

it.skipIf(process.platform === 'win32')('only accepts its intended local start request', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'gs25-login-test-'));
  const blockNetwork = `
import sys, urllib.request
def blocked(*args, **kwargs):
    with open('blocked.calls', 'a') as f: f.write('x')
    raise RuntimeError('network blocked')
urllib.request.urlopen = blocked
exec(compile(open(sys.argv[1]).read(), sys.argv[1], 'exec'))
`;
  const child = spawn('python3', ['-c', blockNetwork, resolve('auth/gs25/start.py')], { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'] });
  const closed = new Promise<void>((resolveClose) => child.once('close', () => resolveClose()));
  try {
    const line = await new Promise<string>((resolveLine, reject) => {
      const timer = setTimeout(() => reject(new Error('local server did not start')), 5000);
      child.stdout.once('data', (chunk: Buffer) => { clearTimeout(timer); resolveLine(chunk.toString('utf8')); });
      child.once('error', (error) => { clearTimeout(timer); reject(error); });
    });
    const { url } = JSON.parse(line) as { url: string };
    const parsed = new URL(url);
    expect(parsed.hostname).toBe('127.0.0.1');
    expect(parsed.pathname).toMatch(/^\/start\/[A-Za-z0-9_-]{40,}$/);
    expect((await fetch(new URL('/wrong', parsed))).status).toBe(404);
    expect((await fetch(new URL('/start', parsed))).status).toBe(404);
    const invalidHostStatus = await new Promise<number | undefined>((resolveStatus, reject) => {
      const req = request(url, { headers: { host: 'invalid.local' } }, (response) => { response.resume(); resolveStatus(response.statusCode); });
      req.on('error', reject);
      req.end();
    });
    expect(invalidHostStatus).toBe(404);
    expect((await fetch(url, { redirect: 'manual' })).status).toBe(502);
    expect((await fetch(url, { redirect: 'manual' })).status).toBe(502);
    expect(readFileSync(join(dir, 'blocked.calls'), 'utf8')).toBe('x');
    expect(existsSync(join(dir, 'ticket.private.json'))).toBe(true);
  } finally {
    child.kill('SIGTERM');
    await closed;
    rmSync(dir, { recursive: true, force: true });
  }
}, 10000);

it.skipIf(process.platform === 'win32')('never requests a second ticket when the start page is reopened', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'gs25-login-test-'));
  const fakeUpstream = `
import sys, urllib.request
class FakeResponse:
    status = 200
    def __enter__(self): return self
    def __exit__(self, *args): pass
    def read(self, limit): return b'{"resultCode":"0000","ticket":"dummy"}'
def fake(*args, **kwargs):
    with open('fake-upstream.calls', 'a') as f: f.write('x')
    return FakeResponse()
urllib.request.urlopen = fake
exec(compile(open(sys.argv[1]).read(), sys.argv[1], 'exec'))
`;
  const child = spawn('python3', ['-c', fakeUpstream, resolve('auth/gs25/start.py')], { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'] });
  const closed = new Promise<void>((resolveClose) => child.once('close', () => resolveClose()));
  try {
    const line = await new Promise<string>((resolveLine, reject) => {
      const timer = setTimeout(() => reject(new Error('local server did not start')), 5000);
      child.stdout.once('data', (chunk: Buffer) => { clearTimeout(timer); resolveLine(chunk.toString('utf8')); });
      child.once('error', (error) => { clearTimeout(timer); reject(error); });
    });
    const { url } = JSON.parse(line) as { url: string };
    const first = await fetch(url, { redirect: 'manual' });
    expect(first.status).toBe(302);
    expect(first.headers.get('referrer-policy')).toBe('no-referrer');
    expect((await fetch(url, { redirect: 'manual' })).status).toBe(502);
    expect(readFileSync(join(dir, 'fake-upstream.calls'), 'utf8')).toBe('x');
  } finally {
    child.kill('SIGTERM');
    await closed;
    rmSync(dir, { recursive: true, force: true });
  }
}, 10000);

it.skipIf(process.platform === 'win32')('refuses to start login in a nonprivate directory', () => {
  const dir = mkdtempSync(join(tmpdir(), 'gs25-login-test-'));
  try {
    chmodSync(dir, 0o755);
    for (const script of ['start.py', 'capture.py']) {
      const result = spawnSync('python3', [resolve('auth/gs25', script)], { cwd: dir, encoding: 'utf8', timeout: 5000 });
      expect(result.status).not.toBe(0);
      expect(result.stdout).not.toContain('127.0.0.1');
      expect(result.stderr).toContain('비공개 작업 폴더');
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it.skipIf(process.platform === 'win32')('stores a valid simulated callback privately and never overwrites it', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'gs25-capture-test-'));
  const token = `e30.${Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url')}.sig`;
  const callback = new URL('https://b2c-bff.woodongs.com/api/bff/v4/grmHub/authReturn');
  for (const [key, value] of Object.entries({ result: 'Y', resultCode: '0000', token, refresh: token })) callback.searchParams.set(key, value);
  const browser = join(dir, 'agent-browser');
  const session = join(dir, 'session.private.json');
  try {
    writeFileSync(join(dir, 'ticket.private.json'), JSON.stringify({ deviceId: 'dummy-device' }), { mode: 0o600 });
    writeFileSync(browser, `#!/bin/sh\nprintf '%s\\n' '${callback}'\n`, { mode: 0o700 });
    const options = { cwd: dir, encoding: 'utf8' as const, timeout: 5000, env: { ...process.env, PATH: `${dir}:${process.env.PATH ?? ''}` } };
    const first = spawnSync('python3', [resolve('auth/gs25/capture.py')], options);
    expect(first.status).toBe(0);
    expect(first.stdout).not.toContain(token);
    expect(first.stdout).not.toContain(callback.toString());
    expect(JSON.parse(first.stdout)).toMatchObject({ authenticated: true, sessionSaved: true });
    expect(statSync(session).mode & 0o777).toBe(0o600);
    const saved = readFileSync(session, 'utf8');
    expect(JSON.parse(saved)).toEqual({ accessToken: token, refreshToken: token, deviceId: 'dummy-device' });
    expect(await readLocalGs25Session(session)).toEqual({ accessToken: token, deviceId: 'dummy-device' });
    const second = spawnSync('python3', [resolve('auth/gs25/capture.py')], options);
    expect(second.status).not.toBe(0);
    expect(readFileSync(session, 'utf8')).toBe(saved);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it.skipIf(process.platform === 'win32')('does not save a session for an untrusted callback host', () => {
  const dir = mkdtempSync(join(tmpdir(), 'gs25-capture-test-'));
  try {
    writeFileSync(join(dir, 'ticket.private.json'), JSON.stringify({ deviceId: 'dummy-device' }), { mode: 0o600 });
    writeFileSync(join(dir, 'agent-browser'), "#!/bin/sh\nprintf '%s\\n' 'https://example.invalid/callback'\n", { mode: 0o700 });
    const result = spawnSync('python3', [resolve('auth/gs25/capture.py')], { cwd: dir, encoding: 'utf8', timeout: 5000, env: { ...process.env, PATH: `${dir}:${process.env.PATH ?? ''}` } });
    expect(result.status).not.toBe(0);
    expect(existsSync(join(dir, 'session.private.json'))).toBe(false);
    expect(result.stdout).not.toContain('example.invalid');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it.skipIf(process.platform === 'win32')('does not save a session whose access token is about to expire', () => {
  const dir = mkdtempSync(join(tmpdir(), 'gs25-capture-test-'));
  const token = `e30.${Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 30 })).toString('base64url')}.sig`;
  const callback = new URL('https://b2c-bff.woodongs.com/api/bff/v4/grmHub/authReturn');
  for (const [key, value] of Object.entries({ result: 'Y', resultCode: '0000', token, refresh: token })) callback.searchParams.set(key, value);
  try {
    writeFileSync(join(dir, 'ticket.private.json'), JSON.stringify({ deviceId: 'dummy-device' }), { mode: 0o600 });
    writeFileSync(join(dir, 'agent-browser'), `#!/bin/sh\nprintf '%s\\n' '${callback}'\n`, { mode: 0o700 });
    const result = spawnSync('python3', [resolve('auth/gs25/capture.py')], { cwd: dir, encoding: 'utf8', timeout: 5000, env: { ...process.env, PATH: `${dir}:${process.env.PATH ?? ''}` } });
    expect(result.status).not.toBe(0);
    expect(existsSync(join(dir, 'session.private.json'))).toBe(false);
    expect(result.stdout).not.toContain(token);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
