import { describe, it, expect } from 'vitest';
import {
  canonicalRequestHash,
  validateAuthorizationPayload,
} from '../src/security/validation.js';

const VALID_PAYLOAD = {
  merchantId: '11111111-1111-4111-8111-111111111101',
  tokenRef: 'tok_syn_alpha_active_001',
  amountMinor: 1250,
  currency: 'USD',
};

describe('Synthetic payload validation & canonical hashing', () => {
  it('accepts a valid synthetic payload and normalizes merchantId', () => {
    const res = validateAuthorizationPayload({
      ...VALID_PAYLOAD,
      merchantId: VALID_PAYLOAD.merchantId.toUpperCase(),
    });
    expect(res.ok).toBe(true);
    expect(res.value.merchantId).toBe(VALID_PAYLOAD.merchantId);
  });

  it('rejects forbidden payment/customer fields anywhere in payload', () => {
    for (const field of ['pan', 'cvv', 'cardNumber', 'accountNumber', 'password']) {
      const res = validateAuthorizationPayload({
        ...VALID_PAYLOAD,
        [field]: 'synthetic-bad',
      });
      expect(res.ok).toBe(false);
      expect(res.statusCode).toBe(400);
      expect(res.code).toBe('FORBIDDEN_SENSITIVE_FIELD');
    }
  });

  it('rejects unexpected extra fields', () => {
    const res = validateAuthorizationPayload({
      ...VALID_PAYLOAD,
      extraNote: 'not-allowed',
    });
    expect(res.ok).toBe(false);
    expect(res.statusCode).toBe(400);
  });

  it('rejects non-integer, zero, or negative amounts and unsupported currencies', () => {
    expect(validateAuthorizationPayload({ ...VALID_PAYLOAD, amountMinor: 12.5 }).ok).toBe(false);
    expect(validateAuthorizationPayload({ ...VALID_PAYLOAD, amountMinor: 0 }).ok).toBe(false);
    expect(validateAuthorizationPayload({ ...VALID_PAYLOAD, amountMinor: -100 }).ok).toBe(false);
    expect(validateAuthorizationPayload({ ...VALID_PAYLOAD, currency: 'JPY' }).ok).toBe(false);
  });

  it('produces identical canonical hashes regardless of key order and different hashes on value change', () => {
    const h1 = canonicalRequestHash(VALID_PAYLOAD);
    const h2 = canonicalRequestHash({
      currency: VALID_PAYLOAD.currency,
      amountMinor: VALID_PAYLOAD.amountMinor,
      tokenRef: VALID_PAYLOAD.tokenRef,
      merchantId: VALID_PAYLOAD.merchantId,
    });
    const h3 = canonicalRequestHash({ ...VALID_PAYLOAD, amountMinor: 1251 });

    expect(h1).toBe(h2);
    expect(h1).not.toBe(h3);
    expect(h1).toHaveLength(64);
  });
});
