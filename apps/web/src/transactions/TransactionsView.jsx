import { useCallback, useEffect, useState } from 'react';
import { AUTHORIZATION_STATUS } from '@tokentrail/contracts';
import { apiRequest, formatMinorUnits } from '../api.js';

export default function TransactionsView({ selectedId, onSelectId }) {
  const [items, setItems] = useState([]);
  const [nextCursor, setNextCursor] = useState(null);
  const [statusFilter, setStatusFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState(null);

  const loadTransactions = useCallback(
    async (cursor = null, append = false) => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams();
        if (statusFilter) params.set('status', statusFilter);
        if (cursor) params.set('cursor', cursor);
        params.set('limit', '20');
        const data = await apiRequest(`/transactions?${params.toString()}`);
        setItems((prev) => (append ? [...prev, ...(data.items || [])] : data.items || []));
        setNextCursor(data.nextCursor || null);
      } catch (err) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    },
    [statusFilter],
  );

  useEffect(() => {
    loadTransactions(null, false);
  }, [loadTransactions]);

  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      return;
    }
    let cancelled = false;
    async function loadDetail() {
      setDetailLoading(true);
      setDetailError(null);
      try {
        const data = await apiRequest(`/transactions/${selectedId}`);
        if (!cancelled) setDetail(data);
      } catch (err) {
        if (!cancelled) setDetailError(err.message);
      } finally {
        if (!cancelled) setDetailLoading(false);
      }
    }
    loadDetail();
    return () => {
      cancelled = true;
    };
  }, [selectedId]);

  return (
    <div className="grid-list">
      <section className="card">
        <div className="header-row">
          <h2>Transactions</h2>
          <div className="inline-row">
            <select
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="">All statuses</option>
              {Object.values(AUTHORIZATION_STATUS).map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => loadTransactions(null, false)}
              disabled={loading}
            >
              Refresh
            </button>
          </div>
        </div>

        {error && (
          <p className="alert alert-err" role="alert">
            {error}
          </p>
        )}

        {!loading && items.length === 0 && !error && (
          <p className="subtitle">No synthetic transactions found for this filter.</p>
        )}

        {items.length > 0 && (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Request ID</th>
                  <th>Status</th>
                  <th>Amount</th>
                  <th>Token Ref</th>
                  <th>Reasons</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {items.map((tx) => (
                  <tr key={tx.requestId}>
                    <td className="mono">{tx.requestId.slice(0, 8)}…</td>
                    <td>
                      <span className={`status-pill status-${tx.status.toLowerCase()}`}>
                        {tx.status}
                      </span>
                    </td>
                    <td>{formatMinorUnits(tx.amountMinor, tx.currency)}</td>
                    <td className="mono">{tx.tokenRef}</td>
                    <td className="mono">{(tx.decision?.reasonCodes || []).join(', ')}</td>
                    <td>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={() => onSelectId(tx.requestId)}
                      >
                        Inspect
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {nextCursor && (
          <div style={{ marginTop: '0.75rem' }}>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => loadTransactions(nextCursor, true)}
              disabled={loading}
            >
              Load More
            </button>
          </div>
        )}
      </section>

      {selectedId && (
        <section className="card" aria-live="polite">
          <div className="header-row">
            <h2>Transaction Detail</h2>
            <button type="button" className="btn btn-secondary" onClick={() => onSelectId(null)}>
              Close
            </button>
          </div>

          {detailLoading && <p>Loading transaction timeline and ledger...</p>}
          {detailError && <p className="alert alert-err">{detailError}</p>}

          {detail && (
            <div className="grid-list">
              <dl className="kv-list">
                <dt>Request ID</dt>
                <dd className="mono">{detail.requestId}</dd>
                <dt>Status</dt>
                <dd>
                  <span className={`status-pill status-${detail.status.toLowerCase()}`}>
                    {detail.status}
                  </span>
                </dd>
                <dt>Amount</dt>
                <dd>{formatMinorUnits(detail.amountMinor, detail.currency)}</dd>
                <dt>Rule Version</dt>
                <dd className="mono">v{detail.decision?.ruleVersion}</dd>
                <dt>Reason Codes</dt>
                <dd className="mono">{(detail.decision?.reasonCodes || []).join(', ')}</dd>
                <dt>Idempotency Key</dt>
                <dd className="mono">{detail.idempotency.key}</dd>
                <dt>Request Hash</dt>
                <dd className="mono">{detail.idempotency.requestHash}</dd>
              </dl>

              <div>
                <h3>Ordered Event Journal</h3>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Seq</th>
                        <th>Event Type</th>
                        <th>Timestamp</th>
                      </tr>
                    </thead>
                    <tbody>
                      {detail.events.map((ev) => (
                        <tr key={ev.id}>
                          <td className="mono">#{ev.sequenceNo}</td>
                          <td className="mono">{ev.eventType}</td>
                          <td className="mono">{ev.createdAt}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div>
                <h3>
                  Simulated Ledger{' '}
                  <span className={`status-pill ${detail.ledger.balanced ? 'status-approved' : 'status-declined'}`}>
                    {detail.ledger.balanced ? 'BALANCED (SUM = 0)' : 'IMBALANCED'}
                  </span>
                </h3>
                {detail.ledger.entries.length === 0 ? (
                  <p className="subtitle">No ledger postings (only APPROVED authorizations post simulated holds).</p>
                ) : (
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Direction</th>
                          <th>Account Ref</th>
                          <th>Amount</th>
                          <th>Entry Type</th>
                        </tr>
                      </thead>
                      <tbody>
                        {detail.ledger.entries.map((entry) => (
                          <tr key={entry.id}>
                            <td className="mono">{entry.direction}</td>
                            <td className="mono">{entry.accountRef}</td>
                            <td>{formatMinorUnits(entry.amountMinor, entry.currency)}</td>
                            <td className="mono">{entry.entryType}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
