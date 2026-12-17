import { describe, it, expect } from 'vitest';
import { detectLedgerDiscrepancies } from '../src/reconciliation/reconcile.js';

describe('Reconciliation discrepancy detector', () => {
  it('returns empty list when approved requests have balanced matching ledger entries', () => {
    const discrepancies = detectLedgerDiscrepancies({
      requests: [{ id: 'req-1', status: 'APPROVED', amount_minor: 1500, currency: 'USD' }],
      ledgerEntries: [
        { request_id: 'req-1', direction: 'DEBIT', amount_minor: 1500, currency: 'USD' },
        { request_id: 'req-1', direction: 'CREDIT', amount_minor: 1500, currency: 'USD' },
      ],
    });
    expect(discrepancies).toEqual([]);
  });

  it('detects missing postings, unbalanced postings, and amount mismatches', () => {
    const discrepancies = detectLedgerDiscrepancies({
      requests: [
        { id: 'req-missing', status: 'APPROVED', amount_minor: 1000, currency: 'USD' },
        { id: 'req-unbalanced', status: 'APPROVED', amount_minor: 1000, currency: 'USD' },
        { id: 'req-mismatch', status: 'APPROVED', amount_minor: 2000, currency: 'USD' },
      ],
      ledgerEntries: [
        { request_id: 'req-unbalanced', direction: 'DEBIT', amount_minor: 1000, currency: 'USD' },
        { request_id: 'req-unbalanced', direction: 'CREDIT', amount_minor: 1000, currency: 'USD' },
        { request_id: 'req-unbalanced', direction: 'DEBIT', amount_minor: 100, currency: 'USD' },
        { request_id: 'req-mismatch', direction: 'DEBIT', amount_minor: 1500, currency: 'USD' },
        { request_id: 'req-mismatch', direction: 'CREDIT', amount_minor: 1500, currency: 'USD' },
      ],
    });

    expect(discrepancies.map((d) => d.code)).toEqual([
      'MISSING_LEDGER_POSTINGS',
      'UNBALANCED_LEDGER_POSTINGS',
      'LEDGER_AMOUNT_MISMATCH',
    ]);
  });
});
