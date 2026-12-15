import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { buildDiscoveryAssets } from '../../src/pages/discovery.js';
import { WEB_READ_RULE } from '../../src/pages/agentStart.js';

it('공식 첫 화면은 연결 설정과 복구 규칙보다 웹 실행 입구를 먼저 제공한다', () => {
  const html = buildDiscoveryAssets({ services: [], tools: [] })['discovery.html'];
  const section = html.match(/<section id="web-start">([\s\S]*?)<\/section>/)?.[0];
  expect(section).toBeDefined();
  expect(section).toContain('href="/browse/quick"');
  expect(html.indexOf(section!)).toBeLessThan(html.indexOf(WEB_READ_RULE));
  expect(html.indexOf(section!)).toBeLessThan(html.indexOf('Streamable HTTP'));
});

it('로컬 전환 안내를 먼저 표시하고 기존 원격 버전 안내를 보존한다', () => {
  const readme = readFileSync('README.md', 'utf8');
  const notice = readme.split('<div')[0];
  expect(notice).toMatch(/^# DAISO MCP\n\n> \[!IMPORTANT\]/);
  expect(notice).toContain('공개 원격 MCP 서비스');
  expect(notice).toContain('서비스 운영 종료');
  expect(notice).toContain('docs/local-cli-migration.md');
  expect(notice).toContain('#로컬에서-시작하기');
  expect(notice).toContain('npm install -g daiso@2');
  expect(notice).toContain('assets/public-mcp-retirement.png');
  expect(readme.indexOf('node dist/bin.js mcp --stdio')).toBeLessThan(readme.indexOf('<details>'));
  const visible = readme.slice(0, readme.indexOf('<details>'));
  const first = [...visible.matchAll(/\*\*\[([^\]]+)\]\(([^)]+)\)/g)][0];
  expect(first?.[1]).toBe('로컬 CLI·MCP 시작');
  expect(first?.[2]).toBe('docs/local-cli-migration.md');
  expect(visible).toContain('assets/daiso-mcp-services.png');
  expect(visible).toContain('#원격-mcp로-바로-시작하기');
  expect(readme.indexOf('## 로컬에서 시작하기')).toBeLessThan(
    readme.indexOf('## 기존 원격 MCP 연결 정보'),
  );
  expect(visible).toContain('로컬 원본 조회의 정상 여부를 나타내지는 않습니다');
  expect(readme).toContain('이전 공개 서버용 AI 에이전트 안내');
  expect(visible).toContain('node dist/bin.js products 수납박스 --json');
});
