import type { McpToolResponse, ToolHandler } from '../core/types.js';

/** Share only identical work in progress within this server, never completed results. */
export function createLocalRequestCoalescer(): (name: string, handler: ToolHandler) => ToolHandler {
  const pending = new Map<string, Promise<McpToolResponse>>();
  return (name, handler) => (args) => {
    let raw: string | undefined;
    try {
      raw = JSON.stringify(args);
    } catch {
      return handler(args);
    }
    if (raw === undefined || raw.length > 4096) return handler(args);
    let encoded: string;
    try {
      encoded = JSON.stringify(JSON.parse(raw), (_key, value: unknown) => {
        if (value === null || typeof value !== 'object' || Array.isArray(value)) return value;
        return Object.fromEntries(Object.keys(value).sort().map((key) => [key, (value as Record<string, unknown>)[key]]));
      });
    } catch {
      return handler(args);
    }
    const key = `${name}:${encoded}`;
    const existing = pending.get(key);
    if (existing) return existing;
    if (pending.size >= 64) return handler(args);
    const request = Promise.resolve().then(() => handler(args)).finally(() => pending.delete(key));
    pending.set(key, request);
    return request;
  };
}
