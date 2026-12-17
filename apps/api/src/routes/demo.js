import crypto from 'node:crypto';
import { AUTHORIZATION_STATUS, ERROR_CODES, LEDGER_DIRECTION } from '@tokentrail/contracts';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Fault injection is strictly disabled unless explicitly enabled in non-production demo mode.
 * @param {Record<string, string | undefined>} [env]
 */
export function isDemoFaultInjectionEnabled(env = process.env) {
  return env.DEMO_FAULT_INJECTION_ENABLED === 'true' && env.NODE_ENV !== 'production';
}

/**
 * Registers guarded demo-only fault injection route under /v1.
 * @param {import('fastify').FastifyInstance} app
 * @param {{ pool: import('pg').Pool | null, env?: Record<string, string | undefined> }} opts
 */
export async function registerDemoRoutes(app, { pool, env = process.env }) {
  app.post('/v1/demo/fault-injections', async (request, reply) => {
    if (!isDemoFaultInjectionEnabled(env)) {
      return reply.status(403).send({
        error: {
          code: ERROR_CODES.FEATURE_DISABLED,
          message: 'Demo fault injection is disabled outside explicit local demo mode.',
          requestId: request.id,
        },
      });
    }

    if (!pool) {
      return reply.status(503).send({
        error: {
          code: ERROR_CODES.SERVICE_UNAVAILABLE,
          message: 'Database pool is not configured.',
          requestId: request.id,
        },
      });
    }

    const requestedId = request.body?.requestId;
    if (requestedId !== undefined && (typeof requestedId !== 'string' || !UUID_REGEX.test(requestedId))) {
      return reply.status(400).send({
        error: {
          code: ERROR_CODES.VALIDATION_ERROR,
          message: 'requestId must be a valid UUID when provided.',
          requestId: request.id,
        },
      });
    }

    const targetRes = requestedId
      ? await pool.query(
          `SELECT id, currency, status FROM authorization_requests WHERE id = $1`,
          [requestedId],
        )
      : await pool.query(
          `SELECT id, currency, status
           FROM authorization_requests
           WHERE status = $1
           ORDER BY created_at DESC
           LIMIT 1`,
          [AUTHORIZATION_STATUS.APPROVED],
        );

    if (targetRes.rowCount === 0) {
      return reply.status(404).send({
        error: {
          code: ERROR_CODES.NOT_FOUND,
          message: 'No eligible synthetic authorization found for demo fault injection.',
          requestId: request.id,
        },
      });
    }

    const target = targetRes.rows[0];
    const injectedAmount = 100;

    await pool.query(
      `INSERT INTO ledger_entries
         (id, request_id, account_ref, direction, amount_minor, currency, entry_type)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        crypto.randomUUID(),
        target.id,
        'synthetic_demo:fault_injection:unbalanced',
        LEDGER_DIRECTION.DEBIT,
        injectedAmount,
        target.currency,
        'DEMO_INJECTED_MISMATCH',
      ],
    );

    return reply.status(201).send({
      injected: true,
      syntheticDemoOnly: true,
      label: 'DEMO_INJECTED_MISMATCH',
      requestId: target.id,
      amountMinor: injectedAmount,
      currency: target.currency,
    });
  });
}
