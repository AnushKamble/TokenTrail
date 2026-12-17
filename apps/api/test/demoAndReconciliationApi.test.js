import { describe, it, expect } from 'vitest';
import { buildApp } from '../src/app.js';
import { isDemoFaultInjectionEnabled } from '../src/routes/demo.js';

describe('Demo fault injection guard & reconciliation validation', () => {
  it('disables fault injection unless DEMO_FAULT_INJECTION_ENABLED=true and NODE_ENV!=production', () => {
    expect(isDemoFaultInjectionEnabled({})).toBe(false);
    expect(isDemoFaultInjectionEnabled({ DEMO_FAULT_INJECTION_ENABLED: 'false' })).toBe(false);
    expect(
      isDemoFaultInjectionEnabled({ DEMO_FAULT_INJECTION_ENABLED: 'true', NODE_ENV: 'production' }),
    ).toBe(false);
    expect(
      isDemoFaultInjectionEnabled({ DEMO_FAULT_INJECTION_ENABLED: 'true', NODE_ENV: 'development' }),
    ).toBe(true);
  });

  it('returns 403 FEATURE_DISABLED on POST /v1/demo/fault-injections when disabled', async () => {
    const prev = process.env.DEMO_FAULT_INJECTION_ENABLED;
    process.env.DEMO_FAULT_INJECTION_ENABLED = 'false';

    const app = await buildApp();
    const res = await app.inject({
      method: 'POST',
      url: '/v1/demo/fault-injections',
      payload: {},
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().error.code).toBe('FEATURE_DISABLED');

    await app.close();
    if (prev === undefined) delete process.env.DEMO_FAULT_INJECTION_ENABLED;
    else process.env.DEMO_FAULT_INJECTION_ENABLED = prev;
  });

  it('validates reconciliation range bounds', async () => {
    const app = await buildApp();
    const badRange = await app.inject({
      method: 'POST',
      url: '/v1/reconciliation-runs',
      payload: {
        rangeStart: '2026-12-17T00:00:00.000Z',
        rangeEnd: '2026-12-16T00:00:00.000Z',
      },
    });
    expect(badRange.statusCode).toBe(422);

    const tooWide = await app.inject({
      method: 'POST',
      url: '/v1/reconciliation-runs',
      payload: {
        rangeStart: '2026-01-01T00:00:00.000Z',
        rangeEnd: '2026-03-01T00:00:00.000Z',
      },
    });
    expect(tooWide.statusCode).toBe(422);
    await app.close();
  });
});
