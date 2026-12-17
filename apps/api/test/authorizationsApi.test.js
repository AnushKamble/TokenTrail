import { describe, it, expect } from 'vitest';
import { buildApp } from '../src/app.js';

const VALID_BODY = {
  merchantId: '11111111-1111-4111-8111-111111111101',
  tokenRef: 'tok_syn_alpha_active_001',
  amountMinor: 1250,
  currency: 'USD',
};

describe('POST /v1/authorizations API validation & guards', () => {
  it('requires Idempotency-Key header', async () => {
    const app = await buildApp();
    const res = await app.inject({
      method: 'POST',
      url: '/v1/authorizations',
      payload: VALID_BODY,
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('VALIDATION_ERROR');
    await app.close();
  });

  it('rejects sensitive payment fields without touching DB', async () => {
    const app = await buildApp();
    const res = await app.inject({
      method: 'POST',
      url: '/v1/authorizations',
      headers: { 'idempotency-key': 'k-1' },
      payload: { ...VALID_BODY, pan: '4111111111111111', cvv: '123' },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('FORBIDDEN_SENSITIVE_FIELD');
    await app.close();
  });

  it('rejects oversized payloads with 413', async () => {
    const app = await buildApp();
    const res = await app.inject({
      method: 'POST',
      url: '/v1/authorizations',
      headers: { 'idempotency-key': 'k-big' },
      payload: { ...VALID_BODY, tokenRef: 'a'.repeat(20000) },
    });
    expect(res.statusCode).toBe(413);
    expect(res.json().error.code).toBe('PAYLOAD_TOO_LARGE');
    await app.close();
  });

  it('returns 503 when database pool is not configured', async () => {
    const app = await buildApp({ pool: null });
    const res = await app.inject({
      method: 'POST',
      url: '/v1/authorizations',
      headers: { 'idempotency-key': 'k-nodb' },
      payload: VALID_BODY,
    });
    expect(res.statusCode).toBe(503);
    expect(res.json().error.code).toBe('SERVICE_UNAVAILABLE');
    await app.close();
  });
});
