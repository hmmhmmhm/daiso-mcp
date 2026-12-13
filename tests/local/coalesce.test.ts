import { describe, expect, it, vi } from 'vitest';
import { createLocalRequestCoalescer } from '../../src/local/coalesce.js';
import type { McpToolResponse } from '../../src/core/types.js';

const response = (): McpToolResponse => ({ content: [{ type: 'text', text: 'ok' }] });

describe('local MCP in-flight requests', () => {
  it('shares identical concurrent work but does not cache the completed result', async () => {
    let finish!: (value: McpToolResponse) => void;
    const handler = vi.fn().mockImplementationOnce(() => new Promise<McpToolResponse>((resolve) => { finish = resolve; })).mockResolvedValue(response());
    const wrap = createLocalRequestCoalescer();
    const run = wrap('search_products', handler);
    const first = run({ service: 'daiso', query: '상자' });
    const second = run({ service: 'daiso', query: '상자' });
    await vi.waitFor(() => expect(handler).toHaveBeenCalledTimes(1));
    finish(response());
    expect(await first).toEqual(await second);
    await run({ service: 'daiso', query: '상자' });
    expect(handler).toHaveBeenCalledTimes(2);
  });

  it('shares equivalent objects regardless of key order but preserves array order', async () => {
    const completions: Array<(value: McpToolResponse) => void> = [];
    const handler = vi.fn().mockImplementation(() => new Promise<McpToolResponse>((resolve) => completions.push(resolve)));
    const run = createLocalRequestCoalescer()('search_products', handler);
    const first = run({ query: '상자', filters: { b: 2, a: 1 }, values: [1, 2] });
    const same = run({ values: [1, 2], filters: { a: 1, b: 2 }, query: '상자' });
    const different = run({ query: '상자', filters: { a: 1, b: 2 }, values: [2, 1] });
    await vi.waitFor(() => expect(handler).toHaveBeenCalledTimes(2));
    completions.forEach((finish) => finish(response()));
    await Promise.all([first, same, different]);
  });

  it('keeps different inputs and tools separate and releases failed work', async () => {
    const handler = vi.fn().mockRejectedValueOnce(new Error('origin failed')).mockResolvedValue(response());
    const wrap = createLocalRequestCoalescer();
    const first = wrap('search_products', handler);
    const other = wrap('find_stores', handler);
    const failed = first({ query: 'x' });
    const duplicate = first({ query: 'x' });
    await expect(failed).rejects.toThrow('origin failed');
    await expect(duplicate).rejects.toThrow('origin failed');
    await first({ query: 'x' });
    await first({ query: 'y' });
    await other({ query: 'x' });
    expect(handler).toHaveBeenCalledTimes(4);
  });

  it('does not retain oversized input as a shared request key', async () => {
    const handler = vi.fn().mockResolvedValue(response());
    const run = createLocalRequestCoalescer()('search_products', handler);
    const input = { query: 'a'.repeat(5000) };
    await Promise.all([run(input), run(input)]);
    expect(handler).toHaveBeenCalledTimes(2);
  });

  it('bounds pending keys and continues to execute requests beyond the bound', async () => {
    const completions: Array<(value: McpToolResponse) => void> = [];
    const handler = vi.fn().mockImplementation(() => new Promise<McpToolResponse>((resolve) => completions.push(resolve)));
    const run = createLocalRequestCoalescer()('search_products', handler);
    const requests = Array.from({ length: 64 }, (_, id) => run({ id }));
    requests.push(run({ id: 65 }), run({ id: 65 }));
    await vi.waitFor(() => expect(handler).toHaveBeenCalledTimes(66));
    completions.forEach((finish) => finish(response()));
    await Promise.all(requests);
  });

  it('executes the handler once when JSON normalization fails', async () => {
    const handler = vi.fn().mockResolvedValue(response());
    const run = createLocalRequestCoalescer()('search_products', handler);
    const parse = vi.spyOn(JSON, 'parse').mockImplementationOnce(() => { throw new Error('normalization failed'); });
    try {
      await expect(run({ query: '상자' })).resolves.toEqual(response());
      expect(handler).toHaveBeenCalledTimes(1);
    } finally {
      parse.mockRestore();
    }
  });

  it('does not retry a synchronous failure for oversized input', () => {
    const handler = vi.fn().mockImplementation(() => { throw new Error('failure'); });
    const run = createLocalRequestCoalescer()('search_products', handler);
    expect(() => run({ query: 'a'.repeat(5000) })).toThrow('failure');
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('executes unserializable inputs without retaining them', async () => {
    const handler = vi.fn().mockResolvedValue(response());
    const run = createLocalRequestCoalescer()('search_products', handler);
    const circular: { self?: unknown } = {};
    circular.self = circular;
    await run(circular);
    await run(undefined);
    expect(handler).toHaveBeenCalledTimes(2);
  });
});
