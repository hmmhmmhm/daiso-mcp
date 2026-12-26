import { execFileSync } from 'node:child_process';
import { expect, it } from 'vitest';

// 새 macOS 실행기에서는 시스템 Python이 첫 모듈을 준비하는 데 수 초가 걸릴 수 있습니다.
it.skipIf(process.platform === 'win32')(
  'Mac 운영 도구는 개인 파일과 안전한 상태만 관리한다',
  () => {
    const output = execFileSync(
      process.platform === 'darwin' ? '/usr/bin/python3' : 'python3',
      ['tests/scripts/fixtures/macos_ops_tests.py'],
      { encoding: 'utf8', timeout: 15_000 },
    );
    expect(output).toBe('');
  },
  20_000,
);
