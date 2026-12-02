/** Python 소유 창 회귀도 기본 CI 검사에 포함합니다. */
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
it('실제 브라우저 없이 Python 잠금·회수 회귀를 실행한다', () => {
  const output = execFileSync(
    'python3',
    [fileURLToPath(new URL('./test_oliveyoung_safari.py', import.meta.url))],
    { encoding: 'utf8', timeout: 15000, stdio: ['ignore', 'pipe', 'pipe'] },
  );
  expect(output).toBe('');
});

it('다른 작업의 잠금과 슬롯을 건드리지 않고 stop 소유권을 확인한다', () => {
  const output = execFileSync(
    'python3',
    [fileURLToPath(new URL('./test_safari_stop_ownership.py', import.meta.url))],
    { encoding: 'utf8', timeout: 15000, stdio: ['ignore', 'pipe', 'pipe'] },
  );
  expect(output).toBe('');
});

it('연결 회귀는 후보 helper 없이 성공으로 끝나지 않는다', () => {
  const env = { ...process.env };
  delete env.DAISO_SAFARI_HELPER_CANDIDATE;
  const result = spawnSync(
    'python3',
    [fileURLToPath(new URL('./test_safari_retirement_integration.py', import.meta.url))],
    { encoding: 'utf8', timeout: 15000, stdio: ['ignore', 'pipe', 'pipe'], env },
  );
  expect(result.error).toBeUndefined();
  expect(result.status).not.toBe(0);
  expect(result.stderr.includes('DAISO_SAFARI_HELPER_CANDIDATE is required')).toBe(true);
});

it('실제 LaunchAgent 없이 OY runtime 경로 preflight 회귀를 실행한다', () => {
  const output = execFileSync(
    'python3',
    [fileURLToPath(new URL('./test_oliveyoung_runtime_preflight.py', import.meta.url))],
    { encoding: 'utf8', timeout: 15000, stdio: ['ignore', 'pipe', 'pipe'] },
  );
  expect(output).toBe('');
});

it('개별 Safari 창의 전체 상한과 자원 거절을 검증한다', () => {
  expect(
    execFileSync(
      'python3',
      [fileURLToPath(new URL('./test_safari_window_leases.py', import.meta.url))],
      { encoding: 'utf8', timeout: 15000, stdio: ['ignore', 'pipe', 'pipe'] },
    ),
  ).toBe('');
});
