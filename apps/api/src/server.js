import pg from 'pg';
import { buildApp } from './app.js';
import { assertValidAuthConfig } from './security/auth.js';

assertValidAuthConfig(process.env);

const host = process.env.APP_HOST || '127.0.0.1';
const port = Number.parseInt(process.env.PORT || process.env.API_PORT || '3001', 10);
const databaseUrl = process.env.DATABASE_URL || '';

const pool = databaseUrl
  ? new pg.Pool({ connectionString: databaseUrl })
  : null;

const app = await buildApp({ pool, logger: true });

try {
  await app.listen({ host, port });
} catch (err) {
  app.log.error({ err }, 'Failed to start TokenTrail API');
  if (pool) {
    await pool.end();
  }
  process.exit(1);
}

const shutdown = async () => {
  await app.close();
  if (pool) {
    await pool.end();
  }
  process.exit(0);
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
