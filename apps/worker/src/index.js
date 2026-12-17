import pg from 'pg';
import { createWorker } from './worker.js';

const databaseUrl = process.env.DATABASE_URL || '';
const pollIntervalMs = Number.parseInt(process.env.WORKER_POLL_INTERVAL_MS || '1000', 10);

const pool = databaseUrl ? new pg.Pool({ connectionString: databaseUrl }) : null;
if (pool) {
  pool.on('error', (err) => {
    console.error('Unexpected PostgreSQL pool error:', err);
  });
}
const worker = createWorker({ pool, pollIntervalMs });

worker.start();

const shutdown = async () => {
  await worker.stop();
  if (pool) {
    await pool.end();
  }
  process.exit(0);
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
