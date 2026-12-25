# SmartMart Multi-Step HTTP Load Baseline

- **Timestamp:** `2026-12-04T02:14:51.310Z` (2026-12-04 07:44:51 IST)
- **Environment:**
  - Backend: Local Express server (`http://localhost:4000/api`) on Node.js `v24.12.0`
  - Database: Aiven PostgreSQL (`PostgreSQL 18.7`, `pg-1e06436c-smartmart-2026.h.aivencloud.com:21035`, `PG_POOL_MAX=8`)
  - Streaming & Search: Aiven Apache Kafka (`kafka-1defad13-smartmart-2026.k.aivencloud.com:21048`) + Aiven OpenSearch (`smartmart-opensearch-smartmart-2026.h.aivencloud.com:21035`)
- **Shopper Flow (4 steps per iteration):**
  1. `GET /api/products?limit=50` (browse catalog)
  2. `GET /api/products/:id` (view product detail)
  3. `POST /api/cart/items` (`X-Customer-Id`, add 1 unit of an in-stock item)
  4. `POST /api/checkout` (`X-Customer-Id`, unique `Idempotency-Key`)
- **Reset Policy:** `POST /api/demo/reset` between concurrency levels.

## Summary Results

| Concurrency | Checkout p50 | p95 | p99 | Orders/min | Error% | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 10 | 541ms | 3674ms | 5805ms | 343.3 | 0% | 200/200 checkouts in 34.95s (`409=0`, `5xx=0`) |
| 25 | 1080ms | 2014ms | 2751ms | 382.5 | 0% | 200/200 checkouts in 31.37s (`409=0`, `5xx=0`); peak throughput |
| 50 | 3087ms | 12705ms | 12944ms | 248.8 | 1.5% | 197/200 checkouts in 47.52s (`409=3`, `5xx=0`); pool queuing (`PG_POOL_MAX=8`) |

## How to Reproduce

1. Start the backend server:
   ```bash
   node backend/src/index.js
   ```
2. Run the multi-step HTTP load script:
   ```bash
   node backend/benchmarks/load.js
   ```

## Raw Output (Verbatim)

```text
=== SmartMart Multi-Step HTTP Load Baseline ===
Target: http://localhost:4000/api
Node version: v24.12.0
Timestamp: 2026-12-04T02:14:51.310Z

Health: {"status":"ok","services":{"pg":"up","kafka":"up","opensearch":"up"},"pg":"up","kafka":"up","opensearch":"up"}

--- Running concurrency=10 (up to 200 iterations or 60s) ---
Completed: 200/200 checkouts in 34.95s | 343.3 orders/min | p50=541ms p95=3674ms p99=5805ms | Error=0% (409=0, 5xx=0, other=0)

--- Running concurrency=25 (up to 200 iterations or 60s) ---
Completed: 200/200 checkouts in 31.37s | 382.5 orders/min | p50=1080ms p95=2014ms p99=2751ms | Error=0% (409=0, 5xx=0, other=0)

--- Running concurrency=50 (up to 200 iterations or 60s) ---
Completed: 197/200 checkouts in 47.52s | 248.8 orders/min | p50=3087ms p95=12705ms p99=12944ms | Error=1.5% (409=3, 5xx=0, other=0)

=== SUMMARY TABLE ===
| Concurrency | Checkout p50 | p95 | p99 | Orders/min | Error% | 409 | 5xx |
|---|---|---|---|---|---|---|---|
| 10 | 541ms | 3674ms | 5805ms | 343.3 | 0% | 0 | 0 |
| 25 | 1080ms | 2014ms | 2751ms | 382.5 | 0% | 0 | 0 |
| 50 | 3087ms | 12705ms | 12944ms | 248.8 | 1.5% | 3 | 0 |
```
