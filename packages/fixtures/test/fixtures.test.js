import { describe, it, expect } from 'vitest';
import {
  SYNTHETIC_ACCOUNTS,
  SYNTHETIC_AUTH_PRESETS,
  SYNTHETIC_MERCHANTS,
  SYNTHETIC_RULE_SET_V1,
  SYNTHETIC_TOKENS,
} from '../src/index.js';

describe('@tokentrail/fixtures', () => {
  it('marks all merchants and accounts as SYNTHETIC', () => {
    for (const merchant of SYNTHETIC_MERCHANTS) {
      expect(merchant.name).toMatch(/^SYNTHETIC_/);
    }
    for (const account of SYNTHETIC_ACCOUNTS) {
      expect(account.displayAlias).toMatch(/^SYNTHETIC_/);
    }
  });

  it('uses opaque tok_syn_ token references and positive integer minor units', () => {
    for (const token of SYNTHETIC_TOKENS) {
      expect(token.tokenRef).toMatch(/^tok_syn_/);
    }
    for (const preset of SYNTHETIC_AUTH_PRESETS) {
      expect(Number.isInteger(preset.amountMinor)).toBe(true);
      expect(preset.amountMinor).toBeGreaterThan(0);
    }
    expect(SYNTHETIC_RULE_SET_V1.version).toBe(1);
  });
});
