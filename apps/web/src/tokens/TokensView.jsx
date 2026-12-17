import { useCallback, useEffect, useState } from 'react';
import { TOKEN_STATE } from '@tokentrail/contracts';
import { apiRequest } from '../api.js';

const ACTIONS = [
  { key: 'suspend', label: 'Suspend', allowedFrom: [TOKEN_STATE.ACTIVE] },
  { key: 'resume', label: 'Resume', allowedFrom: [TOKEN_STATE.SUSPENDED] },
  { key: 'replace', label: 'Replace', allowedFrom: [TOKEN_STATE.ACTIVE, TOKEN_STATE.SUSPENDED] },
  { key: 'expire', label: 'Expire', allowedFrom: [TOKEN_STATE.ACTIVE, TOKEN_STATE.SUSPENDED] },
];

export default function TokensView() {
  const [tokens, setTokens] = useState([]);
  const [stateFilter, setStateFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState(null);
  const [message, setMessage] = useState(null);

  const loadTokens = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (stateFilter) params.set('state', stateFilter);
      const data = await apiRequest(`/tokens?${params.toString()}`);
      setTokens(data.items || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [stateFilter]);

  useEffect(() => {
    loadTokens();
  }, [loadTokens]);

  async function runAction(token, actionKey) {
    setBusyId(token.id);
    setError(null);
    setMessage(null);
    try {
      const res = await apiRequest(`/tokens/${token.id}/${actionKey}`, { method: 'POST' });
      const msg = res.replacementToken
        ? `Token ${token.tokenRef} replaced by ${res.replacementToken.tokenRef}.`
        : `Token ${token.tokenRef} transitioned to ${res.token.state}.`;
      setMessage(msg);
      await loadTokens();
    } catch (err) {
      setError(`${err.code || 'ERROR'}: ${err.message}`);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className="card">
      <div className="header-row">
        <h2>Synthetic Payment Tokens</h2>
        <div className="inline-row">
          <select
            aria-label="Filter tokens by state"
            value={stateFilter}
            onChange={(e) => setStateFilter(e.target.value)}
          >
            <option value="">All states</option>
            {Object.values(TOKEN_STATE).map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <button type="button" className="btn btn-secondary" onClick={loadTokens} disabled={loading}>
            Refresh
          </button>
        </div>
      </div>

      {message && <p className="alert alert-ok" role="status">{message}</p>}
      {error && <p className="alert alert-err" role="alert">{error}</p>}

      {!loading && tokens.length === 0 && !error && (
        <p className="subtitle">No synthetic tokens match this filter.</p>
      )}

      {tokens.length > 0 && (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Token Ref</th>
                <th>State</th>
                <th>Account Alias</th>
                <th>Replaced By</th>
                <th>Lifecycle Actions</th>
              </tr>
            </thead>
            <tbody>
              {tokens.map((t) => (
                <tr key={t.id}>
                  <td className="mono">{t.tokenRef}</td>
                  <td>
                    <span className={`status-pill status-${t.state.toLowerCase()}`}>
                      {t.state}
                    </span>
                  </td>
                  <td className="mono">{t.accountAlias}</td>
                  <td className="mono">{t.replacedById ? `${t.replacedById.slice(0, 8)}…` : '—'}</td>
                  <td>
                    <div className="inline-row">
                      {ACTIONS.map((a) => {
                        const allowed = a.allowedFrom.includes(t.state);
                        return (
                          <button
                            key={a.key}
                            type="button"
                            className="btn btn-secondary"
                            disabled={!allowed || busyId === t.id}
                            title={allowed ? a.label : `Cannot ${a.label.toLowerCase()} from ${t.state}`}
                            onClick={() => runAction(t, a.key)}
                          >
                            {a.label}
                          </button>
                        );
                      })}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
