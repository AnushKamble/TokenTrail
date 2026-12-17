import { AUTHORIZATION_STATUS, ERROR_CODES } from '@tokentrail/contracts';
import { computeNetByCurrency, isLedgerBalanced } from '../ledger/ledgerService.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function requirePool(pool, request, reply) {
  if (!pool) {
    reply.status(503).send({
      error: {
        code: ERROR_CODES.SERVICE_UNAVAILABLE,
        message: 'Database pool is not configured.',
        requestId: request.id,
      },
    });
    return false;
  }
  return true;
}

/**
 * Registers merchant lookup and transaction search/detail routes under /v1.
 * @param {import('fastify').FastifyInstance} app
 * @param {{ pool: import('pg').Pool | null }} opts
 */
export async function registerTransactionRoutes(app, { pool }) {
  app.get('/v1/merchants', async (request, reply) => {
    if (!requirePool(pool, request, reply)) return;
    const res = await pool.query(
      `SELECT id, name, config_json, active, created_at
       FROM merchants
       ORDER BY name ASC`,
    );
    return {
      items: res.rows.map((r) => ({
        id: r.id,
        name: r.name,
        config: r.config_json,
        active: r.active,
        createdAt: new Date(r.created_at).toISOString(),
      })),
    };
  });

  app.get('/v1/transactions', async (request, reply) => {
    if (!requirePool(pool, request, reply)) return;
    const { status, merchantId, from, to, cursor, limit } = request.query || {};
    const safeLimit = Math.min(Math.max(Number(limit) || 25, 1), 100);
    const params = [];
    const where = [];

    if (status) {
      if (!Object.values(AUTHORIZATION_STATUS).includes(status)) {
        return reply.status(400).send({
          error: { code: ERROR_CODES.VALIDATION_ERROR, message: 'Invalid status filter.', requestId: request.id },
        });
      }
      params.push(status);
      where.push(`ar.status = $${params.length}`);
    }

    if (merchantId) {
      if (!UUID_REGEX.test(merchantId)) {
        return reply.status(400).send({
          error: { code: ERROR_CODES.VALIDATION_ERROR, message: 'Invalid merchantId UUID.', requestId: request.id },
        });
      }
      params.push(merchantId);
      where.push(`ar.merchant_id = $${params.length}`);
    }

    if (from) {
      params.push(from);
      where.push(`ar.created_at >= $${params.length}::timestamptz`);
    }

    if (to) {
      params.push(to);
      where.push(`ar.created_at <= $${params.length}::timestamptz`);
    }

    if (cursor) {
      const [cursorTs, cursorId] = cursor.split('|');
      if (cursorTs && cursorId && UUID_REGEX.test(cursorId)) {
        params.push(cursorTs, cursorId);
        where.push(`(ar.created_at, ar.id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`);
      }
    }

    params.push(safeLimit + 1);
    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';

    const res = await pool.query(
      `SELECT ar.id, ar.merchant_id, m.name AS merchant_name, ar.token_id, pt.token_ref,
              ar.amount_minor, ar.currency, ar.status, ar.idempotency_key, ar.created_at,
              rd.outcome, rd.rule_version, rd.reason_codes
       FROM authorization_requests ar
       JOIN merchants m ON m.id = ar.merchant_id
       JOIN payment_tokens pt ON pt.id = ar.token_id
       LEFT JOIN risk_decisions rd ON rd.request_id = ar.id
       ${whereSql}
       ORDER BY ar.created_at DESC, ar.id DESC
       LIMIT $${params.length}`,
      params,
    );

    const hasMore = res.rows.length > safeLimit;
    const items = res.rows.slice(0, safeLimit).map((r) => ({
      requestId: r.id,
      merchantId: r.merchant_id,
      merchantName: r.merchant_name,
      tokenId: r.token_id,
      tokenRef: r.token_ref,
      amountMinor: Number(r.amount_minor),
      currency: r.currency,
      status: r.status,
      idempotencyKey: r.idempotency_key,
      decision: r.outcome
        ? {
            outcome: r.outcome,
            ruleVersion: r.rule_version,
            reasonCodes: r.reason_codes,
          }
        : null,
      createdAt: new Date(r.created_at).toISOString(),
    }));

    const last = items[items.length - 1];
    const nextCursor = hasMore && last ? `${last.createdAt}|${last.requestId}` : null;
    return { items, nextCursor };
  });

  app.get('/v1/transactions/:id', async (request, reply) => {
    if (!requirePool(pool, request, reply)) return;
    const { id } = request.params;
    if (!UUID_REGEX.test(id)) {
      return reply.status(400).send({
        error: { code: ERROR_CODES.VALIDATION_ERROR, message: 'Invalid transaction id UUID.', requestId: request.id },
      });
    }

    const reqRes = await pool.query(
      `SELECT ar.id, ar.merchant_id, m.name AS merchant_name, ar.token_id, pt.token_ref,
              ar.amount_minor, ar.currency, ar.status, ar.idempotency_key, ar.request_hash,
              ar.rule_set_id, ar.created_at
       FROM authorization_requests ar
       JOIN merchants m ON m.id = ar.merchant_id
       JOIN payment_tokens pt ON pt.id = ar.token_id
       WHERE ar.id = $1`,
      [id],
    );

    if (reqRes.rowCount === 0) {
      return reply.status(404).send({
        error: { code: ERROR_CODES.NOT_FOUND, message: 'Transaction not found.', requestId: request.id },
      });
    }

    const row = reqRes.rows[0];
    const [decisionRes, eventsRes, ledgerRes] = await Promise.all([
      pool.query(
        `SELECT outcome, score, rule_version, reason_codes, feature_snapshot, created_at
         FROM risk_decisions WHERE request_id = $1`,
        [id],
      ),
      pool.query(
        `SELECT id, event_type, sequence_no, payload, created_at
         FROM transaction_events WHERE request_id = $1 ORDER BY sequence_no ASC`,
        [id],
      ),
      pool.query(
        `SELECT id, account_ref, direction, amount_minor, currency, entry_type, created_at
         FROM ledger_entries WHERE request_id = $1 ORDER BY created_at ASC, id ASC`,
        [id],
      ),
    ]);

    const decisionRow = decisionRes.rows[0] || null;
    const ledgerEntries = ledgerRes.rows.map((l) => ({
      id: l.id,
      accountRef: l.account_ref,
      direction: l.direction,
      amountMinor: Number(l.amount_minor),
      currency: l.currency,
      entryType: l.entry_type,
      createdAt: new Date(l.created_at).toISOString(),
    }));

    return {
      requestId: row.id,
      merchantId: row.merchant_id,
      merchantName: row.merchant_name,
      tokenId: row.token_id,
      tokenRef: row.token_ref,
      amountMinor: Number(row.amount_minor),
      currency: row.currency,
      status: row.status,
      idempotency: {
        key: row.idempotency_key,
        requestHash: row.request_hash,
      },
      decision: decisionRow
        ? {
            outcome: decisionRow.outcome,
            ruleVersion: decisionRow.rule_version,
            reasonCodes: decisionRow.reason_codes,
            featureSnapshot: decisionRow.feature_snapshot,
            createdAt: new Date(decisionRow.created_at).toISOString(),
          }
        : null,
      events: eventsRes.rows.map((e) => ({
        id: e.id,
        eventType: e.event_type,
        sequenceNo: e.sequence_no,
        payload: e.payload,
        createdAt: new Date(e.created_at).toISOString(),
      })),
      ledger: {
        entries: ledgerEntries,
        netByCurrency: computeNetByCurrency(ledgerEntries),
        balanced: isLedgerBalanced(ledgerEntries),
      },
      createdAt: new Date(row.created_at).toISOString(),
    };
  });
}
