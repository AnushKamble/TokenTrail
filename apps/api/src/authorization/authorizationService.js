import crypto from 'node:crypto';
import { AUTHORIZATION_STATUS, ERROR_CODES } from '@tokentrail/contracts';
import { assertAuthorizationTransition } from './stateMachine.js';
import { evaluateRules } from '../risk/rulesEngine.js';
import { buildAuthorizationLedgerEntries, isLedgerBalanced } from '../ledger/ledgerService.js';
import { canonicalRequestHash } from '../security/validation.js';

function domainError(statusCode, code, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.code = code;
  return err;
}

/**
 * Processes a synthetic authorization request atomically in a single PostgreSQL transaction.
 * Concurrent same-key requests serialize on token lock + DB unique constraint (merchant_id, idempotency_key).
 *
 * @param {object} params
 * @param {import('pg').Pool} params.pool
 * @param {{ merchantId: string, tokenRef: string, amountMinor: number, currency: string }} params.payload
 * @param {string} params.idempotencyKey
 * @param {Function} [params.beforeCommitHook] Optional test hook to simulate mid-transaction failure.
 */
export async function processAuthorization({
  pool,
  payload,
  idempotencyKey,
  beforeCommitHook = null,
}) {
  const requestHash = canonicalRequestHash(payload);
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const merchantRes = await client.query(
      `SELECT id, name, config_json, active
       FROM merchants
       WHERE id = $1`,
      [payload.merchantId],
    );
    if (merchantRes.rowCount === 0) {
      throw domainError(404, ERROR_CODES.NOT_FOUND, 'Synthetic merchant not found.');
    }
    const merchantRow = merchantRes.rows[0];
    const merchant = {
      id: merchantRow.id,
      name: merchantRow.name,
      config: merchantRow.config_json,
      active: merchantRow.active,
    };

    const tokenRes = await client.query(
      `SELECT t.id, t.account_id, t.token_ref, t.state, t.expires_at
       FROM payment_tokens t
       JOIN synthetic_accounts a ON a.id = t.account_id
       WHERE t.token_ref = $1 AND a.merchant_id = $2
       FOR UPDATE OF t`,
      [payload.tokenRef, payload.merchantId],
    );
    if (tokenRes.rowCount === 0) {
      throw domainError(404, ERROR_CODES.NOT_FOUND, 'Synthetic token not found for merchant.');
    }
    const tokenRow = tokenRes.rows[0];
    const token = {
      id: tokenRow.id,
      accountId: tokenRow.account_id,
      tokenRef: tokenRow.token_ref,
      state: tokenRow.state,
      expiresAt: tokenRow.expires_at,
    };

    const ruleRes = await client.query(
      `SELECT id, version, rules_json
       FROM rule_sets
       WHERE active = true
       ORDER BY version DESC
       LIMIT 1`,
    );
    if (ruleRes.rowCount === 0) {
      throw domainError(503, ERROR_CODES.SERVICE_UNAVAILABLE, 'No active synthetic rule set configured.');
    }
    const ruleRow = ruleRes.rows[0];
    const ruleSet = {
      id: ruleRow.id,
      version: ruleRow.version,
      rules: ruleRow.rules_json,
    };

    const requestId = crypto.randomUUID();

    const insertRes = await client.query(
      `INSERT INTO authorization_requests
         (id, merchant_id, idempotency_key, request_hash, amount_minor, currency, token_id, status, rule_set_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (merchant_id, idempotency_key) DO NOTHING
       RETURNING id, created_at`,
      [
        requestId,
        payload.merchantId,
        idempotencyKey,
        requestHash,
        payload.amountMinor,
        payload.currency,
        token.id,
        AUTHORIZATION_STATUS.RECEIVED,
        ruleSet.id,
      ],
    );

    if (insertRes.rowCount === 0) {
      await client.query('ROLLBACK');
      const existingRes = await client.query(
        `SELECT id, request_hash, response_json
         FROM authorization_requests
         WHERE merchant_id = $1 AND idempotency_key = $2`,
        [payload.merchantId, idempotencyKey],
      );
      if (existingRes.rowCount === 0) {
        throw domainError(500, ERROR_CODES.INTERNAL_ERROR, 'Idempotency record lookup failed.');
      }
      const existing = existingRes.rows[0];
      if (existing.request_hash !== requestHash) {
        throw domainError(
          409,
          ERROR_CODES.IDEMPOTENCY_CONFLICT,
          'Idempotency-Key was already used with a different request payload.',
        );
      }
      return {
        statusCode: 200,
        body: {
          ...existing.response_json,
          idempotentReplay: true,
        },
      };
    }

    const createdAt = insertRes.rows[0].created_at;

    const velocityRes = await client.query(
      `SELECT COUNT(*)::int AS cnt
       FROM authorization_requests
       WHERE token_id = $1
         AND created_at >= now() - interval '1 minute'
         AND id <> $2`,
      [token.id, requestId],
    );
    const recentCountLastMinute = velocityRes.rows[0]?.cnt ?? 0;

    // Centralized state machine transitions
    assertAuthorizationTransition(AUTHORIZATION_STATUS.RECEIVED, AUTHORIZATION_STATUS.VALIDATED);

    const decision = evaluateRules({
      ruleSet,
      token,
      merchant,
      amountMinor: payload.amountMinor,
      currency: payload.currency,
      recentCountLastMinute,
    });

    assertAuthorizationTransition(AUTHORIZATION_STATUS.VALIDATED, decision.outcome);

    const responsePayload = {
      requestId,
      merchantId: payload.merchantId,
      tokenId: token.id,
      tokenRef: token.tokenRef,
      amountMinor: payload.amountMinor,
      currency: payload.currency,
      status: decision.outcome,
      decision: {
        outcome: decision.outcome,
        ruleVersion: decision.ruleVersion,
        reasonCodes: decision.reasonCodes,
      },
      idempotencyKey,
      createdAt: new Date(createdAt).toISOString(),
    };

    await client.query(
      `UPDATE authorization_requests
       SET status = $1, response_json = $2::jsonb
       WHERE id = $3`,
      [decision.outcome, JSON.stringify(responsePayload), requestId],
    );

    await client.query(
      `INSERT INTO risk_decisions
         (id, request_id, outcome, score, rule_version, reason_codes, feature_snapshot)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
      [
        crypto.randomUUID(),
        requestId,
        decision.outcome,
        null,
        decision.ruleVersion,
        decision.reasonCodes,
        JSON.stringify(decision.featureSnapshot),
      ],
    );

    const events = [
      {
        sequenceNo: 1,
        eventType: 'AUTH_RECEIVED',
        payload: { merchantId: payload.merchantId, amountMinor: payload.amountMinor, currency: payload.currency },
      },
      {
        sequenceNo: 2,
        eventType: 'AUTH_VALIDATED',
        payload: { tokenRef: token.tokenRef, tokenState: token.state },
      },
      {
        sequenceNo: 3,
        eventType: `AUTH_${decision.outcome}`,
        payload: { outcome: decision.outcome, ruleVersion: decision.ruleVersion, reasonCodes: decision.reasonCodes },
      },
    ];

    for (const evt of events) {
      await client.query(
        `INSERT INTO transaction_events (id, request_id, event_type, sequence_no, payload)
         VALUES ($1, $2, $3, $4, $5::jsonb)`,
        [crypto.randomUUID(), requestId, evt.eventType, evt.sequenceNo, JSON.stringify(evt.payload)],
      );
    }

    if (decision.outcome === AUTHORIZATION_STATUS.APPROVED) {
      const ledgerEntries = buildAuthorizationLedgerEntries({
        requestId,
        accountId: token.accountId,
        merchantId: payload.merchantId,
        amountMinor: payload.amountMinor,
        currency: payload.currency,
      });

      if (!isLedgerBalanced(ledgerEntries)) {
        throw new Error('Ledger invariant violated: postings must sum to zero.');
      }

      for (const entry of ledgerEntries) {
        await client.query(
          `INSERT INTO ledger_entries
             (id, request_id, account_ref, direction, amount_minor, currency, entry_type)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [
            entry.id,
            entry.requestId,
            entry.accountRef,
            entry.direction,
            entry.amountMinor,
            entry.currency,
            entry.entryType,
          ],
        );
      }
    }

    await client.query(
      `INSERT INTO outbox_events
         (id, aggregate_type, aggregate_id, event_type, sequence_no, payload)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
      [
        crypto.randomUUID(),
        'authorization_request',
        requestId,
        'authorization.decided',
        1,
        JSON.stringify({
          requestId,
          merchantId: payload.merchantId,
          outcome: decision.outcome,
          ruleVersion: decision.ruleVersion,
          amountMinor: payload.amountMinor,
          currency: payload.currency,
        }),
      ],
    );

    if (typeof beforeCommitHook === 'function') {
      await beforeCommitHook(client);
    }

    await client.query('COMMIT');

    return {
      statusCode: 201,
      body: {
        ...responsePayload,
        idempotentReplay: false,
      },
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
