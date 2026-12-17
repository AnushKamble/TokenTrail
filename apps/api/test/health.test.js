import { describe, it, expect } from 'vitest';
import { buildApp } from '../src/app.js';

describe('API health & readiness', () => {
  it('returns 200 on GET /v1/health with synthetic disclaimer and correlation id', async () => {
    const app = await buildApp();
    const res = await app.inject({
      method: 'GET',
      url: '/v1/health',
      headers: { 'x-request-id': 'test-corr-123' },
    });

    expect(res.statusCode).toBe(200);
    expect(res.headers['x-request-id']).toBe('test-corr-123');
    const body = res.json();
    expect(body.status).toBe('ok');
    expect(body.syntheticOnly).toBe(true);
    expect(body.disclaimer).toContain('Synthetic data only');
    await app.close();
  });

  it('returns 503 on GET /v1/ready when pool is missing or unreachable', async () => {
    const appNoPool = await buildApp({ pool: null });
    const res1 = await appNoPool.inject({ method: 'GET', url: '/v1/ready' });
    expect(res1.statusCode).toBe(503);
    expect(res1.json().error.code).toBe('SERVICE_UNAVAILABLE');
    await appNoPool.close();

    const failingPool = {
      async query() {
        throw new Error('connection refused');
      },
    };
    const appFail = await buildApp({ pool: failingPool });
    const res2 = await appFail.inject({ method: 'GET', url: '/v1/ready' });
    expect(res2.statusCode).toBe(503);
    await appFail.close();
  });

  it('returns 200 on GET /v1/ready when pool query succeeds', async () => {
    const healthyPool = {
      async query() {
        return { rows: [{ '?column?': 1 }] };
      },
    };
    const app = await buildApp({ pool: healthyPool });
    const res = await app.inject({ method: 'GET', url: '/v1/ready' });
    expect(res.statusCode).toBe(200);
    expect(res.json().db).toBe('connected');
    await app.close();
  });
});
