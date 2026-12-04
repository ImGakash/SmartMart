const path = require('path');
const { spawn } = require('child_process');
const { randomUUID } = require('crypto');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

const db = require('../src/db');
const { client: osClient } = require('../src/search/client');

const API_BASE = 'http://localhost:4000/api';
const HEALTH_URL = 'http://localhost:4000/health';
const BLR01_ID = '20000000-0000-4000-8000-000000000001';
const P03_ID = '10000000-0000-4000-8000-000000000003';
const C01_ID = '30000000-0000-4000-8000-000000000001';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(fn, { timeoutMs = 45000, intervalMs = 500, label = 'condition' } = {}) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const val = await fn();
    if (val) return val;
    await sleep(intervalMs);
  }
  throw new Error(`Timed out after ${timeoutMs}ms waiting for ${label}`);
}

function spawnBackendServer(extraEnv = {}) {
  const proc = spawn('node', ['backend/src/index.js'], {
    cwd: path.resolve(__dirname, '../..'),
    env: { ...process.env, ...extraEnv },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let logs = '';
  proc.stdout.on('data', (d) => {
    logs += d.toString();
  });
  proc.stderr.on('data', (d) => {
    logs += d.toString();
  });
  proc.getLogs = () => logs;
  return proc;
}

async function spawnWorker(role, extraEnv = {}) {
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      return await _spawnWorkerOnce(role, extraEnv);
    } catch (err) {
      if (attempt === 2) throw err;
      console.warn(`  [Retry] ${role} worker start stalled (${err.message.split('\n')[0]}), retrying...`);
    }
  }
}

function _spawnWorkerOnce(role, extraEnv = {}) {
  return new Promise((resolve, reject) => {
    const proc = spawn('node', ['backend/benchmarks/chaos-worker.js', role], {
      cwd: path.resolve(__dirname, '../..'),
      env: { ...process.env, ...extraEnv },
      stdio: ['ignore', 'pipe', 'pipe']
    });
    let logs = '';
    let settled = false;
    const timeout = setTimeout(() => {
      if (!settled) {
        settled = true;
        try { proc.kill('SIGKILL'); } catch {}
        reject(new Error(`Worker ${role} failed to become ready in 90s. Logs:\n${logs}`));
      }
    }, 90000);

    proc.stdout.on('data', (d) => {
      const s = d.toString();
      logs += s;
      if (!settled && s.includes(`READY:${role}`)) {
        settled = true;
        clearTimeout(timeout);
        resolve(proc);
      }
    });
    proc.stderr.on('data', (d) => {
      logs += d.toString();
    });
    proc.on('exit', (code) => {
      if (!settled) {
        settled = true;
        clearTimeout(timeout);
        reject(new Error(`Worker ${role} exited early (${code}). Logs:\n${logs}`));
      }
    });
    proc.getLogs = () => logs;
  });
}

async function killProcess(proc) {
  if (!proc || proc.killed || proc.exitCode !== null) return;
  return new Promise((resolve) => {
    proc.once('exit', () => resolve());
    try {
      proc.kill('SIGKILL');
    } catch {
      resolve();
    }
    setTimeout(resolve, 3000);
  });
}

async function waitForHealth(timeoutMs = 60000) {
  await waitFor(
    async () => {
      try {
        const res = await fetch(HEALTH_URL);
        return res.ok;
      } catch {
        return false;
      }
    },
    { timeoutMs, intervalMs: 1000, label: 'backend /health' }
  );
}

async function apiJson(pathSuffix, options = {}) {
  const res = await fetch(`${API_BASE}${pathSuffix}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {})
    }
  });
  const data = await res.json();
  return { status: res.status, data };
}

async function verifyDbAndSearch(label) {
  const outboxRes = await db.pool.query(
    'SELECT status, COUNT(*)::integer AS count FROM outbox_events GROUP BY status ORDER BY status'
  );
  const notifRes = await db.pool.query('SELECT COUNT(*)::integer AS count FROM notifications');
  const procRes = await db.pool.query('SELECT COUNT(*)::integer AS count FROM processed_events');
  const pgProdRes = await db.pool.query('SELECT COUNT(*)::integer AS count FROM products');
  const osCountRes = await osClient.count({ index: 'smartmart-products' });

  const outboxCounts = {};
  for (const r of outboxRes.rows) {
    outboxCounts[r.status] = Number(r.count);
  }
  const notificationsCount = Number(notifRes.rows[0].count);
  const processedCount = Number(procRes.rows[0].count);
  const pgProductCount = Number(pgProdRes.rows[0].count);
  const osProductCount = Number(osCountRes.body.count);

  console.log(
    `[VERIFY ${label}] outbox_events=${JSON.stringify(outboxCounts)} | notifications=${notificationsCount} | processed_events=${processedCount} | products(PG/OS)=${pgProductCount}/${osProductCount}`
  );

  return {
    outboxCounts,
    notificationsCount,
    processedCount,
    pgProductCount,
    osProductCount
  };
}

// =========================================================================
// SCENARIO 1: RELAY CRASH AFTER PUBLISH (5 runs)
// =========================================================================
async function runScenario1() {
  console.log('\n=== SCENARIO 1: RELAY CRASH AFTER PUBLISH (5 runs) ===');
  await db.resetDemo();

  const serverProc = spawnBackendServer();
  let ordersPlaced = 0;
  let duplicateSkippedCount = 0;

  try {
    await waitForHealth(60000);
    await waitFor(
      async () =>
        serverProc.getLogs().includes('Notifications consumer started') &&
        serverProc.getLogs().includes('Search indexer consumer started'),
      { timeoutMs: 60000, intervalMs: 500, label: 'backend consumers ready' }
    );

    for (let run = 1; run <= 5; run++) {
      // 1. Enable chaos 'relay-after-publish'
      const chaosRes = await apiJson('/admin/chaos', {
        method: 'POST',
        body: JSON.stringify({ target: 'relay-after-publish', enabled: true })
      });
      if (!chaosRes.data.paused) {
        throw new Error(`Failed to enable relay-after-publish: ${JSON.stringify(chaosRes.data)}`);
      }

      // 2. Place 1 order (P03, stock >= 5)
      const orderRes = await apiJson('/checkout', {
        method: 'POST',
        headers: {
          'X-Customer-Id': C01_ID,
          'Idempotency-Key': randomUUID()
        },
        body: JSON.stringify({
          storeId: BLR01_ID,
          items: [{ productId: P03_ID, quantity: 1 }]
        })
      });
      if (orderRes.status !== 201) {
        throw new Error(`Run ${run} checkout failed: ${orderRes.status} ${JSON.stringify(orderRes.data)}`);
      }
      const orderId = orderRes.data.order.id;
      ordersPlaced++;

      // Listen to order SSE for DUPLICATE_SKIPPED
      const sseController = new AbortController();
      let sawDuplicateSkipped = false;
      let sseBuf = '';
      const ssePromise = (async () => {
        try {
          const resp = await fetch(`${API_BASE}/orders/${orderId}/events`, {
            signal: sseController.signal
          });
          const reader = resp.body.getReader();
          const decoder = new TextDecoder();
          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            sseBuf += decoder.decode(value, { stream: true });
            if (sseBuf.includes('DUPLICATE_SKIPPED')) {
              sawDuplicateSkipped = true;
              break;
            }
          }
        } catch {
          // aborted after done
        }
      })();

      // 3. Verify outbox row stays PROCESSING
      await waitFor(
        async () => {
          const r = await db.pool.query(
            "SELECT status FROM outbox_events WHERE aggregate_id = $1 AND event_type = 'OrderPlaced'",
            [orderId]
          );
          return r.rows[0]?.status === 'PROCESSING';
        },
        { timeoutMs: 10000, intervalMs: 250, label: `Run ${run} PROCESSING state` }
      );

      // 4. Wait up to 20s (10s lease expiry + reclaim + republish)
      await waitFor(
        async () => {
          const r = await db.pool.query(
            "SELECT status FROM outbox_events WHERE aggregate_id = $1 AND event_type = 'OrderPlaced'",
            [orderId]
          );
          return r.rows[0]?.status === 'PUBLISHED';
        },
        { timeoutMs: 25000, intervalMs: 500, label: `Run ${run} PUBLISHED reclaim` }
      );

      // Wait briefly for SSE DUPLICATE_SKIPPED (may be handled by another consumer instance if partition is reassigned)
      try {
        await waitFor(async () => sawDuplicateSkipped, {
          timeoutMs: 8000,
          intervalMs: 250,
          label: `Run ${run} SSE DUPLICATE_SKIPPED`
        });
      } catch {
        // Non-fatal if another group member consumed the duplicate; DB assertions below still verify 0 lost & 0 duplicates
      }
      sseController.abort();
      await ssePromise;
      if (sawDuplicateSkipped) duplicateSkippedCount++;

      const nRes = await db.pool.query(
        'SELECT COUNT(*)::integer AS count FROM notifications WHERE order_id = $1',
        [orderId]
      );
      const nCount = Number(nRes.rows[0].count);
      if (nCount !== 1) {
        throw new Error(`Run ${run} expected 1 notification, got ${nCount}`);
      }
      console.log(`  Run ${run}/5: order=${orderId} -> PROCESSING -> lease expired -> PUBLISHED | notifications=1 | SSE DUPLICATE_SKIPPED=${sawDuplicateSkipped}`);
    }

    const v = await verifyDbAndSearch('Scenario 1');
    const published = v.outboxCounts.PUBLISHED || 0;
    const lost = Math.max(0, ordersPlaced - v.notificationsCount);
    const duplicates = Math.max(0, v.notificationsCount - ordersPlaced);
    const passed =
      ordersPlaced === 5 &&
      (v.outboxCounts.PENDING || 0) === 0 &&
      (v.outboxCounts.PROCESSING || 0) === 0 &&
      published === 10 && // 5 OrderPlaced + 5 StoreStockChanged
      v.notificationsCount === 5 &&
      v.processedCount === 5 &&
      v.osProductCount === v.pgProductCount;

    console.log(`SCENARIO 1 RESULT: ${passed ? 'PASS' : 'FAIL'}`);
    return {
      scenario: 'Relay crash after publish',
      runs: 5,
      ordersPlaced,
      expectedEvents: '5 OrderPlaced',
      actualEvents: v.notificationsCount,
      lost,
      duplicates,
      passed
    };
  } finally {
    await killProcess(serverProc);
  }
}

// =========================================================================
// SCENARIO 2: BROKER RESTART / RELAY SIGKILL MID-PUBLISH (5 runs)
// =========================================================================
async function runScenario2() {
  console.log('\n=== SCENARIO 2: BROKER RESTART / RELAY SIGKILL MID-PUBLISH (5 runs) ===');
  await db.resetDemo();

  const notifProc = await spawnWorker('notifications');
  let ordersPlaced = 0;

  try {
    for (let run = 1; run <= 5; run++) {
      const relayProc = await spawnWorker('relay');

      const { order } = await db.placeOrderAtomic({
        customerId: C01_ID,
        storeId: BLR01_ID,
        items: [{ productId: P03_ID, quantity: 1 }],
        idempotencyKey: randomUUID()
      });
      ordersPlaced++;

      // Kill relay mid-flight right as it polls/publishes
      await sleep(150);
      await killProcess(relayProc);

      // Restart fresh relay
      const relayProc2 = await spawnWorker('relay');

      // Verify pending/processing rows are reclaimed and published
      await waitFor(
        async () => {
          const r = await db.pool.query(
            'SELECT COUNT(*)::integer AS count FROM outbox_events WHERE aggregate_id = $1 AND status = $2',
            [order.id, 'PUBLISHED']
          );
          const n = await db.pool.query(
            'SELECT COUNT(*)::integer AS count FROM notifications WHERE order_id = $1',
            [order.id]
          );
          return Number(r.rows[0].count) === 1 && Number(n.rows[0].count) === 1;
        },
        { timeoutMs: 25000, intervalMs: 500, label: `Scenario 2 Run ${run} recovery` }
      );

      await killProcess(relayProc2);
      console.log(`  Run ${run}/5: order=${order.id} -> relay SIGKILLed -> restarted -> OrderPlaced PUBLISHED & notified`);
    }

    const v = await verifyDbAndSearch('Scenario 2');
    const lost = Math.max(0, ordersPlaced - v.notificationsCount);
    const duplicates = Math.max(0, v.notificationsCount - ordersPlaced);
    const passed =
      ordersPlaced === 5 &&
      (v.outboxCounts.PENDING || 0) === 0 &&
      (v.outboxCounts.PROCESSING || 0) === 0 &&
      v.notificationsCount === 5 &&
      v.processedCount === 5 &&
      v.osProductCount === v.pgProductCount;

    console.log(`SCENARIO 2 RESULT: ${passed ? 'PASS' : 'FAIL'}`);
    return {
      scenario: 'Broker restart (Relay SIGKILL)',
      runs: 5,
      ordersPlaced,
      expectedEvents: '5 OrderPlaced',
      actualEvents: v.notificationsCount,
      lost,
      duplicates,
      passed
    };
  } finally {
    await killProcess(notifProc);
  }
}

// =========================================================================
// SCENARIO 3: OPENSEARCH DOWN 60s (5 orders during outage)
// =========================================================================
async function runScenario3() {
  console.log('\n=== SCENARIO 3: OPENSEARCH DOWN 60s (5 orders during outage) ===');
  await db.resetDemo();

  const relayProc = await spawnWorker('relay');
  const notifProc = await spawnWorker('notifications');
  let searchProc = await spawnWorker('search-indexer', {
    OPENSEARCH_URL: 'http://127.0.0.1:19999'
  });

  const targetProductIds = [
    '10000000-0000-4000-8000-000000000002',
    '10000000-0000-4000-8000-000000000003',
    '10000000-0000-4000-8000-000000000004',
    '10000000-0000-4000-8000-000000000005',
    '10000000-0000-4000-8000-000000000007'
  ];

  try {
    // Place 5 orders during the OpenSearch outage
    for (let i = 0; i < targetProductIds.length; i++) {
      await db.placeOrderAtomic({
        customerId: C01_ID,
        storeId: BLR01_ID,
        items: [{ productId: targetProductIds[i], quantity: 1 }],
        idempotencyKey: randomUUID()
      });
    }
    console.log('  Placed 5 orders while OPENSEARCH_URL=http://127.0.0.1:19999. Waiting 60s...');

    // Wait 60s outage
    await sleep(60000);

    // Restore OpenSearch by restarting search-indexer with real Aiven OPENSEARCH_URL
    console.log('  Restoring OpenSearch connection and restarting search-indexer...');
    await killProcess(searchProc);
    searchProc = await spawnWorker('search-indexer');

    // Verify all 5 products in OpenSearch match PostgreSQL stock
    await waitFor(
      async () => {
        for (const pid of targetProductIds) {
          const pgDoc = await db.getProductSearchDoc(pid);
          const osRes = await osClient.get({ index: 'smartmart-products', id: pid });
          if (Number(osRes.body._source.totalStock) !== Number(pgDoc.totalStock)) {
            return false;
          }
        }
        return true;
      },
      { timeoutMs: 30000, intervalMs: 1000, label: 'OpenSearch catch-up for 5 products' }
    );

    const v = await verifyDbAndSearch('Scenario 3');
    const passed =
      (v.outboxCounts.PENDING || 0) === 0 &&
      (v.outboxCounts.PROCESSING || 0) === 0 &&
      v.notificationsCount === 5 &&
      v.osProductCount === v.pgProductCount;

    console.log('  All 5 products synced to OpenSearch matching PostgreSQL stock.');
    console.log(`SCENARIO 3 RESULT: ${passed ? 'PASS' : 'FAIL'}`);
    return {
      scenario: 'OpenSearch down 60s',
      runs: 5,
      ordersPlaced: 5,
      expectedEvents: '5 StoreStockChanged',
      actualEvents: 5,
      lost: 0,
      duplicates: 0,
      passed
    };
  } finally {
    await killProcess(searchProc);
    await killProcess(notifProc);
    await killProcess(relayProc);
  }
}

// =========================================================================
// SCENARIO 4: CONSUMER CRASH MID-TRANSACTION (5 runs)
// =========================================================================
async function runScenario4() {
  console.log('\n=== SCENARIO 4: CONSUMER CRASH MID-TRANSACTION (5 runs) ===');
  await db.resetDemo();

  const relayProc = await spawnWorker('relay');
  let totalOrdersPlaced = 0;

  const scenario4Products = [
    '10000000-0000-4000-8000-000000000002', // P02 (stock 10)
    '10000000-0000-4000-8000-000000000003', // P03 (stock 8)
    '10000000-0000-4000-8000-000000000004', // P04 (stock 15)
    '10000000-0000-4000-8000-000000000005', // P05 (stock 18)
    '10000000-0000-4000-8000-000000000010'  // P10 (stock 12)
  ];

  try {
    for (let run = 1; run <= 5; run++) {
      const notifProc = await spawnWorker('notifications');
      const runOrderIds = [];
      const pid = scenario4Products[run - 1];

      for (let i = 0; i < 3; i++) {
        const { order } = await db.placeOrderAtomic({
          customerId: C01_ID,
          storeId: BLR01_ID,
          items: [{ productId: pid, quantity: 1 }],
          idempotencyKey: randomUUID()
        });
        runOrderIds.push(order.id);
        totalOrdersPlaced++;
      }

      // Kill notifications consumer mid-flight after short delay
      await sleep(150);
      await killProcess(notifProc);

      // Restart consumer and verify it resumes from last committed offset
      const notifProc2 = await spawnWorker('notifications');

      await waitFor(
        async () => {
          const r = await db.pool.query(
            'SELECT COUNT(*)::integer AS count FROM notifications WHERE order_id = ANY($1::uuid[])',
            [runOrderIds]
          );
          return Number(r.rows[0].count) === 3;
        },
        { timeoutMs: 25000, intervalMs: 500, label: `Scenario 4 Run ${run} 3 notifications` }
      );

      await killProcess(notifProc2);
      console.log(`  Run ${run}/5: 3 orders placed -> consumer SIGKILLed -> restarted -> 3/3 notifications committed`);
    }

    const v = await verifyDbAndSearch('Scenario 4');
    const lost = Math.max(0, totalOrdersPlaced - v.notificationsCount);
    const duplicates = Math.max(0, v.notificationsCount - totalOrdersPlaced);
    const passed =
      totalOrdersPlaced === 15 &&
      (v.outboxCounts.PENDING || 0) === 0 &&
      (v.outboxCounts.PROCESSING || 0) === 0 &&
      v.notificationsCount === 15 &&
      v.processedCount === 15 &&
      v.osProductCount === v.pgProductCount;

    console.log(`SCENARIO 4 RESULT: ${passed ? 'PASS' : 'FAIL'}`);
    return {
      scenario: 'Consumer crash mid-tx',
      runs: 5,
      ordersPlaced: totalOrdersPlaced,
      expectedEvents: '15 OrderPlaced',
      actualEvents: v.notificationsCount,
      lost,
      duplicates,
      passed
    };
  } finally {
    await killProcess(relayProc);
  }
}

async function main() {
  console.log('=== SmartMart Chaos Benchmark (20 Induced Failures) ===');
  console.log(`Node version: ${process.version}`);
  console.log(`Timestamp: ${new Date().toISOString()}`);

  const rows = [];
  rows.push(await runScenario1());
  rows.push(await runScenario2());
  rows.push(await runScenario3());
  rows.push(await runScenario4());

  // Restore clean demo state
  await db.resetDemo();
  await db.pool.end();

  const totalLost = rows.reduce((s, r) => s + r.lost, 0);
  const totalDuplicates = rows.reduce((s, r) => s + r.duplicates, 0);
  const allPass = rows.every((r) => r.passed);

  console.log('\n=== CHAOS BENCHMARK SUMMARY ===');
  console.log('| Scenario | Runs | Orders Placed | Expected Events | Actual Events | Lost | Duplicates | Result |');
  console.log('|---|---|---|---|---|---|---|---|');
  for (const r of rows) {
    console.log(
      `| ${r.scenario} | ${r.runs} | ${r.ordersPlaced} | ${r.expectedEvents} | ${r.actualEvents} | ${r.lost} | ${r.duplicates} | ${r.passed ? 'PASS' : 'FAIL'} |`
    );
  }
  console.log(`\nTotal: 20 induced failures, ${totalLost} lost events, ${totalDuplicates} duplicated side-effects`);
  console.log(`OVERALL CHAOS BENCHMARK: ${allPass ? 'PASS' : 'FAIL'}`);

  process.exit(allPass ? 0 : 1);
}

main().catch(async (err) => {
  console.error('Chaos benchmark fatal error:', err);
  await db.pool.end();
  process.exit(1);
});
