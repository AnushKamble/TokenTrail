import crypto from 'node:crypto';
import { ERROR_CODES, TOKEN_STATE } from '@tokentrail/contracts';
import { assertTokenTransition } from './stateMachine.js';

function domainError(statusCode, code, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.code = code;
  return err;
}

/**
 * Lists synthetic tokens with optional merchantId/state filters and cursor pagination.
 */
export async function listTokens(pool, { merchantId = null, state = null, cursor = null, limit = 25 } = {}) {
  const safeLimit = Math.min(Math.max(Number(limit) || 25, 1), 100);
  const params = [];
  const where = [];

  if (merchantId) {
    params.push(merchantId);
    where.push(`a.merchant_id = $${params.length}`);
  }
  if (state) {
    params.push(state);
    where.push(`t.state = $${params.length}`);
  }
  if (cursor) {
    const [cursorTs, cursorId] = cursor.split('|');
    if (cursorTs && cursorId) {
      params.push(cursorTs, cursorId);
      where.push(`(t.created_at, t.id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`);
    }
  }

  params.push(safeLimit + 1);
  const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';

  const res = await pool.query(
    `SELECT t.id, t.account_id, a.merchant_id, a.display_alias, t.token_ref, t.state,
            t.expires_at, t.replaced_by_id, t.created_at, t.updated_at
     FROM payment_tokens t
     JOIN synthetic_accounts a ON a.id = t.account_id
     ${whereSql}
     ORDER BY t.created_at DESC, t.id DESC
     LIMIT $${params.length}`,
    params,
  );

  const hasMore = res.rows.length > safeLimit;
  const items = res.rows.slice(0, safeLimit).map(mapTokenRow);
  const last = items[items.length - 1];
  const nextCursor = hasMore && last ? `${last.createdAt}|${last.id}` : null;

  return { items, nextCursor };
}

export async function getTokenById(pool, tokenId) {
  const res = await pool.query(
    `SELECT t.id, t.account_id, a.merchant_id, a.display_alias, t.token_ref, t.state,
            t.expires_at, t.replaced_by_id, t.created_at, t.updated_at
     FROM payment_tokens t
     JOIN synthetic_accounts a ON a.id = t.account_id
     WHERE t.id = $1`,
    [tokenId],
  );
  if (res.rowCount === 0) {
    throw domainError(404, ERROR_CODES.NOT_FOUND, 'Synthetic token not found.');
  }
  return mapTokenRow(res.rows[0]);
}

/**
 * Transitions a token centrally inside a DB transaction and emits an outbox event.
 */
export async function transitionToken(pool, { tokenId, targetState }) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const lockRes = await client.query(
      `SELECT t.id, t.account_id, a.merchant_id, a.display_alias, t.token_ref, t.state,
              t.expires_at, t.replaced_by_id, t.created_at, t.updated_at
       FROM payment_tokens t
       JOIN synthetic_accounts a ON a.id = t.account_id
       WHERE t.id = $1
       FOR UPDATE OF t`,
      [tokenId],
    );

    if (lockRes.rowCount === 0) {
      throw domainError(404, ERROR_CODES.NOT_FOUND, 'Synthetic token not found.');
    }

    const current = lockRes.rows[0];
    assertTokenTransition(current.state, targetState);

    let replacementToken = null;
    let replacedById = current.replaced_by_id;

    if (targetState === TOKEN_STATE.REPLACED) {
      const newId = crypto.randomUUID();
      const newRef = `tok_syn_${crypto.randomBytes(6).toString('hex')}`;
      const newExpiresAt = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString();

      const insertNew = await client.query(
        `INSERT INTO payment_tokens (id, account_id, token_ref, state, expires_at)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, account_id, token_ref, state, expires_at, replaced_by_id, created_at, updated_at`,
        [newId, current.account_id, newRef, TOKEN_STATE.ACTIVE, newExpiresAt],
      );
      replacementToken = mapTokenRow({
        ...insertNew.rows[0],
        merchant_id: current.merchant_id,
        display_alias: current.display_alias,
      });
      replacedById = newId;
    }

    const updateRes = await client.query(
      `UPDATE payment_tokens
       SET state = $1, replaced_by_id = $2, updated_at = now()
       WHERE id = $3
       RETURNING id, account_id, token_ref, state, expires_at, replaced_by_id, created_at, updated_at`,
      [targetState, replacedById, tokenId],
    );

    const updatedToken = mapTokenRow({
      ...updateRes.rows[0],
      merchant_id: current.merchant_id,
      display_alias: current.display_alias,
    });

    await client.query(
      `INSERT INTO outbox_events
         (id, aggregate_type, aggregate_id, event_type, sequence_no, payload)
       VALUES (
         $1,
         'payment_token',
         $2,
         $3,
         (SELECT COALESCE(MAX(sequence_no), 0) + 1 FROM outbox_events WHERE aggregate_type = 'payment_token' AND aggregate_id = $2),
         $4::jsonb
       )`,
      [
        crypto.randomUUID(),
        tokenId,
        `token.${targetState.toLowerCase()}`,
        JSON.stringify({
          tokenId,
          previousState: current.state,
          newState: targetState,
          replacedById,
        }),
      ],
    );

    await client.query('COMMIT');
    return { token: updatedToken, replacementToken };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

function mapTokenRow(row) {
  return {
    id: row.id,
    accountId: row.account_id,
    merchantId: row.merchant_id,
    accountAlias: row.display_alias,
    tokenRef: row.token_ref,
    state: row.state,
    expiresAt: new Date(row.expires_at).toISOString(),
    replacedById: row.replaced_by_id,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}
