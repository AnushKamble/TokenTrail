import { describe, it, expect } from 'vitest';
import { buildApp } from '../src/app.js';

describe('Operator API routes (tokens, transactions, rules) validation', () => {
  it('returns 503 when database pool is missing', async () => {
    const app = await buildApp({ pool: null });
    for (const [method, url] of [
      ['GET', '/v1/merchants'],
      ['GET', '/v1/transactions'],
      ['GET', '/v1/tokens'],
      ['GET', '/v1/rules'],
    ]) {
      const res = await app.inject({ method, url });
      expect(res.statusCode).toBe(503);
      expect(res.json().error.code).toBe('SERVICE_UNAVAILABLE');
    }
    await app.close();
  });

  it('validates UUID path params and query filters when pool is present', async () => {
    const dummyPool = { async query() { return { rows: [], rowCount: 0 }; } };
    const app = await buildApp({ pool: dummyPool });

    const badTx = await app.inject({ method: 'GET', url: '/v1/transactions/not-a-uuid' });
    expect(badTx.statusCode).toBe(400);

    const badToken = await app.inject({ method: 'POST', url: '/v1/tokens/not-a-uuid/suspend' });
    expect(badToken.statusCode).toBe(400);

    const badRule = await app.inject({
      method: 'PUT',
      url: '/v1/rules/11111111-1111-4111-8111-111111111101',
      payload: { rules: { invalidFlag: true } },
    });
    expect(badRule.statusCode).toBe(400);

    const badStatus = await app.inject({ method: 'GET', url: '/v1/transactions?status=BOGUS' });
    expect(badStatus.statusCode).toBe(400);

    await app.close();
  });
});
