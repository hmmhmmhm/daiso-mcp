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
} catch (error) {
  const reasons = new Map([
    ['Dtryx quota lock is not provisioned', 'lock-not-provisioned'],
    ['Dtryx quota lock identity changed', 'lock-identity'],
    ['Dtryx quota lock format changed', 'lock-format'],
    ['Dtryx quota checkpoint mismatch', 'checkpoint-mismatch'],
    ['Dtryx quota writer is quarantined', 'writer-quarantined'],
  ]);
  const reason = error?.code === 'ERR_SQLITE_ERROR' && (error.errcode & 255) === 5
    ? 'lock-busy' : reasons.get(error?.message) ?? 'startup-error';
  process.send({ state: 'closed', reason }, () => process.disconnect());
}
