import crypto from 'node:crypto';
import {
  ALLOWED_CURRENCIES,
  ERROR_CODES,
  FORBIDDEN_SENSITIVE_FIELDS,
} from '@tokentrail/contracts';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const TOKEN_REF_REGEX = /^[a-zA-Z0-9_-]{4,128}$/;
const ALLOWED_AUTH_KEYS = new Set(['merchantId', 'tokenRef', 'amountMinor', 'currency']);
const FORBIDDEN_SET = new Set(FORBIDDEN_SENSITIVE_FIELDS);
const MAX_AMOUNT_MINOR = 100_000_000;

/**
 * Recursively checks an unknown value for any forbidden payment/customer field names.
 * @param {unknown} value
 * @returns {string | null} First offending field name if found.
 */
export function findForbiddenField(value) {
  if (!value || typeof value !== 'object') {
    return null;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findForbiddenField(item);
      if (found) return found;
    }
    return null;
  }
  for (const [key, nested] of Object.entries(value)) {
    if (FORBIDDEN_SET.has(key.toLowerCase())) {
      return key;
    }
    const found = findForbiddenField(nested);
    if (found) return found;
  }
  return null;
}

/**
 * Validates a synthetic authorization payload strictly.
 * @param {unknown} body
 */
export function validateAuthorizationPayload(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return {
      ok: false,
      statusCode: 400,
      code: ERROR_CODES.VALIDATION_ERROR,
      message: 'Request body must be a JSON object.',
    };
  }

  const forbidden = findForbiddenField(body);
  if (forbidden) {
    return {
      ok: false,
      statusCode: 400,
      code: ERROR_CODES.FORBIDDEN_SENSITIVE_FIELD,
      message: 'Sensitive payment or customer fields are not permitted in this synthetic simulator.',
    };
  }

  for (const key of Object.keys(body)) {
    if (!ALLOWED_AUTH_KEYS.has(key)) {
      return {
        ok: false,
        statusCode: 400,
        code: ERROR_CODES.VALIDATION_ERROR,
        message: `Unexpected field: ${key}`,
      };
    }
  }

  const { merchantId, tokenRef, amountMinor, currency } = body;

  if (typeof merchantId !== 'string' || !UUID_REGEX.test(merchantId)) {
    return {
      ok: false,
      statusCode: 400,
      code: ERROR_CODES.VALIDATION_ERROR,
      message: 'merchantId must be a valid UUID.',
    };
  }

  if (typeof tokenRef !== 'string' || !TOKEN_REF_REGEX.test(tokenRef)) {
    return {
      ok: false,
      statusCode: 400,
      code: ERROR_CODES.VALIDATION_ERROR,
      message: 'tokenRef must be an opaque synthetic identifier (4-128 alphanumeric, _ or - chars).',
    };
  }

  if (
    typeof amountMinor !== 'number' ||
    !Number.isSafeInteger(amountMinor) ||
    amountMinor <= 0 ||
    amountMinor > MAX_AMOUNT_MINOR
  ) {
    return {
      ok: false,
      statusCode: 422,
      code: ERROR_CODES.DOMAIN_INVALID,
      message: `amountMinor must be a positive integer <= ${MAX_AMOUNT_MINOR}.`,
    };
  }

  if (typeof currency !== 'string' || !ALLOWED_CURRENCIES.includes(currency)) {
    return {
      ok: false,
      statusCode: 422,
      code: ERROR_CODES.DOMAIN_INVALID,
      message: `currency must be one of: ${ALLOWED_CURRENCIES.join(', ')}.`,
    };
  }

  return {
    ok: true,
    value: {
      merchantId: merchantId.toLowerCase(),
      tokenRef,
      amountMinor,
      currency,
    },
  };
}

/**
 * Produces a deterministic SHA-256 hex hash for a validated authorization payload.
 * @param {{ merchantId: string, tokenRef: string, amountMinor: number, currency: string }} payload
 * @returns {string}
 */
export function canonicalRequestHash(payload) {
  const canonical = JSON.stringify({
    amountMinor: payload.amountMinor,
    currency: payload.currency,
    merchantId: payload.merchantId,
    tokenRef: payload.tokenRef,
  });
  return crypto.createHash('sha256').update(canonical).digest('hex');
}
