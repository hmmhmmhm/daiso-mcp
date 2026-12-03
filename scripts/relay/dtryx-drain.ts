import { AsyncLocalStorage } from 'node:async_hooks';

// A cancelled HTTP request can leave transport or file work running.
const scope = new AsyncLocalStorage<Set<Promise<unknown>>>();

export function trackRelayWork<T>(task: Promise<T>): Promise<T> {
  const pending = scope.getStore();
  if (pending && !pending.has(task)) {
    pending.add(task);
    const settled = () => { pending.delete(task); };
    void task.then(settled, settled);
  }
  return task;
}

export function createRelayDrain() {
  const pending = new Set<Promise<unknown>>();
  return {
    run<T>(work: () => Promise<T>): Promise<T> {
      return scope.run(pending, () => trackRelayWork(work()));
    },
    async wait(): Promise<void> {
      while (pending.size) await Promise.allSettled(pending);
    },
  };
}
