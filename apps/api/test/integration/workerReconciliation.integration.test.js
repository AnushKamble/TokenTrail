import crypto from 'node:crypto';
import pg from 'pg';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { runMigrations } from '../../src/db/migrate.js';
import { seedSyntheticData } from '../../src/db/seed.js';
import { processAuthorization } from '../../src/authorization/authorizationService.js';
import {
  claimOutboxBatch,
  deliverOutboxEventIdempotently,
} from '../../../worker/src/outbox/outboxProcessor.js';
import { runPendingReconciliation } from '../../../worker/src/reconciliation/reconcile.js';
import { buildApp } from '../../src/app.js';
import { SYNTHETIC_ACCOUNTS, SYNTHETIC_MERCHANTS } from '@tokentrail/fixtures';

const databaseUrl = process.env.DATABASE_URL;
const describeDb = databaseUrl ? describe : describe.skip;

describeDb('Outbox lease recovery, idempotent delivery, and reconciliation (integration)', () => {
  /** @type {import('pg').Pool} */
  let pool;
  const isolatedTokenRef = `tok_syn_recon_${Date.now()}`;

  beforeAll(async () => {
    pool = new pg.Pool({ connectionString: databaseUrl });
    await runMigrations(pool);
    await seedSyntheticData(pool);
    await pool.query(
      `INSERT INTO payment_tokens (id, account_id, token_ref, state, expires_at)
       VALUES ($1, $2, $3, 'ACTIVE', '2030-01-01T00:00:00.000Z')`,
      [crypto.randomUUID(), SYNTHETIC_ACCOUNTS[0].id, isolatedTokenRef],
    );
  });

  afterAll(async () => {
    if (pool) await pool.end();
  });

  it('recovers expired outbox lease after simulated worker crash and deduplicates consumer delivery', async () => {
    const auth = await processAuthorization({
      pool,
      payload: {
        merchantId: SYNTHETIC_MERCHANTS[0].id,
        tokenRef: isolatedTokenRef,
        amountMinor: 1100,
        currency: 'USD',
      },
      idempotencyKey: `outbox-test-${Date.now()}`,
    });

    // Simulate worker 1 claiming with 0s lease (immediately expired) and crashing before delivery
    const claimed1 = await claimOutboxBatch(pool, { leaseSeconds: 0, maxAttempts: 5, batchSize: 50 });
    const targetEvent = claimed1.find((e) => e.aggregate_id === auth.body.requestId);
    expect(targetEvent).toBeDefined();

    // Worker 2 restarts and reclaims expired lease
    const claimed2 = await claimOutboxBatch(pool, { leaseSeconds: 30, maxAttempts: 5, batchSize: 50 });
    const reclaimed = claimed2.find((e) => e.id === targetEvent.id);
    expect(reclaimed).toBeDefined();

    let sideEffects = 0;
    const firstDelivery = await deliverOutboxEventIdempotently(pool, reclaimed, {
      onDeliver: () => {
        sideEffects += 1;
      },
    });
    expect(firstDelivery).toEqual({ delivered: true, duplicate: false });
    expect(sideEffects).toBe(1);

    // Duplicate delivery of same event ID has zero additional consumer effect
    const secondDelivery = await deliverOutboxEventIdempotently(pool, reclaimed, {
      onDeliver: () => {
        sideEffects += 1;
      },
    });
    expect(secondDelivery).toEqual({ delivered: false, duplicate: true });
    expect(sideEffects).toBe(1);
  });

  it('detects demo-injected ledger mismatch during reconciliation without mutating ledger history', async () => {
    const prevDemo = process.env.DEMO_FAULT_INJECTION_ENABLED;
    const prevEnv = process.env.NODE_ENV;
    process.env.DEMO_FAULT_INJECTION_ENABLED = 'true';
    process.env.NODE_ENV = 'development';

    const app = await buildApp({ pool });

    try {
      const auth = await processAuthorization({
        pool,
        payload: {
          merchantId: SYNTHETIC_MERCHANTS[0].id,
          tokenRef: isolatedTokenRef,
          amountMinor: 1400,
          currency: 'USD',
        },
        idempotencyKey: `recon-test-${Date.now()}`,
      });
      expect(auth.body.status).toBe('APPROVED');
      const reqId = auth.body.requestId;

      const injectRes = await app.inject({
        method: 'POST',
        url: '/v1/demo/fault-injections',
        payload: { requestId: reqId },
      });
      expect(injectRes.statusCode).toBe(201);

      const beforeLedger = await pool.query(
        'SELECT COUNT(*)::int AS cnt FROM ledger_entries WHERE request_id = $1',
        [reqId],
      );
      expect(beforeLedger.rows[0].cnt).toBe(3);

      const runRes = await app.inject({
        method: 'POST',
        url: '/v1/reconciliation-runs',
        payload: {
          rangeStart: new Date(Date.now() - 3600_000).toISOString(),
          rangeEnd: new Date(Date.now() + 3600_000).toISOString(),
        },
      });
      expect(runRes.statusCode).toBe(202);
      const runId = runRes.json().id;

      await runPendingReconciliation(pool);

      const detailRes = await app.inject({ method: 'GET', url: `/v1/reconciliation-runs/${runId}` });
      expect(detailRes.statusCode).toBe(200);
      const detail = detailRes.json();
      expect(detail.status).toBe('COMPLETED');
      expect(detail.discrepancies.some((d) => d.requestId === reqId && d.code === 'UNBALANCED_LEDGER_POSTINGS')).toBe(true);

      // Ledger history was never mutated by reconciliation
      const afterLedger = await pool.query(
        'SELECT COUNT(*)::int AS cnt FROM ledger_entries WHERE request_id = $1',
        [reqId],
      );
      expect(afterLedger.rows[0].cnt).toBe(3);
    } finally {
      await app.close();
      if (prevDemo === undefined) delete process.env.DEMO_FAULT_INJECTION_ENABLED;
      else process.env.DEMO_FAULT_INJECTION_ENABLED = prevDemo;
      if (prevEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = prevEnv;
    }
  });
});
