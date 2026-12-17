import crypto from 'node:crypto';
import { AUTHORIZATION_STATUS, LEDGER_DIRECTION } from '@tokentrail/contracts';

/**
 * Pure discrepancy detector over authorization requests and their ledger entries.
 * Reports inconsistencies without mutating any ledger or event rows.
 *
 * @param {{
 *   requests: Array<{ id: string, status: string, amount_minor: number | string, currency: string }>,
 *   ledgerEntries: Array<{ request_id: string, direction: string, amount_minor: number | string, currency: string }>
 * }} input
 */
export function detectLedgerDiscrepancies({ requests, ledgerEntries }) {
  const entriesByRequest = new Map();
  for (const entry of ledgerEntries) {
    const list = entriesByRequest.get(entry.request_id) || [];
    list.push(entry);
    entriesByRequest.set(entry.request_id, list);
  }

  const discrepancies = [];

  for (const req of requests) {
    const reqAmount = typeof req.amount_minor === 'string'
      ? Number.parseInt(req.amount_minor, 10)
      : req.amount_minor;
    const entries = entriesByRequest.get(req.id) || [];

    if (req.status === AUTHORIZATION_STATUS.APPROVED && entries.length === 0) {
      discrepancies.push({
        code: 'MISSING_LEDGER_POSTINGS',
        requestId: req.id,
        expected: { debitMinor: reqAmount, creditMinor: reqAmount, currency: req.currency },
        actual: { entryCount: 0 },
      });
      continue;
    }

    if (entries.length === 0) continue;

    const netByCurrency = {};
    let totalDebitInReqCurrency = 0;

    for (const e of entries) {
      const amt = typeof e.amount_minor === 'string'
        ? Number.parseInt(e.amount_minor, 10)
        : e.amount_minor;
      const signed = e.direction === LEDGER_DIRECTION.CREDIT ? amt : -amt;
      netByCurrency[e.currency] = (netByCurrency[e.currency] || 0) + signed;
      if (e.currency === req.currency && e.direction === LEDGER_DIRECTION.DEBIT) {
        totalDebitInReqCurrency += amt;
      }
    }

    const imbalanced = Object.entries(netByCurrency).filter(([, net]) => net !== 0);
    if (imbalanced.length > 0) {
      discrepancies.push({
        code: 'UNBALANCED_LEDGER_POSTINGS',
        requestId: req.id,
        expected: { netByCurrency: Object.fromEntries(imbalanced.map(([c]) => [c, 0])) },
        actual: { netByCurrency },
      });
    } else if (
      req.status === AUTHORIZATION_STATUS.APPROVED &&
      totalDebitInReqCurrency !== reqAmount
    ) {
      discrepancies.push({
        code: 'LEDGER_AMOUNT_MISMATCH',
        requestId: req.id,
        expected: { debitMinor: reqAmount, currency: req.currency },
        actual: { debitMinor: totalDebitInReqCurrency, currency: req.currency },
      });
    }
  }

  return discrepancies;
}

/**
 * Claims and executes one PENDING reconciliation run against PostgreSQL.
 * Never modifies ledger_entries or transaction_events.
 *
 * @param {import('pg').Pool} pool
 * @returns {Promise<{ runId: string, status: string, discrepancyCount: number } | null>}
 */
export async function runPendingReconciliation(pool) {
  const client = await pool.connect();
  let run = null;

  try {
    await client.query('BEGIN');
    const claimRes = await client.query(
      `WITH next_run AS (
         SELECT id
         FROM reconciliation_runs
         WHERE status = 'PENDING'
         ORDER BY created_at ASC
         LIMIT 1
         FOR UPDATE SKIP LOCKED
       )
       UPDATE reconciliation_runs r
       SET status = 'RUNNING', started_at = now()
       FROM next_run
       WHERE r.id = next_run.id
       RETURNING r.id, r.range_start, r.range_end`,
    );
    await client.query('COMMIT');
    if (claimRes.rowCount === 0) return null;
    run = claimRes.rows[0];
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    client.release();
    throw err;
  }

  try {
    await client.query('BEGIN');

    const reqRes = await client.query(
      `SELECT id, status, amount_minor, currency
       FROM authorization_requests
       WHERE created_at >= $1 AND created_at <= $2`,
      [run.range_start, run.range_end],
    );

    const requestIds = reqRes.rows.map((r) => r.id);
    let ledgerRows = [];
    if (requestIds.length > 0) {
      const ledgerRes = await client.query(
        `SELECT request_id, direction, amount_minor, currency
         FROM ledger_entries
         WHERE request_id = ANY($1::uuid[])`,
        [requestIds],
      );
      ledgerRows = ledgerRes.rows;
    }

    const discrepancies = detectLedgerDiscrepancies({
      requests: reqRes.rows,
      ledgerEntries: ledgerRows,
    });

    for (const d of discrepancies) {
      await client.query(
        `INSERT INTO reconciliation_discrepancies
           (id, run_id, code, request_id, expected_json, actual_json)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb)`,
        [
          crypto.randomUUID(),
          run.id,
          d.code,
          d.requestId,
          JSON.stringify(d.expected),
          JSON.stringify(d.actual),
        ],
      );
    }

    await client.query(
      `UPDATE reconciliation_runs
       SET status = 'COMPLETED',
           discrepancy_count = $1,
           finished_at = now()
       WHERE id = $2`,
      [discrepancies.length, run.id],
    );

    await client.query('COMMIT');
    return {
      runId: run.id,
      status: 'COMPLETED',
      discrepancyCount: discrepancies.length,
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    await client.query(
      `UPDATE reconciliation_runs
       SET status = 'FAILED', finished_at = now()
       WHERE id = $1`,
      [run.id],
    ).catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
