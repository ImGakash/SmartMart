const { randomUUID } = require('crypto');
const { performance } = require('perf_hooks');

const BASE_URL = process.env.SMARTMART_API_BASE || 'http://localhost:4000/api';
const CONCURRENCY_LEVELS = [10, 25, 50];
const MAX_ITERATIONS = 200;
const MAX_DURATION_MS = 60_000;
const DEFAULT_STORE_ID = '20000000-0000-4000-8000-000000000001';

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.ceil((p / 100) * sorted.length) - 1;
  return sorted[Math.max(0, Math.min(sorted.length - 1, idx))];
}

async function apiRequest(path, { method = 'GET', headers = {}, body } = {}) {
  const res = await fetch(`${BASE_URL}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...headers
    },
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  return { status: res.status, data };
}

async function resetBetweenLevels() {
  for (let attempt = 1; attempt <= 5; attempt++) {
    const res = await apiRequest('/demo/reset', { method: 'POST' });
    if (res.status === 200) return;
    if (attempt < 5) {
      await new Promise((resolve) => setTimeout(resolve, 2000));
    } else {
      throw new Error(`POST /demo/reset failed with status ${res.status}`);
    }
  }
}

async function runLevel(concurrency) {
  await resetBetweenLevels();

  let iterationsStarted = 0;
  let totalIterations = 0;
  let completedCheckouts = 0;
  let conflict409 = 0;
  let server5xx = 0;
  let otherErrors = 0;
  const checkoutLatencies = [];

  const levelStart = performance.now();
  const deadline = levelStart + MAX_DURATION_MS;

  async function shopperWorker(workerIdx) {
    const custCode = String((workerIdx % 60) + 1).padStart(2, '0');
    const customerId = `30000000-0000-4000-8000-0000000000${custCode}`;

    while (true) {
      if (performance.now() >= deadline) break;
      const iterNum = ++iterationsStarted;
      if (iterNum > MAX_ITERATIONS) break;

      totalIterations++;
      try {
        // 1. GET /api/products?limit=50 (browse)
        const listRes = await apiRequest('/products?limit=50');
        if (listRes.status >= 500) {
          server5xx++;
          continue;
        }
        if (listRes.status !== 200 || !Array.isArray(listRes.data) || listRes.data.length === 0) {
          otherErrors++;
          continue;
        }

        // Pick an in-stock (product, store) pair to simulate realistic shopping
        const candidates = [];
        for (const prod of listRes.data) {
          if (Array.isArray(prod.availability)) {
            for (const avail of prod.availability) {
              if (avail.stockQty > 0) {
                candidates.push({ productId: prod.id, storeId: avail.storeId });
              }
            }
          }
        }
        const choice =
          candidates.length > 0
            ? candidates[Math.floor(Math.random() * candidates.length)]
            : { productId: listRes.data[0].id, storeId: DEFAULT_STORE_ID };

        // 2. GET /api/products/:id (product detail)
        const detailRes = await apiRequest(`/products/${choice.productId}`);
        if (detailRes.status >= 500) {
          server5xx++;
          continue;
        }

        // 3. POST /api/cart/items (add to cart, with X-Customer-Id)
        const cartRes = await apiRequest('/cart/items', {
          method: 'POST',
          headers: { 'X-Customer-Id': customerId },
          body: {
            storeId: choice.storeId,
            productId: choice.productId,
            quantity: 1
          }
        });
        if (cartRes.status === 409) {
          conflict409++;
          continue;
        }
        if (cartRes.status >= 500) {
          server5xx++;
          continue;
        }
        if (cartRes.status < 200 || cartRes.status >= 300) {
          otherErrors++;
          continue;
        }

        // 4. POST /api/checkout (with unique Idempotency-Key)
        const checkoutStart = performance.now();
        const checkoutRes = await apiRequest('/checkout', {
          method: 'POST',
          headers: {
            'X-Customer-Id': customerId,
            'Idempotency-Key': randomUUID()
          },
          body: {
            storeId: choice.storeId
          }
        });
        const checkoutMs = performance.now() - checkoutStart;
        checkoutLatencies.push(checkoutMs);

        if (checkoutRes.status === 200 || checkoutRes.status === 201) {
          completedCheckouts++;
        } else if (checkoutRes.status === 409) {
          conflict409++;
        } else if (checkoutRes.status >= 500) {
          server5xx++;
        } else {
          otherErrors++;
        }
      } catch {
        server5xx++;
      }
    }
  }

  const workers = [];
  for (let i = 0; i < concurrency; i++) {
    workers.push(shopperWorker(i));
  }
  await Promise.all(workers);

  const elapsedMs = performance.now() - levelStart;
  const elapsedSec = elapsedMs / 1000;
  const sorted = [...checkoutLatencies].sort((a, b) => a - b);

  const p50 = Math.round(percentile(sorted, 50));
  const p95 = Math.round(percentile(sorted, 95));
  const p99 = Math.round(percentile(sorted, 99));
  const ordersPerMin = Math.round((completedCheckouts / elapsedSec) * 60 * 10) / 10;
  const totalErrors = conflict409 + server5xx + otherErrors;
  const errorPct = totalIterations > 0 ? Math.round((totalErrors / totalIterations) * 10000) / 100 : 0;

  return {
    concurrency,
    totalIterations,
    completedCheckouts,
    elapsedSec: Math.round(elapsedSec * 100) / 100,
    ordersPerMin,
    p50,
    p95,
    p99,
    errorPct,
    conflict409,
    server5xx,
    otherErrors
  };
}

async function main() {
  console.log('=== SmartMart Multi-Step HTTP Load Baseline ===');
  console.log(`Target: ${BASE_URL}`);
  console.log(`Node version: ${process.version}`);
  console.log(`Timestamp: ${new Date().toISOString()}\n`);

  const healthRes = await fetch(BASE_URL.replace(/\/api$/, '/health'));
  if (!healthRes.ok) {
    throw new Error(`Backend health check failed with status ${healthRes.status}`);
  }
  const health = await healthRes.json();
  console.log('Health:', JSON.stringify(health));
  console.log('');

  const results = [];
  for (const concurrency of CONCURRENCY_LEVELS) {
    console.log(`--- Running concurrency=${concurrency} (up to ${MAX_ITERATIONS} iterations or ${MAX_DURATION_MS / 1000}s) ---`);
    const summary = await runLevel(concurrency);
    results.push(summary);
    console.log(
      `Completed: ${summary.completedCheckouts}/${summary.totalIterations} checkouts in ${summary.elapsedSec}s | ` +
        `${summary.ordersPerMin} orders/min | ` +
        `p50=${summary.p50}ms p95=${summary.p95}ms p99=${summary.p99}ms | ` +
        `Error=${summary.errorPct}% (409=${summary.conflict409}, 5xx=${summary.server5xx}, other=${summary.otherErrors})\n`
    );
  }

  // Restore clean demo state after benchmark
  await resetBetweenLevels();

  console.log('=== SUMMARY TABLE ===');
  console.log('| Concurrency | Checkout p50 | p95 | p99 | Orders/min | Error% | 409 | 5xx |');
  console.log('|---|---|---|---|---|---|---|---|');
  for (const r of results) {
    console.log(
      `| ${r.concurrency} | ${r.p50}ms | ${r.p95}ms | ${r.p99}ms | ${r.ordersPerMin} | ${r.errorPct}% | ${r.conflict409} | ${r.server5xx} |`
    );
  }
}

main().catch((err) => {
  console.error('Load benchmark failed:', err);
  process.exit(1);
});
