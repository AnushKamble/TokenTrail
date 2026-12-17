import crypto from 'node:crypto';
import { ERROR_CODES } from '@tokentrail/contracts';

function timingSafeMatch(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Determines whether operator authentication is enforced.
 * Enforced automatically in production or whenever AUTH_REQUIRED=true or OPERATOR_AUTH_TOKEN is set.
 */
export function isAuthEnforced(env = process.env) {
  if (env.NODE_ENV === 'production') return true;
  if (env.AUTH_REQUIRED === 'true') return true;
  return Boolean(env.OPERATOR_AUTH_TOKEN);
}

/**
 * Validates auth configuration before binding a network port in production/auth-required mode.
 */
export function assertValidAuthConfig(env = process.env) {
  if (!isAuthEnforced(env)) return;
  const opToken = env.OPERATOR_AUTH_TOKEN || '';
  if (opToken.length < 16) {
    throw new Error('OPERATOR_AUTH_TOKEN must be at least 16 characters when authentication is enabled.');
  }
}

/**
 * Extracts and verifies a Bearer token, returning `{ role }` or `null`.
 */
export function authenticateBearer(authHeader, env = process.env) {
  if (typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  const token = authHeader.slice(7).trim();
  if (!token) return null;

  const adminToken = env.ADMIN_AUTH_TOKEN;
  if (adminToken && timingSafeMatch(token, adminToken)) {
    return { role: 'admin' };
  }

  const operatorToken = env.OPERATOR_AUTH_TOKEN;
  if (operatorToken && timingSafeMatch(token, operatorToken)) {
    return { role: adminToken ? 'operator' : 'admin' };
  }

  return null;
}

const PUBLIC_PATHS = new Set(['/', '/v1/health', '/v1/ready', '/v1/openapi.json']);

/**
 * Registers authentication, RBAC, and safe audit logging hooks on Fastify.
 * @param {import('fastify').FastifyInstance} app
 * @param {{ env?: Record<string, string | undefined> }} [opts]
 */
export function registerAuthAndAudit(app, { env = process.env } = {}) {
  app.addHook('onRequest', async (request, reply) => {
    const rawPath = request.url.split('?')[0];
    const path = rawPath.replace(/\/+$/, '') || '/';
    if (request.method === 'OPTIONS' || PUBLIC_PATHS.has(path)) {
      return;
    }

    if (!isAuthEnforced(env)) {
      request.actor = { role: 'local-dev' };
      return;
    }

    const actor = authenticateBearer(request.headers.authorization, env);
    if (!actor) {
      return reply.status(401).send({
        error: {
          code: 'UNAUTHORIZED',
          message: 'Valid Bearer operator token is required.',
          requestId: request.id,
        },
      });
    }

    // Rule publishing requires admin role when ADMIN_AUTH_TOKEN is configured
    if (path.startsWith('/v1/rules/') && request.method === 'PUT' && actor.role !== 'admin') {
      return reply.status(403).send({
        error: {
          code: 'FORBIDDEN',
          message: 'Admin role is required to publish new rule versions.',
          requestId: request.id,
        },
      });
    }

    request.actor = actor;
  });

  app.addHook('onResponse', async (request, reply) => {
    if (request.log && typeof request.log.info === 'function') {
      request.log.info(
        {
          audit: true,
          requestId: request.id,
          method: request.method,
          path: request.url.split('?')[0],
          statusCode: reply.statusCode,
          role: request.actor?.role || 'anonymous',
        },
        'api_audit',
      );
    }
  });
}

export { ERROR_CODES };
