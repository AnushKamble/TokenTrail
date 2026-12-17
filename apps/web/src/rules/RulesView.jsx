import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../api.js';

export default function RulesView() {
  const [ruleSets, setRuleSets] = useState([]);
  const [draftRules, setDraftRules] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [message, setMessage] = useState(null);

  const loadRules = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiRequest('/rules');
      const items = data.items || [];
      setRuleSets(items);
      const active = items.find((r) => r.active) || items[0];
      if (active) setDraftRules({ ...active.rules });
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadRules();
  }, [loadRules]);

  const activeRuleSet = ruleSets.find((r) => r.active) || ruleSets[0];

  async function handlePublish(e) {
    e.preventDefault();
    if (!activeRuleSet || !draftRules) return;
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      const created = await apiRequest(`/rules/${activeRuleSet.id}`, {
        method: 'PUT',
        body: JSON.stringify({ rules: draftRules }),
      });
      setMessage(`Published immutable rule set v${created.version} (active).`);
      await loadRules();
    } catch (err) {
      setError(`${err.code || 'ERROR'}: ${err.message}`);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="grid-list">
      <section className="card">
        <h2>Deterministic Rule Versions</h2>
        <p className="subtitle">
          Rule evaluations are deterministic and pinned by version. Updating rules creates a new immutable version.
        </p>

        {message && <p className="alert alert-ok" role="status">{message}</p>}
        {error && <p className="alert alert-err" role="alert">{error}</p>}
        {loading && <p>Loading rule versions...</p>}

        {activeRuleSet && draftRules && (
          <form onSubmit={handlePublish} className="grid-list">
            <h3>Publish New Version (based on v{activeRuleSet.version})</h3>
            {Object.entries(draftRules).map(([flag, val]) => (
              <label key={flag} className="checkbox-row">
                <input
                  type="checkbox"
                  checked={Boolean(val)}
                  onChange={(e) => setDraftRules((prev) => ({ ...prev, [flag]: e.target.checked }))}
                />
                <span className="mono">{flag}</span>
              </label>
            ))}
            <div>
              <button type="submit" className="btn" disabled={saving}>
                {saving ? 'Publishing...' : 'Publish New Rule Version'}
              </button>
            </div>
          </form>
        )}
      </section>

      {ruleSets.length > 0 && (
        <section className="card">
          <h3>Version History</h3>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Version</th>
                  <th>Active</th>
                  <th>Flags</th>
                  <th>Created</th>
                </tr>
              </thead>
              <tbody>
                {ruleSets.map((rs) => (
                  <tr key={rs.id}>
                    <td className="mono">v{rs.version}</td>
                    <td>{rs.active ? 'ACTIVE' : 'HISTORICAL'}</td>
                    <td className="mono">{JSON.stringify(rs.rules)}</td>
                    <td className="mono">{rs.createdAt}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
