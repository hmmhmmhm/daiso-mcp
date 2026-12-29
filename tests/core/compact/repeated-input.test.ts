/** 반복 검증에서도 서비스별 기본값과 요청 간 격리를 보장합니다. */
import { expect, it } from 'vitest';
import * as z from 'zod';
import { createCompactToolsForGroups } from '../../../src/core/compact/tools.js';

function group(start: number) {
  const targets = ['daiso', 'gs25'].map((service, index) => {
    let next = start + index * 10;
    const name = service + '_search_products';
    return {
      name,
      metadata: {
        title: name,
        description: name,
        inputSchema: {
          keyword: z.string().trim().min(1),
          limit: z.number().int().min(1).max(index === 0 ? 2 : 20).default(() => ++next),
        },
      },
      handler: async (args: unknown) => ({
        content: [{ type: 'text' as const, text: JSON.stringify({ service, args }) }],
      }),
    };
  });
  const [tool] = createCompactToolsForGroups(targets, [{
    name: 'search_products',
    title: '검색',
    description: '검증용',
    routes: [
      { legacy: targets[0].name, service: 'daiso' },
      { legacy: targets[1].name, service: 'gs25' },
    ],
  }]);
  return async (args: unknown) => JSON.parse((await tool.handler(args)).content[0].text);
}

it('동시에 요청해도 값을 재사용하지 않고 기본값을 매번 계산한다', async () => {
  const first = group(0);
  const second = group(0);
  const input = { service: 'daiso', keyword: ' 우산 ' };
  const rows = await Promise.all([
    first(input),
    first({ service: 'gs25', keyword: '커피' }),
    first({ service: 'daiso', keyword: '연필' }),
    second(input),
  ]);
  expect(rows).toEqual([
    { service: 'daiso', args: { keyword: '우산', limit: 1 } },
    { service: 'gs25', args: { keyword: '커피', limit: 11 } },
    { service: 'daiso', args: { keyword: '연필', limit: 2 } },
    { service: 'daiso', args: { keyword: '우산', limit: 1 } },
  ]);
  expect(input).toEqual({ service: 'daiso', keyword: ' 우산 ' });
});

it('이전 서비스의 허용 범위를 적용하지 않고 오류 후에도 다음 요청을 검증한다', async () => {
  const run = group(0);
  const input = { service: 'daiso', keyword: '생수', limit: 2 };
  expect((await run(input)).args.limit).toBe(2);
  const large = { ...input, limit: 12 };
  expect((await run({ ...large, service: 'gs25' })).args.limit).toBe(12);
  await expect(run(large)).rejects.toThrow();
  await expect(run({ ...input, unknownField: '값' })).rejects.toThrow();
  await expect(run({ service: 'daiso' })).rejects.toThrow();
  expect((await run({ ...input, keyword: '물티슈' })).args.keyword).toBe('물티슈');
});