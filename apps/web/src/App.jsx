import { useCallback, useEffect, useState } from 'react';
import { SYNTHETIC_DISCLAIMER } from '@tokentrail/contracts';
import { SYNTHETIC_AUTH_PRESETS, SYNTHETIC_MERCHANTS, SYNTHETIC_TOKENS } from '@tokentrail/fixtures';

const API_BASE = import.meta.env.VITE_API_BASE_URL || 'http://127.0.0.1:3001/v1';

const TABS = [
  { id: 'overview', label: 'Overview & Fixtures' },
  { id: 'transactions', label: 'Transactions' },
  { id: 'tokens', label: 'Tokens' },
  { id: 'rules', label: 'Rules' },
  { id: 'reconciliation', label: 'Reconciliation' },
];

export default function App() {
  const [activeTab, setActiveTab] = useState('overview');
  const [healthState, setHealthState] = useState({ status: 'checking', data: null, error: null });

  const checkHealth = useCallback(async () => {
    setHealthState({ status: 'checking', data: null, error: null });
    try {
      const res = await fetch(`${API_BASE}/health`);
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data = await res.json();
      setHealthState({ status: 'ok', data, error: null });
    } catch (err) {
      setHealthState({
        status: 'error',
        data: null,
        error: err instanceof Error ? err.message : 'Unable to reach API',
      });
    }
  }, []);

  useEffect(() => {
    checkHealth();
  }, [checkHealth]);

  return (
    <div>
      <div className="disclaimer-banner" role="banner">
        {SYNTHETIC_DISCLAIMER}
      </div>

      <main className="app-shell">
        <header className="header">
          <div>
            <h1>TokenTrail Operator Console</h1>
            <p className="subtitle">Simulate payment decisions. Trace every state change.</p>
          </div>
          <div>
            <button
              type="button"
              className="btn"
              onClick={checkHealth}
              disabled={healthState.status === 'checking'}
            >
              {healthState.status === 'checking' ? 'Checking API...' : 'Refresh API Health'}
            </button>
          </div>
        </header>

        <nav className="nav-tabs" role="tablist" aria-label="TokenTrail Views">
          {TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              className="nav-tab"
              onClick={() => setActiveTab(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </nav>

        <section className="card" aria-live="polite">
          <h2>API Connectivity</h2>
          {healthState.status === 'checking' && <p>Checking <span className="mono">{API_BASE}/health</span>...</p>}
          {healthState.status === 'ok' && (
            <p>
              <span className="status-pill status-ok">HEALTHY</span>{' '}
              Service <span className="mono">{healthState.data.service}</span> responded at{' '}
              <span className="mono">{healthState.data.timestamp}</span>
            </p>
          )}
          {healthState.status === 'error' && (
            <p>
              <span className="status-pill status-err">UNREACHABLE</span>{' '}
              Could not reach <span className="mono">{API_BASE}/health</span> ({healthState.error}). Start the API server to connect.
            </p>
          )}
        </section>

        {activeTab === 'overview' && (
          <section className="card">
            <h2>Synthetic Seed Fixtures</h2>
            <p className="subtitle">
              Phase 1 workspace initialized. Authorization submission and ledger views will connect in Phases 3–4.
            </p>
            <div className="grid-list">
              <div>
                <strong>Merchants ({SYNTHETIC_MERCHANTS.length}):</strong>{' '}
                {SYNTHETIC_MERCHANTS.map((m) => (
                  <span key={m.id} className="mono" style={{ marginRight: '0.75rem' }}>
                    {m.name}
                  </span>
                ))}
              </div>
              <div>
                <strong>Tokens ({SYNTHETIC_TOKENS.length}):</strong>{' '}
                {SYNTHETIC_TOKENS.map((t) => (
                  <span key={t.id} className="mono" style={{ marginRight: '0.75rem' }}>
                    {t.tokenRef} ({t.state})
                  </span>
                ))}
              </div>
              <div>
                <strong>Presets ({SYNTHETIC_AUTH_PRESETS.length}):</strong>{' '}
                {SYNTHETIC_AUTH_PRESETS.map((p) => p.label).join(' | ')}
              </div>
            </div>
          </section>
        )}

        {activeTab !== 'overview' && (
          <section className="card">
            <h2>{TABS.find((t) => t.id === activeTab)?.label}</h2>
            <p className="subtitle">
              This view is scheduled for Phases 3–5 once PostgreSQL schema, authorization transactions, token lifecycle APIs, and the reconciliation worker are implemented.
            </p>
          </section>
        )}
      </main>
    </div>
  );
}
