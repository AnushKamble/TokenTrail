import { useEffect, useState } from 'react';
import { ALLOWED_CURRENCIES } from '@tokentrail/contracts';
import { SYNTHETIC_AUTH_PRESETS } from '@tokentrail/fixtures';
import { apiRequest, formatMinorUnits } from '../api.js';

function randomKey() {
  return `syn-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export default function SubmitView({ onInspectTransaction }) {
  const [merchants, setMerchants] = useState([]);
  const [tokens, setTokens] = useState([]);
  const [loadingCatalog, setLoadingCatalog] = useState(true);
  const [catalogError, setCatalogError] = useState(null);

  const [merchantId, setMerchantId] = useState('');
  const [tokenRef, setTokenRef] = useState('');
  const [amountMinor, setAmountMinor] = useState('1250');
  const [currency, setCurrency] = useState('USD');
  const [idempotencyKey, setIdempotencyKey] = useState(randomKey);

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState(null);
  const [result, setResult] = useState(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoadingCatalog(true);
      setCatalogError(null);
      try {
        const [mRes, tRes] = await Promise.all([
          apiRequest('/merchants'),
          apiRequest('/tokens?limit=100'),
        ]);
        if (cancelled) return;
        const mItems = mRes.items || [];
        const tItems = tRes.items || [];
        setMerchants(mItems);
        setTokens(tItems);
        if (mItems.length > 0) setMerchantId(mItems[0].id);
        if (tItems.length > 0) setTokenRef(tItems[0].tokenRef);
      } catch (err) {
        if (!cancelled) setCatalogError(err.message);
      } finally {
        if (!cancelled) setLoadingCatalog(false);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, []);

  const merchantTokens = tokens.filter((t) => !merchantId || t.merchantId === merchantId);

  function applyPreset(preset) {
    setMerchantId(preset.merchantId);
    setTokenRef(preset.tokenRef);
    setAmountMinor(String(preset.amountMinor));
    setCurrency(preset.currency);
    setIdempotencyKey(randomKey());
    setSubmitError(null);
    setResult(null);
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setSubmitting(true);
    setSubmitError(null);
    try {
      const parsedAmount = Number(amountMinor);
      const data = await apiRequest('/authorizations', {
        method: 'POST',
        headers: { 'Idempotency-Key': idempotencyKey.trim() },
        body: JSON.stringify({
          merchantId,
          tokenRef,
          amountMinor: parsedAmount,
          currency,
        }),
      });
      setResult(data);
    } catch (err) {
      setSubmitError(`${err.code || 'ERROR'}: ${err.message}`);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="grid-list">
      <section className="card">
        <h2>Submit Synthetic Authorization</h2>
        <p className="subtitle">
          Evaluates deterministic versioned rules and commits request, decision, sequenced events, balanced ledger, and outbox atomically.
        </p>

        <div className="preset-row" aria-label="Demo Presets">
          {SYNTHETIC_AUTH_PRESETS.map((preset) => (
            <button
              key={preset.label}
              type="button"
              className="btn btn-secondary"
              onClick={() => applyPreset(preset)}
            >
              {preset.label}
            </button>
          ))}
        </div>

        {loadingCatalog && <p>Loading synthetic merchants and tokens...</p>}
        {catalogError && (
          <p className="alert alert-err" role="alert">
            Could not load synthetic catalog from API: {catalogError}
          </p>
        )}

        <form onSubmit={handleSubmit} className="form-grid">
          <label className="field">
            <span>Synthetic Merchant</span>
            <select
              value={merchantId}
              onChange={(e) => {
                const nextId = e.target.value;
                setMerchantId(nextId);
                const firstToken = tokens.find((t) => t.merchantId === nextId);
                if (firstToken) setTokenRef(firstToken.tokenRef);
              }}
              required
            >
              {merchants.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </label>

          <label className="field">
            <span>Synthetic Token Ref</span>
            <select value={tokenRef} onChange={(e) => setTokenRef(e.target.value)} required>
              {merchantTokens.map((t) => (
                <option key={t.id} value={t.tokenRef}>
                  {t.tokenRef} ({t.state})
                </option>
              ))}
            </select>
          </label>

          <label className="field">
            <span>Amount (integer minor units)</span>
            <input
              type="number"
              min="1"
              step="1"
              value={amountMinor}
              onChange={(e) => setAmountMinor(e.target.value)}
              required
            />
          </label>

          <label className="field">
            <span>Currency</span>
            <select value={currency} onChange={(e) => setCurrency(e.target.value)}>
              {ALLOWED_CURRENCIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>

          <label className="field field-wide">
            <span>Idempotency-Key</span>
            <div className="inline-row">
              <input
                type="text"
                value={idempotencyKey}
                onChange={(e) => setIdempotencyKey(e.target.value)}
                required
              />
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setIdempotencyKey(randomKey())}
              >
                New Key
              </button>
            </div>
          </label>

          <div className="field-wide">
            <button type="submit" className="btn" disabled={submitting || !merchantId || !tokenRef}>
              {submitting ? 'Submitting...' : 'Submit Authorization'}
            </button>
          </div>
        </form>

        {submitError && (
          <div className="alert alert-err" role="alert">
            {submitError}
          </div>
        )}
      </section>

      {result && (
        <section className="card" aria-live="polite">
          <h2>Authorization Outcome</h2>
          <p>
            <span className={`status-pill status-${result.status.toLowerCase()}`}>
              {result.status}
            </span>{' '}
            {result.idempotentReplay ? (
              <span className="status-pill status-neutral">IDEMPOTENT REPLAY (200)</span>
            ) : (
              <span className="status-pill status-neutral">NEW DECISION (201)</span>
            )}
          </p>
          <dl className="kv-list">
            <dt>Request ID</dt>
            <dd className="mono">{result.requestId}</dd>
            <dt>Amount</dt>
            <dd>{formatMinorUnits(result.amountMinor, result.currency)}</dd>
            <dt>Rule Version</dt>
            <dd className="mono">v{result.decision?.ruleVersion}</dd>
            <dt>Reason Codes</dt>
            <dd className="mono">{(result.decision?.reasonCodes || []).join(', ')}</dd>
            <dt>Idempotency Key</dt>
            <dd className="mono">{result.idempotencyKey}</dd>
          </dl>
          <button
            type="button"
            className="btn"
            onClick={() => onInspectTransaction(result.requestId)}
          >
            Inspect Timeline &amp; Ledger
          </button>
        </section>
      )}
    </div>
  );
}
