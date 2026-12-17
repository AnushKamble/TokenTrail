import crypto from 'node:crypto';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import { ERROR_CODES, SYNTHETIC_DISCLAIMER } from '@tokentrail/contracts';
import { registerAuthorizationRoutes } from './routes/authorizations.js';
import { registerTokenRoutes } from './routes/tokens.js';
import { registerTransactionRoutes } from './routes/transactions.js';
import { registerRuleRoutes } from './routes/rules.js';
import { registerReconciliationRoutes } from './routes/reconciliation.js';
import { registerDemoRoutes } from './routes/demo.js';
import { buildOpenApiSpec } from './openapi.js';
import { registerAuthAndAudit } from './security/auth.js';

const DEFAULT_LOOPBACK_ORIGINS = [
  'http://127.0.0.1:5173',
  'http://localhost:5173',
];

function resolveAllowedOrigins(env = process.env) {
  const custom = env.CORS_ALLOWED_ORIGINS;
  if (typeof custom === 'string' && custom.trim().length > 0) {
    return custom
      .split(',')
      .map((o) => o.trim().replace(/\/+$/, ''))
      .filter(Boolean);
  }
  return DEFAULT_LOOPBACK_ORIGINS;
}

/**
 * Builds the Fastify API application without binding a network port.
 * @param {object} [options]
 * @param {import('pg').Pool | null} [options.pool]
 * @param {boolean} [options.logger]
 * @param {Record<string, string | undefined>} [options.env]
 * @param {number} [options.rateLimitMax]
 */
export async function buildApp({
  pool = null,
  logger = false,
  env = process.env,
  rateLimitMax = Number.parseInt(env.RATE_LIMIT_MAX || '120', 10),
} = {}) {
  const app = Fastify({
    trustProxy: true,
    routerOptions: { ignoreTrailingSlash: true },
    logger: logger
      ? {
          level: 'info',
          serializers: {
            req(req) {
              return {
                method: req.method,
                url: req.url,
                requestId: req.id,
              };
            },
          },
        }
      : false,
    bodyLimit: 16384, // 16 KiB max payload
    genReqId(req) {
      const incoming = req.headers['x-request-id'];
      if (typeof incoming === 'string' && incoming.trim().length > 0 && incoming.length <= 64) {
        return incoming.trim();
      }
      return crypto.randomUUID();
    },
  });

  await app.register(helmet, {
    contentSecurityPolicy: false,
  });

  await app.register(cors, {
    origin: resolveAllowedOrigins(env),
    methods: ['GET', 'POST', 'PUT', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'Idempotency-Key', 'X-Request-Id'],
  });

  await app.register(rateLimit, {
    max: rateLimitMax,
    timeWindow: '1 minute',
    errorResponseBuilder(request) {
      return {
        statusCode: 429,
        error: {
          code: ERROR_CODES.RATE_LIMITED,
          message: 'Rate limit exceeded. Please retry shortly.',
          requestId: request.id,
        },
      };
    },
  });

  registerAuthAndAudit(app, { env });

  app.addHook('onSend', async (request, reply, payload) => {
    reply.header('x-request-id', request.id);
    return payload;
  });

  app.setErrorHandler((error, request, reply) => {
    const requestId = request.id;
    const statusCode = error.statusCode ?? 500;

    if (statusCode === 413) {
      return reply.status(413).send({
        error: {
          code: ERROR_CODES.PAYLOAD_TOO_LARGE,
          message: 'Request payload exceeds maximum allowed size.',
          requestId,
        },
      });
    }

    if (statusCode === 400 || error.validation) {
      return reply.status(400).send({
        error: {
          code: ERROR_CODES.VALIDATION_ERROR,
          message: 'Invalid request payload.',
          requestId,
        },
      });
    }

    if (statusCode === 429) {
      return reply.status(429).send({
        error: {
          code: ERROR_CODES.RATE_LIMITED,
          message: 'Rate limit exceeded. Please retry shortly.',
          requestId,
        },
      });
    }

    if (statusCode >= 500) {
      return reply.status(500).send({
        error: {
          code: ERROR_CODES.INTERNAL_ERROR,
          message: 'Internal server error.',
          requestId,
        },
      });
    }

    return reply.status(statusCode).send({
      error: {
        code: error.code || ERROR_CODES.DOMAIN_INVALID,
        message: error.message || 'Request rejected.',
        requestId,
      },
    });
  });

  app.get('/', async () => ({
    service: 'tokentrail-api',
    status: 'ok',
    syntheticOnly: true,
    health: '/v1/health',
    ready: '/v1/ready',
    openapi: '/v1/openapi.json',
  }));

  app.get('/v1/openapi.json', async () => buildOpenApiSpec());

  app.get('/v1/health', async () => ({
    status: 'ok',
    service: 'tokentrail-api',
    syntheticOnly: true,
    disclaimer: SYNTHETIC_DISCLAIMER,
    timestamp: new Date().toISOString(),
  }));

  app.get('/v1/ready', async (request, reply) => {
    if (!pool) {
      return reply.status(503).send({
        error: {
          code: ERROR_CODES.SERVICE_UNAVAILABLE,
          message: 'Database pool is not configured.',
          requestId: request.id,
        },
      });
    }

    try {
      await pool.query('SELECT 1');
      return {
        status: 'ready',
        db: 'connected',
        timestamp: new Date().toISOString(),
      };
    } catch {
      return reply.status(503).send({
        error: {
          code: ERROR_CODES.SERVICE_UNAVAILABLE,
          message: 'Database connection check failed.',
          requestId: request.id,
        },
      });
    }
  });

  await registerAuthorizationRoutes(app, { pool });
  await registerTokenRoutes(app, { pool });
  await registerTransactionRoutes(app, { pool });
  await registerRuleRoutes(app, { pool });
  await registerReconciliationRoutes(app, { pool });
  await registerDemoRoutes(app, { pool });

  return app;
}
