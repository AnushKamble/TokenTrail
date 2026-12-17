import { execSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { detectLedgerDiscrepancies } from '../apps/worker/src/reconciliation/reconcile.js';
import { processAuthorization } from '../apps/api/src/authorization/authorizationService.js';
import { runMigrations } from '../apps/api/src/db/migrate.js';
import { seedSyntheticData } from '../apps/api/src/db/seed.js';
import { SYNTHETIC_MERCHANTS, SYNTHETIC_TOKENS } from '../packages/fixtures/src/index.js';

const requireFromApi = createRequire(new URL('../apps/api/package.json', import.meta.url));

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RESULTS_DIR = path.join(__dirname, 'results');

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function percentile(values, p) {
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.ceil((p / 100) * sorted.length) - 1;
  return sorted[Math.max(0, Math.min(idx, sorted.length - 1))];
}

function generateSyntheticReconcileDataset(entryCount = 100_000) {
  const pairCount = Math.floor(entryCount / 2);
  const requests = new Array(pairCount);
  const ledgerEntries = new Array(pairCount * 2 + 1);

  for (let i = 0; i < pairCount; i += 1) {
    const reqId = `req-bench-${i}`;
    requests[i] = {
      id: reqId,
      status: 'APPROVED',
      amount_minor: 1000,
      currency: 'USD',
    };
    ledgerEntries[i * 2] = {
      request_id: reqId,
      direction: 'DEBIT',
      amount_minor: 1000,
      currency: 'USD',
    };
    ledgerEntries[i * 2 + 1] = {
      request_id: reqId,
      direction: 'CREDIT',
      amount_minor: 1000,
      currency: 'USD',
    };
  }

  // Deterministic injected mismatch on the last request
  ledgerEntries[pairCount * 2] = {
    request_id: `req-bench-${pairCount - 1}`,
    direction: 'DEBIT',
    amount_minor: 100,
    currency: 'USD',
  };

  return { requests, ledgerEntries };
}

async function runInMemoryReconciliationBenchmark() {
  const { requests, ledgerEntries } = generateSyntheticReconcileDataset(100_000);
  // Warmup
  detectLedgerDiscrepancies({ requests: requests.slice(0, 1000), ledgerEntries: ledgerEntries.slice(0, 2000) });

  const runsMs = [];
  let discrepancyCount = 0;
  for (let rep = 0; rep < 3; rep += 1) {
    const t0 = performance.now();
    const discrepancies = detectLedgerDiscrepancies({ requests, ledgerEntries });
    const dt = performance.now() - t0;
    discrepancyCount = discrepancies.length;
    runsMs.push(Number(dt.toFixed(2)));
  }

  return {
    scope: 'in-memory pure reconciliation engine (no DB I/O)',
    entryCount: ledgerEntries.length,
    requestCount: requests.length,
    discrepancyCount,
    repetitionsMs: runsMs,
    medianMs: Number(median(runsMs).toFixed(2)),
  };
}

async function runDatabaseBenchmarks(databaseUrl) {
  const pg = requireFromApi('pg');
  const pool = new pg.Pool({ connectionString: databaseUrl });
  await runMigrations(pool);
  await seedSyntheticData(pool);

  const basePayload = {
    merchantId: SYNTHETIC_MERCHANTS[0].id,
    tokenRef: SYNTHETIC_TOKENS[0].tokenRef,
    amountMinor: 1250,
    currency: 'USD',
  };

  try {
    // Warmup
    for (let i = 0; i < 10; i += 1) {
      await processAuthorization({
        pool,
        payload: basePayload,
        idempotencyKey: `bench-warmup-${Date.now()}-${i}`,
      });
    }

    // 1. Authorization p95 (1,000 sequential requests x 3 repetitions)
    const p95Runs = [];
    for (let rep = 0; rep < 3; rep += 1) {
      const latencies = [];
      for (let i = 0; i < 1000; i += 1) {
        const t0 = performance.now();
        await processAuthorization({
          pool,
          payload: basePayload,
          idempotencyKey: `bench-seq-${Date.now()}-${rep}-${i}`,
        });
        latencies.push(performance.now() - t0);
      }
      p95Runs.push(Number(percentile(latencies, 95).toFixed(2)));
    }

    // 2. Duplicate suppression (50 concurrent same-key requests x 3 repetitions)
    const dupRuns = [];
    for (let rep = 0; rep < 3; rep += 1) {
      const key = `bench-dup-${Date.now()}-${rep}`;
      const results = await Promise.all(
        Array.from({ length: 50 }, () =>
          processAuthorization({ pool, payload: basePayload, idempotencyKey: key }),
        ),
      );
      const uniqueIds = new Set(results.map((r) => r.body.requestId)).size;
      dupRuns.push({
        clients: 50,
        uniqueLogicalAuthorizations: uniqueIds,
        createdCount: results.filter((r) => r.statusCode === 201).length,
        replayedCount: results.filter((r) => r.statusCode === 200).length,
      });
    }

    return {
      authorizationP95: {
        repetitionsMs: p95Runs,
        medianMs: Number(median(p95Runs).toFixed(2)),
      },
      duplicateSuppression: dupRuns,
    };
  } finally {
    await pool.end();
  }
}

async function main() {
  let commit = 'unknown';
  try {
    commit = execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim();
  } catch {
    // ignore
  }

  const cpus = os.cpus();
  const envInfo = {
    os: `${os.platform()} ${os.release()} (${os.arch()})`,
    cpuModel: cpus[0]?.model || 'unknown',
    cpuCores: cpus.length,
    totalMemoryMb: Math.round(os.totalmem() / (1024 * 1024)),
    nodeVersion: process.version,
    commit,
    timestamp: new Date().toISOString(),
  };

  const inMemoryReconciliation = await runInMemoryReconciliationBenchmark();

  const databaseUrl = process.env.DATABASE_URL || '';
  const dbBenchmarks = databaseUrl
    ? await runDatabaseBenchmarks(databaseUrl)
    : { status: 'NOT_MEASURED', reason: 'DATABASE_URL unset; PostgreSQL not running locally.' };

  const output = {
    syntheticDisclaimer: 'Synthetic-only educational simulator benchmarks. Not real payment performance.',
    environment: envInfo,
    inMemoryReconciliation,
    dbBenchmarks,
  };

  await fs.mkdir(RESULTS_DIR, { recursive: true });
  const dateStr = new Date().toISOString().slice(0, 10);
  const outPath = path.join(RESULTS_DIR, `${dateStr}-${commit}.json`);
  await fs.writeFile(outPath, `${JSON.stringify(output, null, 2)}\n`, 'utf8');

  console.log(`Benchmark results written to ${outPath}`);
  console.log(JSON.stringify(output, null, 2));
}

main().catch((err) => {
  console.error('Benchmark run failed:', err);
  process.exit(1);
});
