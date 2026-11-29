import { openSharedDtryxQuota } from '../../../scripts/relay/dtryx-quota-lifecycle.ts';

try {
  const quota = await openSharedDtryxQuota(process.argv[2]);
  process.on('message', async (action) => {
    try {
      if (action === 'charge') process.send(await quota() ? 'charged' : 'limited');
      if (action === 'shutdown') {
        await quota.finishShutdown();
        process.disconnect();
      }
      if (action === 'freeze') {
        await quota.freezeAndExport();
        process.send('frozen');
      }
    } catch {
      process.send('failed');
    }
  });
  process.send('ready');
} catch {
  process.send('closed', () => process.disconnect());
}
