import { AUTHORIZATION_STATUS, TOKEN_STATE } from '@tokentrail/contracts';

const REQUIRED_RULE_FLAGS = [
  'requireActiveToken',
  'declineOnExpiredToken',
  'enforceMerchantLimit',
  'enforceVelocityLimit',
  'reviewAboveThreshold',
];

/**
 * Validates that a rule set configuration contains only known boolean rule flags.
 * @param {unknown} rules
 */
export function validateRuleConfig(rules) {
  if (!rules || typeof rules !== 'object' || Array.isArray(rules)) {
    return { ok: false, message: 'rules must be a JSON object.' };
  }
  const keys = Object.keys(rules);
  for (const flag of REQUIRED_RULE_FLAGS) {
    if (typeof rules[flag] !== 'boolean') {
      return { ok: false, message: `Rule flag '${flag}' must be a boolean.` };
    }
  }
  for (const key of keys) {
    if (!REQUIRED_RULE_FLAGS.includes(key)) {
      return { ok: false, message: `Unknown rule flag '${key}'.` };
    }
  }
  return { ok: true };
}

/**
 * Evaluates deterministic synthetic authorization rules for a pinned ruleSet version.
 * Never claims real fraud detection.
 *
 * @param {object} input
 * @param {{ version: number, rules: Record<string, boolean> }} input.ruleSet
 * @param {{ state: string, expiresAt: string | Date }} input.token
 * @param {{ active: boolean, config: { maxAmountMinor: number, reviewThresholdMinor: number, velocityLimitPerMinute: number, allowedCurrencies: string[] } }} input.merchant
 * @param {number} input.amountMinor
 * @param {string} input.currency
 * @param {number} input.recentCountLastMinute
 * @param {Date} [input.now]
 */
export function evaluateRules({
  ruleSet,
  token,
  merchant,
  amountMinor,
  currency,
  recentCountLastMinute,
  now = new Date(),
}) {
  const { rules, version } = ruleSet;
  const declineReasons = [];
  const reviewReasons = [];

  if (!merchant.active) {
    declineReasons.push('MERCHANT_INACTIVE');
  }

  if (
    Array.isArray(merchant.config?.allowedCurrencies) &&
    !merchant.config.allowedCurrencies.includes(currency)
  ) {
    declineReasons.push('CURRENCY_NOT_ALLOWED_FOR_MERCHANT');
  }

  const expiresAtMs = new Date(token.expiresAt).getTime();
  if (rules.declineOnExpiredToken && (token.state === TOKEN_STATE.EXPIRED || expiresAtMs <= now.getTime())) {
    declineReasons.push('TOKEN_EXPIRED');
  }

  if (rules.requireActiveToken && token.state !== TOKEN_STATE.ACTIVE) {
    if (token.state === TOKEN_STATE.SUSPENDED) {
      declineReasons.push('TOKEN_SUSPENDED');
    } else if (token.state === TOKEN_STATE.REPLACED) {
      declineReasons.push('TOKEN_REPLACED');
    } else if (token.state !== TOKEN_STATE.EXPIRED) {
      declineReasons.push('TOKEN_NOT_ACTIVE');
    }
  }

  if (rules.enforceMerchantLimit && amountMinor > merchant.config.maxAmountMinor) {
    declineReasons.push('EXCEEDS_MERCHANT_AMOUNT_LIMIT');
  }

  if (rules.enforceVelocityLimit && recentCountLastMinute >= merchant.config.velocityLimitPerMinute) {
    declineReasons.push('SYNTHETIC_VELOCITY_LIMIT_EXCEEDED');
  }

  let outcome;
  let reasonCodes;

  if (declineReasons.length > 0) {
    outcome = AUTHORIZATION_STATUS.DECLINED;
    reasonCodes = declineReasons;
  } else if (rules.reviewAboveThreshold && amountMinor >= merchant.config.reviewThresholdMinor) {
    reviewReasons.push('ABOVE_MERCHANT_REVIEW_THRESHOLD');
    outcome = AUTHORIZATION_STATUS.REVIEW;
    reasonCodes = reviewReasons;
  } else {
    outcome = AUTHORIZATION_STATUS.APPROVED;
    reasonCodes = ['APPROVED_BY_SYNTHETIC_RULES'];
  }

  return {
    outcome,
    reasonCodes,
    ruleVersion: version,
    featureSnapshot: {
      amountMinor,
      currency,
      tokenState: token.state,
      recentCountLastMinute,
      merchantMaxAmountMinor: merchant.config.maxAmountMinor,
      merchantReviewThresholdMinor: merchant.config.reviewThresholdMinor,
      merchantVelocityLimitPerMinute: merchant.config.velocityLimitPerMinute,
    },
  };
}
