import { EventEmitter } from 'node:events';
import { expect, it, vi } from 'vitest';
import { abortable } from '../../scripts/relay/http-relay.js';
import { createRelayDrain } from '../../scripts/relay/dtryx-drain.js';

it('waits for the admitted operation even after its HTTP response and abortable wrapper settle', async () => {
  const drain = createRelayDrain();
  const underlying = Promise.withResolvers<void>();
  const response = new EventEmitter();
  const controller = new AbortController();
  const finished = new Promise<void>((resolve) => response.once('close', resolve));
  const reply = drain.run(async () => {
    await abortable(underlying.promise, controller.signal).catch(() => undefined);
    await finished;
  });
  controller.abort();
  await Promise.resolve();
  response.emit('close');
  await reply;
  const done = vi.fn();
  const stopping = drain.wait().then(done);
  await Promise.resolve();
  expect(done).not.toHaveBeenCalled();
  underlying.resolve();
  await stopping;
  expect(done).toHaveBeenCalledOnce();
});

it('includes work started by an admitted operation while the server is draining', async () => {
  const drain = createRelayDrain();
  const admitted = Promise.withResolvers<void>();
  const nested = Promise.withResolvers<void>();
  await drain.run(async () => {
    await abortable(admitted.promise.then(() => {
      void abortable(nested.promise, AbortSignal.abort()).catch(() => undefined);
    }), AbortSignal.abort()).catch(() => undefined);
  });
  let completed = false;
  const stopping = drain.wait().then(() => { completed = true; });
  admitted.resolve();
  await admitted.promise;
  await Promise.resolve();
  expect(completed).toBe(false);
  nested.resolve();
  await stopping;
  expect(completed).toBe(true);
});
