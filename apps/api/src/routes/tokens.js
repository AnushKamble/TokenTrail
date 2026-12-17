import { ERROR_CODES, TOKEN_STATE } from '@tokentrail/contracts';
import { getTokenById, listTokens, transitionToken } from '../tokens/tokenService.js';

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
 * Registers token query & lifecycle routes under /v1.
 * @param {import('fastify').FastifyInstance} app
 * @param {{ pool: import('pg').Pool | null }} opts
 */
export async function registerTokenRoutes(app, { pool }) {
  app.get('/v1/tokens', async (request, reply) => {
    if (!requirePool(pool, request, reply)) return;
    const { merchantId, state, cursor, limit } = request.query || {};
    if (merchantId && !UUID_REGEX.test(merchantId)) {
      return reply.status(400).send({
        error: { code: ERROR_CODES.VALIDATION_ERROR, message: 'Invalid merchantId UUID.', requestId: request.id },
      });
    }
    if (state && !Object.values(TOKEN_STATE).includes(state)) {
      return reply.status(400).send({
        error: { code: ERROR_CODES.VALIDATION_ERROR, message: 'Invalid token state filter.', requestId: request.id },
      });
    }
    return listTokens(pool, { merchantId, state, cursor, limit });
  });

  app.get('/v1/tokens/:id', async (request, reply) => {
    if (!requirePool(pool, request, reply)) return;
    const { id } = request.params;
    if (!UUID_REGEX.test(id)) {
      return reply.status(400).send({
        error: { code: ERROR_CODES.VALIDATION_ERROR, message: 'Invalid token id UUID.', requestId: request.id },
      });
    }
    return getTokenById(pool, id);
  });

  const actionMap = [
    ['suspend', TOKEN_STATE.SUSPENDED],
    ['resume', TOKEN_STATE.ACTIVE],
    ['replace', TOKEN_STATE.REPLACED],
    ['expire', TOKEN_STATE.EXPIRED],
  ];

  for (const [action, targetState] of actionMap) {
    app.post(`/v1/tokens/:id/${action}`, async (request, reply) => {
      if (!requirePool(pool, request, reply)) return;
      const { id } = request.params;
      if (!UUID_REGEX.test(id)) {
        return reply.status(400).send({
          error: { code: ERROR_CODES.VALIDATION_ERROR, message: 'Invalid token id UUID.', requestId: request.id },
        });
      }
      return transitionToken(pool, { tokenId: id, targetState });
    });
  }
}
