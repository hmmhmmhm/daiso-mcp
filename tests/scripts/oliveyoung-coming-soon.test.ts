import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import * as comingSoon from '../../scripts/ops/oliveyoung-coming-soon-check.js';
import {
  compareUpcoming,
  createUpcomingSnapshot,
  fetchTodayDeals,
  fetchUpcomingSnapshot,
  kstDate,
  type TodayDealsBody,
} from '../../scripts/ops/oliveyoung-coming-soon-check.js';

type CompareOptions = {
  baseUrl: string;
  now: number;
  expectedTargetDate?: string;
  fetchImpl?: typeof fetch;
};
type CompareResult = {
  ok: boolean;
  targetDate: string;
  matched: number;
  previewCount: number;
  dealCount: number;
  notInDeals: unknown[];
};
type CompareFn = (snapshot: unknown, options: CompareOptions) => Promise<CompareResult>;

function fetchAndCompareUpcoming(snapshot: unknown, options: CompareOptions): Promise<CompareResult> {
  const fn = (comingSoon as unknown as { fetchAndCompareUpcoming?: CompareFn }).fetchAndCompareUpcoming;
  expect(fn).toBeDefined();
  if (!fn) throw new Error('fetchAndCompareUpcoming is unavailable');
  return fn(snapshot, options);
}

function validateUpcomingSnapshotForCompare(
  snapshot: unknown,
  now: number,
  expectedTargetDate?: string,
): unknown {
  const fn = (comingSoon as unknown as {
    validateUpcomingSnapshotForCompare?: (value: unknown, at: number, expected?: string) => unknown;
  }).validateUpcomingSnapshotForCompare;
  expect(fn).toBeDefined();
  if (!fn) throw new Error('validateUpcomingSnapshotForCompare is unavailable');
  return fn(snapshot, now, expectedTargetDate);
}

// 한국 시간 2026-11-03 21:10
const evening = Date.parse('2026-11-03T12:10:00Z');
const deal = (goodsNo: string) => ({ goodsNo, name: `상품 ${goodsNo}` });
const body = (patch: Partial<TodayDealsBody> = {}): TodayDealsBody => ({
  date: '2026-11-03',
  truncated: false,
  brandDeals: [deal('A000000000001')],
  todayDeals: [deal('A000000000002')],
  upcomingDeals: [deal('A000000000003'), deal('A000000000004')],
  ...patch,
});

describe('coming soon 예고 저장', () => {
  it('21시 이후 오늘 응답의 예고를 다음 날 대조용으로 저장한다', () => {
    expect(kstDate(Date.parse('2026-11-03T15:30:00Z'))).toBe('2026-11-04');
    expect(createUpcomingSnapshot(body(), evening)).toEqual({
      checkedAt: '2026-11-03T12:10:00.000Z',
      sourceDate: '2026-11-03',
      targetDate: '2026-11-04',
      upcomingDeals: body().upcomingDeals,
    });
  });

  it.each([
    [body(), Date.parse('2026-11-03T11:59:00Z'), '공개 전'],
    [body({ date: '2026-11-02' }), evening, '오늘이 아닙니다'],
    [body({ upcomingDeals: null }), evening, 'upcomingDeals=null'],
    [body({ upcomingDeals: [] }), evening, '예고 상품이 없습니다'],
  ])('확인할 수 없는 예고는 저장하지 않고 실패한다: %#', (input, now, message) => {
    expect(() => createUpcomingSnapshot(input, now)).toThrow(message);
  });

  it.each([
    ['20:59', Date.parse('2026-11-03T11:59:00Z')],
    ['자정', Date.parse('2026-11-03T15:00:00Z')],
  ])('%s에는 today-deals를 조회하지 않는다', async (_label, currentTime) => {
    const fetchImpl = vi.fn(async () => Response.json({ success: true, data: body() }));
    const now = vi.fn(() => currentTime);

    await expect(fetchUpcomingSnapshot('https://mcp.example', { fetchImpl, now })).rejects.toThrow(
      '공개 전',
    );
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(now).toHaveBeenCalledTimes(1);
  });

  it('CLI 기본 옵션은 공개 전 Date.now를 쓰고 전역 fetch를 호출하지 않는다', async () => {
    const dateNow = vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-11-03T11:59:00Z'));
    const fetchImpl = vi.fn(async (_input: RequestInfo | URL) =>
      Response.json({ success: true, data: body() }),
    );
    vi.stubGlobal('fetch', fetchImpl);

    try {
      await expect(fetchUpcomingSnapshot('https://mcp.example')).rejects.toThrow('공개 전');
      expect(dateNow).toHaveBeenCalledTimes(1);
      expect(fetchImpl).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
      dateNow.mockRestore();
    }
  });

  it('21:00 정각부터 fetch 한 번 후 snapshot을 만든다', async () => {
    const fetchImpl = vi.fn(async () => Response.json({ success: true, data: body() }));
    const now = vi.fn().mockReturnValueOnce(Date.parse('2026-11-03T12:00:00Z')).mockReturnValueOnce(evening);

    await expect(fetchUpcomingSnapshot('https://mcp.example', { fetchImpl, now })).resolves.toMatchObject({
      checkedAt: '2026-11-03T12:10:00.000Z',
      sourceDate: '2026-11-03',
      targetDate: '2026-11-04',
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(now).toHaveBeenCalledTimes(2);
  });

  it('23:59에 시작한 fetch가 자정을 지나 응답하면 저장하지 않는다', async () => {
    const fetchImpl = vi.fn(async () => Response.json({ success: true, data: body() }));
    const now = vi
      .fn()
      .mockReturnValueOnce(Date.parse('2026-11-03T14:59:59Z'))
      .mockReturnValueOnce(Date.parse('2026-11-03T15:00:00Z'));

    await expect(fetchUpcomingSnapshot('https://mcp.example', { fetchImpl, now })).rejects.toThrow(
      '공개 전',
    );
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(now).toHaveBeenCalledTimes(2);
  });

  it('fetch 응답 날짜가 현재 KST 날짜와 다르면 저장하지 않는다', async () => {
    const fetchImpl = vi.fn(async () =>
      Response.json({ success: true, data: body({ date: '2026-11-02' }) }),
    );
    const now = vi.fn().mockReturnValueOnce(evening).mockReturnValueOnce(evening);

    await expect(fetchUpcomingSnapshot('https://mcp.example', { fetchImpl, now })).rejects.toThrow(
      '오늘이 아닙니다',
    );
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(now).toHaveBeenCalledTimes(2);
  });
});

describe('다음 날 오특 대조', () => {
  const snapshot = createUpcomingSnapshot(body(), evening);
  const next = (patch: Partial<TodayDealsBody> = {}) =>
    body({
      date: '2026-11-04',
      brandDeals: [deal('A000000000003')],
      todayDeals: [deal('A000000000004')],
      upcomingDeals: null,
      ...patch,
    });

  it('잘린 실제 목록은 완전한 대조로 판단하지 않는다', () => {
    expect(() => compareUpcoming(snapshot, next({ truncated: true }))).toThrow('목록이 잘려');
  });

  it('예고 상품번호가 실제 오특과 모두 같으면 통과한다', () => {
    expect(compareUpcoming(snapshot, next())).toEqual({
      ok: true,
      targetDate: '2026-11-04',
      previewCount: 2,
      dealCount: 2,
      matched: 2,
      notInDeals: [],
      notInPreview: [],
    });
  });

  it('빠지거나 추가된 상품과 상품번호 없는 예고를 불일치로 보고한다', () => {
    const withMissingNo = {
      ...snapshot,
      upcomingDeals: [...snapshot.upcomingDeals, { goodsNo: null, name: '번호 없음' }],
    };
    const result = compareUpcoming(withMissingNo, next({ todayDeals: [deal('A000000000009')] }));
    expect(result).toMatchObject({ ok: false, matched: 1, previewCount: 3, dealCount: 2 });
    expect(result.notInDeals.map((d) => d.name)).toEqual(['상품 A000000000004', '번호 없음']);
    expect(result.notInPreview).toEqual([deal('A000000000009')]);
  });

  it('대상 날짜가 아닌 오특과는 대조하지 않는다', () => {
    expect(() => compareUpcoming(snapshot, next({ date: '2026-11-05' }))).toThrow('대조 날짜');
  });
});

describe('대조 전 snapshot 검증', () => {
  const snapshot = createUpcomingSnapshot(body(), evening);
  const expectedTargetDate = '2026-11-04';
  const targetMorning = Date.parse('2026-11-03T15:20:00Z');
  const actualToday = (patch: Partial<TodayDealsBody> = {}): TodayDealsBody => ({
    date: expectedTargetDate,
    truncated: false,
    brandDeals: [deal('A000000000003')],
    todayDeals: [deal('A000000000004')],
    upcomingDeals: null,
    ...patch,
  });

  it('workflow 날짜와 snapshot 관계가 맞으면 fetch 한 번 후 기존 결과를 반환한다', async () => {
    const fetchImpl = vi.fn(async () => Response.json({ success: true, data: actualToday() }));
    const result = await fetchAndCompareUpcoming(snapshot, {
      baseUrl: 'https://mcp.example',
      now: targetMorning,
      expectedTargetDate,
      fetchImpl,
    });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ ok: true, targetDate: expectedTargetDate, matched: 2 });
  });

  it.each([
    ['wrong expected target', { expectedTargetDate: '2026-11-05' }],
    ['wrong source date', { snapshot: { ...snapshot, sourceDate: '2026-11-02' } }],
    ['impossible source date', { snapshot: { ...snapshot, sourceDate: '2026-02-30' } }],
    ['source date month 13', { snapshot: { ...snapshot, sourceDate: '2026-13-03' } }],
    ['invalid target date with valid source', { snapshot: { ...snapshot, targetDate: '2026-13-04' } }],
    ['wrong target relation', { snapshot: { ...snapshot, targetDate: '2026-11-05' } }],
    ['invalid checkedAt', { snapshot: { ...snapshot, checkedAt: 'not-a-date' } }],
    ['parseable noncanonical checkedAt', { snapshot: { ...snapshot, checkedAt: '2026-11-03T12:10:00Z' } }],
    ['checkedAt before KST 21:00', { snapshot: { ...snapshot, checkedAt: '2026-11-03T11:59:00.000Z' } }],
    ['wrong checkedAt KST date', { snapshot: { ...snapshot, checkedAt: '2026-11-02T12:10:00.000Z' } }],
    ['checkedAt in future', { snapshot: { ...snapshot, checkedAt: '2026-11-04T00:00:00.000Z' } }],
    ['empty preview', { snapshot: { ...snapshot, upcomingDeals: [] } }],
    ['non-array preview', { snapshot: { ...snapshot, upcomingDeals: null } }],
    ['malformed preview item', { snapshot: { ...snapshot, upcomingDeals: [{ goodsNo: 7, name: 'bad' }] } }],
    ['null preview row', { snapshot: { ...snapshot, upcomingDeals: [null] } }],
    ['primitive preview row', { snapshot: { ...snapshot, upcomingDeals: ['bad'] } }],
    ['array preview row', { snapshot: { ...snapshot, upcomingDeals: [[ 'A1', 'name' ]] } }],
    ['missing preview number', { snapshot: { ...snapshot, upcomingDeals: [{ name: 'bad' }] } }],
    ['missing preview name', { snapshot: { ...snapshot, upcomingDeals: [{ goodsNo: 'A1' }] } }],
  ])('%s이면 today-deals를 fetch하지 않는다', async (_label, overrides) => {
    const fetchImpl = vi.fn(async () => Response.json({ success: true, data: actualToday() }));
    const options = overrides as { snapshot?: unknown; expectedTargetDate?: string };
    const inputSnapshot = options.snapshot ?? snapshot;
    const inputTargetDate = options.expectedTargetDate ?? expectedTargetDate;

    await expect(
      fetchAndCompareUpcoming(inputSnapshot, {
        baseUrl: 'https://mcp.example',
        now: targetMorning,
        expectedTargetDate: inputTargetDate,
        fetchImpl,
      }),
    ).rejects.toThrow('예고 저장본');
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('KST 자정 직전에는 다음 날 workflow 날짜가 아직 아니므로 fetch하지 않는다', async () => {
    const beforeMidnight = Date.parse('2026-11-03T14:59:59Z');
    const fetchImpl = vi.fn(async () => Response.json({ success: true, data: actualToday() }));

    await expect(
      fetchAndCompareUpcoming(snapshot, {
        baseUrl: 'https://mcp.example',
        now: beforeMidnight,
        expectedTargetDate,
        fetchImpl,
      }),
    ).rejects.toThrow('KST 날짜');
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('KST 자정 경계부터 workflow target date로 검증한다', async () => {
    const fetchImpl = vi.fn(async () => Response.json({ success: true, data: actualToday() }));
    const result = await fetchAndCompareUpcoming(snapshot, {
      baseUrl: 'https://mcp.example',
      now: Date.parse('2026-11-03T15:00:00Z'),
      expectedTargetDate,
      fetchImpl,
    });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ ok: true, targetDate: expectedTargetDate });
  });

  it('workflow expected date가 빈 문자열이면 수동 재생으로 취급하지 않는다', async () => {
    const fetchImpl = vi.fn(async () => Response.json({ success: true, data: actualToday() }));
    await expect(
      fetchAndCompareUpcoming(snapshot, {
        baseUrl: 'https://mcp.example',
        now: targetMorning,
        expectedTargetDate: '',
        fetchImpl,
      }),
    ).rejects.toThrow('workflow 선택 날짜');
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('날짜 인자가 없는 수동 과거 재생은 내부 날짜 관계를 지키면 허용한다', async () => {
    const fetchImpl = vi.fn(async () => Response.json({ success: true, data: actualToday() }));
    const result = await fetchAndCompareUpcoming(snapshot, {
      baseUrl: 'https://mcp.example',
      now: Date.parse('2026-11-05T03:00:00Z'),
      fetchImpl,
    });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ ok: true, targetDate: expectedTargetDate });
  });

  it('null 상품번호와 snapshot 추가 필드는 허용하고 null 번호는 기존 불일치로 남긴다', async () => {
    const legacySnapshot = {
      ...snapshot,
      extraSnapshotField: 'preserved',
      upcomingDeals: [{ goodsNo: null, name: '예고 항목', extraDealField: true }],
    };
    const fetchImpl = vi.fn(async () => Response.json({ success: true, data: actualToday({ brandDeals: [], todayDeals: [] }) }));
    const result = await fetchAndCompareUpcoming(legacySnapshot, {
      baseUrl: 'https://mcp.example',
      now: targetMorning,
      expectedTargetDate,
      fetchImpl,
    });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ ok: false, previewCount: 1, dealCount: 0, matched: 0 });
    expect(result.notInDeals).toEqual([
      { goodsNo: null, name: '예고 항목', extraDealField: true },
    ]);
  });

  it('정상 응답의 실제 특가 0건은 fetch 실패와 구분해 기존 불일치로 처리한다', async () => {
    const fetchImpl = vi.fn(async () => Response.json({ success: true, data: actualToday({ brandDeals: [], todayDeals: [] }) }));
    const result = await fetchAndCompareUpcoming(snapshot, {
      baseUrl: 'https://mcp.example',
      now: targetMorning,
      expectedTargetDate,
      fetchImpl,
    });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ ok: false, dealCount: 0, matched: 0 });
    expect(result.notInDeals).toHaveLength(2);
  });

  it('HTTP 실패는 유효한 snapshot 검증 뒤 한 번 fetch하고 예외로 유지한다', async () => {
    const fetchImpl = vi.fn(async () =>
      Response.json({ success: false, error: { code: 'UPSTREAM', message: 'failed' } }, { status: 502 }),
    );

    await expect(
      fetchAndCompareUpcoming(snapshot, {
        baseUrl: 'https://mcp.example',
        now: targetMorning,
        expectedTargetDate,
        fetchImpl,
      }),
    ).rejects.toThrow('HTTP 502');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('KST 21:00의 checkedAt은 허용한다', () => {
    const atPublishTime = { ...snapshot, checkedAt: '2026-11-03T12:00:00.000Z' };
    expect(validateUpcomingSnapshotForCompare(atPublishTime, targetMorning, expectedTargetDate)).toBe(
      atPublishTime,
    );
  });

  it.each([
    ['invalid clock', snapshot, Number.NaN],
    ['null snapshot', null, targetMorning],
    ['array snapshot', [], targetMorning],
    ['truthy primitive snapshot', 'snapshot', targetMorning],
    ['non-string checkedAt', { ...snapshot, checkedAt: 123 }, targetMorning],
  ])('형식이 잘못된 입력은 fetch 전 거부한다: %s', (_label, input, now) => {
    expect(() => validateUpcomingSnapshotForCompare(input, now)).toThrow('예고 저장본');
  });
});

describe('운영 오특 조회', () => {
  it('성공 응답의 본문을 반환한다', async () => {
    const fetchImpl = vi.fn(async (_input: RequestInfo | URL) =>
      Response.json({ success: true, data: body() }),
    );
    await expect(fetchTodayDeals('https://mcp.example', fetchImpl)).resolves.toEqual(body());
    expect(String(fetchImpl.mock.calls[0][0])).toBe(
      'https://mcp.example/api/oliveyoung/today-deals',
    );
  });

  it.each([
    [
      Response.json(
        {
          success: false,
          error: { code: 'OLIVEYOUNG_TODAY_DEALS_PARSE_FAILED', message: '형식 변경' },
        },
        { status: 502 },
      ),
      'HTTP 502, OLIVEYOUNG_TODAY_DEALS_PARSE_FAILED: 형식 변경',
    ],
    [new Response('<html>', { status: 200 }), 'HTTP 200, 본문 없음'],
  ])('실패 응답은 오류로 바꾼다: %#', async (response, message) => {
    await expect(fetchTodayDeals('https://mcp.example', async () => response)).rejects.toThrow(
      message,
    );
  });
});

it('workflow는 21시 이후 저장하고 자정 이후 대조한다', () => {
  const workflow = readFileSync('.github/workflows/oliveyoung-coming-soon.yml', 'utf8');
  expect(workflow).toContain("cron: '10 12 * * *'");
  expect(workflow).toContain("cron: '20 15 * * *'");
  expect(workflow).toContain('oliveyoung-coming-soon.ts snapshot coming-soon.json');
  expect(workflow).toContain('oliveyoung-coming-soon.ts compare coming-soon.json "${{ steps.mode.outputs.today }}"');
  expect(workflow).toContain('TODAY="$(TZ=Asia/Seoul date +%F)"');
  expect(workflow).toContain('echo "today=${TODAY}" >> "$GITHUB_OUTPUT"');
});

function runCompareStep(snapshotExists: boolean, npxStatus: number) {
  const workflow = readFileSync('.github/workflows/oliveyoung-coming-soon.yml', 'utf8');
  const step = workflow.split('      - name: Compare with today deals\n')[1];
  if (!step) throw new Error('compare step is missing');
  const runMarker = '        run: |\n';
  const runStart = step.indexOf(runMarker);
  if (runStart < 0) throw new Error('compare step script is missing');
  const scriptLines: string[] = [];
  for (const line of step.slice(runStart + runMarker.length).split('\n')) {
    if (line.trim() === '') {
      scriptLines.push('');
      continue;
    }
    if (!line.startsWith('          ')) break;
    scriptLines.push(line.slice(10));
  }
  const script = scriptLines.join('\n').replaceAll('${{ steps.mode.outputs.today }}', '2026-11-29');

  const directory = mkdtempSync(join(tmpdir(), 'oy-coming-soon-workflow-'));
  const bin = join(directory, 'bin');
  const callLog = join(directory, 'npx-calls');
  mkdirSync(bin);
  const npxStub = join(bin, 'npx');
  writeFileSync(npxStub, '#!/bin/sh\nprintf x >> "$CALL_LOG"\nexit "$STUB_STATUS"\n');
  chmodSync(npxStub, 0o755);
  if (snapshotExists) writeFileSync(join(directory, 'coming-soon.json'), '{}');

  try {
    const result = spawnSync(
      '/bin/bash',
      ['--noprofile', '--norc', '-e', '-o', 'pipefail', '-c', script],
      {
        cwd: directory,
        encoding: 'utf8',
        env: {
          PATH: bin,
          CALL_LOG: callLog,
          STUB_STATUS: String(npxStatus),
        },
      },
    );
    return {
      status: result.status,
      output: `${result.stdout}${result.stderr}`,
      npxCalls: existsSync(callLog) ? readFileSync(callLog, 'utf8').length : 0,
    };
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

describe('예약 비교 단계의 저장본 처리', () => {
  it('저장본이 없으면 오류로 종료하고 비교 명령을 호출하지 않는다', () => {
    const result = runCompareStep(false, 0);
    expect(result.status).toBe(1);
    expect(result.output).toContain('::error::');
    expect(result.npxCalls).toBe(0);
  });

  it('저장본이 있으면 비교 명령을 한 번 실행하고 종료 코드를 전달한다', () => {
    const result = runCompareStep(true, 17);
    expect(result.status).toBe(17);
    expect(result.npxCalls).toBe(1);
  });
});
