import crypto from 'node:crypto';
import { ERROR_CODES } from '@tokentrail/contracts';
import { validateRuleConfig } from '../risk/rulesEngine.js';
import { findForbiddenField } from '../security/validation.js';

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
 * Registers versioned immutable rule-set routes under /v1.
 * @param {import('fastify').FastifyInstance} app
 * @param {{ pool: import('pg').Pool | null }} opts
 */
export async function registerRuleRoutes(app, { pool }) {
  app.get('/v1/rules', async (request, reply) => {
    if (!requirePool(pool, request, reply)) return;
    const res = await pool.query(
      `SELECT id, version, rules_json, active, created_at
       FROM rule_sets
       ORDER BY version DESC`,
    );
    return {
      items: res.rows.map((r) => ({
        id: r.id,
        version: r.version,
        rules: r.rules_json,
        active: r.active,
        createdAt: new Date(r.created_at).toISOString(),
      })),
    };
  });

  // PUT /v1/rules/:id never mutates an existing rule version; it creates a new immutable version.
  app.put('/v1/rules/:id', async (request, reply) => {
    if (!requirePool(pool, request, reply)) return;
    const { id } = request.params;
    if (!UUID_REGEX.test(id)) {
      return reply.status(400).send({
        error: { code: ERROR_CODES.VALIDATION_ERROR, message: 'Invalid rule set id UUID.', requestId: request.id },
      });
    }

    if (findForbiddenField(request.body)) {
      return reply.status(400).send({
        error: {
          code: ERROR_CODES.FORBIDDEN_SENSITIVE_FIELD,
          message: 'Sensitive payment or customer fields are not permitted.',
          requestId: request.id,
        },
      });
    }

    const rules = request.body?.rules;
    const validation = validateRuleConfig(rules);
    if (!validation.ok) {
      return reply.status(400).send({
        error: { code: ERROR_CODES.VALIDATION_ERROR, message: validation.message, requestId: request.id },
      });
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      const existingRes = await client.query('SELECT id FROM rule_sets WHERE id = $1', [id]);
      if (existingRes.rowCount === 0) {
        await client.query('ROLLBACK');
        return reply.status(404).send({
          error: { code: ERROR_CODES.NOT_FOUND, message: 'Rule set not found.', requestId: request.id },
        });
      }

      const maxRes = await client.query('SELECT COALESCE(MAX(version), 0)::int AS max_version FROM rule_sets');
      const nextVersion = maxRes.rows[0].max_version + 1;
      const newId = crypto.randomUUID();

      await client.query('UPDATE rule_sets SET active = false WHERE active = true');
      const insertRes = await client.query(
        `INSERT INTO rule_sets (id, version, rules_json, active)
         VALUES ($1, $2, $3::jsonb, true)
         RETURNING id, version, rules_json, active, created_at`,
        [newId, nextVersion, JSON.stringify(rules)],
      );

      await client.query('COMMIT');
      const row = insertRes.rows[0];
      return reply.status(201).send({
        id: row.id,
        version: row.version,
        rules: row.rules_json,
        active: row.active,
        createdAt: new Date(row.created_at).toISOString(),
      });
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  });
}
