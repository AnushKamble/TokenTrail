import { ERROR_CODES } from '@tokentrail/contracts';
import { validateAuthorizationPayload } from '../security/validation.js';
import { processAuthorization } from '../authorization/authorizationService.js';

/**
 * Registers authorization routes under /v1.
 * @param {import('fastify').FastifyInstance} app
 * @param {{ pool: import('pg').Pool | null }} opts
 */
export async function registerAuthorizationRoutes(app, { pool }) {
  app.post('/v1/authorizations', async (request, reply) => {
    const rawKey = request.headers['idempotency-key'];
    const idempotencyKey = typeof rawKey === 'string' ? rawKey.trim() : '';

    if (!idempotencyKey || idempotencyKey.length > 128) {
      return reply.status(400).send({
        error: {
          code: ERROR_CODES.VALIDATION_ERROR,
          message: 'Idempotency-Key header is required (1-128 characters).',
          requestId: request.id,
        },
      });
    }

    const validation = validateAuthorizationPayload(request.body);
    if (!validation.ok) {
      return reply.status(validation.statusCode).send({
        error: {
          code: validation.code,
          message: validation.message,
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

    const result = await processAuthorization({
      pool,
      payload: validation.value,
      idempotencyKey,
    });

    return reply.status(result.statusCode).send(result.body);
  });
}
