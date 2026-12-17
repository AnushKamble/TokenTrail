import crypto from 'node:crypto';
import { LEDGER_DIRECTION } from '@tokentrail/contracts';

/**
 * Builds a balanced double-entry simulated ledger posting pair for an approved authorization.
 * Sum of DEBIT and CREDIT amounts per currency is always 0.
 *
 * @param {object} params
 * @param {string} params.requestId
 * @param {string} params.accountId
 * @param {string} params.merchantId
 * @param {number} params.amountMinor
 * @param {string} params.currency
 */
export function buildAuthorizationLedgerEntries({
  requestId,
  accountId,
  merchantId,
  amountMinor,
  currency,
}) {
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) {
    throw new Error('Ledger posting amountMinor must be a positive integer.');
  }

  return [
    {
      id: crypto.randomUUID(),
      requestId,
      accountRef: `synthetic_account:${accountId}:available`,
      direction: LEDGER_DIRECTION.DEBIT,
      amountMinor,
      currency,
      entryType: 'AUTH_HOLD_DEBIT',
    },
    {
      id: crypto.randomUUID(),
      requestId,
      accountRef: `synthetic_merchant:${merchantId}:pending`,
      direction: LEDGER_DIRECTION.CREDIT,
      amountMinor,
      currency,
      entryType: 'AUTH_HOLD_CREDIT',
    },
  ];
}

/**
 * Computes net balance per currency for a list of ledger entries.
 * Credits are positive, debits are negative; a balanced set sums to 0 for every currency.
 * @param {Array<{ direction: string, amountMinor?: number, amount_minor?: number | string, currency: string }>} entries
 * @returns {Record<string, number>}
 */
export function computeNetByCurrency(entries) {
  const totals = {};
  for (const entry of entries) {
    const rawAmount = entry.amountMinor ?? entry.amount_minor;
    const amount = typeof rawAmount === 'string' ? Number.parseInt(rawAmount, 10) : rawAmount;
    const signed = entry.direction === LEDGER_DIRECTION.CREDIT ? amount : -amount;
    totals[entry.currency] = (totals[entry.currency] || 0) + signed;
  }
  return totals;
}

/**
 * Verifies that all currencies in the given ledger entries sum to zero.
 * @param {Array<{ direction: string, amountMinor?: number, amount_minor?: number | string, currency: string }>} entries
 * @returns {boolean}
 */
export function isLedgerBalanced(entries) {
  const totals = computeNetByCurrency(entries);
  return Object.values(totals).every((net) => net === 0);
}
