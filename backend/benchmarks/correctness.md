# SmartMart Correctness Benchmark

- **Date:** 2026-12-04
- **Environment:** Aiven PostgreSQL (`PostgreSQL 18.7 on x86_64-pc-linux-gnu, compiled by gcc (GCC) 15.3.1 20260722 (Red Hat 15.3.1-1), 64-bit`), host `pg-1e06436c-smartmart-2026.h.aivencloud.com:21035`, `PG_POOL_MAX=8`
- **Node.js Version:** `v24.12.0`
- **Harness:** [`backend/tests/db/benchmark-correctness.js`](../tests/db/benchmark-correctness.js) (invokes existing `placeOrderAtomic` and `resetDemo` without modifying repository logic)

---

## Run 1 — Verbatim Output

```text
◇ injected env (13) from backend\.env
Node version: v24.12.0
PostgreSQL: PostgreSQL 18.7 on x86_64-pc-linux-gnu, compiled by gcc (GCC) 15.3.1 20260722 (Red Hat 15.3.1-1), 64-bit
Timestamp: 2026-12-04T01:53:26.511Z

=== BENCHMARK 1: Zero oversell under 200 concurrent buyers ===
Initial P02/BLR-01 stock: 10
Duration: 21049ms
Success count: 10 (expected 10)
INSUFFICIENT_STOCK count: 190 (expected 190)
Other errors count: 0 (expected 0)
Final inventory.stock_qty: 0 (expected 0)
DB orders count for P02: 10 (expected 10)
DB sum(order_items.quantity) for P02: 10 (expected 10)
Oversell: 0 (expected 0)
BENCHMARK 1 RESULT: PASS

=== BENCHMARK 2: Idempotency under 50 duplicates ===
Initial P02/BLR-01 stock: 10
Duration: 2494ms
Total successful responses: 50 (expected 50)
Failed responses: 0 (expected 0)
Created (replayed=false): 1 (expected 1)
Replayed (replayed=true): 49 (expected 49)
Unique order IDs returned: 1 (expected 1)
DB orders rows for idempotency_key: 1 (expected 1)
Stock deduction: 1 (from 10 to 9, expected 1)
OrderPlaced outbox events: 1 (expected 1)
BENCHMARK 2 RESULT: PASS

OVERALL BENCHMARK STATUS: PASS
```

- **Benchmark 1 (Run 1):** PASS
- **Benchmark 2 (Run 1):** PASS

---

## Run 2 (Repeatability) — Verbatim Output

```text
◇ injected env (13) from backend\.env
Node version: v24.12.0
PostgreSQL: PostgreSQL 18.7 on x86_64-pc-linux-gnu, compiled by gcc (GCC) 15.3.1 20260722 (Red Hat 15.3.1-1), 64-bit
Timestamp: 2026-12-04T01:58:47.722Z

=== BENCHMARK 1: Zero oversell under 200 concurrent buyers ===
Initial P02/BLR-01 stock: 10
Duration: 7924ms
Success count: 10 (expected 10)
INSUFFICIENT_STOCK count: 190 (expected 190)
Other errors count: 0 (expected 0)
Final inventory.stock_qty: 0 (expected 0)
DB orders count for P02: 10 (expected 10)
DB sum(order_items.quantity) for P02: 10 (expected 10)
Oversell: 0 (expected 0)
BENCHMARK 1 RESULT: PASS

=== BENCHMARK 2: Idempotency under 50 duplicates ===
Initial P02/BLR-01 stock: 10
Duration: 5253ms
Total successful responses: 50 (expected 50)
Failed responses: 0 (expected 0)
Created (replayed=false): 1 (expected 1)
Replayed (replayed=true): 49 (expected 49)
Unique order IDs returned: 1 (expected 1)
DB orders rows for idempotency_key: 1 (expected 1)
Stock deduction: 1 (from 10 to 9, expected 1)
OrderPlaced outbox events: 1 (expected 1)
BENCHMARK 2 RESULT: PASS

OVERALL BENCHMARK STATUS: PASS
```

- **Benchmark 1 (Repeatability Run):** PASS
- **Benchmark 2 (Repeatability Run):** PASS

> **Note on intermediate attempt:** One intermediate run (`2026-12-04T01:54:26.480Z`) encountered a transient local DNS `ENOTFOUND` error on 4 of the 200 concurrent calls (`10` successes, `186` `INSUFFICIENT_STOCK`, `4` `ENOTFOUND`, `0` oversell, final stock `0`, Benchmark 2 `50/50` PASS). Re-running immediately afterward completed cleanly with `0` network errors.

---

## Summary Table

| Metric | Expected | Actual (Run 1 / Run 2) | Result |
| :--- | :--- | :--- | :--- |
| Oversell | 0 | 0 / 0 (10 orders, sum qty = 10, 190 `INSUFFICIENT_STOCK`) | PASS |
| Duplicate orders | 0 | 0 / 0 (1 `orders` row, 1 `OrderPlaced` outbox event) | PASS |
| Stock accuracy | B1: 0 remaining; B2: -1 deduction (10 → 9) | B1: 0 / 0; B2: 10 → 9 / 10 → 9 | PASS |
| Replayed count | 49 | 49 / 49 (1 created, 49 `replayed=true`, same order ID) | PASS |
