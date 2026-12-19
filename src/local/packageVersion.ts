import { readFileSync } from 'node:fs';
import { URL } from 'node:url';

/** src/와 dist/ 양쪽에서 현재 실행 중인 패키지 버전을 읽습니다. */
export function packageVersion(): string {
  const raw = readFileSync(new URL('../../package.json', import.meta.url), 'utf8');
  return (JSON.parse(raw) as { version: string }).version;
}
