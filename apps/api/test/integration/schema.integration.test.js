import crypto from 'node:crypto';
import pg from 'pg';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { runMigrations } from '../../src/db/migrate.js';
import { seedSyntheticData } from '../../src/db/seed.js';
import {
  SYNTHETIC_MERCHANTS,
  SYNTHETIC_RULE_SET_V1,
  SYNTHETIC_TOKENS,
} from '@tokentrail/fixtures';

const databaseUrl = process.env.DATABASE_URL;
const describeDb = databaseUrl ? describe : describe.skip;

describeDb('PostgreSQL schema, constraints, and triggers (integration)', () => {
  /** @type {import('pg').Pool} */
  let pool;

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

  it('enforces idempotency uniqueness, append-only triggers, and rule immutability', async () => {
    const reqId = crypto.randomUUID();
    const idemKey = `it-key-${Date.now()}`;
    const merchantId = SYNTHETIC_MERCHANTS[0].id;
    const tokenId = SYNTHETIC_TOKENS[0].id;
    const ruleSetId = SYNTHETIC_RULE_SET_V1.id;

    await pool.query(
      `INSERT INTO authorization_requests
         (id, merchant_id, idempotency_key, request_hash, amount_minor, currency, token_id, status, rule_set_id)
       VALUES ($1, $2, $3, 'hash-1', 1200, 'USD', $4, 'APPROVED', $5)`,
      [reqId, merchantId, idemKey, tokenId, ruleSetId],
    );

    // Duplicate (merchant_id, idempotency_key) must fail
    await expect(
      pool.query(
        `INSERT INTO authorization_requests
           (id, merchant_id, idempotency_key, request_hash, amount_minor, currency, token_id, status, rule_set_id)
         VALUES ($1, $2, $3, 'hash-2', 1200, 'USD', $4, 'APPROVED', $5)`,
        [crypto.randomUUID(), merchantId, idemKey, tokenId, ruleSetId],
      ),
    ).rejects.toThrow();

    // Append-only trigger on transaction_events
    const eventId = crypto.randomUUID();
    await pool.query(
      `INSERT INTO transaction_events (id, request_id, event_type, sequence_no, payload)
       VALUES ($1, $2, 'AUTH_APPROVED', 1, '{}'::jsonb)`,
      [eventId, reqId],
    );

    await expect(
      pool.query(`UPDATE transaction_events SET event_type = 'MUTATED' WHERE id = $1`, [eventId]),
    ).rejects.toThrow(/append-only/);

    await expect(
      pool.query(`DELETE FROM transaction_events WHERE id = $1`, [eventId]),
    ).rejects.toThrow(/append-only/);

    // Referenced rule_sets row cannot mutate rules_json
    await expect(
      pool.query(`UPDATE rule_sets SET rules_json = '{}'::jsonb WHERE id = $1`, [ruleSetId]),
    ).rejects.toThrow(/immutable/);
  });
});
