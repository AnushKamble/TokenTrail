import pg from 'pg';
import { createWorker } from '@tokentrail/worker';
import { buildApp } from './app.js';
import { assertValidAuthConfig } from './security/auth.js';

assertValidAuthConfig(process.env);

const host = process.env.APP_HOST || '127.0.0.1';
const port = Number.parseInt(process.env.PORT || process.env.API_PORT || '3001', 10);
const databaseUrl = process.env.DATABASE_URL || '';

const pool = databaseUrl
  ? new pg.Pool({
      connectionString: databaseUrl,
      connectionTimeoutMillis: 8000,
      idleTimeoutMillis: 30000,
      query_timeout: 10000,
    })
  : null;

if (pool) {
  pool.on('error', (err) => {
    console.error('Unexpected PostgreSQL pool error:', err);
  });
}

const app = await buildApp({ pool, logger: true });

let embeddedWorker = null;
if (process.env.ENABLE_EMBEDDED_WORKER === 'true' && pool) {
  const pollIntervalMs = Number.parseInt(process.env.WORKER_POLL_INTERVAL_MS || '2000', 10);
  embeddedWorker = createWorker({ pool, pollIntervalMs });
  embeddedWorker.start();
}

try {
  await app.listen({ host, port });
} catch (err) {
  app.log.error({ err }, 'Failed to start TokenTrail API');
  if (embeddedWorker) {
    await embeddedWorker.stop();
  }
  if (pool) {
    await pool.end();
  }
  process.exit(1);
}

const shutdown = async () => {
  if (embeddedWorker) {
    await embeddedWorker.stop();
  }
  await app.close();
  if (pool) {
    await pool.end();
  }
  process.exit(0);
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
