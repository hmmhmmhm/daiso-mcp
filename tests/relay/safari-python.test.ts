/** Python 소유 창 회귀도 기본 CI 검사에 포함합니다. */
import { execFileSync } from 'node:child_process';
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
