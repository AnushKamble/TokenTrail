import pg from 'pg';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { runMigrations } from '../../src/db/migrate.js';
import { seedSyntheticData } from '../../src/db/seed.js';
import { processAuthorization } from '../../src/authorization/authorizationService.js';
import { isLedgerBalanced } from '../../src/ledger/ledgerService.js';
import { SYNTHETIC_MERCHANTS, SYNTHETIC_TOKENS } from '@tokentrail/fixtures';

const databaseUrl = process.env.DATABASE_URL;
const describeDb = databaseUrl ? describe : describe.skip;

describeDb('Authorization atomic writes, idempotency, rollback, and concurrency (integration)', () => {
  /** @type {import('pg').Pool} */
  let pool;

  const basePayload = {
    merchantId: SYNTHETIC_MERCHANTS[0].id,
    tokenRef: SYNTHETIC_TOKENS[0].tokenRef,
    amountMinor: 1500,
    currency: 'USD',
  };

  beforeAll(async () => {
    pool = new pg.Pool({ connectionString: databaseUrl });
    await runMigrations(pool);
    await seedSyntheticData(pool);
  });

  afterAll(async () => {
    if (pool) {
      await pool.end();
    }
  });

  it('commits request, decision, 3 sequenced events, balanced ledger, and outbox atomically and replays idempotently', async () => {
    const key = `auth-atomic-${Date.now()}`;
    const first = await processAuthorization({ pool, payload: basePayload, idempotencyKey: key });
    expect(first.statusCode).toBe(201);
    expect(first.body.status).toBe('APPROVED');
    expect(first.body.idempotentReplay).toBe(false);

    const reqId = first.body.requestId;

    const eventsRes = await pool.query(
      'SELECT sequence_no, event_type FROM transaction_events WHERE request_id = $1 ORDER BY sequence_no',
      [reqId],
    );
    expect(eventsRes.rows.map((r) => r.sequence_no)).toEqual([1, 2, 3]);

    const ledgerRes = await pool.query(
      'SELECT direction, amount_minor, currency FROM ledger_entries WHERE request_id = $1',
      [reqId],
    );
    expect(ledgerRes.rowCount).toBe(2);
    expect(isLedgerBalanced(ledgerRes.rows)).toBe(true);

    const outboxRes = await pool.query(
      'SELECT id FROM outbox_events WHERE aggregate_id = $1',
      [reqId],
    );
    expect(outboxRes.rowCount).toBe(1);

    // Same key + same body -> 200 replay
    const replay = await processAuthorization({ pool, payload: basePayload, idempotencyKey: key });
    expect(replay.statusCode).toBe(200);
    expect(replay.body.idempotentReplay).toBe(true);
    expect(replay.body.requestId).toBe(reqId);

    // Same key + different body -> 409 conflict
    await expect(
      processAuthorization({
        pool,
        payload: { ...basePayload, amountMinor: 1501 },
        idempotencyKey: key,
      }),
    ).rejects.toMatchObject({ statusCode: 409, code: 'IDEMPOTENCY_CONFLICT' });
  });

  it('rolls back all tables cleanly on mid-transaction failure', async () => {
    const key = `auth-rollback-${Date.now()}`;
    await expect(
      processAuthorization({
        pool,
        payload: basePayload,
        idempotencyKey: key,
        beforeCommitHook: async () => {
          throw new Error('simulated mid-transaction failure');
        },
      }),
    ).rejects.toThrow('simulated mid-transaction failure');

    const reqRes = await pool.query(
      'SELECT id FROM authorization_requests WHERE merchant_id = $1 AND idempotency_key = $2',
      [basePayload.merchantId, key],
    );
    expect(reqRes.rowCount).toBe(0);
  });

  it('creates exactly one logical authorization under 20 concurrent identical requests', async () => {
    const key = `auth-concurrent-${Date.now()}`;
    const results = await Promise.all(
      Array.from({ length: 20 }, () =>
        processAuthorization({ pool, payload: basePayload, idempotencyKey: key }),
      ),
    );

    const created = results.filter((r) => r.statusCode === 201);
    const replayed = results.filter((r) => r.statusCode === 200);
    expect(created).toHaveLength(1);
    expect(replayed).toHaveLength(19);

    const requestIds = new Set(results.map((r) => r.body.requestId));
    expect(requestIds.size).toBe(1);
  });

  it('handles concurrent mixed bodies on the same idempotency key with one winner and 409 conflicts', async () => {
    const key = `auth-mixed-${Date.now()}`;
    const settled = await Promise.allSettled([
      ...Array.from({ length: 5 }, () =>
        processAuthorization({ pool, payload: basePayload, idempotencyKey: key }),
      ),
      ...Array.from({ length: 5 }, () =>
        processAuthorization({
          pool,
          payload: { ...basePayload, amountMinor: 1999 },
          idempotencyKey: key,
        }),
      ),
    ]);

    const fulfilled = settled.filter((s) => s.status === 'fulfilled');
    const rejected = settled.filter((s) => s.status === 'rejected');
    expect(fulfilled.length).toBe(5);
    expect(rejected.length).toBe(5);
    for (const r of rejected) {
      expect(r.reason.statusCode).toBe(409);
      expect(r.reason.code).toBe('IDEMPOTENCY_CONFLICT');
    }
  });
});
