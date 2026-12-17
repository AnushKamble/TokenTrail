import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';
import { buildApp } from '../src/app.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

describe('Security matrix & OpenAPI verification', () => {
  it('serves OpenAPI 3.1 spec matching all core endpoints', async () => {
    const app = await buildApp();
    const res = await app.inject({ method: 'GET', url: '/v1/openapi.json' });
    expect(res.statusCode).toBe(200);
    const spec = res.json();
    expect(spec.openapi).toBe('3.1.0');
    expect(spec.info.description).toContain('Synthetic data only');
    for (const p of [
      '/health',
      '/ready',
      '/authorizations',
      '/transactions',
      '/transactions/{id}',
      '/tokens',
      '/tokens/{id}/suspend',
      '/rules',
      '/reconciliation-runs',
      '/demo/fault-injections',
    ]) {
      expect(spec.paths[p]).toBeDefined();
    }
    await app.close();
  });

  it('rejects nested sensitive fields and never echoes raw body in error responses', async () => {
    const app = await buildApp();
    const res = await app.inject({
      method: 'POST',
      url: '/v1/authorizations',
      headers: { 'idempotency-key': 'sec-nested-1' },
      payload: {
        merchantId: '11111111-1111-4111-8111-111111111101',
        tokenRef: 'tok_syn_alpha_active_001',
        amountMinor: 1000,
        currency: 'USD',
        nested: { cardNumber: '4111-synthetic-bad' },
      },
    });
    expect(res.statusCode).toBe(400);
    const raw = res.body;
    expect(raw).not.toContain('4111-synthetic-bad');
    expect(res.json().error.code).toBe('FORBIDDEN_SENSITIVE_FIELD');
    expect(res.json().error.requestId).toBeDefined();
    await app.close();
  });

  it('restricts CORS to local loopback origins and sets helmet security headers', async () => {
    const app = await buildApp();
    const allowed = await app.inject({
      method: 'GET',
      url: '/v1/health',
      headers: { origin: 'http://127.0.0.1:5173' },
    });
    expect(allowed.headers['access-control-allow-origin']).toBe('http://127.0.0.1:5173');
    expect(allowed.headers['x-content-type-options']).toBe('nosniff');

    const disallowed = await app.inject({
      method: 'GET',
      url: '/v1/health',
      headers: { origin: 'https://evil.example.com' },
    });
    expect(disallowed.headers['access-control-allow-origin']).toBeUndefined();
    await app.close();
  });

  it('binds server.js to 127.0.0.1 loopback by default and omits request bodies from logger', async () => {
    const serverSrc = await fs.readFile(path.join(__dirname, '../src/server.js'), 'utf8');
    const appSrc = await fs.readFile(path.join(__dirname, '../src/app.js'), 'utf8');
    expect(serverSrc).toContain("process.env.APP_HOST || '127.0.0.1'");
    expect(appSrc).toContain('serializers:');
    expect(appSrc).not.toContain('req.body');
  });
});
