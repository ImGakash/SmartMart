const { randomUUID } = require('crypto');
const { pool, resetDemo, placeOrderAtomic } = require('../../src/db');

const STORE_ID = '20000000-0000-4000-8000-000000000001'; // BLR-01
const P02_ID = '10000000-0000-4000-8000-000000000002';   // Samsung Galaxy Watch4 Smartwatch

async function runBenchmark1() {
  console.log('=== BENCHMARK 1: Zero oversell under 200 concurrent buyers ===');
  await resetDemo();

  // Ensure P02 BLR-01 stock is 10
  const preRes = await pool.query(
    'SELECT stock_qty FROM inventory WHERE store_id = $1 AND product_id = $2',
    [STORE_ID, P02_ID]
  );
  let initialStock = preRes.rows[0]?.stock_qty ?? 0;
  if (initialStock !== 10) {
    await pool.query(
      'UPDATE inventory SET stock_qty = 10 WHERE store_id = $1 AND product_id = $2',
      [STORE_ID, P02_ID]
    );
    await pool.query(
      'UPDATE inventory_baseline SET baseline_qty = 10 WHERE store_id = $1 AND product_id = $2',
      [STORE_ID, P02_ID]
    );
    initialStock = 10;
  }
  console.log(`Initial P02/BLR-01 stock: ${initialStock}`);

  const start = Date.now();
  const requests = [];
  for (let i = 0; i < 200; i++) {
    const custNum = String((i % 60) + 1).padStart(2, '0');
    const customerId = `30000000-0000-4000-8000-0000000000${custNum}`;
    const idempotencyKey = randomUUID();

    requests.push(
      placeOrderAtomic({
        customerId,
        storeId: STORE_ID,
        items: [{ productId: P02_ID, quantity: 1 }],
        idempotencyKey
      }).then(
        (res) => ({ ok: true, replayed: res.replayed, orderId: res.order.id }),
        (err) => ({ ok: false, code: err.code || err.message })
      )
    );
  }

  const results = await Promise.all(requests);
  const durationMs = Date.now() - start;

  const successes = results.filter((r) => r.ok && !r.replayed);
  const insufficientStock = results.filter((r) => !r.ok && r.code === 'INSUFFICIENT_STOCK');
  const otherErrors = results.filter((r) => !r.ok && r.code !== 'INSUFFICIENT_STOCK');

  const invRes = await pool.query(
    'SELECT stock_qty FROM inventory WHERE store_id = $1 AND product_id = $2',
    [STORE_ID, P02_ID]
  );
  const finalStock = Number(invRes.rows[0].stock_qty);

  const ordersRes = await pool.query(
    `SELECT COUNT(DISTINCT o.id)::integer AS order_count,
            COALESCE(SUM(oi.quantity), 0)::integer AS total_qty
     FROM orders o
     JOIN order_items oi ON oi.order_id = o.id
     WHERE oi.product_id = $1`,
    [P02_ID]
  );
  const orderCount = Number(ordersRes.rows[0].order_count);
  const totalQty = Number(ordersRes.rows[0].total_qty);
  const oversell = Math.max(0, totalQty - initialStock);

  console.log(`Duration: ${durationMs}ms`);
  console.log(`Success count: ${successes.length} (expected 10)`);
  console.log(`INSUFFICIENT_STOCK count: ${insufficientStock.length} (expected 190)`);
  console.log(`Other errors count: ${otherErrors.length} (expected 0)`);
  if (otherErrors.length > 0) {
    console.log('Sample other error:', otherErrors[0]);
  }
  console.log(`Final inventory.stock_qty: ${finalStock} (expected 0)`);
  console.log(`DB orders count for P02: ${orderCount} (expected 10)`);
  console.log(`DB sum(order_items.quantity) for P02: ${totalQty} (expected 10)`);
  console.log(`Oversell: ${oversell} (expected 0)`);

  const passed =
    successes.length === 10 &&
    insufficientStock.length === 190 &&
    otherErrors.length === 0 &&
    finalStock === 0 &&
    orderCount === 10 &&
    totalQty === 10;

  console.log(`BENCHMARK 1 RESULT: ${passed ? 'PASS' : 'FAIL'}\n`);
  return {
    passed,
    durationMs,
    successCount: successes.length,
    insufficientCount: insufficientStock.length,
    otherErrorsCount: otherErrors.length,
    finalStock,
    orderCount,
    totalQty,
    oversell
  };
}

async function runBenchmark2() {
  console.log('=== BENCHMARK 2: Idempotency under 50 duplicates ===');
  await resetDemo();

  const preRes = await pool.query(
    'SELECT stock_qty FROM inventory WHERE store_id = $1 AND product_id = $2',
    [STORE_ID, P02_ID]
  );
  const stockBefore = Number(preRes.rows[0].stock_qty);
  if (stockBefore < 1) {
    throw new Error(`Expected P02/BLR-01 stock >= 1, got ${stockBefore}`);
  }
  console.log(`Initial P02/BLR-01 stock: ${stockBefore}`);

  const sharedKey = randomUUID();
  const customerId = '30000000-0000-4000-8000-000000000001';

  const start = Date.now();
  const requests = [];
  for (let i = 0; i < 50; i++) {
    requests.push(
      placeOrderAtomic({
        customerId,
        storeId: STORE_ID,
        items: [{ productId: P02_ID, quantity: 1 }],
        idempotencyKey: sharedKey
      }).then(
        (res) => ({ ok: true, replayed: res.replayed, orderId: res.order.id }),
        (err) => ({ ok: false, code: err.code || err.message })
      )
    );
  }

  const results = await Promise.all(requests);
  const durationMs = Date.now() - start;

  const successes = results.filter((r) => r.ok);
  const failures = results.filter((r) => !r.ok);
  const created = successes.filter((r) => r.replayed === false);
  const replayed = successes.filter((r) => r.replayed === true);

  const uniqueOrderIds = new Set(successes.map((r) => r.orderId));
  const primaryOrderId = created[0]?.orderId || successes[0]?.orderId;

  const ordersRes = await pool.query(
    'SELECT COUNT(*)::integer AS count FROM orders WHERE idempotency_key = $1',
    [sharedKey]
  );
  const dbOrderCount = Number(ordersRes.rows[0].count);

  const postRes = await pool.query(
    'SELECT stock_qty FROM inventory WHERE store_id = $1 AND product_id = $2',
    [STORE_ID, P02_ID]
  );
  const stockAfter = Number(postRes.rows[0].stock_qty);
  const stockDeduction = stockBefore - stockAfter;

  const outboxRes = await pool.query(
    "SELECT COUNT(*)::integer AS count FROM outbox_events WHERE event_type = 'OrderPlaced' AND aggregate_id = $1",
    [primaryOrderId]
  );
  const outboxCount = Number(outboxRes.rows[0].count);
  const duplicateOrders = Math.max(0, dbOrderCount - 1);

  console.log(`Duration: ${durationMs}ms`);
  console.log(`Total successful responses: ${successes.length} (expected 50)`);
  console.log(`Failed responses: ${failures.length} (expected 0)`);
  console.log(`Created (replayed=false): ${created.length} (expected 1)`);
  console.log(`Replayed (replayed=true): ${replayed.length} (expected 49)`);
  console.log(`Unique order IDs returned: ${uniqueOrderIds.size} (expected 1)`);
  console.log(`DB orders rows for idempotency_key: ${dbOrderCount} (expected 1)`);
  console.log(`Stock deduction: ${stockDeduction} (from ${stockBefore} to ${stockAfter}, expected 1)`);
  console.log(`OrderPlaced outbox events: ${outboxCount} (expected 1)`);

  const passed =
    successes.length === 50 &&
    failures.length === 0 &&
    created.length === 1 &&
    replayed.length === 49 &&
    uniqueOrderIds.size === 1 &&
    dbOrderCount === 1 &&
    stockDeduction === 1 &&
    outboxCount === 1;

  console.log(`BENCHMARK 2 RESULT: ${passed ? 'PASS' : 'FAIL'}\n`);
  return {
    passed,
    durationMs,
    dbOrderCount,
    duplicateOrders,
    stockBefore,
    stockAfter,
    stockDeduction,
    replayedCount: replayed.length,
    outboxCount
  };
}

async function main() {
  const pgVerRes = await pool.query('SELECT version()');
  console.log(`Node version: ${process.version}`);
  console.log(`PostgreSQL: ${pgVerRes.rows[0].version}`);
  console.log(`Timestamp: ${new Date().toISOString()}\n`);

  const b1 = await runBenchmark1();
  const b2 = await runBenchmark2();

  // Restore clean demo state after benchmarks
  await resetDemo();
  await pool.end();

  const allPass = b1.passed && b2.passed;
  console.log(`OVERALL BENCHMARK STATUS: ${allPass ? 'PASS' : 'FAIL'}`);
  process.exit(allPass ? 0 : 1);
}

main().catch(async (err) => {
  console.error('Benchmark fatal error:', err);
  await pool.end();
  process.exit(1);
});
