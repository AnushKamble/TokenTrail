export const SYNTHETIC_DISCLAIMER =
  'Synthetic data only — educational simulator. Not Visa affiliated, VisaNet, PCI compliant, production ready, or real fraud detection.';

export const ALLOWED_CURRENCIES = Object.freeze(['USD', 'EUR', 'GBP']);

export const AUTHORIZATION_STATUS = Object.freeze({
  RECEIVED: 'RECEIVED',
  VALIDATED: 'VALIDATED',
  APPROVED: 'APPROVED',
  DECLINED: 'DECLINED',
  REVIEW: 'REVIEW',
  REVERSED: 'REVERSED',
  SETTLED: 'SETTLED',
});

export const TOKEN_STATE = Object.freeze({
  ACTIVE: 'ACTIVE',
  SUSPENDED: 'SUSPENDED',
  REPLACED: 'REPLACED',
  EXPIRED: 'EXPIRED',
});

export const LEDGER_DIRECTION = Object.freeze({
  DEBIT: 'DEBIT',
  CREDIT: 'CREDIT',
});

export const FORBIDDEN_SENSITIVE_FIELDS = Object.freeze([
  'pan',
  'cvv',
  'cvc',
  'cardnumber',
  'card_number',
  'accountnumber',
  'account_number',
  'routingnumber',
  'routing_number',
  'bankaccount',
  'bank_account',
  'password',
  'pin',
  'ssn',
  'taxid',
  'tax_id',
]);

export const ERROR_CODES = Object.freeze({
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  FORBIDDEN_SENSITIVE_FIELD: 'FORBIDDEN_SENSITIVE_FIELD',
  NOT_FOUND: 'NOT_FOUND',
  IDEMPOTENCY_CONFLICT: 'IDEMPOTENCY_CONFLICT',
  INVALID_STATE_TRANSITION: 'INVALID_STATE_TRANSITION',
  PAYLOAD_TOO_LARGE: 'PAYLOAD_TOO_LARGE',
  DOMAIN_INVALID: 'DOMAIN_INVALID',
  RATE_LIMITED: 'RATE_LIMITED',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
  SERVICE_UNAVAILABLE: 'SERVICE_UNAVAILABLE',
  FEATURE_DISABLED: 'FEATURE_DISABLED',
});
