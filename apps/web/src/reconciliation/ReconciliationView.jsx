import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../api.js';

function toLocalDatetimeInput(date) {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

export default function ReconciliationView() {
  const [rangeStart, setRangeStart] = useState(() =>
    toLocalDatetimeInput(new Date(Date.now() - 24 * 60 * 60 * 1000)),
  );
  const [rangeEnd, setRangeEnd] = useState(() =>
    toLocalDatetimeInput(new Date(Date.now() + 5 * 60 * 1000)),
  );

  const [runs, setRuns] = useState([]);
  const [selectedRun, setSelectedRun] = useState(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [injecting, setInjecting] = useState(false);
  const [error, setError] = useState(null);
  const [message, setMessage] = useState(null);

  const loadRuns = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiRequest('/reconciliation-runs');
      setRuns(data.items || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadRuns();
  }, [loadRuns]);

  async function handleStartRun(e) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setMessage(null);
    try {
      const created = await apiRequest('/reconciliation-runs', {
        method: 'POST',
        body: JSON.stringify({
          rangeStart: new Date(rangeStart).toISOString(),
          rangeEnd: new Date(rangeEnd).toISOString(),
        }),
      });
      setMessage(`Queued reconciliation run ${created.id.slice(0, 8)}… (${created.status}).`);
      await loadRuns();
      await inspectRun(created.id);
    } catch (err) {
      setError(`${err.code || 'ERROR'}: ${err.message}`);
    } finally {
      setSubmitting(false);
    }
  }

  async function inspectRun(runId) {
    try {
      const data = await apiRequest(`/reconciliation-runs/${runId}`);
      setSelectedRun(data);
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleInjectMismatch() {
    setInjecting(true);
    setError(null);
    setMessage(null);
    try {
      const res = await apiRequest('/demo/fault-injections', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      setMessage(
        `Demo fault injected (${res.label}) on request ${res.requestId.slice(0, 8)}… (+${res.amountMinor} ${res.currency} unbalanced debit). Run reconciliation to detect it.`,
      );
    } catch (err) {
      setError(`${err.code || 'ERROR'}: ${err.message}`);
    } finally {
      setInjecting(false);
    }
  }

  return (
    <div className="grid-list">
      <section className="card">
        <h2>Ledger Reconciliation</h2>
        <p className="subtitle">
          Independently recomputes simulated ledger invariants over a bounded window and reports discrepancies without mutating history.
        </p>

        <form onSubmit={handleStartRun} className="form-grid">
          <label className="field">
            <span>Range Start</span>
            <input
              type="datetime-local"
              value={rangeStart}
              onChange={(e) => setRangeStart(e.target.value)}
              required
            />
          </label>
          <label className="field">
            <span>Range End (max 31 days)</span>
            <input
              type="datetime-local"
              value={rangeEnd}
              onChange={(e) => setRangeEnd(e.target.value)}
              required
            />
          </label>
          <div className="field-wide inline-row">
            <button type="submit" className="btn" disabled={submitting}>
              {submitting ? 'Queueing...' : 'Start Reconciliation Run'}
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={handleInjectMismatch}
              disabled={injecting}
            >
              {injecting ? 'Injecting...' : 'Demo-Only: Inject Ledger Mismatch'}
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={loadRuns}
              disabled={loading}
            >
              Refresh Runs
            </button>
          </div>
        </form>

        {message && <p className="alert alert-ok" role="status">{message}</p>}
        {error && <p className="alert alert-err" role="alert">{error}</p>}
      </section>

      <section className="card">
        <h3>Recent Reconciliation Runs</h3>
        {!loading && runs.length === 0 && (
          <p className="subtitle">No reconciliation runs yet.</p>
        )}
        {runs.length > 0 && (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Run ID</th>
                  <th>Status</th>
                  <th>Discrepancies</th>
                  <th>Created</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {runs.map((r) => (
                  <tr key={r.id}>
                    <td className="mono">{r.id.slice(0, 8)}…</td>
                    <td>
                      <span className={`status-pill ${r.status === 'COMPLETED' ? 'status-approved' : 'status-neutral'}`}>
                        {r.status}
                      </span>
                    </td>
                    <td className="mono">{r.discrepancyCount}</td>
                    <td className="mono">{r.createdAt}</td>
                    <td>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={() => inspectRun(r.id)}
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
      </section>

      {selectedRun && (
        <section className="card" aria-live="polite">
          <div className="header-row">
            <h3>Run Detail ({selectedRun.id.slice(0, 8)}…)</h3>
            <button type="button" className="btn btn-secondary" onClick={() => setSelectedRun(null)}>
              Close
            </button>
          </div>
          <p>
            Status: <span className="mono">{selectedRun.status}</span> | Discrepancies:{' '}
            <span className="mono">{selectedRun.discrepancyCount}</span>
          </p>
          {selectedRun.discrepancies.length === 0 ? (
            <p className="subtitle">No discrepancies recorded for this run.</p>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Code</th>
                    <th>Request ID</th>
                    <th>Expected</th>
                    <th>Actual</th>
                  </tr>
                </thead>
                <tbody>
                  {selectedRun.discrepancies.map((d) => (
                    <tr key={d.id}>
                      <td className="mono">{d.code}</td>
                      <td className="mono">{d.requestId || '—'}</td>
                      <td className="mono">{JSON.stringify(d.expected)}</td>
                      <td className="mono">{JSON.stringify(d.actual)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
