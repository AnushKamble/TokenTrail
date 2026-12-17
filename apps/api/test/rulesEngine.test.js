import { describe, it, expect } from 'vitest';
import { AUTHORIZATION_STATUS, TOKEN_STATE } from '@tokentrail/contracts';
import {
  SYNTHETIC_MERCHANTS,
  SYNTHETIC_RULE_SET_V1,
  SYNTHETIC_TOKENS,
} from '@tokentrail/fixtures';
import { evaluateRules, validateRuleConfig } from '../src/risk/rulesEngine.js';

const merchant = SYNTHETIC_MERCHANTS[0];
const activeToken = SYNTHETIC_TOKENS[0];
const suspendedToken = SYNTHETIC_TOKENS[1];

describe('Deterministic rules engine', () => {
  it('validates rule set configuration', () => {
    expect(validateRuleConfig(SYNTHETIC_RULE_SET_V1.rules).ok).toBe(true);
    expect(validateRuleConfig({ ...SYNTHETIC_RULE_SET_V1.rules, unknownFlag: true }).ok).toBe(false);
    expect(validateRuleConfig({ requireActiveToken: 'yes' }).ok).toBe(false);
  });

  it('approves valid synthetic request below review threshold', () => {
    const decision = evaluateRules({
      ruleSet: SYNTHETIC_RULE_SET_V1,
      token: activeToken,
      merchant,
      amountMinor: 1250,
      currency: 'USD',
      recentCountLastMinute: 0,
      now: new Date('2026-12-17T00:00:00.000Z'),
    });
    expect(decision.outcome).toBe(AUTHORIZATION_STATUS.APPROVED);
    expect(decision.reasonCodes).toEqual(['APPROVED_BY_SYNTHETIC_RULES']);
    expect(decision.ruleVersion).toBe(1);
  });

  it('returns REVIEW when amount meets or exceeds review threshold', () => {
    const decision = evaluateRules({
      ruleSet: SYNTHETIC_RULE_SET_V1,
      token: activeToken,
      merchant,
      amountMinor: 25000,
      currency: 'USD',
      recentCountLastMinute: 0,
      now: new Date('2026-12-17T00:00:00.000Z'),
    });
    expect(decision.outcome).toBe(AUTHORIZATION_STATUS.REVIEW);
    expect(decision.reasonCodes).toContain('ABOVE_MERCHANT_REVIEW_THRESHOLD');
  });

  it('declines suspended, expired, over-limit, and over-velocity requests deterministically', () => {
    const suspended = evaluateRules({
      ruleSet: SYNTHETIC_RULE_SET_V1,
      token: suspendedToken,
      merchant,
      amountMinor: 1000,
      currency: 'USD',
      recentCountLastMinute: 0,
      now: new Date('2026-12-17T00:00:00.000Z'),
    });
    expect(suspended.outcome).toBe(AUTHORIZATION_STATUS.DECLINED);
    expect(suspended.reasonCodes).toContain('TOKEN_SUSPENDED');

    const expired = evaluateRules({
      ruleSet: SYNTHETIC_RULE_SET_V1,
      token: { ...activeToken, state: TOKEN_STATE.EXPIRED },
      merchant,
      amountMinor: 1000,
      currency: 'USD',
      recentCountLastMinute: 0,
      now: new Date('2026-12-17T00:00:00.000Z'),
    });
    expect(expired.outcome).toBe(AUTHORIZATION_STATUS.DECLINED);
    expect(expired.reasonCodes).toContain('TOKEN_EXPIRED');

    const overLimit = evaluateRules({
      ruleSet: SYNTHETIC_RULE_SET_V1,
      token: activeToken,
      merchant,
      amountMinor: 999999,
      currency: 'USD',
      recentCountLastMinute: 10,
      now: new Date('2026-12-17T00:00:00.000Z'),
    });
    expect(overLimit.outcome).toBe(AUTHORIZATION_STATUS.DECLINED);
    expect(overLimit.reasonCodes).toContain('EXCEEDS_MERCHANT_AMOUNT_LIMIT');
    expect(overLimit.reasonCodes).toContain('SYNTHETIC_VELOCITY_LIMIT_EXCEEDED');
  });
});
