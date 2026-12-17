import { describe, it, expect } from 'vitest';
import { buildApp } from '../src/app.js';
import { assertValidAuthConfig } from '../src/security/auth.js';

describe('Authentication, RBAC, CORS, and rate limiting', () => {
  it('enforces OPERATOR_AUTH_TOKEN length when production/auth mode is enabled', () => {
    expect(() => assertValidAuthConfig({ NODE_ENV: 'production' })).toThrow(/at least 16 characters/);
    expect(() =>
      assertValidAuthConfig({ NODE_ENV: 'production', OPERATOR_AUTH_TOKEN: 'short' }),
    ).toThrow(/at least 16 characters/);
    expect(() =>
      assertValidAuthConfig({
        NODE_ENV: 'production',
        OPERATOR_AUTH_TOKEN: 'synthetic-operator-token-12345',
      }),
    ).not.toThrow();
  });

  it('allows public health/openapi and rejects unauthenticated operator routes when auth is enforced', async () => {
    const env = {
      NODE_ENV: 'production',
      OPERATOR_AUTH_TOKEN: 'synthetic-operator-token-12345',
      ADMIN_AUTH_TOKEN: 'synthetic-admin-token-67890',
      CORS_ALLOWED_ORIGINS: 'https://tokentrail-demo.example.com',
    };
    const dummyPool = { async query() { return { rows: [], rowCount: 0 }; } };
    const app = await buildApp({ pool: dummyPool, env });

    // Public endpoints work without token (including root and trailing slashes)
    const rootRes = await app.inject({ method: 'GET', url: '/' });
    expect(rootRes.statusCode).toBe(200);
    expect(rootRes.json().service).toBe('tokentrail-api');

    const health = await app.inject({ method: 'GET', url: '/v1/health' });
    expect(health.statusCode).toBe(200);

    const readyTrailing = await app.inject({ method: 'GET', url: '/v1/ready/' });
    expect(readyTrailing.statusCode).toBe(200);

    // Operator endpoints require Bearer token
    const unauth = await app.inject({ method: 'GET', url: '/v1/transactions' });
    expect(unauth.statusCode).toBe(401);
    expect(unauth.json().error.code).toBe('UNAUTHORIZED');

    // Operator token grants access to /v1/transactions
    const authed = await app.inject({
      method: 'GET',
      url: '/v1/transactions',
      headers: { authorization: 'Bearer synthetic-operator-token-12345' },
    });
    expect(authed.statusCode).toBe(200);

    // Operator role cannot PUT /v1/rules/:id when ADMIN_AUTH_TOKEN is configured (403)
    const forbiddenRule = await app.inject({
      method: 'PUT',
      url: '/v1/rules/11111111-1111-4111-8111-111111111101',
      headers: { authorization: 'Bearer synthetic-operator-token-12345' },
      payload: { rules: {} },
    });
    expect(forbiddenRule.statusCode).toBe(403);
    expect(forbiddenRule.json().error.code).toBe('FORBIDDEN');

    // Configured CORS origin is allowed
    const corsRes = await app.inject({
      method: 'GET',
      url: '/v1/health',
      headers: { origin: 'https://tokentrail-demo.example.com' },
    });
    expect(corsRes.headers['access-control-allow-origin']).toBe('https://tokentrail-demo.example.com');

    await app.close();
  });

  it('enforces rate limiting and returns 429 RATE_LIMITED', async () => {
    const app = await buildApp({ rateLimitMax: 2 });
    const r1 = await app.inject({ method: 'GET', url: '/v1/health' });
    const r2 = await app.inject({ method: 'GET', url: '/v1/health' });
    const r3 = await app.inject({ method: 'GET', url: '/v1/health' });
    expect(r1.statusCode).toBe(200);
    expect(r2.statusCode).toBe(200);
    expect(r3.statusCode).toBe(429);
    expect(r3.json().error.code).toBe('RATE_LIMITED');
    await app.close();
  });

  it('uses x-forwarded-for client IP for rate limiting when trustProxy is enabled', async () => {
    const app = await buildApp({ rateLimitMax: 1 });

    const clientA1 = await app.inject({
      method: 'GET',
      url: '/v1/health',
      headers: { 'x-forwarded-for': '203.0.113.10' },
    });
    const clientB1 = await app.inject({
      method: 'GET',
      url: '/v1/health',
      headers: { 'x-forwarded-for': '203.0.113.20' },
    });
    const clientA2 = await app.inject({
      method: 'GET',
      url: '/v1/health',
      headers: { 'x-forwarded-for': '203.0.113.10' },
    });

    expect(clientA1.statusCode).toBe(200);
    expect(clientB1.statusCode).toBe(200);
    expect(clientA2.statusCode).toBe(429);

    await app.close();
  });

  it('strips trailing slashes from CORS_ALLOWED_ORIGINS', async () => {
    const app = await buildApp({
      env: {
        CORS_ALLOWED_ORIGINS: 'https://tokentrail-web.example.com/',
      },
    });

    const corsRes = await app.inject({
      method: 'GET',
      url: '/v1/health',
      headers: { origin: 'https://tokentrail-web.example.com' },
    });
    expect(corsRes.headers['access-control-allow-origin']).toBe('https://tokentrail-web.example.com');

    await app.close();
  });
});
