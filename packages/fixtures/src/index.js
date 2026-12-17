import { TOKEN_STATE } from '@tokentrail/contracts';

export const SYNTHETIC_MERCHANTS = Object.freeze([
  {
    id: '11111111-1111-4111-8111-111111111101',
    name: 'SYNTHETIC_MERCHANT_ARCADE_USD',
    active: true,
    config: {
      maxAmountMinor: 50000, // $500.00
      reviewThresholdMinor: 25000, // $250.00
      velocityLimitPerMinute: 5,
      allowedCurrencies: ['USD', 'EUR'],
    },
  },
  {
    id: '11111111-1111-4111-8111-111111111102',
    name: 'SYNTHETIC_MERCHANT_BOOKSTORE_GBP',
    active: true,
    config: {
      maxAmountMinor: 30000, // £300.00
      reviewThresholdMinor: 15000, // £150.00
      velocityLimitPerMinute: 3,
      allowedCurrencies: ['GBP', 'USD'],
    },
  },
]);

export const SYNTHETIC_ACCOUNTS = Object.freeze([
  {
    id: '22222222-2222-4222-8222-222222222201',
    merchantId: '11111111-1111-4111-8111-111111111101',
    displayAlias: 'SYNTHETIC_ACCT_ALPHA_01',
    status: 'ACTIVE',
  },
  {
    id: '22222222-2222-4222-8222-222222222202',
    merchantId: '11111111-1111-4111-8111-111111111102',
    displayAlias: 'SYNTHETIC_ACCT_BETA_02',
    status: 'ACTIVE',
  },
]);

export const SYNTHETIC_TOKENS = Object.freeze([
  {
    id: '33333333-3333-4333-8333-333333333301',
    accountId: '22222222-2222-4222-8222-222222222201',
    tokenRef: 'tok_syn_alpha_active_001',
    state: TOKEN_STATE.ACTIVE,
    expiresAt: '2030-01-01T00:00:00.000Z',
  },
  {
    id: '33333333-3333-4333-8333-333333333302',
    accountId: '22222222-2222-4222-8222-222222222201',
    tokenRef: 'tok_syn_alpha_suspended_002',
    state: TOKEN_STATE.SUSPENDED,
    expiresAt: '2030-01-01T00:00:00.000Z',
  },
  {
    id: '33333333-3333-4333-8333-333333333303',
    accountId: '22222222-2222-4222-8222-222222222202',
    tokenRef: 'tok_syn_beta_active_003',
    state: TOKEN_STATE.ACTIVE,
    expiresAt: '2030-01-01T00:00:00.000Z',
  },
]);

export const SYNTHETIC_RULE_SET_V1 = Object.freeze({
  id: '44444444-4444-4444-8444-444444444401',
  version: 1,
  active: true,
  rules: {
    requireActiveToken: true,
    declineOnExpiredToken: true,
    enforceMerchantLimit: true,
    enforceVelocityLimit: true,
    reviewAboveThreshold: true,
  },
});

export const SYNTHETIC_AUTH_PRESETS = Object.freeze([
  {
    label: 'Valid small purchase (USD)',
    merchantId: '11111111-1111-4111-8111-111111111101',
    tokenRef: 'tok_syn_alpha_active_001',
    amountMinor: 1250,
    currency: 'USD',
  },
  {
    label: 'High amount triggers REVIEW (USD)',
    merchantId: '11111111-1111-4111-8111-111111111101',
    tokenRef: 'tok_syn_alpha_active_001',
    amountMinor: 30000,
    currency: 'USD',
  },
  {
    label: 'Suspended token triggers DECLINED',
    merchantId: '11111111-1111-4111-8111-111111111101',
    tokenRef: 'tok_syn_alpha_suspended_002',
    amountMinor: 1000,
    currency: 'USD',
  },
]);
