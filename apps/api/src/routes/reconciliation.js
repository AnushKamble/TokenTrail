import crypto from 'node:crypto';
import { ERROR_CODES } from '@tokentrail/contracts';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_RANGE_MS = 31 * 24 * 60 * 60 * 1000;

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
 * Registers reconciliation run routes under /v1.
 * @param {import('fastify').FastifyInstance} app
 * @param {{ pool: import('pg').Pool | null }} opts
 */
export async function registerReconciliationRoutes(app, { pool }) {
  app.post('/v1/reconciliation-runs', async (request, reply) => {
    const { rangeStart, rangeEnd } = request.body || {};
    const startMs = Date.parse(rangeStart);
    const endMs = Date.parse(rangeEnd);

    if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) {
      return reply.status(400).send({
        error: {
          code: ERROR_CODES.VALIDATION_ERROR,
          message: 'rangeStart and rangeEnd must be valid ISO-8601 timestamps.',
          requestId: request.id,
        },
      });
    }

    if (endMs < startMs || endMs - startMs > MAX_RANGE_MS) {
      return reply.status(422).send({
        error: {
          code: ERROR_CODES.DOMAIN_INVALID,
          message: 'Reconciliation range must satisfy 0 <= (rangeEnd - rangeStart) <= 31 days.',
          requestId: request.id,
        },
      });
    }

    if (!requirePool(pool, request, reply)) return;

    const id = crypto.randomUUID();
    const res = await pool.query(
      `INSERT INTO reconciliation_runs (id, range_start, range_end, status)
       VALUES ($1, $2::timestamptz, $3::timestamptz, 'PENDING')
       RETURNING id, range_start, range_end, status, discrepancy_count, created_at`,
      [id, new Date(startMs).toISOString(), new Date(endMs).toISOString()],
    );

    const row = res.rows[0];
    return reply.status(202).send({
      id: row.id,
      rangeStart: new Date(row.range_start).toISOString(),
      rangeEnd: new Date(row.range_end).toISOString(),
      status: row.status,
      discrepancyCount: row.discrepancy_count,
      createdAt: new Date(row.created_at).toISOString(),
    });
  });

  app.get('/v1/reconciliation-runs', async (request, reply) => {
    if (!requirePool(pool, request, reply)) return;
    const res = await pool.query(
      `SELECT id, range_start, range_end, status, discrepancy_count, started_at, finished_at, created_at
       FROM reconciliation_runs
       ORDER BY created_at DESC
       LIMIT 25`,
    );
    return {
      items: res.rows.map(mapRunRow),
    };
  });

  app.get('/v1/reconciliation-runs/:id', async (request, reply) => {
    if (!requirePool(pool, request, reply)) return;
    const { id } = request.params;
    if (!UUID_REGEX.test(id)) {
      return reply.status(400).send({
        error: { code: ERROR_CODES.VALIDATION_ERROR, message: 'Invalid run id UUID.', requestId: request.id },
      });
    }

    const runRes = await pool.query(
      `SELECT id, range_start, range_end, status, discrepancy_count, started_at, finished_at, created_at
       FROM reconciliation_runs
       WHERE id = $1`,
      [id],
    );
    if (runRes.rowCount === 0) {
      return reply.status(404).send({
        error: { code: ERROR_CODES.NOT_FOUND, message: 'Reconciliation run not found.', requestId: request.id },
      });
    }

    const discRes = await pool.query(
      `SELECT id, code, request_id, expected_json, actual_json, resolved_at, created_at
       FROM reconciliation_discrepancies
       WHERE run_id = $1
       ORDER BY created_at ASC`,
      [id],
    );

    return {
      ...mapRunRow(runRes.rows[0]),
      discrepancies: discRes.rows.map((d) => ({
        id: d.id,
        code: d.code,
        requestId: d.request_id,
        expected: d.expected_json,
        actual: d.actual_json,
        resolvedAt: d.resolved_at ? new Date(d.resolved_at).toISOString() : null,
        createdAt: new Date(d.created_at).toISOString(),
      })),
    };
  });
}

function mapRunRow(row) {
  return {
    id: row.id,
    rangeStart: new Date(row.range_start).toISOString(),
    rangeEnd: new Date(row.range_end).toISOString(),
    status: row.status,
    discrepancyCount: row.discrepancy_count,
    startedAt: row.started_at ? new Date(row.started_at).toISOString() : null,
    finishedAt: row.finished_at ? new Date(row.finished_at).toISOString() : null,
    createdAt: new Date(row.created_at).toISOString(),
  };
}
