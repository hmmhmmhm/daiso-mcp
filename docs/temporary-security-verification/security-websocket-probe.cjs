const assert = require('node:assert/strict');
const { Miniflare } = require('miniflare');
const WebSocket = require('ws');

async function main() {
  const mf = new Miniflare({
    host: '127.0.0.1',
    port: 0,
    workers: [{ config: { name: 'security-probe', compatibilityDate: '2026-01-01' },
    legacy: { serviceWorkerScript: `addEventListener('fetch', (event) => {
      const pair = new WebSocketPair();
      pair[1].accept();
      pair[1].addEventListener('message', (event) => pair[1].send(event.data));
      event.respondWith(new Response(null, { status: 101, webSocket: pair[0] }));
    });` } }],
  });
  let ws;
  try {
    const address = await mf.ready;
    assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(address.hostname));
    address.protocol = 'ws:';
    ws = new WebSocket(address);
    const result = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('WebSocket probe timeout')), 15000);
      ws.once('error', (error) => { clearTimeout(timer); reject(error); });
      ws.once('open', () => ws.send('isolated-probe'));
      ws.once('message', (data) => { clearTimeout(timer); resolve(data.toString()); });
    });
    assert.equal(result, 'isolated-probe');
  } finally {
    ws?.terminate();
    await mf.dispose();
  }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
