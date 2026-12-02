const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const spawn = require('cross-spawn');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'daiso-security-probe-'));
try {
  const version = spawn.sync('npm', ['--version'], { cwd: dir, timeout: 10000, encoding: 'utf8' });
  assert.equal(version.status, 0);
  fs.writeFileSync(path.join(dir, 'parent.cmd'), '@echo off\r\ncall "%~dp0child.cmd" %*\r\n');
  fs.writeFileSync(path.join(dir, 'child.cmd'), '@echo off\r\necho REACHED\r\n');
  const result = spawn.sync(path.join(dir, 'parent.cmd'), ['" & echo injected > sentinel.txt & "'], {
    cwd: dir, timeout: 10000, encoding: 'utf8',
  });
  assert.ok(result.error === undefined || result.error === null);
  assert.equal(result.status, 0);
  assert.match(result.stdout, /REACHED/);
  assert.equal(fs.existsSync(path.join(dir, 'sentinel.txt')), false);
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
