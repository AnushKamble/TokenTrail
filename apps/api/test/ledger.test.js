import { describe, it, expect } from 'vitest';
import {
  buildAuthorizationLedgerEntries,
  computeNetByCurrency,
  isLedgerBalanced,
} from '../src/ledger/ledgerService.js';

describe('Simulated ledger service', () => {
  it('builds balanced debit/credit entries summing to zero per currency', () => {
    const entries = buildAuthorizationLedgerEntries({
      requestId: 'req-1',
      accountId: 'acct-1',
      merchantId: 'merch-1',
      amountMinor: 2500,
      currency: 'USD',
    });

    expect(entries).toHaveLength(2);
    expect(entries[0].direction).toBe('DEBIT');
    expect(entries[1].direction).toBe('CREDIT');
    expect(computeNetByCurrency(entries)).toEqual({ USD: 0 });
    expect(isLedgerBalanced(entries)).toBe(true);
  });

  it('detects imbalanced ledger entries', () => {
    const imbalanced = [
      { direction: 'DEBIT', amountMinor: 1000, currency: 'EUR' },
      { direction: 'CREDIT', amountMinor: 900, currency: 'EUR' },
    ];
    expect(computeNetByCurrency(imbalanced)).toEqual({ EUR: -100 });
    expect(isLedgerBalanced(imbalanced)).toBe(false);
  });
});
