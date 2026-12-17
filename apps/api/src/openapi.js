import { ALLOWED_CURRENCIES, AUTHORIZATION_STATUS, SYNTHETIC_DISCLAIMER, TOKEN_STATE } from '@tokentrail/contracts';

export function buildOpenApiSpec() {
  return {
    openapi: '3.1.0',
    info: {
      title: 'TokenTrail Synthetic Authorization & Token Simulator API',
      version: '0.1.0',
      description: SYNTHETIC_DISCLAIMER,
    },
    servers: [{ url: 'http://127.0.0.1:3001/v1', description: 'Local loopback MVP' }],
    paths: {
      '/health': {
        get: { summary: 'Liveness check', responses: { 200: { description: 'Healthy' } } },
      },
      '/ready': {
        get: {
          summary: 'Readiness check (PostgreSQL connectivity)',
          responses: { 200: { description: 'Ready' }, 503: { description: 'Unavailable' } },
        },
      },
      '/openapi.json': {
        get: { summary: 'OpenAPI 3.1 specification', responses: { 200: { description: 'OpenAPI JSON' } } },
      },
      '/merchants': {
        get: { summary: 'List synthetic merchants', responses: { 200: { description: 'Merchant list' } } },
      },
      '/authorizations': {
        post: {
          summary: 'Submit synthetic authorization with Idempotency-Key',
          parameters: [
            { name: 'Idempotency-Key', in: 'header', required: true, schema: { type: 'string', maxLength: 128 } },
          ],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  additionalProperties: false,
                  required: ['merchantId', 'tokenRef', 'amountMinor', 'currency'],
                  properties: {
                    merchantId: { type: 'string', format: 'uuid' },
                    tokenRef: { type: 'string', pattern: '^[a-zA-Z0-9_-]{4,128}$' },
                    amountMinor: { type: 'integer', minimum: 1, maximum: 100000000 },
                    currency: { type: 'string', enum: [...ALLOWED_CURRENCIES] },
                  },
                },
              },
            },
          },
          responses: {
            201: { description: 'New authorization decision persisted atomically' },
            200: { description: 'Idempotent replay of stored decision' },
            400: { description: 'Validation error or forbidden sensitive field' },
            409: { description: 'Idempotency key reused with different payload' },
            413: { description: 'Payload too large' },
            422: { description: 'Domain validation error' },
          },
        },
      },
      '/transactions': {
        get: {
          summary: 'Search synthetic transactions with cursor pagination',
          parameters: [
            { name: 'status', in: 'query', schema: { type: 'string', enum: Object.values(AUTHORIZATION_STATUS) } },
            { name: 'merchantId', in: 'query', schema: { type: 'string', format: 'uuid' } },
            { name: 'from', in: 'query', schema: { type: 'string', format: 'date-time' } },
            { name: 'to', in: 'query', schema: { type: 'string', format: 'date-time' } },
            { name: 'cursor', in: 'query', schema: { type: 'string' } },
            { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100 } },
          ],
          responses: { 200: { description: 'Cursor-paginated transactions' } },
        },
      },
      '/transactions/{id}': {
        get: {
          summary: 'Inspect transaction decision, ordered event journal, and balanced ledger',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
          responses: { 200: { description: 'Transaction detail' }, 404: { description: 'Not found' } },
        },
      },
      '/tokens': {
        get: {
          summary: 'List synthetic tokens',
          parameters: [
            { name: 'merchantId', in: 'query', schema: { type: 'string', format: 'uuid' } },
            { name: 'state', in: 'query', schema: { type: 'string', enum: Object.values(TOKEN_STATE) } },
            { name: 'cursor', in: 'query', schema: { type: 'string' } },
          ],
          responses: { 200: { description: 'Token list' } },
        },
      },
      '/tokens/{id}': {
        get: {
          summary: 'Get synthetic token by ID',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
          responses: { 200: { description: 'Token detail' }, 404: { description: 'Not found' } },
        },
      },
      '/tokens/{id}/suspend': {
        post: { summary: 'Suspend active token', responses: { 200: { description: 'Suspended' }, 409: { description: 'Invalid transition' } } },
      },
      '/tokens/{id}/resume': {
        post: { summary: 'Resume suspended token', responses: { 200: { description: 'Resumed' }, 409: { description: 'Invalid transition' } } },
      },
      '/tokens/{id}/replace': {
        post: { summary: 'Replace token with server-generated synthetic ref', responses: { 200: { description: 'Replaced' }, 409: { description: 'Invalid transition' } } },
      },
      '/tokens/{id}/expire': {
        post: { summary: 'Expire token', responses: { 200: { description: 'Expired' }, 409: { description: 'Invalid transition' } } },
      },
      '/rules': {
        get: { summary: 'List immutable rule versions', responses: { 200: { description: 'Rule sets' } } },
      },
      '/rules/{id}': {
        put: { summary: 'Create new immutable rule version', responses: { 201: { description: 'Created new rule version' } } },
      },
      '/reconciliation-runs': {
        post: { summary: 'Queue bounded ledger reconciliation run', responses: { 202: { description: 'Accepted' } } },
        get: { summary: 'List recent reconciliation runs', responses: { 200: { description: 'Run list' } } },
      },
      '/reconciliation-runs/{id}': {
        get: { summary: 'Get reconciliation run and discrepancies', responses: { 200: { description: 'Run detail' }, 404: { description: 'Not found' } } },
      },
      '/demo/fault-injections': {
        post: {
          summary: 'Demo-only guarded ledger mismatch injection (disabled outside local demo mode)',
          responses: { 201: { description: 'Injected' }, 403: { description: 'Feature disabled' } },
        },
      },
    },
  };
}
