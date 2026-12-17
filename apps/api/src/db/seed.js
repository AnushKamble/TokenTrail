import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import {
  SYNTHETIC_ACCOUNTS,
  SYNTHETIC_MERCHANTS,
  SYNTHETIC_RULE_SET_V1,
  SYNTHETIC_TOKENS,
} from '@tokentrail/fixtures';

/**
 * Seeds synthetic merchants, accounts, tokens, and rule_set v1 idempotently.
 * @param {import('pg').Pool} pool
 */
export async function seedSyntheticData(pool) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    for (const merchant of SYNTHETIC_MERCHANTS) {
      await client.query(
        `INSERT INTO merchants (id, name, config_json, active)
         VALUES ($1, $2, $3::jsonb, $4)
         ON CONFLICT (id) DO NOTHING`,
        [merchant.id, merchant.name, JSON.stringify(merchant.config), merchant.active],
      );
    }

    for (const account of SYNTHETIC_ACCOUNTS) {
      await client.query(
        `INSERT INTO synthetic_accounts (id, merchant_id, display_alias, status)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (id) DO NOTHING`,
        [account.id, account.merchantId, account.displayAlias, account.status],
      );
    }

    for (const token of SYNTHETIC_TOKENS) {
      await client.query(
        `INSERT INTO payment_tokens (id, account_id, token_ref, state, expires_at)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (id) DO NOTHING`,
        [token.id, token.accountId, token.tokenRef, token.state, token.expiresAt],
      );
    }

    await client.query(
      `INSERT INTO rule_sets (id, version, rules_json, active)
       VALUES ($1, $2, $3::jsonb, $4)
       ON CONFLICT (id) DO NOTHING`,
      [
        SYNTHETIC_RULE_SET_V1.id,
        SYNTHETIC_RULE_SET_V1.version,
        JSON.stringify(SYNTHETIC_RULE_SET_V1.rules),
        SYNTHETIC_RULE_SET_V1.active,
      ],
    );

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isCli) {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    console.error('DATABASE_URL is required to seed synthetic data.');
    process.exit(1);
  }
  const pool = new pg.Pool({ connectionString: databaseUrl });
  try {
    await seedSyntheticData(pool);
    console.log('Synthetic seed data applied.');
  } finally {
    await pool.end();
  }
}
