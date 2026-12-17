import { describe, it, expect } from 'vitest';
import {
  ALLOWED_CURRENCIES,
  AUTHORIZATION_STATUS,
  FORBIDDEN_SENSITIVE_FIELDS,
  SYNTHETIC_DISCLAIMER,
  TOKEN_STATE,
} from '../src/index.js';

describe('@tokentrail/contracts', () => {
  it('exposes allowlisted currencies and states', () => {
    expect(ALLOWED_CURRENCIES).toEqual(['USD', 'EUR', 'GBP']);
    expect(AUTHORIZATION_STATUS.APPROVED).toBe('APPROVED');
    expect(TOKEN_STATE.ACTIVE).toBe('ACTIVE');
  });

  it('includes educational synthetic disclaimer and sensitive field blocklist', () => {
    expect(SYNTHETIC_DISCLAIMER).toContain('Synthetic data only');
    expect(FORBIDDEN_SENSITIVE_FIELDS).toContain('pan');
    expect(FORBIDDEN_SENSITIVE_FIELDS).toContain('cvv');
  });
});
