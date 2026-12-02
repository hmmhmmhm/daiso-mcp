/**
 * 저장소 운영 설정 회귀 테스트
 */

import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const setupNodeWorkflows = [
  'ci.yml',
  'coverage.yml',
  'deploy.yml',
  'external-smoke.yml',
  'npm-publish.yml',
  'sync-worker-secrets.yml',
  'workers-invocations-chart.yml',
];

function readText(path: string): string {
  return readFileSync(path, 'utf8').replaceAll('\r\n', '\n');
}

describe('repository maintenance configuration', () => {
  it('Node 엔진 범위는 Wrangler가 요구하는 버전과 일치한다', () => {
    const pkg = JSON.parse(readText('package.json')) as { engines?: { node?: string } };

    expect(pkg.engines?.node).toBe('>=22');
  });

  it('.nvmrc는 현재 LTS를 사용한다', () => {
    expect(readText('.nvmrc').trim()).toBe('24');
  });

  it('기여 가이드는 Node.js 24를 개발 버전으로 안내한다', () => {
    expect(readText('CONTRIBUTING.md')).toContain('- Node.js: `24.x`');
  });

  it('기여 가이드는 Node.js 24에 포함된 npm 11을 안내한다', () => {
    expect(readText('CONTRIBUTING.md')).toContain('- npm: `11.x`');
  });

  it('기여 가이드의 Node.js 버전은 .nvmrc와 일치한다', () => {
    const contributing = readText('CONTRIBUTING.md');
    const nodeVersion = contributing.match(/^- Node\.js: `(\d+)\.x`/m)?.[1];

    expect(nodeVersion).toBe(readText('.nvmrc').trim());
    expect(contributing).toContain('(`.nvmrc` 참고)');
    expect(contributing).toContain('\nnvm use\n');
  });

  it('MCP SDK가 아직 선택하지 못하는 Hono Node 서버 보안 버전을 부모 범위로 고정한다', () => {
    const pkg = JSON.parse(readText('package.json')) as {
      overrides?: Record<string, string | Record<string, string>>;
    };

    expect(pkg.overrides?.['@modelcontextprotocol/sdk']).toEqual({
      '@hono/node-server': '2.1.6',
    });
  });

  it('Miniflare가 아직 선택하지 못하는 의존성 보안 버전을 부모 범위로 고정한다', () => {
    const pkg = JSON.parse(readText('package.json')) as {
      overrides?: Record<string, string | Record<string, string>>;
    };

    expect(pkg.overrides?.miniflare).toEqual({ sharp: '0.35.5', undici: '7.30.1', ws: '8.23.1' });
  });

  it('brace-expansion은 취약점이 수정된 5.0.8 이상을 사용한다', () => {
    const lock = JSON.parse(readText('package-lock.json')) as {
      packages?: Record<string, { version?: string }>;
    };
    const version = lock.packages?.['node_modules/brace-expansion']?.version;
    const [major = 0, minor = 0, patch = 0] = version?.split('.').map(Number) ?? [];

    expect(version).toBeDefined();
    expect(major * 1_000_000 + minor * 1_000 + patch).toBeGreaterThanOrEqual(5_000_008);
  });

  it('모든 GitHub Actions workflow에서 setup-node v6을 사용하지 않는다', () => {
    const workflows = readdirSync('.github/workflows')
      .filter((file) => file.endsWith('.yml'))
      .map((file) => readText(`.github/workflows/${file}`))
      .join('\n');

    expect(workflows).not.toContain('actions/setup-node@v6');
  });

  it('Node를 설정하는 일곱 workflow는 setup-node v7을 사용한다', () => {
    for (const workflow of setupNodeWorkflows) {
      expect(readText(`.github/workflows/${workflow}`)).toContain('actions/setup-node@v7');
    }
  });

  it('release 문서는 git 기록을 npm publish보다 먼저 남기도록 안내한다', () => {
    const agents = readText('AGENTS.md');

    expect(agents).toContain('릴리스 절차');
    expect(agents).toContain('npm version');
    expect(agents).toContain('git push origin main --follow-tags');
    expect(agents.indexOf('git push origin main --follow-tags')).toBeLessThan(
      agents.indexOf('npm publish'),
    );
  });

  it('운영 메모는 repo 내부 문서에 포함된다', () => {
    const agents = readText('AGENTS.md');

    expect(agents).toContain('운영 메모');
    expect(agents).toContain('open PR');
    expect(agents).toContain('450줄');
    expect(agents).toContain('npm `daiso`');
    expect(agents).toContain('수정 전 커밋의 과거 실패');
  });

  it('450줄 제한은 npm과 CI에서 자동 검사한다', () => {
    const pkg = JSON.parse(readText('package.json')) as { scripts: Record<string, string> };
    const ci = readText('.github/workflows/ci.yml');
    const agents = readText('AGENTS.md');
    const contributing = readText('CONTRIBUTING.md');

    expect(pkg.scripts['check:source-lines']).toContain(
      'scripts/quality/check-source-line-limit.ts',
    );
    expect(pkg.scripts.check).toContain('npm run check:source-lines');
    expect(ci).toContain('Source file line limit');
    expect(ci).toContain('npm run check:source-lines');
    expect(agents).toContain('450줄 제한은 CI에서 자동으로 강제');
    expect(contributing).toContain('450줄 제한은 CI에서 자동으로 강제');
  });

  it('external smoke workflow는 한 runner에서 서비스를 순차 점검하고 야간 실패만 한 번 알린다', () => {
    const workflow = readText('.github/workflows/external-smoke.yml');

    expect(workflow).toContain('workflow_dispatch:');
    expect(workflow).toContain("cron: '40 15 * * *'");
    expect(workflow).toContain('group: external-smoke-${{ github.ref }}');
    expect(workflow).not.toContain('matrix:');
    expect(workflow).not.toContain('matrix.');
    expect(workflow).not.toContain('max-parallel:');
    expect(workflow.match(/runs-on:/g)).toHaveLength(1);
    expect(workflow).toContain('timeout-minutes: 60');
    expect(workflow).toContain("node-version: '24'");
    expect(workflow.match(/npm run build/g)).toHaveLength(1);
    expect(workflow).toContain(
      'CLI_SMOKE_SERVICES: daiso daiso_jp cu gs25 seveneleven emart24 oliveyoung megabox lottecinema cgv opinet dtryx',
    );
    expect(workflow).toContain(
      'MCP_SMOKE_SERVICES: daiso daiso_jp cu gs25 seveneleven emart24 oliveyoung megabox lottecinema cgv opinet dtryx',
    );
    expect(workflow).not.toContain('lottemart');
    expect(workflow).toContain('SMOKE_ATTEMPT_TIMEOUT_SECONDS: 90');
    expect(workflow).toContain('for SMOKE_SERVICE in ${CLI_SMOKE_SERVICES}; do');
    expect(workflow).toContain('for SMOKE_SERVICE in ${MCP_SMOKE_SERVICES}; do');
    expect(workflow).toContain(
      'timeout --signal=TERM --kill-after=10s "${SMOKE_ATTEMPT_TIMEOUT_SECONDS}s" npx tsx scripts/ops/cli-smoke.ts',
    );
    expect(workflow).toContain(
      'timeout --signal=TERM --kill-after=10s "${SMOKE_ATTEMPT_TIMEOUT_SECONDS}s" npx tsx scripts/ops/mcp-smoke.ts',
    );
    expect(workflow).toContain('run_smoke_with_retry');
    expect(workflow).toContain('retrying after 15 seconds');
    expect(workflow).toContain('external-smoke-summary.txt');
    expect(workflow).toContain('failures=');
    expect(workflow).toContain('SUMMARY="$(cat external-smoke-summary.txt');
    expect(workflow).toContain('Notify smoke failure');
    expect(workflow).toContain('MOSHI_WEBHOOK_TOKEN');
    expect(workflow).toContain('.slice(0, 3500)');
    expect(workflow).toContain("if: failure() && github.event_name == 'schedule'");
  });

  it('deploy workflow는 배포 때마다 Worker secret을 다시 쓰지 않는다', () => {
    const workflow = readText('.github/workflows/deploy.yml');

    expect(workflow).not.toContain('wrangler secret put');
    expect(workflow).toContain('npx wrangler deploy');
  });

  it('worker secret sync workflow는 수동 실행으로만 configured secret을 동기화한다', () => {
    const workflow = readText('.github/workflows/sync-worker-secrets.yml');

    expect(workflow).toContain('workflow_dispatch:');
    expect(workflow).toContain('put_secret_if_set');
    expect(workflow).toContain('ZYTE_API_KEY');
    expect(workflow).toContain('GOOGLE_MAPS_API_KEY');
    expect(workflow).toContain('NAVER_CLIENT_ID');
    expect(workflow).toContain('NAVER_CLIENT_SECRET');
    expect(workflow).toContain('OPINET_API_KEY');
    expect(workflow).toContain('HEALTH_CHECK_SECRET');
    expect(workflow).toContain('SUPABASE_URL');
    expect(workflow).toContain('SUPABASE_SERVICE_ROLE_KEY');
  });

  it('workers chart workflow는 최신 main 기준으로 자동 커밋을 푸시한다', () => {
    const workflow = readText('.github/workflows/workers-invocations-chart.yml');

    expect(workflow).toContain('workflow_dispatch:');
    expect(workflow).toContain("cron: '20 15 * * *'");
    expect(workflow).toContain('group: workers-invocations-chart-${{ github.ref }}');
    expect(workflow).toContain('git pull --ff-only origin main');
    expect(workflow).toContain('npm run update:workers-chart');
    expect(workflow).toContain("default: ''");
    expect(workflow).toContain('WORKERS_CHART_CONCURRENCY');
    expect(workflow).toContain('WORKERS_CHART_ROOT_REQUESTS_RETENTION_DAYS');
    expect(workflow).toContain('CLOUDFLARE_EMAIL');
    expect(workflow).toContain('CLOUDFLARE_GLOBAL_API_KEY');
    expect(workflow).toContain('CLOUDFLARE_ZONE_ID');
    expect(workflow).toContain('WORKERS_CHART_ROOT_REDIRECT_START');
    expect(workflow).toContain(
      'git add README.md scripts/ops/README.md assets/analytics/workers-invocations.json assets/analytics/workers-invocations.png',
    );
    expect(workflow).toContain('git pull --rebase --autostash origin main');
    expect(workflow).toContain('git push origin HEAD:main');
  });

  it('health check workflow는 서비스별 실패 요약을 Moshi로 알린다', () => {
    const workflow = readText('.github/workflows/health-checks.yml');

    expect(workflow).toContain('workflow_dispatch:');
    expect(workflow).toContain("cron: '10 0,3,6,9,12,18,21 * * *'");
    expect(workflow).toContain("cron: '10 15 * * *'");
    expect(workflow).toContain('group: health-checks-${{ github.ref }}');
    expect(workflow).toContain('HEALTH_CHECK_SECRET');
    expect(workflow).toContain('HEALTH_CHECK_SCHEDULE');
    expect(workflow).toContain('MOSHI_WEBHOOK_TOKEN');
    expect(workflow).toContain(
      '/api/health/checks?mode=full&fresh=true&includeSamples=true&timeoutMs=20000&slowThresholdMs=9000',
    );
    expect(workflow).toContain(
      '/api/health/checks?mode=quick&fresh=true&timeoutMs=5000&slowThresholdMs=3000',
    );
    expect(workflow).toContain('HEALTH_CHECK_FORCE_FRESH="true"');
    expect(workflow).not.toContain('HEALTH_CHECK_FORCE_FRESH="false"');
    expect(workflow).toContain('x-health-check-force-fresh: ${HEALTH_CHECK_FORCE_FRESH}');
    expect(workflow).toContain('failedChecks');
    expect(workflow).toContain('degradedChecks');
    expect(workflow).toContain('GITHUB_SERVER_URL');
    expect(workflow).toContain('GITHUB_RUN_ID');
    expect(workflow).toContain('failed=');
    expect(workflow).toContain('degraded=');
    expect(workflow).toContain('run=');
    expect(workflow).not.toContain('sleep 10');
    expect(workflow).not.toContain('&cacheBust=true');
    expect(workflow).toContain('quotaReason=');
    expect(workflow).toContain('retryAfter=');
    expect(workflow).toContain('console.log(summary)');
    expect(workflow).toContain("payload.status === 'fail'");
    expect(workflow).toContain('Health Checks Failed');
    expect(workflow).toContain(
      "if: failure() && github.event_name == 'schedule' && github.event.schedule == '10 15 * * *'",
    );
  });

  it('차트 자동 커밋은 불필요한 push workflow를 다시 실행하지 않는다', () => {
    const ci = readText('.github/workflows/ci.yml');
    const coverage = readText('.github/workflows/coverage.yml');
    const deploy = readText('.github/workflows/deploy.yml');
    const codeql = readText('.github/workflows/codeql.yml');

    for (const workflow of [ci, coverage, deploy, codeql]) {
      expect(workflow).toContain('paths-ignore:');
      expect(workflow).toContain("'README.md'");
      expect(workflow).toContain("'scripts/ops/README.md'");
      expect(workflow).toContain("'assets/analytics/**'");
    }
  });

  it('운영 스크립트는 ops 디렉터리로 분리되어 있다', () => {
    const pkg = JSON.parse(readText('package.json')) as { scripts: Record<string, string> };
    const readme = readText('scripts/README.md');
    const opsReadme = readText('scripts/ops/README.md');
    const researchReadme = readText('scripts/research/README.md');

    expect(pkg.scripts['mcp:smoke']).toContain('scripts/ops/mcp-smoke.ts');
    expect(pkg.scripts['cli:smoke']).toContain('scripts/ops/cli-smoke.ts');
    expect(pkg.scripts['build:openapi']).toContain('scripts/ops/generate-openapi.ts');
    expect(readme).toContain('scripts/ops');
    expect(readme).toContain('scripts/research');
    expect(opsReadme).toContain('mcp-smoke.ts');
    expect(researchReadme).toContain('gs25');
  });

  it('스크립트 분류 문서는 운영/리서치 스크립트 경계를 설명한다', () => {
    const readme = readText('scripts/README.md');

    expect(readme).toContain('운영 스크립트');
    expect(readme).toContain('리서치 스크립트');
    expect(readme).toContain('ops/mcp-smoke.ts');
    expect(readme).toContain('gs25-');
    expect(readme).toContain('frida/');
  });

  it('README는 MCP standard 모델을 설명하는 상세 문서로 연결한다', () => {
    const readme = readText('README.md');

    expect(readme).toContain('docs/service-reference.md');
    const reference = readText('docs/service-reference.md');
    expect(reference).toContain('standard.products');
    expect(reference).toContain('standard.stores');
    expect(reference).toContain('standard.theaters');
  });

  it('README는 프로젝트를 MCP 및 Skill로 설명한다', () => {
    const readme = readText('README.md');

    expect(readme).toContain('# DAISO MCP\n');
    expect(readme).toContain('docs/client-guide.md#codex-skill');
    expect(readText('docs/client-guide.md')).toContain('../skills/daiso-cli/SKILL.md');
    expect(readme).toContain('npx daiso');
    const fastStartHeading = '## 원격 MCP로 바로 시작하기\n';
    const fastStartIndex = readme.indexOf(fastStartHeading);
    expect(fastStartIndex).toBeGreaterThanOrEqual(0);
    const fastStart = readme.slice(fastStartIndex + fastStartHeading.length).split('\n## ')[0];
    expect(fastStart).toContain('https://mcp.aka.page');
    expect(fastStart).toContain('Streamable HTTP');
    expect(fastStart).toContain('설치·API 키 없이');
    expect(fastStart).toMatch(/\| 인증\s*\| 없음\s*\|/);
    expect(readme).toContain('로컬 설치·빌드·API 키 준비 없이');
    expect(fastStart).toContain('docs/service-reference.md?guide=2026-11-02.4#설치-없이-첫-조회');
    const directCall = readText('docs/service-reference.md').split('### MCP 표준 응답 모델')[0];
    expect(directCall).toContain('WebFetch');
    expect(directCall).toContain('/browse/daiso/products/');
    expect(directCall).toContain('쿼리 문자열');
    expect(directCall).not.toMatch(/\bcurl\b|--data/);
    expect(directCall).toContain('`search_products`');
    expect(directCall).toContain('`service=daiso`');
    expect(readme).toContain('WORKERS_INVOCATIONS_CHART:START');
    expect(readme).toContain('scripts/ops/README.md');
  });

  it('운영 문서는 정확한 429 통계 조회 계약과 범위를 설명한다', () => {
    const readme = readText('scripts/ops/README.md');
    const serviceReference = readText('docs/service-reference.md');
    const readmeOperations = readme.slice(
      readme.indexOf('### 운영 통계'),
      readme.indexOf('배포 전 로컬에서 CLI 모드까지 확인', readme.indexOf('### 운영 통계')),
    );
    const serviceReferenceOperations = serviceReference.slice(
      serviceReference.indexOf('### 호출 제한 운영 통계'),
      serviceReference.indexOf('### 제품 검색'),
    );
    const curlBlockMatch = readmeOperations.match(/```bash\r?\n([\s\S]*?)\r?\n```/);
    if (!curlBlockMatch?.[1]) {
      throw new Error('운영 가이드 통계 절에 `bash` 코드 블록 호출 예시가 필요합니다.');
    }
    const jsonBlockMatch = readmeOperations.match(/```json\r?\n([\s\S]*?)\r?\n```/);
    if (!jsonBlockMatch?.[1]) {
      throw new Error('운영 가이드 통계 절에 `json` 코드 블록 성공 응답 예시가 필요합니다.');
    }
    let statsExample: unknown;
    try {
      statsExample = JSON.parse(jsonBlockMatch[1]);
    } catch (error) {
      throw new Error(`운영 가이드 통계 JSON 예시를 파싱할 수 없습니다: ${String(error)}`);
    }

    expect(readmeOperations).toContain('GET /api/rate-limit/stats');
    expect(readmeOperations).toContain('HEALTH_CHECK_SECRET');
    expect(readmeOperations).toContain('Authorization: Bearer $HEALTH_CHECK_SECRET');
    expect(readmeOperations).toContain('x-health-check-key: $HEALTH_CHECK_SECRET');
    expect(readmeOperations).toContain('`from`, `to`, `service`');
    expect(readmeOperations).toContain('`from`과 `to`는 함께 지정하거나 둘 다 생략');
    expect(readmeOperations).toContain('`oliveyoung`, `cgv`, `cu`, `gs25`, `lottemart`');
    expect(readmeOperations).toContain('현재 KST 일자를 포함한 최근 7일');
    expect(readmeOperations).toContain('KST 달력 날짜 기준 최대 30일');
    expect(readmeOperations).toContain('일별·서비스별 차단 요청 수와 고유 차단 주체 수');
    expect(readmeOperations).toContain('Worker가 생성한 `DAILY_RATE_LIMIT_EXCEEDED` 결정');
    expect(readmeOperations).toContain('원장 커밋에 성공한 경우만 정확한 집계 범위');
    expect(readmeOperations).toContain('Cloudflare 또는 네트워크 계층의 429');
    expect(readmeOperations).toContain('클라이언트 전송 결과, 연결 종료 결과');
    expect(readmeOperations).toContain('fail-open');
    expect(readmeOperations).toContain('애플리케이션 429를 반환하지 않습니다');
    expect(readmeOperations).toContain('배포 시점부터 수집');
    expect(readmeOperations).toContain('이전 429는 소급 집계하지 않습니다');
    expect(readmeOperations).toContain('원본 호출 주체나 IP를 노출하지 않습니다');
    expect(curlBlockMatch[1]).not.toMatch(/[?&](?:from|to)=\d{4}-\d{2}-\d{2}/);
    expect(statsExample).toEqual({
      success: true,
      data: {
        totals: { blockedRequests: 3, uniqueIdentities: 2 },
        daily: [
          {
            day: '2026-07-22',
            blockedRequests: 3,
            uniqueIdentities: 2,
          },
        ],
        services: [
          {
            day: '2026-07-22',
            service: 'cgv',
            blockedRequests: 3,
            uniqueIdentities: 2,
          },
        ],
      },
    });

    expect(serviceReferenceOperations).toContain('GET /api/rate-limit/stats');
    expect(serviceReferenceOperations).toContain('HEALTH_CHECK_SECRET');
    expect(serviceReferenceOperations).toContain('Authorization: Bearer');
    expect(serviceReferenceOperations).toContain('x-health-check-key');
    expect(serviceReferenceOperations).toContain(
      '`from`과 `to`는 둘 다 생략하거나 함께 제공해야 합니다',
    );
    expect(serviceReferenceOperations).toContain('`oliveyoung`, `cgv`, `cu`, `gs25`, `lottemart`');
    expect(serviceReferenceOperations).toContain('현재 KST 일자를 포함한 최근 7일');
    expect(serviceReferenceOperations).toContain('차단 이벤트는 30일 동안 보관합니다');
    expect(serviceReferenceOperations).toContain('KST 달력 날짜 기준 최대 30일');
    expect(serviceReferenceOperations).toContain(
      'Worker가 생성한 `DAILY_RATE_LIMIT_EXCEEDED` 결정',
    );
    expect(serviceReferenceOperations).toContain('원장 커밋에 성공한 경우만 정확한 집계 범위');
    expect(serviceReferenceOperations).toContain('Cloudflare 또는 네트워크 계층의 429');
    expect(serviceReferenceOperations).toContain('클라이언트 전송 결과, 연결 종료 결과');
    expect(serviceReferenceOperations).toContain('fail-open');
    expect(serviceReferenceOperations).toContain('애플리케이션 429를 반환하지 않습니다');
    expect(serviceReferenceOperations).toContain('집계만 반환');
    expect(serviceReferenceOperations).toContain('원본 호출 주체나 IP를 노출하지 않습니다');
    expect(serviceReferenceOperations).toContain('배포 시점부터 수집');
    expect(serviceReferenceOperations).toContain('이전 429는 소급 집계하지 않습니다');
  });

  it('daiso CLI 스킬은 에이전트가 CLI와 MCP를 함께 사용할 수 있게 안내한다', () => {
    const skill = readText('skills/daiso-cli/SKILL.md');
    const commandMap = readText('skills/daiso-cli/references/cli-command-map.md');

    expect(skill).toContain('name: daiso-cli');
    expect(skill).toContain('description:');
    expect(skill).toContain('version: 1.0.9');
    expect(skill).toContain('metadata:');
    expect(skill).toContain('openclaw:');
    expect(skill).toContain('requires:');
    expect(skill).toContain('bins:');
    expect(skill).toContain('- npx');
    expect(skill).toContain('install:');
    expect(skill).toContain('package: daiso');
    expect(skill).toContain('homepage: https://github.com/hmmhmmhm/daiso-mcp');
    expect(skill).toContain('npx daiso');
    expect(skill).toContain('--json');
    expect(skill).toContain('https://mcp.aka.page');
    expect(skill).toContain('CLI를 우선 사용');
    expect(skill).toContain('다이소');
    expect(skill).toContain('편의점');
    expect(skill).toContain('올리브영');
    expect(skill).toContain('references/cli-command-map.md');
    expect(skill).toContain('Multi-step Korean request patterns');
    expect(skill).toContain('위치가 없으면');
    expect(skill).toContain('today in KST');
    expect(skill).toContain('npx 또는 Node.js를 사용할 수 없으면');
    expect(commandMap).toContain('gs25-products');
    expect(commandMap).toContain('seveneleven-products');
    expect(commandMap).toContain('cgv-movies');
    expect(commandMap).toContain('<YYYYMMDD>');
    expect(commandMap).toContain('quoted Korean strings');
    expect(commandMap).toContain('theaterId');
    expect(commandMap).toContain('movieId');
    expect(commandMap).not.toContain('/api/megabox/seats --theaterCode');
    expect(commandMap).not.toContain('/api/lottecinema/seats --theaterCode');
  });
});
