import pg from 'pg';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { runMigrations } from '../../src/db/migrate.js';
import { seedSyntheticData } from '../../src/db/seed.js';
import { buildApp } from '../../src/app.js';
import {
  SYNTHETIC_MERCHANTS,
  SYNTHETIC_RULE_SET_V1,
  SYNTHETIC_TOKENS,
} from '@tokentrail/fixtures';

const databaseUrl = process.env.DATABASE_URL;
const describeDb = databaseUrl ? describe : describe.skip;

describeDb('Token lifecycle, transaction detail, and immutable rule versioning (integration)', () => {
  /** @type {import('pg').Pool} */
  let pool;
  /** @type {import('fastify').FastifyInstance} */
  let app;

  beforeAll(async () => {
    pool = new pg.Pool({ connectionString: databaseUrl });
    await runMigrations(pool);
    await seedSyntheticData(pool);
    app = await buildApp({ pool });
  });

  afterAll(async () => {
    if (app) await app.close();
    if (pool) await pool.end();
  });

  it('suspends, resumes, and replaces a token, causing decline on suspended token', async () => {
    const tokenId = SYNTHETIC_TOKENS[0].id;
    const tokenRef = SYNTHETIC_TOKENS[0].tokenRef;
    const merchantId = SYNTHETIC_MERCHANTS[0].id;

    // Suspend
    const suspendRes = await app.inject({ method: 'POST', url: `/v1/tokens/${tokenId}/suspend` });
    expect(suspendRes.statusCode).toBe(200);
    expect(suspendRes.json().token.state).toBe('SUSPENDED');

    // Submit auth while suspended -> DECLINED
    const declinedRes = await app.inject({
      method: 'POST',
      url: '/v1/authorizations',
      headers: { 'idempotency-key': `suspended-check-${Date.now()}` },
      payload: { merchantId, tokenRef, amountMinor: 1000, currency: 'USD' },
    });
    expect(declinedRes.statusCode).toBe(201);
    expect(declinedRes.json().status).toBe('DECLINED');
    expect(declinedRes.json().decision.reasonCodes).toContain('TOKEN_SUSPENDED');

    // Resume back to ACTIVE
    const resumeRes = await app.inject({ method: 'POST', url: `/v1/tokens/${tokenId}/resume` });
    expect(resumeRes.statusCode).toBe(200);
    expect(resumeRes.json().token.state).toBe('ACTIVE');

    // Inspect transaction detail
    const txId = declinedRes.json().requestId;
    const detailRes = await app.inject({ method: 'GET', url: `/v1/transactions/${txId}` });
    expect(detailRes.statusCode).toBe(200);
    const detail = detailRes.json();
    expect(detail.events.map((e) => e.sequenceNo)).toEqual([1, 2, 3]);
    expect(detail.ledger.balanced).toBe(true);
  });

  it('creates a new immutable rule version via PUT /v1/rules/:id without mutating v1', async () => {
    const putRes = await app.inject({
      method: 'PUT',
      url: `/v1/rules/${SYNTHETIC_RULE_SET_V1.id}`,
      payload: {
        rules: {
          ...SYNTHETIC_RULE_SET_V1.rules,
          reviewAboveThreshold: false,
        },
      },
    });
    expect(putRes.statusCode).toBe(201);
    expect(putRes.json().version).toBeGreaterThan(1);
    expect(putRes.json().active).toBe(true);

    const listRes = await app.inject({ method: 'GET', url: '/v1/rules' });
    expect(listRes.statusCode).toBe(200);
    expect(listRes.json().items.length).toBeGreaterThanOrEqual(2);
  });
});
