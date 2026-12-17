/**
 * Creates a controllable outbox & reconciliation worker handle.
 * Full outbox leasing and reconciliation logic is implemented in Phase 5.
 * @param {object} [options]
 * @param {import('pg').Pool | null} [options.pool]
 * @param {number} [options.pollIntervalMs]
 */
export function createWorker({ pool = null, pollIntervalMs = 1000 } = {}) {
  let timer = null;
  let running = false;

  async function tick() {
    if (!pool) return;
    await pool.query('SELECT 1');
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
        tick().catch(() => {
          // Swallow transient poll errors in scaffold; structured logging added in Phase 5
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
