import { processOutboxBatch } from './outbox/outboxProcessor.js';
import { runPendingReconciliation } from './reconciliation/reconcile.js';

/**
 * Creates a controllable outbox & reconciliation worker handle.
 * @param {object} [options]
 * @param {import('pg').Pool | null} [options.pool]
 * @param {number} [options.pollIntervalMs]
 * @param {number} [options.leaseSeconds]
 * @param {number} [options.maxAttempts]
 * @param {(event: any) => Promise<void> | void} [options.onDeliver]
 */
export function createWorker({
  pool = null,
  pollIntervalMs = 1000,
  leaseSeconds = 30,
  maxAttempts = 5,
  onDeliver = null,
} = {}) {
  let timer = null;
  let running = false;

  async function tick() {
    if (!pool) return { outbox: [], reconciliation: null };
    const outbox = await processOutboxBatch(pool, {
      leaseSeconds,
      maxAttempts,
      onDeliver,
    });
    const reconciliation = await runPendingReconciliation(pool);
    return { outbox, reconciliation };
  }

  return {
    isRunning() {
      return running;
    },
    async tick() {
      return tick();
    },
    start() {
      if (running) return;
      running = true;
      timer = setInterval(() => {
        tick().catch((err) => {
          console.error('Worker tick failed:', err?.message || 'unknown error');
        });
      }, pollIntervalMs);
    },
    async stop() {
      running = false;
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
    },
  };
}
