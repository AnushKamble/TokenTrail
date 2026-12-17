import { useCallback, useEffect, useState } from 'react';
import { SYNTHETIC_DISCLAIMER } from '@tokentrail/contracts';
import { API_BASE, getOperatorToken, setOperatorToken } from './api.js';
import SubmitView from './transactions/SubmitView.jsx';
import TransactionsView from './transactions/TransactionsView.jsx';
import TokensView from './tokens/TokensView.jsx';
import RulesView from './rules/RulesView.jsx';
import ReconciliationView from './reconciliation/ReconciliationView.jsx';

const TABS = [
  { id: 'overview', label: 'Submit Authorization' },
  { id: 'transactions', label: 'Transactions' },
  { id: 'tokens', label: 'Tokens' },
  { id: 'rules', label: 'Rules' },
  { id: 'reconciliation', label: 'Reconciliation' },
];

export default function App() {
  const [activeTab, setActiveTab] = useState('overview');
  const [selectedTxId, setSelectedTxId] = useState(null);
  const [healthState, setHealthState] = useState({ status: 'checking', data: null, error: null });
  const [tokenInput, setTokenInput] = useState(() => getOperatorToken());
  const [tokenSaved, setTokenSaved] = useState(() => Boolean(getOperatorToken()));
  const [tokenVersion, setTokenVersion] = useState(0);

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

  function handleInspectTransaction(requestId) {
    setSelectedTxId(requestId);
    setActiveTab('transactions');
  }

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
          <div className="inline-row">
            <input
              type="password"
              aria-label="Operator Bearer Token"
              placeholder="Operator token (if auth enabled)"
              value={tokenInput}
              onChange={(e) => {
                setTokenInput(e.target.value);
                setTokenSaved(false);
              }}
              style={{ width: '210px' }}
            />
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                setOperatorToken(tokenInput.trim());
                setTokenSaved(Boolean(tokenInput.trim()));
                setTokenVersion((v) => v + 1);
              }}
            >
              {tokenSaved ? 'Token Active' : 'Set Token'}
            </button>
            {tokenSaved && (
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  setTokenInput('');
                  setOperatorToken('');
                  setTokenSaved(false);
                  setTokenVersion((v) => v + 1);
                }}
              >
                Clear
              </button>
            )}
            {healthState.status === 'ok' && (
              <span className="status-pill status-approved">API HEALTHY</span>
            )}
            {healthState.status === 'error' && (
              <span className="status-pill status-declined" title={healthState.error}>
                API UNREACHABLE
              </span>
            )}
            <button
              type="button"
              className="btn btn-secondary"
              onClick={checkHealth}
              disabled={healthState.status === 'checking'}
            >
              {healthState.status === 'checking' ? 'Checking...' : 'Check API'}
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

        {activeTab === 'overview' && (
          <SubmitView key={`overview-${tokenVersion}`} onInspectTransaction={handleInspectTransaction} />
        )}
        {activeTab === 'transactions' && (
          <TransactionsView key={`transactions-${tokenVersion}`} selectedId={selectedTxId} onSelectId={setSelectedTxId} />
        )}
        {activeTab === 'tokens' && <TokensView key={`tokens-${tokenVersion}`} />}
        {activeTab === 'rules' && <RulesView key={`rules-${tokenVersion}`} />}
        {activeTab === 'reconciliation' && <ReconciliationView key={`recon-${tokenVersion}`} />}
      </main>
    </div>
  );
}
